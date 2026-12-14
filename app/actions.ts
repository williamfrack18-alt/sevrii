"use server";

import { afterAuthPath, BUY_COOKIE, NEXT_COOKIE } from "@/lib/buyIntent";
import { hasOpenClaim, recordFlag } from "@/lib/offPlatform";
import { listAdOrders } from "@/lib/sevriiAds";
import { cookies } from "next/headers";
import { after } from "next/server";
import { alertOwner, sendWelcomeEmail } from "@/lib/notify";
import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  createUser,
  getUserByEmail,
  createBusiness,
  isSlugTaken,
  incrementContactClick,
  getBusinessBySlug,
  createPageReport,
  countProjects,
  getBusinessForUser,
  deleteBusinessForUser,
  getBusinessByUserId,
  peekRateWindow,
  type BusinessRow,
} from "@/lib/db";
import { del } from "@vercel/blob";
import {
  hashPassword,
  verifyPassword,
  burnPasswordCheck,
  hashSessionToken,
  SESSION_COOKIE,
  LEGACY_SESSION_COOKIE,
} from "@/lib/auth";
import { deleteSessionRow, listProjects } from "@/lib/db";
import { rememberSpace, spaceOfKind } from "@/lib/space";
import { renameProject, isPlaceholderName } from "@/lib/projectName";
import { startSession } from "@/lib/startSession";
import { allow, clear, clientIp, LIMITS } from "@/lib/guard";
import { EMPTY_PLAN } from "@/lib/plan";
import { isAdmin, limitsFor } from "@/lib/billing";
import { EMPTY_SITE, type SiteData } from "@/lib/site";
import { getCurrentUser, setActiveProject, PROJECT_COOKIE } from "@/lib/session";
import { BRAIN_OFF } from "@/lib/brainOff";
import { getLang } from "@/lib/lang";
import { getDict } from "@/lib/i18n";


export type FormState = { error?: string } | null;

export async function signupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const t = getDict(await getLang());

  if (!email || !password) {
    return { error: t.auth.errFill };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: t.auth.errEmail };
  }
  if (password.length < 8) {
    return { error: t.auth.errPassword };
  }
  if (password.length > 128) {
    return { error: t.auth.errPasswordLong };
  }
  if (!(await allow(`signup:ip:${(await clientIp())}`, LIMITS.signupPerIp.limit, LIMITS.signupPerIp.window))) {
    return { error: t.auth.errTooMany };
  }
  if (await getUserByEmail(email)) {
    return { error: t.auth.errExists };
  }

  const { hash, salt } = hashPassword(password);
  const user = await createUser(email, hash, salt);
  await startSession(user.id);
  const lang = await getLang();
  after(() => sendWelcomeEmail(user.email, lang));
  after(() => alertOwner(`signup:${user.id}`, "Cuenta nueva", [`Se registró ${user.email} (con correo y contraseña).`], { kind: "signup", userId: user.id }));
  // Chose to pay on sevrii.com/precios: straight to paying, not to the free start.
  const jarS = await cookies();
  const nextS = jarS.get(NEXT_COOKIE)?.value;
  if (nextS) jarS.delete(NEXT_COOKIE);
  redirect(afterAuthPath(jarS.get(BUY_COOKIE)?.value, "/start", nextS));
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "").slice(0, 128);
  const t = getDict(await getLang());

  const emailKey = `login:email:${email}`;
  const ipOk = await allow(`login:ip:${(await clientIp())}`, LIMITS.loginPerIp.limit, LIMITS.loginPerIp.window);
  const emailOk = await allow(emailKey, LIMITS.loginPerEmail.limit, LIMITS.loginPerEmail.window);
  if (!ipOk || !emailOk) {
    return { error: t.auth.errTooMany };
  }

  const user = await getUserByEmail(email);
  if (!user) {
    burnPasswordCheck(password);
    return { error: t.auth.errWrong };
  }
  if (!verifyPassword(password, user.passwordHash, user.salt)) {
    return { error: t.auth.errWrong };
  }
  await clear(emailKey);
  await startSession(user.id);
  const jarL = await cookies();
  const nextL = jarL.get(NEXT_COOKIE)?.value;
  if (nextL) jarL.delete(NEXT_COOKIE);
  redirect(afterAuthPath(jarL.get(BUY_COOKIE)?.value, "/dashboard", nextL));
}

export async function logoutAction() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) {
    try {
      await deleteSessionRow(hashSessionToken(token));
    } catch (err) {
      console.error("[auth] could not delete session", err);
    }
  }
  (await cookies()).delete(SESSION_COOKIE);
  (await cookies()).delete(LEGACY_SESSION_COOKIE);
  (await cookies()).delete(PROJECT_COOKIE);
  redirect("/");
}

// ---------- Projects ----------
// One account can run several projects (one per service it sells). Each new
// project goes through the same start flow as the first one.
const MAX_PROJECTS = 10;

type NewProjectCheck = { userId: string; previous: BusinessRow | null; countDaily: boolean } | { error: string };

// Anti-abuse: at most this many new projects per account in 24 hours. Only
// projects actually created count (a blocked or failed attempt doesn't), and
// admin / tester accounts (SEVRII_TESTER_EMAILS) aren't capped.
const NEW_PROJECTS_PER_DAY = 8;
const DAY_SECONDS = 24 * 60 * 60;

async function checkNewProject(newProject: boolean | undefined, work = false): Promise<NewProjectCheck> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.business && !newProject) redirect("/dashboard");
  // Each plan allows a number of projects (Free and Starter: 1, Pro: 3, Team: 10). Counted every time.
  const allowed = Math.min(MAX_PROJECTS, limitsFor(user).projects);
  // The Sevrii Work profile is outside the limit (one per person, every plan).
  if (!work && (await countProjects(user.id)) >= allowed) redirect("/dashboard?view=plans&need=projects");
  const countDaily = Boolean(user.business) && !isAdmin(user);
  if (countDaily) {
    const w = await peekRateWindow(`project:new:${user.id}`).catch(() => ({ count: 0, endsAt: null }));
    if (w.count >= NEW_PROJECTS_PER_DAY) {
      // Said plainly, instead of sending them back to the panel without a word.
      const es = (await getLang()) === "es";
      const hours = w.endsAt ? Math.max(1, Math.ceil((Date.parse(w.endsAt) - Date.now()) / 3_600_000)) : 24;
      return {
        error: es
          ? `Ya creaste ${NEW_PROJECTS_PER_DAY} proyectos en las últimas 24 horas, el máximo por día. Podrás crear otro en unas ${hours} ${hours === 1 ? "hora" : "horas"}. Mientras tanto puedes seguir con tus proyectos.`
          : `You've created ${NEW_PROJECTS_PER_DAY} projects in the last 24 hours, the daily maximum. You can create another one in about ${hours} ${hours === 1 ? "hour" : "hours"}. Meanwhile you can keep working on your projects.`,
      };
    }
  }
  return { userId: user.id, previous: user.business, countDaily };
}

// Contact and trust details are the same business across projects: reuse them
// so the owner doesn't type them again.
function carriedSite(prev: BusinessRow | null): Partial<SiteData> {
  if (!prev) return {};
  const s = prev.site;
  // Only how to reach the same person. Hours, years, licenses, reviews, logo
  // and place belong to each service (a new one may be elsewhere or online).
  return {
    phone: s.phone,
    textEnabled: s.textEnabled,
  };
}

// Start a project from the two buttons on /start. The Brain does the rest:
// no fixed questions here any more.
export async function startProjectAction(mode: "existing" | "new" | "job" | "agent", newProject?: boolean, profileName?: string): Promise<{ error: string } | void> {
  // AI agents are "coming soon": new agent projects can't be started yet.
  if (mode === "agent") return { error: (await getLang()) === "es" ? "Los agentes de IA llegan pronto. Por ahora puedes empezar con un servicio." : "AI agents are coming soon. For now you can start with a service." };
  const check = await checkNewProject(newProject, mode === "job");
  if ("error" in check) return { error: check.error };
  const { userId, previous, countDaily } = check;
  const lang = await getLang();
  // Sevrii Work: one profile per person (lib/space.ts). Already there → open it.
  if (mode === "job") {
    const work = (await listProjects(userId)).find((p) => p.kind === "job");
    if (work) {
      await setActiveProject(work.id);
      await rememberSpace("work");
      redirect("/dashboard");
    }
  }
  try {
    // Empleo ("job") runs the new-service road with the job track.
    const m = (mode === "new" || mode === "job" ? "new" : "existing") as "existing" | "new" | "agent";
    let slug = "";
    for (let i = 0; i < 5 && (!slug || (await isSlugTaken(slug))); i++) slug = `proyecto-${randomBytes(4).toString("hex")}`;
    const business = await createBusiness({
      userId,
      slug,
      name: lang === "es" ? "Proyecto nuevo" : "New project",
      category: "",
      description: "",
      city: null,
      pitch: "",
      whatsapp: previous?.whatsapp ?? null,
      site: { ...EMPTY_SITE, ...carriedSite(previous), lang, ...(BRAIN_OFF && mode === "job" ? { kind: "job" as const } : {}) },
      plan: {
        ...EMPTY_PLAN,
        mode: m,
        track: mode === "job" ? ("job" as const) : ("" as const),
        stage: "interview",
        // The language this flow runs in: the research, the proposal and the
        // page's fixed labels follow it (the old cards used to set it).
        flowLang: lang,
        // Each project starts clean: where they work and the languages they
        // serve in are said again for this service (a new service may be in
        // another city, online, or in another language). A carried-over
        // "español e inglés" ended up as "como profesora con español e inglés"
        // in a project where nobody had said it.
        profile: {
          ...EMPTY_PLAN.profile,
          // An agent always works online, in the page chat.
          ...(m === "agent" ? { serviceMode: "remote" as const } : {}),
        },
      },
    });
    // The profile's name, given first on /perfiles/nuevo (its link follows it).
    const named = typeof profileName === "string" ? profileName.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    if (named && !isPlaceholderName(named)) await renameProject(business, named);
    await setActiveProject(business.id);
    await rememberSpace(spaceOfKind(business.site.kind));
    // Counted once the project exists.
    if (countDaily) await allow(`project:new:${userId}`, NEW_PROJECTS_PER_DAY, DAY_SECONDS);
    (await cookies()).delete("sevrii_path");
  } catch (err) {
    console.error("[projects] could not create the project", err);
    return {
      error:
        lang === "es"
          ? "No pudimos crear el proyecto. Inténtalo de nuevo en un momento; si sigue pasando, escríbenos."
          : "We couldn't create the project. Please try again in a moment; if it keeps happening, contact us.",
    };
  }
  // The first project opens the panel on Inicio (the normal one, now that there's
  // a project). A later one starts in Store (its chat builds the page).
  if (!newProject) redirect("/dashboard?view=projects");
  redirect(BRAIN_OFF ? "/dashboard?view=store" : "/dashboard?view=plan");
}

// Each browser tab works on the project it shows. When a tab comes back to the
// front (another tab may have opened or switched to another project), its
// project becomes the active one again, so its chats never write into another
// project's thread.
export async function keepProjectAction(projectId: string): Promise<boolean> {
  const user = await getCurrentUser();
  if (!user || typeof projectId !== "string" || projectId.length > 64) return false;
  if (user.business?.id === projectId) return true;
  if (!(await getBusinessForUser(user.id, projectId))) return false;
  await setActiveProject(projectId);
  return true;
}

export async function switchProjectAction(projectId: string) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const target = typeof projectId === "string" && projectId.length <= 64 ? await getBusinessForUser(user.id, projectId) : undefined;
  if (target) {
    await setActiveProject(projectId);
    await rememberSpace(spaceOfKind(target.site.kind));
  }
  revalidatePath("/dashboard");
  redirect(BRAIN_OFF ? "/dashboard?view=store" : "/dashboard?view=plan");
}

// Delete one project for good (its strategy, page, campaigns and payment links).
export async function deleteProjectAction(projectId: string, from?: "profiles"): Promise<{ error?: string }> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (typeof projectId !== "string" || projectId.length > 64) return { error: "invalid" };
  if (!(await allow(`project:delete:${user.id}`, 20, 60 * 60))) return { error: getDict(await getLang()).auth.errTooMany };
  // Money in progress stays safe: no deleting with a running ad or an open claim.
  const es = (await getLang()) !== "en";
  const ads = await listAdOrders(projectId, 50).catch(() => []);
  if (ads.some((o) => o.status === "in_review" || o.status === "active" || o.status === "paused"))
    return { error: es ? "Este proyecto tiene un anuncio en revisión o activo. Detenlo primero o escríbenos a sevrii@sevrii.com." : "This project has an ad in review or running. Stop it first or write to sevrii@sevrii.com." };
  if (await hasOpenClaim(projectId).catch(() => false))
    return { error: es ? "Este proyecto tiene un reclamo de Garantía Sevrii abierto. Sevrii tiene que cerrarlo primero (sevrii@sevrii.com)." : "This project has an open Sevrii Guarantee claim. Sevrii has to close it first (sevrii@sevrii.com)." };
  const photos = await deleteBusinessForUser(user.id, projectId);
  if (photos === null) return { error: "invalid" };
  if (photos.length && process.env.BLOB_READ_WRITE_TOKEN) {
    try {
      await del(photos);
    } catch (err) {
      console.error("[project] could not delete photos", (err as Error)?.message);
    }
  }
  const next = await getBusinessByUserId(user.id);
  if (next) await setActiveProject(next.id);
  else (await cookies()).delete(PROJECT_COOKIE);
  revalidatePath("/dashboard");
  if (from === "profiles") revalidatePath("/perfiles");
  redirect(next ? (from === "profiles" ? "/perfiles" : "/dashboard?view=projects") : "/start");
}

// ---------- Public page analytics (best-effort, no auth — called by visitors) ----------

export async function trackContactClickAction(businessId: string, channel: "call" | "text" | "whatsapp") {
  try {
    if (typeof businessId !== "string" || businessId.length > 64) return;
    if (channel !== "call" && channel !== "text" && channel !== "whatsapp") return;
    // Count at most 3 clicks per visitor (IP) per business and channel per hour.
    if (!(await allow(`click:${channel}:${await clientIp()}:${businessId}`, 3, 60 * 60))) return;
    await incrementContactClick(businessId, channel);
  } catch {
    // Never let a tracking failure affect the visitor's link.
  }
}

// Kept for pages still loaded in a visitor's browser from before the update.
export async function trackWhatsappClickAction(businessId: string) {
  return trackContactClickAction(businessId, "whatsapp");
}

// ---------- "Report this page" (public, no auth) ----------
const REPORT_REASONS = ["offplatform", "fraud", "fake", "impersonation", "illegal", "other"] as const;

export async function reportPageAction(
  slug: string,
  reason: string,
  details: string
): Promise<{ ok: boolean; error?: "rate" | "invalid" }> {
  if (!(REPORT_REASONS as readonly string[]).includes(reason)) return { ok: false, error: "invalid" };
  if (!(await allow(`report:${await clientIp()}`, 5, 60 * 60))) return { ok: false, error: "rate" };
  const business = await getBusinessBySlug(String(slug || "").slice(0, 120));
  if (!business) return { ok: false, error: "invalid" };
  await createPageReport(business.id, reason, String(details || "").trim().slice(0, 2000) || null);
  // "Me pidió pagar por fuera de Sevrii": also counts in Sevrii's internal panel.
  if (reason === "offplatform") await recordFlag({ businessId: business.id, source: "report", term: "reporte", snippet: String(details || "").trim().slice(0, 400) }).catch(() => {});
  console.warn("[report] page reported", business.slug, reason);
  return { ok: true };
}

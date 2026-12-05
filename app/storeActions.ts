"use server";

import { BRAIN_OFF } from "@/lib/brainOff";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { del, head, put } from "@vercel/blob";
import { getCurrentUser } from "@/lib/session";
import {
  addService,
  deleteService,
  getBusinessById,
  listServices,
  updateBusinessAccent,
  updateBusinessDetails,
  updateBusinessWhatsapp,
  appendGalleryPhoto,
  patchBusinessSite,
  mergeBusinessSite,
  updateService,
  type BusinessRow,
  type ServiceRow,
} from "@/lib/db";
import { isOurBlob, ownsBlob, LIMITS, normalizePhone, publishGaps, startLayout, START_MODES, type PageDesign, type PublishGap, type SiteData } from "@/lib/site";
import { pageMatchesPlan, planReadyForStore } from "@/lib/planToStore";
import { allow, LIMITS as RATE } from "@/lib/guard";
import { addChatMessage, listChatMessages } from "@/lib/db";
import { agentAreaGreeting, runStoreChatTurn, storeGreeting } from "@/lib/storeAgent";
import { limitsFor, limitsForUserId } from "@/lib/billing";
import { publishBusiness } from "@/lib/marketplace";
import { chatGate, gateLimit, gateMessage, runForUser } from "@/lib/usage";
import type { LimitInfo } from "@/lib/upgrade";
import { getLang } from "@/lib/lang";
import { getDict } from "@/lib/i18n";
import { changePageLink, isPlaceholderName, renameProject } from "@/lib/projectName";
import { fillStoreFromPlan } from "@/lib/storeFill";

async function requireBusiness(): Promise<BusinessRow> {
  const user = await getCurrentUser();
  if (!user || !user.business) redirect("/login");
  return user.business;
}

function clip(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function refresh(slug: string) {
  revalidatePath("/dashboard");
  revalidatePath(`/site/${slug}`);
}

export type StoreFormInput = {
  name: string;
  headline: string;
  pitch: string;
  category: string;
  city: string;
  serviceArea: string;
  hours: string;
  phone: string;
  textEnabled: boolean;
  whatsapp: string;
  licenseNumber: string;
  licenseState: string;
  noLicenseNeeded: boolean;
  insured: boolean;
  spanish: boolean;
  yearsInBusiness: string;
  googleReviewsUrl: string;
  highlights: string[];
  faq: { q: string; a: string }[];
  accentColor: string;
  lang: "es" | "en";
};

export type StoreSaveResult =
  | { ok: true; business: BusinessRow; services: ServiceRow[] }
  | { ok: false; error: "phone" | "whatsapp" | "name" | "rate" };

export async function saveStoreAction(input: StoreFormInput): Promise<StoreSaveResult> {
  const business = await requireBusiness();
  if (!(await allow(`store-save:${business.id}`, 60, 60 * 10))) return { ok: false, error: "rate" };

  const name = clip(input.name, LIMITS.name);
  if (!name) return { ok: false, error: "name" };

  const phoneRaw = clip(input.phone, 30);
  // A national number gets the owner's country code (not +1 outside the US).
  const country = business.plan.profile.country || undefined;
  const phone = phoneRaw ? normalizePhone(phoneRaw, country) : "";
  if (phoneRaw && !phone) return { ok: false, error: "phone" };

  const waRaw = clip(input.whatsapp, 30);
  const wa = waRaw ? normalizePhone(waRaw, country) : "";
  if (waRaw && !wa) return { ok: false, error: "whatsapp" };

  // Only the fields this form edits are written, so photos or a video that
  // finished uploading meanwhile are never erased by this save.
  const formPatch: Partial<SiteData> = {
    headline: input.headline,
    phone: phone || "",
    textEnabled: input.textEnabled,
    serviceArea: input.serviceArea,
    hours: input.hours,
    licenseNumber: input.licenseNumber,
    licenseState: input.licenseState,
    noLicenseNeeded: input.noLicenseNeeded,
    insured: input.insured,
    spanish: input.spanish,
    yearsInBusiness: input.yearsInBusiness,
    googleReviewsUrl: input.googleReviewsUrl,
    highlights: input.highlights,
    faq: input.faq,
    lang: input.lang,
  } as unknown as Partial<SiteData>;

  await updateBusinessDetails(business.id, {
    name,
    pitch: clip(input.pitch, LIMITS.pitch) || business.pitch,
    category: clip(input.category, 60) || business.category,
    city: clip(input.city, 80) || null,
  });
  await updateBusinessWhatsapp(business.id, wa || "");
  if (/^#[0-9a-fA-F]{6}$/.test(input.accentColor)) await updateBusinessAccent(business.id, input.accentColor);
  await mergeBusinessSite(business.id, business.site, formPatch);

  const fresh = (await getBusinessById(business.id))!;
  refresh(fresh.slug);
  return { ok: true, business: fresh, services: await listServices(business.id) };
}

export async function saveServiceAction(input: {
  id?: string;
  name: string;
  price: string;
  description: string;
}): Promise<ServiceRow[]> {
  const business = await requireBusiness();
  const name = clip(input.name, LIMITS.serviceName);
  const price = clip(input.price, LIMITS.servicePrice) || null;
  const description = clip(input.description, LIMITS.serviceDescription) || null;
  const current = await listServices(business.id);
  if (input.id) {
    // Ownership: the service must belong to this business.
    if (!current.some((s) => s.id === input.id)) return current;
    if (!name) return current;
    await updateService(input.id, { name, price, description });
  } else {
    if (!name || current.length >= 30) return current;
    await addService(business.id, name, price ?? undefined, description ?? undefined, current.length);
  }
  refresh(business.slug);
  return listServices(business.id);
}

export async function deleteServiceAction(id: string): Promise<ServiceRow[]> {
  const business = await requireBusiness();
  const current = await listServices(business.id);
  if (current.some((s) => s.id === id)) await deleteService(id);
  refresh(business.slug);
  return listServices(business.id);
}

export async function setPublishedAction(
  publish: boolean
): Promise<{ ok: boolean; gaps: PublishGap[]; business: BusinessRow; upgrade?: "starter" }> {
  const business = await requireBusiness();
  const user = await getCurrentUser();
  if (publish && user && !limitsFor(user).canPublish) return { ok: false, gaps: [], business, upgrade: "starter" };
  const services = await listServices(business.id);
  const gaps = publishGaps({
    category: business.category,
    whatsapp: business.whatsapp,
    site: business.site,
    serviceCount: services.length,
  });
  if (publish && gaps.length > 0) return { ok: false, gaps, business };
  const fresh = await runForUser(business.userId, () => publishBusiness(business.id, publish), "publish");
  refresh(fresh.slug);
  return { ok: true, gaps: [], business: fresh };
}

const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export type UploadResult =
  | { ok: true; business: BusinessRow }
  | { ok: false; error: "unavailable" | "tooBig" | "badType" | "failed" | "galleryFull" | "rate" };

export async function uploadStoreImageAction(formData: FormData): Promise<UploadResult> {
  const business = await requireBusiness();
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { ok: false, error: "unavailable" };
  if (!(await allow(`upload:${business.id}`, 30, 60 * 60))) return { ok: false, error: "rate" };

  const kind = String(formData.get("kind") || "");
  const file = formData.get("file");
  if (!(file instanceof File) || !["logo", "cover", "gallery"].includes(kind)) return { ok: false, error: "failed" };
  const ext = IMAGE_TYPES[file.type];
  if (!ext) return { ok: false, error: "badType" };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "tooBig" };
  if (kind === "gallery" && business.site.gallery.length >= LIMITS.gallery) return { ok: false, error: "galleryFull" };

  try {
    const blob = await put(`stores/${business.id}/${kind}-${Date.now()}.${ext}`, file, {
      access: "public",
      contentType: file.type,
      addRandomSuffix: true,
    });
    if (kind === "logo") {
      await patchBusinessSite(business.id, { logoUrl: blob.url });
      if (business.site.logoUrl) await dropBlob(business.site.logoUrl, business.id);
    } else if (kind === "cover") {
      await patchBusinessSite(business.id, { coverUrl: blob.url });
      // The old main photo stays on the page, in the gallery.
      const old = business.site.coverUrl;
      if (old && !(await appendGalleryPhoto(business.id, old, LIMITS.gallery))) await dropBlob(old, business.id);
    } else if (!(await appendGalleryPhoto(business.id, blob.url, LIMITS.gallery))) {
      await dropBlob(blob.url, business.id);
      return { ok: false, error: "galleryFull" };
    }
  } catch (err) {
    console.error("[store] upload failed", err);
    return { ok: false, error: "failed" };
  }
  const fresh = (await getBusinessById(business.id))!;
  refresh(fresh.slug);
  return { ok: true, business: fresh };
}

// A package's photo (the price carousel): uploaded to this business's folder,
// not added to the gallery. The URL is saved with the package.
export async function uploadServiceImageAction(formData: FormData): Promise<{ ok: true; url: string } | { ok: false; error: "unavailable" | "tooBig" | "badType" | "failed" | "rate" }> {
  const business = await requireBusiness();
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { ok: false, error: "unavailable" };
  if (!(await allow(`upload:${business.id}`, 30, 60 * 60))) return { ok: false, error: "rate" };
  const file = formData.get("file");
  if (!(file instanceof File)) return { ok: false, error: "failed" };
  const ext = IMAGE_TYPES[file.type];
  if (!ext) return { ok: false, error: "badType" };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "tooBig" };
  try {
    const blob = await put(`stores/${business.id}/service-${Date.now()}.${ext}`, file, { access: "public", contentType: file.type, addRandomSuffix: true });
    return { ok: true, url: blob.url };
  } catch (err) {
    console.error("[store] service photo upload failed", err);
    return { ok: false, error: "failed" };
  }
}

// Deletes a file, but only one inside this business's own folder.
async function dropBlob(url: string, businessId: string) {
  if (!url || !ownsBlob(url, businessId) || !process.env.BLOB_READ_WRITE_TOKEN) return;
  // Never delete a file the page still shows somewhere (e.g. it's also the owner's photo).
  const s = (await getBusinessById(businessId))?.site;
  if (s && [s.logoUrl, s.ownerPhotoUrl, s.coverUrl, s.videoUrl, ...s.gallery].includes(url)) return;
  try {
    await del(url);
  } catch {
    // The page no longer uses it; a leftover file is harmless.
  }
}

// The browser uploads the video straight to storage (app/api/upload); this
// saves it on the page. Only videos in this project's own folder are accepted.
export async function setStoreVideoAction(url: string): Promise<{ ok: boolean; business: BusinessRow }> {
  const business = await requireBusiness();
  let path = "";
  try {
    path = new URL(url).pathname;
  } catch {
    return { ok: false, business };
  }
  if (!isOurBlob(url) || !path.startsWith(`/stores/${business.id}/video-`)) return { ok: false, business };
  // head() only finds files in Sevrii's own storage, and tells us it's a video.
  try {
    const info = await head(url);
    if (!info.contentType.startsWith("video/")) return { ok: false, business };
  } catch {
    return { ok: false, business };
  }
  const old = business.site.videoUrl;
  await patchBusinessSite(business.id, { videoUrl: url });
  if (old && old !== url) await dropBlob(old, business.id);
  const fresh = (await getBusinessById(business.id))!;
  refresh(fresh.slug);
  return { ok: true, business: fresh };
}

// ---------- Store chat (the whole Store tab is this conversation) ----------

export type StoreChatResponse = {
  messages: { id: string; role: string; content: string }[];
  business: BusinessRow;
  services: ServiceRow[];
  limit?: LimitInfo | null;
  notice?: string;
};

// area "agent" = the Agente section of the panel: the same builder, its own
// conversation, focused on the agent (the sales page stays in Store).
export async function sendStoreChatAction(message: string, area: "store" | "agent" = "store"): Promise<StoreChatResponse> {
  const business = await requireBusiness();
  const lang = await getLang();
  const t = getDict(lang).dashboard;
  const text = String(message || "").trim();
  const channel = area === "agent" ? "agent" : "store";
  let history = await listChatMessages(business.id, channel);

  const respond = async (b: BusinessRow) => ({
    messages: (await listChatMessages(business.id, channel)).map((m) => ({ id: m.id, role: m.role, content: m.content })),
    business: b,
    services: await listServices(business.id),
  });

  if (!text) return respond(business);
  // The store opens only after the Brain's strategy is approved (checked here too).
  if (!BRAIN_OFF && !business.published && business.plan.stage !== "approved")
    return { ...(await respond(business)), notice: lang === "es" ? "Tu tienda se abre cuando apruebes tu estrategia en el Cerebro." : "Your store opens once you approve your strategy in the Brain." };

  if (history.length === 0) {
    await addChatMessage(business.id, channel, "ai", channel === "agent" ? agentAreaGreeting(lang, business) : storeGreeting(lang, business, (await listServices(business.id)).length));
    history = await listChatMessages(business.id, channel);
  }

  // Over a limit: nothing is saved in the chat (so it never repeats); the
  // owner gets the upgrade window and their text stays in the box.
  if (text.length > RATE.aiMaxChars) return { ...(await respond(business)), notice: t.aiTooLong };
  const reason = await chatGate(business.userId);
  if (reason) {
    const limit = await gateLimit(business.userId, reason);
    return { ...(await respond(business)), ...(limit ? { limit } : { notice: gateMessage(reason, t) }) };
  }

  await addChatMessage(business.id, channel, "user", text);
  const canPublish = (await limitsForUserId(business.userId)).canPublish;
  const result = await runForUser(business.userId, () => runStoreChatTurn({
    business,
    canPublish,
    reload: async () => (await getBusinessById(business.id))!,
    history: history.slice(-16).map((m) => ({
      role: (m.role === "user" ? "user" : "assistant") as "user" | "assistant",
      content: m.content.slice(0, RATE.aiMaxChars),
    })),
    message: text.startsWith("📷 ")
      ? `${lang === "es" ? "Subí una foto" : "I uploaded a photo"}: ${text.slice(3).trim()}`
      : text.startsWith("🎥 ")
        ? lang === "es"
          ? "Subí mi video (ya quedó puesto en la página, primero en la galería)."
          : "I uploaded my video (it's already on the page, first in the gallery)."
        : text,
    lang,
    area: channel,
  }), "store_chat", true);
  await addChatMessage(business.id, channel, "ai", result.reply);
  refresh(result.business.slug);
  return respond(result.business);
}

// "Build my page from my expediente" in the Store tab.
export async function fillStoreFromPlanAction(): Promise<{
  ok: boolean;
  business: BusinessRow;
  services: ServiceRow[];
  messages: { id: string; role: string; content: string }[];
}> {
  const business = await requireBusiness();
  const lang = await getLang();
  const ok = (await allow(`fillplan:${business.id}`, 20, 60 * 60)) && (await fillStoreFromPlan(business.id, lang)).filled;
  const fresh = (await getBusinessById(business.id)) ?? business;
  if (ok) refresh(fresh.slug);
  return {
    ok,
    business: fresh,
    services: await listServices(business.id),
    messages: (await listChatMessages(business.id, "store")).map((m) => ({ id: m.id, role: m.role, content: m.content })),
  };
}

// Creating the store: the owner picks how to start (Sevrii's ready-to-sell
// template, a design from the gallery, or a blank page). The content is always
// the strategy approved in the Brain: nothing is invented here.
export async function chooseStartAction(mode: string, design?: string): Promise<{
  ok: boolean;
  business: BusinessRow;
  services: ServiceRow[];
  messages: { id: string; role: string; content: string }[];
}> {
  const business = await requireBusiness();
  const lang = await getLang();
  // Every page starts from Sevrii's fixed template now (no gallery, no blank start).
  void design;
  const valid = (START_MODES as readonly string[]).includes(mode);
  mode = "ready";
  const pick: PageDesign = "classic";
  // The store opens only after the strategy is approved (same gate as the screen).
  const open = BRAIN_OFF || business.published || business.plan.stage === "approved";
  let ok = false;
  // Already chosen (a second tab, a double tap): nothing is redone, so the
  // owner's layout and texts since then are never reset.
  if (business.site.start) ok = true;
  else if (valid && open && (await allow(`start:${business.id}`, 20, 60 * 60))) {
    // The page is built from what was approved, if it doesn't have it yet. A
    // page the owner already worked on in the Store chat (an older draft) is
    // never overwritten here: a newer plan shows the "Actualizar mi página"
    // banner instead, so they decide.
    if (planReadyForStore(business.plan) && !pageMatchesPlan(business.site.fromPlan, business.plan)) {
      const ownerWorked = (await listChatMessages(business.id, "store")).some((m) => m.role === "user");
      await fillStoreFromPlan(business.id, lang, { onlyIfEmpty: ownerWorked, quiet: true });
    }
    const fresh = (await getBusinessById(business.id)) ?? business;
    await mergeBusinessSite(business.id, fresh.site, startLayout(mode as "ready" | "template" | "blank", pick));
    const es = lang === "es";
    const now = await listServices(business.id);
    const empty = !fresh.site.headline && now.length === 0;
    // Packages that came with a market reference have no price on the page yet.
    const unpriced = now.filter((s) => !(s.price ?? "").trim()).length;
    const ask = unpriced
      ? es
        ? ` ${unpriced === 1 ? "Un paquete todavía no tiene precio" : `${unpriced} paquetes todavía no tienen precio`}: dime cuánto cobras tú y lo pongo.`
        : ` ${unpriced === 1 ? "One package has no price yet" : `${unpriced} packages have no price yet`}: tell me what you charge and I'll add it.`
      : "";
    const note = empty
      ? es
        ? BRAIN_OFF
          ? "Tu página está creada. Dime qué servicio vendes y cuánto cobras, y la armo contigo."
          : "Tu página está creada, pero tu estrategia del Cerebro todavía no tiene lo necesario para llenarla. Dime qué servicio vendes y cuánto cobras, y la armo contigo."
        : BRAIN_OFF
          ? "Your page is created. Tell me what service you sell and what you charge, and I'll build it with you."
          : "Your page is created, but your Brain strategy doesn't have enough to fill it yet. Tell me what service you sell and what you charge, and I'll build it with you."
      : mode === "blank"
        ? es
          ? "Empezamos con tu página en blanco. Dime qué quieres poner primero (por ejemplo tus paquetes y precios, cómo trabajas o tus preguntas frecuentes) y lo agrego con lo que aprobaste en el Cerebro. A la derecha ves tu página tal como va quedando."
          : "We're starting from a blank page. Tell me what to add first (for example your packages and prices, how you work or your FAQ) and I'll add it with what you approved in the Brain. On the right you see your page as it takes shape."
        : es
          ? "Tu página ya está armada con lo que aprobaste en el Cerebro. Revísala en la vista previa y dime aquí lo que quieras cambiar, o súbeme fotos y video reales de tu trabajo con el botón +."
          : "Your page is built with what you approved in the Brain. Check it in the preview and tell me here what you'd like to change, or send me real photos and video of your work with the + button.";
    // The page was already built when the strategy was approved and the chat
    // says so ("¡Listo! Armé tu página…", with what is still missing): the same
    // news isn't given twice. A blank or empty start still gets its own message.
    const chat = await listChatMessages(business.id, "store");
    const alreadyTold = !empty && mode !== "blank" && chat.length > 0 && !chat.some((m) => m.role === "user");
    if (!alreadyTold) await addChatMessage(business.id, "store", "ai", `${note}${empty ? "" : ask}`);
    ok = true;
  }
  const fresh = (await getBusinessById(business.id)) ?? business;
  if (ok) refresh(fresh.slug);
  return {
    ok,
    business: fresh,
    services: await listServices(business.id),
    messages: (await listChatMessages(business.id, "store")).map((m) => ({ id: m.id, role: m.role, content: m.content })),
  };
}

// The Store as it is now on the server (the Brain may have built the page and
// written its first message after this screen was loaded).
// Creating the page from the required fields (like a product listing on
// Amazon): title, description, main photo (+ more photos and a video, uploaded
// before with uploadStoreImageAction / setStoreVideoAction), at least one
// package with its price, and the offer (or "no offer"). The first screen is
// Sevrii's fixed template; the sections below are built later with the chat.
export type CreatePageInput = {
  name: string;
  headline: string;
  pitch: string;
  mainPhoto: string;
  packages: { name: string; price: string; description: string; imageUrl?: string }[];
  offer: null | { label: string; oldPrice: string; newPrice: string; endsAt: string };
};
export type CreatePageResult =
  | { ok: true; business: BusinessRow; services: ServiceRow[]; messages: { id: string; role: string; content: string }[] }
  | { ok: false; missing: ("headline" | "pitch" | "photo" | "packages" | "offer")[] };

export async function createPageAction(input: CreatePageInput): Promise<CreatePageResult> {
  const business = await requireBusiness();
  const lang = await getLang();
  const es = lang === "es";
  const headline = clip(input?.headline, LIMITS.headline);
  const pitch = clip(input?.pitch, LIMITS.pitch);
  const packages = (Array.isArray(input?.packages) ? input.packages : [])
    .map((p) => ({
      name: clip(p?.name, LIMITS.serviceName),
      price: clip(p?.price, LIMITS.servicePrice),
      description: clip(p?.description, LIMITS.serviceDescription),
      // Only a photo uploaded to this business's own folder.
      imageUrl: typeof p?.imageUrl === "string" && ownsBlob(p.imageUrl, business.id) ? p.imageUrl : "",
    }))
    .filter((p) => p.name && p.price)
    .slice(0, 12);
  const offer = input?.offer && clip(input.offer.label, LIMITS.offerLabel)
    ? { label: clip(input.offer.label, LIMITS.offerLabel), oldPrice: clip(input.offer.oldPrice, LIMITS.offerPrice), newPrice: clip(input.offer.newPrice, LIMITS.offerPrice), endsAt: clip(input.offer.endsAt, 40) }
    : null;
  const fresh0 = (await getBusinessById(business.id)) ?? business;
  const photos = [fresh0.site.coverUrl, ...fresh0.site.gallery].filter(Boolean);
  const missing: ("headline" | "pitch" | "photo" | "packages" | "offer")[] = [];
  if (!headline) missing.push("headline");
  if (!pitch) missing.push("pitch");
  if (!photos.length) missing.push("photo");
  if (!packages.length) missing.push("packages");
  // The offer is a required choice: one with its text, or explicitly none.
  if (input?.offer !== null && !offer) missing.push("offer");
  if (missing.length) return { ok: false, missing };
  if (!(await allow(`createpage:${business.id}`, 20, 60 * 60))) return { ok: false, missing: [] };

  const name = clip(input?.name, LIMITS.name);
  if (name && !isPlaceholderName(name)) await renameProject(fresh0, name);
  await updateBusinessDetails(business.id, { pitch });
  // The main photo goes first in the gallery.
  const main = String(input?.mainPhoto || "");
  const gallery = main && fresh0.site.gallery.includes(main) ? [main, ...fresh0.site.gallery.filter((g) => g !== main)] : fresh0.site.gallery;
  await mergeBusinessSite(business.id, fresh0.site, {
    headline,
    offer,
    gallery,
    start: "ready",
    design: "classic",
    hidden: [],
    // Saying "no offer" here is an answer: the chat doesn't push one again.
    declined: offer ? fresh0.site.declined.filter((d) => d !== "offer") : [...new Set([...fresh0.site.declined, "offer"])],
  });
  // The packages typed here are the page's packages (a second submit replaces them).
  const current = await listServices(business.id);
  for (const s of current) await deleteService(s.id);
  for (const [i, p] of packages.entries()) await addService(business.id, p.name, p.price, p.description || undefined, i, p.imageUrl || undefined);

  const done = es
    ? "¡Tu página está creada! Arriba ya tiene tu foto, tu título, tu descripción, tus paquetes con precio" + (offer ? ", tu oferta" : "") + " y el chat para que te escriban. Ahora armemos las secciones de abajo para que venda más: dime cómo trabajas, qué incluye tu servicio o qué preguntas te hacen tus clientes, y yo escribo el texto. También puedes subirme más fotos o un video con el botón +."
    : "Your page is created! The top already has your photo, title, description, packages with prices" + (offer ? ", your offer" : "") + " and the chat so customers can write to you. Now let's build the sections below so it sells more: tell me how you work, what your service includes or what customers usually ask, and I'll write the copy. You can also send me more photos or a video with the + button.";
  await addChatMessage(business.id, "store", "ai", done);
  const fresh = (await getBusinessById(business.id))!;
  refresh(fresh.slug);
  return { ok: true, business: fresh, services: await listServices(business.id), messages: await listChatMessages(business.id, "store") };
}

export async function loadStoreAction(): Promise<{
  business: BusinessRow;
  services: ServiceRow[];
  messages: { id: string; role: string; content: string }[];
}> {
  const business = await requireBusiness();
  return {
    business,
    services: await listServices(business.id),
    messages: (await listChatMessages(business.id, "store")).map((m) => ({ id: m.id, role: m.role, content: m.content })),
  };
}

// ---------- Service agent (the page chat delivers the service) ----------
export async function setAgentEnabledAction(on: boolean): Promise<{ ok: boolean; business: BusinessRow; missing: string[] }> {
  const business = await requireBusiness();
  const { agentMissing, parseServiceAgent, taskMissing } = await import("@/lib/serviceAgentConfig");
  const { setServiceAgent } = await import("@/lib/db");
  // Switching on needs the complete task it does end to end (no task, no agent).
  const missing = on ? [...agentMissing(business.serviceAgent), ...taskMissing(business.serviceAgent.task).map((x) => `task.${x}`)] : [];
  if (missing.length) return { ok: false, business, missing };
  await setServiceAgent(business.id, parseServiceAgent({ ...business.serviceAgent, enabled: on }));
  const fresh = (await getBusinessById(business.id))!;
  refresh(fresh.slug);
  return { ok: true, business: fresh, missing: [] };
}

export type AgentSales = { count: number; totalCents: number; active: number; recent: { title: string; amountCents: number; email: string | null; createdAt: string; billing: string }[] };

export async function agentSalesAction(): Promise<AgentSales> {
  const business = await requireBusiness();
  const { listAgentAccess } = await import("@/lib/db");
  const rows = await listAgentAccess(business.id, 100);
  const now = Date.now();
  return {
    count: rows.length,
    totalCents: rows.reduce((n, r) => n + r.amountCents, 0),
    active: rows.filter((r) => r.status === "active" && new Date(r.endsAt).getTime() > now).length,
    recent: rows.slice(0, 5).map((r) => ({ title: r.title, amountCents: r.amountCents, email: r.email, createdAt: r.createdAt, billing: r.billing })),
  };
}

// The link to show the draft page to someone before publishing (it only
// opens this page; chat, orders and payments switch on when it's published).
// The owner picks the page's link (sevrii.com/site/<link>). A published page's
// old link keeps working: it redirects to the new one.
export async function changePageLinkAction(link: string): Promise<{ ok: true; slug: string } | { ok: false; error: "invalid" | "taken" | "same" | "limit" }> {
  const business = await requireBusiness();
  if (!(await allow(`link:${business.id}`, 10, 60 * 60))) return { ok: false, error: "limit" };
  const r = await changePageLink(business, String(link ?? "").slice(0, 80));
  if (r.ok) {
    refresh(r.slug);
    revalidatePath(`/site/${business.slug}`);
  }
  return r;
}

export async function previewLinkAction(): Promise<string> {
  const business = await requireBusiness();
  const { previewKey } = await import("@/lib/preview");
  const base = (process.env.SEVRII_SITE_URL || "https://www.sevrii.com").replace(/\/+$/, "");
  return `${base}/site/${business.slug}?vista=${previewKey(business.id)}`;
}

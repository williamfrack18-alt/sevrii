"use server";

import { createHash, randomBytes } from "node:crypto";
import { after } from "next/server";
import { addConvMessage, createConversation, updateConversation, getBusinessById, getBusinessBySlug, getConversationByToken, getConversationForBusiness, getUserById, type BusinessRow, type ConversationRow } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { currentCustomer } from "@/lib/customers";
import { allow, clientIp } from "@/lib/guard";
import { siteUrl } from "@/lib/billing";
import { emailReady, sendEmail, simpleEmail } from "@/lib/email";
import { notifyUser } from "@/lib/notify";
import { pushToUser } from "@/lib/push";
import { answerInterview, createInterview, dailyReady, effectiveStatus, getInterview, roomWindow, type Interview, type InterviewSide } from "@/lib/interviews";

// Video interviews in a Sevrii Work chat (lib/interviews.ts). The company is
// the chat's visitor (signed in with their email); the person looking for work
// is the profile's owner.

export type InterviewView = {
  id: string;
  status: "proposed" | "accepted" | "declined" | "canceled" | "expired" | "over";
  startsAt: string | null;
  mine: boolean; // this viewer proposed the current time
  joinUrl: string | null;
  opensAt: number;
  videoReady: boolean;
};

const hashToken = (t: string) => createHash("sha256").update(`sevrii-chat:${t}`).digest("hex");
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function view(iv: Interview, side: InterviewSide): InterviewView {
  const status = effectiveStatus(iv);
  const join = side === "employer" ? `/entrevista/${iv.id}?k=${iv.visitorKey}` : `/entrevista/${iv.id}`;
  return {
    id: iv.id,
    status,
    startsAt: iv.startsAt,
    mine: iv.proposedBy === side,
    joinUrl: status === "accepted" ? join : null,
    opensAt: roomWindow(iv).opens,
    videoReady: dailyReady(),
  };
}

// A start time from the browser: in the future (or right now), within 60 days.
function cleanStart(v: unknown): string | null | false {
  if (v === null || v === undefined || v === "") return null;
  const t = Date.parse(String(v));
  if (!Number.isFinite(t) || t < Date.now() - 5 * 60 * 1000 || t > Date.now() + 60 * 86400000) return false;
  return new Date(t).toISOString();
}

// The time in words for emails and notices (Sevrii's clients are in the US: Miami time).
function when(startsAt: string | null, es: boolean): string {
  if (!startsAt) return es ? "ahora mismo" : "right now";
  const d = new Date(startsAt);
  const s = d.toLocaleString(es ? "es-US" : "en-US", { timeZone: "America/New_York", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
  return `${es ? "el" : "on"} ${s} (${es ? "hora de Miami" : "Miami time"})`;
}

function calendarLink(iv: Interview, title: string, link: string): string {
  if (!iv.startsAt) return "";
  const f = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const s = Date.parse(iv.startsAt);
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${f(s)}/${f(s + 30 * 60 * 1000)}&details=${encodeURIComponent(link)}`;
}

// ---------- The company (visitor of the job profile) ----------

async function employerContext(slug: string, token: string): Promise<{ b: BusinessRow; conv: ConversationRow; name: string } | null> {
  const b = await getBusinessBySlug(clean(slug, 80));
  if (!b || b.site.kind !== "job" || !b.site.chat) return null;
  const c = await currentCustomer().catch(() => null);
  const t = clean(token, 100);
  if (!c || !t) return null;
  const conv = await getConversationByToken(b.id, hashToken(t));
  if (!conv) return null;
  return { b, conv, name: conv.name || c.name || c.email.split("@")[0] };
}

export async function requestInterviewAction(input: { slug: string; token: string; startsAt: string | null }): Promise<{ ok: boolean; token?: string; error?: "signin" | "time" | "rate" }> {
  let token = clean(input.token, 100);
  // A company that hasn't written yet: the invitation starts the chat.
  if (!token) {
    const b = await getBusinessBySlug(clean(input.slug, 80));
    const c = await currentCustomer().catch(() => null);
    if (!b || b.site.kind !== "job" || !b.site.chat || !c) return { ok: false, error: "signin" };
    if (!(await allow(`vchat:new:${await clientIp()}`, 6, 60 * 60))) return { ok: false, error: "rate" };
    token = randomBytes(24).toString("hex");
    const conv = await createConversation(b.id, hashToken(token));
    await updateConversation(conv.id, { email: c.email, name: c.name || undefined });
  }
  const ctx = await employerContext(input.slug, token);
  if (!ctx) return { ok: false, error: "signin" };
  const startsAt = cleanStart(input.startsAt);
  if (startsAt === false) return { ok: false, error: "time" };
  if (!(await allow(`iv:req:${ctx.conv.id}`, 8, 24 * 60 * 60))) return { ok: false, error: "rate" };
  const { b, conv, name } = ctx;
  const iv = await createInterview({ businessId: b.id, conversationId: conv.id, startsAt, by: "employer" });
  const es = b.site.lang !== "en";
  await addConvMessage(conv.id, "visitor", `🎥 ${es ? "Invitación a entrevista por video" : "Video interview invitation"} [[iv:${iv.id}]]`);
  after(() => tellCandidate(b, iv, es ? `${name} te invitó a una entrevista por video` : `${name} invited you to a video interview`, es
    ? `Quiere hacerte una entrevista por video ${when(startsAt, true)}. Ábrela en tus Conversaciones para aceptarla o proponer otra hora.`
    : `They'd like a video interview ${when(startsAt, false)}. Open it in your Conversations to accept it or suggest another time.`));
  return { ok: true, token };
}

export async function employerInterviewAction(input: { slug: string; token: string; id: string; act?: "accept" | "cancel" }): Promise<InterviewView | null> {
  const ctx = await employerContext(input.slug, input.token);
  if (!ctx) return null;
  let iv = await getInterview(clean(input.id, 40));
  if (!iv || iv.conversationId !== ctx.conv.id) return null;
  if (input.act) {
    if (!(await allow(`iv:act:${iv.id}`, 30, 60 * 60))) return view(iv, "employer");
    const done = await answerInterview(iv, "employer", input.act);
    if (done) {
      iv = done;
      const es = ctx.b.site.lang !== "en";
      const ok = input.act === "accept";
      await addConvMessage(ctx.conv.id, "visitor", ok ? (es ? "✅ Confirmé la entrevista por video." : "✅ I confirmed the video interview.") : es ? "Cancelé la entrevista por video." : "I canceled the video interview.");
      const fin = done;
      after(() => tellCandidate(ctx.b, fin, ok ? (es ? `${ctx.name} confirmó tu entrevista` : `${ctx.name} confirmed your interview`) : es ? `${ctx.name} canceló la entrevista` : `${ctx.name} canceled the interview`, ok
        ? es ? `La entrevista por video es ${when(fin.startsAt, true)}. Entra desde la invitación en tus Conversaciones.` : `The video interview is ${when(fin.startsAt, false)}. Join from the invitation in your Conversations.`
        : es ? "La entrevista por video quedó cancelada." : "The video interview was canceled."));
    }
  }
  return view(iv, "employer");
}

async function tellCandidate(b: BusinessRow, iv: Interview, title: string, body: string): Promise<void> {
  try {
    await notifyUser(b.userId, { kind: "interview", title, body, link: "/dashboard?view=chats", email: true });
    await pushToUser(b.userId, { title, body, url: "/dashboard?view=chats", tag: `iv-${iv.id}` });
  } catch (err) {
    console.error("[interview] notify candidate", (err as Error)?.message);
  }
}

// ---------- The person looking for work (the profile's owner) ----------

async function ownerContext(id: string): Promise<{ b: BusinessRow; conv: ConversationRow; iv: Interview } | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const iv = await getInterview(clean(id, 40));
  if (!iv) return null;
  const b = await getBusinessById(iv.businessId);
  if (!b || b.userId !== user.id) return null;
  const conv = await getConversationForBusiness(b.id, iv.conversationId);
  return conv ? { b, conv, iv } : null;
}

export async function candidateInterviewAction(input: { id: string; act?: "accept" | "propose" | "cancel"; startsAt?: string | null }): Promise<InterviewView | null> {
  const ctx = await ownerContext(input.id);
  if (!ctx) return null;
  let iv = ctx.iv;
  if (input.act) {
    if (!(await allow(`iv:act:${iv.id}`, 30, 60 * 60))) return view(iv, "candidate");
    let startsAt: string | null = null;
    if (input.act === "propose") {
      const s = cleanStart(input.startsAt);
      if (!s) return view(iv, "candidate");
      startsAt = s;
    }
    const done = await answerInterview(iv, "candidate", input.act, startsAt);
    if (done) {
      iv = done;
      const es = ctx.b.site.lang !== "en";
      const msg =
        input.act === "accept"
          ? es ? "✅ Acepté la entrevista por video." : "✅ I accepted the video interview."
          : input.act === "propose"
            ? es ? "🕒 Te propuse otra hora para la entrevista: mírala en la invitación." : "🕒 I suggested another time for the interview: see the invitation."
            : es ? "No puedo en esa hora. Escríbeme y buscamos otra." : "I can't make that time. Message me and we'll find another.";
      await addConvMessage(ctx.conv.id, "owner", msg);
      const fin = done;
      after(() => tellEmployer(ctx.b, ctx.conv, fin, input.act!));
    }
  }
  return view(iv, "candidate");
}

// The company hears by email (the address they signed in with).
async function tellEmployer(b: BusinessRow, conv: ConversationRow, iv: Interview, act: "accept" | "propose" | "cancel"): Promise<void> {
  try {
    if (!conv.email || !emailReady()) return;
    const es = b.site.lang !== "en";
    const who = b.name;
    const roomLink = `${siteUrl()}/entrevista/${iv.id}?k=${iv.visitorKey}`;
    const chatLink = `${siteUrl()}/site/${b.slug}`;
    const t =
      act === "accept"
        ? {
            subject: es ? `${who} aceptó la entrevista por video` : `${who} accepted the video interview`,
            intro: es ? `La entrevista por video es ${when(iv.startsAt, true)}. Entra con este botón a la hora (se abre 10 minutos antes). No hay que instalar nada.` : `The video interview is ${when(iv.startsAt, false)}. Join with this button at that time (it opens 10 minutes before). Nothing to install.`,
            button: es ? "Entrar a la entrevista" : "Join the interview",
            url: roomLink,
          }
        : act === "propose"
          ? {
              subject: es ? `${who} propuso otra hora para la entrevista` : `${who} suggested another time for the interview`,
              intro: es ? `Propone hacer la entrevista por video ${when(iv.startsAt, true)}. Ábrela en el chat de su perfil para confirmarla.` : `They suggest the video interview ${when(iv.startsAt, false)}. Open the chat on their profile to confirm it.`,
              button: es ? "Abrir el chat" : "Open the chat",
              url: chatLink,
            }
          : {
              subject: es ? `${who} no puede en esa hora` : `${who} can't make that time`,
              intro: es ? "No puede hacer la entrevista en esa hora. Escríbele en el chat de su perfil para buscar otra." : "They can't do the interview at that time. Message them on their profile to find another.",
              button: es ? "Abrir el chat" : "Open the chat",
              url: chatLink,
            };
    const cal = act === "accept" ? calendarLink(iv, es ? `Entrevista por video con ${who} (Sevrii)` : `Video interview with ${who} (Sevrii)`, roomLink) : "";
    const { html, text } = simpleEmail({
      title: t.subject,
      intro: t.intro,
      button: t.button,
      url: t.url,
      outro: cal ? `${es ? "Guárdala en tu calendario" : "Save it to your calendar"}: ${cal}` : es ? "Sevrii · Entrevistas por video" : "Sevrii · Video interviews",
    });
    await sendEmail(conv.email, t.subject, html, text);
  } catch (err) {
    console.error("[interview] email employer", (err as Error)?.message);
  }
}

// Owner side of the email, for an accepted interview: what to save in the calendar.
export async function candidateCalendarAction(id: string): Promise<string> {
  const ctx = await ownerContext(id);
  if (!ctx || ctx.iv.status !== "accepted") return "";
  const owner = await getUserById(ctx.b.userId);
  const es = (owner?.lang || ctx.b.site.lang) !== "en";
  return calendarLink(ctx.iv, es ? `Entrevista por video (${ctx.conv.name || "Sevrii"})` : `Video interview (${ctx.conv.name || "Sevrii"})`, `${siteUrl()}/entrevista/${ctx.iv.id}`);
}

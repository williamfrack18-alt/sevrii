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
import { answerInterview, createInterview, dailyReady, effectiveStatus, getInterview, listInterviews, roomWindow, type Interview, type InterviewSide } from "@/lib/interviews";

// Video interviews in a Sevrii Work chat, and video calls on a service page
// (lib/interviews.ts, same flow). The company (or the customer) is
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
  // "service": a customer's video call with a business (same flow, other words).
  kind: "job" | "service";
  // The call already happened (its time passed after being accepted): the owner
  // of a service page can send the payment link.
  done: boolean;
};

const hashToken = (t: string) => createHash("sha256").update(`sevrii-chat:${t}`).digest("hex");
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function view(iv: Interview, side: InterviewSide, kind: "job" | "service" = "job"): InterviewView {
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
    kind,
    done: (status === "accepted" || status === "over") && Date.now() >= roomWindow(iv).opens + 10 * 60 * 1000 + 5 * 60 * 1000,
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

// The words change with the page: a job profile has interviews, a service page video calls.
const kindOf = (b: BusinessRow): "job" | "service" => (b.site.kind === "job" ? "job" : "service");
const W = (b: BusinessRow, es: boolean) =>
  kindOf(b) === "job"
    ? { the: es ? "la entrevista por video" : "the video interview", noun: es ? "entrevista" : "interview", invite: es ? "Invitación a entrevista por video" : "Video interview invitation" }
    : { the: es ? "la videollamada" : "the video call", noun: es ? "videollamada" : "video call", invite: es ? "Solicitud de videollamada" : "Video call request" };

// ---------- The company (visitor of the job profile) or the customer (service page) ----------

// The chat's own token proves it's this visitor's chat (answering or joining a
// call needs nothing else); asking for a new one also needs them signed in.
async function employerContext(slug: string, token: string, needSignIn = false): Promise<{ b: BusinessRow; conv: ConversationRow; name: string } | null> {
  const b = await getBusinessBySlug(clean(slug, 80));
  if (!b || !b.site.chat) return null;
  const c = await currentCustomer().catch(() => null);
  const t = clean(token, 100);
  if (!t || (needSignIn && !c)) return null;
  const conv = await getConversationByToken(b.id, hashToken(t));
  if (!conv) return null;
  const es = b.site.lang !== "en";
  return { b, conv, name: conv.name || c?.name || c?.email.split("@")[0] || (es ? "Un cliente" : "A customer") };
}

export async function requestInterviewAction(input: { slug: string; token: string; startsAt: string | null }): Promise<{ ok: boolean; token?: string; error?: "signin" | "time" | "rate" }> {
  let token = clean(input.token, 100);
  // A company that hasn't written yet: the invitation starts the chat.
  if (!token) {
    const b = await getBusinessBySlug(clean(input.slug, 80));
    const c = await currentCustomer().catch(() => null);
    if (!b || !b.site.chat || !c) return { ok: false, error: "signin" };
    if (!(await allow(`vchat:new:${await clientIp()}`, 6, 60 * 60))) return { ok: false, error: "rate" };
    token = randomBytes(24).toString("hex");
    const conv = await createConversation(b.id, hashToken(token));
    await updateConversation(conv.id, { email: c.email, name: c.name || undefined });
  }
  const ctx = await employerContext(input.slug, token, true);
  if (!ctx) return { ok: false, error: "signin" };
  const startsAt = cleanStart(input.startsAt);
  if (startsAt === false) return { ok: false, error: "time" };
  if (!(await allow(`iv:req:${ctx.conv.id}`, 8, 24 * 60 * 60))) return { ok: false, error: "rate" };
  const { b, conv, name } = ctx;
  // A customer who chatted before signing in: their email now reaches the conversation.
  if (!conv.email) {
    const c = await currentCustomer().catch(() => null);
    if (c) await updateConversation(conv.id, { email: c.email, name: conv.name || c.name || undefined });
  }
  const iv = await createInterview({ businessId: b.id, conversationId: conv.id, startsAt, by: "employer" });
  const es = b.site.lang !== "en";
  const w = W(b, es);
  await addConvMessage(conv.id, "visitor", `🎥 ${w.invite} [[iv:${iv.id}]]`);
  const job = kindOf(b) === "job";
  after(() => tellCandidate(b, iv, job ? (es ? `${name} te invitó a una entrevista por video` : `${name} invited you to a video interview`) : !startsAt ? (es ? `📹 ${name} te está llamando por video` : `📹 ${name} is calling you by video`) : es ? `${name} pidió una videollamada` : `${name} asked for a video call`, job
    ? es
      ? `Quiere hacerte una entrevista por video ${when(startsAt, true)}. Ábrela en tus Conversaciones para aceptarla o proponer otra hora.`
      : `They'd like a video interview ${when(startsAt, false)}. Open it in your Conversations to accept it or suggest another time.`
    : !startsAt
      ? es
        ? "Quiere hablar contigo ahora mismo. Contesta en Store → Videollamadas o en Conversaciones."
        : "They want to talk right now. Answer in Store → Video calls or in Conversations."
      : es
        ? `Quiere hablar contigo por videollamada ${when(startsAt, true)}. Ábrela en Store → Videollamadas para aceptarla o proponer otra hora.`
        : `They'd like a video call ${when(startsAt, false)}. Open it in Store → Video calls to accept it or suggest another time.`));
  return { ok: true, token };
}

export async function employerInterviewAction(input: { slug: string; token: string; id: string; act?: "accept" | "cancel" }): Promise<InterviewView | null> {
  const ctx = await employerContext(input.slug, input.token);
  if (!ctx) return null;
  let iv = await getInterview(clean(input.id, 40));
  if (!iv || iv.conversationId !== ctx.conv.id) return null;
  if (input.act) {
    if (!(await allow(`iv:act:${iv.id}`, 30, 60 * 60))) return view(iv, "employer", kindOf(ctx.b));
    const done = await answerInterview(iv, "employer", input.act);
    if (done) {
      iv = done;
      const es = ctx.b.site.lang !== "en";
      const w = W(ctx.b, es);
      const ok = input.act === "accept";
      await addConvMessage(ctx.conv.id, "visitor", ok ? (es ? `✅ Confirmé ${w.the}.` : `✅ I confirmed ${w.the}.`) : es ? `Cancelé ${w.the}.` : `I canceled ${w.the}.`);
      const fin = done;
      after(() => tellCandidate(ctx.b, fin, ok ? (es ? `${ctx.name} confirmó ${w.the}` : `${ctx.name} confirmed ${w.the}`) : es ? `${ctx.name} canceló ${w.the}` : `${ctx.name} canceled ${w.the}`, ok
        ? es ? `${w.the.replace(/^l/, "L")} es ${when(fin.startsAt, true)}. Entra desde la invitación en tus Conversaciones.` : `${w.the.replace(/^t/, "T")} is ${when(fin.startsAt, false)}. Join from the invitation in your Conversations.`
        : es ? `${w.the.replace(/^l/, "L")} quedó cancelada.` : `${w.the.replace(/^t/, "T")} was canceled.`));
    }
  }
  return view(iv, "employer", kindOf(ctx.b));
}

async function tellCandidate(b: BusinessRow, iv: Interview, title: string, body: string): Promise<void> {
  try {
    const link = b.site.kind === "job" ? "/dashboard?view=chats" : "/dashboard?view=calls";
    await notifyUser(b.userId, { kind: "interview", title, body, link, email: true });
    await pushToUser(b.userId, { title, body, url: link, tag: `iv-${iv.id}` });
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
    if (!(await allow(`iv:act:${iv.id}`, 30, 60 * 60))) return view(iv, "candidate", kindOf(ctx.b));
    let startsAt: string | null = null;
    if (input.act === "propose") {
      const s = cleanStart(input.startsAt);
      if (!s) return view(iv, "candidate", kindOf(ctx.b));
      startsAt = s;
    }
    const done = await answerInterview(iv, "candidate", input.act, startsAt);
    if (done) {
      iv = done;
      const es = ctx.b.site.lang !== "en";
      const w = W(ctx.b, es);
      const msg =
        input.act === "accept"
          ? es ? `✅ Acepté ${w.the}.` : `✅ I accepted ${w.the}.`
          : input.act === "propose"
            ? es ? `🕒 Te propuse otra hora para la ${w.noun}: mírala en la invitación.` : `🕒 I suggested another time for the ${w.noun}: see the invitation.`
            : es ? "No puedo en esa hora. Escríbeme y buscamos otra." : "I can't make that time. Message me and we'll find another.";
      await addConvMessage(ctx.conv.id, "owner", msg);
      const fin = done;
      after(() => tellEmployer(ctx.b, ctx.conv, fin, input.act!));
    }
  }
  return view(iv, "candidate", kindOf(ctx.b));
}

// The company hears by email (the address they signed in with).
async function tellEmployer(b: BusinessRow, conv: ConversationRow, iv: Interview, act: "accept" | "propose" | "cancel" | "invite" | "ring"): Promise<void> {
  try {
    if (!conv.email || !emailReady()) return;
    const es = b.site.lang !== "en";
    const who = b.name;
    const w = W(b, es);
    const Up = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
    const where = kindOf(b) === "job" ? (es ? "en el chat de su perfil" : "on their profile") : es ? "en el chat de su página" : "on their page";
    const roomLink = `${siteUrl()}/entrevista/${iv.id}?k=${iv.visitorKey}`;
    const chatLink = `${siteUrl()}/site/${b.slug}`;
    const t =
      act === "ring"
        ? {
            subject: es ? `${who} te está llamando por video` : `${who} is calling you by video`,
            intro: es ? "Quiere hablar contigo ahora mismo por videollamada. Abre el chat y toca Contestar. No hay que instalar nada." : "They want to talk with you right now by video call. Open the chat and tap Answer. Nothing to install.",
            button: es ? "Abrir el chat" : "Open the chat",
            url: `${chatLink}?chat=1`,
          }
        : act === "invite"
          ? {
              subject: es ? `${who} te invita a una videollamada` : `${who} invites you to a video call`,
              intro: es ? `Te propone una videollamada ${when(iv.startsAt, true)}. Ábrela en el chat para confirmarla.` : `They suggest a video call ${when(iv.startsAt, false)}. Open the chat to confirm it.`,
              button: es ? "Abrir el chat" : "Open the chat",
              url: `${chatLink}?chat=1`,
            }
          : act === "accept"
        ? {
            subject: es ? `${who} aceptó ${w.the}` : `${who} accepted ${w.the}`,
            intro: es ? `${Up(w.the)} es ${when(iv.startsAt, true)}. Entra con este botón a la hora (se abre 10 minutos antes). No hay que instalar nada.` : `${Up(w.the)} is ${when(iv.startsAt, false)}. Join with this button at that time (it opens 10 minutes before). Nothing to install.`,
            button: es ? `Entrar a la ${w.noun}` : `Join the ${w.noun}`,
            url: roomLink,
          }
        : act === "propose"
          ? {
              subject: es ? `${who} propuso otra hora para la ${w.noun}` : `${who} suggested another time for the ${w.noun}`,
              intro: es ? `Propone hacer ${w.the} ${when(iv.startsAt, true)}. Ábrela ${where} para confirmarla.` : `They suggest ${w.the} ${when(iv.startsAt, false)}. Open the chat ${where} to confirm it.`,
              button: es ? "Abrir el chat" : "Open the chat",
              url: chatLink,
            }
          : {
              subject: es ? `${who} no puede en esa hora` : `${who} can't make that time`,
              intro: es ? `No puede hacer la ${w.noun} en esa hora. Escríbele ${where} para buscar otra.` : `They can't do the ${w.noun} at that time. Message them ${where} to find another.`,
              button: es ? "Abrir el chat" : "Open the chat",
              url: chatLink,
            };
    const cal = act === "accept" ? calendarLink(iv, es ? `${Up(w.noun)}${kindOf(b) === "job" ? " por video" : ""} con ${who} (Sevrii)` : `${Up(w.noun)} with ${who} (Sevrii)`, roomLink) : "";
    const { html, text } = simpleEmail({
      title: t.subject,
      intro: t.intro,
      button: t.button,
      url: t.url,
      outro: cal ? `${es ? "Guárdala en tu calendario" : "Save it to your calendar"}: ${cal}` : kindOf(b) === "job" ? (es ? "Sevrii · Entrevistas por video" : "Sevrii · Video interviews") : es ? "Sevrii · Videollamadas" : "Sevrii · Video calls",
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
  const job = kindOf(ctx.b) === "job";
  return calendarLink(ctx.iv, job ? (es ? `Entrevista por video (${ctx.conv.name || "Sevrii"})` : `Video interview (${ctx.conv.name || "Sevrii"})`) : es ? `Videollamada con ${ctx.conv.name || "un cliente"} (Sevrii)` : `Video call with ${ctx.conv.name || "a customer"} (Sevrii)`, `${siteUrl()}/entrevista/${ctx.iv.id}`);
}

// ---------- The owner starts a call (service pages) ----------

// From Conversaciones: call the customer right now, or invite them for a day and time.
export async function ownerCallAction(input: { conversationId: string; startsAt: string | null }): Promise<{ ok: boolean; id?: string; error?: "rate" | "time" }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false };
  const convId = clean(input.conversationId, 60);
  const owned = await ownedBusinessForConversation(user.id, convId);
  if (!owned) return { ok: false };
  const { b, conv } = owned;
  const startsAt = cleanStart(input.startsAt);
  if (startsAt === false) return { ok: false, error: "time" };
  if (!(await allow(`iv:own:${conv.id}`, 8, 24 * 60 * 60))) return { ok: false, error: "rate" };
  const iv = await createInterview({ businessId: b.id, conversationId: conv.id, startsAt, by: "candidate" });
  const es = b.site.lang !== "en";
  await addConvMessage(conv.id, "owner", `🎥 ${startsAt ? (es ? "Te invito a una videollamada" : "Video call invitation") : es ? "Te estoy llamando por video" : "I'm calling you by video"} [[iv:${iv.id}]]`);
  after(() => tellEmployer(b, conv, iv, startsAt ? "invite" : "ring"));
  return { ok: true, id: iv.id };
}

async function ownedBusinessForConversation(userId: string, convId: string): Promise<{ b: BusinessRow; conv: ConversationRow } | null> {
  const user = await getCurrentUser();
  const b = user && user.id === userId ? user.business : null;
  if (!b) return null;
  const conv = await getConversationForBusiness(b.id, convId);
  return conv ? { b, conv } : null;
}

export type CallItem = { id: string; conversationId: string; name: string; email: string; view: InterviewView };

// Store → Videollamadas: every call of this page.
export async function listCallsAction(businessId: string): Promise<CallItem[]> {
  const user = await getCurrentUser();
  if (!user) return [];
  const b = await getBusinessById(clean(businessId, 60));
  if (!b || b.userId !== user.id) return [];
  const list = await listInterviews(b.id);
  return list.map((iv) => ({ id: iv.id, conversationId: iv.conversationId, name: iv.name, email: iv.email, view: view(iv, "candidate", kindOf(b)) }));
}

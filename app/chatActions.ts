"use server";

import { createHash, randomBytes } from "node:crypto";
import { after } from "next/server";
import { blocks, detectOffPlatform, recordFlag } from "@/lib/offPlatform";
import { PAY_INSIDE_MARK, payInsideNotice } from "@/lib/payInside";
import {
  addConvMessage,
  getOwnerLang,
  addAiMessageIfStillAi,
  claimAiReply,
  setHandoffOnce,
  patchBusinessSite,
  createConversation,
  getBusinessBySlug,
  getConversationByToken,
  getConversationForBusiness,
  getUserById,
  listConvMessages,
  listConversations,
  countUnreadConversations,
  listServices,
  updateConversation,
  savePushSub,
  deletePushSub,
  listPushSubs,
  addCampaignEvent,
  campaignBelongs,
  setConversationCampaign,
  getConversationCampaign,
  setConversationAffiliate,
  createPaymentLink,
  countChatPaymentLinks,
  addAgentAccess,
  latestAgentAccess,
  useAgentReply,
  renewAgentAccess,
  endAgentAccess,
  claimAgentFree,
  countAgentAccess,
  conversationPaidAgent,
  getAgentReviewByConversation,
  saveAgentReview,
  type AgentAccessRow,
  type BusinessRow,
  type ConvMessageRow,
  type ConversationRow,
} from "@/lib/db";
import { limitsFor } from "@/lib/billing";
import { getCurrentUser } from "@/lib/session";
import { allow, clientIp } from "@/lib/guard";
import { runForUser, serviceAgentAccount, serviceAgentGate, visitorAiAccount, visitorAiGate } from "@/lib/usage";
import { runServiceAgent, type AgentMode } from "@/lib/serviceAgent";
import { createAgentCase, getAgentCase, openCaseForConversation, updateAgentCase, type AgentCaseRow } from "@/lib/db";
import { advanceCase, caseToken } from "@/lib/agentOps/runner";
import { headers } from "next/headers";
import { browserMode } from "@/lib/agentOps/browser";
import { redactSensitive } from "@/lib/agentOps/redact";
import { saidApproval } from "@/lib/brain/interviewer";
import { hasTask } from "@/lib/serviceAgentConfig";
import { agentMissing, offerPriceLabel, welcomeFor } from "@/lib/serviceAgentConfig";
import { agentSubscriptionEnd, checkoutForAgentOffer, getPaidAgentSession, payLinkUrl, paymentsReady, MIN_AMOUNT_CENTS, MAX_AMOUNT_CENTS } from "@/lib/payments";
import { affiliateForCheckout, recordAffiliateSessionById } from "@/lib/affiliates";
import { AFF_COOKIE_DAYS } from "@/lib/affiliateConfig";
import { normalizePhone, ownsBlob } from "@/lib/site";
import { put } from "@vercel/blob";
import { runVisitorAi } from "@/lib/visitorChat";
import { VISITOR_AI_OFF } from "@/lib/visitorAiOff";
import { currentCustomer } from "@/lib/customers";
import { defang, emailVisitorReply, notifyChatOwner } from "@/lib/notify";
import { pushPublicKey, pushToUser, pushToUserDetailed, type PushResult } from "@/lib/push";
import { cleanCampaignId } from "@/lib/campaignLink";
import { getLang } from "@/lib/lang";

const MAX_CHARS = 600;
// A service agent works with longer messages (a question with its details, a text to check).
const MAX_AGENT_CHARS = 2000;
const MAX_AGENT_REPLIES_PER_BIZ_DAY = 3000;
const MAX_AI_REPLIES_PER_CONV = 30;
const MAX_AI_REPLIES_PER_BIZ_DAY = 300;
const MAX_AI_REPLIES_PER_IP_DAY = 40;

export type ChatMsg = { seq: number; role: "visitor" | "ai" | "owner"; content: string; at: string };
// A photo the customer sent in the page chat ("📷 <url>", same as the owner's chats).
const PHOTO_MSG = /^📷\s+(https:\/\/\S+)$/;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
const MAX_PHOTO_BYTES = 4 * 1024 * 1024; // server actions take up to 4.5 MB (next.config.js)

// The customer attaches a photo (a ticket, a letter, a form) in the page chat.
// It's stored in this business's own folder; the chat then sends it as a message.
// Sevrii Work: an employer writes to a candidate signed in (Google or email
// code), so the candidate's reply also reaches their email.
async function workSigninNeeded(b: BusinessRow): Promise<{ id: string; email: string; name: string } | "signin" | null> {
  if (b.site.kind !== "job" || agentLive(b)) return null;
  const c = await currentCustomer().catch(() => null);
  return c ? { id: c.id, email: c.email, name: c.name || "" } : "signin";
}

export async function visitorChatPhotoAction(form: FormData): Promise<{ ok: true; url: string } | { ok: false; error: "closed" | "rate" | "type" | "big" | "failed" }> {
  const b = await openBusiness(String(form.get("slug") ?? ""));
  if (!b) return { ok: false, error: "closed" };
  if ((await workSigninNeeded(b)) === "signin") return { ok: false, error: "failed" };
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "failed" };
  if (!PHOTO_TYPES.includes(file.type)) return { ok: false, error: "type" };
  if (file.size > MAX_PHOTO_BYTES) return { ok: false, error: "big" };
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { ok: false, error: "failed" };
  const ip = await clientIp();
  if (!(await allow(`vchat:photo:${ip}`, 12, 60 * 60)) || !(await allow(`vchat:photo:biz:${b.id}`, 300, 24 * 60 * 60))) return { ok: false, error: "rate" };
  try {
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : file.type.includes("hei") ? "heic" : "jpg";
    const blob = await put(`stores/${b.id}/chat/photo-${randomBytes(12).toString("hex")}.${ext}`, file, { access: "public", contentType: file.type, addRandomSuffix: true });
    return { ok: true, url: blob.url };
  } catch (err) {
    console.error("[chat] photo upload failed", (err as Error)?.message);
    return { ok: false, error: "failed" };
  }
}

export type VisitorChatResult =
  | { ok: true; token: string; messages: ChatMsg[]; waiting: boolean }
  | { ok: false; error: "closed" | "rate" | "long" | "empty" | "signin" };

function hashToken(t: string): string {
  return createHash("sha256").update(`sevrii-chat:${t}`).digest("hex");
}
function clean(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
}
const pub = (m: ConvMessageRow): ChatMsg => ({ seq: m.seq, role: m.role, content: m.content, at: m.createdAt });

// Same rule as the page itself: only live pages chat (the owner can test a draft).
async function openBusiness(slug: string): Promise<BusinessRow | null> {
  const b = await getBusinessBySlug(clean(slug, 80));
  if (!b || !b.site.chat) return null;
  const owner = await getUserById(b.userId);
  if (b.published && owner && limitsFor(owner).canPublish) return b;
  const viewer = await getCurrentUser().catch(() => null);
  return viewer?.id === b.userId ? b : null;
}

// The page chat is the owner's service agent when they switched it on.
function agentLive(b: BusinessRow): boolean {
  return b.serviceAgent.enabled && agentMissing(b.serviceAgent).length === 0;
}
// Customers can pay for the agent only with offers and a ready Stripe account.
function agentSells(b: BusinessRow): boolean {
  return paymentsReady() && b.payStatus === "ready" && Boolean(b.stripeAccountId) && b.serviceAgent.offers.length > 0;
}

// The paid access this chat has right now (a monthly one is re-checked with
// Stripe when its period ends). exhausted: paid, but its replies ran out.
async function accessNow(b: BusinessRow, convId: string): Promise<{ access: AgentAccessRow | null; exhausted: boolean }> {
  const a = await latestAgentAccess(convId);
  if (!a) return { access: null, exhausted: false };
  if (new Date(a.endsAt).getTime() <= Date.now()) {
    if (a.billing === "monthly" && a.subscriptionId) {
      const end = await agentSubscriptionEnd(b, a.subscriptionId);
      if (end && end * 1000 > Date.now()) {
        const endsAt = new Date(end * 1000).toISOString();
        await renewAgentAccess(a.id, endsAt);
        return { access: { ...a, endsAt, repliesUsed: 0 }, exhausted: false };
      }
      if (end === 0) await endAgentAccess(a.id);
      return { access: null, exhausted: false };
    }
    await endAgentAccess(a.id);
    return { access: null, exhausted: false };
  }
  if (a.repliesUsed >= a.replyLimit) return { access: null, exhausted: true };
  return { access: a, exhausted: false };
}

// The agent's turn: decides free / paid / pay first, then writes the reply.
// null = it can't answer now (the caller holds the chat for the owner).
async function agentTurn(b: BusinessRow, conv: ConversationRow, history: ConvMessageRow[], ownerTest: boolean): Promise<{ reply: string; contact?: { name?: string; phone?: string; email?: string }; handoff?: string } | null> {
  const es = b.site.lang !== "en";
  const a = b.serviceAgent;
  // A case the agent is doing: the customer's OK or a missing answer moves it
  // on directly (no AI reply needed, no reply used).
  const openCase = hasTask(a) ? await openCaseForConversation(conv.id) : null;
  const said = history.length ? history[history.length - 1].content : "";
  if (openCase && openCase.status === "needs_ok" && saidApproval(said)) {
    await updateAgentCase(openCase.id, { status: "working", waiting: null, data: { ...openCase.data, __ok: new Date().toISOString() } });
    return { reply: `${es ? "Perfecto, lo hago ahora." : "Great, doing it now."}\n\n${caseToken(openCase.id)}` };
  }
  if (openCase && openCase.status === "needs_input" && openCase.waiting?.kind === "info") {
    const answers = `${openCase.data.__answers ? `${openCase.data.__answers}\n` : ""}${said}`.slice(-2000);
    await updateAgentCase(openCase.id, { status: "working", waiting: null, data: { ...openCase.data, __answers: answers } });
    return { reply: `${es ? "Gracias, sigo con tu trámite." : "Thanks, I'll keep going."}\n\n${caseToken(openCase.id)}` };
  }
  let mode: AgentMode;
  if (ownerTest) mode = { kind: "owner_test" };
  else {
    const { access, exhausted } = await accessNow(b, conv.id);
    let ok = false;
    if (access) {
      ok = await useAgentReply(access.id);
      mode = { kind: "paid", until: access.endsAt.slice(0, 10), repliesLeft: Math.max(0, access.replyLimit - access.repliesUsed - 1) };
    } else {
      ok = !exhausted && (await claimAgentFree(conv.id, a.freeReplies));
      mode = { kind: "free", left: Math.max(0, a.freeReplies - conv.agentFree - 1) };
    }
    if (!ok) {
      if (agentSells(b)) {
        const lead = exhausted
          ? es ? "Ya usaste todas las respuestas de tu acceso." : "You've used all the replies in your access."
          : es ? "Hasta aquí llega la prueba gratis." : "That's the end of the free trial.";
        return { reply: `${lead} ${es ? "Para seguir trabajando conmigo, escoge una opción:" : "To keep working with me, pick an option:"}\n\n[[pay]]` };
      }
      const owner = b.site.ownerName || b.name;
      return {
        reply: es ? `Hasta aquí llega la prueba gratis. ${owner} te escribe aquí muy pronto para continuar.` : `That's the end of the free trial. ${owner} will write to you here very soon to continue.`,
        handoff: es ? "El cliente terminó la prueba gratis del agente y quiere seguir." : "The customer finished the agent's free trial and wants to continue.",
      };
    }
  }
  if (!(await serviceAgentGate(b.userId))) return null;
  // Doing the task (operating the official pages) is for paid access and the owner's own test.
  const canOperate = hasTask(a) && (mode.kind === "paid" || mode.kind === "owner_test");
  const turn = await runForUser(serviceAgentAccount(b.userId), () => runServiceAgent(b, conv, history, mode, { canOperate, openCase }), "service_agent", true).catch(() => null);
  if (!turn) return null;
  if (turn.startCase && canOperate && !openCase) {
    const c = await createAgentCase({ businessId: b.id, conversationId: conv.id, mode: browserMode(), title: turn.startCase.title, data: turn.startCase.facts });
    return { ...turn, reply: `${turn.reply}\n\n${caseToken(c.id)}` };
  }
  if (turn.correction && openCase) {
    const answers = `${openCase.data.__answers ? `${openCase.data.__answers}\n` : ""}${turn.correction}`.slice(-2000);
    await updateAgentCase(openCase.id, { status: "working", waiting: null, data: { ...openCase.data, __answers: answers } });
    return { ...turn, reply: `${turn.reply}\n\n${caseToken(openCase.id)}` };
  }
  return turn;
}

function fallback(b: BusinessRow, hasContact: boolean): string {
  const es = b.site.lang !== "en";
  if (hasContact) return es ? `¡Gracias! ${b.name} te responde muy pronto.` : `Thanks! ${b.name} will get back to you very soon.`;
  return es
    ? `¡Gracias por escribir! ${b.name} te responde muy pronto. ¿Me dejas tu nombre y tu teléfono (o correo) para que te contacten?`
    : `Thanks for your message! ${b.name} will reply very soon. Can you leave your name and phone (or email) so they can reach you?`;
}
const isFallback = (b: BusinessRow, text: string) => text === fallback(b, true) || text === fallback(b, false);

// When the assistant isn't answering, still catch a phone or email the
// customer types, so the owner can reach them.
const EMAIL_IN_TEXT = /[^\s@<>()]{1,64}@[^\s@<>()]{1,200}\.[a-z]{2,24}/i;
const PHONE_IN_TEXT = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/;
function sniffContact(text: string): { name?: string; phone?: string; email?: string } {
  const out: { name?: string; phone?: string; email?: string } = {};
  const e = EMAIL_IN_TEXT.exec(text)?.[0]?.toLowerCase().replace(/[.,;:]+$/, "");
  if (e && e.length <= 254) out.email = e;
  const p = PHONE_IN_TEXT.exec(text)?.[0];
  const n = p ? normalizePhone(p) : "";
  if (n) out.phone = n;
  return out;
}

// Tells the owner someone wrote: push to their phone/computer and email.
// New chat, contact left, wants to book: right away (each at most once per
// chat, by the caller). Other messages: push at most every 3 minutes per chat;
// email only when the assistant isn't answering (every 20 min). Every alert is
// also capped per business, so a script can't flood the owner's phone or inbox.
type Why = "new" | "contact" | "handoff" | "message";
async function notifyOwner(b: BusinessRow, conv: ConversationRow, why: Why, detail: string, aiAnswering: boolean) {
  const important = why !== "message";
  const push =
    (important || (await allow(`push:conv:${conv.id}`, 1, 3 * 60))) && (await allow(`push:biz:${b.id}`, 40, 60 * 60));
  const mail =
    b.site.notifyEmail &&
    (important ? await allow(`mail:conv:imp:${conv.id}`, 4, 24 * 60 * 60) : (!aiAnswering || VISITOR_AI_OFF) && (await allow(`mail:conv:${conv.id}`, 1, 20 * 60))) &&
    (await allow(`mail:biz:${b.id}`, 15, 60 * 60));
  if (!push && !mail) return;
  if (mail) await updateConversation(conv.id, { notified: true });
  // The owner reads it: their language, not the page's.
  const es = (await getOwnerLang(b.userId, b.site.lang === "en" ? "en" : "es")) === "es";
  const who = conv.name ? defang(conv.name).slice(0, 40) : es ? "Un cliente" : "A customer";
  const title =
    why === "handoff"
      ? es ? `${who} quiere agendar` : `${who} wants to book`
      : why === "contact"
        ? es ? `${who} dejó sus datos` : `${who} left their contact`
        : why === "new"
          ? es ? `Nuevo chat en ${b.name}` : `New chat on ${b.name}`
          : es ? `${who} te escribió` : `${who} wrote you`;
  const body = defang(detail).slice(0, 180);
  after(async () => {
    if (push) await pushToUser(b.userId, { title, body, url: `/dashboard?view=chats&c=${conv.id}`, tag: `chat-${conv.id}` });
    if (mail) await notifyChatOwner(b, conv, why === "new" ? "message" : why, detail);
  });
}

export async function visitorChatSendAction(input: { slug: string; token?: string; text: string; campaign?: string }): Promise<VisitorChatResult> {
  const b = await openBusiness(input.slug);
  if (!b) return { ok: false, error: "closed" };
  const maxChars = agentLive(b) ? MAX_AGENT_CHARS : MAX_CHARS;
  const text = clean(input.text, maxChars + 1);
  if (!text) return { ok: false, error: "empty" };
  if (text.length > maxChars) return { ok: false, error: "long" };
  // A photo message must point at a photo uploaded to this business's folder.
  const photo = PHOTO_MSG.exec(text);
  if (text.startsWith("📷") && (!photo || !ownsBlob(photo[1], b.id))) return { ok: false, error: "empty" };

  const employer = await workSigninNeeded(b);
  if (employer === "signin") return { ok: false, error: "signin" };
  const ip = await clientIp();
  if (!(await allow(`vchat:msg:${ip}`, 25, 10 * 60)) || !(await allow(`vchat:biz:${b.id}`, 600, 24 * 60 * 60))) return { ok: false, error: "rate" };

  let token = clean(input.token, 100);
  let conv = token ? await getConversationByToken(b.id, hashToken(token)) : null;
  const isNew = !conv;
  if (!conv) {
    if (!(await allow(`vchat:new:${ip}`, 6, 60 * 60))) return { ok: false, error: "rate" };
    token = randomBytes(24).toString("hex");
    conv = await createConversation(b.id, hashToken(token));
  }

  // A chat started from a campaign's link counts for that campaign (only a
  // campaign of this business; never breaks the chat).
  let campaignId: string | null = null;
  if (isNew) {
    const c = cleanCampaignId(input.campaign);
    if (c) {
      try {
        if (await campaignBelongs(b.id, c)) {
          await setConversationCampaign(conv.id, c);
          campaignId = c;
          const bid = b.id;
          after(() => addCampaignEvent(bid, c, "chat").catch(() => {}));
        }
      } catch {
        // tracking is best-effort
      }
    }
  }

  // A customer who came through an affiliate's link: the chat keeps who
  // brought them, so a payment link the owner sends later counts for that
  // affiliate on any device (in-person services rarely pay right away).
  if (!conv.affiliateUserId && b.affiliate.enabled) {
    try {
      const aff = await affiliateForCheckout(b);
      if (aff) await setConversationAffiliate(conv.id, aff.userId, aff.percent);
    } catch {
      // best-effort
    }
  }

  // The signed-in employer's name and (verified) email go on the chat.
  if (employer && (conv.email !== employer.email || (!conv.name && employer.name))) {
    const patch = { email: employer.email, name: conv.name || employer.name || undefined };
    await updateConversation(conv.id, patch);
    conv = { ...conv, email: patch.email, name: patch.name ?? conv.name };
  }

  // Sensitive data never stays in an agent's chat (cards, SSN, passwords).
  const safe = agentLive(b) ? redactSensitive(text) : { text, found: false };
  const visitorMsg = await addConvMessage(conv.id, "visitor", safe.text);
  // Paying outside Sevrii (Zelle, cash, "directo"…): noted for Sevrii, and the
  // customer is reminded that paying here is what protects them.
  const offHit = detectOffPlatform(safe.text);
  if (offHit) {
    const f = { businessId: b.id, conversationId: conv.id, source: "customer" as const, term: offHit.term, snippet: safe.text };
    after(() => recordFlag(f).catch(() => {}));
  }
  // The owner trying their own page (signed in, e.g. from "Ver mi página") is
  // not a customer: it doesn't count as an unread chat nor alert them.
  const ownerTesting = (await getCurrentUser().catch(() => null))?.id === b.userId;
  if (ownerTesting) await updateConversation(conv.id, { read: true });
  if (safe.found) {
    await addConvMessage(
      conv.id,
      "ai",
      b.site.lang === "en"
        ? "For your safety I removed that from the chat. Never send cards, Social Security numbers or passwords here: when the task needs one, you type it yourself on the official page, right when I ask."
        : "Por tu seguridad borré ese dato del chat. Nunca mandes tarjetas, números de Seguro Social ni contraseñas aquí: cuando el trámite lo necesite, lo escribes tú en la página oficial, justo cuando te lo pida."
    );
  }
  // Automatic AI answers are off (the owner answers, by hand or with their
  // Claude), except on a service-agent page, which is an AI the customer pays for.
  const aiOn = conv.aiEnabled && (agentLive(b) || !VISITOR_AI_OFF);
  // With the assistant off (the owner is answering), Sevrii itself reminds the
  // customer once per chat.
  if (offHit && !aiOn) {
    const prev = await listConvMessages(conv.id, 0, 60);
    if (!prev.some((m) => m.role === "ai" && m.content.startsWith(PAY_INSIDE_MARK))) await addConvMessage(conv.id, "ai", payInsideNotice(b.site.lang === "en"));
  }
  const history = await listConvMessages(conv.id, 0, 40);
  const hadContact = Boolean(conv.phone || conv.email);

  // The assistant answers while it's on and within limits. Its cost comes out
  // of the visitors' own pot (never the owner's AI), capped per chat, per
  // business per day and per visitor per business per day.
  let ai: Awaited<ReturnType<typeof runVisitorAi>> = null;
  if (aiOn && agentLive(b)) {
    // The owner's service agent: its replies are counted by paid access or
    // free trial, not by the page assistant's caps.
    const viewer = await getCurrentUser().catch(() => null);
    if (await allow(`vchat:agent:${b.id}`, MAX_AGENT_REPLIES_PER_BIZ_DAY, 24 * 60 * 60)) {
      ai = await agentTurn(b, conv, history, viewer?.id === b.userId);
    }
  } else if (aiOn) {
    const canAi =
      (await allow(`vchat:ai:${b.id}`, MAX_AI_REPLIES_PER_BIZ_DAY, 24 * 60 * 60)) &&
      (await allow(`vchat:ai:ip:${b.id}:${ip}`, MAX_AI_REPLIES_PER_IP_DAY, 24 * 60 * 60)) &&
      (await visitorAiGate(b.userId)) &&
      (await claimAiReply(conv.id, MAX_AI_REPLIES_PER_CONV));
    if (canAi) {
      const services = await listServices(b.id);
      const c = conv;
      ai = await runForUser(visitorAiAccount(b.userId), () => runVisitorAi(b, services, c, history), "visitor_chat", true).catch(() => null);
    }
  }

  const found = ai ? ai.contact : photo ? null : sniffContact(text);
  if (found && (found.name || found.phone || found.email)) {
    const patch = { name: found.name || undefined, phone: found.phone || undefined, email: found.email || undefined };
    await updateConversation(conv.id, patch);
    conv = { ...conv, name: patch.name ?? conv.name, phone: patch.phone ?? conv.phone, email: patch.email ?? conv.email };
  }

  let waiting = !aiOn;
  let aiAnswered = false;
  let wantsOwner = "";
  if (aiOn) {
    if (ai?.reply) {
      // Dropped if the owner jumped in while it was being written.
      aiAnswered = Boolean(await addAiMessageIfStillAi(conv.id, ai.reply, visitorMsg.seq));
      if (!aiAnswered) waiting = true;
      if (ai.handoff) wantsOwner = ai.handoff;
    } else {
      // The assistant can't answer right now (a limit or an error). It stays on
      // for the next messages; this one goes to the owner, with a short holding
      // reply (not repeated on every message).
      const repeated = history.slice(-8).some((m) => m.role === "ai" && isFallback(b, m.content));
      if (!repeated) await addAiMessageIfStillAi(conv.id, fallback(b, Boolean(conv.phone || conv.email)), visitorMsg.seq);
      waiting = true;
      wantsOwner = text;
    }
  }

  // No assistant: one fixed message (no AI) on the first message, so the
  // customer knows a person answers here and leaves a way to reach them.
  if (!aiOn && isNew && !ownerTesting) {
    const en = b.site.lang === "en";
    const who = b.site.ownerName || b.name;
    const reach = conv.phone || conv.email;
    await addConvMessage(
      conv.id,
      "ai",
      en
        ? `Thanks for writing! ${who} got your message and will reply right here.${reach ? "" : " If you have to go, leave your phone or email and we'll let you know when they answer."}`
        : `¡Gracias por escribir! ${who} ya recibió tu mensaje y te responde aquí mismo.${reach ? "" : " Si te tienes que ir, déjanos tu teléfono o correo y te avisamos cuando conteste."}`
    );
  }

  // First phone or email in this chat: a contact for its campaign, if any.
  if (!hadContact && (conv.phone || conv.email)) {
    try {
      const c = isNew ? campaignId : await getConversationCampaign(conv.id);
      if (c) {
        const bid = b.id;
        after(() => addCampaignEvent(bid, c, "contact").catch(() => {}));
      }
    } catch {
      // tracking is best-effort
    }
  }

  // Notifications say "📷 Photo" instead of the file's link.
  const said = photo ? (b.site.lang === "en" ? "📷 Photo" : "📷 Foto") : text;
  if (ownerTesting) {
    // no alerts for the owner's own test
  } else if (wantsOwner && (await setHandoffOnce(conv.id))) await notifyOwner(b, conv, "handoff", photo && wantsOwner === text ? said : wantsOwner, aiAnswered);
  else if (!hadContact && (conv.phone || conv.email)) await notifyOwner(b, conv, "contact", said, aiAnswered);
  else await notifyOwner(b, conv, isNew ? "new" : "message", said, aiAnswered);

  const latest = await listConvMessages(conv.id, 0, 60);
  return { ok: true, token, messages: latest.map(pub), waiting };
}

// The open chat window asks for new messages (the owner's replies) every few seconds.
export async function visitorChatPollAction(input: { slug: string; token: string; after: number }): Promise<{ ok: boolean; messages: ChatMsg[] }> {
  const b = await openBusiness(input.slug);
  const token = clean(input.token, 100);
  if (!b || !token) return { ok: false, messages: [] };
  if (!(await allow(`vchat:poll:${await clientIp()}`, 120, 5 * 60))) return { ok: false, messages: [] };
  const conv = await getConversationByToken(b.id, hashToken(token));
  if (!conv) return { ok: false, messages: [] };
  await updateConversation(conv.id, { seen: true });
  const after = Number.isFinite(input.after) ? Math.max(0, Math.floor(input.after)) : 0;
  return { ok: true, messages: (await listConvMessages(conv.id, after, 80)).map(pub) };
}

// ---------- Owner side (dashboard inbox) ----------

async function ownerBusiness(): Promise<BusinessRow | null> {
  const user = await getCurrentUser();
  return user?.business ?? null;
}

async function pageIsLive(b: BusinessRow): Promise<boolean> {
  if (!b.published) return false;
  const owner = await getUserById(b.userId);
  return Boolean(owner && limitsFor(owner).canPublish);
}

export async function unreadChatsAction(): Promise<number> {
  const b = await ownerBusiness();
  if (!b) return 0;
  return countUnreadConversations(b.id);
}

export type InboxConversation = Pick<ConversationRow, "id" | "name" | "phone" | "email" | "aiEnabled" | "handoff" | "ownerUnread" | "lastMessage" | "lastMessageAt"> & {
  // Came through an affiliate's link (shown by their code, never their email):
  // a payment link made in this chat pays them their commission.
  affiliate: { code: string; percent: number; open: boolean } | null;
};

export async function listInboxAction(): Promise<InboxConversation[]> {
  const b = await ownerBusiness();
  if (!b) return [];
  const codes: Record<string, string> = {};
  const out: InboxConversation[] = [];
  for (const c of await listConversations(b.id, 50)) {
    let affiliate: InboxConversation["affiliate"] = null;
    if (c.affiliateUserId && c.affiliatePct) {
      if (!(c.affiliateUserId in codes)) codes[c.affiliateUserId] = (await getUserById(c.affiliateUserId))?.affCode ?? "";
      affiliate = { code: codes[c.affiliateUserId], percent: c.affiliatePct, open: chatAffiliateOpen(c) };
    }
    out.push({
      id: c.id,
      name: c.name,
      phone: c.phone,
      email: c.email,
      aiEnabled: c.aiEnabled,
      handoff: c.handoff,
      ownerUnread: c.ownerUnread,
      lastMessage: c.lastMessage,
      lastMessageAt: c.lastMessageAt,
      affiliate,
    });
  }
  return out;
}

// A chat's affiliate counts for payment links made within 30 days of the
// chat starting (the same 30 days a link visit counts).
function chatAffiliateOpen(c: ConversationRow): boolean {
  return Boolean(c.affiliateUserId && c.affiliatePct) && Date.now() - Date.parse(c.createdAt) <= AFF_COOKIE_DAYS * 24 * 3600 * 1000;
}

// "120", "120.50", "$1,200" → cents. Anything else → null.
function toCents(raw: unknown): number | null {
  const s = String(raw ?? "").replace(/[$,\s]/g, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export type ChatPayResult =
  | { ok: true; url: string; messages: ChatMsg[]; affiliate: boolean }
  | { ok: false; error: "plan" | "not_ready" | "title" | "amount" | "rate" | "limit" | "failed" };

// The owner charges this customer from the chat: a payment link just for them,
// sent in the chat (and ready to copy to WhatsApp or SMS). If the customer came
// through an affiliate, the link carries the affiliate, so the commission counts
// whatever phone the customer pays from.
export async function chatPayLinkAction(input: { id: string; title: string; amount: string; send: boolean }): Promise<ChatPayResult> {
  const user = await getCurrentUser();
  const b = user?.business ?? null;
  if (!user || !b) return { ok: false, error: "failed" };
  if (!limitsFor(user).payments) return { ok: false, error: "plan" };
  if (b.payStatus !== "ready" || !b.stripeAccountId) return { ok: false, error: "not_ready" };
  const conv = await getConversationForBusiness(b.id, clean(input.id, 64));
  if (!conv) return { ok: false, error: "failed" };
  const title = clean(input.title, 80);
  if (title.length < 2) return { ok: false, error: "title" };
  const cents = toCents(input.amount);
  if (cents === null || cents < MIN_AMOUNT_CENTS || cents > MAX_AMOUNT_CENTS) return { ok: false, error: "amount" };
  if (!(await allow(`payments:chatlink:${b.id}`, 40, 60 * 60))) return { ok: false, error: "rate" };
  if ((await countChatPaymentLinks(conv.id)) >= 20) return { ok: false, error: "limit" };
  const withAff = chatAffiliateOpen(conv) && conv.affiliateUserId !== b.userId;
  const link = await createPaymentLink(b.id, title, cents, null, {
    conversationId: conv.id,
    affiliateUserId: withAff ? conv.affiliateUserId : null,
    affiliatePct: withAff ? conv.affiliatePct : null,
  });
  const url = payLinkUrl(link.id);
  if (input.send) {
    const es = b.site.lang !== "en";
    const amount = `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
    await updateConversation(conv.id, { aiEnabled: false, handoff: false });
    await addConvMessage(conv.id, "owner", es ? `Aquí puedes pagar ${title} (${amount}) con tarjeta: ${url}` : `You can pay for ${title} (${amount}) by card here: ${url}`);
  }
  return { ok: true, url, affiliate: withAff, messages: (await listConvMessages(conv.id, 0, 200)).map(pub) };
}

// markRead: only when the owner is really looking (tab visible), so messages
// that arrive while the dashboard sits in a background tab stay unread.
export async function openInboxConversationAction(id: string, afterSeq = 0, markRead = true): Promise<{ ok: boolean; messages: ChatMsg[] }> {
  const b = await ownerBusiness();
  if (!b) return { ok: false, messages: [] };
  const conv = await getConversationForBusiness(b.id, clean(id, 64));
  if (!conv) return { ok: false, messages: [] };
  if (markRead && conv.ownerUnread) await updateConversation(conv.id, { read: true });
  return { ok: true, messages: (await listConvMessages(conv.id, Math.max(0, afterSeq), 200)).map(pub) };
}

export async function ownerReplyAction(id: string, text: string): Promise<{ ok: boolean; messages: ChatMsg[]; error?: "offplatform" }> {
  const b = await ownerBusiness();
  if (!b) return { ok: false, messages: [] };
  const conv = await getConversationForBusiness(b.id, clean(id, 64));
  const body = clean(text, 2000);
  if (!conv || !body) return { ok: false, messages: [] };
  if (!(await allow(`ochat:${b.id}`, 120, 10 * 60))) return { ok: false, messages: [] };
  // Every charge goes through Sevrii: a message asking for Zelle, cash, a bank
  // account or "pay me directly" isn't sent, and Sevrii notes it.
  const offHit = detectOffPlatform(body);
  if (offHit) {
    await recordFlag({ businessId: b.id, conversationId: conv.id, source: "owner", term: offHit.term, snippet: body }).catch(() => {});
    if (blocks(offHit, body)) return { ok: false, messages: [], error: "offplatform" };
  }
  // The owner takes over first, so an answer the assistant is still writing is dropped.
  await updateConversation(conv.id, { aiEnabled: false, handoff: false });
  await addConvMessage(conv.id, "owner", body);
  // If the customer isn't looking at the chat right now, the answer goes to the
  // email they left. That address isn't verified, so it's kept tight: live
  // (paid) pages only, one email per chat every 10 minutes, at most 3 a day
  // per chat and 30 a day per business, and links are removed.
  if (conv.email && Date.now() - Date.parse(conv.visitorSeenAt) > 90 * 1000 && (await pageIsLive(b))) {
    const okToMail =
      (await allow(`vmail:conv10:${conv.id}`, 1, 10 * 60)) &&
      (await allow(`vmail:conv:${conv.id}`, 3, 24 * 60 * 60)) &&
      (await allow(`vmail:biz:${b.id}`, 30, 24 * 60 * 60));
    if (okToMail) after(() => emailVisitorReply(b, conv, body));
  }
  return { ok: true, messages: (await listConvMessages(conv.id, 0, 200)).map(pub) };
}

export async function setConversationAiAction(id: string, on: boolean): Promise<boolean> {
  const b = await ownerBusiness();
  if (!b) return false;
  const conv = await getConversationForBusiness(b.id, clean(id, 64));
  if (!conv) return false;
  // Handing the chat back to the assistant also means it's no longer waiting for the owner.
  await updateConversation(conv.id, on ? { aiEnabled: true, handoff: false } : { aiEnabled: false });
  return true;
}

// The owner took care of it (by phone, email, in person…): no longer pending.
export async function resolveConversationAction(id: string): Promise<boolean> {
  const b = await ownerBusiness();
  if (!b) return false;
  const conv = await getConversationForBusiness(b.id, clean(id, 64));
  if (!conv) return false;
  await updateConversation(conv.id, { handoff: false, read: true });
  return true;
}

// ---------- Owner notification settings ----------

export type NotifySettings = { email: boolean; ownerEmail: string; pushKey: string; devices: number };

export async function getNotifySettingsAction(): Promise<NotifySettings | null> {
  const user = await getCurrentUser();
  if (!user?.business) return null;
  return {
    email: user.business.site.notifyEmail,
    ownerEmail: user.email,
    pushKey: pushPublicKey(),
    devices: (await listPushSubs(user.id)).length,
  };
}

// How customers see the owner when the owner answers in the chat.
export async function setOwnerNameAction(name: string): Promise<string | null> {
  const user = await getCurrentUser();
  if (!user?.business) return null;
  const v = clean(name, 40).replace(/\s+/g, " ");
  if (v.length < 2) return null;
  await patchBusinessSite(user.business.id, { ownerName: v });
  return v;
}

export async function getOwnerProfileAction(): Promise<{ name: string; photo: string } | null> {
  const user = await getCurrentUser();
  if (!user?.business) return null;
  return { name: user.business.site.ownerName, photo: user.business.site.coverUrl };
}

export async function setNotifyEmailAction(on: boolean): Promise<boolean> {
  const user = await getCurrentUser();
  if (!user?.business) return false;
  await patchBusinessSite(user.business.id, { notifyEmail: Boolean(on) });
  return true;
}

// Only the browsers' real push services (so the server never sends requests
// to an address someone typed).
const PUSH_HOSTS = [/\.googleapis\.com$/, /\.mozilla\.com$/, /\.mozaws\.net$/, /\.notify\.windows\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/];
function isPushEndpoint(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

export async function savePushSubAction(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, label: string): Promise<boolean> {
  const user = await getCurrentUser();
  if (!user) return false;
  const endpoint = clean(sub?.endpoint, 1000);
  if (!isPushEndpoint(endpoint)) return false;
  const p256dh = clean(sub?.keys?.p256dh, 200);
  const auth = clean(sub?.keys?.auth, 100);
  if (!p256dh || !auth) return false;
  if (!(await allow(`pushsub:${user.id}`, 20, 60 * 60))) return false;
  await savePushSub({ endpoint, userId: user.id, p256dh, auth, label: clean(label, 60) });
  return true;
}

export async function deletePushSubAction(endpoint: string): Promise<boolean> {
  const user = await getCurrentUser();
  if (!user) return false;
  await deletePushSub(clean(endpoint, 1000), user.id);
  return true;
}

export async function testPushAction(): Promise<number> {
  return (await testPushDetailedAction()).filter((r) => r.ok).length;
}

// The test, with what happened on each device (shown under the button).
export async function testPushDetailedAction(): Promise<PushResult[]> {
  const user = await getCurrentUser();
  if (!user?.business) return [];
  if (!(await allow(`pushtest:${user.id}`, 6, 10 * 60))) return [];
  const es = (await getLang()) === "es";
  return pushToUserDetailed(user.id, {
    title: es ? "✅ Notificaciones activadas" : "✅ Notifications are on",
    body: es ? `Así te avisaremos cuando alguien escriba en ${user.business.name}.` : `This is how we'll tell you when someone writes to ${user.business.name}.`,
    url: "/dashboard?view=chats",
    tag: "test",
  });
}

// ---------- Service agent: paying for access ----------

// The customer picked an offer in the chat: a Stripe Checkout on the owner's
// account, tied to this chat.
export async function agentCheckoutAction(input: { slug: string; token: string; offerId: string }): Promise<{ url?: string; error?: string }> {
  const b = await openBusiness(input.slug);
  const token = clean(input.token, 100);
  if (!b || !token || !agentLive(b) || !agentSells(b)) return { error: "closed" };
  if (!(await allow(`agent:checkout:${await clientIp()}`, 10, 10 * 60))) return { error: "rate" };
  const conv = await getConversationByToken(b.id, hashToken(token));
  const offer = b.serviceAgent.offers.find((o) => o.id === clean(input.offerId, 24));
  if (!conv || !offer) return { error: "closed" };
  try {
    // The welcome discount only on this chat's first purchase.
    const first = (await countAgentAccess(conv.id)) === 0;
    return { url: await checkoutForAgentOffer(b, offer, b.serviceAgent.name, conv.id, first ? welcomeFor(b.serviceAgent, offer) : 0, await affiliateForCheckout(b)) };
  } catch (err) {
    console.error("[agent] checkout failed", (err as Error)?.message);
    return { error: "failed" };
  }
}

// Back from Stripe: check the payment with Stripe itself and open the access
// (once per payment, only for the chat that paid).
export async function agentClaimAction(input: { slug: string; token: string; sessionId: string }): Promise<{ ok: boolean; messages: ChatMsg[] }> {
  const b = await openBusiness(input.slug);
  const token = clean(input.token, 100);
  if (!b || !token) return { ok: false, messages: [] };
  if (!(await allow(`agent:claim:${await clientIp()}`, 20, 10 * 60))) return { ok: false, messages: [] };
  const conv = await getConversationByToken(b.id, hashToken(token));
  if (!conv) return { ok: false, messages: [] };
  const paid = await getPaidAgentSession(b, clean(input.sessionId, 260));
  if (paid) after(() => recordAffiliateSessionById(b, clean(input.sessionId, 260)));
  if (paid && paid.conversationId === conv.id) {
    const offer = b.serviceAgent.offers.find((o) => o.id === paid.offerId);
    const monthly = Boolean(paid.subscriptionId);
    const endsAt = monthly
      ? new Date((paid.periodEnd ?? Math.floor(Date.now() / 1000) + 31 * 86400) * 1000).toISOString()
      : new Date(Date.now() + (offer?.hours || 24) * 3600 * 1000).toISOString();
    const saved = await addAgentAccess({
      businessId: b.id,
      conversationId: conv.id,
      sessionId: clean(input.sessionId, 260),
      subscriptionId: paid.subscriptionId,
      offerId: paid.offerId,
      title: offer?.title || b.serviceAgent.name,
      billing: monthly ? "monthly" : "once",
      amountCents: paid.amountCents,
      replyLimit: offer?.replies || (monthly ? 600 : 120),
      email: paid.email,
      endsAt,
    });
    if (saved) {
      const es = b.site.lang !== "en";
      const label = offer ? offerPriceLabel(offer, es ? "es" : "en") : "";
      await addConvMessage(conv.id, "ai", es ? `¡Gracias! Tu pago quedó listo${label ? ` (${label})` : ""}. Sigamos donde íbamos.` : `Thank you! Your payment went through${label ? ` (${label})` : ""}. Let's pick up where we left off.`);
      if (paid.email && !conv.email) await updateConversation(conv.id, { email: paid.email });
      const owner = b.userId;
      const money = `$${(paid.amountCents / 100).toFixed(paid.amountCents % 100 ? 2 : 0)}`;
      after(async () => {
        const ownerEs = (await getOwnerLang(owner, es ? "es" : "en")) === "es";
        await pushToUser(owner, {
          title: ownerEs ? `Venta de tu agente: ${money}` : `Your agent made a sale: ${money}`,
          body: `${saved.title}${paid.email ? ` · ${paid.email}` : ""}`.slice(0, 180),
          url: `/dashboard?view=chats&c=${conv.id}`,
          tag: `agent-sale-${saved.id}`,
        }).catch(() => {});
      });
    }
  }
  return { ok: true, messages: (await listConvMessages(conv.id, 0, 60)).map(pub) };
}

// ---------- Reviews of a service agent (only customers who paid) ----------
export type MyReview = { canReview: boolean; rating: number; text: string; name: string };

export async function agentReviewStateAction(input: { slug: string; token: string }): Promise<MyReview> {
  const none = { canReview: false, rating: 0, text: "", name: "" };
  const b = await openBusiness(input.slug);
  const token = clean(input.token, 100);
  if (!b || !token || !b.serviceAgent.name) return none;
  const conv = await getConversationByToken(b.id, hashToken(token));
  if (!conv || !(await conversationPaidAgent(conv.id))) return none;
  const r = await getAgentReviewByConversation(conv.id);
  return { canReview: true, rating: r?.rating ?? 0, text: r?.text ?? "", name: r?.name ?? "" };
}

export async function agentReviewAction(input: { slug: string; token: string; rating: number; text: string; name: string }): Promise<{ ok: boolean }> {
  const b = await openBusiness(input.slug);
  const token = clean(input.token, 100);
  const rating = Math.round(Number(input.rating));
  if (!b || !token || !b.serviceAgent.name || !(rating >= 1 && rating <= 5)) return { ok: false };
  if (!(await allow(`agent:review:${await clientIp()}`, 10, 60 * 60))) return { ok: false };
  const conv = await getConversationByToken(b.id, hashToken(token));
  if (!conv || !(await conversationPaidAgent(conv.id))) return { ok: false };
  await saveAgentReview({
    businessId: b.id,
    conversationId: conv.id,
    rating,
    text: clean(input.text, 600),
    name: clean(input.name, 40) || (b.site.lang === "en" ? "Customer" : "Cliente"),
  });
  return { ok: true };
}


// ---------- the agent's cases (the task it does for the customer) ----------
export type PublicCase = {
  id: string;
  title: string;
  status: AgentCaseRow["status"];
  mode: "live" | "test";
  steps: AgentCaseRow["steps"];
  docs: AgentCaseRow["docs"];
  result: AgentCaseRow["result"];
  waiting: AgentCaseRow["waiting"];
  reminders: { dueAt: string; text: string }[];
};

async function caseForChat(input: { slug: string; token: string; id: string }): Promise<{ b: BusinessRow; c: AgentCaseRow } | null> {
  const b = await openBusiness(input.slug);
  if (!b) return null;
  const token = clean(input.token, 100);
  const conv = token ? await getConversationByToken(b.id, hashToken(token)) : null;
  const c = conv ? await getAgentCase(clean(input.id, 64)) : null;
  if (!conv || !c || c.conversationId !== conv.id || c.businessId !== b.id) return null;
  return { b, c };
}

function publicCase(c: AgentCaseRow): PublicCase {
  // The live view is shown only while the customer has to act in it.
  const w = c.waiting;
  const waiting = w ? { ...w, url: w.kind === "sensitive" || w.kind === "captcha" ? w.url : "" } : null;
  return { id: c.id, title: c.title, status: c.status, mode: c.mode, steps: c.steps, docs: c.docs, result: c.result, waiting, reminders: c.reminders.map((r) => ({ dueAt: r.dueAt, text: r.text })) };
}

export async function getCaseAction(input: { slug: string; token: string; id: string }): Promise<PublicCase | null> {
  const found = await caseForChat(input);
  return found ? publicCase(found.c) : null;
}

// The customer answers from the case card: OK to sign/submit/pay, a correction,
// or "done" after typing something sensitive (or a CAPTCHA) in the live view.
export async function caseReplyAction(input: { slug: string; token: string; id: string; kind: "ok" | "fix" | "done"; note?: string }): Promise<PublicCase | null> {
  const found = await caseForChat(input);
  if (!found) return null;
  const { b, c } = found;
  const es = b.site.lang !== "en";
  if (!(await allow(`case:reply:${c.id}`, 30, 10 * 60))) return publicCase(c);
  let next: AgentCaseRow | null = c;
  if (input.kind === "ok" && c.status === "needs_ok") {
    await addConvMessage(c.conversationId, "visitor", es ? "✓ Sí, hazlo." : "✓ Yes, do it.");
    next = await updateAgentCase(c.id, { status: "working", waiting: null, data: { ...c.data, __ok: new Date().toISOString() } });
  } else if (input.kind === "fix" && (c.status === "needs_ok" || c.status === "needs_input")) {
    const note = clean(input.note, 600);
    if (note) {
      const safe = redactSensitive(note);
      await addConvMessage(c.conversationId, "visitor", safe.text);
      next = await updateAgentCase(c.id, { status: "working", waiting: null, data: { ...c.data, __answers: `${c.data.__answers ? `${c.data.__answers}\n` : ""}${safe.text}`.slice(-2000) } });
    }
  } else if (input.kind === "done" && (c.status === "needs_input" || c.status === "blocked") && c.waiting?.kind !== "info") {
    await addConvMessage(c.conversationId, "visitor", es ? "✓ Listo, ya lo hice en la página." : "✓ Done, I did it on the page.");
    next = await updateAgentCase(c.id, { status: "working", waiting: null });
  }
  return next ? publicCase(next) : null;
}

// The chat drives the agent while it works: each call does a few steps on the
// official pages (or the practice office) and returns the updated file.
export async function advanceCaseAction(input: { slug: string; token: string; id: string }): Promise<{ case: PublicCase | null; more: boolean }> {
  const found = await caseForChat(input);
  if (!found) return { case: null, more: false };
  const { b, c } = found;
  if (c.status !== "working") return { case: publicCase(c), more: false };
  // One worker at a time per case (another tab may be driving it).
  const runAt = c.data.__runAt ? Date.parse(c.data.__runAt) : 0;
  if (runAt && Date.now() - runAt < 120_000) return { case: publicCase(c), more: true };
  if (!(await allow(`case:advance:${c.id}`, 120, 60 * 60))) return { case: publicCase(c), more: false };
  if (!(await serviceAgentGate(b.userId))) return { case: publicCase(c), more: false };
  const locked = await updateAgentCase(c.id, { data: { ...c.data, __runAt: new Date().toISOString() } });
  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host") || "www.sevrii.com";
  const baseUrl = `${h.get("x-forwarded-proto") || "https"}://${host}`;
  try {
    const r = await runForUser(serviceAgentAccount(b.userId), () => advanceCase(b, locked ?? c, baseUrl), "service_agent");
    const fresh = (await updateAgentCase(c.id, { data: Object.fromEntries(Object.entries(r.case.data).filter(([k]) => k !== "__runAt")) })) ?? r.case;
    return { case: publicCase(fresh), more: r.more };
  } catch {
    const cur = await getAgentCase(c.id);
    if (cur) await updateAgentCase(c.id, { data: Object.fromEntries(Object.entries(cur.data).filter(([k]) => k !== "__runAt")) });
    return { case: cur ? publicCase(cur) : null, more: false };
  }
}

import "server-only";
import { blocks, detectOffPlatform, hasOpenClaim, recordFlag } from "./offPlatform";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import {
  addConvMessage,
  addService,
  countPaymentLinks,
  createPaymentLink,
  getBusinessById,
  getConversationForBusiness,
  getUserById,
  homeStats,
  deleteService,
  mergeBusinessSite,
  updateBusinessDetails,
  deleteBusinessForUser,
  updateBusinessWhatsapp,
  appendGalleryPhoto,
  patchBusinessSite,
  setBusinessMarketCategory,
  listBusinessReviews,
  listConvMessages,
  listConversations,
  listPaymentLinks,
  listProjects,
  listServices,
  pageStats,
  removeSitePhoto,
  updateConversation,
  updateService,
  type BusinessRow,
  type UserRow,
} from "@/lib/db";
import { ensureCustomer, isStaffAdmin, limitsFor, siteUrl } from "@/lib/billing";
import {
  MAX_BUDGET_CENTS,
  MAX_DAYS,
  MIN_BUDGET_CENTS,
  MIN_DAILY_CENTS,
  adArea,
  adsOrderable,
  adsReady,
  businessPhotos,
  countOrdersToday,
  createAdOrder,
  feeFor,
  feePct,
  getAdOrder,
  launchAdOrder,
  listAdOrders,
  listAdOrdersByStatus,
  markAdOrderLive,
  recordAdStats,
  refreshAdStats,
  refundAdOrder,
  screenAd,
  setAdOrderNote,
  stopAdOrder,
} from "@/lib/sevriiAds";
import { MAX_OPEN_IDEAS, addVideoIdea, countOpenIdeas, getAdVideo, getMarketingPlan, listAdVideos, saveMarketingPlan } from "@/lib/adVideos";
import { emailVisitorReply } from "@/lib/notify";
import { allow } from "@/lib/guard";
import { CUSTOM_LAYOUTS, LIMITS, PAGE_SECTIONS, ownsBlob, parseSections, type PageSection, type Point, type FaqItem } from "@/lib/site";
import { isPlaceholderName, renameProject, changePageLink, cleanPageLink } from "@/lib/projectName";
import { keywordCategory, publishBusiness } from "@/lib/marketplace";
import { MARKET_CATEGORIES, isMarketCategory } from "@/lib/marketCategories";
import { mediaPlan } from "@/lib/mediaAdvice";
import { fetchRemoteImage } from "@/lib/remoteImage";
import { normalizePhone } from "@/lib/site";
import { lookupPlace, stateCode } from "@/lib/geo";
import { del, put } from "@vercel/blob";
import { runForUser } from "@/lib/usage";
import { MAX_AMOUNT_CENTS, MIN_AMOUNT_CENTS, payLinkUrl } from "@/lib/payments";
import { PLAYBOOKS, PLAYBOOK_NOTE, findPlaybook, playbookNames } from "@/lib/mcpPlaybooks";
import { VISITOR_AI_OFF } from "@/lib/visitorAiOff";

// What an AI app (Claude…) can do on an owner's Sevrii account through the
// MCP connector. Every tool works only on the businesses of the user behind
// the access token, with the same limits as the panel.

type Args = Record<string, unknown>;
type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  // Only for Sevrii's own admins (the founder's Claude reviewing and publishing ads).
  admin?: boolean;
  run: (user: UserRow, args: Args) => Promise<string>;
};

export class ToolError extends Error {}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const long = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "");
const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const toCents = (raw: unknown): number | null => {
  const s = String(raw ?? "").replace(/[$,\s]/g, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
};

const projectProp = {
  project: { type: "string", description: "Business name, slug or id. Optional when the owner has only one business (list_projects shows them)." },
};

// The business the owner means: by id, slug or name; the first one if they have only one.
async function pickBusiness(user: UserRow, args: Args): Promise<BusinessRow> {
  const all = await listProjects(user.id);
  if (all.length === 0) throw new ToolError("This Sevrii account has no business yet. Create one at sevrii.com first.");
  const want = str(args.project, 120).toLowerCase();
  let hit = all[0];
  if (want) {
    const found = all.find((p) => p.id === want || p.slug.toLowerCase() === want) ?? all.find((p) => p.name.toLowerCase() === want) ?? all.find((p) => p.name.toLowerCase().includes(want));
    if (!found) throw new ToolError(`No business called "${want}". Businesses: ${all.map((p) => p.name).join(", ")}.`);
    hit = found;
  } else if (all.length > 1) {
    // Several businesses and none named: use the first, but say so.
  }
  const b = await getBusinessById(hit.id);
  if (!b || b.userId !== user.id) throw new ToolError("Business not found.");
  return b;
}

const refresh = (b: BusinessRow) => {
  revalidatePath("/dashboard");
  revalidatePath(`/site/${b.slug}`);
};

async function pageIsLive(b: BusinessRow): Promise<boolean> {
  if (!b.published) return false;
  const owner = await getUserById(b.userId);
  return Boolean(owner && limitsFor(owner).canPublish);
}

// Sevrii's order for a new business, so Claude always guides the owner the same
// way: plan → page → publish → Payments → a payment link for each package →
// photos → marketing. Payments come right after publishing: a page that can't
// charge loses the customers marketing brings.
const normTitle = (x: string) => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const priceCents = (raw: string | null): number | null => {
  const m = /(\d[\d,]*(?:\.\d{1,2})?)/.exec(String(raw ?? ""));
  if (!m) return null;
  const c = Math.round(Number(m[1].replace(/,/g, "")) * 100);
  return Number.isFinite(c) && c > 0 ? c : null;
};
type SetupStep = { step: string; done: boolean; note?: string };
// Sevrii Work: a person's profile to get hired (not a business).
const JOB_TYPE = "Sevrii Work job profile (to find a job: companies message them and invite them to video interviews; no payments)";
async function setupStatus(user: UserRow, b: BusinessRow): Promise<{ steps: SetupStep[]; next_step: string; payments_ready: boolean; packages_without_pay_link: { name: string; price: string | null }[] }> {
  const isJob = b.site.kind === "job";
  const [services, links, plan] = await Promise.all([
    listServices(b.id),
    !isJob && b.payStatus === "ready" ? listPaymentLinks(b.id).catch(() => []) : Promise.resolve([]),
    getMarketingPlan(b.id).catch(() => null),
  ]);
  const active = links.filter((l) => l.active);
  const hasLink = (name: string) => {
    const n = normTitle(name);
    return Boolean(n) && active.some((l) => normTitle(l.title) === n || normTitle(l.title).includes(n));
  };
  const hasPlan = limitsFor(user).canPublish;
  const created = Boolean(b.site.start) || Boolean(b.published);
  const published = Boolean(b.published);
  const payReady = !isJob && b.payStatus === "ready" && Boolean(b.stripeAccountId);
  const missing = isJob ? [] : services.filter((x) => !hasLink(x.name)).map((x) => ({ name: x.name, price: x.price }));
  const photos = [b.site.coverUrl, ...(b.site.gallery || [])].filter(Boolean).length;
  const payUrl = `${siteUrl()}/dashboard?view=payments`;
  const steps: SetupStep[] = [
    isJob
      ? { step: "1. Work profile created (job title, summary, expected pay)", done: created && services.length > 0 }
      : { step: "1. Page created (title, description, at least one package)", done: created && services.length > 0 },
    { step: isJob ? "2. Sevrii plan active (needed to publish)" : "2. Sevrii plan active (needed to publish and to charge)", done: hasPlan },
    { step: "3. Page published", done: published },
    ...(isJob
      ? []
      : [
          { step: "4. Payments turned on (the owner signs up with Stripe inside Sevrii → Payments)", done: payReady, note: payReady ? undefined : b.payStatus === "pending" ? "Started but not finished: Stripe still needs some details." : "Not started." },
          { step: "5. A payment link for each package (same name and price), so each package shows a Pay button", done: payReady && services.length > 0 && missing.length === 0 },
        ]),
    isJob
      ? { step: "4. A profile photo (and photos of their work, if it can be shown)", done: photos >= 1, note: `${photos} photo(s) now.` }
      : { step: "6. Photos and video on the page", done: photos >= 3, note: `${photos} photo(s) now.` },
    isJob
      ? { step: "5. Reaching companies: share the profile link and a campaign to the businesses that hire this work", done: Boolean(plan) }
      : { step: "7. Marketing: strategy saved, then videos and ads", done: Boolean(plan) },
  ];
  let next: string;
  if (isJob) {
    if (!created || services.length === 0)
      next = "This is a Sevrii Work job profile: the person wants a job, and Sevrii is made for that. Build the profile first: follow get_playbook perfil-empleo (ask the job they want, their experience, skills, studies, availability and expected pay, one question at a time; never invent anything).";
    else if (!hasPlan) next = `To publish the profile they need a Sevrii plan: they choose it in Sevrii → Planes (${siteUrl()}/dashboard?view=plans).`;
    else if (!published) next = "Show them a summary of the profile and, when they say so, publish it with publish_page. No Payments step: a job profile doesn't charge.";
    else if (photos < 1) next = "NEXT: a good profile photo (face, clear light, plain background) and, if their work can be shown, 2–3 photos of it. They upload them in Sevrii → Store → Editar. Then reaching companies.";
    else if (!plan) next = "NEXT: reach companies. Help them send the profile link to the businesses that hire their kind of work, and plan a campaign that takes the profile to them (get_playbook perfil-empleo, step 5).";
    else next = "Everything is set up. Keep the profile current, answer companies fast (list_conversations, draft the reply, send it with their OK) and prepare them for the video interviews companies request in the chat.";
    return { steps, next_step: next, payments_ready: false, packages_without_pay_link: [] };
  }
  if (!created || services.length === 0) next = "Build the page first: follow get_playbook armar-pagina (title, description, packages).";
  else if (!hasPlan) next = `The owner needs a Sevrii plan to publish and charge: they choose it in Sevrii → Planes (${siteUrl()}/dashboard?view=plans).`;
  else if (!published) next = "Show the owner a summary of the page and, when they say so, publish it with publish_page.";
  else if (!isJob && !payReady)
    next = `NEXT: turn on Payments, before marketing or anything else. Without it customers can't pay and the page has no Pay buttons. Tell the owner, in simple words, that the next step is to activate their payments: open Sevrii → Payments (${payUrl}), tap the button to activate payments and fill in what Stripe asks (their details and the bank account where the money arrives; Sevrii never sees the bank details). It takes about 5 minutes. They do this themselves: you can't do it for them. Explain that Sevrii takes 5% per payment, everything included, and the money reaches their bank in about 2 business days. Ask them to tell you when they finish, then call get_next_step again.`;
  else if (missing.length)
    next = `NEXT: create the payments for the packages, before marketing. These packages don't have a payment link yet, so they show no Pay button: ${missing.map((m) => `"${m.name}" (${m.price || "no price"})`).join(", ")}. Show the owner the list and, with their OK, call create_payment_link once per package with exactly the package name as title and its price as amount_usd (a package without a clear price: ask the owner). Then tell them their page now has a Pay button on each package.`;
  else if (photos < 3) next = "Payments are ready. NEXT: photos and video, the first thing customers see. Call photo_video_plan and give the owner a short list of what to photograph and record. Then marketing (get_playbook empezar-marketing).";
  else if (!plan) next = "Page, payments and photos are ready. NEXT: marketing to bring customers: follow get_playbook empezar-marketing.";
  else next = "Everything is set up. Keep going with marketing (videos and ads) and answering customers quickly (get_playbook atender-clientes).";
  return { steps, next_step: next, payments_ready: payReady, packages_without_pay_link: missing };
}

// Marketing before Payments sends customers to a page where they can't pay.
async function paymentsFirstNote(user: UserRow, b: BusinessRow): Promise<string> {
  if (b.site.kind === "job") return "";
  const st = await setupStatus(user, b);
  if (st.payments_ready && !st.packages_without_pay_link.length) return "";
  return `IMPORTANT, before marketing: ${st.next_step}\nTell the owner this first. Only go on with marketing if they still want to after hearing it.\n\n`;
}

const TOOLS: Tool[] = [
  {
    name: "get_next_step",
    title: "What to do next",
    description:
      "The owner's setup checklist in Sevrii's order (business: page → plan → publish → Payments → a payment link for each package → photos → marketing; Sevrii Work job profile: profile → plan → publish → photo → reaching companies, no Payments) and the exact next step. Call it at the start of a conversation, after publishing and after each step, and follow next_step: never skip ahead (e.g. never start marketing before Payments and the packages' payment links are ready).",
    inputSchema: { type: "object", properties: { ...projectProp }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      return JSON.stringify({ business: b.name, ...(await setupStatus(user, b)) }, null, 2);
    },
  },
  {
    name: "list_projects",
    title: "List businesses",
    description: "List the owner's profiles on Sevrii: each one's type (a business that sells services, or a Sevrii Work job profile for finding a job), name, slug, page link, published or not and number of packages.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async (user) => {
      const all = await listProjects(user.id);
      if (!all.length) return "No businesses yet.";
      return JSON.stringify(
        all.map((p) => ({ id: p.id, type: p.kind === "job" ? JOB_TYPE : "business (services)", name: p.name, slug: p.slug, page: `${siteUrl()}/site/${p.slug}`, published: p.published, packages: p.services, city: p.city })),
        null,
        2
      );
    },
  },
  {
    name: "list_conversations",
    title: "List customer chats",
    description: "List the most recent customer conversations on a business's page: who, last message, whether the owner has unread messages, and whether the customer asked for a person. The page chat has no automatic AI: the owner answers, by hand or by asking you.",
    inputSchema: {
      type: "object",
      properties: { ...projectProp, limit: { type: "integer", minimum: 1, maximum: 50, description: "How many (default 20)." }, only_unread: { type: "boolean", description: "Only chats with unread messages or waiting for the owner." } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const limit = Math.min(50, Math.max(1, Number(args.limit) || 20));
      let rows = await listConversations(b.id, args.only_unread ? 50 : limit);
      if (args.only_unread) rows = rows.filter((c) => c.ownerUnread > 0 || c.handoff).slice(0, limit);
      if (!rows.length) return `No conversations on ${b.name}${args.only_unread ? " waiting for you" : ""}.`;
      return JSON.stringify(
        {
          business: b.name,
          conversations: rows.map((c) => ({
            id: c.id,
            customer: c.name || "Anonymous visitor",
            phone: c.phone || undefined,
            email: c.email || undefined,
            last_message: c.lastMessage,
            last_message_at: c.lastMessageAt,
            unread: c.ownerUnread,
            wants_a_person: c.handoff,
            ai_answering: c.aiEnabled && !VISITOR_AI_OFF,
          })),
        },
        null,
        2
      );
    },
  },
  {
    name: "read_conversation",
    title: "Read a customer chat",
    description: "Read the messages of one customer conversation (customer, Sevrii's automatic notices and owner), with the customer's contact details.",
    inputSchema: { type: "object", properties: { ...projectProp, conversation_id: { type: "string", description: "From list_conversations." } }, required: ["conversation_id"], additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const conv = await getConversationForBusiness(b.id, str(args.conversation_id, 64));
      if (!conv) throw new ToolError("Conversation not found on this business.");
      const msgs = await listConvMessages(conv.id, 0, 200);
      const who = { visitor: conv.name || "Customer", ai: "Sevrii (automatic)", owner: "Owner" } as const;
      return JSON.stringify(
        {
          customer: { name: conv.name || null, phone: conv.phone || null, email: conv.email || null },
          wants_a_person: conv.handoff,
          ai_answering: conv.aiEnabled && !VISITOR_AI_OFF,
          messages: msgs.map((m) => ({ from: who[m.role], at: m.createdAt, text: m.content })),
        },
        null,
        2
      );
    },
  },
  {
    name: "reply_to_conversation",
    title: "Reply to a customer",
    description:
      "Send a message to the customer as the owner. If the customer isn't on the page and left an email, they also get it by email. Show the owner the message first and only send what they approved.",
    inputSchema: {
      type: "object",
      properties: { ...projectProp, conversation_id: { type: "string" }, message: { type: "string", maxLength: 2000 } },
      required: ["conversation_id", "message"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true, openWorldHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const conv = await getConversationForBusiness(b.id, str(args.conversation_id, 64));
      const body = long(args.message, 2000);
      if (!conv) throw new ToolError("Conversation not found on this business.");
      if (!body) throw new ToolError("The message is empty.");
      if (!(await allow(`ochat:${b.id}`, 120, 10 * 60))) throw new ToolError("Too many messages right now. Try again in a few minutes.");
      // Every charge goes through Sevrii (5% all included): no Zelle, cash, bank
      // transfers or "pay me directly". Such a message isn't sent.
      const offHit = detectOffPlatform(body);
      if (offHit) {
        await recordFlag({ businessId: b.id, conversationId: conv.id, source: "owner_claude", term: offHit.term, snippet: body }).catch(() => {});
        if (blocks(offHit, body))
          throw new ToolError(
            "Not sent: on Sevrii every customer pays only with the business's Sevrii payment links (create_payment_link). Asking for Zelle, Cash App, cash, a bank transfer or a direct payment isn't allowed and can get the account suspended. Offer a Sevrii payment link instead."
          );
      }
      await updateConversation(conv.id, { aiEnabled: false, handoff: false, read: true });
      await addConvMessage(conv.id, "owner", body);
      let emailed = false;
      if (conv.email && Date.now() - Date.parse(conv.visitorSeenAt) > 90 * 1000 && (await pageIsLive(b))) {
        const okToMail =
          (await allow(`vmail:conv10:${conv.id}`, 1, 10 * 60)) &&
          (await allow(`vmail:conv:${conv.id}`, 3, 24 * 60 * 60)) &&
          (await allow(`vmail:biz:${b.id}`, 30, 24 * 60 * 60));
        if (okToMail) {
          emailed = true;
          after(() => emailVisitorReply(b, conv, body));
        }
      }
      return `Sent to ${conv.name || "the customer"}${emailed ? " (also by email, since they're not on the page)" : ""}.`;
    },
  },
  {
    name: "get_stats",
    title: "Page statistics",
    description: "Visits, unique visitors, chats, contacts left, orders, payments and sales of a business's page for the last 7, 30 or 90 days, plus visitors on the page right now and the top cities.",
    inputSchema: { type: "object", properties: { ...projectProp, days: { type: "integer", enum: [7, 30, 90], description: "Default 30." } }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const days = [7, 30, 90].includes(Number(args.days)) ? Number(args.days) : 30;
      const [h, p] = await Promise.all([homeStats(b.id, days), pageStats(b.id, days)]);
      return JSON.stringify(
        {
          business: b.name,
          period_days: days,
          visits: h.sessions,
          unique_visitors: h.uniques,
          live_now: h.live,
          chats: p.chats,
          contacts_left: p.contacts,
          orders: h.orders,
          payments: p.payments,
          sales: usd(h.salesCents),
          conversion_rate: h.uniques ? `${((h.orders / h.uniques) * 100).toFixed(1)}%` : "0%",
          top_cities: h.places.slice(0, 5).map((g) => `${g.city || "?"}, ${g.country} (${g.n})`),
        },
        null,
        2
      );
    },
  },
  {
    name: "list_packages",
    title: "List packages and prices",
    description: "List the packages / services and prices shown on a business's page.",
    inputSchema: { type: "object", properties: { ...projectProp }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const rows = await listServices(b.id);
      if (!rows.length) return `${b.name} has no packages yet.`;
      return JSON.stringify({ business: b.name, packages: rows.map((s) => ({ id: s.id, name: s.name, price: s.price, description: s.description })) }, null, 2);
    },
  },
  {
    name: "update_package",
    title: "Change a package",
    description: "Change the name, price or description of one package on the page. The change is live on the page right away.",
    inputSchema: {
      type: "object",
      properties: {
        ...projectProp,
        package_id: { type: "string", description: "From list_packages." },
        name: { type: "string" },
        price: { type: "string", description: 'As shown on the page, e.g. "$40" or "From $120".' },
        description: { type: "string" },
      },
      required: ["package_id"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const current = await listServices(b.id);
      const s = current.find((x) => x.id === str(args.package_id, 64));
      if (!s) throw new ToolError("Package not found on this business.");
      if (!(await allow(`mcp:svc:${b.id}`, 60, 60 * 60))) throw new ToolError("Too many changes right now. Try again later.");
      const fields: { name?: string; price?: string | null; description?: string | null } = {};
      if (typeof args.name === "string") {
        const n = str(args.name, LIMITS.serviceName);
        if (!n) throw new ToolError("The name can't be empty.");
        fields.name = n;
      }
      if (typeof args.price === "string") fields.price = str(args.price, LIMITS.servicePrice) || null;
      if (typeof args.description === "string") fields.description = str(args.description, LIMITS.serviceDescription) || null;
      if (!Object.keys(fields).length) throw new ToolError("Nothing to change: send name, price or description.");
      await updateService(s.id, fields);
      refresh(b);
      return `Updated "${fields.name ?? s.name}"${fields.price !== undefined ? ` — price now ${fields.price ?? "(none)"}` : ""}.`;
    },
  },
  {
    name: "add_package",
    title: "Add a package",
    description: "Add a new package / service with its price to a business's page (max 30). It shows on the page right away.",
    inputSchema: {
      type: "object",
      properties: { ...projectProp, name: { type: "string" }, price: { type: "string", description: 'e.g. "$45"' }, description: { type: "string" } },
      required: ["name", "price"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const name = str(args.name, LIMITS.serviceName);
      const price = str(args.price, LIMITS.servicePrice);
      const description = str(args.description, LIMITS.serviceDescription);
      if (!name || !price) throw new ToolError("A package needs a name and a price.");
      const current = await listServices(b.id);
      if (current.length >= 30) throw new ToolError("This page already has 30 packages (the maximum).");
      if (!(await allow(`mcp:svc:${b.id}`, 60, 60 * 60))) throw new ToolError("Too many changes right now. Try again later.");
      await addService(b.id, name, price, description || undefined, current.length);
      // The first package may complete the fixed top: then the page gets created.
      let note = "";
      const created = Boolean(b.site.start) || Boolean(b.published);
      if (!created) {
        if (b.site.headline && b.pitch) {
          await mergeBusinessSite(b.id, b.site, { start: "ready", design: "classic", hidden: [] } as never);
          note = " The page is now created with Sevrii's template.";
        } else note = ` The page isn't created yet: it still needs ${[!b.site.headline && "a title", !b.pitch && "a description"].filter(Boolean).join(" and ")} (set_page_top).`;
      }
      refresh(b);
      return `Added "${name}" (${price}) to ${b.name}.${note}`;
    },
  },
  {
    name: "create_payment_link",
    title: "Create a payment link",
    description: "Create a Stripe payment link for a business so a customer can pay by card. Amount in US dollars, between $15 and $10,000. Returns the link to share with the customer.",
    inputSchema: {
      type: "object",
      properties: { ...projectProp, title: { type: "string", description: 'What is being paid, e.g. "Corte y barba".' }, amount_usd: { type: "number", minimum: 15, maximum: 10000 }, description: { type: "string" } },
      required: ["title", "amount_usd"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true, openWorldHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      if (!limitsFor(user).payments) throw new ToolError("Payment links need an active Sevrii plan.");
      if (b.payStatus !== "ready") throw new ToolError(`Payments aren't turned on for this business yet. The owner turns them on in Sevrii → Payments (${siteUrl()}/dashboard?view=payments): they sign up with Stripe there (about 5 minutes; you can't do it for them). Then create the payment links.`);
      const title = str(args.title, 80);
      if (title.length < 2) throw new ToolError("The title is too short.");
      const cents = toCents(args.amount_usd);
      if (cents === null || cents < MIN_AMOUNT_CENTS || cents > MAX_AMOUNT_CENTS) throw new ToolError("The amount must be between $15 and $10,000.");
      if (!(await allow(`payments:link:${b.id}`, 40, 60 * 60))) throw new ToolError("Too many links in the last hour. Try again later.");
      if ((await countPaymentLinks(b.id)) >= 100) throw new ToolError("This business already has 100 payment links (the maximum).");
      const link = await createPaymentLink(b.id, title, cents, str(args.description, 240) || null);
      const left = (await setupStatus(user, b)).packages_without_pay_link;
      return `Payment link for "${title}" (${usd(cents)}): ${payLinkUrl(link.id)}${left.length ? `\nPackages still without a payment link (no Pay button yet): ${left.map((m) => `"${m.name}" (${m.price || "no price"})`).join(", ")}.` : "\nEvery package now has its payment link: each one shows a Pay button on the page."}`;
    },
  },

  // ---------- Store: the owner's page, built by Claude ----------
  {
    name: "get_page",
    title: "Read the page",
    description:
      "Everything on the business's Sevrii page: the fixed top (name, title, description, key points, offer, packages, photos), the standard sections below (trust badges, how it works, FAQ, final call to action, their order and which are hidden), the custom sections added below, the page link, and whether it's created and published. Call before editing the page.",
    inputSchema: { type: "object", properties: { ...projectProp }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const site = b.site;
      const services = await listServices(b.id);
      return JSON.stringify(
        {
          business: b.name,
          page: `${siteUrl()}/site/${b.slug}`,
          page_link: b.slug,
          page_type: site.kind === "job" ? "job profile (shared by link, not in the marketplace)" : "services",
          in_marketplace: Boolean(b.published) && site.kind !== "job",
          marketplace_category: isMarketCategory(b.marketCategory) ? b.marketCategory : "not chosen yet (the owner picks it in Store → Editar, or set it with update_business_info)",
          created: Boolean(site.start) || Boolean(b.published),
          published: Boolean(b.published),
          next_step: (await setupStatus(user, b)).next_step,
          top_fixed: {
            title: site.headline || null,
            description: b.pitch || null,
            key_points: site.keyPoints,
            offer: site.offer,
            packages: services.map((x) => ({ id: x.id, name: x.name, price: x.price, description: x.description })),
            photos: [site.coverUrl, ...site.gallery].filter(Boolean).length,
            video: Boolean(site.videoUrl),
          },
          sections_below: {
            trust_badges: site.features,
            how_it_works: site.steps,
            faq: site.faq,
            call_to_action: { title: site.ctaTitle, text: site.ctaText, note: site.ctaNote },
            order: site.order,
            hidden: site.hidden.filter((h) => (PAGE_SECTIONS as readonly string[]).includes(h)),
            available_sections: { trust: "trust badges", offerBand: "offer band", services: "packages grid", photos: "photo gallery", steps: "how it works", faq: "FAQ", cta: "final call to action" },
          },
          custom_sections: site.sections,
          photo_list: { cover: site.coverUrl || null, gallery: site.gallery },
        },
        null,
        2
      );
    },
  },
  {
    name: "set_page_top",
    title: "Write the page's fixed top",
    description:
      "Fill or change the fixed top of the page (Sevrii's template, the same for every business): business name, title, description, up to 5 key points, and the offer. The offer is optional but always recommend one: it's one of the things that most gets customers to write or pay today, so suggest 1 or 2 concrete, real options for this business (a first-time discount, a free diagnosis, a bonus that removes an objection, with an end date) and save only the one the owner accepts; if they say no, save \"none\" and don't push again. Packages are managed separately (the package tools). If the page isn't created yet and it has a title, a description and at least one package, this creates it (until the owner adds photos, the page shows Sevrii's green cards with their packages and prices). Write persuasive but honest copy in the customers' language; never invent licenses, years, reviews or results.",
    inputSchema: {
      type: "object",
      properties: {
        ...projectProp,
        business_name: { type: "string", maxLength: 80 },
        title: { type: "string", maxLength: 200, description: "The big promise at the top, e.g. “Sal con el corte que pediste, sin esperas”." },
        description: { type: "string", maxLength: 700 },
        key_points: { type: "array", maxItems: 5, items: { type: "object", properties: { title: { type: "string", maxLength: 80 }, text: { type: "string", maxLength: 360 } }, required: ["title"], additionalProperties: false } },
        offer: {
          description: "A real offer the owner agreed to, or the string \"none\".",
          anyOf: [
            { type: "string", enum: ["none"] },
            { type: "object", properties: { label: { type: "string", maxLength: 160 }, old_price: { type: "string", maxLength: 30 }, new_price: { type: "string", maxLength: 30 }, ends_at: { type: "string", description: "YYYY-MM-DD" } }, required: ["label"], additionalProperties: false },
          ],
        },
      },
      additionalProperties: false,
    },
    annotations: { destructiveHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      if (!(await allow(`mcp:page:${b.id}`, 60, 60 * 60))) throw new ToolError("Too many changes right now. Try again later.");
      const patch: Record<string, unknown> = {};
      const done: string[] = [];
      if (typeof args.title === "string") {
        patch.headline = str(args.title, LIMITS.headline);
        done.push("title");
      }
      if (Array.isArray(args.key_points)) {
        patch.keyPoints = (args.key_points as Args[]).slice(0, LIMITS.keyPoints).map((k) => ({ title: str(k.title, LIMITS.pointTitle), text: str(k.text, LIMITS.pointText) })).filter((k) => k.title) as Point[];
        done.push("key points");
      }
      if (args.offer === "none") {
        patch.offer = null;
        patch.declined = [...new Set([...b.site.declined, "offer"])];
        done.push("no offer");
      } else if (args.offer && typeof args.offer === "object") {
        const o = args.offer as Args;
        const label = str(o.label, LIMITS.offerLabel);
        if (!label) throw new ToolError("The offer needs a label.");
        const ends = str(o.ends_at, 10);
        patch.offer = { label, oldPrice: str(o.old_price, LIMITS.offerPrice), newPrice: str(o.new_price, LIMITS.offerPrice), endsAt: /^\d{4}-\d{2}-\d{2}$/.test(ends) ? ends : "" };
        patch.declined = b.site.declined.filter((d) => d !== "offer");
        done.push("offer");
      }
      if (typeof args.description === "string") {
        await updateBusinessDetails(b.id, { pitch: str(args.description, LIMITS.pitch) });
        done.push("description");
      }
      if (typeof args.business_name === "string") {
        const name = str(args.business_name, LIMITS.name);
        if (name && !isPlaceholderName(name)) {
          await renameProject(b, name);
          done.push("name");
        }
      }
      // Create the page once the fixed top is complete.
      const fresh0 = (await getBusinessById(b.id)) ?? b;
      const services = await listServices(b.id);
      const photos = [fresh0.site.coverUrl, ...fresh0.site.gallery].filter(Boolean);
      const headline = (patch.headline as string | undefined) ?? fresh0.site.headline;
      const created = Boolean(fresh0.site.start) || Boolean(fresh0.published);
      let note = "";
      if (!created) {
        const missing: string[] = [];
        if (!headline) missing.push("a title");
        if (!fresh0.pitch) missing.push("a description");
        if (!services.length) missing.push("at least one package (add_package)");
        if (missing.length) note = ` The page isn't created yet: it still needs ${missing.join(", ")}.`;
        else {
          Object.assign(patch, { start: "ready", design: "classic", hidden: [] });
          note = " The page is now created with Sevrii's template.";
        }
      }
      // Photos and video are the first thing customers see: say what's missing.
      if (photos.length < 4 || !fresh0.site.videoUrl) {
        note += ` Media: ${photos.length} photo${photos.length === 1 ? "" : "s"}${fresh0.site.videoUrl ? ", 1 video" : ", no video"} on the page${photos.length ? "" : " (it shows Sevrii's green package cards for now)"}. Real photos and a short video sell the most.`;
      }
      if (Object.keys(patch).length) await mergeBusinessSite(b.id, fresh0.site, patch as never);
      refresh(fresh0);
      if (!done.length && !note) throw new ToolError("Nothing to change.");
      return `Saved: ${done.join(", ") || "nothing new"}.${note} The owner sees it in Sevrii → Store.`;
    },
  },
  {
    name: "update_business_info",
    title: "Change the business details",
    description:
      "Change the business's own details shown on its page and used by the marketplace: the page type (services or job profile), the business name, the page's link (sevrii.com/site/<link>; the old link keeps working and redirects), type of business (category), city, where it works (in person in an area, or online for its country, one US state or the whole world), the short place text, WhatsApp, phone, hours and the owner's first name for the chat. Send only what changes, and only what the owner said.",
    inputSchema: {
      type: "object",
      properties: {
        ...projectProp,
        business_name: { type: "string", maxLength: 80, description: "The business's name as customers see it. While the page is a draft, its link follows the new name." },
        page_link: { type: "string", maxLength: 80, description: "The page's link, e.g. “arm-consulting” for sevrii.com/site/arm-consulting (lowercase letters, numbers and dashes)." },
        category: { type: "string", maxLength: 60, description: "Type of business, e.g. “Diseño web y tiendas Shopify”." },
        marketplace_category: { type: "string", enum: [...MARKET_CATEGORIES], description: "The section of the Sevrii marketplace (sevrii.com) where customers find the page. The owner chooses it: propose the closest one and set it only with their OK." },
        city: { type: "string", maxLength: 80, description: "The business's city, as the owner says it." },
        service: { type: "string", enum: ["in_person", "online"], description: "in_person = done at the customer's place or the owner's (needs service_city); online = delivered remotely." },
        service_city: { type: "string", maxLength: 80, description: "In person: base city with state, or a 5-digit ZIP (US), e.g. “Brooklyn, NY” or “11211”." },
        radius_miles: { type: "number", minimum: 1, maximum: 300, description: "In person: how far they travel, in miles." },
        online_reach: { type: "string", enum: ["country", "state", "world"], description: "Online: customers in their whole country, only one US state, or any country." },
        online_state: { type: "string", maxLength: 30, description: "Online with online_reach=state: the US state, e.g. “TX”." },
        place_text: { type: "string", maxLength: 120, description: "Short place shown on the page, e.g. “Remoto · cualquier país” or “Miami-Dade y Broward”." },
        whatsapp: { type: "string", maxLength: 30, description: "WhatsApp number with country code, e.g. +13055550123." },
        phone: { type: "string", maxLength: 30, description: "Phone with country code." },
        hours: { type: "string", maxLength: 160, description: "e.g. “Lun–Sáb 9am–6pm”." },
        owner_name: { type: "string", maxLength: 40, description: "How customers see the owner in the chat, e.g. “William”." },
      },
      additionalProperties: false,
    },
    annotations: { destructiveHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      if (!(await allow(`mcp:page:${b.id}`, 60, 60 * 60))) throw new ToolError("Too many changes right now. Try again later.");
      const done: string[] = [];
      const notes: string[] = [];
      const details: Partial<{ category: string; city: string | null }> = {};
      const category = str(args.category, 60);
      if (category) {
        details.category = category;
        done.push("category");
      }
      if (typeof args.city === "string") {
        details.city = str(args.city, 80) || null;
        done.push("city");
      }
      if (Object.keys(details).length) await updateBusinessDetails(b.id, details);
      // The marketplace section the owner chose; a new type of business only
      // places a page that has none yet (an owner's choice is never replaced).
      if (isMarketCategory(args.marketplace_category)) {
        await setBusinessMarketCategory(b.id, args.marketplace_category);
        done.push("marketplace category");
      } else if (category && !isMarketCategory(b.marketCategory)) {
        await setBusinessMarketCategory(b.id, keywordCategory([b.name, category, b.site.headline].filter(Boolean).join(" "))).catch(() => {});
      }

      const patch: Record<string, unknown> = {};
      const abroad = Boolean(b.plan.profile.country) && b.plan.profile.country !== "US";
      const service = args.service === "online" ? "online" : args.service === "in_person" ? "in_person" : "";
      const reachScope = args.online_reach === "world" ? "world" : args.online_reach === "state" ? "state" : "us";
      if (service === "online") {
        patch.reachMode = "remote";
        if (abroad) Object.assign(patch, { reachScope: reachScope === "world" ? "world" : "us", baseState: "" });
        else {
          const st = stateCode(str(args.online_state, 30)) || stateCode(b.site.baseState || "") || "";
          if (reachScope === "state" && !st) notes.push("online_state: which US state? Ask the owner.");
          patch.reachScope = reachScope === "world" ? "world" : reachScope === "state" && st ? "state" : "us";
          if (reachScope === "state" && st) patch.baseState = st;
        }
        done.push("works online");
      } else if (service === "in_person" || typeof args.service_city === "string" || typeof args.radius_miles === "number") {
        const where = str(args.service_city, 80);
        if (abroad) {
          patch.reachMode = "local";
          if (where) Object.assign(patch, { baseCity: where, baseState: "", baseLat: null, baseLon: null, baseZip: "" });
        } else if (where) {
          const place = lookupPlace(where, b.site.baseState || undefined);
          if (!place) notes.push("service_city: that city wasn't found; ask the owner for their 5-digit ZIP code.");
          else {
            Object.assign(patch, { reachMode: "local", baseCity: place.city, baseState: place.state, baseLat: place.lat, baseLon: place.lon });
            const zip = /\b(\d{5})\b/.exec(where)?.[1];
            if (zip) patch.baseZip = zip;
          }
        } else if (service === "in_person" && b.site.baseLat === null) notes.push("service_city: in person needs the base city or ZIP.");
        else if (service === "in_person") patch.reachMode = "local";
        if (typeof args.radius_miles === "number" && Number.isFinite(args.radius_miles)) patch.reachRadius = Math.max(1, Math.min(300, Math.round(args.radius_miles)));
        if (patch.reachMode || patch.reachRadius) done.push("service area");
      }
      if (typeof args.place_text === "string") {
        patch.serviceArea = str(args.place_text, LIMITS.serviceArea);
        done.push("place shown");
      }
      if (typeof args.hours === "string") {
        patch.hours = str(args.hours, LIMITS.hours);
        done.push("hours");
      }
      if (typeof args.owner_name === "string") {
        patch.ownerName = str(args.owner_name, 40);
        done.push("owner name");
      }
      if (typeof args.phone === "string") {
        const ph = str(args.phone, 30);
        const n = ph ? normalizePhone(ph) : "";
        if (ph && !n) notes.push("phone: not a valid number; include the country code, e.g. +13055550123.");
        else {
          patch.phone = n || "";
          done.push("phone");
        }
      }
      if (Object.keys(patch).length) await mergeBusinessSite(b.id, b.site, patch as never);
      if (typeof args.whatsapp === "string") {
        const wa = str(args.whatsapp, 30);
        const n = wa ? normalizePhone(wa) : "";
        if (wa && !n) notes.push("whatsapp: not a valid number; include the country code, e.g. +13055550123.");
        else {
          await updateBusinessWhatsapp(b.id, n || "");
          done.push("WhatsApp");
        }
      }
      // The business name and the page's link (sevrii.com/site/<link>).
      let cur = b;
      const newName = str(args.business_name, LIMITS.name);
      if (newName && newName !== b.name && !isPlaceholderName(newName)) {
        await renameProject(b, newName);
        cur = (await getBusinessById(b.id)) ?? b;
        done.push(cur.slug !== b.slug ? `name (page link now ${siteUrl()}/site/${cur.slug})` : "name");
      }
      const wantLink = str(args.page_link, 80);
      if (wantLink) {
        const r = await changePageLink(cur, wantLink);
        if (r.ok) {
          done.push(`page link: ${siteUrl()}/site/${r.slug} (the old link /site/${cur.slug} now redirects to it)`);
          cur = { ...cur, slug: r.slug };
        } else if (r.error === "taken") notes.push(`page_link: "${cleanPageLink(wantLink)}" is already used by another page; suggest another one to the owner (e.g. with the city).`);
        else if (r.error === "invalid") notes.push("page_link: use at least 3 letters or numbers.");
        else if (!done.length) done.push("page link (it already was that)");
      }
      if (cur.slug !== b.slug) revalidatePath(`/site/${cur.slug}`);
      refresh(b);
      if (!done.length) throw new ToolError(notes.length ? notes.join(" ") : "Nothing to change.");
      return `Saved: ${done.join(", ")}.${notes.length ? ` Not saved: ${notes.join(" ")}` : ""} The owner sees it in Sevrii → Store.`;
    },
  },
  {
    name: "get_playbook",
    title: "Sevrii method guide",
    description:
      "Sevrii's step-by-step method for a task, in Spanish. Read the matching guide BEFORE doing the task and follow it: armar-pagina (research and write the page: title, pains, description, key points, packages, FAQ), empezar-marketing (when the owner says start marketing / anunciarme), asesor-fotos-videos, atender-clientes, elegir-nicho-o-servicio, voz-del-cliente, radiografia-de-anuncios, en-que-mercado-lanzo, oferta-irresistible, angulos-y-guiones, reporte-de-creativos. Without a topic it lists the guides.",
    inputSchema: {
      type: "object",
      properties: { topic: { type: "string", enum: playbookNames, description: "Which guide." } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    run: async (user, args) => {
      const topic = str(args.topic, 60);
      if (!topic) return PLAYBOOKS.map((p) => `- ${p.name}: ${p.title}${/[.?!]$/.test(p.title) ? "" : "."} ${p.description}`).join("\n");
      const pb = findPlaybook(topic);
      if (!pb) throw new ToolError(`No guide called "${topic}". Guides: ${playbookNames.join(", ")}.`);
      // Marketing guides: Payments and the packages' payment links come first.
      let first = "";
      if (/marketing|anuncio|angulos|radiografia|reporte/.test(pb.name)) {
        try {
          first = await paymentsFirstNote(user, await pickBusiness(user, args));
        } catch {}
      }
      return `${first}${PLAYBOOK_NOTE}\n\n${pb.body}`;
    },
  },
  {
    name: "photo_video_plan",
    title: "Photo and video plan",
    description:
      "What photos and video the business's page has, what's missing, and a shot list of the photos and short videos that sell best for this kind of work (with simple video outlines and tips). Use it to coach the owner on exactly what to photograph and record, since photos and video are the first thing customers see.",
    inputSchema: { type: "object", properties: { ...projectProp }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const services = await listServices(b.id);
      return JSON.stringify(mediaPlan(b, services.map((x) => x.name)), null, 2);
    },
  },
  {
    name: "add_photo_from_link",
    title: "Add a photo from a link",
    description:
      "Add to the page a photo of the owner's that's already online: a direct link (https) to a JPG, PNG or WEBP image file of their own work, place or screenshots, up to 4 MB. Only images the owner says are theirs. Photos on their phone or computer are uploaded by the owner in Sevrii → Store.",
    inputSchema: {
      type: "object",
      properties: {
        ...projectProp,
        url: { type: "string", maxLength: 1000, description: "Direct https link to the image file (not a web page or a social media post)." },
        place: { type: "string", enum: ["cover", "gallery"], description: "cover = the main photo (the first thing customers see); gallery = one more photo." },
      },
      required: ["url", "place"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true, openWorldHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      if (!process.env.BLOB_READ_WRITE_TOKEN) throw new ToolError("Photo storage isn't available right now. The owner can upload it in Sevrii → Store.");
      if (!(await allow(`upload:${b.id}`, 30, 60 * 60))) throw new ToolError("Too many photos right now. Try again later.");
      const place = args.place === "cover" ? "cover" : "gallery";
      if (place === "gallery" && b.site.gallery.length >= LIMITS.gallery) throw new ToolError(`The gallery is full (${LIMITS.gallery} photos). The owner can remove one in Sevrii → Store, or set this one as the cover.`);
      const img = await fetchRemoteImage(str(args.url, 1000));
      if (!img.ok) {
        const why = {
          link: "That link can't be used: it must be a public https link to an image file.",
          not_image: "That link isn't a JPG, PNG or WEBP image (it may be a web page or a social media post). Ask the owner for a direct link to the image file, or to upload it in Sevrii → Store.",
          too_big: "That image is over 4 MB. The owner can upload a smaller one in Sevrii → Store.",
          unreachable: "That image couldn't be downloaded. Check the link or ask the owner to upload it in Sevrii → Store.",
        }[img.error];
        throw new ToolError(why);
      }
      const blob = await put(`stores/${b.id}/${place}-${Date.now()}.${img.ext}`, Buffer.from(img.bytes), { access: "public", contentType: img.type, addRandomSuffix: true });
      if (place === "cover") {
        await patchBusinessSite(b.id, { coverUrl: blob.url });
        // The old main photo stays on the page, in the gallery.
        if (b.site.coverUrl) await appendGalleryPhoto(b.id, b.site.coverUrl, LIMITS.gallery).catch(() => false);
      } else if (!(await appendGalleryPhoto(b.id, blob.url, LIMITS.gallery))) {
        await del(blob.url).catch(() => {});
        throw new ToolError(`The gallery is full (${LIMITS.gallery} photos).`);
      }
      refresh(b);
      return `Added as the ${place === "cover" ? "main photo (cover)" : "gallery photo"}. The owner sees it in Sevrii → Store and on the page.`;
    },
  },
  {
    name: "remove_photo",
    title: "Remove a photo",
    description:
      "Remove one photo from the page: the main photo (cover; the next gallery photo takes its place) or one gallery photo by its position (1 = first). Use it when a photo is wrong, old or shows another business name, and only after the owner confirms which one. get_page lists the photos.",
    inputSchema: {
      type: "object",
      properties: {
        ...projectProp,
        which: { type: "string", enum: ["cover", "gallery"] },
        position: { type: "number", minimum: 1, maximum: 8, description: "Gallery only: which photo, 1 = first (as listed in get_page → photo_list.gallery)." },
      },
      required: ["which"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      if (!(await allow(`mcp:page:${b.id}`, 60, 60 * 60))) throw new ToolError("Too many changes right now. Try again later.");
      const which = args.which === "cover" ? "cover" : "gallery";
      let url = "";
      if (which === "cover") {
        if (!b.site.coverUrl) throw new ToolError("The page has no main photo.");
        url = b.site.coverUrl;
      } else {
        const pos = Math.round(Number(args.position));
        if (!Number.isFinite(pos) || pos < 1 || pos > b.site.gallery.length) throw new ToolError(`Which gallery photo? There ${b.site.gallery.length === 1 ? "is 1" : `are ${b.site.gallery.length}`} (position 1 to ${b.site.gallery.length || 0}).`);
        url = b.site.gallery[pos - 1];
      }
      const after = await removeSitePhoto(b.id, which, url);
      if (!after) throw new ToolError("That photo is no longer on the page.");
      const stillUsed = after.coverUrl === url || after.gallery.includes(url) || after.logoUrl === url;
      if (!stillUsed && ownsBlob(url, b.id)) await del(url).catch(() => {});
      refresh(b);
      const n = [after.coverUrl, ...after.gallery].filter(Boolean).length;
      return `Removed the ${which === "cover" ? "main photo" : "gallery photo"}. The page has ${n} photo${n === 1 ? "" : "s"} now${which === "cover" && after.coverUrl ? " (the next one is the main photo)" : ""}.`;
    },
  },
  {
    name: "delete_business",
    title: "Delete a business",
    description:
      "Permanently delete one of the owner's businesses (projects) on Sevrii: its page, packages, payment links, chats, photos and statistics. It can't be undone. Only when the owner clearly asks to delete that business: name it in project and repeat its exact name in confirm_name. Not possible while it has an ad in review or running, or an open Sevrii Guarantee claim.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "The business to delete: its name, slug or id." },
        confirm_name: { type: "string", maxLength: 120, description: "The business's exact name, as the owner confirmed it." },
      },
      required: ["project", "confirm_name"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true },
    run: async (user, args) => {
      if (!str(args.project, 120)) throw new ToolError("Say which business to delete.");
      const b = await pickBusiness(user, args);
      const norm = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
      if (norm(str(args.confirm_name, 120)) !== norm(b.name)) throw new ToolError(`Not deleted: confirm_name must be the business's exact name, "${b.name}". Ask the owner to confirm it.`);
      if (!(await allow(`project:delete:${user.id}`, 20, 60 * 60))) throw new ToolError("Too many deletions right now. Try again later.");
      const ads = await listAdOrders(b.id, 50).catch(() => []);
      if (ads.some((o) => o.status === "in_review" || o.status === "active" || o.status === "paused")) throw new ToolError(`Not deleted: "${b.name}" has an ad in review or running. Stop it first, or write to sevrii@sevrii.com.`);
      if (await hasOpenClaim(b.id)) throw new ToolError(`Not deleted: "${b.name}" has an open Sevrii Guarantee claim. Sevrii has to close it first (sevrii@sevrii.com).`);
      const photos = await deleteBusinessForUser(user.id, b.id);
      if (photos === null) throw new ToolError("Business not found.");
      if (photos.length && process.env.BLOB_READ_WRITE_TOKEN) await del(photos).catch(() => {});
      revalidatePath("/dashboard");
      revalidatePath(`/site/${b.slug}`);
      const left = await listProjects(user.id);
      return `Deleted "${b.name}" for good.${left.length ? ` Businesses left: ${left.map((p) => p.name).join(", ")}.` : " The account has no businesses now; a new one can be created at sevrii.com."}`;
    },
  },
  {
    name: "set_page_sections",
    title: "Design the sections below",
    description:
      "Write and arrange the sections below the fixed top, in Sevrii's design: trust badges (up to 5 short ones), how it works (up to 4 steps), FAQ (up to 8, the real questions customers ask), the final call to action, their order, and which to hide. Only the parts you send change. Order uses these keys: trust, offerBand, services, photos, steps, faq, cta.",
    inputSchema: {
      type: "object",
      properties: {
        ...projectProp,
        trust_badges: { type: "array", maxItems: 5, items: { type: "string", maxLength: 40 } },
        how_it_works: { type: "array", maxItems: 4, items: { type: "object", properties: { title: { type: "string", maxLength: 80 }, text: { type: "string", maxLength: 360 } }, required: ["title"], additionalProperties: false } },
        faq: { type: "array", maxItems: 8, items: { type: "object", properties: { q: { type: "string", maxLength: 240 }, a: { type: "string", maxLength: 900 } }, required: ["q", "a"], additionalProperties: false } },
        call_to_action: { type: "object", properties: { title: { type: "string", maxLength: 140 }, text: { type: "string", maxLength: 180 }, note: { type: "string", maxLength: 90 } }, additionalProperties: false },
        order: { type: "array", items: { type: "string", enum: [...PAGE_SECTIONS] } },
        hidden: { type: "array", items: { type: "string", enum: [...PAGE_SECTIONS] } },
      },
      additionalProperties: false,
    },
    annotations: { destructiveHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      if (!(await allow(`mcp:page:${b.id}`, 60, 60 * 60))) throw new ToolError("Too many changes right now. Try again later.");
      const patch: Record<string, unknown> = {};
      const done: string[] = [];
      if (Array.isArray(args.trust_badges)) {
        patch.features = (args.trust_badges as unknown[]).map((x) => str(x, LIMITS.feature)).filter(Boolean).slice(0, LIMITS.features);
        done.push("trust badges");
      }
      if (Array.isArray(args.how_it_works)) {
        patch.steps = (args.how_it_works as Args[]).map((x) => ({ title: str(x.title, LIMITS.pointTitle), text: str(x.text, LIMITS.pointText) })).filter((x) => x.title).slice(0, LIMITS.steps) as Point[];
        done.push("how it works");
      }
      if (Array.isArray(args.faq)) {
        patch.faq = (args.faq as Args[]).map((x) => ({ q: str(x.q, LIMITS.faqQ), a: long(x.a, LIMITS.faqA) })).filter((x) => x.q && x.a).slice(0, LIMITS.faq) as FaqItem[];
        done.push("FAQ");
      }
      if (args.call_to_action && typeof args.call_to_action === "object") {
        const c = args.call_to_action as Args;
        if (typeof c.title === "string") patch.ctaTitle = str(c.title, LIMITS.ctaTitle);
        if (typeof c.text === "string") patch.ctaText = str(c.text, LIMITS.ctaText);
        if (typeof c.note === "string") patch.ctaNote = str(c.note, LIMITS.ctaNote);
        done.push("call to action");
      }
      const isSection = (x: unknown): x is PageSection => (PAGE_SECTIONS as readonly string[]).includes(String(x));
      if (Array.isArray(args.order)) {
        patch.order = [...new Set((args.order as unknown[]).filter(isSection))];
        done.push("order");
      }
      if (Array.isArray(args.hidden)) {
        // Only sections below can be hidden here; the fixed top always shows.
        patch.hidden = [...new Set((args.hidden as unknown[]).filter(isSection))];
        done.push("hidden sections");
      }
      if (!done.length) throw new ToolError("Nothing to change.");
      await mergeBusinessSite(b.id, b.site, patch as never);
      refresh(b);
      return `Saved ${done.join(", ")} on ${b.name}'s page. The owner sees it in Sevrii → Store.`;
    },
  },
  {
    name: "set_custom_sections",
    title: "Design custom sections",
    description:
      "Create, change, reorder or remove the custom sections below the fixed top, in Sevrii's design and colors, to make the page sell according to the strategy: who it's for, benefits, problem → solution, what's included, comparison with the alternatives, about the owner, guarantee, a mid-page call to action. Send the FULL list each time (it replaces the current one; keep each section's id from get_page to keep it, leave one out to remove it). Layouts: cards (items: title + text), checklist (items: title + text), problem_solution (items: title = the customer's pain in their words, text = how this business solves it), compare (items: title = what is compared, text = this business, other = the usual alternative), text (intro = up to 1200 characters, e.g. about the owner), guarantee (title + intro + optional conditions as items), banner (title + intro + chat button). place = the standard section it goes right after (top = right under the first screen). Up to 8 sections, 8 items each. Only real facts: never invent reviews, testimonials, numbers, licenses or results.",
    inputSchema: {
      type: "object",
      properties: {
        ...projectProp,
        sections: {
          type: "array",
          maxItems: 8,
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "Keep the id from get_page to change an existing section; omit for a new one." },
              layout: { type: "string", enum: [...CUSTOM_LAYOUTS] },
              place: { type: "string", enum: ["top", ...PAGE_SECTIONS], description: "Goes right after this section (top = right under the first screen)." },
              eyebrow: { type: "string", maxLength: 40, description: "Small label above the title." },
              title: { type: "string", maxLength: 120 },
              intro: { type: "string", maxLength: 1200, description: "A short text under the title (up to 400 characters; up to 1200 for the text layout)." },
              items: {
                type: "array",
                maxItems: 8,
                items: { type: "object", properties: { title: { type: "string", maxLength: 80 }, text: { type: "string", maxLength: 360 }, other: { type: "string", maxLength: 200 } }, additionalProperties: false },
              },
              hidden: { type: "boolean" },
            },
            required: ["layout", "place"],
            additionalProperties: false,
          },
        },
      },
      required: ["sections"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      if (!(await allow(`mcp:page:${b.id}`, 60, 60 * 60))) throw new ToolError("Too many changes right now. Try again later.");
      if (!Array.isArray(args.sections)) throw new ToolError("Send the full list of sections (an empty list removes them all).");
      const sections = parseSections(args.sections);
      await mergeBusinessSite(b.id, b.site, { sections } as never);
      refresh(b);
      const removed = b.site.sections.filter((x) => !sections.some((y) => y.id === x.id)).length;
      return `Saved ${sections.length} custom section${sections.length === 1 ? "" : "s"} on ${b.name}'s page${removed ? ` (${removed} removed)` : ""}: ${sections.map((x) => `${x.layout} "${x.title || x.eyebrow || "untitled"}" after ${x.place} [id ${x.id}]`).join("; ") || "none"}. The owner sees them in Sevrii → Store and can edit, move or hide them on the page.`;
    },
  },
  {
    name: "delete_package",
    title: "Remove a package",
    description: "Remove one package from the page. Only when the owner asked for it.",
    inputSchema: { type: "object", properties: { ...projectProp, package_id: { type: "string" } }, required: ["package_id"], additionalProperties: false },
    annotations: { destructiveHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const current = await listServices(b.id);
      const s = current.find((x) => x.id === str(args.package_id, 64));
      if (!s) throw new ToolError("Package not found on this business.");
      if (current.length === 1 && b.published) throw new ToolError("A published page needs at least one package. Add another one first.");
      await deleteService(s.id);
      refresh(b);
      return `Removed "${s.name}".`;
    },
  },
  {
    name: "publish_page",
    title: "Publish the page",
    description: "Publish the page on sevrii.com and the marketplace (needs an active Sevrii plan, a created page and at least one package). Only when the owner asks.",
    inputSchema: { type: "object", properties: { ...projectProp }, additionalProperties: false },
    annotations: { destructiveHint: true, openWorldHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      if (b.published) return `${b.name} is already published: ${siteUrl()}/site/${b.slug}\n\n${(await setupStatus(user, b)).next_step}`;
      if (!limitsFor(user).canPublish) throw new ToolError("Publishing needs a Sevrii plan. The owner can choose one in Sevrii → Plans.");
      if (!b.site.start) throw new ToolError("Create the page first: it needs a title, a description and at least one package.");
      const services = await listServices(b.id);
      if (!services.length) throw new ToolError("Add at least one package first.");
      if (!b.site.chat && !b.site.phone && !b.whatsapp) throw new ToolError("The page needs a way to be contacted (the chat is usually on). Turn the chat on in Sevrii → Store.");
      const fresh = await runForUser(b.userId, () => publishBusiness(b.id, true), "publish");
      refresh(fresh);
      const st = await setupStatus(user, fresh);
      return `Published: ${siteUrl()}/site/${fresh.slug}\n\n${st.next_step}`;
    },
  },
  {
    name: "get_business_profile",
    title: "Business profile (for marketing)",
    description:
      "Everything about a business needed to plan its marketing: what it sells, packages and prices, where it works, its current offer, reviews, the photos on its page (usable in ads) and its last 30 days of numbers. Call this before proposing ads or posts.",
    inputSchema: { type: "object", properties: { ...projectProp }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const [services, stats, reviews] = await Promise.all([listServices(b.id), homeStats(b.id, 30), listBusinessReviews(b.id, 5).catch(() => ({ list: [], avg: null, count: 0 }))]);
      const site = b.site;
      const where =
        site.reachMode === "local"
          ? `In person around ${[site.baseCity, site.baseState].filter(Boolean).join(", ") || b.city || "?"} (${site.reachRadius || 10} miles)`
          : site.reachMode === "remote"
            ? site.reachScope === "state" ? `Online, only in ${site.baseState}` : site.reachScope === "world" ? "Online, US and other countries" : "Online, anywhere in the US"
            : b.city || "Not set";
      return JSON.stringify(
        {
          business: b.name,
          type: site.kind === "job" ? JOB_TYPE : "business (services)",
          category: b.category,
          page: `${siteUrl()}/site/${b.slug}`,
          published: Boolean(b.published),
          next_step: (await setupStatus(user, b)).next_step,
          headline: site.headline || null,
          description: b.description || null,
          pitch: b.pitch || null,
          where,
          offer: site.offer ? { label: site.offer.label, old_price: site.offer.oldPrice, new_price: site.offer.newPrice, ends: site.offer.endsAt } : null,
          packages: services.map((x) => ({ name: x.name, price: x.price, description: x.description })),
          reviews: { count: reviews.count, average: reviews.avg, latest: reviews.list.slice(0, 3).map((r) => r.text).filter(Boolean) },
          photos: businessPhotos(b, services.map((x) => x.imageUrl || "").filter(Boolean)),
          last_30_days: { visits: stats.sessions, unique_visitors: stats.uniques, orders: stats.orders, sales: usd(stats.salesCents) },
        },
        null,
        2
      );
    },
  },
  {
    name: "save_marketing_strategy",
    title: "Save the marketing strategy",
    description:
      "Save the business's marketing strategy in Sevrii (Marketing tab), so the owner sees it and Sevrii knows the recommended ad budget. Write it after looking at the business profile and a short talk with the owner. Plain, specific, in the owner's language. It replaces the previous one.",
    inputSchema: {
      type: "object",
      properties: {
        ...projectProp,
        summary: { type: "string", maxLength: 900, description: "The plan in 3–5 sentences." },
        ideal_customer: { type: "string", maxLength: 300 },
        key_message: { type: "string", maxLength: 300, description: "What every video and ad should make people feel or understand." },
        offer_idea: { type: "string", maxLength: 300, description: "A real offer to lead with (only if the owner agrees to it)." },
        recommended_daily_usd: { type: "number", minimum: 2, maximum: 500 },
        recommended_days: { type: "integer", minimum: 3, maximum: 60 },
        budget_why: { type: "string", maxLength: 300, description: "Why that budget fits this business." },
      },
      required: ["summary", "ideal_customer", "key_message", "recommended_daily_usd", "recommended_days"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const daily = Math.min(500, Math.max(2, Math.round((Number(args.recommended_daily_usd) || 5) * 100) / 100));
      const days = Math.min(60, Math.max(3, Math.round(Number(args.recommended_days) || 7)));
      await saveMarketingPlan(b.id, {
        summary: long(args.summary, 900),
        idealCustomer: str(args.ideal_customer, 300),
        keyMessage: str(args.key_message, 300),
        offerIdea: str(args.offer_idea, 300),
        dailyUsd: daily,
        days,
        budgetWhy: str(args.budget_why, 300),
      });
      return `${await paymentsFirstNote(user, b)}Strategy saved for ${b.name}. Recommended: $${daily}/day for ${days} days (${usd(Math.round(daily * days * 100))} of ads). The owner sees it in Sevrii → Marketing. Next: save_video_ideas with the videos they should record.`;
    },
  },
  {
    name: "save_video_ideas",
    title: "Save video ideas to record",
    description:
      "Save video ideas the owner will record with their phone (or create) and upload in Sevrii → Marketing → Videos; each one becomes a video ad. Think like a short-form ad creator: vertical 9:16, 10–30 seconds, a strong hook in the first 3 seconds, real people and real work, captions on screen, one clear call to action (\"Escríbeme por el chat\"). Good types: the result of the work, a quick demo or process, the owner talking to camera, a customer's honest reaction (only real customers, with their permission), behind the scenes, a common question answered, a real offer. Write simple shots anyone can film, and the ad text that will go with it. No before/after of bodies, no promises of results.",
    inputSchema: {
      type: "object",
      properties: {
        ...projectProp,
        ideas: {
          type: "array",
          minItems: 1,
          maxItems: 6,
          items: {
            type: "object",
            properties: {
              kind: { type: "string", maxLength: 40, description: "e.g. demo, resultado, dueño a cámara, detrás de cámaras, pregunta frecuente, oferta" },
              title: { type: "string", maxLength: 80 },
              hook: { type: "string", maxLength: 200, description: "What happens or is said in the first 3 seconds." },
              script: { type: "string", maxLength: 1200, description: "What to say or show, in order." },
              shots: { type: "array", maxItems: 8, items: { type: "string", maxLength: 200 }, description: "Simple shots to film, one per line." },
              duration_seconds: { type: "integer", minimum: 5, maximum: 60 },
              ad_headline: { type: "string", maxLength: 60 },
              ad_text: { type: "string", maxLength: 500 },
            },
            required: ["title", "hook", "script", "ad_headline", "ad_text"],
            additionalProperties: false,
          },
        },
      },
      required: ["ideas"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const ideas = Array.isArray(args.ideas) ? (args.ideas as Args[]).slice(0, 6) : [];
      if (!ideas.length) throw new ToolError("Send at least one idea.");
      const open = await countOpenIdeas(b.id);
      if (open + ideas.length > MAX_OPEN_IDEAS) throw new ToolError(`There are already ${open} ideas waiting to be recorded (max ${MAX_OPEN_IDEAS}). Ask the owner to record or remove some first.`);
      const saved = [];
      for (const i of ideas) {
        const title = str(i.title, 80);
        if (!title) continue;
        const v = await addVideoIdea(b.id, {
          kind: str(i.kind, 40),
          title,
          hook: str(i.hook, 200),
          script: long(i.script, 1200),
          shots: (Array.isArray(i.shots) ? (i.shots as unknown[]) : []).map((x) => str(x, 200)).filter(Boolean).slice(0, 8),
          durationSec: Math.min(60, Math.max(5, Math.round(Number(i.duration_seconds) || 15))),
          headline: str(i.ad_headline, 60),
          primaryText: long(i.ad_text, 500),
        });
        saved.push(`${v.title} (${v.id})`);
      }
      return `Saved ${saved.length} video idea(s) for ${b.name}: ${saved.join("; ")}. The owner sees them in Sevrii → Marketing → Videos, records each one and uploads it there. Then, with a budget, Sevrii runs them as ads.`;
    },
  },
  {
    name: "list_videos",
    title: "Marketing videos",
    description: "The business's video ideas and uploaded videos (Sevrii → Marketing → Videos), plus the saved strategy and recommended budget. An uploaded video's video_id can be used when ordering an ad.",
    inputSchema: { type: "object", properties: { ...projectProp }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const [videos, plan] = await Promise.all([listAdVideos(b.id), getMarketingPlan(b.id)]);
      return JSON.stringify(
        {
          business: b.name,
          strategy: plan ? { summary: plan.summary, key_message: plan.keyMessage, recommended: plan.dailyUsd && plan.days ? `$${plan.dailyUsd}/day for ${plan.days} days` : null } : null,
          videos: videos.map((v) => ({ video_id: v.id, status: v.status === "uploaded" ? "uploaded (ready for an ad)" : "idea (not recorded yet)", title: v.title, kind: v.kind || undefined, ad_headline: v.headline || undefined, ad_text: v.primaryText || undefined })),
        },
        null,
        2
      );
    },
  },
  {
    name: "create_ad_campaign",
    title: "Order an ad run by Sevrii",
    description:
      "Order a Facebook + Instagram ad that Sevrii runs from its own ad account, sending people to the business's Sevrii page. Returns a payment link: the owner pays the ad budget plus Sevrii's fee, then Sevrii reviews and publishes it (usually within 24 hours). Before ordering: look at the business profile, ADVISE the owner on budget and length for their business (a common start is $5–10 a day for 7–14 days), write the texts yourself (no guaranteed results, no health or money promises, no \"Are you…?\" questions about the reader), pick one photo from the profile, and get the owner's OK on the texts and the total. Never call this without the owner agreeing to the amount.",
    inputSchema: {
      type: "object",
      properties: {
        ...projectProp,
        budget_usd: { type: "number", minimum: 20, maximum: 5000, description: "Total money spent on ads (Sevrii's fee is added on top)." },
        days: { type: "integer", minimum: 3, maximum: 60 },
        headline: { type: "string", maxLength: 60, description: "Short title under the image." },
        primary_text: { type: "string", maxLength: 500, description: "The main text above the image, in the customers' language." },
        description: { type: "string", maxLength: 100 },
        image_url: { type: "string", description: "One of the photos from get_business_profile (for a photo ad, or as the cover of a video ad)." },
        video_id: { type: "string", description: "An UPLOADED video from list_videos, to run a video ad (usually works better than a photo)." },
        radius_miles: { type: "integer", minimum: 1, maximum: 50, description: "For in-person businesses: miles around the business (default: the page's area)." },
      },
      required: ["budget_usd", "days", "headline", "primary_text"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true, openWorldHint: true },
    run: async (user, args) => {
      if (!adsOrderable()) throw new ToolError("Sevrii's advertising isn't turned on yet. Try again soon.");
      if (!limitsFor(user).canPublish) throw new ToolError("Ads with Sevrii need the Starter plan. The owner can choose it in Sevrii → Plans.");
      const b = await pickBusiness(user, args);
      if (!b.published) throw new ToolError("The page must be published before advertising it. Publish it in Sevrii first.");
      const budgetCents = toCents(args.budget_usd);
      const days = Math.round(Number(args.days));
      if (budgetCents === null || budgetCents < MIN_BUDGET_CENTS || budgetCents > MAX_BUDGET_CENTS) throw new ToolError("The ad budget must be between $20 and $5,000.");
      if (!Number.isFinite(days) || days < 3 || days > MAX_DAYS) throw new ToolError("The ad must run between 3 and 60 days.");
      if (budgetCents / days < MIN_DAILY_CENTS) throw new ToolError(`That's under $${(MIN_DAILY_CENTS / 100).toFixed(0)} a day; Meta won't show it enough. Use fewer days or a bigger budget.`);
      const headline = str(args.headline, 60);
      const primaryText = long(args.primary_text, 500);
      const description = str(args.description, 100);
      if (headline.length < 3 || primaryText.length < 10) throw new ToolError("Write a headline and a main text for the ad.");
      const services = await listServices(b.id);
      const photos = businessPhotos(b, services.map((x) => x.imageUrl || "").filter(Boolean));
      const videoId = str(args.video_id, 40);
      let videoUrl = "";
      if (videoId) {
        const v = await getAdVideo(b.id, videoId);
        if (!v || v.status !== "uploaded" || !v.videoUrl) throw new ToolError("That video isn't uploaded yet. The owner uploads it in Sevrii → Marketing → Videos.");
        videoUrl = v.videoUrl;
      }
      let imageUrl = str(args.image_url, 500);
      if (imageUrl && !photos.includes(imageUrl)) throw new ToolError("Use one of the photos listed in get_business_profile.");
      if (!imageUrl && !videoUrl) throw new ToolError("Choose a video (video_id) or a photo (image_url) for the ad.");
      if (!imageUrl) imageUrl = photos[0] || "";
      const radius = args.radius_miles === undefined ? null : Math.min(50, Math.max(1, Math.round(Number(args.radius_miles)) || 10));
      if ((await countOrdersToday(b.id)) >= 5) throw new ToolError("Too many ad orders today for this business. Try tomorrow.");
      if (!(await allow(`mcp:ads:${user.id}`, 10, 60 * 60))) throw new ToolError("Too many ad orders right now. Try again later.");
      const customerId = await ensureCustomer(user);
      const order = await createAdOrder({ business: b, user, customerId, budgetCents, days, headline, primaryText, description, imageUrl, videoUrl, radiusMiles: radius });
      const fee = feeFor(budgetCents);
      const warn = order.flags.length ? `\nHeads-up: Sevrii's review may ask for changes (${order.flags.join(", ")}). If it can't run, the owner gets a full refund.` : "";
      const first = await paymentsFirstNote(user, b);
      return [
        ...(first ? [first.trim()] : []),
        `${videoUrl ? "Video ad" : "Ad"} ready for ${b.name}: ${days} days, ${usd(budgetCents)} of ads + ${usd(fee)} Sevrii fee (${feePct()}%) = ${usd(budgetCents + fee)} total.`,
        `Payment link (valid 23 hours): ${order.checkoutUrl}`,
        "After payment, Sevrii reviews the ad and publishes it on Facebook and Instagram from Sevrii's account, sending people to the business's page. If it isn't approved, the owner gets all their money back.",
        `Order id: ${order.id}.${warn}`,
      ].join("\n");
    },
  },
  {
    name: "check_ad_text",
    title: "Check ad text",
    description: "Check an ad's texts against the rules Sevrii and Meta apply before publishing (promises, health, money, personal questions…). Useful while writing an ad, before ordering it.",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: 1200 } }, required: ["text"], additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async (_user, args) => {
      const { flags } = screenAd(long(args.text, 1200));
      return flags.length ? `Likely to be rejected or delayed: ${flags.join("; ")}. Rewrite those parts.` : "No problems found. Sevrii still reviews every ad before it runs.";
    },
  },
  {
    name: "list_ad_campaigns",
    title: "Ads run by Sevrii",
    description: "The ads Sevrii runs (or reviews) for a business: status, budget, days left, and results from Meta (people reached, impressions, clicks, money spent).",
    inputSchema: { type: "object", properties: { ...projectProp }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const orders = await Promise.all((await listAdOrders(b.id, 10)).map((o) => (o.status === "active" ? refreshAdStats(o) : Promise.resolve(o))));
      if (!orders.length) return `${b.name} has no ads with Sevrii yet.`;
      const label: Record<string, string> = {
        awaiting_payment: "waiting for payment",
        in_review: "paid, Sevrii is reviewing it",
        active: "running",
        paused: "paused",
        completed: "finished",
        rejected: "not approved",
        refunded: "not approved, refunded",
        failed: "couldn't publish",
      };
      return JSON.stringify(
        orders.map((o) => ({
          id: o.id,
          status: label[o.status] ?? o.status,
          headline: o.headline,
          budget: usd(o.budgetCents),
          days: o.days,
          ends: o.endsAt,
          payment_link: o.status === "awaiting_payment" ? o.checkoutUrl : undefined,
          note: o.note || undefined,
          results: o.meta.campaignId ? { reached: o.stats.reach ?? 0, impressions: o.stats.impressions ?? 0, clicks_to_page: o.stats.clicks ?? 0, spent: usd(Math.round((o.stats.spend ?? 0) * 100)), updated: o.stats.at } : undefined,
        })),
        null,
        2
      );
    },
  },

  // ---------- Sevrii admins only: review and publish the ads clients paid for ----------
  {
    name: "admin_list_pending_ads",
    title: "Admin · Ads waiting for review",
    admin: true,
    description:
      "SEVRII ADMIN. Paid ad orders waiting for review, with the texts, the photo, the automatic warnings and the business's page. Review each one as Sevrii's ad reviewer: it runs from Sevrii's own Meta account, so one bad ad can get Sevrii's whole account blocked. Approve only if the ad is honest, matches what the page sells, and follows Meta's advertising standards (no guaranteed results, no health/weight/money promises, no 'Are you…?' about personal attributes, no adult, weapons, drugs, gambling, crypto, misleading offers, or political/social issues). If unsure, reject with a clear reason the owner can fix. To publish an approved one by hand (the usual way): in Sevrii's Meta Business → Ads Manager, create a campaign (goal: traffic) with the order's video (download video_url) or photo, its texts, a daily budget of daily_budget for its days, the area, and the link to its page; then call admin_publish_ad with the campaign's link.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async () => {
      const list = await listAdOrdersByStatus(["in_review"], 30);
      if (!list.length) return "No ads waiting for review.";
      const out = await Promise.all(
        list.map(async (o) => {
          const b = await getBusinessById(o.businessId);
          const services = b ? await listServices(b.id) : [];
          return {
            order_id: o.id,
            business: b?.name,
            category: b?.category,
            page: b ? `${siteUrl()}/site/${b.slug}` : null,
            packages: services.map((x) => `${x.name} ${x.price ?? ""}`.trim()),
            headline: o.headline,
            primary_text: o.primaryText,
            description: o.description,
            image_url: o.imageUrl,
            video_url: o.videoUrl || undefined,
            budget: usd(o.budgetCents),
            daily_budget: usd(Math.floor(o.budgetCents / Math.max(1, o.days))),
            fee: usd(o.feeCents),
            days: o.days,
            radius_miles: o.radiusMiles,
            area: b ? adArea(b, o.radiusMiles) : null,
            meta_special_category: o.special,
            automatic_warnings: o.flags,
            paid_at: o.paidAt,
            last_error: o.note || undefined,
          };
        })
      );
      return JSON.stringify(out, null, 2);
    },
  },
  {
    name: "admin_publish_ad",
    title: "Admin · Approve and publish an ad",
    admin: true,
    description:
      "SEVRII ADMIN. Mark a paid ad as published on Sevrii's Meta account (Facebook + Instagram), sending people to the business's page. Usually you first create the campaign by hand in Sevrii's Meta Ads Manager (see admin_list_pending_ads) and pass its link here: the ad counts as live from now for its days and the owner sees it running. Only after reviewing it.",
    inputSchema: {
      type: "object",
      properties: { order_id: { type: "string" }, campaign_link: { type: "string", maxLength: 500, description: "Link to the campaign in Meta Ads Manager (https://…facebook.com/…)." } },
      required: ["order_id"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true, openWorldHint: true },
    run: async (_user, args) => {
      const order = await getAdOrder(str(args.order_id, 40));
      if (!order) throw new ToolError("Order not found.");
      if (order.status !== "in_review") throw new ToolError(`This order is "${order.status}", not waiting for review.`);
      const b = await getBusinessById(order.businessId);
      if (!b) throw new ToolError("The business no longer exists. Reject it to refund the owner.");
      if (!adsReady()) {
        const done = await markAdOrderLive(order, str(args.campaign_link, 500));
        return `Marked ${done.id} for ${b.name} as live: ${usd(done.budgetCents)} over ${done.days} days, ends ${done.endsAt}. Update its numbers from Ads Manager with admin_record_ad_stats so the owner sees them.`;
      }
      try {
        const done = await launchAdOrder(order, b);
        return `Published ${done.id} for ${b.name}: ${usd(done.budgetCents)} over ${done.days} days, ends ${done.endsAt}. Meta reviews it before it starts showing (minutes to a few hours).`;
      } catch (err) {
        const msg = ((err as Error)?.message || "error").replace(/\.+$/, "");
        await setAdOrderNote(order.id, `Meta: ${msg}`);
        throw new ToolError(`Meta didn't accept it: ${msg}. Nothing was left half-made. Fix the cause (e.g. Sevrii's ad account balance) and try again, or reject it to refund the owner.`);
      }
    },
  },
  {
    name: "admin_reject_ad",
    title: "Admin · Reject an ad and refund",
    admin: true,
    description: "SEVRII ADMIN. Don't publish a paid ad: the owner gets 100% of their money back. Give a short, kind reason the owner can act on (it's shown to them).",
    inputSchema: { type: "object", properties: { order_id: { type: "string" }, reason: { type: "string", maxLength: 400 } }, required: ["order_id", "reason"], additionalProperties: false },
    annotations: { destructiveHint: true, openWorldHint: true },
    run: async (_user, args) => {
      const order = await getAdOrder(str(args.order_id, 40));
      if (!order) throw new ToolError("Order not found.");
      if (!["in_review", "failed"].includes(order.status)) throw new ToolError(`This order is "${order.status}"; only ads waiting for review can be rejected.`);
      const reason = str(args.reason, 400) || "No cumple las reglas de publicidad.";
      const done = await refundAdOrder(order, reason);
      return `Rejected ${done.id} and refunded ${usd(order.budgetCents + order.feeCents)}. Reason saved for the owner: ${reason}`;
    },
  },
  {
    name: "admin_ads_report",
    title: "Admin · Running ads",
    admin: true,
    description: "SEVRII ADMIN. Every ad Sevrii is running, with its numbers and Meta's review status. Ads made by hand show the numbers last copied with admin_record_ad_stats: refresh them from Ads Manager. Watch for disapproved ads and for ads that spend without clicks.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async () => {
      const list = await Promise.all((await listAdOrdersByStatus(["active", "paused"], 50)).map((o) => refreshAdStats(o, true)));
      if (!list.length) return "No ads running.";
      const out = await Promise.all(
        list.map(async (o) => {
          const b = await getBusinessById(o.businessId);
          return {
            order_id: o.id,
            business: b?.name,
            status: o.status,
            meta_status: o.stats.review ?? null,
            budget: usd(o.budgetCents),
            spent: usd(Math.round((o.stats.spend ?? 0) * 100)),
            reached: o.stats.reach ?? 0,
            impressions: o.stats.impressions ?? 0,
            clicks: o.stats.clicks ?? 0,
            ends: o.endsAt,
            made_by_hand: o.meta.manual ? true : undefined,
            campaign_link: o.meta.link || undefined,
            numbers_updated: o.meta.manual ? o.stats.at ?? "never" : undefined,
          };
        })
      );
      return JSON.stringify(out, null, 2);
    },
  },
  {
    name: "admin_stop_ad",
    title: "Admin · Stop a running ad",
    admin: true,
    description: "SEVRII ADMIN. Stop a running ad early (e.g. Meta flagged it, or the owner asked). The owner gets back the ad budget that wasn't spent; Sevrii's fee isn't refunded. For an ad made by hand, pause it in Ads Manager first and pass what it spent (spent_usd).",
    inputSchema: {
      type: "object",
      properties: { order_id: { type: "string" }, reason: { type: "string", maxLength: 300 }, spent_usd: { type: "number", minimum: 0, description: "For ads made by hand: what Ads Manager says it spent." } },
      required: ["order_id", "reason"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true, openWorldHint: true },
    run: async (_user, args) => {
      const order = await getAdOrder(str(args.order_id, 40));
      if (!order) throw new ToolError("Order not found.");
      if (order.meta.manual && args.spent_usd === undefined) throw new ToolError("Pause it in Ads Manager first and pass what it spent (spent_usd).");
      const { order: done, refundedCents } = await stopAdOrder(order, str(args.reason, 300) || "Detenido por Sevrii.", args.spent_usd === undefined ? undefined : Number(args.spent_usd));
      return `Stopped ${done.id}. Refunded ${usd(refundedCents)} of unspent ad budget to the owner.`;
    },
  },
  {
    name: "admin_record_ad_stats",
    title: "Admin · Update an ad's numbers",
    admin: true,
    description: "SEVRII ADMIN. For an ad made by hand: copy its current numbers from Meta Ads Manager (amount spent, impressions, reach, link clicks) so the owner sees them in Sevrii → Marketing. Do it at least once a day while it runs, and once when it ends.",
    inputSchema: {
      type: "object",
      properties: {
        order_id: { type: "string" },
        spent_usd: { type: "number", minimum: 0 },
        impressions: { type: "integer", minimum: 0 },
        reach: { type: "integer", minimum: 0 },
        clicks: { type: "integer", minimum: 0, description: "Link clicks (people who went to the page)." },
      },
      required: ["order_id", "spent_usd", "impressions", "reach", "clicks"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: false, openWorldHint: false },
    run: async (_user, args) => {
      const order = await getAdOrder(str(args.order_id, 40));
      if (!order) throw new ToolError("Order not found.");
      if (!order.meta.manual) throw new ToolError("This ad's numbers come from Meta automatically.");
      if (!["active", "paused", "completed", "stopped"].includes(order.status)) throw new ToolError(`This order is "${order.status}", not running.`);
      const done = await recordAdStats(order, { spend: Number(args.spent_usd), impressions: Number(args.impressions), reach: Number(args.reach), clicks: Number(args.clicks) });
      return `Saved for ${done.id}: spent ${usd(Math.round((done.stats.spend ?? 0) * 100))} of ${usd(done.budgetCents)}, reach ${done.stats.reach}, impressions ${done.stats.impressions}, clicks ${done.stats.clicks}. Status: ${done.status}.`;
    },
  },
];

// Admin tools are listed (and work) only for Sevrii's own admins.
export async function toolList(userId: string) {
  const user = await getUserById(userId);
  const staff = Boolean(user && isStaffAdmin(user));
  return TOOLS.filter((t) => !t.admin || staff).map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, ...(annotations ? { annotations } : {}) }));
}

export async function callTool(userId: string, name: string, args: Args): Promise<{ text: string; isError: boolean }> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { text: `Unknown tool: ${name}`, isError: true };
  const user = await getUserById(userId);
  if (!user) return { text: "This Sevrii account no longer exists.", isError: true };
  if (user.suspendedAt) return { text: "This Sevrii account is suspended. The owner can write to sevrii@sevrii.com.", isError: true };
  if (tool.admin && !isStaffAdmin(user)) return { text: `Unknown tool: ${name}`, isError: true };
  try {
    return { text: await tool.run(user, args && typeof args === "object" ? args : {}), isError: false };
  } catch (err) {
    if (err instanceof ToolError) return { text: err.message, isError: true };
    console.error("mcp tool", name, err);
    return { text: "Something went wrong on Sevrii. Try again in a moment.", isError: true };
  }
}

import "server-only";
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
  listBusinessReviews,
  listConvMessages,
  listConversations,
  listProjects,
  listServices,
  pageStats,
  updateConversation,
  updateService,
  type BusinessRow,
  type UserRow,
} from "@/lib/db";
import { ensureCustomer, limitsFor, siteUrl } from "@/lib/billing";
import {
  MAX_BUDGET_CENTS,
  MAX_DAYS,
  MIN_BUDGET_CENTS,
  MIN_DAILY_CENTS,
  adsReady,
  businessPhotos,
  countOrdersToday,
  createAdOrder,
  feeFor,
  feePct,
  listAdOrders,
  refreshAdStats,
  screenAd,
} from "@/lib/sevriiAds";
import { emailVisitorReply } from "@/lib/notify";
import { allow } from "@/lib/guard";
import { LIMITS } from "@/lib/site";
import { MAX_AMOUNT_CENTS, MIN_AMOUNT_CENTS, payLinkUrl } from "@/lib/payments";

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

const TOOLS: Tool[] = [
  {
    name: "list_projects",
    title: "List businesses",
    description: "List the owner's businesses on Sevrii (name, slug, page link, published or not, number of packages).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async (user) => {
      const all = await listProjects(user.id);
      if (!all.length) return "No businesses yet.";
      return JSON.stringify(
        all.map((p) => ({ id: p.id, name: p.name, slug: p.slug, page: `${siteUrl()}/site/${p.slug}`, published: p.published, packages: p.services, city: p.city })),
        null,
        2
      );
    },
  },
  {
    name: "list_conversations",
    title: "List customer chats",
    description: "List the most recent customer conversations on a business's page: who, last message, whether the owner has unread messages, whether the customer asked for a person, and whether the AI assistant is answering.",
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
            ai_answering: c.aiEnabled,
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
    description: "Read the messages of one customer conversation (visitor, AI assistant and owner) and mark it as read.",
    inputSchema: { type: "object", properties: { ...projectProp, conversation_id: { type: "string", description: "From list_conversations." } }, required: ["conversation_id"], additionalProperties: false },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const conv = await getConversationForBusiness(b.id, str(args.conversation_id, 64));
      if (!conv) throw new ToolError("Conversation not found on this business.");
      const msgs = await listConvMessages(conv.id, 0, 200);
      await updateConversation(conv.id, { read: true });
      const who = { visitor: conv.name || "Customer", ai: "AI assistant", owner: "Owner" } as const;
      return JSON.stringify(
        {
          customer: { name: conv.name || null, phone: conv.phone || null, email: conv.email || null },
          wants_a_person: conv.handoff,
          ai_answering: conv.aiEnabled,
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
      "Send a message to the customer as the owner. This turns off the AI assistant for that chat (the owner takes over). If the customer isn't on the page and left an email, they also get it by email. Only send what the owner asked you to send.",
    inputSchema: {
      type: "object",
      properties: { ...projectProp, conversation_id: { type: "string" }, message: { type: "string", maxLength: 2000 } },
      required: ["conversation_id", "message"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: false, openWorldHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      const conv = await getConversationForBusiness(b.id, str(args.conversation_id, 64));
      const body = long(args.message, 2000);
      if (!conv) throw new ToolError("Conversation not found on this business.");
      if (!body) throw new ToolError("The message is empty.");
      if (!(await allow(`ochat:${b.id}`, 120, 10 * 60))) throw new ToolError("Too many messages right now. Try again in a few minutes.");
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
      return `Sent to ${conv.name || "the customer"}${emailed ? " (also by email, since they're not on the page)" : ""}. The AI assistant is now off for this chat.`;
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
    annotations: { destructiveHint: false, idempotentHint: true },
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
    annotations: { destructiveHint: false },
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
      refresh(b);
      return `Added "${name}" (${price}) to ${b.name}.`;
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
    annotations: { destructiveHint: false, openWorldHint: true },
    run: async (user, args) => {
      const b = await pickBusiness(user, args);
      if (!limitsFor(user).payments) throw new ToolError("Payment links need an active Sevrii plan.");
      if (b.payStatus !== "ready") throw new ToolError("Payments aren't set up for this business yet. Finish it in Sevrii > Payments.");
      const title = str(args.title, 80);
      if (title.length < 2) throw new ToolError("The title is too short.");
      const cents = toCents(args.amount_usd);
      if (cents === null || cents < MIN_AMOUNT_CENTS || cents > MAX_AMOUNT_CENTS) throw new ToolError("The amount must be between $15 and $10,000.");
      if (!(await allow(`payments:link:${b.id}`, 40, 60 * 60))) throw new ToolError("Too many links in the last hour. Try again later.");
      if ((await countPaymentLinks(b.id)) >= 100) throw new ToolError("This business already has 100 payment links (the maximum).");
      const link = await createPaymentLink(b.id, title, cents, str(args.description, 240) || null);
      return `Payment link for "${title}" (${usd(cents)}): ${payLinkUrl(link.id)}`;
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
          category: b.category,
          page: `${siteUrl()}/site/${b.slug}`,
          published: Boolean(b.published),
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
    name: "create_ad_campaign",
    title: "Order an ad run by Sevrii",
    description:
      "Order a Facebook + Instagram ad that Sevrii runs from its own ad account, sending people to the business's Sevrii page. Returns a payment link: the owner pays the ad budget plus Sevrii's fee, then Sevrii reviews and publishes it (usually within 24 hours). Before calling: use get_business_profile, ADVISE the owner on budget and length for their business (a common start is $5–10 a day for 7–14 days), write the texts yourself (no guaranteed results, no health or money promises, no \"Are you…?\" questions about the reader), pick one photo from the profile, and get the owner's OK on the texts and the total. Never call this without the owner agreeing to the amount.",
    inputSchema: {
      type: "object",
      properties: {
        ...projectProp,
        budget_usd: { type: "number", minimum: 20, maximum: 5000, description: "Total money spent on ads (Sevrii's fee is added on top)." },
        days: { type: "integer", minimum: 3, maximum: 60 },
        headline: { type: "string", maxLength: 60, description: "Short title under the image." },
        primary_text: { type: "string", maxLength: 500, description: "The main text above the image, in the customers' language." },
        description: { type: "string", maxLength: 100 },
        image_url: { type: "string", description: "One of the photos from get_business_profile." },
        radius_miles: { type: "integer", minimum: 1, maximum: 50, description: "For in-person businesses: miles around the business (default: the page's area)." },
      },
      required: ["budget_usd", "days", "headline", "primary_text", "image_url"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: false, openWorldHint: true },
    run: async (user, args) => {
      if (!adsReady()) throw new ToolError("Sevrii's advertising isn't turned on yet. Try again soon.");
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
      const imageUrl = str(args.image_url, 500);
      if (!photos.includes(imageUrl)) throw new ToolError("Use one of the photos listed in get_business_profile.");
      const radius = args.radius_miles === undefined ? null : Math.min(50, Math.max(1, Math.round(Number(args.radius_miles)) || 10));
      if ((await countOrdersToday(b.id)) >= 5) throw new ToolError("Too many ad orders today for this business. Try tomorrow.");
      if (!(await allow(`mcp:ads:${user.id}`, 10, 60 * 60))) throw new ToolError("Too many ad orders right now. Try again later.");
      const customerId = await ensureCustomer(user);
      const order = await createAdOrder({ business: b, user, customerId, budgetCents, days, headline, primaryText, description, imageUrl, radiusMiles: radius });
      const fee = feeFor(budgetCents);
      const warn = order.flags.length ? `\nHeads-up: Sevrii's review may ask for changes (${order.flags.join(", ")}). If it can't run, the owner gets a full refund.` : "";
      return [
        `Ad ready for ${b.name}: ${days} days, ${usd(budgetCents)} of ads + ${usd(fee)} Sevrii fee (${feePct()}%) = ${usd(budgetCents + fee)} total.`,
        `Payment link (valid 23 hours): ${order.checkoutUrl}`,
        "After payment, Sevrii reviews the ad and publishes it on Facebook and Instagram from Sevrii's account, sending people to the business's page. If it isn't approved, the owner gets all their money back.",
        `Order id: ${order.id}.${warn}`,
      ].join("\n");
    },
  },
  {
    name: "check_ad_text",
    title: "Check ad text",
    description: "Check an ad's texts against the rules Sevrii and Meta apply before publishing (promises, health, money, personal questions…). Use it while writing ads, before create_ad_campaign.",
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
];

export function toolList() {
  return TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, ...(annotations ? { annotations } : {}) }));
}

export async function callTool(userId: string, name: string, args: Args): Promise<{ text: string; isError: boolean }> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { text: `Unknown tool: ${name}`, isError: true };
  const user = await getUserById(userId);
  if (!user) return { text: "This Sevrii account no longer exists.", isError: true };
  try {
    return { text: await tool.run(user, args && typeof args === "object" ? args : {}), isError: false };
  } catch (err) {
    if (err instanceof ToolError) return { text: err.message, isError: true };
    console.error("mcp tool", name, err);
    return { text: "Something went wrong on Sevrii. Try again in a moment.", isError: true };
  }
}

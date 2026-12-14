import "server-only";
import { neon } from "@neondatabase/serverless";

// The internal panel's clients (/admin/clientes): every account with its plan,
// its pages, its customer chats, its ad videos and its ads. Each query stands
// alone: a table that doesn't exist yet shows as empty instead of breaking.

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED || "";
const sql = neon(connectionString || "postgres://invalid@localhost/none");

async function rows<T>(q: Promise<unknown>): Promise<T[]> {
  try {
    return (await q) as T[];
  } catch (err) {
    console.error("[admin-clients]", (err as Error)?.message);
    return [];
  }
}
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : "");

export type ClientListRow = {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  plan: string;
  planStatus: string;
  planRenewsAt: string;
  cancelAtPeriodEnd: boolean;
  google: boolean;
  suspended: boolean;
  projects: number;
  published: number;
  chats: number;
  videos: number;
  firstPage: string;
};

export async function listClients(opts: { q?: string; filter?: "all" | "paid" | "free" | "published" } = {}): Promise<ClientListRow[]> {
  const q = (opts.q || "").trim().toLowerCase().slice(0, 80);
  const like = `%${q}%`;
  const list = await rows<Record<string, unknown>>(sql`
    SELECT u.id, u.email, u."createdAt", u.plan, u."planStatus", u."planRenewsAt", u."cancelAtPeriodEnd", u."googleSub", u."suspendedAt",
      (SELECT COUNT(*)::int FROM businesses b WHERE b."userId" = u.id) AS projects,
      (SELECT COUNT(*)::int FROM businesses b WHERE b."userId" = u.id AND b.published = 1) AS published,
      (SELECT COALESCE(NULLIF(b.site->>'ownerName', ''), b.name) FROM businesses b WHERE b."userId" = u.id ORDER BY b."createdAt" ASC LIMIT 1) AS "firstName",
      (SELECT b.name FROM businesses b WHERE b."userId" = u.id ORDER BY b."createdAt" ASC LIMIT 1) AS "firstPage"
    FROM users u
    WHERE ${q} = '' OR LOWER(u.email) LIKE ${like}
      OR EXISTS (SELECT 1 FROM businesses b WHERE b."userId" = u.id AND (LOWER(b.name) LIKE ${like} OR LOWER(b.slug) LIKE ${like} OR LOWER(COALESCE(b.site->>'ownerName', '')) LIKE ${like}))
    ORDER BY u."createdAt"::timestamptz DESC
    LIMIT 500
  `);
  const chats = await rows<{ userId: string; n: number }>(sql`SELECT b."userId", COUNT(*)::int AS n FROM conversations c JOIN businesses b ON b.id = c."businessId" GROUP BY b."userId"`);
  const videos = await rows<{ userId: string; n: number }>(sql`SELECT b."userId", COUNT(*)::int AS n FROM ad_videos v JOIN businesses b ON b.id = v."businessId" WHERE v.status = 'uploaded' GROUP BY b."userId"`);
  const chatBy = new Map(chats.map((r) => [r.userId, Number(r.n)]));
  const videoBy = new Map(videos.map((r) => [r.userId, Number(r.n)]));
  const out = list.map((r) => ({
    id: String(r.id),
    email: String(r.email),
    name: r.firstName && !/^(proyecto nuevo|new project)$/i.test(String(r.firstName)) ? String(r.firstName) : "",
    createdAt: iso(r.createdAt),
    plan: String(r.plan || "free"),
    planStatus: String(r.planStatus || ""),
    planRenewsAt: iso(r.planRenewsAt),
    cancelAtPeriodEnd: Boolean(r.cancelAtPeriodEnd),
    google: Boolean(r.googleSub),
    suspended: Boolean(r.suspendedAt),
    projects: Number(r.projects) || 0,
    published: Number(r.published) || 0,
    chats: chatBy.get(String(r.id)) ?? 0,
    videos: videoBy.get(String(r.id)) ?? 0,
    firstPage: String(r.firstPage || ""),
  }));
  const paid = (c: ClientListRow) => c.plan !== "free" && ["active", "trialing", "past_due"].includes(c.planStatus);
  if (opts.filter === "paid") return out.filter(paid);
  if (opts.filter === "free") return out.filter((c) => !paid(c));
  if (opts.filter === "published") return out.filter((c) => c.published > 0);
  return out;
}

export type ClientPage = {
  id: string;
  slug: string;
  name: string;
  kind: "services" | "job";
  category: string;
  marketCategory: string;
  published: boolean;
  started: boolean;
  pageViews: number;
  payReady: boolean;
  affiliateOn: boolean;
  offer: string;
  headline: string;
  coverUrl: string;
  createdAt: string;
  packages: { name: string; price: string }[];
};

export async function clientPages(userId: string): Promise<ClientPage[]> {
  const list = await rows<Record<string, unknown>>(sql`SELECT * FROM businesses WHERE "userId" = ${userId} ORDER BY "createdAt" ASC`);
  const svc = await rows<{ businessId: string; name: string; price: string | null }>(sql`SELECT s."businessId", s.name, s.price FROM services s JOIN businesses b ON b.id = s."businessId" WHERE b."userId" = ${userId} ORDER BY s."sortOrder" ASC NULLS LAST, s.id ASC`);
  return list.map((b) => {
    const site = (typeof b.site === "string" ? JSON.parse(b.site as string) : b.site || {}) as Record<string, unknown>;
    const aff = (typeof b.affiliate === "string" ? JSON.parse(b.affiliate as string) : b.affiliate || {}) as Record<string, unknown>;
    const offer = site.offer as { label?: string } | null | undefined;
    const gallery = Array.isArray(site.gallery) ? (site.gallery as string[]) : [];
    return {
      id: String(b.id),
      slug: String(b.slug),
      name: String(b.name || ""),
      kind: site.kind === "job" ? "job" : "services",
      category: String(b.category || ""),
      marketCategory: String(b.marketCategory || ""),
      published: Number(b.published) === 1,
      started: Boolean(site.start) || Number(b.published) === 1,
      pageViews: Number(b.pageViews) || 0,
      payReady: b.payStatus === "ready",
      affiliateOn: Boolean(aff.enabled),
      offer: offer?.label || "",
      headline: String(site.headline || ""),
      coverUrl: gallery[0] || String(site.coverUrl || ""),
      createdAt: iso(b.createdAt),
      packages: svc.filter((s) => s.businessId === b.id).map((s) => ({ name: s.name, price: s.price || "" })),
    };
  });
}

export type ClientChat = { id: string; businessId: string; businessName: string; name: string; phone: string; email: string; lastMessage: string; lastMessageAt: string; messages: number; createdAt: string };

export async function clientChats(userId: string): Promise<ClientChat[]> {
  const list = await rows<Record<string, unknown>>(sql`
    SELECT c.id, c."businessId", b.name AS "businessName", c.name, c.phone, c.email, c."lastMessage", c."lastMessageAt", c."createdAt",
      (SELECT COUNT(*)::int FROM conv_messages m WHERE m."conversationId" = c.id) AS messages
    FROM conversations c JOIN businesses b ON b.id = c."businessId"
    WHERE b."userId" = ${userId}
    ORDER BY c."lastMessageAt" DESC NULLS LAST
    LIMIT 200
  `);
  return list.map((r) => ({
    id: String(r.id),
    businessId: String(r.businessId),
    businessName: String(r.businessName || ""),
    name: String(r.name || ""),
    phone: String(r.phone || ""),
    email: String(r.email || ""),
    lastMessage: String(r.lastMessage || ""),
    lastMessageAt: iso(r.lastMessageAt),
    messages: Number(r.messages) || 0,
    createdAt: iso(r.createdAt),
  }));
}

export type ClientChatMessage = { seq: number; role: "visitor" | "ai" | "owner"; content: string; createdAt: string };

export async function clientChatThread(userId: string, conversationId: string): Promise<{ chat: ClientChat; messages: ClientChatMessage[] } | null> {
  const chat = (await clientChats(userId)).find((c) => c.id === conversationId);
  if (!chat) return null;
  const list = await rows<Record<string, unknown>>(sql`SELECT seq, role, content, "createdAt" FROM conv_messages WHERE "conversationId" = ${conversationId} ORDER BY seq ASC LIMIT 1000`);
  return {
    chat,
    messages: list.map((m) => ({ seq: Number(m.seq), role: (["visitor", "ai", "owner"].includes(String(m.role)) ? m.role : "ai") as ClientChatMessage["role"], content: String(m.content || ""), createdAt: iso(m.createdAt) })),
  };
}

export type ClientVideo = { id: string; businessName: string; status: string; kind: string; title: string; hook: string; videoUrl: string; source: string; createdAt: string; uploadedAt: string };

export async function clientVideos(userId: string): Promise<ClientVideo[]> {
  const list = await rows<Record<string, unknown>>(sql`
    SELECT v.id, b.name AS "businessName", v.status, v.kind, v.title, v.hook, v."videoUrl", v.source, v."createdAt", v."uploadedAt"
    FROM ad_videos v JOIN businesses b ON b.id = v."businessId"
    WHERE b."userId" = ${userId}
    ORDER BY v."createdAt" DESC
    LIMIT 100
  `);
  return list.map((v) => ({
    id: String(v.id),
    businessName: String(v.businessName || ""),
    status: String(v.status || ""),
    kind: String(v.kind || ""),
    title: String(v.title || ""),
    hook: String(v.hook || ""),
    videoUrl: String(v.videoUrl || ""),
    source: String(v.source || ""),
    createdAt: iso(v.createdAt),
    uploadedAt: iso(v.uploadedAt),
  }));
}

export type ClientAd = { id: string; businessName: string; status: string; budgetCents: number; feeCents: number; days: number; headline: string; createdAt: string; spend: number | null; clicks: number | null };

export async function clientAds(userId: string): Promise<ClientAd[]> {
  const list = await rows<Record<string, unknown>>(sql`
    SELECT o.id, b.name AS "businessName", o.status, o."budgetCents", o."feeCents", o.days, o.headline, o."createdAt", o.stats
    FROM ad_orders o JOIN businesses b ON b.id = o."businessId"
    WHERE o."userId" = ${userId}
    ORDER BY o."createdAt" DESC
    LIMIT 50
  `);
  return list.map((o) => {
    const st = (typeof o.stats === "string" ? JSON.parse(o.stats as string) : o.stats || {}) as { spend?: number; clicks?: number };
    return {
      id: String(o.id),
      businessName: String(o.businessName || ""),
      status: String(o.status || ""),
      budgetCents: Number(o.budgetCents) || 0,
      feeCents: Number(o.feeCents) || 0,
      days: Number(o.days) || 0,
      headline: String(o.headline || ""),
      createdAt: iso(o.createdAt),
      spend: typeof st.spend === "number" ? st.spend : null,
      clicks: typeof st.clicks === "number" ? st.clicks : null,
    };
  });
}

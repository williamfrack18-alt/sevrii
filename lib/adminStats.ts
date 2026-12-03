import "server-only";
import { neon } from "@neondatabase/serverless";

// Numbers for Sevrii's internal panel (/admin). Every query is independent: a
// table that doesn't exist yet (no ads ordered, nobody connected Claude) just
// shows as 0 instead of breaking the page.

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED || "";
const sql = neon(connectionString || "postgres://invalid@localhost/none");

async function num(q: Promise<unknown>): Promise<number> {
  try {
    const rows = (await q) as Record<string, unknown>[];
    return Number(Object.values(rows[0] ?? {})[0]) || 0;
  } catch {
    return 0;
  }
}

export type AdminOverview = {
  users: number;
  usersWeek: number;
  paid: number;
  paidByPlan: { plan: string; n: number }[];
  businesses: number;
  published: number;
  publishedWeek: number;
  claudeConnected: number;
  visitsWeek: number;
  chatsWeek: number;
  contactsWeek: number;
  salesMonthCents: number;
  salesMonthCount: number;
  adsPending: number;
  adsActive: number;
  adsFeesMonthCents: number;
  adsBudgetMonthCents: number;
  adsRefundedMonth: number;
  newUsers: { email: string; createdAt: string; plan: string }[];
  newPages: { name: string; slug: string; createdAt: string; published: boolean }[];
  series: { day: string; users: number; visits: number }[];
};

export async function adminOverview(): Promise<AdminOverview> {
  const day = (d: number) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
  const monthStart = `${new Date().toISOString().slice(0, 7)}-01T00:00:00Z`;
  const [
    users,
    usersWeek,
    paid,
    businesses,
    published,
    publishedWeek,
    claudeConnected,
    visitsWeek,
    chatsWeek,
    contactsWeek,
    salesMonthCents,
    salesMonthCount,
    adsPending,
    adsActive,
    adsFeesMonthCents,
    adsBudgetMonthCents,
    adsRefundedMonth,
  ] = await Promise.all([
    num(sql`SELECT COUNT(*)::int FROM users`),
    num(sql`SELECT COUNT(*)::int FROM users WHERE "createdAt"::timestamptz > now() - interval '7 days'`),
    num(sql`SELECT COUNT(*)::int FROM users WHERE plan <> 'free' AND "planStatus" IN ('active', 'trialing', 'past_due')`),
    num(sql`SELECT COUNT(*)::int FROM businesses`),
    num(sql`SELECT COUNT(*)::int FROM businesses WHERE published <> 0`),
    num(sql`SELECT COUNT(*)::int FROM businesses WHERE published <> 0 AND "createdAt"::timestamptz > now() - interval '7 days'`),
    num(sql`SELECT COUNT(DISTINCT "userId")::int FROM oauth_tokens WHERE "revokedAt" IS NULL AND "expiresAt" > now()`),
    num(sql`SELECT COALESCE(SUM(views), 0)::int FROM page_stats WHERE day >= ${day(6)}`),
    num(sql`SELECT COUNT(*)::int FROM conversations WHERE "createdAt" > now() - interval '7 days'`),
    num(sql`SELECT COUNT(*)::int FROM conversations WHERE "createdAt" > now() - interval '7 days' AND (phone <> '' OR email <> '')`),
    num(sql`SELECT COALESCE(SUM("amountCents"), 0)::int FROM purchases WHERE "createdAt" >= ${monthStart}`),
    num(sql`SELECT COUNT(*)::int FROM purchases WHERE "createdAt" >= ${monthStart}`),
    num(sql`SELECT COUNT(*)::int FROM ad_orders WHERE status = 'in_review'`),
    num(sql`SELECT COUNT(*)::int FROM ad_orders WHERE status = 'active'`),
    num(sql`SELECT COALESCE(SUM("feeCents"), 0)::int FROM ad_orders WHERE "paidAt" >= ${monthStart} AND status NOT IN ('refunded', 'rejected')`),
    num(sql`SELECT COALESCE(SUM("budgetCents"), 0)::int FROM ad_orders WHERE "paidAt" >= ${monthStart} AND status NOT IN ('refunded', 'rejected')`),
    num(sql`SELECT COUNT(*)::int FROM ad_orders WHERE "paidAt" >= ${monthStart} AND status IN ('refunded', 'rejected')`),
  ]);

  let paidByPlan: { plan: string; n: number }[] = [];
  let newUsers: AdminOverview["newUsers"] = [];
  let newPages: AdminOverview["newPages"] = [];
  let series: AdminOverview["series"] = [];
  try {
    paidByPlan = ((await sql`SELECT plan, COUNT(*)::int AS n FROM users WHERE plan <> 'free' AND "planStatus" IN ('active', 'trialing', 'past_due') GROUP BY plan ORDER BY n DESC`) as { plan: string; n: number }[]).map((r) => ({ plan: r.plan, n: Number(r.n) }));
  } catch {}
  try {
    newUsers = ((await sql`SELECT email, "createdAt", plan FROM users ORDER BY "createdAt"::timestamptz DESC LIMIT 8`) as { email: string; createdAt: string; plan: string }[]).map((r) => ({ email: r.email, createdAt: new Date(r.createdAt).toISOString(), plan: r.plan }));
  } catch {}
  try {
    newPages = ((await sql`SELECT name, slug, "createdAt", published FROM businesses ORDER BY "createdAt"::timestamptz DESC LIMIT 8`) as { name: string; slug: string; createdAt: string; published: number }[]).map((r) => ({ name: r.name, slug: r.slug, createdAt: new Date(r.createdAt).toISOString(), published: Number(r.published) !== 0 }));
  } catch {}
  try {
    const days = Array.from({ length: 14 }, (_, i) => day(13 - i));
    const [u, v] = await Promise.all([
      sql`SELECT to_char("createdAt"::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS n FROM users WHERE "createdAt"::timestamptz > now() - interval '14 days' GROUP BY 1`,
      sql`SELECT day, SUM(views)::int AS n FROM page_stats WHERE day >= ${days[0]} GROUP BY day`,
    ]);
    const um = new Map((u as { day: string; n: number }[]).map((r) => [r.day, Number(r.n)]));
    const vm = new Map((v as { day: string; n: number }[]).map((r) => [r.day, Number(r.n)]));
    series = days.map((d) => ({ day: d, users: um.get(d) ?? 0, visits: vm.get(d) ?? 0 }));
  } catch {}

  return {
    users,
    usersWeek,
    paid,
    paidByPlan,
    businesses,
    published,
    publishedWeek,
    claudeConnected,
    visitsWeek,
    chatsWeek,
    contactsWeek,
    salesMonthCents,
    salesMonthCount,
    adsPending,
    adsActive,
    adsFeesMonthCents,
    adsBudgetMonthCents,
    adsRefundedMonth,
    newUsers,
    newPages,
    series,
  };
}

export async function pendingAdsCount(): Promise<number> {
  return num(sql`SELECT COUNT(*)::int FROM ad_orders WHERE status = 'in_review'`);
}

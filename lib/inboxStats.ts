import "server-only";
import { neon } from "@neondatabase/serverless";
import { homeStats, listBusinessCustomers } from "./db";

// Numbers for Conversaciones and Clientes, day by day (UTC), in the look of
// Estadísticas.
const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED || "";
const sql = neon(connectionString || "postgres://invalid@localhost/none");

function dayList(n: number): string[] {
  return Array.from({ length: n }, (_, i) => new Date(Date.now() - (n - 1 - i) * 86400000).toISOString().slice(0, 10));
}

export type ChatStats = {
  days: number;
  from: string;
  conversations: number;
  contacts: number;
  customerMsgs: number;
  aiReplies: number;
  ownerReplies: number;
  waiting: number;
  unread: number;
  series: { conversations: number[]; contacts: number[]; customerMsgs: number[]; aiReplies: number[]; ownerReplies: number[] };
};

export async function chatStats(businessId: string, days: number): Promise<ChatStats> {
  const n = days === 7 || days === 90 ? days : 30;
  const list = dayList(n);
  const fromTs = `${list[0]}T00:00:00Z`;
  const [conv, msgs, now] = await Promise.all([
    sql`SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS n,
               COUNT(*) FILTER (WHERE phone <> '' OR email <> '')::int AS contacts
        FROM conversations WHERE "businessId" = ${businessId} AND "createdAt" >= ${fromTs} GROUP BY 1`,
    sql`SELECT to_char(m."createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, m.role, COUNT(*)::int AS n
        FROM conv_messages m JOIN conversations c ON c.id = m."conversationId"
        WHERE c."businessId" = ${businessId} AND m."createdAt" >= ${fromTs} GROUP BY 1, 2`,
    sql`SELECT COUNT(*) FILTER (WHERE handoff)::int AS waiting, COUNT(*) FILTER (WHERE "ownerUnread" > 0)::int AS unread
        FROM conversations WHERE "businessId" = ${businessId}`,
  ]);
  const idx = new Map(list.map((d, i) => [d, i]));
  const zero = () => list.map(() => 0);
  const series = { conversations: zero(), contacts: zero(), customerMsgs: zero(), aiReplies: zero(), ownerReplies: zero() };
  for (const r of conv as { day: string; n: number; contacts: number }[]) {
    const i = idx.get(r.day);
    if (i === undefined) continue;
    series.conversations[i] = Number(r.n) || 0;
    series.contacts[i] = Number(r.contacts) || 0;
  }
  for (const r of msgs as { day: string; role: string; n: number }[]) {
    const i = idx.get(r.day);
    if (i === undefined) continue;
    const k = r.role === "visitor" ? "customerMsgs" : r.role === "ai" ? "aiReplies" : r.role === "owner" ? "ownerReplies" : null;
    if (k) series[k][i] = Number(r.n) || 0;
  }
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const w = (now as { waiting: number; unread: number }[])[0] ?? { waiting: 0, unread: 0 };
  return {
    days: n,
    from: list[0],
    conversations: sum(series.conversations),
    contacts: sum(series.contacts),
    customerMsgs: sum(series.customerMsgs),
    aiReplies: sum(series.aiReplies),
    ownerReplies: sum(series.ownerReplies),
    waiting: Number(w.waiting) || 0,
    unread: Number(w.unread) || 0,
    series,
  };
}

export type CustomerStats = {
  days: number;
  from: string;
  total: number;
  newCustomers: number;
  buyers: number;
  repeat: number;
  salesCents: number;
  avgTicketCents: number;
  series: { newCustomers: number[]; newBuyers: number[]; sales: number[]; orders: number[] };
};

export async function customerStats(businessId: string, days: number): Promise<CustomerStats> {
  const n = days === 7 || days === 90 ? days : 30;
  const list = dayList(n);
  const [customers, home] = await Promise.all([listBusinessCustomers(businessId), homeStats(businessId, n)]);
  const idx = new Map(list.map((d, i) => [d, i]));
  const newCustomers = list.map(() => 0);
  const newBuyers = list.map(() => 0);
  for (const c of customers) {
    const d = (c.firstAt || "").slice(0, 10);
    const i = idx.get(d);
    if (i === undefined) continue;
    newCustomers[i]++;
    if (c.orders > 0) newBuyers[i]++;
  }
  const buyers = customers.filter((c) => c.orders > 0);
  const orders = buyers.reduce((a, c) => a + c.orders, 0);
  const spent = buyers.reduce((a, c) => a + c.spentCents, 0);
  return {
    days: n,
    from: list[0],
    total: customers.length,
    newCustomers: newCustomers.reduce((a, b) => a + b, 0),
    buyers: buyers.length,
    repeat: buyers.filter((c) => c.orders > 1).length,
    salesCents: home.salesCents,
    avgTicketCents: orders ? Math.round(spent / orders) : 0,
    series: { newCustomers, newBuyers, sales: home.series.sales, orders: home.series.orders },
  };
}

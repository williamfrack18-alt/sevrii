"use server";

import { getCurrentUser } from "@/lib/session";
import { allow, clientIp } from "@/lib/guard";
import { limitsFor } from "@/lib/billing";
import { getBusinessBySlug, getUserById, homeStats, listBusinessCustomers, pageStats, patchBusinessSite, recordPageOrder, type BusinessCustomer, type HomeStats, type PageStats } from "@/lib/db";
import { cleanPixelId } from "@/lib/site";
import { chatStats, customerStats, type ChatStats, type CustomerStats } from "@/lib/inboxStats";

// A visitor tapped "Pedir" on a service: counted on live pages, never the owner.
export async function pageOrderAction(input: { slug: string }): Promise<void> {
  try {
    const b = await getBusinessBySlug(String(input.slug || "").slice(0, 80));
    if (!b || !b.published) return;
    const viewer = await getCurrentUser().catch(() => null);
    if (viewer?.id === b.userId) return;
    const owner = await getUserById(b.userId);
    if (!owner || !limitsFor(owner).canPublish) return;
    if (!(await allow(`porder:${await clientIp()}:${b.id}`, 20, 60 * 60))) return;
    await recordPageOrder(b.id);
  } catch {
    // numbers never break the page
  }
}

export type PageStatsState = { today: PageStats; week: PageStats; month: PageStats; pixelId: string; published: boolean };

// The owner's page numbers: today, the last 7 days and the last 30 days.
export async function pageStatsAction(): Promise<PageStatsState | null> {
  const user = await getCurrentUser();
  const b = user?.business;
  if (!b) return null;
  const [today, week, month] = await Promise.all([pageStats(b.id, 1), pageStats(b.id, 7), pageStats(b.id, 30)]);
  return { today, week, month, pixelId: b.site.metaPixelId, published: Boolean(b.published) };
}

export type HomeStatsState = HomeStats & { published: boolean };

// Inicio: the open project's last 30 days, visitors right now and the map.
export async function homeStatsAction(): Promise<HomeStatsState | null> {
  const user = await getCurrentUser();
  const b = user?.business;
  if (!b) return null;
  return { ...(await homeStats(b.id, 30)), published: Boolean(b.published) };
}

export type WebStatsState = HomeStats & { page: PageStats; published: boolean; pixelId: string };

// Estadísticas: the page's numbers for the last 7, 30 or 90 days.
export async function webStatsAction(days: number): Promise<WebStatsState | null> {
  const user = await getCurrentUser();
  const b = user?.business;
  if (!b) return null;
  const n = days === 7 || days === 90 ? days : 30;
  const [home, page] = await Promise.all([homeStats(b.id, n), pageStats(b.id, n)]);
  return { ...home, page, published: Boolean(b.published), pixelId: b.site.metaPixelId };
}

// Clientes: who paid and who left their details in the chat.
export async function customersAction(): Promise<BusinessCustomer[] | null> {
  const user = await getCurrentUser();
  const b = user?.business;
  if (!b) return null;
  return listBusinessCustomers(b.id);
}

// The owner's own Meta pixel for their page ("" removes it).
export async function saveMetaPixelAction(raw: string): Promise<{ ok: boolean; pixelId: string; error?: "invalid" | "rate" }> {
  const user = await getCurrentUser();
  const b = user?.business;
  if (!b) return { ok: false, pixelId: "", error: "invalid" };
  if (!(await allow(`pixel:${b.id}`, 20, 60 * 60))) return { ok: false, pixelId: b.site.metaPixelId, error: "rate" };
  const text = String(raw ?? "").trim();
  const id = cleanPixelId(text);
  if (text && !id) return { ok: false, pixelId: b.site.metaPixelId, error: "invalid" };
  await patchBusinessSite(b.id, { metaPixelId: id });
  return { ok: true, pixelId: id };
}

// Conversaciones and Clientes: their numbers day by day.
export async function chatStatsAction(days: number): Promise<ChatStats | null> {
  const user = await getCurrentUser();
  const b = user?.business;
  if (!b) return null;
  return chatStats(b.id, days);
}

export async function customerStatsAction(days: number): Promise<CustomerStats | null> {
  const user = await getCurrentUser();
  const b = user?.business;
  if (!b) return null;
  return customerStats(b.id, days);
}

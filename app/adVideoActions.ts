"use server";

import { getCurrentUser } from "@/lib/session";
import { allow } from "@/lib/guard";
import { listServices } from "@/lib/db";
import { ensureCustomer, limitsFor } from "@/lib/billing";
import { attachVideo, getAdVideo, getMarketingPlan, listAdVideos, removeAdVideo, updateVideoAd, type AdVideo, type MarketingPlan } from "@/lib/adVideos";
import {
  MAX_BUDGET_CENTS,
  MAX_DAYS,
  MIN_BUDGET_CENTS,
  MIN_DAILY_CENTS,
  adsOrderable,
  businessPhotos,
  countOrdersToday,
  createAdOrder,
  feePct,
  listAdOrders,
  refreshAdStats,
} from "@/lib/sevriiAds";

// Marketing (with Claude): the strategy and video ideas Claude saved, the
// videos the owner uploads, and paying for an ad that Sevrii runs.

export type PanelOrder = {
  id: string;
  status: string;
  headline: string;
  budgetCents: number;
  feeCents: number;
  days: number;
  video: boolean;
  endsAt: string | null;
  note: string;
  checkoutUrl: string;
  stats: { reach: number; clicks: number; spend: number } | null;
};

export type MarketingPanel = {
  plan: MarketingPlan | null;
  videos: AdVideo[];
  orders: PanelOrder[];
  adsReady: boolean;
  // Ads with Sevrii are part of the paid plan (the free plan gets the alert).
  paid: boolean;
  feePct: number;
  published: boolean;
};

async function owner() {
  const user = await getCurrentUser();
  if (!user || !user.business) return null;
  return { user, business: user.business };
}

export async function getMarketingPanelAction(): Promise<MarketingPanel | null> {
  const o = await owner();
  if (!o) return null;
  const b = o.business;
  const [plan, videos, orders] = await Promise.all([getMarketingPlan(b.id), listAdVideos(b.id), listAdOrders(b.id, 12)]);
  const fresh = await Promise.all(orders.map((x) => (x.status === "active" ? refreshAdStats(x) : Promise.resolve(x))));
  return {
    plan,
    videos,
    orders: fresh.map((x) => ({
      id: x.id,
      status: x.status,
      headline: x.headline,
      budgetCents: x.budgetCents,
      feeCents: x.feeCents,
      days: x.days,
      video: Boolean(x.videoUrl),
      endsAt: x.endsAt,
      note: x.note,
      checkoutUrl: x.status === "awaiting_payment" ? x.checkoutUrl : "",
      stats: x.meta.campaignId || (x.meta.manual && x.stats.at) ? { reach: x.stats.reach ?? 0, clicks: x.stats.clicks ?? 0, spend: x.stats.spend ?? 0 } : null,
    })),
    adsReady: adsOrderable(),
    paid: limitsFor(o.user).canPublish,
    feePct: feePct(),
    published: Boolean(b.published),
  };
}

// The owner uploaded a recorded video (the browser sent it straight to Blob).
export async function attachVideoAction(url: string, ideaId?: string, title?: string): Promise<AdVideo[] | null> {
  const o = await owner();
  if (!o) return null;
  if (!(await allow(`advideo:${o.business.id}`, 40, 60 * 60))) return null;
  const v = await attachVideo(o.business.id, String(url || "").slice(0, 500), ideaId ? String(ideaId).slice(0, 40) : undefined, typeof title === "string" ? title.trim() : undefined);
  if (!v) return null;
  return listAdVideos(o.business.id);
}

export async function removeVideoAction(id: string): Promise<AdVideo[] | null> {
  const o = await owner();
  if (!o) return null;
  await removeAdVideo(o.business.id, String(id || "").slice(0, 40));
  return listAdVideos(o.business.id);
}

// "Anunciar este video": the owner sets the budget; they pay Sevrii and Sevrii runs it.
export async function orderVideoAdAction(input: { videoId: string; dailyUsd: number; days: number; headline: string; primaryText: string }): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const o = await owner();
  if (!o) return { ok: false, error: "auth" };
  const { user, business: b } = o;
  if (!limitsFor(user).canPublish) return { ok: false, error: "plan" };
  if (!adsOrderable()) return { ok: false, error: "off" };
  if (!b.published) return { ok: false, error: "unpublished" };
  const v = await getAdVideo(b.id, String(input.videoId || ""));
  if (!v || v.status !== "uploaded" || !v.videoUrl) return { ok: false, error: "video" };
  const days = Math.round(Number(input.days));
  const daily = Number(input.dailyUsd);
  if (!Number.isFinite(days) || days < 3 || days > MAX_DAYS) return { ok: false, error: "days" };
  if (!Number.isFinite(daily) || daily * 100 < MIN_DAILY_CENTS) return { ok: false, error: "daily" };
  const budgetCents = Math.round(daily * 100) * days;
  if (budgetCents < MIN_BUDGET_CENTS || budgetCents > MAX_BUDGET_CENTS) return { ok: false, error: "budget" };
  const headline = String(input.headline || "").trim().replace(/\s+/g, " ").slice(0, 60);
  const primaryText = String(input.primaryText || "").replace(/\r/g, "").trim().slice(0, 500);
  if (headline.length < 3 || primaryText.length < 10) return { ok: false, error: "text" };
  if ((await countOrdersToday(b.id)) >= 5 || !(await allow(`ads:panel:${user.id}`, 10, 60 * 60))) return { ok: false, error: "rate" };
  await updateVideoAd(b.id, v.id, headline, primaryText);
  const services = await listServices(b.id);
  const photos = businessPhotos(b, services.map((x) => x.imageUrl || "").filter(Boolean));
  try {
    const customerId = await ensureCustomer(user);
    const order = await createAdOrder({
      business: b,
      user,
      customerId,
      budgetCents,
      days,
      headline,
      primaryText,
      description: "",
      imageUrl: photos[0] || "",
      videoUrl: v.videoUrl,
      radiusMiles: null,
      successPath: "/dashboard?view=marketing",
    });
    return { ok: true, url: order.checkoutUrl };
  } catch (err) {
    console.error("[ads] order failed", (err as Error)?.message);
    return { ok: false, error: "failed" };
  }
}

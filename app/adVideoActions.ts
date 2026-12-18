"use server";

import { getCurrentUser } from "@/lib/session";
import { allow } from "@/lib/guard";
import { campaignSales, campaignStats, listServices } from "@/lib/db";
import { ensureCustomer, limitsFor } from "@/lib/billing";
import { attachVideo, getAdVideo, getMarketingPlan, listAdVideos, removeAdVideo, updateVideoAd, type AdVideo, type MarketingPlan } from "@/lib/adVideos";
import {
  MAX_BUDGET_CENTS,
  MAX_DAYS,
  MIN_BUDGET_CENTS,
  MIN_DAILY_CENTS,
  MIN_TOTAL_CENTS,
  adCreditCents,
  adsOrderable,
  daysFor,
  splitTotal,
  businessPhotos,
  countOrdersToday,
  createAdOrder,
  feePct,
  listAdOrders,
  refreshAdStats,
  getAdOrder,
  stopDailyAdOrder,
  syncDailyAdOrder,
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

// ---------- Marketing (simple): the owner only puts in the money ----------
// Sevrii decides the strategy and the channel (Google, YouTube, Instagram or
// Facebook), makes the ad, runs it, and shows here what it brought. Sevrii's
// management is included (10%, in the terms); once paid, a campaign runs.

export type SimpleCampaign = {
  id: string;
  status: string;
  paidCents: number;
  adsCents: number;
  days: number;
  channel: string;
  createdAt: string;
  paidAt: string | null;
  launchedAt: string | null;
  endsAt: string | null;
  checkoutUrl: string;
  stats: { spend: number; impressions: number; reach: number; clicks: number } | null;
  results: { views: number; chats: number; contacts: number; sales: number; salesCents: number };
  // "Cada día": charged daily; paidDays so far; planDays chosen (null = until stopped);
  // charging = still being charged every day (the owner can stop it).
  daily: { dailyCents: number; paidDays: number; planDays: number | null; charging: boolean; stopping: boolean } | null;
};

export type SimpleMarketing = {
  feePct: number;
  minUsd: number;
  orderable: boolean;
  paid: boolean;
  published: boolean;
  creditCents: number;
  campaigns: SimpleCampaign[];
  videos: { id: string; url: string; title: string; at: string }[];
};

export async function simpleMarketingAction(): Promise<SimpleMarketing | null> {
  const o = await owner();
  if (!o) return null;
  const b = o.business;
  const [orders, results, sales, videos, creditCents] = await Promise.all([
    listAdOrders(b.id, 30),
    campaignStats(b.id).catch(() => ({}) as Record<string, { views: number; chats: number; contacts: number }>),
    campaignSales(b.id).catch(() => ({}) as Record<string, { sales: number; cents: number }>),
    listAdVideos(b.id).catch(() => [] as AdVideo[]),
    adCreditCents(b.id).catch(() => 0),
  ]);
  // Daily campaigns: count the days paid since the last look (Stripe is the source).
  const synced = await Promise.all(
    orders.map((x) =>
      x.meta.billing === "daily" && x.meta.subscriptionId && !x.meta.chargeEnded && x.status !== "refunded" && x.status !== "rejected"
        ? syncDailyAdOrder(x.meta.subscriptionId).then((y) => y ?? x).catch(() => x)
        : Promise.resolve(x)
    )
  );
  const fresh = await Promise.all(synced.map((x) => (x.status === "active" ? refreshAdStats(x).catch(() => x) : Promise.resolve(x))));
  return {
    feePct: feePct(),
    minUsd: MIN_TOTAL_CENTS / 100,
    orderable: adsOrderable(),
    paid: limitsFor(o.user).canPublish,
    published: Boolean(b.published),
    creditCents,
    campaigns: fresh.map((x) => {
      const r = results[x.id] ?? { views: 0, chats: 0, contacts: 0 };
      const s = sales[x.id] ?? { sales: 0, cents: 0 };
      return {
        id: x.id,
        status: x.status,
        paidCents: x.budgetCents + x.feeCents - (x.meta.creditCents || 0),
        adsCents: x.budgetCents,
        days: x.days,
        channel: x.meta.channel || (x.meta.campaignId || x.meta.manual ? "meta" : ""),
        createdAt: x.createdAt,
        paidAt: x.paidAt,
        launchedAt: x.launchedAt,
        endsAt: x.endsAt,
        checkoutUrl: x.status === "awaiting_payment" ? x.checkoutUrl : "",
        stats: x.stats.at || x.meta.campaignId ? { spend: x.stats.spend ?? 0, impressions: x.stats.impressions ?? 0, reach: x.stats.reach ?? 0, clicks: x.stats.clicks ?? 0 } : null,
        results: { ...r, sales: s.sales, salesCents: s.cents },
        daily:
          x.meta.billing === "daily"
            ? {
                dailyCents: x.meta.dailyCents || 0,
                paidDays: x.meta.paidDays || 0,
                planDays: x.meta.planDays ?? null,
                charging: Boolean(x.meta.subscriptionId) && !x.meta.chargeEnded && !x.meta.stopRequested,
                stopping: Boolean(x.meta.stopRequested) && !x.meta.chargeEnded,
              }
            : null,
      };
    }),
    videos: videos.filter((v) => v.status === "uploaded" && v.videoUrl).map((v) => ({ id: v.id, url: v.videoUrl, title: v.title, at: v.uploadedAt || v.createdAt })),
  };
}

// "Invertir $100": what they pay. Their latest uploaded video goes along (used
// if the channel takes video); the page's photos always do.
const DAILY_MIN_USD = 10;
const DAILY_MAX_USD = 1000;

// "Invertir": how much a day and for how many days. Paid all at once (upfront:
// daily × days) or charged every day (daily; days null = until they stop it).
// Their latest uploaded video goes along (used if the channel takes video); the
// page's photos always do.
export async function orderMarketingAction(input: { mode: "upfront" | "daily"; dailyUsd: number; days: number | null }): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const o = await owner();
  if (!o) return { ok: false, error: "auth" };
  const { user, business: b } = o;
  if (!limitsFor(user).canPublish) return { ok: false, error: "plan" };
  if (!adsOrderable()) return { ok: false, error: "off" };
  if (!b.published) return { ok: false, error: "unpublished" };
  const mode = input.mode === "daily" ? "daily" : "upfront";
  const dailyCents = Math.round(Number(input.dailyUsd) * 100);
  if (!Number.isFinite(dailyCents) || dailyCents < DAILY_MIN_USD * 100 || dailyCents > DAILY_MAX_USD * 100) return { ok: false, error: "amount" };
  const days = input.days == null ? null : Math.round(Number(input.days));
  if (days == null ? mode === "upfront" : !Number.isFinite(days) || days < 1 || days > MAX_DAYS) return { ok: false, error: "days" };
  const totalCents = days ? dailyCents * days : 0;
  if (mode === "upfront" && (totalCents < MIN_TOTAL_CENTS || totalCents > 2 * MAX_BUDGET_CENTS)) return { ok: false, error: "amount" };
  if ((await countOrdersToday(b.id)) >= 5 || !(await allow(`ads:panel:${user.id}`, 10, 60 * 60))) return { ok: false, error: "rate" };
  const [services, videos, creditCents] = await Promise.all([listServices(b.id), listAdVideos(b.id).catch(() => [] as AdVideo[]), adCreditCents(b.id).catch(() => 0)]);
  const photos = businessPhotos(b, services.map((x) => x.imageUrl || "").filter(Boolean));
  const video = videos.find((v) => v.status === "uploaded" && v.videoUrl);
  try {
    const customerId = await ensureCustomer(user);
    const order = await createAdOrder({
      business: b,
      user,
      customerId,
      budgetCents: mode === "upfront" ? splitTotal(totalCents).budgetCents : 0,
      totalCents: mode === "upfront" ? totalCents : undefined,
      creditCents,
      days: days ?? 0,
      daily: mode === "daily" ? { dailyCents, days } : undefined,
      // Sevrii writes the ad; this is just what the admin sees first.
      headline: b.name.slice(0, 60),
      primaryText: b.site.ctaText || b.pitch || b.description || b.name,
      description: "",
      imageUrl: photos[0] || "",
      videoUrl: video?.videoUrl || "",
      radiusMiles: null,
      successPath: "/dashboard?view=marketing",
    });
    return { ok: true, url: order.checkoutUrl };
  } catch (err) {
    console.error("[ads] marketing order failed", (err as Error)?.message);
    return { ok: false, error: "failed" };
  }
}

// "Detener": a daily campaign stops being charged; the day already paid runs.
export async function stopDailyMarketingAction(id: string): Promise<boolean> {
  const o = await owner();
  if (!o) return false;
  const order = await getAdOrder(String(id || "").slice(0, 40));
  if (!order || order.businessId !== o.business.id || order.meta.billing !== "daily") return false;
  try {
    await stopDailyAdOrder(order);
    return true;
  } catch (err) {
    console.error("[ads] stop daily failed", (err as Error)?.message);
    return false;
  }
}

// A video for ads (Instagram, Facebook, YouTube): uploaded once, used whenever
// the channel takes video. Google search doesn't need any.
export async function addAdVideoAction(url: string): Promise<SimpleMarketing["videos"] | null> {
  const o = await owner();
  if (!o) return null;
  if (!(await allow(`advideo:${o.business.id}`, 40, 60 * 60))) return null;
  const v = await attachVideo(o.business.id, String(url || "").slice(0, 500));
  if (!v) return null;
  const all = await listAdVideos(o.business.id);
  return all.filter((x) => x.status === "uploaded" && x.videoUrl).map((x) => ({ id: x.id, url: x.videoUrl, title: x.title, at: x.uploadedAt || x.createdAt }));
}

export async function removeAdVideoAction(id: string): Promise<SimpleMarketing["videos"] | null> {
  const o = await owner();
  if (!o) return null;
  await removeAdVideo(o.business.id, String(id || "").slice(0, 40));
  const all = await listAdVideos(o.business.id);
  return all.filter((x) => x.status === "uploaded" && x.videoUrl).map((x) => ({ id: x.id, url: x.videoUrl, title: x.title, at: x.uploadedAt || x.createdAt }));
}

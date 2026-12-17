"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/session";
import { isStaffAdmin } from "@/lib/billing";
import { getBusinessById } from "@/lib/db";
import { adsReady, getAdOrder, launchAdOrder, markAdOrderLive, recordAdStats, refundAdOrder, setAdOrderNote, stopAdOrder } from "@/lib/sevriiAds";

async function staff() {
  const u = await getCurrentUser();
  if (!u || !isStaffAdmin(u)) throw new Error("not allowed");
  return u;
}

const num = (v: FormDataEntryValue | null) => Number(String(v ?? "").replace(/[^\d.]/g, "")) || 0;

// A Sevrii admin approves a paid ad. Usually the campaign was just created by
// hand in Sevrii's Meta Business, so it's marked live (with its link); with
// Sevrii's Meta keys set it's created on Meta by API instead.
export async function approveAdAction(form: FormData): Promise<void> {
  await staff();
  const order = await getAdOrder(String(form.get("id") || ""));
  if (!order || order.status !== "in_review") return;
  const b = await getBusinessById(order.businessId);
  if (!b) return;
  try {
    if (adsReady()) await launchAdOrder(order, b);
    else await markAdOrderLive(order, String(form.get("link") || ""), form.get("channel") === "google" ? "google" : "meta");
  } catch (err) {
    await setAdOrderNote(order.id, `Meta: ${(err as Error)?.message || "error"}`);
  }
  revalidatePath("/admin/anuncios");
}

// Not approved: the owner gets all their money back, with the reason.
export async function rejectAdAction(form: FormData): Promise<void> {
  await staff();
  const order = await getAdOrder(String(form.get("id") || ""));
  if (!order) return;
  const note = String(form.get("note") || "").trim().slice(0, 500) || "No cumple las reglas de publicidad.";
  await refundAdOrder(order, note);
  revalidatePath("/admin/anuncios");
}

// The numbers copied from Meta Ads Manager, for an ad made by hand.
export async function adStatsAction(form: FormData): Promise<void> {
  await staff();
  const order = await getAdOrder(String(form.get("id") || ""));
  if (!order || !order.meta.manual) return;
  await recordAdStats(order, { spend: num(form.get("spend")), impressions: num(form.get("impressions")), reach: num(form.get("reach")), clicks: num(form.get("clicks")) }).catch(() => {});
  revalidatePath("/admin/anuncios");
}

// Stop it early: the owner gets back the ad money that wasn't spent.
export async function stopAdAction(form: FormData): Promise<void> {
  await staff();
  const order = await getAdOrder(String(form.get("id") || ""));
  if (!order || !["active", "paused"].includes(order.status)) return;
  const reason = String(form.get("note") || "").trim().slice(0, 300) || "Detenido por Sevrii.";
  try {
    await stopAdOrder(order, reason, order.meta.manual ? num(form.get("spend")) : undefined);
  } catch (err) {
    await setAdOrderNote(order.id, `Detener: ${(err as Error)?.message || "error"}`);
  }
  revalidatePath("/admin/anuncios");
}

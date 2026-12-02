"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/session";
import { isStaffAdmin } from "@/lib/billing";
import { getBusinessById } from "@/lib/db";
import { getAdOrder, launchAdOrder, refundAdOrder, setAdOrderNote } from "@/lib/sevriiAds";

async function staff() {
  const u = await getCurrentUser();
  if (!u || !isStaffAdmin(u)) throw new Error("not allowed");
  return u;
}

// A Sevrii admin approves a paid ad: it's created on Sevrii's Meta account and turned on.
export async function approveAdAction(form: FormData): Promise<void> {
  await staff();
  const order = await getAdOrder(String(form.get("id") || ""));
  if (!order || order.status !== "in_review") return;
  const b = await getBusinessById(order.businessId);
  if (!b) return;
  try {
    await launchAdOrder(order, b);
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

"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/session";
import { isStaffAdmin } from "@/lib/billing";
import { closeClaim, refundClaim, reactivateUser, suspendUser } from "@/lib/offPlatform";

async function staff() {
  const u = await getCurrentUser();
  if (!u || !isStaffAdmin(u)) throw new Error("not allowed");
  return u;
}

// Sevrii Guarantee: refund the customer from the business's Stripe account.
export async function refundClaimAction(form: FormData): Promise<void> {
  await staff();
  await refundClaim(String(form.get("id") || "").slice(0, 40));
  revalidatePath("/admin/confianza");
}

export async function closeClaimAction(form: FormData): Promise<void> {
  await staff();
  await closeClaim(String(form.get("id") || "").slice(0, 40));
  revalidatePath("/admin/confianza");
}

// Charging outside Sevrii: the account is suspended (pages offline, no
// payments, no panel). Reversible from here.
export async function suspendAction(form: FormData): Promise<void> {
  const me = await staff();
  const id = String(form.get("userId") || "").slice(0, 64);
  if (!id || id === me.id) return;
  const reason = String(form.get("reason") || "").trim().slice(0, 300) || "Cobrar a clientes por fuera de Sevrii.";
  await suspendUser(id, reason);
  revalidatePath("/admin/confianza");
}

export async function reactivateAction(form: FormData): Promise<void> {
  await staff();
  await reactivateUser(String(form.get("userId") || "").slice(0, 64));
  revalidatePath("/admin/confianza");
}

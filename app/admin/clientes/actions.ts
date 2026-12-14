"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { isStaffAdmin } from "@/lib/billing";
import { getUserById } from "@/lib/db";
import { notifyUser } from "@/lib/notify";
import { addAdminEvent } from "@/lib/adminEvents";
import { emailReady } from "@/lib/email";

// Sevrii's team writes to a client: it shows in their Notificaciones (the bell)
// and, if checked, also arrives by email.
export async function sendClientMessageAction(form: FormData): Promise<void> {
  const me = await getCurrentUser();
  if (!me || !isStaffAdmin(me)) throw new Error("not allowed");
  const id = String(form.get("userId") || "").slice(0, 64);
  const title = String(form.get("title") || "").replace(/\s+/g, " ").trim().slice(0, 160);
  const body = String(form.get("body") || "").replace(/\u0000/g, "").trim().slice(0, 4000);
  const email = form.get("email") === "on";
  const user = id ? await getUserById(id) : undefined;
  if (!user || !title || !body) redirect(`/admin/clientes/${encodeURIComponent(id)}?msg=falta#mensaje`);
  const ok = await notifyUser(user.id, { kind: "message", title, body, fromSevrii: true, email, link: "/dashboard?view=notices" });
  if (ok) await addAdminEvent({ kind: "system", title: `Mensaje enviado a ${user.email}`, body: `${title}\n${body}`, userId: user.id, link: `/admin/clientes/${user.id}` }).catch(() => {});
  redirect(`/admin/clientes/${encodeURIComponent(user.id)}?msg=${ok ? (email && emailReady() ? "enviado-correo" : "enviado") : "error"}#mensaje`);
}

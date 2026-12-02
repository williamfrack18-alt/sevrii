"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { allow } from "@/lib/guard";
import { createCode, getClient, MCP_SCOPE, redirectAllowed } from "@/lib/oauth";

// The owner said yes on the consent page: a one-time code for that AI app,
// sent back to the address it registered.
export async function approveOAuthAction(form: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const clientId = String(form.get("client_id") || "");
  const redirectUri = String(form.get("redirect_uri") || "");
  const challenge = String(form.get("code_challenge") || "");
  const state = String(form.get("state") || "").slice(0, 500);
  const client = await getClient(clientId);
  if (!client || !redirectAllowed(client, redirectUri) || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) redirect("/oauth/authorize?error=invalid");
  if (!(await allow(`oauth:approve:${user.id}`, 30, 60 * 60))) redirect("/oauth/authorize?error=rate");
  const code = await createCode({ clientId, userId: user.id, redirectUri, codeChallenge: challenge, scope: MCP_SCOPE });
  const back = new URL(redirectUri);
  back.searchParams.set("code", code);
  if (state) back.searchParams.set("state", state);
  redirect(back.toString());
}

// The owner said no: the app is told, nothing is shared.
export async function denyOAuthAction(form: FormData): Promise<void> {
  const clientId = String(form.get("client_id") || "");
  const redirectUri = String(form.get("redirect_uri") || "");
  const state = String(form.get("state") || "").slice(0, 500);
  const client = await getClient(clientId);
  if (!client || !redirectAllowed(client, redirectUri)) redirect("/dashboard");
  const back = new URL(redirectUri);
  back.searchParams.set("error", "access_denied");
  if (state) back.searchParams.set("state", state);
  redirect(back.toString());
}

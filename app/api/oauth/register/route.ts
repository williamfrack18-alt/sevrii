import { NextResponse } from "next/server";
import { allow, clientIp } from "@/lib/guard";
import { registerClient, validRedirectUri } from "@/lib/oauth";

// RFC 7591 Dynamic Client Registration: an AI app registers itself (public
// client, no secret) with the redirect URIs it will use.
export const dynamic = "force-dynamic";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const bad = (description: string) => NextResponse.json({ error: "invalid_client_metadata", error_description: description }, { status: 400, headers: cors });

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: cors });
}

export async function POST(req: Request) {
  if (!(await allow(`oauth:register:${await clientIp()}`, 30, 60 * 60))) return NextResponse.json({ error: "slow_down" }, { status: 429, headers: cors });
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return bad("JSON body required");
  }
  const raw = Array.isArray(body.redirect_uris) ? body.redirect_uris.slice(0, 10) : [];
  const uris = raw.map(validRedirectUri);
  if (!uris.length || uris.some((u) => !u)) return bad("redirect_uris must be https (or loopback http) URLs");
  const method = body.token_endpoint_auth_method ?? "none";
  if (method !== "none") return bad("only public clients (token_endpoint_auth_method=none) are supported");
  const client = await registerClient(typeof body.client_name === "string" ? body.client_name : "", uris as string[]);
  return NextResponse.json(
    {
      client_id: client.id,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: client.name,
      redirect_uris: client.redirectUris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
    { status: 201, headers: cors }
  );
}

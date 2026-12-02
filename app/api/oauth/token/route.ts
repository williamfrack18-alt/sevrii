import { NextResponse } from "next/server";
import { allow, clientIp } from "@/lib/guard";
import { exchangeCode, refreshTokens } from "@/lib/oauth";

// OAuth token endpoint: authorization_code (with PKCE) and refresh_token.
export const dynamic = "force-dynamic";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const err = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { ...cors, "Cache-Control": "no-store" } });

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: cors });
}

export async function POST(req: Request) {
  if (!(await allow(`oauth:token:${await clientIp()}`, 120, 60 * 60))) return err("slow_down", 429);
  let form: URLSearchParams;
  try {
    const type = req.headers.get("content-type") || "";
    form = type.includes("application/json") ? new URLSearchParams((await req.json()) as Record<string, string>) : new URLSearchParams(await req.text());
  } catch {
    return err("invalid_request");
  }
  const grant = form.get("grant_type");
  const clientId = form.get("client_id") || "";
  let pair = null;
  if (grant === "authorization_code") {
    const code = form.get("code") || "";
    const redirectUri = form.get("redirect_uri") || "";
    const verifier = form.get("code_verifier") || "";
    if (!code || !redirectUri || !verifier || !clientId) return err("invalid_request");
    pair = await exchangeCode({ code, clientId, redirectUri, verifier });
  } else if (grant === "refresh_token") {
    const refreshToken = form.get("refresh_token") || "";
    if (!refreshToken) return err("invalid_request");
    pair = await refreshTokens({ refreshToken, clientId });
  } else {
    return err("unsupported_grant_type");
  }
  if (!pair) return err("invalid_grant");
  return NextResponse.json(pair, { headers: { ...cors, "Cache-Control": "no-store", Pragma: "no-cache" } });
}

import { NextResponse } from "next/server";
import { MCP_SCOPE, originOf } from "@/lib/oauth";

// RFC 8414: how AI apps (Claude, ChatGPT…) sign in to Sevrii for the MCP connector.
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const o = originOf(req);
  return NextResponse.json(
    {
      issuer: o,
      authorization_endpoint: `${o}/oauth/authorize`,
      token_endpoint: `${o}/api/oauth/token`,
      registration_endpoint: `${o}/api/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: [MCP_SCOPE, "offline_access"],
      service_documentation: `${o}/account#claude`,
    },
    { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" } }
  );
}

import { NextResponse } from "next/server";
import { MCP_SCOPE, originOf } from "@/lib/oauth";

// RFC 9728: the MCP server (sevrii.com/mcp) and who signs people in for it.
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const o = originOf(req);
  return NextResponse.json(
    {
      resource: `${o}/mcp`,
      authorization_servers: [o],
      scopes_supported: [MCP_SCOPE],
      bearer_methods_supported: ["header"],
      resource_name: "Sevrii",
    },
    { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" } }
  );
}

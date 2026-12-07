import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { isStartPath, startWith } from "@/lib/startPath";
import { listProjects } from "@/lib/db";
import { siteUrl } from "@/lib/billing";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// /empezar?path=existing|new|job|agent — see lib/startPath.ts.
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams.get("path");
  const user = await getCurrentUser().catch(() => null);
  // Sevrii Work has one profile per person: someone who already has it goes
  // straight into that space instead of creating another one.
  if (p === "job" && user && (await listProjects(user.id).catch(() => [])).some((x) => x.kind === "job")) {
    return NextResponse.redirect(`${siteUrl()}/espacios/ir?space=work`, 303);
  }
  return startWith(isStartPath(p) ? p : null, user);
}

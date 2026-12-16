import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { addReviewToken, dueReviewReminders, getBusinessById, markReviewReminder } from "@/lib/db";
import { emailReviewReminder } from "@/lib/notify";
import { emailReady } from "@/lib/email";

// Daily (vercel.json): reminds customers who paid inside Sevrii and haven't
// reviewed the business yet. Twice at most: ~3 days and ~10 days after paying.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true;
  const got = Buffer.from(req.headers.get("authorization") || "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ ok: false }, { status: 401 });
  if (!emailReady()) return NextResponse.json({ ok: true, skipped: "email off" });
  const started = Date.now();
  let sent = 0;
  // One email per customer and business per run.
  const done = new Set<string>();
  for (const r of await dueReviewReminders(200)) {
    if (Date.now() - started > 45_000) break;
    const key = `${r.customerId}:${r.businessId}`;
    if (done.has(key)) {
      await markReviewReminder(r.sessionId, r.reminders);
      continue;
    }
    if (!(await markReviewReminder(r.sessionId, r.reminders))) continue;
    done.add(key);
    const b = await getBusinessById(r.businessId);
    if (!b) continue;
    const token = randomBytes(32).toString("hex");
    await addReviewToken(r.sessionId, hashToken(token));
    if (await emailReviewReminder(b, r.email, r.name, token, r.reminders >= 1)) sent++;
  }
  return NextResponse.json({ ok: true, sent });
}

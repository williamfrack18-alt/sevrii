import "server-only";
import { neon } from "@neondatabase/serverless";
import { randomBytes } from "node:crypto";
import { ownsBlob } from "./site";

// Marketing with Claude: the owner's Claude writes the strategy and the video
// ideas (with the ad text for each one); the owner records the videos and
// uploads them in Marketing → Videos; when they set a budget, Sevrii runs the
// video as an ad from its own Meta account (lib/sevriiAds.ts).

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED || "";
const sql = neon(connectionString || "postgres://invalid@localhost/none");

export type MarketingPlan = {
  summary: string;
  idealCustomer: string;
  keyMessage: string;
  offerIdea: string;
  dailyUsd: number | null;
  days: number | null;
  budgetWhy: string;
  updatedAt: string;
};

export type AdVideo = {
  id: string;
  businessId: string;
  status: "idea" | "uploaded";
  kind: string; // e.g. "demo", "testimonio", "detrás de cámaras", "oferta", "pregunta frecuente"
  title: string;
  hook: string; // the first 3 seconds
  script: string;
  shots: string[];
  durationSec: number;
  headline: string; // ad text Claude wrote for this video
  primaryText: string;
  videoUrl: string;
  source: "claude" | "owner";
  createdAt: string;
  uploadedAt: string | null;
};

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS marketing_plans (
          "businessId" TEXT PRIMARY KEY,
          plan JSONB NOT NULL,
          "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
        )`;
      await sql`
        CREATE TABLE IF NOT EXISTS ad_videos (
          id TEXT PRIMARY KEY,
          "businessId" TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'idea',
          kind TEXT NOT NULL DEFAULT '',
          title TEXT NOT NULL,
          hook TEXT NOT NULL DEFAULT '',
          script TEXT NOT NULL DEFAULT '',
          shots JSONB NOT NULL DEFAULT '[]'::jsonb,
          "durationSec" INTEGER NOT NULL DEFAULT 15,
          headline TEXT NOT NULL DEFAULT '',
          "primaryText" TEXT NOT NULL DEFAULT '',
          "videoUrl" TEXT NOT NULL DEFAULT '',
          source TEXT NOT NULL DEFAULT 'claude',
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
          "uploadedAt" TIMESTAMPTZ
        )`;
      await sql`CREATE INDEX IF NOT EXISTS ad_videos_biz_idx ON ad_videos ("businessId", "createdAt")`;
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
function videoRow(r: Record<string, unknown>): AdVideo {
  return {
    id: String(r.id),
    businessId: String(r.businessId),
    status: r.status === "uploaded" ? "uploaded" : "idea",
    kind: String(r.kind ?? ""),
    title: String(r.title ?? ""),
    hook: String(r.hook ?? ""),
    script: String(r.script ?? ""),
    shots: Array.isArray(r.shots) ? (r.shots as string[]) : [],
    durationSec: Number(r.durationSec) || 15,
    headline: String(r.headline ?? ""),
    primaryText: String(r.primaryText ?? ""),
    videoUrl: String(r.videoUrl ?? ""),
    source: r.source === "owner" ? "owner" : "claude",
    createdAt: iso(r.createdAt) ?? "",
    uploadedAt: iso(r.uploadedAt),
  };
}

// ---------- Strategy ----------
export async function getMarketingPlan(businessId: string): Promise<MarketingPlan | null> {
  await ensure();
  const rows = (await sql`SELECT plan, "updatedAt" FROM marketing_plans WHERE "businessId" = ${businessId}`) as { plan: MarketingPlan; updatedAt: string }[];
  return rows[0] ? { ...rows[0].plan, updatedAt: iso(rows[0].updatedAt) ?? "" } : null;
}

export async function saveMarketingPlan(businessId: string, plan: Omit<MarketingPlan, "updatedAt">): Promise<void> {
  await ensure();
  await sql`
    INSERT INTO marketing_plans ("businessId", plan, "updatedAt") VALUES (${businessId}, ${JSON.stringify(plan)}::jsonb, now())
    ON CONFLICT ("businessId") DO UPDATE SET plan = EXCLUDED.plan, "updatedAt" = now()`;
}

// ---------- Videos ----------
export const MAX_OPEN_IDEAS = 12;

export async function listAdVideos(businessId: string): Promise<AdVideo[]> {
  await ensure();
  const rows = (await sql`SELECT * FROM ad_videos WHERE "businessId" = ${businessId} ORDER BY "createdAt" DESC LIMIT 60`) as Record<string, unknown>[];
  return rows.map(videoRow);
}

export async function getAdVideo(businessId: string, id: string): Promise<AdVideo | null> {
  if (!id || id.length > 40) return null;
  await ensure();
  const rows = (await sql`SELECT * FROM ad_videos WHERE id = ${id} AND "businessId" = ${businessId}`) as Record<string, unknown>[];
  return rows[0] ? videoRow(rows[0]) : null;
}

export async function countOpenIdeas(businessId: string): Promise<number> {
  await ensure();
  const rows = (await sql`SELECT COUNT(*)::int AS n FROM ad_videos WHERE "businessId" = ${businessId} AND status = 'idea'`) as { n: number }[];
  return Number(rows[0]?.n) || 0;
}

export async function addVideoIdea(businessId: string, v: Pick<AdVideo, "kind" | "title" | "hook" | "script" | "shots" | "durationSec" | "headline" | "primaryText">): Promise<AdVideo> {
  await ensure();
  const id = `vid_${randomBytes(8).toString("base64url")}`;
  const rows = (await sql`
    INSERT INTO ad_videos (id, "businessId", status, kind, title, hook, script, shots, "durationSec", headline, "primaryText", source)
    VALUES (${id}, ${businessId}, 'idea', ${v.kind}, ${v.title}, ${v.hook}, ${v.script}, ${JSON.stringify(v.shots)}::jsonb, ${v.durationSec}, ${v.headline}, ${v.primaryText}, 'claude')
    RETURNING *`) as Record<string, unknown>[];
  return videoRow(rows[0]);
}

// The owner uploaded the recorded video: for one of Claude's ideas, or a new one of their own.
export async function attachVideo(businessId: string, url: string, ideaId?: string, title?: string): Promise<AdVideo | null> {
  if (!ownsBlob(url, businessId) || !/\/video-/.test(url)) return null;
  await ensure();
  if (ideaId) {
    const rows = (await sql`
      UPDATE ad_videos SET "videoUrl" = ${url}, status = 'uploaded', "uploadedAt" = now()
      WHERE id = ${ideaId} AND "businessId" = ${businessId} RETURNING *`) as Record<string, unknown>[];
    return rows[0] ? videoRow(rows[0]) : null;
  }
  const id = `vid_${randomBytes(8).toString("base64url")}`;
  const rows = (await sql`
    INSERT INTO ad_videos (id, "businessId", status, title, "videoUrl", source, "uploadedAt")
    VALUES (${id}, ${businessId}, 'uploaded', ${(title || "Mi video").slice(0, 80)}, ${url}, 'owner', now())
    RETURNING *`) as Record<string, unknown>[];
  return videoRow(rows[0]);
}

export async function updateVideoAd(businessId: string, id: string, headline: string, primaryText: string): Promise<void> {
  await ensure();
  await sql`UPDATE ad_videos SET headline = ${headline}, "primaryText" = ${primaryText} WHERE id = ${id} AND "businessId" = ${businessId}`;
}

// Remove an idea, or take the uploaded video off (back to an idea if it came from Claude).
export async function removeAdVideo(businessId: string, id: string): Promise<void> {
  await ensure();
  const v = await getAdVideo(businessId, id);
  if (!v) return;
  if (v.status === "uploaded" && v.source === "claude") {
    await sql`UPDATE ad_videos SET status = 'idea', "videoUrl" = '', "uploadedAt" = NULL WHERE id = ${id} AND "businessId" = ${businessId}`;
  } else {
    await sql`DELETE FROM ad_videos WHERE id = ${id} AND "businessId" = ${businessId}`;
  }
}

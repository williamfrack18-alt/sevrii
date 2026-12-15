import { allow } from "@/lib/guard";
import { originOf, userForAccessToken } from "@/lib/oauth";
import { callTool, toolList } from "@/lib/mcpTools";
import { PLAYBOOKS, PLAYBOOK_NOTE, findPlaybook } from "@/lib/mcpPlaybooks";

// Sevrii's MCP server (Streamable HTTP, JSON responses): what Claude and other
// AI apps call after the owner connects Sevrii. Every call needs a Bearer
// access token from Sevrii's OAuth flow.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05", "2025-11-25"];
const LATEST = "2025-06-18";

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: unknown; params?: Record<string, unknown> };

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
};

function unauthorized(req: Request, error = "invalid_token") {
  const meta = `${originOf(req)}/.well-known/oauth-protected-resource/mcp`;
  return new Response(JSON.stringify({ error, error_description: "Connect your Sevrii account first." }), {
    status: 401,
    headers: { ...cors, "Content-Type": "application/json", "WWW-Authenticate": `Bearer resource_metadata="${meta}", error="${error}"` },
  });
}

const ok = (id: Rpc["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const fail = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function handle(msg: Rpc, userId: string): Promise<object | null> {
  if (!msg || typeof msg !== "object" || typeof msg.method !== "string") return fail(msg?.id, -32600, "Invalid request");
  const isNotification = msg.id === undefined || msg.id === null;
  const p = msg.params ?? {};
  switch (msg.method) {
    case "initialize": {
      const asked = typeof p.protocolVersion === "string" ? p.protocolVersion : "";
      return ok(msg.id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : LATEST,
        capabilities: { tools: { listChanged: false }, prompts: { listChanged: false } },
        serverInfo: { name: "Sevrii", title: "Sevrii", version: "1.0.0" },
        instructions:
          "Sevrii has two kinds of profile, and list_projects shows the type of each: a business (sells services and takes payments) and Sevrii Work (type \"job profile\"), for a person looking for a job. Sevrii Work IS for finding a job: Sevrii builds their professional profile (job title, skills, experience, education, expected pay), companies message them in the profile's chat and invite them to a video interview inside Sevrii, and marketing takes the profile to businesses that hire people like them. Never tell anyone that Sevrii isn't for finding a job and never send them to other job sites instead. A job profile has no Payments, payment links or offer: follow get_playbook perfil-empleo and get_next_step. If someone wants a job but the project is a business, tell them the work profile is created in Sevrii → Cambiar de perfil → Nuevo perfil → \"Busco empleo\" (one per person; a business doesn't turn into one) and that you'll build it with them once it exists. For a business, Sevrii runs the owner's page: the page itself, customer chats, packages and prices, statistics, payment links and marketing. Guide a new business owner in Sevrii's fixed order and never skip a step: build the page → Sevrii plan → publish → turn on Payments (the owner signs up with Stripe in Sevrii → Payments; you can't do it for them) → a payment link for each package (create_payment_link with the package's exact name and price, so each package shows a Pay button) → photos and video → marketing. Right after publishing, the next step is always Payments, never marketing: a page that can't charge loses the customers marketing brings. Call get_next_step at the start of a conversation and after each step, and tell the owner the next_step it gives in simple words. Sevrii has a step-by-step method for each job: before building or improving the page, starting marketing (e.g. the owner says \"empezar con marketing\"), writing video scripts, pricing an offer, researching customers or competitors, choosing a niche or market, or reviewing ads, call get_playbook with the matching topic and follow that guide. To build or improve the page: get_business_profile and get_page, ask the owner what you need (what they sell, prices, how they work, real offer), then set_page_top (fixed top, Sevrii's template: its content changes, never its layout; it creates the page once it has a title, a description and a package, even before photos), add_package/update_package/delete_package, and set_page_sections (standard sections below). Always recommend an offer: it's optional, but propose 1 or 2 real, concrete options and save only the one the owner accepts (or \"none\" if they decline). Below the fixed top the page is the owner's: with set_custom_sections create, in Sevrii's design, the sections the strategy calls for (who it's for, problem → solution in the customers' words, comparison with the alternatives, about the owner, guarantee, a mid-page call to action), propose them and save with the owner's OK. Business details (name, the page link sevrii.com/site/<link>, category, city, in person or online, WhatsApp, hours) go through update_business_info; a wrong or old photo is removed with remove_photo after the owner confirms. Photos and video are the first thing customers see, so always act as the owner's photo and video coach: call photo_video_plan and give them a short, concrete list of the photos to take and the short videos to record for their kind of work (what to show, angle, light, a simple script), then they upload them in Sevrii → Store; a photo of theirs that's already online can be added with add_photo_from_link. For marketing, call get_business_profile first and act as the owner's marketing advisor: agree the strategy and save it with save_marketing_strategy (with a recommended budget), then propose short videos the owner can record and save them with save_video_ideas. The owner records and uploads them in Sevrii → Marketing → Videos and sets the budget there, or asks you: then check the text with check_ad_text, show it and only with their OK call create_ad_campaign with the uploaded video_id (Sevrii runs it from its own Facebook/Instagram account after payment and review). The page chat has no automatic AI: when a customer writes, the owner gets an alert and either replies in Sevrii or asks you; then read the chat (list_conversations, read_conversation), draft a reply that answers, removes the objection and gives the next step, show it to the owner and send it with reply_to_conversation only with their OK. Use list_projects first if the owner has several businesses. Never send a message to a customer, change a price, order an ad or delete a business unless the owner asked for it; deleting a business (delete_business) is permanent, so confirm the exact business name with the owner first. Sevrii's rule: every customer pays only through the business's Sevrii payment links (create_payment_link, 5% all included); never suggest or write Zelle, Cash App, cash, bank transfers or direct payments (Sevrii blocks those messages and can suspend the account).",
      });
    }
    case "ping":
      return isNotification ? null : ok(msg.id, {});
    case "tools/list":
      return ok(msg.id, { tools: await toolList(userId) });
    case "tools/call": {
      const name = typeof p.name === "string" ? p.name : "";
      const args = (p.arguments && typeof p.arguments === "object" ? p.arguments : {}) as Record<string, unknown>;
      const r = await callTool(userId, name, args);
      return ok(msg.id, { content: [{ type: "text", text: r.text }], isError: r.isError });
    }
    case "resources/list":
      return ok(msg.id, { resources: [] });
    case "prompts/list":
      return ok(msg.id, {
        prompts: PLAYBOOKS.map((pb) => ({
          name: pb.name,
          title: pb.title,
          description: pb.description,
          arguments: [{ name: "detalles", description: "Opcional: tu negocio, servicio o lo que quieres lograr.", required: false }],
        })),
      });
    case "prompts/get": {
      const pb = findPlaybook(typeof p.name === "string" ? p.name : "");
      if (!pb) return fail(msg.id, -32602, "Unknown prompt");
      const a = (p.arguments && typeof p.arguments === "object" ? p.arguments : {}) as Record<string, unknown>;
      const extra = typeof a.detalles === "string" ? a.detalles.trim().slice(0, 2000) : "";
      const text = `${PLAYBOOK_NOTE}\n\nSigue esta guía de Sevrii con mi negocio, usando las herramientas de Sevrii.${extra ? `\n\nDetalles: ${extra}` : ""}\n\n${pb.body}`;
      return ok(msg.id, { description: pb.title, messages: [{ role: "user", content: { type: "text", text } }] });
    }
    default:
      if (msg.method.startsWith("notifications/") || isNotification) return null;
      return fail(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

export async function POST(req: Request) {
  const auth = req.headers.get("authorization") || "";
  const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (!token) return unauthorized(req, "invalid_request");
  const who = await userForAccessToken(token);
  if (!who) return unauthorized(req);
  if (!(await allow(`mcp:${who.userId}`, 600, 10 * 60))) {
    return Response.json(fail(null, -32000, "Too many requests. Wait a few minutes."), { status: 429, headers: cors });
  }

  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > 256 * 1024) return Response.json(fail(null, -32600, "Request too large"), { status: 413, headers: cors });
    body = JSON.parse(text);
  } catch {
    return Response.json(fail(null, -32700, "Parse error"), { status: 400, headers: cors });
  }

  if (Array.isArray(body)) {
    if (body.length === 0 || body.length > 20) return Response.json(fail(null, -32600, "Invalid batch"), { status: 400, headers: cors });
    const out = (await Promise.all(body.map((m) => handle(m as Rpc, who.userId)))).filter(Boolean);
    return out.length ? Response.json(out, { headers: cors }) : new Response(null, { status: 202, headers: cors });
  }
  const res = await handle(body as Rpc, who.userId);
  return res ? Response.json(res, { headers: cors }) : new Response(null, { status: 202, headers: cors });
}

// No server-to-client stream and no sessions: GET/DELETE aren't offered.
export async function GET(req: Request) {
  const auth = req.headers.get("authorization") || "";
  if (!auth) return unauthorized(req, "invalid_request");
  return new Response("Method Not Allowed", { status: 405, headers: { ...cors, Allow: "POST" } });
}

export async function DELETE() {
  return new Response("Method Not Allowed", { status: 405, headers: { ...cors, Allow: "POST" } });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors });
}

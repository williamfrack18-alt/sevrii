import { getClaude, logAiError, MODELS } from "./claude";
import {
  getBusinessById,
  listMarketplaceRows,
  listServices,
  setBusinessMarketCategory,
  setBusinessPublished,
  type BusinessRow,
  type ServiceRow,
} from "./db";
import { effectivePlan } from "./billing";
import { reachLabel, resolveReach, serves, type Visitor } from "./reach";
import { PLANS } from "./plans";

export { MARKET_CATEGORIES, MARKET_CATEGORY_EN, isMarketCategory, type MarketCategory } from "./marketCategories";
import { MARKET_CATEGORIES, isMarketCategory, type MarketCategory } from "./marketCategories";


// What each category covers, so the AI and the keyword fallback agree.
const GUIDE: Record<MarketCategory, string> = {
  "Finanzas y Crédito": "credit repair, loans, financing, taxes, bookkeeping, insurance",
  Mudanzas: "moving, hauling, junk removal, storage",
  "Hogar y Limpieza": "house cleaning, pest control, pool, pressure washing, home organizing, painting",
  "Belleza y Cuidado": "hair, barber, nails, makeup, lashes, spa, skincare, tattoo",
  Reparaciones: "handyman, HVAC, appliance repair, locksmith, general repairs",
  "Legal y Trámites": "immigration paperwork, notary, document preparation, legal services",
  Eventos: "event planning, DJ, decorations, party rentals, wedding services",
  Tecnología: "web design, IT support, phone or computer repair, software",
  "Salud y Bienestar": "nutrition, massage, therapy, yoga, health services",
  Educación: "tutoring, classes, courses, driving school",
  Automotriz: "auto repair, mechanic, car detailing, towing, tires, body shop",
  Mascotas: "dog grooming, pet sitting, dog walking, pet training",
  Fotografía: "photography, video, drone, editing",
  "Asesoría y Negocios": "business consulting, coaching, professional services",
  "Construcción y Remodelación": "construction, remodeling, roofing, flooring, drywall, kitchens and bathrooms",
  "Electricidad y Plomería": "electrician, plumbing, EV charger installation, water heaters",
  "Jardinería y Paisajismo": "landscaping, lawn care, gardening, tree service",
  "Transporte y Envíos": "delivery, courier, rides, shipping, freight",
  "Comida y Catering": "catering, private chef, meal prep, bakery, food",
  "Cuidado de Niños y Mayores": "babysitting, nanny, daycare, elderly care, home care",
  "Fitness y Deportes": "personal training, fitness, sports coaching, martial arts",
  "Diseño y Creatividad": "graphic design, logos, illustration, interior design, crafts",
  "Marketing y Redes Sociales": "marketing agency, social media management, ads, content creation",
  "Música y Entretenimiento": "music lessons, bands, musicians, entertainers, mariachi",
  "Bienes Raíces": "real estate agent, rentals, property management",
  "Viajes y Turismo": "travel agency, tours, travel planning",
  "Traducción e Idiomas": "translation, interpreting, language lessons",
  "Moda y Costura": "tailoring, sewing, alterations, fashion design",
  Seguridad: "security guards, cameras, alarms",
  "Otros servicios": "anything that fits no other category",
};

// Fallback when the AI isn't available. Text is lowercased without accents.
// Order matters (first match wins): the specific ones come before the broad
// ones, so "auto repair" or "phone repair" don't land in Reparaciones.
const KEYWORDS: [MarketCategory, RegExp][] = [
  ["Mascotas", /\b(pets?|dogs?|cats?|perros?|gatos?|mascotas?|canin[oa]s?|felin[oa]s?|grooming)\b/],
  ["Cuidado de Niños y Mayores", /\b(babysit\w*|nann(y|ies)|niner\w*|guarderias?|daycare|cuidado de (ninos|adultos|mayores|ancianos)|elderly|senior care|home care)\b/],
  ["Finanzas y Crédito", /\b(credito|credit|loans?|prestamos?|financ\w*|tax(es)?|impuestos?|contab\w*|bookkeep\w*|seguros?|insurance)\b/],
  ["Bienes Raíces", /\b(real estate|realtor|bienes raices|inmobiliari\w*|rentals?|alquiler\w*|property management)\b/],
  ["Legal y Trámites", /\b(inmigracion|immigration|notar\w*|tramites?|paperwork|legal|abogad\w*)\b/],
  ["Traducción e Idiomas", /\b(traduc\w*|translat\w*|interpret\w*|idiomas?|languages?)\b/],
  ["Marketing y Redes Sociales", /\b(marketing|redes sociales|social media|community manager|publicidad|ads|anuncios)\b/],
  ["Fotografía", /\b(foto\w*|photo\w*|video\w*|drones?|filmacion\w*)\b/],
  ["Mudanzas", /\b(mudanzas?|moving|movers?|hauling|junk|acarreos?)\b/],
  ["Transporte y Envíos", /\b(deliver\w*|envios?|courier|mensajeria|paqueteria|shipping|freight|transporte|rides?)\b/],
  ["Belleza y Cuidado", /\b(hair|barber\w*|unas|nails?|makeup|maquillaje|lash\w*|pestanas|spa|estetica|belleza|beauty|skin\w*|peluqueria|tattoo\w*|tatuaje\w*)\b/],
  ["Automotriz", /\b(autos?|cars?|carros?|coches?|mecanic\w*|mechanic\w*|detailing|towing|gruas?|llantas?|tires?)\b/],
  ["Tecnología", /\b(web design\w*|web develop\w*|websites?|diseno web|desarrollo web|paginas? web|sitios? web|software|it support|computer\w*|computador\w*|celulares?|cell ?phones?|smartphones?|laptops?|tablets?|phone repair|phone screens?|reparacion de (telefonos|moviles)|tecnologia|chatbots?|automatiza\w*|inteligencia artificial|shopify|ecommerce|apps?)\b/],
  ["Diseño y Creatividad", /\b(diseno|design\w*|logos?|ilustra\w*|illustrat\w*|interiorismo|manualidades|crafts?)\b/],
  ["Electricidad y Plomería", /\b(plumb\w*|plomer\w*|electric\w*|electricista|cargador\w*|chargers?|water heaters?|calentador\w*)\b/],
  ["Construcción y Remodelación", /\b(remodel\w*|construc\w*|roof\w*|techos?|drywall|pisos?|flooring|cocinas?|kitchens?|banos?|bathrooms?)\b/],
  ["Jardinería y Paisajismo", /\b(landscap\w*|jardin\w*|lawn|grama|cesped|arboles?|trees?|gardening|paisajismo)\b/],
  ["Reparaciones", /\b(hvac|aire acondicionado|handyman|reparacion\w*|repairs?|locksmith|cerrajer\w*|appliances?|electrodomesticos?)\b/],
  ["Hogar y Limpieza", /\b(clean\w*|limpieza|pest|plagas?|pools?|piscinas?|pressure|pintura|painting)\b/],
  ["Comida y Catering", /\b(catering|chef|comidas?|food|meal prep|reposteria|pasteles?|cakes?|bakery|panaderia)\b/],
  ["Eventos", /\b(events?|eventos?|bodas?|weddings?|dj|fiestas?|party|parties|decoracion\w*|quinceaneras?)\b/],
  ["Música y Entretenimiento", /\b(music\w*|musica|banda|band|mariachi\w*|cantante|singer|entreten\w*|entertain\w*|payasos?|clowns?)\b/],
  ["Fitness y Deportes", /\b(fitness|trainer|entrenador\w*|gym|gimnasio|deport\w*|sports?|boxeo|boxing|martial)\b/],
  ["Salud y Bienestar", /\b(nutri\w*|masajes?|massage|therap\w*|terapia\w*|yoga|salud|health)\b/],
  ["Viajes y Turismo", /\b(viajes?|travel\w*|tours?|turismo|tourism)\b/],
  ["Moda y Costura", /\b(costura|sewing|tailor\w*|sastre\w*|alteracion\w*|alterations?|moda|fashion)\b/],
  ["Seguridad", /\b(segurid\w*|security|guardias?|guards?|camaras?|cameras?|alarmas?|alarms?)\b/],
  ["Educación", /\b(tutor\w*|clases?|lessons?|cursos?|courses?|escuelas?|school)\b/],
  ["Asesoría y Negocios", /\b(consult\w*|asesor\w*|coach\w*|negocios?|business)\b/],
];

function describe(b: BusinessRow, services: ServiceRow[]): string {
  return [b.name, b.category, b.plan.service, b.site.headline, b.pitch, ...services.slice(0, 6).map((s) => s.name)]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 1200);
}

export function keywordCategory(text: string): MarketCategory {
  const t = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  for (const [cat, re] of KEYWORDS) if (re.test(t)) return cat;
  return "Otros servicios";
}

export async function classifyMarketCategory(b: BusinessRow, services: ServiceRow[]): Promise<MarketCategory> {
  const text = describe(b, services);
  const client = getClaude(20_000);
  if (client) {
    try {
      const res = await client.messages.create({
        model: MODELS.guard,
        max_tokens: 200,
        output_config: {
          format: {
            type: "json_schema",
            schema: {
              type: "object",
              properties: { category: { type: "string", enum: [...MARKET_CATEGORIES] } },
              required: ["category"],
              additionalProperties: false,
            },
          },
        },
        system: `Pick the ONE marketplace category that best fits this US service business, so customers browsing that category find it. Categories and what they cover:\n${MARKET_CATEGORIES.map((c) => `- ${c}: ${GUIDE[c]}`).join("\n")}`,
        messages: [{ role: "user", content: text }],
      } as never);
      const raw = (res as { content: { type: string; text?: string }[] }).content.find((c) => c.type === "text")?.text ?? "";
      const cat = (JSON.parse(raw) as { category?: unknown }).category;
      if (isMarketCategory(cat)) return cat;
    } catch (err) {
      logAiError("market-category", err);
    }
  }
  return keywordCategory(text);
}

// Publish or unpublish a page. Publishing also places it in the marketplace.
export async function publishBusiness(businessId: string, publish: boolean): Promise<BusinessRow> {
  await setBusinessPublished(businessId, publish);
  if (publish) {
    const b = (await getBusinessById(businessId))!;
    // The owner's own choice (Store → Editar) is never replaced.
    if (!isMarketCategory(b.marketCategory)) {
      const category = await classifyMarketCategory(b, await listServices(businessId));
      await setBusinessMarketCategory(businessId, category);
    }
  }
  return (await getBusinessById(businessId))!;
}

// ---------- What the marketplace shows ----------
export type MarketListing = {
  slug: string;
  name: string;
  title: string; // the main service or the page headline
  category: MarketCategory;
  location: string;
  price: string;
  logoUrl: string;
  coverUrl: string;
  spanish: boolean;
  // Where they work and whether they can serve this visitor.
  reach: "local" | "remote" | "unknown";
  reachText: string;
  miles: number | null;
  serves: boolean;
  // A service agent (AI) that works in its page chat, and its reviews.
  agent: boolean;
  rating: number | null;
  reviews: number;
};

// The published pages change rarely; keep them a minute in memory.
const caches: Record<"services" | "work", { at: number; rows: Awaited<ReturnType<typeof listMarketplaceRows>> } | null> = { services: null, work: null };

// "work": Sevrii Work, the job board (profiles of people looking for work).
export async function marketplaceListings(visitor: Visitor | null = null, lang: "es" | "en" = "es", board: "services" | "work" = "services"): Promise<MarketListing[]> {
  const cached = caches[board];
  const cache = !cached || Date.now() - cached.at > 60_000 ? (caches[board] = { at: Date.now(), rows: await listMarketplaceRows(2000, board === "work") }) : cached;
  const rows = cache.rows;
  const out: MarketListing[] = [];
  const saves: Promise<void>[] = [];
  for (const r of rows) {
    // Only owners whose plan still includes publishing (cancelled plans drop out).
    if (!PLANS[effectivePlan({ email: r.email, plan: r.plan ?? undefined, planStatus: r.planStatus ?? undefined, googleSub: r.googleSub, emailVerifiedAt: r.emailVerifiedAt, planRenewsAt: r.planRenewsAt, suspendedAt: r.suspendedAt })].limits.canPublish) continue;
    let category = r.marketCategory;
    if (!isMarketCategory(category)) {
      // Pages published before the marketplace existed: place them once by keywords.
      // Kept on the cached row so the next requests don't redo it; saved in the background.
      category = keywordCategory([r.name, r.category, r.site.headline, r.serviceName].filter(Boolean).join(" "));
      r.marketCategory = category;
      saves.push(setBusinessMarketCategory(r.id, category));
    }
    const site = r.site;
    const reach = resolveReach(site, r.city, r.profile);
    // Online services and agents serve from anywhere: they always show.
    const fit = reach.mode === "remote" ? { ok: true, miles: null } : serves(reach, visitor);
    out.push({
      slug: r.slug,
      name: r.name,
      title: ((r.agentOn ? site.headline : "") || r.serviceName || site.headline || r.name).slice(0, 90),
      category: category as MarketCategory,
      location: (site.serviceArea || r.city || "").slice(0, 60),
      // "Desde": the cheapest real price (an agent's cheapest access, else the cheapest service).
      price: cheapestPrice(r) || (r.servicePrice || "").slice(0, 30),
      logoUrl: site.logoUrl || "",
      coverUrl: site.coverUrl || site.gallery[0] || "",
      spanish: site.spanish,
      reach: reach.mode,
      reachText: reachLabel(reach, lang),
      miles: fit.miles,
      serves: fit.ok,
      agent: Boolean(r.agentOn),
      rating: r.reviews > 0 && r.rating !== null ? Math.round(Number(r.rating) * 10) / 10 : null,
      reviews: Number(r.reviews) || 0,
    });
  }
  if (saves.length) void Promise.allSettled(saves);
  // Closest local services first, then online ones, then the rest.
  const rank = (l: MarketListing) => (l.serves ? (l.reach === "local" ? 0 : 1) : 2);
  return out.sort((a, b) => rank(a) - rank(b) || (a.miles ?? 9999) - (b.miles ?? 9999));
}

// "$25" from the cheapest price the page really sells.
function cheapestPrice(r: { agentOn: boolean; agentOffers: unknown; servicePrices: string[] | null }): string {
  const cents: number[] = [];
  if (r.agentOn && Array.isArray(r.agentOffers))
    for (const o of r.agentOffers) {
      const c = Number((o as { priceCents?: unknown })?.priceCents);
      if (Number.isFinite(c) && c > 0) cents.push(c);
    }
  if (!cents.length)
    for (const p of r.servicePrices ?? []) {
      const m = /\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?)/.exec(p || "");
      if (m) cents.push(Math.round(Number(m[1].replace(/,/g, "")) * 100));
    }
  if (!cents.length) return "";
  const min = Math.min(...cents) / 100;
  return `$${Number.isInteger(min) ? min : min.toFixed(2)}`;
}

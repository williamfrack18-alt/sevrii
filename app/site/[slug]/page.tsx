import { createHash } from "node:crypto";
import { completeFrom } from "@/lib/planToStore";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { headers } from "next/headers";
import { after } from "next/server";
import { cache, Fragment } from "react";
import { getBusinessBySlug, getUserById, redirectedSlug, listServices, listPaymentLinks, incrementPageViews, recordPageView, listBusinessReviews, addCampaignEvent, campaignBelongs, listAgentReviews, type BusinessRow, type VisitPlace } from "@/lib/db";
import { cleanCampaignId } from "@/lib/campaignLink";
import { limitsFor } from "@/lib/billing";
import { getCurrentUser } from "@/lib/session";
import { currentCustomer } from "@/lib/customers";
import { cartCount } from "@/lib/customerAccount";
import { PAY_INSIDE } from "@/lib/payInside";
import { previewOk } from "@/lib/preview";
import { allow, clientIp } from "@/lib/guard";
import { JOB_SITE_TEXT, STORE_TEXT } from "@/lib/storeI18n";
import { reachLabel, resolveReach } from "@/lib/reach";
import { activeOffer, isPlaceholderName, PAGE_DESIGNS, sectionOrder, storeTheme, type CustomSection, type PageDesign, type PageSection, type TopPart } from "@/lib/site";
import { getLang } from "@/lib/lang";
import type { EditField } from "@/app/siteEditActions";
import { ChatIcon, ChatLink, VideoLink, Countdown, Gallery, PriceCarousel, ReadMore, ScrollRow, UntilOfferEnds, type MediaItem } from "./StoreParts";
import ChatWidget from "./ChatWidget";
import { ChatJump } from "./ChatWidget";
import { CustomTools, Ed, EditBar, SectionTools } from "./EditBits";
import AccountMenu from "./AccountMenu";
import HeaderNet from "./HeaderNet";
import { googleReady } from "@/lib/google";
import AgentPage from "./AgentPage";
import AffRef from "./AffRef";
import OwnerBack from "./OwnerBack";
import MetaPixel from "./MetaPixel";
import PageTracking from "./PageTracking";
import { chatAgentFor } from "./agentChat";
import "./store.css";

// A page is public only while it's published AND its owner's plan includes publishing
// (if the subscription ends, the page goes offline until they subscribe again).
// Metadata and the page share these lookups (one query each per request).
const businessBySlug = cache((slug: string) => getBusinessBySlug(slug));

// A new project is called "Proyecto nuevo" until the owner gives its real
// name: customers never read that; the page shows what it sells instead.
const capFirst = (x: string) => x.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
function shownName(b: BusinessRow): string {
  if (!isPlaceholderName(b.name)) return b.name;
  const title = [b.plan.service, b.category, b.plan.profile.mainService].map((x) => (x || "").trim().replace(/[.?!]+$/, "")).find((x) => x && x.length <= 60);
  return title ? capFirst(title) : b.name;
}
const ownerById = cache((id: string) => getUserById(id));

async function isLive(b: BusinessRow): Promise<boolean> {
  if (!b.published) return false;
  const owner = await ownerById(b.userId);
  return Boolean(owner && limitsFor(owner).canPublish);
}

const SITE_URL = "https://www.sevrii.com";

// Cut at a word boundary so titles/descriptions stay within search limits.
function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s·,.;:-]+$/, "")}…`;
}

// Plain dollar amount ("$1,200", "$120.50", "$99/hr") → number. Anything else
// ("$1.5k", "$2M", "$80.000") → null, so we never show a wrong "From $X".
function plainDollars(price: string): number | null {
  const m = /\$\s?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?)(?![\w.,])/.exec(price);
  return m ? Number(m[1].replace(/,/g, "")) : null;
}
// The letters stuck to the "$" ("CA$25" → "CA", "US$40" → "US", "$40" → ""),
// so "From …" keeps the owner's currency.
function dollarPrefix(price: string): string {
  return /([A-Za-z]{0,3})\$/.exec(price)?.[1].toUpperCase() ?? "";
}

// Every page is white with Sevrii's green (the fixed template), whatever
// accent color an older page had.
const SEVRII_GREEN = "#15803D";
const OWNER_PIXEL = false;

// A service agent can work on the official pages during a chat request.
export const maxDuration = 300;

const BOT_UA = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|slack|discord|telegram|preview|vercel|lighthouse|headless/i;

// "Sofá de 3 puestos: limpieza…; Seccional: limpieza…" → named items, when
// every part is "name: what it includes" (2 to 6 parts); anything else → null.
function menuItems(pitch: string): { name: string; text: string }[] | null {
  const parts = (pitch || "").split(/\s*;\s*/).map((x) => x.trim().replace(/[.;]+$/, "")).filter(Boolean);
  if (parts.length < 2 || parts.length > 6) return null;
  const items = parts.map((x) => /^([^:]{2,50}):\s*(.{3,})$/.exec(x));
  if (items.some((m) => !m)) return null;
  return items.map((m) => ({ name: `${m![1].trim()}:`, text: `${m![2].trim()}.` }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const found = await businessBySlug(slug);
  if (!found || !(await isLive(found))) return { title: "Sevrii", robots: { index: false } };
  const business = { ...found, name: shownName(found) };
  const site = business.site;
  const where = site.serviceArea || business.city || "";
  // The full title (no "…"): the page's headline as written, or its category.
  const headline = completeFrom(site.headline, business.plan);
  const category = completeFrom(business.category, business.plan);
  const title = `${business.name}${headline ? ` · ${headline}` : category ? ` · ${category}` : ""}`;
  const fallback = [business.category, where].filter(Boolean).join(site.lang === "en" ? " in " : " en ");
  const description = clip(business.pitch.trim() || (fallback ? `${business.name} · ${fallback}` : business.name), 300);
  const image = site.coverUrl || site.gallery[0] || site.logoUrl || undefined;
  return {
    title,
    description,
    alternates: { canonical: `${SITE_URL}/site/${business.slug}` },
    openGraph: { title, description, images: image ? [image] : undefined, type: "website", url: `${SITE_URL}/site/${business.slug}`, locale: site.lang === "en" ? "en_US" : "es_US" },
    twitter: { card: image ? "summary_large_image" : "summary", title, description },
  };
}

export default async function PublicBusinessPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const rawC = sp.c;
  const found = await businessBySlug(slug);
  if (!found) {
    // The owner changed the page's link: the old one keeps working.
    const moved = await redirectedSlug(slug);
    if (moved) {
      const qs = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : v === undefined ? [] : [[k, v]]))).toString();
      permanentRedirect(`/site/${moved.slug}${qs ? `?${qs}` : ""}`);
    }
    notFound();
  }
  // Still "Proyecto nuevo": the page shows what it sells, never that name.
  const unnamed = isPlaceholderName(found.name);
  const business: BusinessRow = unnamed ? { ...found, name: shownName(found) } : found;

  const [viewer, live, shopper] = await Promise.all([getCurrentUser().catch(() => null), isLive(business), currentCustomer()]);
  const isOwner = viewer?.id === business.userId;
  // The customer's own account (signed in to pay): their name and cart up top.
  const inCart = shopper ? await cartCount(shopper.id).catch(() => 0) : 0;
  // A draft can be shown with the owner's signed preview link (?vista=…).
  const preview = !live && !isOwner && previewOk(business.id, typeof sp.vista === "string" ? sp.vista : null);
  if (!live && !isOwner && !preview) notFound();

  const site = business.site;
  // Empleo pages speak to employers (their own labels on the same layout).
  const t = site.kind === "job" ? { ...STORE_TEXT[site.lang].site, ...JOB_SITE_TEXT[site.lang] } : STORE_TEXT[site.lang].site;
  // The owner can open their own page in edit mode (?editar=1): texts change in
  // place, sections move or hide, and the design is picked. Visitors never see it.
  const editing = isOwner && sp.editar === "1";
  // The template gallery in the Store shows the owner their own page in each
  // design (?diseno=…) before they pick one: complete, nothing saved.
  const designParam = typeof sp.diseno === "string" ? sp.diseno : "";
  // (Only "classic" exists now; an old gallery link still shows the page as is.)
  const trying = isOwner && !editing && (PAGE_DESIGNS as readonly string[]).includes(designParam);
  const ui = editing || (isOwner && !live) ? await getLang() : "es";
  // Payment links the owner turned on (only when their Stripe account can take payments).
  const [services, allPayLinks, reviews] = await Promise.all([
    listServices(business.id),
    business.payStatus === "ready" ? listPaymentLinks(business.id) : Promise.resolve([]),
    // Verified reviews (only customers who paid): nothing shows until the first one.
    listBusinessReviews(business.id, 12).catch(() => ({ list: [], avg: null, count: 0 })),
  ]);
  const payLinks = preview ? [] : allPayLinks.filter((l) => l.active).slice(0, 6);
  const payText =
    site.lang === "en"
      ? { eyebrow: "Pay online", title: "Book and pay here", button: "Pay" }
      : { eyebrow: "Paga en línea", title: "Reserva y paga aquí", button: "Pagar" };
  // A campaign tracking link (?c=<campaignId>): only a campaign of this business counts.
  const campaignParam = cleanCampaignId(Array.isArray(rawC) ? rawC[0] : rawC);
  const campaign = campaignParam && (await campaignBelongs(business.id, campaignParam).catch(() => false)) ? campaignParam : "";
  const usd = (c: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(c / 100);

  // Count real visitors only: not the owner, not link-preview bots, once per IP per hour.
  if (!isOwner && live) {
    try {
      const h = await headers();
      const ua = h.get("user-agent") || "";
      const ip = await clientIp();
      // The hosting's coarse location of the visit (for the map on Inicio).
      const latRaw = h.get("x-vercel-ip-latitude");
      const lngRaw = h.get("x-vercel-ip-longitude");
      let city = "";
      try {
        city = decodeURIComponent(h.get("x-vercel-ip-city") || "");
      } catch {}
      const place: VisitPlace | null =
        latRaw && lngRaw && Number.isFinite(Number(latRaw)) && Number.isFinite(Number(lngRaw))
          ? { lat: Number(latRaw), lng: Number(lngRaw), country: (h.get("x-vercel-ip-country") || "").toUpperCase(), city }
          : null;
      // Counted after the page is sent, so the visitor never waits for it.
      if (!BOT_UA.test(ua)) {
        const id = business.id;
        after(async () => {
          if (await allow(`view:${ip}:${id}`, 1, 60 * 60)) await incrementPageViews(id);
          // The page's daily numbers: every visit (up to 30 an hour per IP)
          // and distinct visitors by a one-way hash of IP + browser + day.
          if (await allow(`pview:${ip}:${id}`, 30, 60 * 60)) {
            const visitor = createHash("sha256").update(`${id}|${new Date().toISOString().slice(0, 10)}|${ip}|${ua}`).digest("hex").slice(0, 32);
            await recordPageView(id, visitor, place);
          }
        });
        if (campaign) {
          after(async () => {
            if (await allow(`cview:${ip}:${campaign}`, 1, 60 * 60)) await addCampaignEvent(id, campaign, "view");
          });
        }
      }
    } catch {
      // Never let analytics failures break the visitor's page.
    }
  }

  const offer = activeOffer(site);
  // Where they work: their own words first, else the service area they set.
  // The page chat is the owner's service agent when it's switched on.
  const sa = business.serviceAgent;
  const chatAgent = chatAgentFor(business);
  // A service agent gets its own page: the chat is the product.
  const affRef = business.affiliate.enabled ? <AffRef businessId={business.id} slug={business.slug} /> : null;
  // Real visitors of a live page: "Pedir" taps are counted and, if the owner
  // added their Meta pixel, it measures the visit (never the owner's own views).
  const visitor = live && !isOwner;
  // The owners' own Meta pixel is off (Sevrii runs the marketing outside the page).
  const pixel = OWNER_PIXEL && visitor && site.metaPixelId ? <MetaPixel id={site.metaPixelId} /> : null;
  if (business.plan.mode === "agent" || sa.name)
    return (
      <>
        {affRef}
        {pixel}
        <AgentPage business={business} live={live} preview={preview} campaign={campaign} chatAgent={chatAgent} reviews={await listAgentReviews(business.id, 9).catch(() => ({ list: [], avg: null, count: 0 }))} />
      </>
    );

  const reach = resolveReach(site, business.city, business.plan.profile);
  // Outside the US the place finder and its labels ("todo EE. UU.", "millas",
  // a US city with the same name) don't apply: the page says what the owner said.
  const country = business.plan.profile.country;
  const abroad = Boolean(country) && country !== "US";
  const area = site.serviceArea || (abroad ? "" : reachLabel(reach, site.lang)) || business.city || "";
  // The header shows the short place ("Brooklyn, NY", "Bogotá, Colombia"); an
  // online service shows where it serves.
  const headerPlace = reach.mode === "remote" || site.reachMode === "remote" ? area : business.city || area;
  const mainTitle = completeFrom(site.headline, business.plan) || completeFrom(business.category, business.plan) || business.name;
  const images = [site.coverUrl, ...site.gallery].filter(Boolean);
  const ordered = [...services].sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  // One service only: the page focuses on it (no options to pick, one big card).
  const single = ordered.length === 1;

  // A service with an active payment link of the same name gets "Book and pay".
  const norm = (x: string) => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const payFor = (name: string) => {
    const n = norm(name);
    // The exact name first, so a package never picks up its discounted welcome-offer link.
    return n ? payLinks.find((l) => norm(l.title) === n) ?? payLinks.find((l) => norm(l.title).includes(n)) : undefined;
  };

  // Gallery: the owner's video first, then their photos, then a card per
  // package with its price (so the gallery is never empty or bare).
  const media: MediaItem[] = [];
  if (site.videoUrl) media.push({ kind: "video", src: site.videoUrl, poster: site.coverUrl, label: t.videoLabel(business.name) });
  for (const src of images) media.push({ kind: "photo", src });
  // Price/offer cards fill the gallery only while there are no real photos or
  // video (or when the owner asks for them); the owner can turn them off.
  const cards = site.galleryCards === "on" || (site.galleryCards === "auto" && media.length === 0);
  if (cards && offer) media.push({ kind: "slide", tone: "offer", kicker: t.offerKicker, title: offer.label, price: offer.newPrice, text: business.name });
  if (cards) for (const sv of ordered.slice(0, 4)) {
    media.push({ kind: "slide", tone: "service", kicker: sv.featured ? sv.tag || t.featured : t.packageKicker, title: sv.name, price: sv.price || t.priceOnRequest, text: sv.description || "" });
  }
  // Sections the owner chose to hide (in edit mode they stay, dimmed, so they can bring them back).
  const on = (k: PageSection) => editing || trying || !site.hidden.includes(k);
  // The first screen is Sevrii's fixed template, the same for every page (like
  // a product page on Amazon or Shopify): photos, title, description, offer,
  // packages with prices, the chat and the reviews. The owner changes what's
  // in it (photos, texts, prices, offer), never its layout: nothing there hides
  // or moves, and there's one design. Sections below it are the owner's to edit.
  const onTop = (_k: TopPart) => true;
  const ghostTop = (_k: TopPart) => false;
  const topTools = (_k: TopPart): React.ReactNode => null;
  const design: PageDesign = "classic";
  const blankHint = false;
  // A text of the page: plain for visitors, editable in place in edit mode.
  const edit = (field: EditField, value: string, o: { index?: number; sub?: string; id?: string; multiline?: boolean; ph?: string } = {}): React.ReactNode =>
    editing ? <Ed slug={business.slug} field={field} value={value} {...o} /> : value;

  // Lowest price shown as "From $X": only with several services and only when
  // every dollar price is a plain amount (else it could be wrong).
  const dollarPrices = ordered.map((x) => x.price || "").filter((p) => p.includes("$"));
  const nums = dollarPrices.map(plainDollars);
  // One currency only ("CA$" and "$" mixed would make the lowest one wrong).
  const prefixes = [...new Set(dollarPrices.map(dollarPrefix))];
  const cur$ = `${prefixes[0] ?? ""}$`;
  const fromPrice = !single && nums.length > 0 && prefixes.length === 1 && nums.every((n) => n !== null) ? Math.min(...(nums as number[])) : null;
  const money = (n: number) => `${cur$}${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  // The price, big, like a product page: the offer's price with its "-X %" in
  // red and the old one crossed out; else "From $X" or the only package's price.
  const offOld = offer?.oldPrice ? plainDollars(offer.oldPrice) : null;
  const offNew = offer?.newPrice ? plainDollars(offer.newPrice) : null;
  const pctOff = offOld && offNew && offNew < offOld ? Math.round((1 - offNew / offOld) * 100) : null;
  const bigPrice = offer?.newPrice || (fromPrice !== null ? money(fromPrice) : single && ordered[0]?.price ? ordered[0].price : "");
  // "Ends tomorrow" in red when the offer ends within 3 days.
  // Whole days left (less than a day = today, one more day = tomorrow).
  const endsIn = offer?.endsAt ? Math.floor((Date.parse(offer.endsAt) - Date.now()) / 86_400_000) : null;
  const endsLabel =
    endsIn === null || endsIn > 3 || endsIn < 0
      ? ""
      : site.lang === "en"
        ? endsIn <= 0 ? "Ends today" : endsIn === 1 ? "Ends tomorrow" : `Ends in ${endsIn} days`
        : endsIn <= 0 ? "Finaliza hoy" : endsIn === 1 ? "Finaliza mañana" : `Finaliza en ${endsIn} días`;
  // Payment links that don't belong to a listed service get their own section.
  // Links that aren't a package show only when the owner chose to (the rest are
  // private: quotes, tests, one-off charges sent by the owner).
  const extraPayLinks = payLinks.filter((l) => l.onPage && !ordered.some((sv) => payFor(sv.name)?.id === l.id));

  // The language badge says what the owner told the Brain: Spanish only, or both.
  const profile = business.plan?.profile;
  const langsSaid = site.langs || profile?.languages || "";
  const langBadge = langsSaid === "both" ? t.bilingual : t.spanish;
  // "Years in business" are the years on their own (an older page may hold their
  // whole experience there: the Brain's own-business years win).
  const yearsInBusiness =
    profile && profile.yearsOwnBusiness !== null && profile.yearsOwnBusiness !== undefined && site.yearsInBusiness === profile.yearsExperience
      ? profile.yearsOwnBusiness || null
      : site.yearsInBusiness;

  // Trust bar: only things the owner declared.
  const trust: { icon: string; text: string }[] = [];
  if (site.licenseNumber) trust.push({ icon: "✓", text: `${t.license} #${site.licenseNumber}${site.licenseState ? ` (${site.licenseState})` : ""}` });
  if (site.insured) trust.push({ icon: "◇", text: t.insured });
  if (reviews.count > 0 && reviews.avg !== null)
    trust.unshift({ icon: "★", text: site.lang === "en" ? `${reviews.avg.toFixed(1)} · ${reviews.count} ${reviews.count === 1 ? "review" : "reviews"}` : `${reviews.avg.toFixed(1)} · ${reviews.count} ${reviews.count === 1 ? "reseña" : "reseñas"}` });
  if (yearsInBusiness) trust.push({ icon: "★", text: t.years(yearsInBusiness) });
  if (site.spanish) trust.push({ icon: "ñ", text: langBadge });
  if (reach.mode === "remote") {
    const online = abroad ? site.serviceArea || (site.lang === "en" ? "Online" : "En línea") : reachLabel(reach, site.lang);
    trust.push({ icon: "🌎", text: online });
  }
  for (const f of site.features) if (trust.length < 5) trust.push({ icon: "✓", text: f });

  const keyPoints = site.keyPoints.length > 0 ? site.keyPoints : site.highlights.map((h) => ({ title: "", text: h }));

  // Customers talk to the business only through the page chat.
  const hasChat = site.chat && !preview;
  // The chat greets with what the owner approved: the business, its service
  // and where it works (never a generic line when those are known).
  // What they want to sell more of (the Brain's focus) says it better than the
  // general trade ("restauración de cuero", not "arreglo de zapatos").
  const helloService = (business.plan.profile.focus || "").trim().replace(/[.?!]+$/, "").length > 0 && business.plan.profile.focus.trim().length <= 60
    ? business.plan.profile.focus.trim().replace(/[.?!]+$/, "")
    : [business.plan.profile.mainService, business.category]
        .map((x) => (x || "").trim().replace(/[.?!]+$/, ""))
        .filter((x) => x && x.length <= 60)
        .sort((a, b) => a.length - b.length)[0] || "";
  // An online service isn't "in Bogotá": the city only for in-person services.
  const helloCity = reach.mode === "remote" || site.reachMode === "remote" ? "" : site.baseCity || business.plan.profile.city || business.city || "";
  const lowerFirst = (x: string) => (/^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]/.test(x) ? `${x.charAt(0).toLowerCase()}${x.slice(1)}` : x);
  const isJobPage = site.kind === "job";
  const hello = isJobPage
    ? site.lang === "en"
      ? `Hi! 👋 Thanks for writing. I'm ${business.site.ownerName || business.name}${helloService ? `: ${lowerFirst(helloService)}` : ""}. Tell me about the job and I'll answer right here.`
      : `¡Hola! 👋 Gracias por escribir. Soy ${business.site.ownerName || business.name}${helloService ? `: ${lowerFirst(helloService)}` : ""}. Cuéntame del trabajo y te respondo aquí.`
    : helloService
    ? site.lang === "en"
      ? `Hi! 👋 Thanks for writing${unnamed ? "" : ` to ${business.name}`}: ${lowerFirst(helloService)}${helloCity && !helloService.toLowerCase().includes(helloCity.toLowerCase()) ? ` in ${helloCity}` : ""}. What do you need? We'll answer right here.`
      : `¡Hola! 👋 Gracias por escribir${unnamed ? "nos" : ` a ${business.name}`}: ${lowerFirst(helloService)}${helloCity && !helloService.toLowerCase().includes(helloCity.toLowerCase()) ? ` en ${helloCity}` : ""}. ¿Qué necesitas? Te respondemos aquí.`
    : undefined;
  const es = site.lang !== "en";
  const chatLong = isJobPage ? (es ? "Escríbeme ahora" : "Message me now") : es ? "Escríbenos ahora" : "Message us now";
  const chatShort = isJobPage ? (es ? "Contactarme" : "Contact me") : es ? "Pedir este servicio" : "Ask about this";
  const chatLink = (className: string, children: React.ReactNode, service?: string) => (
    <ChatLink service={service} className={className}>
      {children}
    </ChatLink>
  );

  // Structured data for search engines: only what the owner actually entered.
  const pageUrl = `${SITE_URL}/site/${business.slug}`;
  const ldImage = site.coverUrl || site.gallery[0] || site.logoUrl || "";
  const ld: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "ProfessionalService",
    name: business.name,
    url: pageUrl,
  };
  if (business.pitch.trim()) ld.description = business.pitch.trim().slice(0, 500);
  if (ldImage) ld.image = ldImage;
  if (site.logoUrl) ld.logo = site.logoUrl;
  if (area) ld.areaServed = area;
  if (fromPrice !== null) {
    const hi = Math.max(...(nums as number[]));
    ld.priceRange = hi > fromPrice ? `${money(fromPrice)}-${money(hi)}` : money(fromPrice);
  } else if (single && ordered[0].price && plainDollars(ordered[0].price) !== null) {
    ld.priceRange = `${dollarPrefix(ordered[0].price)}$${plainDollars(ordered[0].price)}`;
  }
  if (reviews.count > 0 && reviews.avg !== null) ld.aggregateRating = { "@type": "AggregateRating", ratingValue: reviews.avg, reviewCount: reviews.count };
  ld["@id"] = `${pageUrl}#business`;
  ld.inLanguage = site.lang === "en" ? "en" : "es";
  // What it sells, with the price only when it's a plain US-dollar amount.
  const catalog = ordered.slice(0, 20).map((sv) => {
    const offer: Record<string, unknown> = { "@type": "Offer", itemOffered: { "@type": "Service", name: sv.name, ...(sv.description?.trim() ? { description: sv.description.trim().slice(0, 300) } : {}) } };
    const n = sv.price ? plainDollars(sv.price) : null;
    if (n !== null && sv.price && dollarPrefix(sv.price) === "") {
      offer.price = String(n);
      offer.priceCurrency = "USD";
    }
    return offer;
  });
  if (catalog.length) ld.hasOfferCatalog = { "@type": "OfferCatalog", name: business.name, itemListElement: catalog };
  const ldJson = JSON.stringify(ld).replace(/</g, "\\u003c");

  // The sections under the first screen, each one a block the owner can move,
  // hide or show. `null` = nothing to show there (no content yet).
  const nodes: Partial<Record<PageSection, React.ReactNode>> = {
    trust:
      on("trust") && trust.length > 0 ? (
        <section className="trust">
          <div className="wrap">
            <div className="trust-grid">
              {trust.map((x) => (
                <div key={x.text} className="trust-item">
                  <div className="trust-icon">{x.icon}</div>
                  <span>{x.text}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null,

    offerBand:
      on("offerBand") && offer && hasChat ? (
        <UntilOfferEnds endsAt={offer.endsAt}>
          <section className="offer-band">
            <div className="wrap offer-row">
              <div>
                <span className="offer-kicker">
                  <span className="deal-dot" /> {t.offer}
                </span>
                <div className="offer-title">{offer.label}</div>
                {offer.endsAt && (
                  <div className="offer-ends">
                    {t.endsIn} <Countdown endsAt={offer.endsAt} />
                  </div>
                )}
              </div>
              {/* Opens the chat already asking about the offer, so the assistant applies it. */}
              {chatLink("btn light", `${t.offerCta} →`, offer.label)}
            </div>
          </section>
        </UntilOfferEnds>
      ) : null,

    services:
      on("services") && ordered.length > 0 ? (
        <section className="block services-block" id="servicios">
          <div className="wrap">
            <div className="section-head">
              <span className="eyebrow grad-text">{t.servicesEyebrow}</span>
              <h2>{single ? (site.lang === "en" ? "What you get" : "Lo que recibes") : t.servicesTitle}</h2>
            </div>
            <div className={`services-grid ${ordered.length === 2 ? "n2" : ""} ${ordered.length === 4 ? "n4" : ""} ${single ? "single" : ""}`}>
              {ordered.map((s, n) => {
                const pay = payFor(s.name);
                const img = images.length ? images[(n + 1) % images.length] : "";
                return (
                  <article key={s.id} className={`service-card ${s.featured ? "lead" : ""}`}>
                    <div className={`service-media ${img ? "" : "grad"}`} style={img ? { backgroundImage: `url("${img}")` } : undefined}>
                      {s.featured && !single && <span className="service-ribbon">★ {s.tag || t.featured}</span>}
                      <span className="service-price-chip">{editing ? edit("service", s.price || "", { id: s.id, sub: "price", ph: t.priceOnRequest }) : s.price || t.priceOnRequest}</span>
                    </div>
                    <div className="service-body">
                      <h3>{edit("service", s.name, { id: s.id, sub: "name" })}</h3>
                      {s.description && <p>{edit("service", s.description, { id: s.id, sub: "description", multiline: true })}</p>}
                      <div className="service-actions">
                        {pay && (
                          <a href={`/pay/${pay.id}`} className="btn pay">
                            💳 {payText.button}
                          </a>
                        )}
                        {hasChat && chatLink(`btn ${pay ? "ghost" : "chat"}`, <><ChatIcon /> {chatShort}</>, s.name)}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      ) : null,

    photos:
      on("photos") && images.length >= (isJobPage ? 2 : 3) ? (
        <section className="block wrap">
          <div className="section-head">
            <span className="eyebrow grad-text">{t.workEyebrow}</span>
            <h2>{t.workTitle}</h2>
          </div>
          <div className={`mosaic n${Math.min(images.length, 5)}`}>
            {images.slice(0, 5).map((src, n) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={src} src={src} alt={t.photoAlt(business.name)} loading="lazy" className={n === 0 ? "big" : undefined} />
            ))}
          </div>
        </section>
      ) : null,

    steps:
      on("steps") && site.steps.length > 0 ? (
        <section className="block steps-block">
          <div className="wrap">
            <div className="section-head">
              <span className="eyebrow grad-text">{t.howEyebrow}</span>
              <h2>{t.howTitle}</h2>
            </div>
            <div className={`process-grid ${site.steps.length === 4 ? "n4" : ""}`}>
              {site.steps.map((st, n) => (
                <div key={n} className="process-card">
                  <span className="process-num">{n + 1}</span>
                  {st.title ? <h3>{edit("step", st.title, { index: n, sub: "title" })}</h3> : null}
                  <p className={st.title ? undefined : "solo"}>{edit("step", st.text, { index: n, sub: "text", multiline: true })}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null,

    faq:
      on("faq") && site.faq.length > 0 ? (
        <section className="block wrap faq-split">
          <div className="section-head">
            <span className="eyebrow grad-text">{t.faqEyebrow}</span>
            <h2>{t.faqTitle}</h2>
            {hasChat && <p className="faq-more">{site.lang === "en" ? "Don't see your question? Write to me and I'll answer right here." : "¿No ves tu duda? Escríbeme y te respondo aquí mismo."}</p>}
          </div>
          <div className="faq-list">
            {site.faq.map((f, n) =>
              editing ? (
                // Open and plain while editing: a closed one can't be edited.
                <div key={n} className="faq-edit">
                  <strong>{edit("faq", f.q, { index: n, sub: "q" })}</strong>
                  <p>{edit("faq", f.a, { index: n, sub: "a", multiline: true })}</p>
                </div>
              ) : (
                <details key={n} open={n === 0}>
                  <summary>
                    {f.q} <span className="plus" aria-hidden>+</span>
                  </summary>
                  <p>{f.a}</p>
                </details>
              )
            )}
          </div>
        </section>
      ) : null,

    cta:
      hasChat && on("cta") ? (
        <section className="final-cta" style={site.coverUrl ? { ["--cta-img" as string]: `url("${site.coverUrl}")` } : undefined}>
          <div className="wrap">
            {offer && (
              <UntilOfferEnds endsAt={offer.endsAt}>
                <span className="final-offer">🎁 {offer.label}</span>
              </UntilOfferEnds>
            )}
            {/* A title an older version cut ("…?") is replaced by the plain one. */}
            <h2>{edit("ctaTitle", site.ctaTitle && !/…\??$/.test(site.ctaTitle.trim()) ? site.ctaTitle : t.ctaDefaultTitle)}</h2>
            <p>{edit("ctaText", site.ctaText || t.ctaDefaultText, { multiline: true })}</p>
            <div className="btns">
              {chatLink("btn light", <><ChatIcon /> {chatLong}</>)}
            </div>
            {(area || site.hours) && <div className="final-meta">{[area, site.hours].filter(Boolean).join(" · ")}</div>}
          </div>
        </section>
      ) : null,
  };
  // "Escríbeme o agendemos una videollamada": the two ways to talk before paying
  // (the chat, or a video call inside Sevrii). Service pages with the chat on.
  const talkNode =
    hasChat && !isJobPage ? (
      <section className="block wrap talk" id="hablemos">
        <div className="talk-head">
          <span className="eyebrow grad-text">{es ? "Hablemos" : "Let's talk"}</span>
          <h2>{es ? "Escríbeme o agendemos una videollamada" : "Message me or let's book a video call"}</h2>
          <p>{es ? "Resuelve tus dudas antes de pagar: por el chat te respondo aquí mismo, o nos vemos cara a cara por video, sin salir de Sevrii." : "Clear up your questions before paying: I answer right here in the chat, or we meet face to face by video, without leaving Sevrii."}</p>
        </div>
        <div className="talk-grid">
          <div className="talk-card">
            <span className="talk-ico"><ChatIcon /></span>
            <h3>{es ? "Escríbeme por el chat" : "Message me in the chat"}</h3>
            <p>{es ? "Pregunta lo que necesites. Te respondo aquí mismo, sin llamadas ni números de teléfono." : "Ask anything. I answer right here, no calls or phone numbers needed."}</p>
            {chatLink("talk-btn ghost", <>{es ? "Escribir ahora" : "Write now"}</>)}
          </div>
          <div className="talk-card video">
            <span className="talk-badge">{es ? "Nuevo en Sevrii" : "New on Sevrii"}</span>
            <span className="talk-ico">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <rect x="3" y="6" width="13" height="12" rx="2.5" />
                <path d="M16 10l5-3v10l-5-3" />
              </svg>
            </span>
            <h3>{es ? "Hablemos por videollamada" : "Let's talk by video call"}</h3>
            <p>{es ? "Ahora mismo, o el día y la hora que prefieras. Unos 20 minutos cara a cara para ver tu caso, sin instalar nada." : "Right now, or the day and time you prefer. About 20 minutes face to face to look at your case, nothing to install."}</p>
            <ul className="talk-points">
              <li>{es ? "Te llega la confirmación por correo" : "The confirmation reaches your email"}</li>
              <li>{es ? "Privada y segura, dentro de Sevrii" : "Private and secure, inside Sevrii"}</li>
            </ul>
            <div className="talk-btns">
              <VideoLink now className="talk-btn">{es ? "Videollamada ahora" : "Video call now"}</VideoLink>
              <VideoLink className="talk-btn ghost dark">{es ? "Agendar" : "Schedule"}</VideoLink>
            </div>
          </div>
        </div>
      </section>
    ) : null;
  // Payment links that don't belong to a listed service sit right after the services.
  const payNode =
    extraPayLinks.length > 0 ? (
      <section className="block wrap" id="pagar">
        <div className="section-head">
          <span className="eyebrow grad-text">{payText.eyebrow}</span>
          <h2>{payText.title}</h2>
        </div>
        <div className={`services-grid ${extraPayLinks.length === 2 ? "n2" : ""} ${extraPayLinks.length === 4 ? "n4" : ""}`}>
          {extraPayLinks.map((l) => (
            <a key={l.id} href={`/pay/${l.id}`} className="pay-card-link">
              <h3>{l.title}</h3>
              {l.description && <p>{l.description}</p>}
              <span className="pay-amount">{usd(l.amountCents)}</span>
              <span className="pc-btn pay-cta">
                <span>{payText.button}</span>
                <span className="pc-btn-ar" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </span>
              </span>
            </a>
          ))}
        </div>
      </section>
    ) : null;
  // Verified reviews: only when there's at least one (a new business shows none).
  const reviewDate = (iso: string) => (iso ? new Date(iso).toLocaleDateString(site.lang === "en" ? "en-US" : "es-US", { month: "short", year: "numeric" }) : "");
  const reviewsNode =
    reviews.count > 0 && reviews.avg !== null ? (
      <section className="block wrap rv-section" id="resenas">
        <div className="section-head">
          <span className="eyebrow grad-text">{site.lang === "en" ? "Reviews" : "Reseñas"}</span>
          <h2>{site.lang === "en" ? "What customers say" : "Lo que dicen los clientes"}</h2>
        </div>
        <div className="rv-layout">
          {/* The summary: average, stars and how many of each. */}
          <aside className="rv-summary">
            <div className="rv-score">
            <div className="rv-big">{reviews.avg.toFixed(1)}</div>
            <div className="rv-big-stars" aria-label={`${reviews.avg.toFixed(1)}/5`}>
              {"★★★★★".slice(0, Math.floor(reviews.avg + 0.25))}
              <span className="rv-off">{"★★★★★".slice(Math.floor(reviews.avg + 0.25))}</span>
            </div>
            <div className="rv-total">{site.lang === "en" ? `${reviews.count} verified ${reviews.count === 1 ? "review" : "reviews"}` : `${reviews.count} ${reviews.count === 1 ? "reseña verificada" : "reseñas verificadas"}`}</div>
            </div>
            <ul className="rv-bars">
              {[5, 4, 3, 2, 1].map((n, i) => {
                const c = (reviews as { stars?: number[] }).stars?.[i] ?? reviews.list.filter((r) => r.rating === n).length;
                return (
                  <li key={n}>
                    <span>{n} ★</span>
                    <span className="rv-bar"><span style={{ width: `${reviews.count ? Math.round((c / reviews.count) * 100) : 0}%` }} /></span>
                    <span className="rv-bar-n">{c}</span>
                  </li>
                );
              })}
            </ul>
            <p className="rv-proof">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></svg>
              {site.lang === "en" ? "Only customers who paid on Sevrii can review." : "Solo pueden reseñar clientes que pagaron en Sevrii."}
            </p>
          </aside>
          <div className="rv-grid">
            {reviews.list.map((r) => (
              <article key={r.id} className="rv-card">
                <div className="rv-head">
                  <span className="rv-av" aria-hidden="true">{(r.name || "?").trim().charAt(0).toUpperCase()}</span>
                  <span className="rv-who">
                    <strong>{r.name || (site.lang === "en" ? "Customer" : "Cliente")}</strong>
                    <small>✓ {site.lang === "en" ? "Verified purchase" : "Compra verificada"} · {reviewDate(r.createdAt)}</small>
                  </span>
                </div>
                <div className="rv-stars-row" aria-label={`${r.rating}/5`}>
                  {"★★★★★".slice(0, r.rating)}
                  <span className="rv-off">{"★★★★★".slice(r.rating)}</span>
                </div>
                {r.text && <p className="rv-text">{r.text}</p>}
                {r.reply && (
                  <div className="rv-reply">
                    <strong>{site.lang === "en" ? `Reply from ${business.name}` : `Respuesta de ${business.name}`}</strong>
                    <p>{r.reply}</p>
                  </div>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>
    ) : null;
  const order = sectionOrder(site.order);
  const present = order.filter((k) => nodes[k]);

  // Sections added below the fixed top (by the owner or by Claude following the
  // strategy), in Sevrii's design. Each sits right after one standard section.
  const ce = (c: CustomSection, sub: string, value: string, o: { index?: number; multiline?: boolean; ph?: string } = {}): React.ReactNode =>
    editing ? <Ed slug={business.slug} field="custom" value={value} id={c.id} sub={sub} {...o} /> : value;
  const paras = (c: CustomSection) =>
    editing ? <p className="cx-intro">{ce(c, "intro", c.intro, { multiline: true, ph: es ? "Texto" : "Text" })}</p> : c.intro.split(/\n+/).filter(Boolean).map((line, n) => <p key={n} className="cx-intro">{line}</p>);
  const customHead = (c: CustomSection, withIntro = true) =>
    c.eyebrow || c.title || (withIntro && c.intro) || editing ? (
      <div className="section-head">
        {(c.eyebrow || editing) && <span className="eyebrow grad-text">{ce(c, "eyebrow", c.eyebrow, { ph: es ? "Etiqueta" : "Label" })}</span>}
        {(c.title || editing) && <h2>{ce(c, "title", c.title, { ph: es ? "Título" : "Title" })}</h2>}
        {withIntro && (c.intro || editing) && paras(c)}
      </div>
    ) : null;
  const itemText = (c: CustomSection, n: number, key: "title" | "text" | "other", value: string, multiline = false) => ce(c, `item.${key}`, value, { index: n, multiline });
  const customBody = (c: CustomSection): React.ReactNode => {
    switch (c.layout) {
      case "cards":
        return (
          <section className="block wrap cx cx-cards">
            {customHead(c)}
            <div className={`cx-grid n${Math.min(c.items.length, 4)}`}>
              {c.items.map((it, n) => (
                <div key={n} className="cx-card">
                  {(it.title || editing) && <h3>{itemText(c, n, "title", it.title)}</h3>}
                  {(it.text || editing) && <p>{itemText(c, n, "text", it.text, true)}</p>}
                </div>
              ))}
            </div>
          </section>
        );
      case "checklist":
        return (
          <section className="block wrap cx cx-checklist">
            {customHead(c)}
            <ul className="cx-check">
              {c.items.map((it, n) => (
                <li key={n}>
                  <span className="cx-tick" aria-hidden>✓</span>
                  <span>
                    {(it.title || editing) && <strong>{itemText(c, n, "title", it.title)}</strong>}
                    {(it.text || editing) && <> {itemText(c, n, "text", it.text, true)}</>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      case "problem_solution":
        // A carousel: the customer's problem in their words, then the solution.
        return (
          <section className="block wrap cx cx-pains">
            <ScrollRow head={customHead(c)} labels={{ prev: es ? "Anterior" : "Previous", next: es ? "Siguiente" : "Next" }}>
              {c.items.map((it, n) => (
                <article key={n} className="pain-card">
                  <div className="pain-top">
                    <span className="pain-tag">
                      <span className="pain-mark" aria-hidden>!</span>
                      {es ? "El problema" : "The problem"}
                    </span>
                    <p className="pain-q">“{itemText(c, n, "title", it.title)}”</p>
                  </div>
                  <div className="pain-fix">
                    <span className="pain-check" aria-hidden>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg>
                    </span>
                    <span>{itemText(c, n, "text", it.text, true)}</span>
                  </div>
                </article>
              ))}
            </ScrollRow>
          </section>
        );
      case "compare":
        return (
          <section className="block wrap cx cx-compare">
            {customHead(c)}
            <div className="cx-table-wrap">
              <table className="cx-table">
                <thead>
                  <tr>
                    <th />
                    <th className="us">{business.name}</th>
                    <th>{es ? "Otras opciones" : "Other options"}</th>
                  </tr>
                </thead>
                <tbody>
                  {c.items.map((it, n) => (
                    <tr key={n}>
                      <th scope="row">{itemText(c, n, "title", it.title)}</th>
                      <td className="us">{itemText(c, n, "text", it.text, true)}</td>
                      <td>{itemText(c, n, "other", it.other, true)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      case "text":
        if (!isJobPage && slotOf.get("about") === c) {
          const photo = site.ownerPhotoUrl || site.coverUrl || images[0] || "";
          return (
            <section className="block wrap cx cx-about">
              <div className={`cx-about-photo${photo ? "" : " empty"}`} style={photo ? { backgroundImage: `url("${photo}"), var(--accent-grad)` } : undefined} aria-hidden="true">
                {photo ? null : (site.ownerName || business.name).trim().charAt(0).toUpperCase()}
              </div>
              <div className="cx-about-body">
                {customHead(c)}
                {c.items.length > 0 && (
                  <dl className="cx-facts">
                    {c.items.map((it, n) => (
                      <div key={n} className="cx-fact">
                        <dt>{itemText(c, n, "title", it.title)}</dt>
                        <dd>{itemText(c, n, "text", it.text)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </section>
          );
        }
        return (
          <section className="block wrap cx cx-text">
            {customHead(c)}
            {/* Short facts (years, languages, licenses), when there are any. */}
            {c.items.length > 0 && (
              <dl className="cx-facts">
                {c.items.map((it, n) => (
                  <div key={n} className="cx-fact">
                    <dt>{itemText(c, n, "title", it.title)}</dt>
                    <dd>{itemText(c, n, "text", it.text)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        );
      case "guarantee":
        return (
          <section className="block wrap cx cx-guarantee">
            <div className="cx-guarantee-box">
              <span className="cx-shield" aria-hidden>🛡️</span>
              {customHead(c)}
              {c.items.length > 0 && (
                <ul className="cx-check small">
                  {c.items.map((it, n) => (
                    <li key={n}>
                      <span className="cx-tick" aria-hidden>✓</span>
                      <span>
                        {(it.title || editing) && <strong>{itemText(c, n, "title", it.title)}</strong>}
                        {(it.text || editing) && <> {itemText(c, n, "text", it.text, true)}</>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        );
      case "banner":
        return (
          <section className="block wrap cx cx-banner">
            <div className="cx-banner-box">
              <div>
                {(c.title || editing) && <h2>{ce(c, "title", c.title, { ph: es ? "Título" : "Title" })}</h2>}
                {(c.intro || editing) && <p>{ce(c, "intro", c.intro, { multiline: true, ph: es ? "Texto" : "Text" })}</p>}
              </div>
              {hasChat && chatLink("btn light", <><ChatIcon /> {chatLong}</>)}
            </div>
          </section>
        );
    }
  };
  // Services pages: the sections below the fixed top follow one order, the
  // order of a customer's doubts before buying (is it for me → what do I get →
  // does it work → how → why you → what if it goes wrong → last doubts → act).
  // Each one shows only when it has content. The trust badges and the second
  // packages grid repeat the top, so they're not used here.
  const FORM_LAYOUT: Record<string, CustomSection["layout"]> = { pains: "problem_solution", forwho: "checklist", includes: "cards", compare: "compare", about: "text", guarantee: "guarantee" };
  // Sevrii Work profiles: what a company checks before hiring (skills →
  // experience → work → how they work → education → references → doubts → interview).
  const JOB_SLOTS = ["skills", "experience", "howwork", "education", "references"];
  const slotOf = new Map<string, CustomSection>();
  if (isJobPage) {
    for (const key of JOB_SLOTS) {
      const sec = site.sections.find((x) => x.id === key);
      if (sec) slotOf.set(key, sec);
    }
  } else {
    const taken = new Set<string>();
    for (const key of Object.keys(FORM_LAYOUT)) {
      const sec = site.sections.find((x) => x.id === key) ?? site.sections.find((x) => x.layout === FORM_LAYOUT[key] && !(x.id in FORM_LAYOUT) && !taken.has(x.id));
      if (sec) {
        slotOf.set(key, sec);
        taken.add(sec.id);
      }
    }
  }
  const inSlot = new Set([...slotOf.values()].map((c) => c.id));
  const BLUEPRINT: readonly string[] = isJobPage
    ? ["card:skills", "card:experience", "photos", "card:howwork", "card:education", "card:references", "faq", "cta"]
    : ["card:pains", "card:forwho", "card:includes", "photos", "steps", "card:compare", "card:about", "card:guarantee", "pay", "talk", "faq", "cta"];
  const customNode = (c: CustomSection, fixedSlot: boolean, first = true, last = true) => {
    const node = customBody(c);
    if (!editing) return <Fragment key={`x-${c.id}`}>{node}</Fragment>;
    return (
      <div key={`x-${c.id}`} className={`mt-sec${c.hidden ? " mt-ghost" : ""}`}>
        <CustomTools slug={business.slug} id={c.id} label={c.title || c.eyebrow || (es ? "Sección" : "Section")} hidden={c.hidden} first={fixedSlot || first} last={fixedSlot || last} ui={ui} />
        {node}
      </div>
    );
  };
  // Other sections (made by Claude) after the slot they were placed at; the
  // ones placed at the badges or the packages grid go after "Lo que recibes".
  const extrasAt = (places: CustomSection["place"][]) =>
    site.sections.filter((c) => places.includes(c.place) && !inSlot.has(c.id) && (editing || trying || !c.hidden)).map((c) => customNode(c, false));
  const blueprintBelow = (): React.ReactNode[] =>
    BLUEPRINT.flatMap((slot) => {
      const out: React.ReactNode[] = [];
      if (slot === "pay") {
        if (payNode) out.push(<Fragment key="pay">{payNode}</Fragment>);
        return out;
      }
      if (slot === "talk") {
        if (talkNode && !editing) out.push(<Fragment key="talk">{talkNode}</Fragment>);
        return out;
      }
      if (slot.startsWith("card:")) {
        const key = slot.slice(5);
        const c = slotOf.get(key);
        if (c && (editing || trying || !c.hidden)) out.push(customNode(c, true));
        if (key === (isJobPage ? "experience" : "includes")) out.push(...extrasAt(isJobPage ? ["trust", "services", "offerBand", "steps"] : ["trust", "services", "offerBand"]));
        return out;
      }
      const k = slot as PageSection;
      const node = nodes[k];
      if (node)
        out.push(
          editing ? (
            <div key={k} className={`mt-sec${site.hidden.includes(k) ? " mt-ghost" : ""}`}>
              <SectionTools slug={business.slug} section={k} peers={[k]} hidden={site.hidden.includes(k)} ui={ui} />
              {node}
            </div>
          ) : (
            <Fragment key={k}>{node}</Fragment>
          )
        );
      out.push(...extrasAt([k]));
      return out;
    });

  const customsAt = (place: CustomSection["place"]): React.ReactNode[] => {
    const here = site.sections.filter((c) => c.place === place && !inSlot.has(c.id));
    return here
      .filter((c) => editing || trying || !c.hidden)
      .map((c) => {
        const node = customBody(c);
        if (!editing) return <Fragment key={`x-${c.id}`}>{node}</Fragment>;
        const at = here.indexOf(c);
        return (
          <div key={`x-${c.id}`} className={`mt-sec${c.hidden ? " mt-ghost" : ""}`}>
            <CustomTools slug={business.slug} id={c.id} label={c.title || c.eyebrow || (es ? "Sección" : "Section")} hidden={c.hidden} first={at === 0} last={at === here.length - 1} ui={ui} />
            {node}
          </div>
        );
      });
  };

  return (
    <div className={`mt${editing ? " editing" : ""}`} data-design={design} lang={site.lang} style={storeTheme(SEVRII_GREEN) as React.CSSProperties}>
      {live && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson }} />}
      {affRef}
      {pixel}
      {visitor && <PageTracking slug={business.slug} pixel={Boolean(pixel)} />}
      {isOwner && !editing && <OwnerBack es={(await getLang()) === "es"} />}
      {/* Not inside the panel's preview (?panel=1): the panel already says it's a draft. */}
      {!live && !editing && !trying && sp.panel !== "1" && <div className="draft-bar">{preview ? t.previewBanner : t.draftBanner}</div>}
      {editing && <EditBar slug={business.slug} design={site.design} ui={ui} exitHref={`/site/${business.slug}`} />}

      <header className="mt-header">
        <HeaderNet />
        {/* Sevrii's own bar, like a marketplace: the logo back to all services,
            a search across Sevrii, and the customer's account. */}
        <div className="wrap header-row">
          <a href={site.lang === "en" ? "/en" : "/"} className="brand" aria-label={site.lang === "en" ? "Sevrii · all services" : "Sevrii · todos los servicios"}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/assets/sevrii-logo.png" alt="" className="brand-logo" />
            <span className="brand-name">Sevrii</span>
          </a>
          <form action={site.lang === "en" ? "/en" : "/"} method="get" className="top-search" role="search">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <input name="q" type="search" maxLength={80} placeholder={site.lang === "en" ? "Search a service…" : "Busca un servicio…"} aria-label={site.lang === "en" ? "Search services on Sevrii" : "Buscar servicios en Sevrii"} />
            <button type="submit">{site.lang === "en" ? "Search" : "Buscar"}</button>
          </form>
          <div className="header-end">
            {/* Shown to everyone (the owner too, to see the page as a customer does); hidden only while editing. */}
            {!editing && (
              <AccountMenu lang={site.lang} shopper={shopper ? { name: shopper.name || "", email: shopper.email } : null} inCart={inCart} offerHref={`${site.lang === "en" ? "/en" : ""}/${isJobPage ? "consiguetrabajo" : "ofrecerservicios"}`} job={isJobPage} />
            )}
          </div>
        </div>
      </header>

      <main>
        <div className="wrap breadcrumb">
          <span>{business.name}</span>
          {business.category && capFirst(completeFrom(business.category, business.plan)) !== business.name && (
            <>
              <span className="sep" aria-hidden>›</span>
              <span className="current">{capFirst(completeFrom(business.category, business.plan))}</span>
            </>
          )}
        </div>

        {/* The fixed top (like a Fiverr page): on the left the title, who it is,
            the photos and every package as cards; on the right, sticky, the
            offer, what the service is ("Sobre este servicio") and the chat. */}
        {/* The fixed top, like the Matheus page: on the left the business, its
            photos and video, the packages and the chat; on the right, sticky,
            one buy box (rating, offer, title, what's included, pick a package,
            pay or ask). */}
        <section className="pc-top pb-top wrap">
          <div className="pc-main">
            <div className="pb-name">{business.name}</div>
            {onTop("media") && (
              <div className={`pc-gallery${ghostTop("media") ? " mt-ghost" : ""}`}>
                {topTools("media")}
                <Gallery
                  items={media}
                  alt={t.photoAlt(business.name)}
                  lang={site.lang}
                  empty={
                    <div className="stage-empty">
                      {(business.category || area) && <span className="stage-kicker">{[business.category, area].filter(Boolean).join(" · ")}</span>}
                      <div className="stage-title">{mainTitle}</div>
                    </div>
                  }
                />
              </div>
            )}

            {/* Everything the owner offers, as cards, right under the photos. */}
            {onTop("packages") && ordered.length > 0 && (
              <div id="paquetes" className="pc-offers">
                <span className="eyebrow grad-text">{isJobPage ? (site.lang === "en" ? "Pay" : "Pago") : site.lang === "en" ? "Packages and prices" : "Paquetes y precios"}</span>
                <PriceCarousel
                  title={isJobPage ? (site.lang === "en" ? "How I work and charge" : "Cómo trabajo y cobro") : site.lang === "en" ? "Everything I offer" : "Todo lo que te ofrezco"}
                  chat={hasChat && !editing}
                  items={ordered.map((sv, n) => {
                    const pay = payFor(sv.name);
                    return {
                      id: sv.id,
                      name: sv.name,
                      price: sv.price || "",
                      description: sv.description || "",
                      img: sv.imageUrl || (images.length ? images[(n + 1) % images.length] : ""),
                      payHref: pay && !editing ? `/pay/${pay.id}` : undefined,
                    };
                  })}
                  labels={{
                    priceOnRequest: t.priceOnRequest,
                    pay: payText.button,
                    ask: t.packagesAsk,
                    prev: site.lang === "en" ? "Previous" : "Anterior",
                    next: site.lang === "en" ? "Next" : "Siguiente",
                  }}
                />
              </div>
            )}

            {reviewsNode}
            {(area || site.hours || site.googleReviewsUrl) && (
              <div className="info-card info-tiles">
                <div className="eyebrow grad-text">{t.infoTitle}</div>
                <div className="info-grid">
                  {area && (
                    <div className="info-tile">
                      <span className="info-ic" aria-hidden="true">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
                      </span>
                      <span className="min-w-0">
                        <span className="k">{t.serviceArea}</span>
                        <span className="v">{area}</span>
                      </span>
                    </div>
                  )}
                  {site.hours && (
                    <div className="info-tile">
                      <span className="info-ic" aria-hidden="true">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                      </span>
                      <span className="min-w-0">
                        <span className="k">{t.hours}</span>
                        <span className="v">{site.hours}</span>
                      </span>
                    </div>
                  )}
                  {!isJobPage && (
                    <div className="info-tile">
                      <span className="info-ic" aria-hidden="true">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></svg>
                      </span>
                      <span className="min-w-0">
                        <span className="k">{site.lang === "en" ? "Payments" : "Pagos"}</span>
                        <span className="v">{site.lang === "en" ? "Protected by Sevrii" : "Pago protegido por Sevrii"}</span>
                      </span>
                    </div>
                  )}
                  {site.googleReviewsUrl && (
                    <a className="info-tile" href={site.googleReviewsUrl} target="_blank" rel="noopener noreferrer nofollow">
                      <span className="info-ic" aria-hidden="true">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" /></svg>
                      </span>
                      <span className="min-w-0">
                        <span className="k">Google</span>
                        <span className="v">{t.googleReviews}</span>
                      </span>
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>

          <aside className="pc-aside">
            <div className="pb-card">
              <div className="pb-rate">
                {reviews.count > 0 && reviews.avg !== null ? (
                  <a className="pb-stars" href="#resenas">
                    <span aria-hidden="true">
                      {"★★★★★".slice(0, Math.round(reviews.avg))}
                      <span className="rv-off">{"★★★★★".slice(Math.round(reviews.avg))}</span>
                    </span>
                    <u>
                      {reviews.avg.toFixed(1)} · {es ? `${reviews.count} ${reviews.count === 1 ? "reseña" : "reseñas"}` : `${reviews.count} ${reviews.count === 1 ? "review" : "reviews"}`}
                    </u>
                  </a>
                ) : (
                  area && <span className="pb-area">{area}</span>
                )}
                {payLinks.length > 0 && !isJobPage && <span className="pb-verified">✓ {es ? "Pago protegido por Sevrii" : "Payment protected by Sevrii"}</span>}
              </div>
              {onTop("intro") && offer && (
                <UntilOfferEnds endsAt={offer.endsAt}>
                  <div className={`pc-offer${ghostTop("intro") ? " mt-ghost" : ""}`}>
                    <div className="pc-offer-top">
                      <span className="pc-offer-tag">{t.offer}</span>
                      {(offer.oldPrice || offer.newPrice) && (
                        <span className="pc-offer-price">
                          {offer.oldPrice && <s>{offer.oldPrice}</s>} {offer.newPrice && <strong>{offer.newPrice}</strong>}
                        </span>
                      )}
                    </div>
                    <strong className="pc-offer-label">{offer.label}</strong>
                    {offer.endsAt && (
                      <span className="pc-offer-ends">
                        {t.endsIn} <Countdown endsAt={offer.endsAt} />
                      </span>
                    )}
                  </div>
                </UntilOfferEnds>
              )}
              <h1 className="pb-title">{edit("headline", mainTitle)}</h1>
              <div className="pc-owner">
                <span className="pc-avatar" aria-hidden="true" style={site.ownerPhotoUrl || site.logoUrl ? { backgroundImage: `url("${site.ownerPhotoUrl || site.logoUrl}"), var(--accent-grad)` } : undefined}>
                  {site.ownerPhotoUrl || site.logoUrl ? "" : (site.ownerName || business.name).trim().charAt(0).toUpperCase()}
                </span>
                <span className="pc-who">
                  <strong>{site.ownerName || business.name}</strong>
                  {business.category ? <span> · {capFirst(completeFrom(business.category, business.plan))}</span> : null}
                  {reviews.count > 0 && area ? <span className="pc-area"> · {area}</span> : null}
                </span>
              </div>
              {onTop("intro") && (site.licenseNumber || site.insured || site.spanish) && (
                <div className={`badge-row${ghostTop("intro") ? " mt-ghost" : ""}`}>
                  {site.licenseNumber && <span className="badge">✓ {t.license} #{site.licenseNumber}</span>}
                  {site.insured && <span className="badge soft">{t.insured}</span>}
                  {site.spanish && <span className="badge soft">{langBadge}</span>}
                </div>
              )}
              {onTop("intro") && (
                <div className={`mt-intro${ghostTop("intro") ? " mt-ghost" : ""}`}>
                  {topTools("intro")}
                  {(() => {
                    const intro = (
                      <>
                  {!editing && menuItems(business.pitch) ? (
                    // The Brain's menu ("Sofá: …; Seccional: …") reads as a list, not one long line.
                    <ul className="lede lede-menu">
                      {menuItems(business.pitch)!.map((m, n) => (
                        <li key={n}>
                          <strong>{m.name}</strong> {m.text}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="lede">{edit("pitch", business.pitch, { multiline: true })}</p>
                  )}

                  {keyPoints.length > 0 && (
                    <ul className="about-list">
                      {keyPoints.map((p, n) => (
                        <li key={n}>
                          {p.title ? <strong>{edit("keyPoint", p.title, { index: n, sub: "title" })}:</strong> : null} {edit("keyPoint", p.text, { index: n, sub: "text", multiline: true })}
                        </li>
                      ))}
                    </ul>
                  )}
                      </>
                    );
                    // While editing everything stays open; visitors see the first lines and "Leer más".
                    return editing ? intro : <ReadMore lang={site.lang}>{intro}</ReadMore>;
                  })()}
                </div>
              )}
              {/* The chat, right in the buy box: customers ask and the owner answers here. */}
              {hasChat && !editing && (
                <div id="chat" className="pc-chat pb-chat">
                  <ChatWidget slug={business.slug} businessName={business.name} logoUrl={site.logoUrl} ownerName={site.ownerName} ownerPhoto={site.ownerPhotoUrl} lang={site.lang} campaign={campaign || undefined} agent={chatAgent} hello={hello} signin={isJobPage && !shopper && !isOwner ? { google: googleReady() } : null} interviews={!isOwner} ivKind={isJobPage ? "job" : "service"} ivLogin={!isJobPage && !shopper && !isOwner ? { google: googleReady() } : null} />
                </div>
              )}
              {site.ctaNote && (
                <div className="micro">
                  <span className="dot" /> {site.ctaNote}
                </div>
              )}
            </div>
              {payLinks.length > 0 && !editing && (
                <div className="safe-pay">
                  <span className="safe-pay-icon" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" /><path d="M9 12l2 2 4-4" /></svg>
                  </span>
                  <div>
                    <strong>{PAY_INSIDE[site.lang].customerBadge}</strong>
                    <p>
                      {site.lang === "en"
                        ? "Pay only here: Sevrii Guarantee, your receipt and a verified review. Asked to pay by Zelle, cash or transfer? "
                        : "Paga solo aquí: Garantía Sevrii, tu recibo y tu reseña verificada. ¿Te piden pagar por Zelle, efectivo o transferencia? "}
                      <a href={`/report/${business.slug}?motivo=pago`}>{site.lang === "en" ? "Report it" : "Repórtalo"}</a>
                    </p>
                  </div>
                </div>
              )}
          </aside>
        </section>

        {blankHint && (
          <section className="wrap mt-blank">
            <strong>{ui === "en" ? "Your page starts blank." : "Tu página empieza en blanco."}</strong>{" "}
            {ui === "en"
              ? "Tell the chat what you want to add (your packages, how you work, your FAQ…) or tap «Edit my page» to show its parts. Everything comes from what you approved in the Brain."
              : "Dile al chat qué quieres agregar (tus paquetes, cómo trabajas, tus preguntas frecuentes…) o toca «Editar mi página» para mostrar sus partes. Todo sale de lo que aprobaste en el Cerebro."}
          </section>
        )}

        {customsAt("top")}
        {blueprintBelow()}
      </main>

      <footer>
        <div className="wrap">
          <div className="footer-row">
            <p className="footer-legal">{site.disclaimer || t.builtWith(business.name)}</p>
            <div className="footer-links">
              {site.disclaimer && <a href="/">{t.builtWith(business.name)}</a>}
              <a href={`/report/${business.slug}`}>{t.report}</a>
            </div>
          </div>
        </div>
      </footer>

      {hasChat && !editing && <ChatJump lang={site.lang} />}

      {hasChat && !editing && (
        <div className="sticky-cta">
          <div className="row">
            {chatLink("btn chat", <><ChatIcon /> {chatLong}</>)}
          </div>
        </div>
      )}
    </div>
  );
}

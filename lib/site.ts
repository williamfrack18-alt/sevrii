// Everything the public store page shows beyond the basic business row.
// Stored as one JSONB column (businesses.site) and always passed through
// parseSite() so bad or old data can never break a page.

export type FaqItem = { q: string; a: string };
export type Point = { title: string; text: string };
export type Offer = { label: string; oldPrice: string; newPrice: string; endsAt: string };
// Sections the owner (or Claude, following the strategy) adds below the fixed
// top, in Sevrii's design: each one picks a layout and sits right after one of
// the standard sections ("top" = right under the first screen).
export const CUSTOM_LAYOUTS = ["cards", "checklist", "problem_solution", "compare", "text", "guarantee", "banner"] as const;
export type CustomLayout = (typeof CUSTOM_LAYOUTS)[number];
export type CustomItem = { title: string; text: string; other: string };
export type CustomSection = {
  id: string;
  layout: CustomLayout;
  place: "top" | PageSection;
  eyebrow: string;
  title: string;
  intro: string;
  items: CustomItem[];
  hidden: boolean;
};

export type SiteData = {
  headline: string;
  phone: string; // E.164, e.g. +13055550123 ("" = none)
  textEnabled: boolean; // the phone number accepts SMS
  contactPref: ContactPref; // the owner's favorite way to be contacted ("" = automatic)
  chat: boolean; // chat on the page (AI answers first, the owner any time)
  notifyEmail: boolean; // email the owner when someone writes in the chat
  ownerName: string; // how customers see the owner in the chat ("Carlos")
  // Where the service is offered (the marketplace filters by it):
  reachMode: "" | "local" | "remote"; // in person in an area, or online from anywhere
  reachScope: "us" | "state" | "world"; // remote: the whole US, only baseState, or other countries too
  reachRadius: number; // local: miles around the base
  baseCity: string; // local: "Miami"
  baseState: string; // "FL"
  baseZip: string; // local: the owner's 5-digit ZIP, when they gave it
  baseLat: number | null;
  baseLon: number | null;
  serviceArea: string;
  hours: string;
  licenseNumber: string;
  licenseState: string;
  noLicenseNeeded: boolean; // owner says their trade needs no license in their state
  insured: boolean; // declared by the owner
  spanish: boolean; // "Se habla español"
  langs: "" | "es" | "en" | "both"; // the language(s) the owner serves in, from the Brain (shown on the badge)
  kind: "" | "job"; // "job": a page for employers (Empleo), with its own labels
  yearsInBusiness: number | null;
  googleReviewsUrl: string;
  metaPixelId: string; // the owner's own Meta (Facebook/Instagram) pixel, digits only ("" = none)
  highlights: string[];
  keyPoints: Point[]; // the checklist in the buy box
  offer: Offer | null; // a REAL promotion given by the owner
  steps: Point[]; // "how we work"
  features: string[]; // trust bar
  ctaTitle: string;
  ctaText: string;
  ctaNote: string; // micro line under the buttons
  disclaimer: string;
  faq: FaqItem[];
  logoUrl: string;
  ownerPhotoUrl: string; // the owner's face, shown when they answer chats
  coverUrl: string;
  gallery: string[];
  videoUrl: string; // the owner's own video (Sevrii storage only)
  lang: "es" | "en";
  fromPlan: string; // fingerprint of the Brain plan the page was last built from ("" = never)
  // The owner decides how the page looks: price/offer cards in the photos
  // ("auto" = only while there are no real photos), and sections they hide.
  galleryCards: "auto" | "on" | "off";
  hidden: Hideable[];
  // The order of the sections under the first screen, and the look of that
  // first screen ("classic" = photos left and details right; "hero" = a wide
  // banner with the details under it; "simple" = text only, centered).
  order: PageSection[];
  design: PageDesign;
  // What the owner already said no to, so it's never pushed again.
  declined: string[];
  // How the owner chose to start the page: Sevrii's ready-to-sell template,
  // one picked from the gallery, or a blank page ("" = not chosen yet).
  start: StartMode;
  // Extra sections below the fixed top (see CustomSection).
  sections: CustomSection[];
};

export const START_MODES = ["ready", "template", "blank"] as const;
export type StartMode = "" | (typeof START_MODES)[number];

export const PAGE_SECTIONS = ["trust", "offerBand", "services", "photos", "steps", "faq", "cta"] as const;
export type PageSection = (typeof PAGE_SECTIONS)[number];
// Parts of the first screen the owner can also hide (a blank page starts with
// all of them hidden): the photo column, the pitch with its key points, and
// the packages/info cards. They stay in place; they never move.
export const TOP_PARTS = ["media", "intro", "packages"] as const;
export type TopPart = (typeof TOP_PARTS)[number];
export type Hideable = PageSection | TopPart;
export const HIDEABLE: readonly Hideable[] = [...PAGE_SECTIONS, ...TOP_PARTS];
export const PAGE_DESIGNS = ["classic", "hero", "simple"] as const;
export type PageDesign = (typeof PAGE_DESIGNS)[number];

// The owner's order first (valid, no repeats), then whatever they never placed.
export function sectionOrder(raw: unknown): PageSection[] {
  const list = (Array.isArray(raw) ? raw : []).map(String).filter((x): x is PageSection => (PAGE_SECTIONS as readonly string[]).includes(x));
  const seen = [...new Set(list)];
  return [...seen, ...PAGE_SECTIONS.filter((k) => !seen.includes(k))];
}

export type ContactPref = "" | "call" | "text" | "whatsapp" | "chat";
export type Channel = "call" | "text" | "whatsapp" | "chat";

// The ways a visitor can reach the business, best first. Many people in the US
// don't use WhatsApp, so calls and texts come first unless the owner prefers
// WhatsApp (or only has WhatsApp). The page chat works for everyone.
export function contactChannels(site: Pick<SiteData, "phone" | "textEnabled" | "contactPref" | "chat">, whatsapp: string | null | undefined): Channel[] {
  const wa = normalizePhone(whatsapp);
  const available: Channel[] = [];
  if (site.phone) available.push("call");
  if (site.phone && site.textEnabled) available.push("text");
  if (wa) available.push("whatsapp");
  if (site.chat) available.push("chat");
  const pref = site.contactPref && available.includes(site.contactPref) ? site.contactPref : "";
  return pref ? [pref, ...available.filter((c) => c !== pref)] : available;
}

export const EMPTY_SITE: SiteData = {
  headline: "",
  phone: "",
  textEnabled: true,
  contactPref: "",
  chat: true,
  notifyEmail: true,
  ownerName: "",
  reachMode: "",
  reachScope: "us",
  reachRadius: 25,
  baseCity: "",
  baseState: "",
  baseZip: "",
  baseLat: null,
  baseLon: null,
  serviceArea: "",
  hours: "",
  licenseNumber: "",
  licenseState: "",
  noLicenseNeeded: false,
  insured: false,
  spanish: false,
  langs: "",
  kind: "",
  yearsInBusiness: null,
  googleReviewsUrl: "",
  metaPixelId: "",
  highlights: [],
  keyPoints: [],
  offer: null,
  steps: [],
  features: [],
  ctaTitle: "",
  ctaText: "",
  ctaNote: "",
  disclaimer: "",
  faq: [],
  logoUrl: "",
  ownerPhotoUrl: "",
  coverUrl: "",
  gallery: [],
  videoUrl: "",
  lang: "en",
  fromPlan: "",
  galleryCards: "auto",
  hidden: [],
  order: [...PAGE_SECTIONS],
  design: "classic",
  declined: [],
  start: "",
  sections: [],
};

export const LIMITS = {
  headline: 200,
  pitch: 700,
  serviceArea: 120,
  hours: 160,
  license: 40,
  state: 30,
  url: 500,
  highlight: 80,
  highlights: 4,
  pointTitle: 80,
  pointText: 360,
  keyPoints: 5,
  steps: 4,
  feature: 40,
  features: 5,
  offerLabel: 160,
  offerPrice: 30,
  ctaTitle: 140,
  ctaText: 180,
  ctaNote: 90,
  disclaimer: 500,
  faqQ: 240,
  faqA: 900,
  faq: 8,
  gallery: 8,
  name: 80,
  serviceName: 100,
  servicePrice: 80,
  serviceDescription: 600,
  sections: 8,
  sectionEyebrow: 40,
  sectionTitle: 120,
  sectionIntro: 400,
  sectionText: 1200, // the intro of a "text" section (about the owner, the story)
  sectionItems: 8,
  itemTitle: 80,
  itemText: 360,
  itemOther: 200,
};

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export function safeUrl(v: unknown): string {
  const s = str(v, LIMITS.url);
  if (!s) return "";
  try {
    const u = new URL(s);
    return u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
}

// Files uploaded through Sevrii live in our Vercel Blob store.
export function isOurBlob(url: string): boolean {
  return /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/stores\//i.test(url);
}

// A file inside this business's own folder (never another project's).
export function ownsBlob(url: string, businessId: string): boolean {
  if (!isOurBlob(url)) return false;
  try {
    return new URL(url).pathname.startsWith(`/stores/${businessId}/`);
  } catch {
    return false;
  }
}

export function parseSite(raw: unknown): SiteData {
  let obj: Record<string, unknown> = {};
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      obj = {};
    }
  } else if (raw && typeof raw === "object") {
    obj = raw as Record<string, unknown>;
  }
  const years = Number(obj.yearsInBusiness);
  return {
    headline: str(obj.headline, LIMITS.headline),
    phone: normalizePhone(str(obj.phone, 30)) ?? "",
    textEnabled: obj.textEnabled === undefined ? true : Boolean(obj.textEnabled),
    contactPref: obj.contactPref === "form" ? "chat" : ((["call", "text", "whatsapp", "chat"] as const).find((x) => x === obj.contactPref) ?? ""),
    // Customers reach the business only through the page chat, so it's always on.
    chat: true,
    notifyEmail: obj.notifyEmail === undefined ? true : Boolean(obj.notifyEmail),
    ownerName: str(obj.ownerName, 40),
    reachMode: obj.reachMode === "local" || obj.reachMode === "remote" ? obj.reachMode : "",
    reachScope: obj.reachScope === "world" || obj.reachScope === "state" ? obj.reachScope : "us",
    reachRadius: typeof obj.reachRadius === "number" && obj.reachRadius >= 1 && obj.reachRadius <= 300 ? Math.round(obj.reachRadius) : 25,
    baseCity: str(obj.baseCity, 60),
    baseState: str(obj.baseState, 2).toUpperCase(),
    baseZip: /^\d{5}$/.test(String(obj.baseZip ?? "")) ? String(obj.baseZip) : "",
    baseLat: typeof obj.baseLat === "number" && Math.abs(obj.baseLat) <= 90 ? obj.baseLat : null,
    baseLon: typeof obj.baseLon === "number" && Math.abs(obj.baseLon) <= 180 ? obj.baseLon : null,
    serviceArea: str(obj.serviceArea, LIMITS.serviceArea),
    hours: str(obj.hours, LIMITS.hours),
    licenseNumber: str(obj.licenseNumber, LIMITS.license),
    licenseState: str(obj.licenseState, LIMITS.state),
    noLicenseNeeded: Boolean(obj.noLicenseNeeded),
    insured: Boolean(obj.insured),
    spanish: Boolean(obj.spanish),
    langs: obj.langs === "es" || obj.langs === "en" || obj.langs === "both" ? obj.langs : "",
    kind: obj.kind === "job" ? "job" : "",
    yearsInBusiness: Number.isFinite(years) && years > 0 && years < 100 ? Math.round(years) : null,
    googleReviewsUrl: safeUrl(obj.googleReviewsUrl),
    metaPixelId: cleanPixelId(obj.metaPixelId),
    highlights: (Array.isArray(obj.highlights) ? obj.highlights : [])
      .map((h) => str(h, LIMITS.highlight))
      .filter(Boolean)
      .slice(0, LIMITS.highlights),
    keyPoints: parsePoints(obj.keyPoints, LIMITS.keyPoints),
    offer: parseOffer(obj.offer),
    steps: parsePoints(obj.steps, LIMITS.steps),
    features: (Array.isArray(obj.features) ? obj.features : [])
      .map((h) => str(h, LIMITS.feature))
      .filter(Boolean)
      .slice(0, LIMITS.features),
    ctaTitle: str(obj.ctaTitle, LIMITS.ctaTitle),
    ctaText: str(obj.ctaText, LIMITS.ctaText),
    ctaNote: str(obj.ctaNote, LIMITS.ctaNote),
    disclaimer: str(obj.disclaimer, LIMITS.disclaimer),
    faq: (Array.isArray(obj.faq) ? obj.faq : [])
      .map((f) => {
        const o = (f ?? {}) as Record<string, unknown>;
        return { q: str(o.q, LIMITS.faqQ), a: str(o.a, LIMITS.faqA) };
      })
      .filter((f) => f.q && f.a)
      .slice(0, LIMITS.faq),
    logoUrl: safeUrl(obj.logoUrl),
    ownerPhotoUrl: safeUrl(obj.ownerPhotoUrl),
    coverUrl: safeUrl(obj.coverUrl),
    gallery: (Array.isArray(obj.gallery) ? obj.gallery : [])
      .map((g) => safeUrl(g))
      .filter(Boolean)
      .slice(0, LIMITS.gallery),
    videoUrl: isOurBlob(safeUrl(obj.videoUrl)) ? safeUrl(obj.videoUrl) : "",
    lang: obj.lang === "en" ? "en" : "es",
    fromPlan: str(obj.fromPlan, 20),
    galleryCards: obj.galleryCards === "on" || obj.galleryCards === "off" ? obj.galleryCards : "auto",
    hidden: (Array.isArray(obj.hidden) ? obj.hidden : []).filter((x): x is Hideable => (HIDEABLE as readonly string[]).includes(String(x))),
    order: sectionOrder(obj.order),
    design: (PAGE_DESIGNS as readonly string[]).includes(String(obj.design)) ? (obj.design as PageDesign) : "classic",
    declined: (Array.isArray(obj.declined) ? obj.declined : []).map((x) => str(x, 30)).filter(Boolean).slice(0, 20),
    start: (START_MODES as readonly string[]).includes(String(obj.start)) ? (obj.start as StartMode) : "",
    sections: parseSections(obj.sections),
  };
}

export function parseSections(raw: unknown): CustomSection[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : [])
    .map((x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      const layout = (CUSTOM_LAYOUTS as readonly string[]).includes(String(o.layout)) ? (o.layout as CustomLayout) : "cards";
      const place = o.place === "top" || (PAGE_SECTIONS as readonly string[]).includes(String(o.place)) ? (o.place as CustomSection["place"]) : "services";
      let id = typeof o.id === "string" && /^[a-z0-9]{4,16}$/.test(o.id) && o.id !== "undefined" ? o.id : "";
      if (!id || seen.has(id)) id = Math.random().toString(36).slice(2, 10);
      seen.add(id);
      const items = (Array.isArray(o.items) ? o.items : [])
        .map((it) => {
          const i = (it ?? {}) as Record<string, unknown>;
          return { title: str(i.title, LIMITS.itemTitle), text: str(i.text, LIMITS.itemText), other: str(i.other, LIMITS.itemOther) };
        })
        .filter((i) => i.title || i.text)
        .slice(0, LIMITS.sectionItems);
      return {
        id,
        layout,
        place,
        eyebrow: str(o.eyebrow, LIMITS.sectionEyebrow),
        title: str(o.title, LIMITS.sectionTitle),
        intro: str(o.intro, layout === "text" ? LIMITS.sectionText : LIMITS.sectionIntro),
        items,
        hidden: Boolean(o.hidden),
      };
    })
    .filter((x) => x.title || x.intro || x.items.length)
    .slice(0, LIMITS.sections);
}

function parsePoints(raw: unknown, max: number): Point[] {
  return (Array.isArray(raw) ? raw : [])
    .map((p) => {
      if (typeof p === "string") return { title: "", text: str(p, LIMITS.pointText) };
      const o = (p ?? {}) as Record<string, unknown>;
      return { title: str(o.title, LIMITS.pointTitle), text: str(o.text, LIMITS.pointText) };
    })
    .filter((p) => p.title || p.text)
    .slice(0, max);
}

function parseOffer(raw: unknown): Offer | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const label = str(o.label, LIMITS.offerLabel);
  if (!label) return null;
  const ends = str(o.endsAt, 40);
  // A plain date ("2026-10-20", or one saved as midnight UTC) means the whole
  // day in the US: it ends at 11:59 pm Pacific, never the evening before.
  const day = /^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.000)?Z)?$/.exec(ends);
  const when = day ? `${day[1]}T23:59:59-07:00` : ends;
  const endsAt = when && !Number.isNaN(Date.parse(when)) ? new Date(when).toISOString() : "";
  return { label, oldPrice: str(o.oldPrice, LIMITS.offerPrice), newPrice: str(o.newPrice, LIMITS.offerPrice), endsAt };
}

// An offer is shown only while it's real: no end date, or an end date still ahead.
export function activeOffer(site: SiteData, now = Date.now()): Offer | null {
  if (!site.offer) return null;
  if (site.offer.endsAt && Date.parse(site.offer.endsAt) <= now) return null;
  return site.offer;
}

// What each way of starting does to the page's look. The content is always the
// one approved in the Brain; only what shows and how it's laid out changes.
export function startLayout(mode: Exclude<StartMode, "">, design: PageDesign = "classic"): Pick<SiteData, "start" | "design" | "hidden"> {
  // Blank keeps the classic layout underneath: while the photo column is hidden
  // the page shows centered, and it takes its place as soon as it's shown.
  if (mode === "blank") return { start: "blank", design: "classic", hidden: [...HIDEABLE] };
  return { start: mode, design: mode === "ready" ? "classic" : design, hidden: [] };
}

// What the page still lacks to really sell — the chat asks for these, in order.
// The name every new project starts with ("Proyecto nuevo"): never a real
// business name, so the page shows the service instead until the owner gives one.
export function isPlaceholderName(name: string | null | undefined): boolean {
  return /^\s*(proyecto nuevo|new project)?\s*$/i.test(name ?? "");
}

// How a project is called in the panel's lists: its name, or — while it still
// has the placeholder ("Proyecto nuevo") — the service the Brain worked out, so
// several new projects can be told apart.
export function projectLabel(name: string, service?: string | null): string {
  const sv = (service || "").trim();
  if (!isPlaceholderName(name) || !sv) return name;
  const short = sv.length > 48 ? `${sv.slice(0, 47).trimEnd()}…` : sv;
  return `${short.charAt(0).toUpperCase()}${short.slice(1)}`;
}

export function missingForSales(opts: {
  category: string;
  whatsapp: string | null;
  site: SiteData;
  serviceCount: number;
  pricedServices: number;
}): string[] {
  const s = opts.site;
  const m: string[] = [];
  if (opts.serviceCount === 0) m.push("services");
  else if (opts.pricedServices === 0) m.push("prices");
  if (!s.ownerName) m.push("ownerName (the owner's first name, shown when they answer chats)");
  if (s.gallery.length === 0 && !s.coverUrl) m.push("photos");
  if (s.keyPoints.length === 0) m.push("keyPoints");
  if (!s.offer) m.push("offer (ask; it's fine to have none)");
  if (!s.reachMode) m.push("service area (in person in a city + miles, or online)");
  if (!s.hours) m.push("hours");
  if (s.steps.length === 0) m.push("steps (how they work)");
  if (s.faq.length === 0) m.push("faq");
  return m;
}

// ---------- Phones ----------
// Calling codes of the countries Sevrii owners are in most (NANP = "1").
const DIAL_CODES: Record<string, string> = {
  US: "1", CA: "1", PR: "1", DO: "1", MX: "52", CO: "57", ES: "34", AR: "54", PE: "51", CL: "56", VE: "58", EC: "593",
  GT: "502", SV: "503", HN: "504", NI: "505", CR: "506", PA: "507", CU: "53", BO: "591", PY: "595", UY: "598", BR: "55",
  GB: "44", FR: "33", DE: "49", IT: "39", PT: "351", NL: "31", BE: "32", CH: "41", IE: "353", AU: "61", NZ: "64",
};

// US-first: a 10-digit number gets +1; "+..." (or "00...") keeps its own
// country code. With the owner's country (ISO-2) outside North America, a
// national number gets that country's code instead: "300 123 4567" in
// Colombia is +573001234567, never a US number.
export function normalizePhone(input: string | null | undefined, country?: string): string | null {
  if (!input) return null;
  const raw = input.trim();
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (raw.startsWith("+")) {
    return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  }
  const cc = country ? DIAL_CODES[country.toUpperCase()] : undefined;
  if (cc && cc !== "1") {
    if (digits.startsWith("00")) {
      const intl = digits.slice(2);
      return intl.length >= 8 && intl.length <= 15 ? `+${intl}` : null;
    }
    const national = digits.replace(/^0+/, "");
    const full = national.startsWith(cc) && national.length >= cc.length + 8 ? national : `${cc}${national}`;
    return national.length >= 6 && full.length <= 15 ? `+${full}` : null;
  }
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return `+${digits}`;
  return null;
}

export function formatPhone(e164: string): string {
  const d = e164.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) {
    return `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  }
  return e164;
}

export function telHref(e164: string): string {
  return `tel:${e164}`;
}

export function smsHref(e164: string, body?: string): string {
  return body ? `sms:${e164}?&body=${encodeURIComponent(body)}` : `sms:${e164}`;
}

export function waHref(e164: string, text?: string): string {
  const d = e164.replace(/\D/g, "");
  return text ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : `https://wa.me/${d}`;
}

// ---------- Colors ----------
// Pick white or near-black text for a given background so buttons stay readable.
export function readableTextOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#ffffff";
  const n = parseInt(m[1], 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  // Contrast vs white = 1.05 / (L + 0.05); prefer white when it reaches 4.5:1.
  return 1.05 / (L + 0.05) >= 4.5 ? "#ffffff" : "#111111";
}

// What still blocks publishing. Empty array = ready.
export type PublishGap = "contact" | "services";

export function publishGaps(opts: {
  category: string;
  whatsapp: string | null;
  site: SiteData;
  serviceCount: number;
}): PublishGap[] {
  const gaps: PublishGap[] = [];
  if (!opts.site.chat && !opts.site.phone && !normalizePhone(opts.whatsapp)) gaps.push("contact");
  if (opts.serviceCount === 0) gaps.push("services");
  return gaps;
}

// ---------- Theme from the business color ----------
// The store template (same look as the Matheus Crédito page) derives its
// gradient and tints from one accent color.
type RGB = [number, number, number];
function hexToRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1], 16) : 0x234f36;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixRgb(c: RGB, target: RGB, t: number): RGB {
  return [0, 1, 2].map((i) => Math.round(c[i] + (target[i] - c[i]) * t)) as RGB;
}
const css = (c: RGB) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
const toHex = (c: RGB) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;

// WCAG relative luminance (0 = black, 1 = white).
function luminance(c: RGB): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
}

export function storeTheme(accent: string): Record<string, string> {
  const hex = /^#[0-9a-f]{6}$/i.test(accent) && accent.toLowerCase() !== "#122118" ? accent : "#234f36";
  const base = hexToRgb(hex);
  const W: RGB = [255, 255, 255];
  const K: RGB = [0, 0, 0];
  const light = mixRgb(base, W, 0.35);
  // Text on the accent gradient: white for dark/medium colors, near-black for
  // light ones (yellow, lime, sky…). Judged on the color where labels sit.
  const on = readableTextOn(toHex(mixRgb(base, K, 0.2)));
  const darkOn = on !== "#ffffff";
  // With dark text, the gradient's outer stops can't go so dark that the text
  // disappears there (keeps ≥ 4.5:1 against #111).
  const stop = (t: number): RGB => {
    let k = t;
    while (darkOn && k > 0 && luminance(mixRgb(base, K, k)) < 0.2) k = Math.max(0, k - 0.05);
    return mixRgb(base, K, k);
  };
  const stops: RGB[] = [mixRgb(base, W, 0.1), stop(0.45), stop(0.85)];
  // Same stops for text on white (prices, eyebrows), darkened only as far as
  // needed to stay readable (≥ 4.5:1 on white).
  const onWhite = (c: RGB): RGB => {
    let k = 0;
    while (k < 1 && luminance(mixRgb(c, K, k)) > 0.18) k = Math.min(1, k + 0.05);
    return mixRgb(c, K, k);
  };
  const textStops = [stops[0], mixRgb(base, K, 0.45), mixRgb(base, K, 0.85)].map(onWhite);
  const radial = (s: RGB[]) => `radial-gradient(ellipse 70% 300% at 50% 50%, ${css(s[0])} 0%, ${css(s[1])} 55%, ${css(s[2])} 100%)`;
  return {
    "--accent-grad": radial(stops),
    "--accent-text-grad": radial(textStops),
    "--accent-on": on,
    "--accent-grad-solid": css(base),
    "--header-grad": `radial-gradient(ellipse 70% 300% at 50% 50%, ${css(mixRgb(base, K, 0.55))} 0%, ${css(mixRgb(base, K, 0.75))} 55%, ${css(mixRgb(base, K, 0.95))} 100%)`,
    "--accent-bg": `rgba(${light[0]}, ${light[1]}, ${light[2]}, 0.13)`,
    "--accent-border": `rgba(${light[0]}, ${light[1]}, ${light[2]}, 0.4)`,
    "--surface": css(mixRgb(base, W, 0.94)),
    "--surface-2": css(mixRgb(base, W, 0.89)),
    "--accent-soft": css(mixRgb(base, W, 0.8)),
    "--accent-bright": css(mixRgb(base, W, 0.45)),
    "--accent-ink": css(onWhite(mixRgb(base, K, 0.35))),
  };
}

// A Meta pixel id is only digits (usually 15–16). Anything else → "".
export function cleanPixelId(v: unknown): string {
  const d = String(v ?? "").trim();
  return /^\d{8,20}$/.test(d) ? d : "";
}

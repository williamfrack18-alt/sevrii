"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import ChatWidget, { type ChatAgent } from "./ChatWidget";

type Lang = "es" | "en";

const UI = {
  es: { prev: "Foto anterior", next: "Siguiente", photo: (n: number) => `Ver foto ${n}`, video: "Ver video", slide: (s: string) => `Ver: ${s}`, ask: "Consultar" },
  en: { prev: "Previous photo", next: "Next", photo: (n: number) => `View photo ${n}`, video: "Watch video", slide: (s: string) => `View: ${s}`, ask: "Ask" },
};

export type MediaItem =
  | { kind: "video"; src: string; poster: string; label: string }
  | { kind: "photo"; src: string }
  | { kind: "slide"; tone: "service" | "offer"; kicker: string; title: string; price: string; text: string };

// Compact price for chips and thumbnails: the dollar amount when there is one
// ("$1,200", "$1.5k"), the owner's text when it's short, else "Ask".
// "desde $850" stays "desde $850" (the selector and the price card must say the
// same); compact (the small squares) shows it as "$850+".
const FROM = /^\s*(desde|a partir de|from|starting at)\b/i;
export function shortPrice(p: string, lang: Lang, compact = false): string {
  // Letters stuck to the "$" are the currency ("CA$25", "US$40", "MX$450"): kept.
  // The whole amount, with its thousands however they are written
  // ("$1.200.000", "$1,200.50"): never cut at the first dot.
  const AMOUNT = /(?<![A-Za-z])(?:[A-Z]{1,3})?\$\s?\d(?:[\d.,]*\d)?(?:\s?[kK]\b)?/g;
  const all = [...p.matchAll(AMOUNT)];
  const m = all[0];
  if (m) {
    const amt = m[0].replace(/\s/g, "");
    const from = FROM.exec(p.slice(0, m.index));
    // A range ("$150.000 a $250.000") is never shown as its lowest price alone.
    if (!from && all.length >= 2) return compact ? `${amt}+` : `${amt}–${all[all.length - 1][0].replace(/\s/g, "")}`;
    if (!from) return amt;
    return compact ? `${amt}+` : `${from[1].toLowerCase()} ${amt}`;
  }
  const s = p.trim();
  if (!s) return "";
  return s.length <= 14 ? s : UI[lang].ask;
}

// Main stage + small squares below it (video, the owner's photos and cards
// with each package and its price), like the Matheus page.
export function Gallery({ items, alt, empty, lang }: { items: MediaItem[]; alt: string; empty: React.ReactNode; lang: Lang }) {
  const [i, setI] = useState(0);
  const ui = UI[lang];
  if (items.length === 0) return <div className="gallery"><div className="stage">{empty}</div></div>;
  const cur = items[Math.min(i, items.length - 1)];
  const go = (d: number) => setI((n) => (n + d + items.length) % items.length);
  return (
    <div className="gallery">
      <div className="stage">
        {cur.kind === "video" ? (
          <>
            <video key={cur.src} src={cur.src} poster={cur.poster || undefined} controls playsInline preload="metadata" />
            <span className="stage-chip">▶ {cur.label}</span>
          </>
        ) : cur.kind === "photo" ? (
          // The whole photo always shows (never cut): a soft blurred copy fills the frame behind it.
          <>
            <span key={`b-${cur.src}`} className="stage-blur" style={{ backgroundImage: `url("${cur.src}")` }} aria-hidden="true" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img key={cur.src} src={cur.src} alt={alt} className="stage-fit" />
          </>
        ) : (
          <div className={`slide ${cur.tone}`}>
            <span className="stage-kicker">{cur.kicker}</span>
            <div className="slide-title">{cur.title}</div>
            {cur.price && <div className="slide-price">{cur.price}</div>}
            {cur.text && <p className="slide-text">{cur.text}</p>}
          </div>
        )}
        {items.length > 1 && (
          <>
            <button type="button" className="stage-nav prev" aria-label={ui.prev} onClick={() => go(-1)}><span aria-hidden>‹</span></button>
            <button type="button" className="stage-nav next" aria-label={ui.next} onClick={() => go(1)}><span aria-hidden>›</span></button>
            <span className="stage-count tabular">{Math.min(i, items.length - 1) + 1} / {items.length}</span>
          </>
        )}
      </div>
      {items.length > 1 && (
        <div className="thumbs-row">
        <button type="button" className="thumbs-nav" aria-label={ui.prev} onClick={() => go(-1)}><span aria-hidden>‹</span></button>
        <div className="thumbs">
          {items.map((m, n) => (
            <button
              key={n}
              type="button"
              aria-label={m.kind === "video" ? ui.video : m.kind === "photo" ? ui.photo(n + 1) : ui.slide(m.title)}
              aria-pressed={n === i}
              className={`thumb ${m.kind} ${m.kind === "slide" ? m.tone : ""} ${n === i ? "active" : ""}`}
              style={m.kind === "photo" ? { backgroundImage: `url("${m.src}")` } : m.kind === "video" && m.poster ? { backgroundImage: `url("${m.poster}")` } : undefined}
              onClick={() => setI(n)}
            >
              {m.kind === "video" ? <span className="thumb-play" aria-hidden>▶</span> : m.kind === "slide" ? <span className="thumb-price" aria-hidden>{m.tone === "offer" ? "%" : shortPrice(m.price, lang, true) || "•"}</span> : null}
            </button>
          ))}
        </div>
        <button type="button" className="thumbs-nav" aria-label={ui.next} onClick={() => go(1)}><span aria-hidden>›</span></button>
        </div>
      )}
    </div>
  );
}

// True once the offer's end time has passed (checked every second while open).
function useEnded(endsAt: string): boolean {
  const end = Date.parse(endsAt);
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    if (Number.isNaN(end)) return;
    const check = () => {
      if (Date.now() >= end) {
        setEnded(true);
        return true;
      }
      return false;
    };
    if (check()) return;
    const id = setInterval(() => {
      if (check()) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [end]);
  return ended;
}

// Counts down to the owner's real end date. Never resets; disappears at the end.
export function Countdown({ endsAt }: { endsAt: string }) {
  const end = Date.parse(endsAt);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (now === null || Number.isNaN(end) || now >= end) return null;
  const left = end - now;
  const d = Math.floor(left / 86400000);
  const h = Math.floor((left % 86400000) / 3600000);
  const m = Math.floor((left % 3600000) / 60000);
  const s = Math.floor((left % 60000) / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return <span className="tabular">{d > 0 ? `${d}d ` : ""}{pad(h)}:{pad(m)}:{pad(s)}</span>;
}

// Shows its children (an offer badge or band) only until the offer ends, so an
// offer that expires while the page is open goes away instead of freezing.
export function UntilOfferEnds({ endsAt, children }: { endsAt?: string | null; children: React.ReactNode }) {
  const ended = useEnded(endsAt || "");
  return ended ? null : <>{children}</>;
}

export type ChoiceService = { id: string; name: string; price: string; payHref?: string };

export function ChatIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z" />
      <path d="M8.5 12h.01M12 12h.01M15.5 12h.01" strokeWidth={3} />
    </svg>
  );
}

// Brings the visitor to the page chat, with the service already written.
export function ChatLink({ service, className, children }: { service?: string; className?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        window.dispatchEvent(new CustomEvent("sevrii:chat", { detail: service || "" }));
      }}
    >
      {children}
    </button>
  );
}

// Opens the chat's video call picker (the chat listens for "sevrii:video").
export function VideoLink({ className, children, now = false }: { className?: string; children: React.ReactNode; now?: boolean }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new CustomEvent("sevrii:video", { detail: now ? "now" : "pick" }))}>
      {children}
    </button>
  );
}

// Service picker + price + the chat, like the Matheus buy box: customers talk
// to the business right here (no calls or texts needed).
export function BuyActions({
  services,
  labels,
  chat,
  ctaNote,
  lang,
  chatOnly = false,
}: {
  // The packages are already listed under the photos (with their own buttons):
  // no picker or price box here, so the chat comes right up.
  chatOnly?: boolean;
  services: ChoiceService[];
  labels: { chooseLabel: string; selected: string; priceOnRequest: string; payNow: string };
  chat: { slug: string; businessName: string; logoUrl: string; ownerName: string; ownerPhoto: string; lang: Lang; campaign?: string; agent?: ChatAgent | null; hello?: string; signin?: { google: boolean } | null } | null;
  ctaNote: string;
  lang: Lang;
}) {
  const [sel, setSel] = useState(0);
  const [picked, setPicked] = useState<string | undefined>();
  // Several packages are already shown under the photos, each with its price
  // and button: repeating them here as a picker only pushed the chat down.
  const many = services.length > 1;
  const svc = chatOnly || many ? undefined : services[sel];

  return (
    <>
      {!chatOnly && !many && services.length > 1 && (
        <div className="selector">
          <div className="selector-label">{labels.chooseLabel}</div>
          <div className="chip-row">
            {services.map((s, n) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={n === sel}
                className={`chip ${n === sel ? "active" : ""}`}
                onClick={() => {
                  setSel(n);
                  setPicked(s.name);
                }}
              >
                {s.name}
                {s.price ? <span className="chip-price"> · {shortPrice(s.price, lang)}</span> : null}
              </button>
            ))}
          </div>
        </div>
      )}
      {svc && (
        <div className="price-box">
          <div className="price-box-k">{labels.selected}: <strong>{svc.name}</strong></div>
          <div className="price-box-v grad-text">{svc.price || labels.priceOnRequest}</div>
        </div>
      )}
      {svc?.payHref && (
        <a href={svc.payHref} className="btn block pay">
          💳 {labels.payNow}
        </a>
      )}
      {chat && (
        <div id="chat" className="buy-chat">
          <ChatWidget {...chat} pick={picked} />
        </div>
      )}
      {ctaNote && (
        <div className="micro">
          <span className="dot" /> {ctaNote}
        </div>
      )}
    </>
  );
}

// The buy box on the right (like the Matheus page): pick a package, see its
// price, pay it with its Sevrii link or ask about it in the page chat.
export type BuyItem = { id: string; name: string; price: string; payHref?: string };
export function BuyBox({
  items,
  lang,
  chat,
  reviews,
  labels,
}: {
  items: BuyItem[];
  lang: Lang;
  chat: boolean;
  reviews: boolean;
  labels: { choose: string; selected: string; priceOnRequest: string; pay: string; ask: string; write: string; seeReviews: string };
}) {
  const [sel, setSel] = useState(0);
  const cur = items[sel];
  const arrow = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
  const chatIcon = (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 20.5l1.6-5.4A8.4 8.4 0 1 1 21 11.5z" />
    </svg>
  );
  return (
    <div className="pb-buy">
      {items.length > 1 && (
        <div className="pb-sel">
          <div className="pb-sel-k">{labels.choose}</div>
          <div className="pb-chips">
            {items.map((s, n) => (
              <button key={s.id} type="button" aria-pressed={n === sel} className={`pb-chip${n === sel ? " on" : ""}`} onClick={() => setSel(n)}>
                {s.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {cur && (
        <div className="pb-note">
          <span>{labels.selected}</span>
          <strong>
            {cur.name} — {cur.price ? shortPrice(cur.price, lang) || cur.price : labels.priceOnRequest}
          </strong>
        </div>
      )}
      <div className="pb-ctas">
        {cur?.payHref ? (
          <a href={cur.payHref} className="pb-main">
            <span>
              {labels.pay} {cur.price ? shortPrice(cur.price, lang) || "" : ""}
            </span>
            {arrow}
          </a>
        ) : chat ? (
          <ChatLink service={cur?.name} className="pb-main">
            <span>{cur ? labels.ask : labels.write}</span>
            {arrow}
          </ChatLink>
        ) : null}
        {chat && cur?.payHref && (
          <ChatLink service={cur.name} className="pb-alt">
            {chatIcon} {labels.write}
          </ChatLink>
        )}
        {reviews && (!chat || !cur?.payHref) && (
          <a href="#resenas" className="pb-alt">
            {labels.seeReviews}
          </a>
        )}
      </div>
    </div>
  );
}

// The price carousel under the business details: one card per service or
// package (photo, price, name, what it includes) with its button. Works the
// same for several services with their prices or one service sold in packages.
export type PriceCard = { id: string; name: string; price: string; description: string; img: string; payHref?: string };
// The arrow in a white circle at the end of a package's button.
const BTN_ARROW = (
  <span className="pc-btn-ar" aria-hidden="true">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  </span>
);

export function PriceCarousel({
  items,
  title,
  labels,
  chat,
}: {
  items: PriceCard[];
  title: string;
  labels: { priceOnRequest: string; pay: string; ask: string; prev: string; next: string };
  chat: boolean;
}) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [edge, setEdge] = useState({ start: true, end: items.length <= 1 });
  useEffect(() => {
    if (!el) return;
    const on = () => setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 8 });
    on();
    el.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      el.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
  }, [el]);
  const go = (dir: number) => {
    if (!el) return;
    const card = el.querySelector<HTMLElement>(".pc-card");
    el.scrollBy({ left: dir * ((card?.offsetWidth ?? 260) + 14), behavior: "smooth" });
  };
  if (!items.length) return null;
  return (
    <div className="pc">
      <div className="pc-head">
        <span className="pc-title">{title}</span>
        {items.length > 1 && (
          <span className="pc-arrows">
            <button type="button" onClick={() => go(-1)} disabled={edge.start} aria-label={labels.prev}>‹</button>
            <button type="button" onClick={() => go(1)} disabled={edge.end} aria-label={labels.next}>›</button>
          </span>
        )}
      </div>
      <div className="pc-track" ref={setEl}>
        {items.map((s) => (
          <article key={s.id} className="pc-card">
            <div className={`pc-media${s.img ? "" : " grad"}`} style={s.img ? { backgroundImage: `url("${s.img}")` } : undefined}>
              <span className="pc-price">{s.price || labels.priceOnRequest}</span>
            </div>
            <div className="pc-body">
              <strong className="pc-name">{s.name}</strong>
              {s.description && <span className="pc-desc">{s.description}</span>}
              {s.payHref ? (
                <a href={s.payHref} className="pc-btn"><span>{labels.pay}</span>{BTN_ARROW}</a>
              ) : chat ? (
                <ChatLink service={s.name} className="pc-btn"><span>{labels.ask}</span>{BTN_ARROW}</ChatLink>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

// A long description keeps the buy box the same size: it shows the first lines
// and an arrow to read the rest.
export function ReadMore({ lang, max = 240, children }: { lang: Lang; max?: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;
  useIso(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setLong(el.scrollHeight > max + 24);
    check();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(check) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [max]);
  return (
    <div className={`readmore${long && !open ? " clamped" : ""}`}>
      <div ref={ref} className="readmore-body" style={long && !open ? { maxHeight: max } : undefined}>
        {children}
      </div>
      {long && (
        <button type="button" className="readmore-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? (lang === "en" ? "Show less" : "Ver menos") : lang === "en" ? "Read more" : "Leer más"}
          <span aria-hidden className={`readmore-arrow${open ? " up" : ""}`}>⌄</span>
        </button>
      )}
    </div>
  );
}

// The packages card on the right of the page: one tab per package, its price,
// what it includes and the button (pay with Sevrii, or ask in the chat).
export type PackageItem = { id: string; name: string; price: string; description: string; payHref?: string };
export function PackagesCard({
  items,
  lang,
  chat,
  labels,
}: {
  items: PackageItem[];
  lang: Lang;
  chat: boolean;
  labels: { priceOnRequest: string; continue: string; ask: string; safe: string };
}) {
  const [sel, setSel] = useState(0);
  if (!items.length) return null;
  const cur = items[Math.min(sel, items.length - 1)];
  const price = cur.price ? shortPrice(cur.price, lang) : "";
  return (
    <div className="pk-card">
      {items.length > 1 && (
        <div className="pk-tabs" role="tablist">
          {items.map((it, n) => (
            <button key={it.id} type="button" role="tab" aria-selected={n === sel} className={n === sel ? "on" : ""} onClick={() => setSel(n)}>
              {it.name}
            </button>
          ))}
        </div>
      )}
      <div className="pk-body">
        <div className="pk-top">
          <strong className="pk-name">{cur.name}</strong>
          <span className="pk-price">{cur.price || labels.priceOnRequest}</span>
        </div>
        {cur.description && <p className="pk-desc">{cur.description}</p>}
        {cur.payHref ? (
          <a href={cur.payHref} className="pk-btn">
            {labels.continue}
            {price ? ` · ${price}` : ""}
          </a>
        ) : chat ? (
          <ChatLink service={cur.name} className="pk-btn">
            {labels.ask}
          </ChatLink>
        ) : null}
        <span className="pk-safe">{labels.safe}</span>
      </div>
    </div>
  );
}

// A row of cards that slides sideways with arrows next to its heading.
export function ScrollRow({ head, children, labels, className = "" }: { head: React.ReactNode; children: React.ReactNode; labels: { prev: string; next: string }; className?: string }) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  useEffect(() => {
    if (!el) return;
    const on = () => setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 8 });
    on();
    el.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      el.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
  }, [el]);
  const go = (dir: number) => {
    if (!el) return;
    const card = el.firstElementChild as HTMLElement | null;
    el.scrollBy({ left: dir * ((card?.offsetWidth ?? 360) + 20), behavior: "smooth" });
  };
  return (
    <div className={`sr ${className}`}>
      <div className="sr-head">
        {head}
        {!(edge.start && edge.end) && (
          <span className="sr-arrows">
            <button type="button" onClick={() => go(-1)} disabled={edge.start} aria-label={labels.prev}>‹</button>
            <button type="button" onClick={() => go(1)} disabled={edge.end} aria-label={labels.next}>›</button>
          </span>
        )}
      </div>
      <div className="sr-track" ref={setEl}>
        {children}
      </div>
    </div>
  );
}

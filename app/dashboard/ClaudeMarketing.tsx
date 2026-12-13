"use client";

import { useEffect, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import type { ClientBusiness } from "./types";
import { useClaudeStatus } from "./useClaudeStatus";
import type { AdVideo } from "@/lib/adVideos";
import UpgradeModal from "./UpgradeModal";
import { attachVideoAction, getMarketingPanelAction, orderVideoAdAction, removeVideoAction, type MarketingPanel, type PanelOrder } from "@/app/adVideoActions";

// Marketing with Claude: Claude writes the strategy and the video ideas, the
// owner records and uploads the videos here, sets a budget, pays, and Sevrii
// runs the ads from its own Facebook/Instagram account.

const CARD = { background: "#FFFFFF", boxShadow: "0 1px 2px rgba(10,10,10,.04), 0 10px 30px -14px rgba(10,10,10,.14), 0 0 0 1px rgba(10,10,10,.05)" } as const;
const GREEN = "#15803D";
// A rough range for US local-service ads on Facebook/Instagram: $8–14 per
// 1,000 impressions, each person seeing it ~1.4–1.8 times, 0.8–1.5% clicking.
function adEstimate(budgetCents: number): { reach: string; clicks: string } | null {
  const usdBudget = budgetCents / 100;
  if (usdBudget < 1) return null;
  const nice = (n: number) => (n >= 1000 ? Math.round(n / 100) * 100 : n >= 100 ? Math.round(n / 10) * 10 : Math.max(1, Math.round(n))).toLocaleString("en-US");
  const impLow = (usdBudget / 14) * 1000;
  const impHigh = (usdBudget / 8) * 1000;
  return { reach: `${nice(impLow / 1.8)}–${nice(impHigh / 1.4)}`, clicks: `${nice(impLow * 0.008)}–${nice(impHigh * 0.015)}` };
}

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

const T = {
  es: {
    title: "Marketing",
    sub: "Tu estrategia, tus videos y tus anuncios. Claude los piensa contigo y Sevrii los publica en Facebook e Instagram.",
    askTitle: "Pídele a Claude tu estrategia",
    askText: "Copia esto en Claude (con Sevrii conectado). Claude revisa tu negocio, te arma la estrategia y te deja aquí las ideas de videos para grabar.",
    prompt: "Usa Sevrii y hazme una estrategia de marketing para mi negocio: a quién venderle, qué decir, cuánto invertir en anuncios y 3 ideas de videos cortos que yo pueda grabar con mi celular.",
    copy: "Copiar",
    copied: "¡Copiado!",
    openClaude: "Abrir Claude",
    connect: "Conectar Claude",
    askTextOn: "Copia esto y pégalo en Claude. Claude revisa tu negocio, te arma la estrategia y te deja aquí las ideas de videos para grabar.",
    on: "Conectado",
    steps: ["Estrategia con Claude", "Graba y sube tus videos", "Pon tu presupuesto"],
    plan: "Tu estrategia",
    updated: "Actualizada",
    customer: "Cliente ideal",
    message: "Mensaje clave",
    offer: "Oferta",
    budget: "Presupuesto recomendado",
    perDay: (d: string, n: number) => `${d} al día × ${n} días`,
    videosLink: "Ir a mis videos",
    orders: "Tus anuncios con Sevrii",
    noOrders: "Todavía no tienes anuncios. Sube un video y toca “Anunciar”.",
    status: { awaiting_payment: "Esperando pago", in_review: "Pagado · Sevrii lo está revisando", active: "Activo", paused: "Pausado", completed: "Terminado", stopped: "Detenido", rejected: "No aprobado", refunded: "No aprobado · dinero devuelto", failed: "No se pudo publicar" } as Record<string, string>,
    reach: "Lo vieron",
    clicks: "Entraron a tu página",
    spent: "Gastado",
    pay: "Pagar",
    vTitle: "Videos",
    vSub: "Graba las ideas que te dio Claude (o tus propios videos), súbelos aquí y anúncialos con el presupuesto que quieras.",
    upload: "Subir un video",
    uploading: "Subiendo…",
    tips: "Cómo grabar: celular en vertical, buena luz, que pase algo en los primeros 3 segundos, de 10 a 30 segundos y termina diciendo “escríbeme por el chat”.",
    idea: "Idea para grabar",
    uploaded: "Listo para anunciar",
    hook: "Primeros 3 segundos",
    script: "Qué decir o mostrar",
    shots: "Tomas",
    secs: (n: number) => `${n} s`,
    uploadThis: "Subir este video",
    remove: "Quitar",
    advertise: "Anunciar este video",
    adHeadline: "Título del anuncio",
    adText: "Texto del anuncio",
    daily: "Al día (USD)",
    days: "Días",
    ads: "Anuncios",
    fee: (p: number) => `Sevrii (${p}%)`,
    total: "Total",
    payBtn: (t: string) => `Pagar ${t} y anunciar`,
    note: "Sevrii revisa el anuncio y lo publica desde su cuenta de Facebook e Instagram, llevando la gente a tu página. Si no se aprueba, te devolvemos todo.",
    estimate: (r: string, c: string) => `Estimado: ${r} personas podrían verlo y ${c} entrar a tu página.`,
    estimateNote: "Es un cálculo aproximado para negocios como el tuyo, no una garantía.",
    cancel: "Cancelar",
    off: "La publicidad con Sevrii se activa muy pronto.",
    unpublished: "Publica tu página antes de anunciarla.",
    noVideos: "Aún no hay videos. Pídele a Claude ideas de videos o sube uno tuyo.",
    err: { video: "Sube el video primero.", days: "Elige entre 3 y 60 días.", daily: "Pon al menos $2 al día.", budget: "El total de anuncios debe ser entre $20 y $5,000.", text: "Escribe el título y el texto del anuncio.", rate: "Demasiados pedidos hoy. Intenta mañana.", failed: "No pudimos crear el pago. Intenta de nuevo.", off: "La publicidad con Sevrii se activa muy pronto.", unpublished: "Publica tu página antes de anunciarla.", auth: "Vuelve a iniciar sesión.", upload: "No se pudo subir el video (máx. 200 MB, MP4 o MOV).", plan: "Los anuncios con Sevrii son del plan Starter." } as Record<string, string>,
    paid: "¡Pago recibido! Sevrii está revisando tu anuncio.",
  },
  en: {
    title: "Marketing",
    sub: "Your strategy, your videos and your ads. Claude plans them with you and Sevrii runs them on Facebook and Instagram.",
    askTitle: "Ask Claude for your strategy",
    askText: "Copy this into Claude (with Sevrii connected). Claude reviews your business, builds your strategy and leaves the video ideas to record here.",
    prompt: "Use Sevrii and make a marketing strategy for my business: who to sell to, what to say, how much to spend on ads, and 3 short video ideas I can record with my phone.",
    copy: "Copy",
    copied: "Copied!",
    openClaude: "Open Claude",
    connect: "Connect Claude",
    askTextOn: "Copy this and paste it into Claude. Claude reviews your business, builds your strategy and leaves the video ideas to record here.",
    on: "Connected",
    steps: ["Strategy with Claude", "Record and upload your videos", "Set your budget"],
    plan: "Your strategy",
    updated: "Updated",
    customer: "Ideal customer",
    message: "Key message",
    offer: "Offer",
    budget: "Recommended budget",
    perDay: (d: string, n: number) => `${d} a day × ${n} days`,
    videosLink: "Go to my videos",
    orders: "Your ads with Sevrii",
    noOrders: "No ads yet. Upload a video and tap “Advertise”.",
    status: { awaiting_payment: "Waiting for payment", in_review: "Paid · Sevrii is reviewing it", active: "Running", paused: "Paused", completed: "Finished", stopped: "Stopped", rejected: "Not approved", refunded: "Not approved · refunded", failed: "Couldn't publish" } as Record<string, string>,
    reach: "Reached",
    clicks: "Visited your page",
    spent: "Spent",
    pay: "Pay",
    vTitle: "Videos",
    vSub: "Record the ideas Claude gave you (or your own videos), upload them here and advertise them with the budget you want.",
    upload: "Upload a video",
    uploading: "Uploading…",
    tips: "How to record: phone vertical, good light, something happens in the first 3 seconds, 10 to 30 seconds, and end with “message me in the chat”.",
    idea: "Idea to record",
    uploaded: "Ready to advertise",
    hook: "First 3 seconds",
    script: "What to say or show",
    shots: "Shots",
    secs: (n: number) => `${n}s`,
    uploadThis: "Upload this video",
    remove: "Remove",
    advertise: "Advertise this video",
    adHeadline: "Ad headline",
    adText: "Ad text",
    daily: "Per day (USD)",
    days: "Days",
    ads: "Ads",
    fee: (p: number) => `Sevrii (${p}%)`,
    total: "Total",
    payBtn: (t: string) => `Pay ${t} and advertise`,
    note: "Sevrii reviews the ad and runs it from its Facebook and Instagram account, sending people to your page. If it isn't approved, you get everything back.",
    estimate: (r: string, c: string) => `Estimate: ${r} people could see it and ${c} visit your page.`,
    estimateNote: "A rough estimate for businesses like yours, not a guarantee.",
    cancel: "Cancel",
    off: "Advertising with Sevrii turns on very soon.",
    unpublished: "Publish your page before advertising it.",
    noVideos: "No videos yet. Ask Claude for video ideas or upload your own.",
    err: { video: "Upload the video first.", days: "Choose 3 to 60 days.", daily: "Use at least $2 a day.", budget: "Total ads must be between $20 and $5,000.", text: "Write the ad headline and text.", rate: "Too many orders today. Try tomorrow.", failed: "We couldn't create the payment. Try again.", off: "Advertising with Sevrii turns on very soon.", unpublished: "Publish your page before advertising it.", auth: "Sign in again.", upload: "Couldn't upload the video (max 200 MB, MP4 or MOV).", plan: "Ads with Sevrii are part of the Starter plan." } as Record<string, string>,
    paid: "Payment received! Sevrii is reviewing your ad.",
  },
};
type TT = (typeof T)["es"];

export default function ClaudeMarketing({ business, lang, section, onSection, onClaude, onPlans }: { business: ClientBusiness; lang: "es" | "en"; section: "hub" | "videos"; onSection: (s: "hub" | "videos") => void; onClaude: () => void; onPlans?: () => void }) {
  const t = T[lang];
  const [data, setData] = useState<MarketingPanel | null>(null);
  const [paidMsg, setPaidMsg] = useState(false);
  const load = () => getMarketingPanelAction().then(setData).catch(() => setData(null));
  useEffect(() => {
    load();
    try {
      if (new URLSearchParams(window.location.search).get("anuncio") === "pagado") setPaidMsg(true);
    } catch {}
  }, [business.id]);

  return (
    <div className="min-h-screen px-4 md:px-10 pb-8 md:pb-12 pearl-page pt-5 md:pt-10">
      <div className="max-w-[1100px] mx-auto flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          {section === "videos" ? (
            <button type="button" onClick={() => onSection("hub")} className="pearl-eyebrow self-start">
              ← {t.title}
            </button>
          ) : (
            <span className="pearl-eyebrow">{t.title}</span>
          )}
          <h1 className="pearl-title">{section === "videos" ? t.vTitle : t.title}</h1>
          <p className="text-[14.5px] text-psub max-w-[680px] leading-relaxed">{section === "videos" ? t.vSub : t.sub}</p>
        </div>
        {paidMsg && (
          <div className="rounded-2xl px-4 py-3 text-[14px] font-medium" style={{ background: "#DCFCE7", color: GREEN }}>
            ✓ {t.paid}
          </div>
        )}
        {!data ? (
          <div className="h-40 rounded-[24px] animate-pulse" style={{ background: "rgba(10,10,10,.05)" }} />
        ) : section === "videos" ? (
          <Videos t={t} data={data} business={business} onData={setData} reload={load} lang={lang} onPlans={onPlans} />
        ) : (
          <Hub t={t} data={data} onVideos={() => onSection("videos")} onClaude={onClaude} />
        )}
      </div>
    </div>
  );
}

function Hub({ t, data, onVideos, onClaude }: { t: TT; data: MarketingPanel; onVideos: () => void; onClaude: () => void }) {
  const { connected: claudeOn } = useClaudeStatus();
  const [copied, setCopied] = useState(false);
  const plan = data.plan;
  const uploaded = data.videos.filter((v) => v.status === "uploaded").length;
  const step = !plan ? 0 : uploaded === 0 ? 1 : data.orders.some((o) => o.status !== "awaiting_payment") ? 3 : 2;
  async function copy() {
    try {
      await navigator.clipboard.writeText(t.prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  }
  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {t.steps.map((s, i) => (
          <button key={s} type="button" onClick={i > 0 ? onVideos : undefined} className="rounded-[20px] p-4 flex items-center gap-3 text-left" style={{ ...CARD, boxShadow: i === step ? `0 0 0 2px ${GREEN}` : CARD.boxShadow, cursor: i > 0 ? "pointer" : "default" }}>
            <span className="h-8 w-8 rounded-full flex items-center justify-center text-[14px] font-semibold shrink-0" style={i < step ? { background: GREEN, color: "#fff" } : { background: "rgba(21,128,61,.1)", color: GREEN }}>
              {i < step ? "✓" : i + 1}
            </span>
            <span className="text-[14.5px] font-medium text-[#0A0A0A]">{s}</span>
          </button>
        ))}
      </div>

      {!plan ? (
        <div className="glow-card p-6 md:p-10 flex flex-col gap-5">
          <div className="glow-n">
            Claude
            {claudeOn && (
              <span className="glow-tag inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: "#3ddc84", boxShadow: "0 0 8px #3ddc84" }} />
                {t.on}
              </span>
            )}
          </div>
          <h2 className="glow-h !text-[30px] md:!text-[40px]">{t.askTitle}</h2>
          <p className="glow-lead">{claudeOn ? t.askTextOn : t.askText}</p>
          <div className="glow-box p-4 flex flex-col md:flex-row gap-3 md:items-center">
            <p className="text-[15px] leading-relaxed text-white grow">“{t.prompt}”</p>
            <button type="button" onClick={copy} className="glow-btn shrink-0 !h-11">
              {copied ? t.copied : t.copy}
            </button>
          </div>
          <div className="flex flex-wrap gap-3">
            <a href="https://claude.ai/new" target="_blank" rel="noopener noreferrer" className={claudeOn ? "glow-btn" : "glow-ghost"}>
              {t.openClaude} ↗
            </a>
            {claudeOn === false && (
              <button type="button" onClick={onClaude} className="glow-ghost">
                {t.connect}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-4">
          <div className="rounded-[24px] p-6 flex flex-col gap-4" style={CARD}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[19px] font-semibold text-[#0A0A0A]">{t.plan}</h2>
              <span className="text-[12px] text-[#71717A]">
                {t.updated} {new Date(plan.updatedAt).toLocaleDateString()}
              </span>
            </div>
            <p className="text-[15px] leading-relaxed text-[#27272A] whitespace-pre-wrap">{plan.summary}</p>
            {[
              [t.customer, plan.idealCustomer],
              [t.message, plan.keyMessage],
              [t.offer, plan.offerIdea],
            ]
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k} className="border-t border-black/[0.06] pt-3">
                  <div className="text-[12px] font-semibold uppercase tracking-[0.05em] text-[#71717A]">{k}</div>
                  <div className="text-[14.5px] text-[#0A0A0A] mt-1">{v}</div>
                </div>
              ))}
          </div>
          <div className="glow-card p-6 flex flex-col gap-3">
            <div className="glow-n !text-[13px]">{t.budget}</div>
            <div className="text-[34px] font-[330] text-white leading-none">{plan.dailyUsd && plan.days ? usd(Math.round(plan.dailyUsd * 100) * plan.days) : "—"}</div>
            {plan.dailyUsd && plan.days ? <div className="text-[14px] text-white/70">{t.perDay(usd(Math.round(plan.dailyUsd * 100)), plan.days)}</div> : null}
            {plan.budgetWhy && <p className="text-[13.5px] leading-relaxed text-white/70">{plan.budgetWhy}</p>}
            <button type="button" onClick={onVideos} className="glow-btn mt-2 self-start">
              {t.videosLink} →
            </button>
          </div>
        </div>
      )}

      <Orders t={t} orders={data.orders} />
    </>
  );
}

function Orders({ t, orders }: { t: TT; orders: PanelOrder[] }) {
  return (
    <div className="rounded-[24px] p-5 md:p-6" style={CARD}>
      <h2 className="text-[17px] font-semibold text-[#0A0A0A] mb-3">{t.orders}</h2>
      {orders.length === 0 ? (
        <p className="text-[14px] text-[#52525B]">{t.noOrders}</p>
      ) : (
        <ul className="flex flex-col">
          {orders.map((o) => (
            <li key={o.id} className="py-3 border-t border-black/[0.06] first:border-t-0 flex flex-col md:flex-row md:items-center gap-2 md:gap-4">
              <div className="min-w-0 grow">
                <div className="text-[15px] font-medium text-[#0A0A0A] truncate">
                  {o.video ? "🎬 " : "🖼️ "}
                  {o.headline}
                </div>
                <div className="text-[12.5px] text-[#71717A]">
                  {t.status[o.status] ?? o.status} · {usd(o.budgetCents)} · {o.days} d{o.note && (o.status === "refunded" || o.status === "stopped") ? ` · ${o.note}` : ""}
                </div>
              </div>
              {o.stats && (
                <div className="flex gap-4 text-[12.5px] text-[#3F3F46] shrink-0">
                  <span>{t.reach}: <b>{o.stats.reach.toLocaleString()}</b></span>
                  <span>{t.clicks}: <b>{o.stats.clicks.toLocaleString()}</b></span>
                  <span>{t.spent}: <b>${o.stats.spend.toFixed(2)}</b></span>
                </div>
              )}
              {o.checkoutUrl && (
                <a href={o.checkoutUrl} className="h-9 px-4 rounded-full text-[13px] font-semibold text-white self-start md:self-auto inline-flex items-center" style={{ background: GREEN }}>
                  {t.pay}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Videos({ t, data, business, onData, reload, lang, onPlans }: { t: TT; data: MarketingPanel; business: ClientBusiness; onData: (d: MarketingPanel) => void; reload: () => void; lang: "es" | "en"; onPlans?: () => void }) {
  const [upgrade, setUpgrade] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [adFor, setAdFor] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const target = useRef<string | undefined>(undefined);

  function pick(ideaId?: string) {
    target.current = ideaId;
    setErr("");
    fileRef.current?.click();
  }
  async function onFile(f: File | undefined) {
    if (!f) return;
    const key = target.current || "new";
    setBusy(key);
    try {
      if (f.size > 200 * 1024 * 1024 || !/^video\/(mp4|quicktime|webm)$/.test(f.type || "video/mp4")) throw new Error("type");
      const ext = /\.mov$/i.test(f.name) || f.type === "video/quicktime" ? "mov" : f.type === "video/webm" ? "webm" : "mp4";
      const blob = await upload(`stores/${business.id}/video-${Date.now()}.${ext}`, f, { access: "public", handleUploadUrl: "/api/upload", multipart: f.size > 30 * 1024 * 1024 });
      const vids = await attachVideoAction(blob.url, target.current, f.name.replace(/\.[^.]+$/, ""));
      if (!vids) throw new Error("save");
      onData({ ...data, videos: vids });
      if (target.current) setAdFor(target.current);
    } catch {
      setErr(t.err.upload);
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }
  async function remove(id: string) {
    const vids = await removeVideoAction(id);
    if (vids) onData({ ...data, videos: vids });
  }

  const ideas = data.videos.filter((v) => v.status === "idea");
  const ready = data.videos.filter((v) => v.status === "uploaded");
  return (
    <>
      {upgrade && <UpgradeModal feature="marketing" lang={lang} onPlans={() => { setUpgrade(false); onPlans?.(); }} onClose={() => setUpgrade(false)} />}
      <input ref={fileRef} type="file" accept="video/mp4,video/quicktime,video/webm" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      <div className="flex flex-col md:flex-row gap-3 md:items-center">
        <button type="button" onClick={() => pick()} disabled={busy !== null} className="h-11 px-5 rounded-full text-[14.5px] font-semibold text-white self-start disabled:opacity-60" style={{ background: GREEN }}>
          {busy === "new" ? t.uploading : `＋ ${t.upload}`}
        </button>
        <p className="text-[13px] text-[#52525B] leading-relaxed">{t.tips}</p>
      </div>
      {err && <p className="text-[13.5px] text-red-600">{err}</p>}
      {!data.adsReady && <p className="text-[13.5px] rounded-xl px-4 py-2.5" style={{ background: "#FEF3C7", color: "#92400E" }}>{t.off}</p>}

      {ready.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {ready.map((v) => (
            <div key={v.id} className="rounded-[24px] p-4 flex flex-col gap-3" style={CARD}>
              <div className="flex gap-4">
                <video src={v.videoUrl} controls playsInline preload="metadata" className="w-[130px] aspect-[9/16] rounded-xl bg-black object-cover shrink-0" />
                <div className="min-w-0 flex flex-col gap-1.5">
                  <span className="self-start text-[11.5px] font-semibold px-2.5 py-1 rounded-full" style={{ background: "#DCFCE7", color: GREEN }}>
                    {t.uploaded}
                  </span>
                  <b className="text-[16px] text-[#0A0A0A]">{v.title}</b>
                  {v.headline && <span className="text-[13px] text-[#52525B]">{v.headline}</span>}
                  <div className="flex gap-3 mt-auto">
                    <button type="button" onClick={() => (data.paid ? setAdFor(adFor === v.id ? null : v.id) : setUpgrade(true))} className="h-10 px-4 rounded-full text-[13.5px] font-semibold text-white" style={{ background: GREEN }}>
                      📣 {t.advertise}
                    </button>
                    <button type="button" onClick={() => remove(v.id)} className="text-[12.5px] text-[#71717A] underline underline-offset-4">
                      {t.remove}
                    </button>
                  </div>
                </div>
              </div>
              {adFor === v.id && <AdForm t={t} v={v} data={data} onDone={reload} onCancel={() => setAdFor(null)} />}
            </div>
          ))}
        </div>
      )}

      {ideas.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {ideas.map((v) => (
            <div key={v.id} className="rounded-[24px] p-5 flex flex-col gap-3" style={CARD}>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11.5px] font-semibold px-2.5 py-1 rounded-full" style={{ background: "rgba(10,10,10,.06)", color: "#3F3F46" }}>
                  {t.idea}
                </span>
                {v.kind && <span className="text-[11.5px] text-[#71717A]">{v.kind}</span>}
                <span className="text-[11.5px] text-[#71717A] ml-auto">⏱ {t.secs(v.durationSec)}</span>
              </div>
              <b className="text-[17px] text-[#0A0A0A] leading-snug">{v.title}</b>
              {v.hook && (
                <div className="rounded-xl px-3 py-2.5" style={{ background: "#F3FAF5" }}>
                  <div className="text-[11.5px] font-semibold uppercase tracking-[0.05em]" style={{ color: GREEN }}>{t.hook}</div>
                  <div className="text-[14px] text-[#0A0A0A] mt-0.5">{v.hook}</div>
                </div>
              )}
              {v.script && (
                <details className="text-[14px] text-[#27272A]">
                  <summary className="cursor-pointer font-medium">{t.script}</summary>
                  <p className="mt-2 whitespace-pre-wrap leading-relaxed">{v.script}</p>
                </details>
              )}
              {v.shots.length > 0 && (
                <div>
                  <div className="text-[12px] font-semibold text-[#71717A] mb-1">{t.shots}</div>
                  <ol className="list-decimal pl-5 text-[13.5px] text-[#3F3F46] flex flex-col gap-0.5">
                    {v.shots.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </div>
              )}
              <div className="flex items-center gap-3 mt-1">
                <button type="button" onClick={() => pick(v.id)} disabled={busy !== null} className="h-10 px-4 rounded-full text-[13.5px] font-semibold text-white disabled:opacity-60" style={{ background: "#0A0A0A" }}>
                  {busy === v.id ? t.uploading : `⬆ ${t.uploadThis}`}
                </button>
                <button type="button" onClick={() => remove(v.id)} className="text-[12.5px] text-[#71717A] underline underline-offset-4">
                  {t.remove}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {data.videos.length === 0 && (
        <div className="rounded-[24px] p-6 text-[14.5px] text-[#52525B]" style={CARD}>
          {t.noVideos}
        </div>
      )}
    </>
  );
}

function AdForm({ t, v, data, onDone, onCancel }: { t: TT; v: AdVideo; data: MarketingPanel; onDone: () => void; onCancel: () => void }) {
  const [headline, setHeadline] = useState(v.headline);
  const [text, setText] = useState(v.primaryText);
  const [daily, setDaily] = useState(String(data.plan?.dailyUsd ?? 5));
  const [days, setDays] = useState(String(data.plan?.days ?? 7));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const dailyCents = Math.round((Number(daily) || 0) * 100);
  const n = Math.round(Number(days) || 0);
  const budget = dailyCents * n;
  const fee = Math.round((budget * data.feePct) / 100);
  const est = adEstimate(budget);
  async function go() {
    setErr("");
    setBusy(true);
    try {
      const r = await orderVideoAdAction({ videoId: v.id, dailyUsd: Number(daily), days: n, headline, primaryText: text });
      if (r.ok) {
        window.location.href = r.url;
        return;
      }
      setErr(t.err[r.error] ?? t.err.failed);
      onDone();
    } catch {
      setErr(t.err.failed);
    }
    setBusy(false);
  }
  const blocked = !data.adsReady ? t.off : !data.published ? t.unpublished : "";
  return (
    <div className="rounded-2xl p-4 flex flex-col gap-3" style={{ background: "#F8F6F1" }}>
      <label className="flex flex-col gap-1 text-[12.5px] font-medium text-[#3F3F46]">
        {t.adHeadline}
        <input value={headline} onChange={(e) => setHeadline(e.target.value.slice(0, 60))} className="h-10 rounded-xl border border-black/10 bg-white px-3 text-[14px] font-normal text-[#0A0A0A]" />
      </label>
      <label className="flex flex-col gap-1 text-[12.5px] font-medium text-[#3F3F46]">
        {t.adText}
        <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, 500))} rows={3} className="rounded-xl border border-black/10 bg-white px-3 py-2 text-[14px] font-normal text-[#0A0A0A]" />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-[12.5px] font-medium text-[#3F3F46]">
          {t.daily}
          <input inputMode="decimal" value={daily} onChange={(e) => setDaily(e.target.value.replace(/[^\d.]/g, "").slice(0, 6))} className="h-10 rounded-xl border border-black/10 bg-white px-3 text-[14px] font-normal text-[#0A0A0A]" />
        </label>
        <label className="flex flex-col gap-1 text-[12.5px] font-medium text-[#3F3F46]">
          {t.days}
          <input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, "").slice(0, 2))} className="h-10 rounded-xl border border-black/10 bg-white px-3 text-[14px] font-normal text-[#0A0A0A]" />
        </label>
      </div>
      <div className="text-[13.5px] text-[#3F3F46] flex flex-col gap-1">
        <div className="flex justify-between"><span>{t.ads}</span><span>{usd(budget)}</span></div>
        <div className="flex justify-between"><span>{t.fee(data.feePct)}</span><span>{usd(fee)}</span></div>
        <div className="flex justify-between font-semibold text-[#0A0A0A] border-t border-black/10 pt-1"><span>{t.total}</span><span>{usd(budget + fee)}</span></div>
      </div>
      {est && (
        <div className="text-[13px] rounded-xl px-3 py-2 bg-white border border-black/[0.06] text-[#3F3F46]">
          {t.estimate(est.reach, est.clicks)}
          <span className="block text-[11.5px] text-[#71717A]">{t.estimateNote}</span>
        </div>
      )}
      {err && <p className="text-[13px] text-red-600">{err}</p>}
      {blocked && <p className="text-[13px]" style={{ color: "#92400E" }}>{blocked}</p>}
      <div className="flex gap-3 items-center">
        <button type="button" onClick={go} disabled={busy || Boolean(blocked) || budget <= 0} className="h-11 px-5 rounded-full text-[14px] font-semibold text-white disabled:opacity-50" style={{ background: GREEN }}>
          {t.payBtn(usd(budget + fee))}
        </button>
        <button type="button" onClick={onCancel} className="text-[13px] text-[#52525B] underline underline-offset-4">
          {t.cancel}
        </button>
      </div>
      <p className="text-[12px] text-[#71717A] leading-relaxed">{t.note}</p>
    </div>
  );
}

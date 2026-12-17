import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { isStaffAdmin } from "@/lib/billing";
import { getBusinessById } from "@/lib/db";
import { adArea, adsReady, adsTestMode, feePct, listAdOrdersByStatus, refreshAdStats, type AdOrder } from "@/lib/sevriiAds";
import { siteUrl } from "@/lib/billing";
import { adStatsAction, approveAdAction, rejectAdAction, stopAdAction } from "./actions";

// "Publicidad con Sevrii": paid ads waiting for a Sevrii admin, and the ones running.
export const metadata = { title: "Sevrii · Anuncios", robots: { index: false } };
export const dynamic = "force-dynamic";

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");

const INPUT = "h-10 min-w-0 rounded-full border border-[#D4D4D8] px-4 text-[13.5px]";

async function Card({ o, review }: { o: AdOrder; review?: boolean }) {
  const b = await getBusinessById(o.businessId);
  const manual = !adsReady();
  const pageUrl = b ? `${siteUrl()}/site/${b.slug}` : "";
  return (
    <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4 md:p-5 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-5">
      <div className="flex flex-col gap-2">
        {o.imageUrl ? <img src={o.imageUrl} alt="" className="w-full aspect-square object-cover rounded-xl bg-[#F4F4F5]" /> : <div className="w-full aspect-square rounded-xl bg-[#F4F4F5]" />}
        {b && (
          <a href={`/site/${b.slug}`} target="_blank" rel="noreferrer" className="text-[13px] underline underline-offset-4 text-[#52525B]">
            Ver página de {b.name} ↗
          </a>
        )}
      </div>
      <div className="min-w-0 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
          <span className="font-semibold text-[14px]">{b?.name ?? o.businessId}</span>
          <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5]">{o.status}</span>
          <span className="text-[#71717A]">{o.id}</span>
        </div>
        <div className="rounded-xl bg-[#FAFAF9] border border-[#EEE] p-3">
          <p className="text-[14px] whitespace-pre-wrap">{o.primaryText}</p>
          <p className="mt-2 text-[15px] font-semibold">{o.headline}</p>
          {o.description && <p className="text-[13px] text-[#52525B]">{o.description}</p>}
        </div>
        <div className="text-[13.5px] text-[#3F3F46] flex flex-wrap gap-x-5 gap-y-1">
          <span>Anuncios: <b>{usd(o.budgetCents)}</b></span>
          <span>Sevrii: <b>{usd(o.feeCents)}</b></span>
          <span>Total cobrado: <b>{usd(o.budgetCents + o.feeCents)}</b></span>
          <span>{o.days} días</span>
          <span>Al día: <b>{usd(Math.floor(o.budgetCents / Math.max(1, o.days)))}</b></span>
          {b && <span>Zona: <b>{adArea(b, o.radiusMiles)}</b></span>}
          {o.special !== "none" && <span className="text-[#B45309]">Categoría especial: {o.special}</span>}
          <span>Pagado: {when(o.paidAt)}</span>
          {o.endsAt && <span>Termina: {when(o.endsAt)}</span>}
        </div>
        {(review || o.status === "active") && (
          <div className="text-[13px] flex flex-wrap gap-x-4 gap-y-1">
            {o.videoUrl && (
              <a href={o.videoUrl} target="_blank" rel="noreferrer" download className="underline underline-offset-4 text-[#15803D]">
                Descargar video ↓
              </a>
            )}
            {pageUrl && <span className="text-[#52525B] break-all">Link del anuncio: {pageUrl}</span>}
            {o.meta.link && (
              <a href={o.meta.link} target="_blank" rel="noreferrer" className="underline underline-offset-4 text-[#15803D]">
                Ver campaña en Meta ↗
              </a>
            )}
          </div>
        )}
        {o.flags.length > 0 && (
          <div className="text-[13px] rounded-lg px-3 py-2" style={{ background: "#FEF3C7", color: "#92400E" }}>
            Revisa: {o.flags.join(" · ")}
          </div>
        )}
        {o.note && <div className="text-[13px] text-[#B42318]">{o.note}</div>}
        {(o.meta.campaignId || o.meta.manual) && (
          <div className="text-[13px] text-[#3F3F46]">
            Alcance {o.stats.reach ?? 0} · Impresiones {o.stats.impressions ?? 0} · Clics {o.stats.clicks ?? 0} · Gastado ${(o.stats.spend ?? 0).toFixed(2)}
            {o.stats.review ? ` · Meta: ${o.stats.review}` : ""}
            {o.meta.manual && ` · Actualizado: ${when(o.stats.at ?? null)}`}
          </div>
        )}
        {o.meta.manual && ["active", "paused", "completed"].includes(o.status) && (
          <form action={adStatsAction} className="flex flex-col gap-2 pt-1">
            <input type="hidden" name="id" value={o.id} />
            <span className="text-[12.5px] text-[#52525B]">Números de Meta (Administrador de anuncios). El cliente los ve en su Marketing.</span>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
              <input name="spend" inputMode="decimal" placeholder="Gastado $" defaultValue={o.stats.spend ?? ""} className={INPUT} />
              <input name="impressions" inputMode="numeric" placeholder="Impresiones" defaultValue={o.stats.impressions ?? ""} className={INPUT} />
              <input name="reach" inputMode="numeric" placeholder="Alcance" defaultValue={o.stats.reach ?? ""} className={INPUT} />
              <input name="clicks" inputMode="numeric" placeholder="Clics" defaultValue={o.stats.clicks ?? ""} className={INPUT} />
              <button type="submit" className="h-10 px-4 rounded-full text-[13.5px] font-semibold text-white" style={{ background: "#15803D" }}>
                Guardar números
              </button>
            </div>
          </form>
        )}
        {["active", "paused"].includes(o.status) && (o.meta.campaignId || o.meta.manual) && (
          <form action={stopAdAction} className="flex flex-col md:flex-row gap-2 md:items-center">
            <input type="hidden" name="id" value={o.id} />
            <input name="note" placeholder="Motivo para detenerlo (lo verá el cliente)" className={`${INPUT} grow`} />
            {o.meta.manual && <input name="spend" inputMode="decimal" placeholder="Gastado final $" defaultValue={o.stats.spend ?? ""} required className={`${INPUT} md:w-[150px]`} />}
            <button type="submit" className="h-10 px-4 rounded-full text-[13.5px] font-medium border border-[#D4D4D8]">
              {o.meta.manual ? "Ya la pausé en Meta: devolver lo no gastado" : "Detener y devolver lo no gastado"}
            </button>
          </form>
        )}
        {review && (
          <div className="flex flex-col gap-2 pt-1">
            <form action={approveAdAction} className="flex flex-col md:flex-row gap-2 md:items-center">
              <input type="hidden" name="id" value={o.id} />
              {manual && (
                <select name="channel" defaultValue="meta" className={`${INPUT} md:w-[190px]`} aria-label="Canal">
                  <option value="meta">Instagram y Facebook</option>
                  <option value="google">Google (búsquedas)</option>
                </select>
              )}
              {manual && <input name="link" placeholder="Link de la campaña (opcional)" className={`${INPUT} grow`} />}
              <button type="submit" className="h-10 px-5 rounded-full text-[14px] font-semibold text-white whitespace-nowrap" style={{ background: "#15803D" }}>
                {manual ? "Ya la creé: marcar activa" : "Aprobar y publicar"}
              </button>
            </form>
            <form action={rejectAdAction} className="flex flex-col md:flex-row gap-2 md:items-center">
              <input type="hidden" name="id" value={o.id} />
              <input name="note" placeholder="Motivo (lo verá el cliente)" className="h-10 grow min-w-0 rounded-full border border-[#D4D4D8] px-4 text-[13.5px]" />
              <button type="submit" className="h-10 px-4 rounded-full text-[13.5px] font-medium border border-[#D4D4D8] whitespace-nowrap">
                Rechazar y devolver
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

export default async function AdsAdminPage() {
  const user = await getCurrentUser();
  if (!user || !isStaffAdmin(user)) notFound();
  const toReview = await listAdOrdersByStatus(["in_review", "failed"]);
  const running = await Promise.all((await listAdOrdersByStatus(["active", "paused"])).map((o) => refreshAdStats(o)));
  const recent = await listAdOrdersByStatus(["completed", "stopped", "refunded", "rejected"], 20);
  return (
    <main className="max-w-[980px] mx-auto px-4 md:px-8 py-10 text-[#0A0A0A] flex flex-col gap-8">
      <div>
        <h1 className="text-[28px] font-semibold">Publicidad con Sevrii</h1>
        <p className="mt-2 text-[14px] text-[#52525B]">
          Publicidad que pagaron los clientes: Sevrii se queda el {feePct()}% y el resto va a los anuncios. Crea cada campaña (o pídesela al Claude de Sevrii) y márcala activa aquí. Al rechazar, se devuelve todo el dinero.
        </p>
        {!adsReady() && (
          <ol className="mt-3 text-[13.5px] text-[#3F3F46] list-decimal pl-5 flex flex-col gap-1">
            <li>Revisa el anuncio: que sea honesto y cumpla las reglas de Meta.</li>
            <li>En el Meta Business de Sevrii → Administrador de anuncios, crea la campaña (objetivo: tráfico) con el video, los textos, el presupuesto al día, los días, la zona y el link del anuncio.</li>
            <li>Pega el link de la campaña y aprieta &quot;Ya la creé en Meta&quot;. Desde ahí cuenta como activa.</li>
            <li>Una vez al día copia los números de Meta y aprieta &quot;Guardar números&quot;: el cliente los ve en su Marketing.</li>
          </ol>
        )}
        {adsTestMode() && (
          <p className="mt-3 text-[13.5px] rounded-lg px-3 py-2" style={{ background: "#DBEAFE", color: "#1E3A8A" }}>
            Modo prueba: estos pagos son con dinero de prueba de Stripe. No crees campañas de verdad en Meta con ellos.{adsReady() ? " \"Aprobar\" queda bloqueado." : ""} Usa &quot;Rechazar&quot; para probar el reembolso.
          </p>
        )}
      </div>
      <section className="flex flex-col gap-3">
        <h2 className="text-[18px] font-semibold">Por aprobar ({toReview.length})</h2>
        {toReview.length === 0 ? <p className="text-[14px] text-[#71717A]">Nada por aprobar.</p> : toReview.map((o) => <Card key={o.id} o={o} review />)}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-[18px] font-semibold">En curso ({running.length})</h2>
        {running.length === 0 ? <p className="text-[14px] text-[#71717A]">Ningún anuncio activo.</p> : running.map((o) => <Card key={o.id} o={o} />)}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-[18px] font-semibold">Recientes</h2>
        {recent.length === 0 ? <p className="text-[14px] text-[#71717A]">Todavía nada.</p> : recent.map((o) => <Card key={o.id} o={o} />)}
      </section>
    </main>
  );
}

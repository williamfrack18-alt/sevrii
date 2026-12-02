import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { isStaffAdmin } from "@/lib/billing";
import { getBusinessById } from "@/lib/db";
import { adsReady, feePct, listAdOrdersByStatus, refreshAdStats, type AdOrder } from "@/lib/sevriiAds";
import { approveAdAction, rejectAdAction } from "./actions";

// "Publicidad con Sevrii": paid ads waiting for a Sevrii admin, and the ones running.
export const metadata = { title: "Sevrii · Anuncios", robots: { index: false } };
export const dynamic = "force-dynamic";

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");

async function Card({ o, review }: { o: AdOrder; review?: boolean }) {
  const b = await getBusinessById(o.businessId);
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
          {o.radiusMiles ? <span>{o.radiusMiles} millas</span> : null}
          {o.special !== "none" && <span className="text-[#B45309]">Categoría especial: {o.special}</span>}
          <span>Pagado: {when(o.paidAt)}</span>
          {o.endsAt && <span>Termina: {when(o.endsAt)}</span>}
        </div>
        {o.flags.length > 0 && (
          <div className="text-[13px] rounded-lg px-3 py-2" style={{ background: "#FEF3C7", color: "#92400E" }}>
            Revisa: {o.flags.join(" · ")}
          </div>
        )}
        {o.note && <div className="text-[13px] text-[#B42318]">{o.note}</div>}
        {o.meta.campaignId && (
          <div className="text-[13px] text-[#3F3F46]">
            Alcance {o.stats.reach ?? 0} · Impresiones {o.stats.impressions ?? 0} · Clics {o.stats.clicks ?? 0} · Gastado ${(o.stats.spend ?? 0).toFixed(2)}
            {o.stats.review ? ` · Meta: ${o.stats.review}` : ""}
          </div>
        )}
        {review && (
          <div className="flex flex-col md:flex-row gap-2 md:items-center pt-1">
            <form action={approveAdAction}>
              <input type="hidden" name="id" value={o.id} />
              <button type="submit" className="h-10 px-5 rounded-full text-[14px] font-semibold text-white" style={{ background: "#15803D" }}>
                Aprobar y publicar
              </button>
            </form>
            <form action={rejectAdAction} className="flex gap-2 grow">
              <input type="hidden" name="id" value={o.id} />
              <input name="note" placeholder="Motivo (lo verá el cliente)" className="h-10 grow min-w-0 rounded-full border border-[#D4D4D8] px-4 text-[13.5px]" />
              <button type="submit" className="h-10 px-4 rounded-full text-[13.5px] font-medium border border-[#D4D4D8]">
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
  const running = await Promise.all((await listAdOrdersByStatus(["active"])).map((o) => refreshAdStats(o)));
  const recent = await listAdOrdersByStatus(["completed", "refunded", "rejected", "paused"], 20);
  return (
    <main className="max-w-[980px] mx-auto px-4 md:px-8 py-10 text-[#0A0A0A] flex flex-col gap-8">
      <div>
        <h1 className="text-[28px] font-semibold">Publicidad con Sevrii</h1>
        <p className="mt-2 text-[14px] text-[#52525B]">
          Anuncios que los clientes pagaron (presupuesto + {feePct()}% de Sevrii). Al aprobar, se publican en la cuenta de Meta de Sevrii y llevan a la página del cliente. Al rechazar, se devuelve todo el dinero.
        </p>
        {!adsReady() && (
          <p className="mt-3 text-[13.5px] rounded-lg px-3 py-2" style={{ background: "#FEF3C7", color: "#92400E" }}>
            Falta configurar en Vercel: SEVRII_META_AD_ACCOUNT_ID, SEVRII_META_PAGE_ID, SEVRII_META_TOKEN (y META_APP_SECRET). Mientras tanto Claude no puede crear anuncios.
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

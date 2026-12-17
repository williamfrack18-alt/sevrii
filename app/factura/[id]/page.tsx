import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { getBusinessById, getUserById } from "@/lib/db";
import { getAdOrder } from "@/lib/sevriiAds";
import { getLang } from "@/lib/lang";
import PrintButton from "./PrintButton";
import "./factura.css";

// The invoice of a marketing payment (Marketing → Tus campañas → Ver factura):
// what the owner paid Sevrii, split into the ads and Sevrii's management fee.
export const dynamic = "force-dynamic";
export const metadata = { title: "Factura · Sevrii", robots: { index: false, follow: false } };

const usd = (c: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(c / 100);

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/factura/${id}`)}`);
  const order = await getAdOrder(String(id).slice(0, 40));
  if (!order || order.userId !== user.id || !order.paidAt || order.status === "awaiting_payment") notFound();
  const [b, owner] = await Promise.all([getBusinessById(order.businessId), getUserById(order.userId)]);
  const es = ((await getLang()) || "es") !== "en";
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(es ? "es-US" : "en-US", { day: "numeric", month: "long", year: "numeric" }) : "");
  const number = `SV-${order.id.replace(/^ad_/, "").toUpperCase().slice(0, 10)}`;
  // What the owner paid (any credit from earlier campaigns wasn't charged again).
  const total = order.budgetCents + order.feeCents - (order.meta.creditCents || 0);
  const refunded = order.status === "refunded";

  return (
    <div className="fx">
      <div className="fx-bar">
        <a href="/dashboard?view=marketing">← {es ? "Volver a Marketing" : "Back to Marketing"}</a>
        <PrintButton label={es ? "Descargar o imprimir (PDF)" : "Download or print (PDF)"} />
      </div>
      <main className="fx-sheet">
        <header className="fx-head">
          <div className="fx-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/assets/sevrii-logo.png" alt="" />
            <span>Sevrii</span>
          </div>
          <div className="fx-title">
            <h1>{es ? "Factura" : "Invoice"}</h1>
            <span>{number}</span>
          </div>
        </header>

        <section className="fx-meta">
          <div>
            <small>{es ? "De" : "From"}</small>
            <b>Sevrii</b>
            <span>sevrii.com</span>
          </div>
          <div>
            <small>{es ? "Para" : "To"}</small>
            <b>{b?.name || (es ? "Tu negocio" : "Your business")}</b>
            {owner?.email && <span>{owner.email}</span>}
            {b?.slug && <span>sevrii.com/site/{b.slug}</span>}
          </div>
          <div>
            <small>{es ? "Fecha de pago" : "Payment date"}</small>
            <b>{date(order.paidAt)}</b>
            <span className={`fx-state ${refunded ? "back" : ""}`}>{refunded ? (es ? "Reembolsada" : "Refunded") : es ? "Pagada" : "Paid"}</span>
          </div>
        </section>

        <table className="fx-table">
          <thead>
            <tr>
              <th>{es ? "Concepto" : "Description"}</th>
              <th>{es ? "Importe" : "Amount"}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <b>{es ? "Campaña de publicidad con Sevrii" : "Advertising campaign with Sevrii"}</b>
                <small>
                  {es
                    ? `${order.days} días para ${b?.name || "tu negocio"}. Sevrii elige el canal (Google, YouTube, Instagram o Facebook), crea el anuncio y lo maneja. Incluye la gestión de Sevrii.`
                    : `${order.days} days for ${b?.name || "your business"}. Sevrii picks the channel (Google, YouTube, Instagram or Facebook), makes the ad and runs it. Sevrii's management included.`}
                  {order.meta.creditCents ? (es ? ` Se sumaron ${usd(order.meta.creditCents)} a favor de campañas anteriores.` : ` ${usd(order.meta.creditCents)} left from earlier campaigns was added.`) : ""}
                </small>
              </td>
              <td>{usd(total)}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td>{es ? "Total pagado" : "Total paid"}</td>
              <td>{usd(total)}</td>
            </tr>
          </tfoot>
        </table>

        <p className="fx-foot">
          {es ? "Pagado con tarjeta a través de Stripe. Referencia del pedido" : "Paid by card through Stripe. Order reference"}: {order.id}
          {refunded ? (es ? " · Este pago fue reembolsado." : " · This payment was refunded.") : ""}
        </p>
      </main>
    </div>
  );
}

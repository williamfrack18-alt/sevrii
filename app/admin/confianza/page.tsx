import { adminClaims, flaggedBusinesses, suspendedAccounts } from "@/lib/offPlatform";
import { closeClaimAction, reactivateAction, refundClaimAction, suspendAction } from "./actions";

// "Confianza": the Sevrii Guarantee claims, the businesses that tried to charge
// outside Sevrii (chat messages, customers' reports) and suspended accounts.
export const metadata = { title: "Sevrii · Confianza", robots: { index: false } };
export const dynamic = "force-dynamic";

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
const REASON: Record<string, string> = { not_done: "No le hicieron el servicio", different: "No es lo acordado", no_show: "No llegaron o no respondieron", other: "Otro" };
const SOURCE: Record<string, string> = { owner: "Dueño (panel)", owner_claude: "Dueño (Claude)", customer: "Cliente", report: "Reporte" };
const CARD = "rounded-2xl border border-[#E4E4E7] bg-white p-4 md:p-5";

export default async function TrustPage() {
  const [claims, flagged, suspended] = await Promise.all([adminClaims(), flaggedBusinesses(), suspendedAccounts()]);
  const open = claims.filter((c) => c.status === "open");
  return (
    <main className="max-w-[980px] mx-auto px-4 md:px-8 py-10 text-[#0A0A0A] flex flex-col gap-10">
      <header>
        <h1 className="text-[28px] font-semibold">Confianza</h1>
        <p className="text-[14.5px] text-[#52525B] mt-1 max-w-[720px]">
          Todos los pagos van dentro de Sevrii. Aquí ves los reclamos de la Garantía Sevrii, los negocios que intentaron cobrar por fuera (mensajes bloqueados en el chat y reportes de clientes) y las cuentas suspendidas.
        </p>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="text-[19px] font-semibold">
          Reclamos de Garantía Sevrii {open.length > 0 && <span className="ml-1 text-[13px] px-2 py-0.5 rounded-full" style={{ background: "#FEF3C7", color: "#92400E" }}>{open.length} abiertos</span>}
        </h2>
        {claims.length === 0 ? (
          <p className="text-[14px] text-[#71717A]">No hay reclamos.</p>
        ) : (
          claims.map((c) => (
            <div key={c.id} className={CARD}>
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <b className="text-[15px]">{c.title}</b>
                <span>{usd(Number(c.amountCents))}</span>
                <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5]">{c.status === "open" ? "Abierto" : c.status === "refunded" ? "Reembolsado" : "Cerrado"}</span>
                <span className="text-[#71717A]">{when(c.createdAt)}</span>
              </div>
              <div className="text-[13.5px] text-[#3F3F46] mt-2 flex flex-wrap gap-x-5 gap-y-1">
                <span>
                  Negocio: <a className="underline" href={`/site/${c.slug}`} target="_blank" rel="noreferrer">{c.businessName}</a> ({c.ownerEmail})
                </span>
                <span>Cliente: {c.customerName || "—"} ({c.customerEmail})</span>
              </div>
              <div className="mt-2 rounded-xl bg-[#FAFAF9] border border-[#EEE] p-3 text-[14px]">
                <b>{REASON[c.reason] || c.reason}.</b> {c.details}
              </div>
              {c.status === "open" && (
                <div className="flex flex-wrap gap-2 mt-3">
                  <form action={refundClaimAction}>
                    <input type="hidden" name="id" value={c.id} />
                    <button className="h-9 px-4 rounded-full text-[13.5px] font-semibold text-white" style={{ background: "#15803D" }}>
                      Reembolsar {usd(Number(c.amountCents))}
                    </button>
                  </form>
                  <form action={closeClaimAction}>
                    <input type="hidden" name="id" value={c.id} />
                    <button className="h-9 px-4 rounded-full text-[13.5px] font-medium" style={{ boxShadow: "inset 0 0 0 1px rgba(10,10,10,.16)" }}>
                      Cerrar sin reembolso
                    </button>
                  </form>
                </div>
              )}
            </div>
          ))
        )}
        <p className="text-[12.5px] text-[#71717A]">El reembolso sale de la cuenta de Stripe del negocio (devuelve también la comisión de Sevrii). Escríbele al cliente y al negocio con lo que decidiste.</p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-[19px] font-semibold">Intentos de cobrar por fuera</h2>
        {flagged.length === 0 ? (
          <p className="text-[14px] text-[#71717A]">Nadie ha intentado cobrar por fuera.</p>
        ) : (
          flagged.map((f) => (
            <div key={f.businessId} className={CARD}>
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <a className="text-[15px] font-semibold underline underline-offset-4" href={`/site/${f.slug}`} target="_blank" rel="noreferrer">
                  {f.name}
                </a>
                <span className="text-[#71717A]">{f.email}</span>
                {f.suspendedAt && <span className="px-2 py-0.5 rounded-full" style={{ background: "#FEE2E2", color: "#991B1B" }}>Suspendida</span>}
              </div>
              <div className="text-[13.5px] mt-2 flex flex-wrap gap-x-5 gap-y-1">
                <span style={{ color: f.owner ? "#B42318" : undefined }}>
                  Dueño intentó: <b>{f.owner}</b>
                </span>
                <span>
                  Reportes de clientes: <b>{f.reports}</b>
                </span>
                <span>
                  Clientes preguntaron: <b>{f.customer}</b>
                </span>
                <span>
                  Chats: <b>{f.chats}</b> · Ventas en Sevrii: <b>{f.purchases}</b>
                </span>
                <span className="text-[#71717A]">Último: {when(f.last)}</span>
              </div>
              <ul className="mt-2 flex flex-col gap-1.5">
                {f.snippets.map((s, i) => (
                  <li key={i} className="text-[13px] rounded-lg bg-[#FAFAF9] border border-[#EEE] px-3 py-2">
                    <b>{SOURCE[s.source] || s.source}</b> · «{s.term}» · <span className="text-[#71717A]">{when(s.at)}</span>
                    <div className="text-[#3F3F46] mt-0.5 break-words">{s.snippet || "—"}</div>
                  </li>
                ))}
              </ul>
              <div className="mt-3">
                {f.suspendedAt ? (
                  <form action={reactivateAction}>
                    <input type="hidden" name="userId" value={f.userId} />
                    <button className="h-9 px-4 rounded-full text-[13.5px] font-medium" style={{ boxShadow: "inset 0 0 0 1px rgba(10,10,10,.16)" }}>
                      Reactivar cuenta
                    </button>
                  </form>
                ) : (
                  <form action={suspendAction} className="flex flex-wrap gap-2 items-center">
                    <input type="hidden" name="userId" value={f.userId} />
                    <input name="reason" defaultValue="Cobrar a clientes por fuera de Sevrii." className="h-9 px-3 rounded-full border border-[#E4E4E7] text-[13.5px] w-[300px] max-w-full" />
                    <button className="h-9 px-4 rounded-full text-[13.5px] font-semibold text-white" style={{ background: "#B42318" }}>
                      Suspender cuenta
                    </button>
                  </form>
                )}
              </div>
            </div>
          ))
        )}
        <p className="text-[12.5px] text-[#71717A]">“Dueño intentó” son mensajes que Sevrii bloqueó en el chat (Zelle, Cash App, efectivo, cuenta bancaria, “págame directo”). Suspender deja sus páginas fuera de línea, apaga los cobros y cierra su panel; se puede reactivar.</p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-[19px] font-semibold">Cuentas suspendidas</h2>
        {suspended.length === 0 ? (
          <p className="text-[14px] text-[#71717A]">Ninguna.</p>
        ) : (
          suspended.map((u) => (
            <div key={u.id} className={`${CARD} flex flex-wrap items-center justify-between gap-3`}>
              <div className="text-[14px]">
                <b>{u.email}</b> · {when(u.suspendedAt)}
                <div className="text-[13px] text-[#71717A]">{u.suspendReason}</div>
              </div>
              <form action={reactivateAction}>
                <input type="hidden" name="userId" value={u.id} />
                <button className="h-9 px-4 rounded-full text-[13.5px] font-medium" style={{ boxShadow: "inset 0 0 0 1px rgba(10,10,10,.16)" }}>
                  Reactivar
                </button>
              </form>
            </div>
          ))
        )}
      </section>
    </main>
  );
}

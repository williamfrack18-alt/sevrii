import { listAdminEvents, markAdminEventsRead, type AdminEventKind } from "@/lib/adminEvents";
import { CARD, KIND, PageHead, ago, dayTime } from "../ui";

// Every alert Sevrii sends its owner, newest first, with the client it's about.
// Opening this page marks them read.
export const dynamic = "force-dynamic";

const FILTERS: [string, string][] = [
  ["", "Todos"],
  ["signup", "Cuentas nuevas"],
  ["plan", "Planes"],
  ["cancel", "Cancelaciones"],
  ["payment", "Pagos"],
  ["affiliate", "Afiliados"],
  ["ad", "Anuncios"],
  ["claim", "Reclamos"],
];

export default async function AdminNotices({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const sp = await searchParams;
  const kind = FILTERS.some(([k]) => k && k === sp.tipo) ? (sp.tipo as AdminEventKind) : undefined;
  const events = await listAdminEvents({ limit: 300, kind });
  await markAdminEventsRead();
  return (
    <main className="px-4 md:px-10 py-6 md:py-10">
      <div className="max-w-[920px] mx-auto flex flex-col gap-5">
        <PageHead eyebrow="Lo que pasa en Sevrii" title="Avisos" />
        <div className="flex flex-wrap gap-2">
          {FILTERS.map(([k, label]) => {
            const on = (kind ?? "") === k;
            return (
              <a key={k || "all"} href={k ? `/admin/avisos?tipo=${k}` : "/admin/avisos"} className="h-9 px-4 rounded-full text-[13.5px] font-medium flex items-center" style={on ? { background: "#04120d", color: "#fff" } : { background: "#fff", color: "#3f3f46", boxShadow: "inset 0 0 0 1px rgba(10,10,10,.12)" }}>
                {label}
              </a>
            );
          })}
        </div>
        {events.length === 0 ? (
          <div className="rounded-[22px] p-8 text-center text-[14.5px] text-[#71717A]" style={CARD}>
            Todavía no hay avisos. Aquí van a salir las cuentas nuevas, los planes pagados o cancelados, los pagos y los afiliados.
          </div>
        ) : (
          <div className="rounded-[22px] overflow-hidden" style={CARD}>
            {events.map((e, i) => {
              const k = KIND[e.kind];
              return (
                <div key={e.id} className="flex gap-3.5 px-5 py-4" style={{ borderTop: i ? "1px solid rgba(10,10,10,.06)" : undefined, background: e.read ? undefined : "#FAFFFB" }}>
                  <span className="shrink-0 w-10 h-10 rounded-full grid place-items-center text-[18px]" style={{ background: k.bg }} aria-hidden="true">
                    {k.icon}
                  </span>
                  <div className="min-w-0 grow flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      {!e.read && <span className="w-2 h-2 rounded-full bg-[#16A34A]" aria-label="Nuevo" />}
                      <b className="text-[15px] text-[#0A0A0A]">{e.title}</b>
                      <span className="text-[12.5px] text-[#A1A1AA]" title={dayTime(e.createdAt)}>
                        {ago(e.createdAt)}
                      </span>
                    </div>
                    <p className="text-[13.5px] leading-relaxed text-[#52525B] whitespace-pre-line">{e.body.replace(/\n*https?:\/\/\S+\s*$/, "")}</p>
                    <div className="flex flex-wrap gap-3 mt-1">
                      {e.userId && (
                        <a href={`/admin/clientes/${e.userId}`} className="text-[13px] font-semibold text-[#0A0A0A] underline underline-offset-2">
                          Ver cliente →
                        </a>
                      )}
                      {e.link && !e.link.startsWith("/admin/clientes/") && (
                        <a href={e.link} className="text-[13px] font-semibold text-[#15803D] underline underline-offset-2">
                          Abrir →
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}

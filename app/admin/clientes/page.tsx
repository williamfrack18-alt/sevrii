import { listClients } from "@/lib/adminClients";
import { CARD, PageHead, PlanBadge, ago, day } from "../ui";

// Every account on Sevrii: who it is, its plan, its pages, chats and videos.
export const dynamic = "force-dynamic";

const FILTERS: [string, string][] = [
  ["all", "Todos"],
  ["paid", "Con plan"],
  ["free", "Gratis"],
  ["published", "Con página publicada"],
];

export default async function AdminClients({ searchParams }: { searchParams: Promise<{ q?: string; f?: string }> }) {
  const sp = await searchParams;
  const q = (sp.q || "").slice(0, 80);
  const f = (FILTERS.some(([k]) => k === sp.f) ? sp.f : "all") as "all" | "paid" | "free" | "published";
  const clients = await listClients({ q, filter: f });
  const href = (k: string) => `/admin/clientes?f=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  return (
    <main className="px-4 md:px-10 py-6 md:py-10">
      <div className="max-w-[1180px] mx-auto flex flex-col gap-5">
        <PageHead eyebrow={`${clients.length} ${clients.length === 1 ? "cliente" : "clientes"}`} title="Clientes">
          <form action="/admin/clientes" method="get" className="flex gap-2 w-full sm:w-auto">
            {f !== "all" && <input type="hidden" name="f" value={f} />}
            <input name="q" defaultValue={q} placeholder="Buscar por correo, nombre o página" className="h-10 px-4 rounded-full text-[14px] w-full sm:w-[300px] outline-none" style={{ background: "#fff", boxShadow: "inset 0 0 0 1px rgba(10,10,10,.14)" }} />
            <button className="h-10 px-5 rounded-full text-[14px] font-semibold text-white shrink-0" style={{ background: "#04120d" }}>
              Buscar
            </button>
          </form>
        </PageHead>

        <div className="flex flex-wrap gap-2">
          {FILTERS.map(([k, label]) => (
            <a key={k} href={href(k)} className="h-9 px-4 rounded-full text-[13.5px] font-medium flex items-center" style={f === k ? { background: "#04120d", color: "#fff" } : { background: "#fff", color: "#3f3f46", boxShadow: "inset 0 0 0 1px rgba(10,10,10,.12)" }}>
              {label}
            </a>
          ))}
        </div>

        {clients.length === 0 ? (
          <div className="rounded-[22px] p-8 text-center text-[14.5px] text-[#71717A]" style={CARD}>
            No hay clientes con esa búsqueda.
          </div>
        ) : (
          <div className="rounded-[22px] overflow-hidden" style={CARD}>
            <div className="hidden lg:grid grid-cols-[minmax(0,2.2fr)_minmax(0,1.2fr)_minmax(0,1.6fr)_80px_80px_110px] gap-4 px-5 py-3 text-[12px] font-semibold uppercase tracking-[0.06em] text-[#A1A1AA]" style={{ borderBottom: "1px solid rgba(10,10,10,.06)" }}>
              <span>Cliente</span>
              <span>Plan</span>
              <span>Página</span>
              <span className="text-right">Chats</span>
              <span className="text-right">Videos</span>
              <span className="text-right">Registro</span>
            </div>
            {clients.map((c, i) => (
              <a key={c.id} href={`/admin/clientes/${c.id}`} className="grid grid-cols-1 lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.2fr)_minmax(0,1.6fr)_80px_80px_110px] gap-2 lg:gap-4 px-5 py-4 items-center hover:bg-[#FAFAF8]" style={{ borderTop: i ? "1px solid rgba(10,10,10,.06)" : undefined }}>
                <span className="flex items-center gap-3 min-w-0">
                  <span className="shrink-0 w-10 h-10 rounded-full grid place-items-center text-[15px] font-bold text-white" style={{ background: "linear-gradient(135deg,#0c3326,#03100b)" }}>
                    {(c.name || c.email).charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0">
                    <b className="block text-[15px] text-[#0A0A0A] truncate">{c.name || c.email.split("@")[0]}</b>
                    <span className="block text-[13px] text-[#71717A] truncate">
                      {c.email}
                      {c.google ? " · Google" : ""}
                      {c.suspended ? " · suspendida" : ""}
                    </span>
                  </span>
                </span>
                <span className="flex flex-col gap-1 items-start">
                  <PlanBadge plan={c.plan} status={c.planStatus} cancelAtPeriodEnd={c.cancelAtPeriodEnd} />
                  {c.plan !== "free" && c.planRenewsAt && <span className="text-[12px] text-[#A1A1AA]">{c.cancelAtPeriodEnd ? "termina" : "renueva"} {day(c.planRenewsAt)}</span>}
                </span>
                <span className="text-[13.5px] text-[#3F3F46] min-w-0 truncate">
                  {c.projects === 0 ? <span className="text-[#A1A1AA]">Sin página</span> : <>{c.firstPage || "Proyecto nuevo"}{c.projects > 1 ? ` y ${c.projects - 1} más` : ""} · {c.published ? <span className="text-[#15803D] font-semibold">publicada</span> : "borrador"}</>}
                </span>
                <span className="text-[14px] tabular-nums lg:text-right text-[#3F3F46]"><span className="lg:hidden text-[#A1A1AA]">Chats: </span>{c.chats}</span>
                <span className="text-[14px] tabular-nums lg:text-right text-[#3F3F46]"><span className="lg:hidden text-[#A1A1AA]">Videos: </span>{c.videos}</span>
                <span className="text-[13px] lg:text-right text-[#71717A]" title={day(c.createdAt)}>{ago(c.createdAt)}</span>
              </a>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}

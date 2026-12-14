import { adminOverview } from "@/lib/adminStats";
import { listAdminEvents } from "@/lib/adminEvents";
import { KIND } from "./ui";

// Sevrii's internal panel: the day's numbers at a glance. (Admins only: see layout.)
export const dynamic = "force-dynamic";

const CARD = { background: "#FFFFFF", boxShadow: "0 1px 2px rgba(10,10,10,.04), 0 10px 30px -14px rgba(10,10,10,.14), 0 0 0 1px rgba(10,10,10,.05)" } as const;
const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const n = (v: number) => v.toLocaleString("en-US");
const ago = (iso: string) => {
  const h = Math.round((Date.now() - Date.parse(iso)) / 3600000);
  return h < 1 ? "ahora" : h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
};
const PLAN: Record<string, string> = { starter: "Starter", pro: "Pro", team: "Equipo" };

function Bars({ data, k, color }: { data: { day: string; users: number; visits: number }[]; k: "users" | "visits"; color: string }) {
  const max = Math.max(1, ...data.map((d) => d[k]));
  return (
    <div className="flex items-end gap-1 h-[72px]">
      {data.map((d) => (
        <div key={d.day} title={`${d.day}: ${d[k]}`} className="flex-1 rounded-t-[4px]" style={{ height: `${Math.max(4, (d[k] / max) * 100)}%`, background: d[k] ? color : "rgba(10,10,10,.06)" }} />
      ))}
    </div>
  );
}

export default async function AdminHome() {
  const [o, events] = await Promise.all([adminOverview(), listAdminEvents({ limit: 6 })]);
  const d = new Date().toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" });
  const today = d.charAt(0).toUpperCase() + d.slice(1);
  const tiles: [string, string, string][] = [
    ["Usuarios", n(o.users), `+${n(o.usersWeek)} esta semana`],
    ["Páginas publicadas", n(o.published), `de ${n(o.businesses)} proyectos · +${n(o.publishedWeek)} esta semana`],
    ["Claude conectado", n(o.claudeConnected), o.users ? `${Math.round((o.claudeConnected / o.users) * 100)}% de los usuarios` : "—"],
    ["Visitas a páginas", n(o.visitsWeek), "últimos 7 días"],
    ["Chats nuevos", n(o.chatsWeek), "últimos 7 días"],
    ["Contactos dejados", n(o.contactsWeek), "últimos 7 días"],
  ];
  return (
    <main className="px-4 md:px-10 py-6 md:py-10">
      <div className="max-w-[1120px] mx-auto flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <span className="pearl-eyebrow">{today}</span>
          <h1 className="pearl-title">Resumen</h1>
        </div>

        <div className="glow-card p-6 md:p-8 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="flex flex-col gap-1">
            <span className="text-[13px]" style={{ color: "rgba(255,255,255,.65)" }}>Suscripciones activas</span>
            <span className="text-[40px] md:text-[48px] font-[300] leading-none text-white">{n(o.paid)}</span>
            <span className="text-[12.5px]" style={{ color: "rgba(255,255,255,.55)" }}>
              {o.paidByPlan.length ? o.paidByPlan.map((p) => `${PLAN[p.plan] ?? p.plan} ${p.n}`).join(" · ") : "Ninguna todavía"}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[13px]" style={{ color: "rgba(255,255,255,.65)" }}>Comisiones de anuncios · este mes</span>
            <span className="text-[40px] md:text-[48px] font-[300] leading-none" style={{ color: "#3ddc84" }}>{usd(o.adsFeesMonthCents)}</span>
            <span className="text-[12.5px]" style={{ color: "rgba(255,255,255,.55)" }}>
              {usd(o.adsBudgetMonthCents)} de presupuesto para Meta{o.adsRefundedMonth ? ` · ${o.adsRefundedMonth} devueltos` : ""}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[13px]" style={{ color: "rgba(255,255,255,.65)" }}>Ventas de los negocios · este mes</span>
            <span className="text-[40px] md:text-[48px] font-[300] leading-none text-white">{usd(o.salesMonthCents)}</span>
            <span className="text-[12.5px]" style={{ color: "rgba(255,255,255,.55)" }}>{n(o.salesMonthCount)} pagos con Payments</span>
          </div>
        </div>

        <div className="rounded-[22px] overflow-hidden" style={CARD}>
          <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: "1px solid rgba(10,10,10,.06)" }}>
            <b className="text-[15px] text-[#0A0A0A]">Últimos avisos</b>
            <a href="/admin/avisos" className="text-[13.5px] font-semibold text-[#15803D]">Ver todos →</a>
          </div>
          {events.length === 0 ? (
            <p className="px-5 py-5 text-[14px] text-[#A1A1AA]">Todavía no hay avisos.</p>
          ) : (
            events.map((e, i) => (
              <a key={e.id} href={e.userId ? `/admin/clientes/${e.userId}` : "/admin/avisos"} className="flex items-center gap-3 px-5 py-3 hover:bg-[#FAFAF8]" style={{ borderTop: i ? "1px solid rgba(10,10,10,.06)" : undefined }}>
                <span className="shrink-0 w-8 h-8 rounded-full grid place-items-center text-[15px]" style={{ background: KIND[e.kind].bg }} aria-hidden="true">{KIND[e.kind].icon}</span>
                <span className="min-w-0 grow">
                  <span className="flex items-center gap-2">
                    {!e.read && <span className="w-2 h-2 rounded-full bg-[#16A34A] shrink-0" />}
                    <b className="text-[14px] text-[#0A0A0A] truncate">{e.title}</b>
                  </span>
                  <span className="block text-[12.5px] text-[#71717A] truncate">{e.body.split("\n")[0]}</span>
                </span>
                <span className="text-[12px] text-[#A1A1AA] shrink-0">{ago(e.createdAt)}</span>
              </a>
            ))
          )}
        </div>

        {o.adsPending > 0 && (
          <a href="/admin/anuncios" className="rounded-[20px] px-5 py-4 flex items-center gap-4" style={{ background: "#FEF3C7", boxShadow: "0 0 0 1px rgba(180,83,9,.2)" }}>
            <span className="text-[26px]">📣</span>
            <span className="grow">
              <b className="text-[15.5px] text-[#78350F]">{o.adsPending} {o.adsPending === 1 ? "anuncio pagado espera" : "anuncios pagados esperan"} tu aprobación</b>
              <span className="block text-[13px] text-[#92400E]">El cliente ya pagó. Apruébalo o recházalo (se le devuelve todo).</span>
            </span>
            <span className="text-[14px] font-semibold text-[#78350F]">Revisar →</span>
          </a>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          {tiles.map(([label, value, sub]) => (
            <div key={label} className="rounded-[22px] p-5 flex flex-col gap-1" style={CARD}>
              <span className="text-[13px] text-[#71717A]">{label}</span>
              <span className="text-[28px] font-semibold text-[#0A0A0A] tabular-nums leading-tight">{value}</span>
              <span className="text-[12px] text-[#A1A1AA]">{sub}</span>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-[22px] p-5 flex flex-col gap-3" style={CARD}>
            <div className="flex justify-between text-[13.5px]">
              <b className="text-[#0A0A0A]">Registros por día</b>
              <span className="text-[#71717A]">14 días</span>
            </div>
            <Bars data={o.series} k="users" color="#15803D" />
          </div>
          <div className="rounded-[22px] p-5 flex flex-col gap-3" style={CARD}>
            <div className="flex justify-between text-[13.5px]">
              <b className="text-[#0A0A0A]">Visitas a páginas por día</b>
              <span className="text-[#71717A]">14 días</span>
            </div>
            <Bars data={o.series} k="visits" color="#0A0A0A" />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-[22px] p-5" style={CARD}>
            <b className="text-[15px] text-[#0A0A0A]">Últimos registros</b>
            <ul className="mt-2">
              {o.newUsers.map((u) => (
                <li key={u.email + u.createdAt} className="flex items-center justify-between gap-3 py-2 border-t border-black/[0.06] first:border-t-0 text-[13.5px]">
                  <span className="truncate text-[#27272A]">{u.email}</span>
                  <span className="shrink-0 text-[#71717A]">
                    {u.plan !== "free" ? <b className="text-[#15803D] mr-2">{PLAN[u.plan] ?? u.plan}</b> : null}
                    {ago(u.createdAt)}
                  </span>
                </li>
              ))}
              {o.newUsers.length === 0 && <li className="text-[13.5px] text-[#71717A] py-2">Nadie todavía.</li>}
            </ul>
          </div>
          <div className="rounded-[22px] p-5" style={CARD}>
            <b className="text-[15px] text-[#0A0A0A]">Últimos proyectos</b>
            <ul className="mt-2">
              {o.newPages.map((p) => (
                <li key={p.slug} className="flex items-center justify-between gap-3 py-2 border-t border-black/[0.06] first:border-t-0 text-[13.5px]">
                  <a href={`/site/${p.slug}`} target="_blank" rel="noreferrer" className="truncate text-[#27272A] hover:underline">
                    {p.name}
                  </a>
                  <span className="shrink-0 text-[#71717A]">
                    {p.published ? <b className="text-[#15803D] mr-2">Publicada</b> : <span className="mr-2">Borrador</span>}
                    {ago(p.createdAt)}
                  </span>
                </li>
              ))}
              {o.newPages.length === 0 && <li className="text-[13.5px] text-[#71717A] py-2">Nada todavía.</li>}
            </ul>
          </div>
        </div>

        <div className="rounded-[22px] p-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-[13.5px]" style={CARD}>
          <b className="text-[#0A0A0A]">Anuncios</b>
          <span className="text-[#3F3F46]">Por aprobar: <b>{o.adsPending}</b></span>
          <span className="text-[#3F3F46]">Corriendo: <b>{o.adsActive}</b></span>
          <a href="/admin/anuncios" className="ml-auto font-semibold text-[#15803D]">Ver anuncios →</a>
        </div>
      </div>
    </main>
  );
}

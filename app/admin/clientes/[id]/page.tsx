import { notFound } from "next/navigation";
import { getUserById } from "@/lib/db";
import { effectivePlan, subscriptionInfo } from "@/lib/billing";
import { clientAds, clientChats, clientPages, clientVideos } from "@/lib/adminClients";
import { listAdminEvents } from "@/lib/adminEvents";
import { listUserNotices } from "@/lib/userNotices";
import { sendClientMessageAction } from "../actions";
import { previewKey } from "@/lib/preview";
import { CARD, KIND, PlanBadge, ago, day, usd } from "../../ui";

// One client, everything in one place: plan, pages, customer chats, ad videos,
// ads and the alerts about them.
export const dynamic = "force-dynamic";

const PLAN_NAME: Record<string, string> = { starter: "Starter", pro: "Pro", team: "Equipo" };
const PERIOD: Record<string, string> = { quarter: "Trimestral (cada 3 meses)", semester: "Semestral (cada 6 meses)", year: "Anual" };
const AD_STATUS: Record<string, string> = { awaiting_payment: "Esperando pago", in_review: "Por aprobar", live: "Corriendo", paused: "Pausado", done: "Terminado", rejected: "Rechazado", refunded: "Devuelto", canceled: "Cancelado" };

function Section({ title, count, children, id }: { title: string; count?: number; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="flex flex-col gap-3 scroll-mt-6">
      <h2 className="text-[19px] font-bold text-[#0A0A0A] flex items-center gap-2">
        {title}
        {typeof count === "number" && <span className="h-6 min-w-6 px-2 rounded-full text-[12px] font-bold grid place-items-center bg-[#F4F4F5] text-[#52525B]">{count}</span>}
      </h2>
      {children}
    </section>
  );
}
const Empty = ({ text }: { text: string }) => (
  <div className="rounded-[18px] px-5 py-6 text-[14px] text-[#A1A1AA]" style={CARD}>
    {text}
  </div>
);

const MSG: Record<string, { text: string; bg: string; fg: string }> = {
  enviado: { text: "Listo: el cliente lo verá en Notificaciones (la campanita de su panel).", bg: "#DCFCE7", fg: "#166534" },
  "enviado-correo": { text: "Listo: el cliente lo verá en Notificaciones y también le llegó por correo.", bg: "#DCFCE7", fg: "#166534" },
  falta: { text: "Escribe un asunto y el mensaje.", bg: "#FEF3C7", fg: "#92400E" },
  error: { text: "No se pudo enviar. Inténtalo otra vez.", bg: "#FFE4E6", fg: "#9F1239" },
};

export default async function AdminClient({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { id } = await params;
  const msg = MSG[(await searchParams)?.msg || ""];
  const user = await getUserById(id);
  if (!user) notFound();
  const [pages, chats, videos, ads, events, sub] = await Promise.all([clientPages(id), clientChats(id), clientVideos(id), clientAds(id), listAdminEvents({ userId: id, limit: 30 }), subscriptionInfo(user.stripeSubscriptionId)]);
  const notices = await listUserNotices(id, 30);
  const name = pages.map((p) => p.name).find((n) => n && !/^(proyecto nuevo|new project)$/i.test(n)) || user.email.split("@")[0];
  const plan = user.plan || "free";
  const effective = effectivePlan(user);
  const uploaded = videos.filter((v) => v.status === "uploaded");
  const ideas = videos.filter((v) => v.status !== "uploaded");

  return (
    <main className="px-4 md:px-10 py-6 md:py-10">
      <div className="max-w-[1120px] mx-auto flex flex-col gap-8">
        <div className="flex flex-col gap-3">
          <a href="/admin/clientes" className="text-[13.5px] text-[#71717A] hover:text-[#0A0A0A]">
            ← Clientes
          </a>
          <div className="flex flex-wrap items-center gap-4">
            <span className="w-14 h-14 rounded-full grid place-items-center text-[22px] font-bold text-white shrink-0" style={{ background: "linear-gradient(135deg,#0c3326,#03100b)" }}>
              {name.charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 grow">
              <h1 className="text-[28px] md:text-[34px] font-bold tracking-[-0.02em] text-[#0A0A0A] break-words">{name}</h1>
              <p className="text-[14px] text-[#52525B] break-all">
                {user.email} · {user.googleSub ? "entra con Google" : "entra con contraseña"}
                {user.emailVerifiedAt ? " · correo verificado" : " · correo sin verificar"} · cliente desde {day(user.createdAt)}
              </p>
            </div>
            <PlanBadge plan={plan} status={user.planStatus} cancelAtPeriodEnd={user.cancelAtPeriodEnd} />
          </div>
          {user.suspendedAt && (
            <div className="rounded-[14px] px-4 py-3 text-[14px]" style={{ background: "#FFE4E6", color: "#9F1239" }}>
              Cuenta suspendida el {day(user.suspendedAt)}{user.suspendReason ? `: ${user.suspendReason}` : ""}.
            </div>
          )}
          <nav className="flex flex-wrap gap-2 text-[13px]">
            {[["#mensaje", "Enviar mensaje"], ["#plan", "Plan"], ["#paginas", `Páginas (${pages.length})`], ["#chats", `Conversaciones (${chats.length})`], ["#videos", `Videos (${uploaded.length})`], ["#anuncios", `Anuncios (${ads.length})`], ["#avisos", "Avisos"]].map(([h, l]) => (
              <a key={h} href={h} className="h-8 px-3.5 rounded-full flex items-center font-medium text-[#3F3F46]" style={{ background: "#fff", boxShadow: "inset 0 0 0 1px rgba(10,10,10,.12)" }}>
                {l}
              </a>
            ))}
          </nav>
        </div>

        <Section title="Enviar mensaje al cliente" id="mensaje">
          <form action={sendClientMessageAction} className="rounded-[22px] p-5 md:p-6 flex flex-col gap-3" style={CARD}>
            <input type="hidden" name="userId" value={user.id} />
            <p className="text-[13.5px] text-[#52525B]">Le llega a {name} en Notificaciones (la campanita de su panel). Úsalo para avisarle de una devolución, un reclamo, algo de su página o cualquier cosa que necesites decirle.</p>
            {msg && (
              <div className="rounded-[12px] px-4 py-2.5 text-[14px] font-medium" style={{ background: msg.bg, color: msg.fg }}>
                {msg.text}
              </div>
            )}
            <input name="title" required maxLength={160} placeholder="Asunto (ej.: Devolución a tu cliente)" className="h-11 rounded-[12px] px-4 text-[15px] text-[#0A0A0A] outline-none" style={{ boxShadow: "inset 0 0 0 1px rgba(10,10,10,.15)" }} />
            <textarea name="body" required maxLength={4000} rows={4} placeholder="Escribe el mensaje…" className="rounded-[12px] px-4 py-3 text-[15px] text-[#0A0A0A] outline-none resize-y" style={{ boxShadow: "inset 0 0 0 1px rgba(10,10,10,.15)" }} />
            <div className="flex flex-wrap items-center gap-4 justify-between">
              <label className="flex items-center gap-2 text-[14px] text-[#3F3F46]">
                <input type="checkbox" name="email" defaultChecked className="w-4 h-4 accent-[#0c3326]" />
                Enviarlo también por correo ({user.email})
              </label>
              <button type="submit" className="h-11 px-6 rounded-full text-[14.5px] font-semibold text-white" style={{ background: "#0A0A0A" }}>
                Enviar mensaje
              </button>
            </div>
          </form>
          {notices.length > 0 && (
            <div className="rounded-[22px] overflow-hidden" style={CARD}>
              <div className="px-5 pt-4 pb-2 text-[13px] font-semibold text-[#71717A]">Lo que el cliente tiene en Notificaciones</div>
              {notices.map((n) => (
                <div key={n.id} className="flex gap-3 px-5 py-3" style={{ borderTop: "1px solid rgba(10,10,10,.06)" }}>
                  <span className="min-w-0 grow">
                    <b className="text-[14px] text-[#0A0A0A]">{n.fromSevrii ? "✉️ " : ""}{n.title}</b> <span className="text-[12.5px] text-[#A1A1AA]">{ago(n.createdAt)}</span>
                    <span className="block text-[13px] text-[#52525B] whitespace-pre-line line-clamp-3">{n.body}</span>
                  </span>
                  <span className="shrink-0 self-start text-[12px] font-semibold px-2.5 py-1 rounded-full" style={n.read ? { background: "#DCFCE7", color: "#166534" } : { background: "#F4F4F5", color: "#71717A" }}>
                    {n.read ? "Leído" : "Sin leer"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section title="Plan" id="plan">
          <div className="rounded-[22px] p-5 md:p-6 grid grid-cols-2 md:grid-cols-4 gap-5" style={CARD}>
            {[
              ["Plan", plan === "free" ? "Gratis" : `${PLAN_NAME[plan] ?? plan}${effective === "free" ? " (sin acceso hoy)" : ""}`],
              ["Cómo paga", sub?.billing ? PERIOD[sub.billing] ?? sub.billing : plan === "free" ? "—" : "No disponible"],
              ["Precio", sub?.amountCents ? usd(sub.amountCents) : "—"],
              [user.cancelAtPeriodEnd ? "Termina" : "Se renueva", user.planRenewsAt ? day(user.planRenewsAt) : "—"],
            ].map(([k, v]) => (
              <div key={k} className="flex flex-col gap-1">
                <span className="text-[12.5px] text-[#A1A1AA]">{k}</span>
                <b className="text-[16px] text-[#0A0A0A]">{v}</b>
              </div>
            ))}
            {user.stripeCustomerId && (
              <a href={`https://dashboard.stripe.com/customers/${user.stripeCustomerId}`} target="_blank" rel="noopener noreferrer" className="col-span-2 md:col-span-4 text-[13.5px] font-semibold text-[#15803D] underline underline-offset-2">
                Ver sus pagos y facturas en Stripe →
              </a>
            )}
          </div>
        </Section>

        <Section title="Páginas" count={pages.length} id="paginas">
          {pages.length === 0 ? (
            <Empty text="Todavía no ha creado ninguna página." />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {pages.map((p) => {
                const url = p.published ? `/site/${p.slug}` : `/site/${p.slug}?vista=${previewKey(p.id)}`;
                return (
                  <div key={p.id} className="rounded-[22px] overflow-hidden flex flex-col" style={CARD}>
                    <div className="h-[120px] bg-[#04120d] bg-cover bg-center relative" style={p.coverUrl ? { backgroundImage: `url("${p.coverUrl}")` } : undefined}>
                      <span className="absolute top-3 left-3 h-6 px-2.5 rounded-full text-[12px] font-semibold grid place-items-center" style={p.published ? { background: "#16A34A", color: "#fff" } : { background: "#fff", color: "#52525B" }}>
                        {p.published ? "Publicada" : p.started ? "Borrador" : "Sin crear"}
                      </span>
                    </div>
                    <div className="p-5 flex flex-col gap-2 grow">
                      <b className="text-[16.5px] text-[#0A0A0A]">{p.name || "Proyecto nuevo"}</b>
                      {p.headline && <p className="text-[13.5px] text-[#52525B] leading-snug">{p.headline}</p>}
                      <div className="flex flex-wrap gap-1.5 text-[12px]">
                        <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] text-[#3F3F46]">{p.kind === "job" ? "Sevrii Work" : "Servicios"}</span>
                        {p.marketCategory && <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] text-[#3F3F46]">{p.marketCategory}</span>}
                        <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] text-[#3F3F46]">{p.pageViews} visitas</span>
                        <span className="px-2 py-0.5 rounded-full" style={p.payReady ? { background: "#ECFDF5", color: "#166534" } : { background: "#F4F4F5", color: "#71717A" }}>{p.payReady ? "Cobros activos" : "Sin cobros"}</span>
                        {p.affiliateOn && <span className="px-2 py-0.5 rounded-full bg-[#F5F3FF] text-[#5B21B6]">Afiliados</span>}
                      </div>
                      {p.offer && <p className="text-[13px] text-[#9F1239]">Oferta: {p.offer}</p>}
                      {p.packages.length > 0 && (
                        <ul className="text-[13px] text-[#3F3F46] flex flex-col gap-0.5">
                          {p.packages.slice(0, 5).map((s, i) => (
                            <li key={i} className="flex justify-between gap-3">
                              <span className="truncate">{s.name}</span>
                              <b className="shrink-0">{s.price}</b>
                            </li>
                          ))}
                        </ul>
                      )}
                      <a href={url} target="_blank" rel="noopener noreferrer" className="mt-auto pt-2 text-[13.5px] font-semibold text-[#0A0A0A] underline underline-offset-2">
                        {p.published ? "Ver página" : "Ver borrador"} · sevrii.com/site/{p.slug} →
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Section>

        <Section title="Conversaciones con sus clientes" count={chats.length} id="chats">
          {chats.length === 0 ? (
            <Empty text="Ningún cliente le ha escrito todavía." />
          ) : (
            <div className="rounded-[22px] overflow-hidden" style={CARD}>
              {chats.slice(0, 8).map((c, i) => (
                <a key={c.id} href={`/admin/clientes/${id}/chat/${c.id}`} className="flex gap-3 px-5 py-3.5 hover:bg-[#FAFAF8]" style={{ borderTop: i ? "1px solid rgba(10,10,10,.06)" : undefined }}>
                  <span className="shrink-0 w-9 h-9 rounded-full grid place-items-center text-[14px] font-bold bg-[#F4F4F5] text-[#3F3F46]">{(c.name || "?").charAt(0).toUpperCase()}</span>
                  <span className="min-w-0 grow">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <b className="text-[14.5px] text-[#0A0A0A]">{c.name || "Visitante"}</b>
                      <span className="text-[12.5px] text-[#A1A1AA]">{[c.phone, c.email].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="block text-[13.5px] text-[#52525B] truncate">{c.lastMessage || "—"}</span>
                    <span className="block text-[12px] text-[#A1A1AA]">
                      {c.businessName} · {c.messages} mensajes · {ago(c.lastMessageAt || c.createdAt)}
                    </span>
                  </span>
                  <span className="self-center text-[#A1A1AA]">›</span>
                </a>
              ))}
              {chats.length > 8 && (
                <details style={{ borderTop: "1px solid rgba(10,10,10,.06)" }}>
                  <summary className="px-5 py-3.5 text-[13.5px] font-semibold text-[#15803D] cursor-pointer">Ver las otras {chats.length - 8} conversaciones</summary>
                  {chats.slice(8).map((c) => (
                    <a key={c.id} href={`/admin/clientes/${id}/chat/${c.id}`} className="flex gap-3 px-5 py-3 hover:bg-[#FAFAF8]" style={{ borderTop: "1px solid rgba(10,10,10,.06)" }}>
                      <span className="min-w-0 grow">
                        <b className="text-[14px] text-[#0A0A0A]">{c.name || "Visitante"}</b>{" "}
                        <span className="text-[12.5px] text-[#A1A1AA]">
                          {c.businessName} · {ago(c.lastMessageAt || c.createdAt)}
                        </span>
                        <span className="block text-[13px] text-[#52525B] truncate">{c.lastMessage || "—"}</span>
                      </span>
                      <span className="self-center text-[#A1A1AA]">›</span>
                    </a>
                  ))}
                </details>
              )}
            </div>
          )}
        </Section>

        <Section title="Videos para publicidad" count={uploaded.length} id="videos">
          {uploaded.length === 0 ? (
            <Empty text={ideas.length ? `No ha subido videos. Tiene ${ideas.length} ${ideas.length === 1 ? "idea" : "ideas"} de video de Claude.` : "No ha subido videos todavía."} />
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {uploaded.map((v) => (
                <div key={v.id} className="rounded-[18px] overflow-hidden flex flex-col" style={CARD}>
                  {v.videoUrl ? <video src={v.videoUrl} controls preload="metadata" playsInline className="w-full aspect-[9/16] object-cover bg-black" /> : <div className="aspect-[9/16] bg-[#04120d]" />}
                  <div className="p-3 flex flex-col gap-0.5">
                    <b className="text-[13.5px] text-[#0A0A0A] line-clamp-2">{v.title || "Video"}</b>
                    <span className="text-[12px] text-[#A1A1AA]">
                      {v.businessName} · {ago(v.uploadedAt || v.createdAt)}
                    </span>
                    {v.videoUrl && (
                      <a href={v.videoUrl} target="_blank" rel="noopener noreferrer" download className="text-[12.5px] font-semibold text-[#15803D] mt-1">
                        Descargar
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          {uploaded.length > 0 && ideas.length > 0 && <p className="text-[13px] text-[#71717A]">Además tiene {ideas.length} {ideas.length === 1 ? "idea" : "ideas"} de video sin grabar.</p>}
        </Section>

        <Section title="Anuncios" count={ads.length} id="anuncios">
          {ads.length === 0 ? (
            <Empty text="No ha pedido anuncios." />
          ) : (
            <div className="rounded-[22px] overflow-hidden" style={CARD}>
              {ads.map((a, i) => (
                <a key={a.id} href="/admin/anuncios" className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 hover:bg-[#FAFAF8]" style={{ borderTop: i ? "1px solid rgba(10,10,10,.06)" : undefined }}>
                  <b className="text-[14.5px] text-[#0A0A0A] grow min-w-0 truncate">{a.headline || a.businessName}</b>
                  <span className="text-[13px] text-[#3F3F46]">
                    {usd(a.budgetCents)} · {a.days} días
                  </span>
                  {a.spend !== null && <span className="text-[13px] text-[#71717A]">gastado ${a.spend.toFixed(2)}{a.clicks !== null ? ` · ${a.clicks} clics` : ""}</span>}
                  <span className="h-6 px-2.5 rounded-full text-[12px] font-semibold grid place-items-center bg-[#F4F4F5] text-[#3F3F46]">{AD_STATUS[a.status] ?? a.status}</span>
                  <span className="text-[12px] text-[#A1A1AA]">{day(a.createdAt)}</span>
                </a>
              ))}
            </div>
          )}
        </Section>

        <Section title="Avisos de este cliente" id="avisos">
          {events.length === 0 ? (
            <Empty text="Sin avisos todavía." />
          ) : (
            <div className="rounded-[22px] overflow-hidden" style={CARD}>
              {events.map((e, i) => (
                <div key={e.id} className="flex gap-3 px-5 py-3.5" style={{ borderTop: i ? "1px solid rgba(10,10,10,.06)" : undefined }}>
                  <span className="shrink-0 w-9 h-9 rounded-full grid place-items-center text-[16px]" style={{ background: KIND[e.kind].bg }} aria-hidden="true">
                    {KIND[e.kind].icon}
                  </span>
                  <span className="min-w-0">
                    <b className="text-[14.5px] text-[#0A0A0A]">{e.title}</b> <span className="text-[12.5px] text-[#A1A1AA]">{ago(e.createdAt)}</span>
                    <span className="block text-[13.5px] text-[#52525B] whitespace-pre-line">{e.body.replace(/\n*https?:\/\/\S+\s*$/, "")}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>
    </main>
  );
}


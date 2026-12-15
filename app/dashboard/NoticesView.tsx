"use client";

import { useEffect, useState } from "react";
import { openNoticesAction } from "@/app/noticeActions";
import type { UserNotice, NoticeKind } from "@/lib/userNotices";
import SevriiLoader from "@/components/SevriiLoader";

// Notificaciones: messages from Sevrii's team and what happened in the account
// (claims, refunds, payments, plan, ads). Opening it marks them read.

export const NOTICE_ICON: Record<NoticeKind, React.ReactNode> = {
  message: <path d="M4 5h16v11H8l-4 4z" />,
  claim: <path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6zM12 8v4M12 15.5h.01" />,
  refund: <path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4M12 8v8M14.5 9.5c-.5-.6-1.4-1-2.5-1-1.4 0-2.5.7-2.5 1.8 0 2.4 5 1.3 5 3.7 0 1.1-1.1 1.9-2.5 1.9-1.2 0-2.1-.4-2.6-1.1" />,
  payment: <path d="M3 7h18v11H3zM3 11h18M7 15h3" />,
  plan: <path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z" />,
  ad: <path d="M4 10v4h3l6 4V6L7 10zM17 9a4 4 0 0 1 0 6" />,
  review: <path d="M12 4l2.3 4.7 5.2.8-3.8 3.6.9 5.1L12 15.8 7.4 18.2l.9-5.1L4.5 9.5l5.2-.8z" />,
  account: <path d="M12 8.5a3.5 3.5 0 1 0 0 .01M5 20a7 7 0 0 1 14 0" />,
  interview: <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h10A1.5 1.5 0 0 1 16 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 3 16.5zM16 10.5l5-3v9l-5-3" />,
};

export default function NoticesView({ lang, onRead, onNavigate }: { lang: "es" | "en"; onRead: () => void; onNavigate: (link: string) => void }) {
  const es = lang === "es";
  const [list, setList] = useState<UserNotice[] | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    openNoticesAction()
      .then((r) => {
        if (!alive) return;
        setFresh(new Set(r.filter((n) => !n.read).map((n) => n.id)));
        setList(r);
        onRead();
      })
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loc = es ? "es-US" : "en-US";
  const when = (iso: string) => {
    const d = new Date(iso);
    const mins = Math.round((Date.now() - d.getTime()) / 60000);
    if (mins < 1) return es ? "ahora" : "now";
    if (mins < 60) return es ? `hace ${mins} min` : `${mins} min ago`;
    if (mins < 24 * 60) return es ? `hace ${Math.round(mins / 60)} h` : `${Math.round(mins / 60)} h ago`;
    return d.toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" });
  };

  return (
    <div className="min-h-[calc(100dvh-var(--hdr))] md:min-h-screen">
      <div className="max-w-[760px] mx-auto px-4 md:px-10 pt-5 md:pt-14 pb-12 md:pb-20 flex flex-col gap-5">
        <div className="dash-on-dark flex flex-col gap-1.5">
          <h1 className="text-[28px] md:text-[34px] font-medium tracking-[-0.03em] text-pfg">{es ? "Notificaciones" : "Notifications"}</h1>
          <p className="text-[14.5px] text-pmuted">
            {es ? "Mensajes del equipo de Sevrii y lo que pasa en tu cuenta: reclamos, devoluciones, pagos, tu plan y tus anuncios." : "Messages from the Sevrii team and what happens in your account: claims, refunds, payments, your plan and your ads."}
          </p>
        </div>

        {list === null ? (
          <div className="py-16 flex justify-center">
            <SevriiLoader label={es ? "Cargando…" : "Loading…"} />
          </div>
        ) : list.length === 0 ? (
          <div className="p-card p-8 md:p-10 flex flex-col items-center text-center gap-3">
            <span className="nt-ico nt-ico-lg">
              <BellIcon size={26} />
            </span>
            <span className="text-[17px] font-medium text-pfg">{es ? "No tienes notificaciones" : "No notifications yet"}</span>
            <span className="text-[14px] text-pmuted max-w-[420px]">
              {es ? "Aquí te avisamos si un cliente abre un reclamo, si hay una devolución, cuando recibes un pago y cuando Sevrii te escribe." : "We'll let you know here if a customer opens a claim, if there's a refund, when you get paid and when Sevrii writes to you."}
            </span>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {list.map((n) => (
              <li key={n.id} className={`p-card nt-item ${n.fromSevrii ? "nt-sevrii" : ""} ${fresh.has(n.id) ? "nt-new" : ""}`}>
                <span className="nt-ico">
                  {n.fromSevrii ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src="/assets/sevrii-logo.png" alt="" className="h-5 w-5 object-contain" />
                  ) : (
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {NOTICE_ICON[n.kind]}
                    </svg>
                  )}
                </span>
                <div className="min-w-0 grow flex flex-col gap-1">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    {n.fromSevrii && <span className="nt-tag">{es ? "Mensaje de Sevrii" : "Message from Sevrii"}</span>}
                    {fresh.has(n.id) && <span className="nt-dot" aria-label={es ? "Nueva" : "New"} />}
                    <span className="text-[12.5px] text-pmuted ml-auto whitespace-nowrap">{when(n.createdAt)}</span>
                  </div>
                  <span className="text-[16px] font-medium text-pfg leading-snug">{n.title}</span>
                  {n.body && <p className="text-[14.5px] text-pmuted leading-relaxed whitespace-pre-line">{n.body}</p>}
                  {n.link && n.link !== "/dashboard?view=notices" && (
                    <button type="button" onClick={() => onNavigate(n.link)} className="nt-link">
                      {es ? "Ver" : "Open"}
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M9 6l6 6-6 6" />
                      </svg>
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {list && list.length > 0 && (
          <p className="dash-on-dark text-[13px] text-pmuted text-center">
            {es ? "¿Quieres responder a Sevrii? Escríbenos a " : "Want to reply to Sevrii? Write to "}
            <a href="mailto:sevrii@sevrii.com" className="underline">sevrii@sevrii.com</a>
          </p>
        )}
      </div>
    </div>
  );
}

export function BellIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9" />
      <path d="M10 19a2 2 0 0 0 4 0" />
    </svg>
  );
}

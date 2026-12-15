"use client";

import { useEffect, useState } from "react";
import { latestNoticesAction } from "@/app/noticeActions";
import type { UserNotice } from "@/lib/userNotices";
import { BellIcon, NOTICE_ICON } from "./NoticesView";

// Home: the latest notifications, with a way into Notificaciones (also the bell
// at the top of the menu). Nothing shows until there's at least one.
export default function HomeNotices({ lang, onOpen }: { lang: "es" | "en"; onOpen: () => void }) {
  const es = lang === "es";
  const [list, setList] = useState<UserNotice[] | null>(null);

  useEffect(() => {
    let alive = true;
    latestNoticesAction()
      .then((r) => alive && setList(r))
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, []);

  if (!list || list.length === 0) return null;
  const unread = list.filter((n) => !n.read).length;
  const when = (iso: string) => {
    const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (mins < 1) return es ? "ahora" : "now";
    if (mins < 60) return es ? `hace ${mins} min` : `${mins} min ago`;
    if (mins < 24 * 60) return es ? `hace ${Math.round(mins / 60)} h` : `${Math.round(mins / 60)} h ago`;
    return new Date(iso).toLocaleDateString(es ? "es-US" : "en-US", { day: "numeric", month: "short" });
  };

  return (
    <section className="p-card p-5 md:p-7 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="nt-ico !w-9 !h-9">
            <BellIcon size={17} />
          </span>
          <span className="text-[17px] font-medium text-pfg">{es ? "Notificaciones" : "Notifications"}</span>
          {unread > 0 && <span className="nt-dot" aria-label={es ? `${unread} nuevas` : `${unread} new`} />}
        </div>
        <button type="button" onClick={onOpen} className="nt-link !mt-0 shrink-0 !bg-[#14532d] hover:!bg-[#0f4024]">
          {es ? "Ver todas" : "See all"}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 6l6 6-6 6" />
          </svg>
        </button>
      </div>
      <ul className="flex flex-col">
        {list.map((n) => (
          <li key={n.id}>
            <button type="button" onClick={onOpen} className="w-full flex items-center gap-3 py-3 text-left border-t border-black/[0.06]">
              <span className="h-8 w-8 shrink-0 rounded-full flex items-center justify-center" style={{ background: "#eef3ef", color: "#14532d" }}>
                {n.fromSevrii ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src="/assets/sevrii-logo.png" alt="" className="h-4 w-4 object-contain" />
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    {NOTICE_ICON[n.kind]}
                  </svg>
                )}
              </span>
              <span className={`grow min-w-0 truncate text-[14.5px] ${n.read ? "text-pmuted" : "text-pfg font-medium"}`}>{n.title}</span>
              <span className="shrink-0 text-[12.5px] text-pmuted">{when(n.createdAt)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

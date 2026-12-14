"use client";

import { usePathname } from "next/navigation";

const ITEMS: { href: string; label: string; d: string }[] = [
  { href: "/admin", label: "Resumen", d: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
  { href: "/admin/avisos", label: "Avisos", d: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" },
  { href: "/admin/clientes", label: "Clientes", d: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" },
  { href: "/admin/anuncios", label: "Anuncios", d: "M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM15 9a3 3 0 0 1 0 6M18 6a7 7 0 0 1 0 12" },
  { href: "/admin/costos", label: "Costos de IA", d: "M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" },
  { href: "/admin/confianza", label: "Confianza", d: "M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3zM9 12l2 2 4-4" },
];

export default function AdminNav({ pending, unread = 0 }: { pending: number; unread?: number }) {
  const path = usePathname();
  return (
    <nav className="flex md:flex-col gap-1 shrink-0">
      {ITEMS.map((it) => {
        const on = it.href === "/admin" ? path === "/admin" : path.startsWith(it.href);
        return (
          <a
            key={it.href}
            href={it.href}
            className="flex items-center gap-2.5 h-9 px-3 rounded-[9px] text-[14px] whitespace-nowrap"
            style={on ? { background: "rgba(255,255,255,.1)", color: "#fff", fontWeight: 500, boxShadow: "inset 0 0 0 1px rgba(255,255,255,.08)" } : { color: "rgba(255,255,255,.76)" }}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke={on ? "#3ddc84" : "currentColor"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={it.d} />
            </svg>
            <span className="grow">{it.label}</span>
            {it.href === "/admin/avisos" && unread > 0 && (
              <span className="h-5 min-w-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center" style={{ background: "#fff", color: "#04150c" }}>
                {unread > 99 ? "99+" : unread}
              </span>
            )}
            {it.href === "/admin/anuncios" && pending > 0 && (
              <span className="h-5 min-w-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center" style={{ background: "#3ddc84", color: "#04150c" }}>
                {pending}
              </span>
            )}
          </a>
        );
      })}
    </nav>
  );
}

import type { AdminEventKind } from "@/lib/adminEvents";

// Shared bits of the internal panel's pages.

export const CARD = { background: "#FFFFFF", boxShadow: "0 1px 2px rgba(10,10,10,.04), 0 10px 30px -14px rgba(10,10,10,.14), 0 0 0 1px rgba(10,10,10,.05)" } as const;

export const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export function ago(iso: string): string {
  if (!iso) return "—";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "ahora";
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return d < 30 ? `hace ${d} d` : day(iso);
}

export function day(iso: string): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("es-US", { day: "numeric", month: "short", year: "numeric", timeZone: "America/New_York" });
}

export function dayTime(iso: string): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("es-US", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
}

const PLAN_NAME: Record<string, string> = { free: "Gratis", starter: "Starter", pro: "Pro", team: "Equipo" };
const STATUS: Record<string, string> = { active: "activo", trialing: "de prueba", past_due: "pago atrasado", canceled: "cancelado", incomplete: "incompleto", unpaid: "sin pagar" };

export function PlanBadge({ plan, status, cancelAtPeriodEnd }: { plan: string; status?: string; cancelAtPeriodEnd?: boolean }) {
  const paid = plan !== "free" && ["active", "trialing", "past_due"].includes(status || "");
  const late = status === "past_due";
  const style = !paid
    ? { background: "#F4F4F5", color: "#52525B" }
    : late
      ? { background: "#FEF3C7", color: "#92400E" }
      : cancelAtPeriodEnd
        ? { background: "#FFE4E6", color: "#9F1239" }
        : { background: "#04120d", color: "#fff" };
  const label = paid ? `${PLAN_NAME[plan] ?? plan}${late ? " · pago atrasado" : cancelAtPeriodEnd ? " · se cancela" : ""}` : plan !== "free" && status ? `${PLAN_NAME[plan] ?? plan} · ${STATUS[status] ?? status}` : "Gratis";
  return (
    <span className="inline-flex items-center h-6 px-2.5 rounded-full text-[12px] font-semibold whitespace-nowrap" style={style}>
      {label}
    </span>
  );
}

export const KIND: Record<AdminEventKind, { icon: string; label: string; bg: string }> = {
  signup: { icon: "👋", label: "Cuenta nueva", bg: "#EEF2FF" },
  plan: { icon: "⭐", label: "Plan", bg: "#ECFDF5" },
  cancel: { icon: "⏸️", label: "Cancelación", bg: "#FFF1F2" },
  payment: { icon: "💳", label: "Pago", bg: "#ECFDF5" },
  affiliate: { icon: "🤝", label: "Afiliados", bg: "#F5F3FF" },
  claim: { icon: "🛡️", label: "Reclamo", bg: "#FFF7ED" },
  ad: { icon: "📣", label: "Anuncio", bg: "#FFFBEB" },
  review: { icon: "⭐", label: "Reseña", bg: "#FFFBEB" },
  system: { icon: "⚙️", label: "Sistema", bg: "#F4F4F5" },
};

export function PageHead({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-col gap-1 min-w-0">
        {eyebrow && <span className="pearl-eyebrow">{eyebrow}</span>}
        <h1 className="pearl-title break-words">{title}</h1>
      </div>
      {children}
    </div>
  );
}

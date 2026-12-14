import { notFound } from "next/navigation";
import BrandMark from "@/components/BrandMark";
import { getCurrentUser } from "@/lib/session";
import { isStaffAdmin } from "@/lib/billing";
import { pendingAdsCount } from "@/lib/adminStats";
import AdminNav from "./AdminNav";
import { unreadAdminEvents } from "@/lib/adminEvents";

// Sevrii's internal panel: only for Sevrii's own admins (SEVRII_ADMIN_EMAILS,
// with the email proven). Same look as the owner's panel.
export const metadata = { title: "Sevrii · Interno", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user || !isStaffAdmin(user)) notFound();
  const [pending, unread] = await Promise.all([pendingAdsCount(), unreadAdminEvents()]);
  return (
    <div className="min-h-dvh md:flex" style={{ background: "#F8F6F1" }}>
      <aside className="theme-dark auth-night !min-h-0 md:!min-h-dvh md:h-dvh md:w-[240px] md:shrink-0 md:sticky md:top-0 flex md:flex-col gap-3 md:gap-6 px-4 py-3 md:px-4 md:py-6 items-center md:items-stretch overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0 md:px-2">
          <BrandMark />
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] px-2 py-0.5 rounded-full" style={{ background: "rgba(61,220,132,.16)", color: "#3ddc84" }}>
            Interno
          </span>
        </div>
        <AdminNav pending={pending} unread={unread} />
        <a href="/dashboard" className="hidden md:block mt-auto px-3 text-[12.5px]" style={{ color: "rgba(255,255,255,.6)" }}>
          ← Volver al panel
        </a>
      </aside>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}

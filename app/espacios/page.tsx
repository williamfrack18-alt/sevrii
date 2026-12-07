import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { listProjects } from "@/lib/db";
import { getLang } from "@/lib/lang";
import { spaceOfKind } from "@/lib/space";
import { logoutAction } from "@/app/actions";

// "¿A dónde quieres entrar?" — like choosing a Netflix profile: the person's
// businesses on Sevrii, or their Sevrii Work profile. Shown after signing in
// when they have both, and from "Cambiar de espacio" in the panel.

export const metadata = { robots: { index: false, follow: false }, title: "Sevrii" };
export const dynamic = "force-dynamic";

const T = {
  es: {
    title: "¿A dónde quieres entrar?",
    services: "Mis negocios",
    servicesSub: (n: number) => (n === 1 ? "1 negocio" : `${n} negocios`),
    servicesNone: "Crea tu negocio",
    work: "Mi perfil de trabajo",
    workNone: "Crea tu perfil",
    hint: "Puedes cambiar de espacio cuando quieras desde el menú de tu cuenta.",
    logout: "Cerrar sesión",
  },
  en: {
    title: "Where do you want to go?",
    services: "My businesses",
    servicesSub: (n: number) => (n === 1 ? "1 business" : `${n} businesses`),
    servicesNone: "Create your business",
    work: "My work profile",
    workNone: "Create your profile",
    hint: "You can switch spaces anytime from your account menu.",
    logout: "Sign out",
  },
};

export default async function SpacesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.business) redirect("/start");
  const t = T[(await getLang()) === "en" ? "en" : "es"];
  const projects = await listProjects(user.id);
  const services = projects.filter((p) => spaceOfKind(p.kind) === "services");
  const work = projects.find((p) => spaceOfKind(p.kind) === "work");

  const card = (href: string, label: string, sub: string, brand: string, icon: React.ReactNode, empty: boolean) => (
    <a href={href} className={`sp-card${empty ? " empty" : ""}`}>
      <span className="sp-tile">
        {icon}
        <span className="sp-brand">{brand}</span>
      </span>
      <span className="sp-label">{label}</span>
      <span className="sp-sub">{sub}</span>
    </a>
  );

  return (
    <main className="sp-root">
      <style>{CSS}</style>
      <div className="sp-top">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/assets/sevrii-logo.png" alt="" width={34} height={34} />
        <span>Sevrii</span>
      </div>
      <h1>{t.title}</h1>
      <div className="sp-grid">
        {card(
          "/espacios/ir?space=services",
          t.services,
          services.length ? t.servicesSub(services.length) : t.servicesNone,
          "Sevrii",
          <svg width="54" height="54" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9l1.5-5h15L21 9" /><path d="M4 9v11h16V9" /><path d="M3 9h18" /><path d="M9 20v-6h6v6" /></svg>,
          !services.length,
        )}
        {card(
          "/espacios/ir?space=work",
          t.work,
          work ? work.name : t.workNone,
          "Sevrii Work",
          <svg width="54" height="54" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><path d="M3 12.5h18" /></svg>,
          !work,
        )}
      </div>
      <p className="sp-hint">{t.hint}</p>
      <form action={logoutAction}>
        <button type="submit" className="sp-out">{t.logout}</button>
      </form>
    </main>
  );
}

const CSS = `
.sp-root{min-height:100vh;min-height:100dvh;background:#050806;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:40px 16px;font-family:inherit}
.sp-top{position:absolute;top:22px;left:24px;display:flex;align-items:center;gap:10px;font-size:20px;font-weight:600}
.sp-root h1{font-size:clamp(28px,5vw,46px);font-weight:400;letter-spacing:-.02em;margin:0 0 40px;text-align:center}
.sp-grid{display:flex;gap:28px;flex-wrap:wrap;justify-content:center}
.sp-card{display:flex;flex-direction:column;align-items:center;gap:10px;text-decoration:none;color:#c9c9c9;width:min(240px,42vw)}
.sp-tile{width:100%;aspect-ratio:1;border-radius:18px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;color:#fff;background:linear-gradient(150deg,#1d2b22 0%,#0b120d 100%);border:3px solid transparent;transition:border-color .15s,transform .15s}
.sp-card:nth-child(2) .sp-tile{background:linear-gradient(150deg,#26262b 0%,#0d0d10 100%)}
.sp-card.empty .sp-tile{background:transparent;border:2px dashed rgba(255,255,255,.28);color:rgba(255,255,255,.7)}
.sp-brand{font-size:15px;font-weight:600;letter-spacing:.01em;opacity:.85}
.sp-card:hover .sp-tile,.sp-card:focus-visible .sp-tile{border-color:#fff;transform:scale(1.03)}
.sp-card:hover,.sp-card:focus-visible{color:#fff;outline:none}
.sp-label{font-size:18px;font-weight:500}
.sp-sub{font-size:13.5px;color:#8a8a8a;text-align:center;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sp-hint{margin:44px 0 10px;font-size:13.5px;color:#7d7d7d;text-align:center}
.sp-out{background:none;border:1px solid rgba(255,255,255,.3);color:#bdbdbd;border-radius:999px;padding:9px 20px;font-size:13.5px;cursor:pointer}
.sp-out:hover{color:#fff;border-color:#fff}
@media (max-width:480px){.sp-grid{gap:16px}.sp-label{font-size:15.5px}.sp-root h1{margin-bottom:28px}}
`;

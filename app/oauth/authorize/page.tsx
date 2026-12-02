import { redirect } from "next/navigation";
import BrandMark from "@/components/BrandMark";
import { getCurrentUser } from "@/lib/session";
import { getLang } from "@/lib/lang";
import { getClient, redirectAllowed } from "@/lib/oauth";
import { approveOAuthAction, denyOAuthAction } from "./actions";

// "Claude wants to connect to your Sevrii account": the owner signs in (if
// needed) and says yes or no. Nothing is shared until they press "Permitir".
export const metadata = { robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const T = {
  es: {
    title: (app: string) => `${app} quiere conectarse a tu cuenta de Sevrii`,
    sub: "Así podrás manejar tu negocio desde ese chat de IA. Podrá:",
    can: ["Armar y editar tu página (textos, paquetes y secciones)", "Ver tus conversaciones con clientes y responderlas por ti", "Ver las visitas, contactos y ventas de tu página", "Ver y cambiar tus paquetes y precios", "Crear links de pago", "Preparar anuncios que Sevrii publica por ti (solo con tu pago)"],
    note: "Solo cuando tú se lo pidas en ese chat. Puedes desconectarlo cuando quieras desde tu cuenta de Sevrii.",
    as: (e: string) => `Conectando como ${e}`,
    allow: "Permitir",
    deny: "Cancelar",
    bad: "Este enlace de conexión no es válido o ya venció. Vuelve a intentarlo desde la app de IA.",
    rate: "Hiciste muchos intentos. Espera un rato y vuelve a intentarlo.",
    unknown: "Una app de IA",
  },
  en: {
    title: (app: string) => `${app} wants to connect to your Sevrii account`,
    sub: "So you can run your business from that AI chat. It will be able to:",
    can: ["Build and edit your page (copy, packages and sections)", "See your customer conversations and reply for you", "See your page's visits, contacts and sales", "See and change your packages and prices", "Create payment links", "Prepare ads that Sevrii runs for you (only once you pay)"],
    note: "Only when you ask it to in that chat. You can disconnect it any time from your Sevrii account.",
    as: (e: string) => `Connecting as ${e}`,
    allow: "Allow",
    deny: "Cancel",
    bad: "This connection link isn't valid or has expired. Try again from the AI app.",
    rate: "Too many attempts. Wait a bit and try again.",
    unknown: "An AI app",
  },
};

export default async function AuthorizePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = (await searchParams) ?? {};
  const lang = (await getLang()) === "en" ? "en" : "es";
  const t = T[lang];
  const clientId = one(sp.client_id);
  const redirectUri = one(sp.redirect_uri);
  const challenge = one(sp.code_challenge);
  const method = one(sp.code_challenge_method);
  const state = one(sp.state);
  const client = clientId ? await getClient(clientId) : null;
  const valid =
    !one(sp.error) &&
    one(sp.response_type) === "code" &&
    client !== null &&
    redirectAllowed(client, redirectUri) &&
    method === "S256" &&
    /^[A-Za-z0-9_-]{43,128}$/.test(challenge);

  const shell = (body: React.ReactNode) => (
    <div className="theme-dark auth-night flex flex-col min-h-dvh">
      <header className="h-[78px] px-6 sm:px-10 flex items-center">
        <BrandMark />
      </header>
      <main className="flex-1 flex items-center justify-center px-6 pb-20">
        <div className="w-full max-w-[460px] flex flex-col gap-6">{body}</div>
      </main>
    </div>
  );

  if (!valid) return shell(<p className="text-[16px] leading-relaxed">{one(sp.error) === "rate" ? t.rate : t.bad}</p>);

  // Not signed in: log in (or sign up) and come back here.
  const user = await getCurrentUser();
  if (!user) {
    const here = `/oauth/authorize?${new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : []))).toString()}`;
    redirect(`/api/oauth/login?next=${encodeURIComponent(here)}`);
  }

  const app = client!.name || t.unknown;
  const hidden = (
    <>
      <input type="hidden" name="client_id" value={clientId} />
      <input type="hidden" name="redirect_uri" value={redirectUri} />
      <input type="hidden" name="code_challenge" value={challenge} />
      <input type="hidden" name="state" value={state} />
    </>
  );
  return shell(
    <>
      <div className="flex flex-col gap-3">
        <h1 className="text-[30px] leading-[1.15] font-medium">{t.title(app)}</h1>
        <p className="text-muted text-[15.5px]">{t.sub}</p>
      </div>
      <ul className="flex flex-col gap-2.5">
        {t.can.map((c) => (
          <li key={c} className="flex gap-2.5 text-[15px] leading-snug">
            <span style={{ color: "#3ddc84" }}>✓</span>
            {c}
          </li>
        ))}
      </ul>
      <p className="text-[13.5px] text-muted leading-relaxed">{t.note}</p>
      <p className="text-[13px] text-mutedLight">{t.as(user!.email)}</p>
      <div className="flex gap-3">
        <form action={approveOAuthAction} className="flex-1">
          {hidden}
          <button type="submit" className="w-full h-12 rounded-full text-[15px] font-semibold" style={{ background: "#fff", color: "#04150c" }}>
            {t.allow}
          </button>
        </form>
        <form action={denyOAuthAction}>
          {hidden}
          <button type="submit" className="h-12 px-6 rounded-full text-[15px] font-medium" style={{ background: "rgba(255,255,255,.08)", color: "#fff", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.18)" }}>
            {t.deny}
          </button>
        </form>
      </div>
    </>
  );
}

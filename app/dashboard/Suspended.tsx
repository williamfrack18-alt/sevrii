import { logoutAction } from "@/app/actions";
import { SEVRII_EMAIL } from "@/lib/email";

// A suspended account (e.g. charging customers outside Sevrii): no panel, its
// pages are offline and payments are off until Sevrii reactivates it.
export default function Suspended({ lang, reason }: { lang: "es" | "en"; reason: string | null }) {
  const es = lang !== "en";
  return (
    <div className="min-h-dvh flex items-center justify-center px-4 py-10" style={{ background: "#F8F6F1" }}>
      <div className="glow-card w-full max-w-[620px] p-7 md:p-10 flex flex-col gap-4">
        <div className="glow-n">Sevrii</div>
        <h1 className="glow-h !text-[32px] md:!text-[40px]">{es ? "Tu cuenta está suspendida" : "Your account is suspended"}</h1>
        <p className="glow-lead">
          {es
            ? "Sevrii suspendió tu cuenta por incumplir los Términos. Mientras tanto tus páginas no se muestran y no puedes cobrar."
            : "Sevrii suspended your account for breaking the Terms. Meanwhile your pages aren't shown and you can't take payments."}
        </p>
        {reason && (
          <div className="glow-box px-4 py-3 text-[14.5px] text-white">
            {es ? "Motivo: " : "Reason: "}
            {reason}
          </div>
        )}
        <p className="text-[14px]" style={{ color: "rgba(255,255,255,.7)" }}>
          {es ? "Si crees que es un error, escríbenos a " : "If you think this is a mistake, write to "}
          <a href={`mailto:${SEVRII_EMAIL}`} className="underline text-white">
            {SEVRII_EMAIL}
          </a>
          .
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <a href={es ? "/terminos" : "/en/terminos"} className="glow-ghost" target="_blank" rel="noreferrer">
            {es ? "Ver los Términos" : "See the Terms"}
          </a>
          <form action={logoutAction}>
            <button type="submit" className="glow-ghost">
              {es ? "Cerrar sesión" : "Sign out"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

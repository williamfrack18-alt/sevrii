"use client";

import "../profiles.css";
import { useState, useTransition } from "react";
import { logoutAction, startProjectAction } from "@/app/actions";
import SevriiLoader from "@/components/SevriiLoader";

type Mode = "existing" | "new" | "job";
type Lang = "es" | "en";

const T = {
  es: {
    step1: "Crea tu perfil",
    step1Sub: "Ponle nombre. Puede ser el nombre de tu negocio o tu propio nombre.",
    placeholder: "Ej: Barbería Ana, o Ana López",
    next: "Siguiente",
    step2: (n: string) => `¿Qué es «${n}»?`,
    step2Sub: "Elige uno. Así Sevrii te prepara el panel justo para eso.",
    existing: ["Ya ofrezco un servicio", "Tienes clientes o ya trabajas en esto. Armamos tu página, cobras con Sevrii y te traemos clientes."],
    newer: ["Quiero empezar un servicio nuevo", "Tienes una idea o una habilidad. Te ayudamos a convertirla en un servicio que se vende."],
    job: ["Busco empleo", "Quieres que te contraten. Armamos tu perfil para empresas y te escriben por el chat de Sevrii Work."],
    jobTag: "Sevrii Work",
    jobTaken: "Ya tienes tu perfil de trabajo (uno por persona).",
    fullPlan: "Tu plan ya no admite más negocios.",
    create: "Crear perfil",
    creating: "Creando tu perfil…",
    back: "Atrás",
    toProfiles: "Volver a perfiles",
    logout: "Cerrar sesión",
    affiliate: "¿Solo quieres ganar como afiliado?",
    affiliateLink: "Entra al panel de afiliados",
    plans: "Ver planes",
    error: "No pudimos crear el perfil. Revisa tu conexión e inténtalo de nuevo.",
  },
  en: {
    step1: "Create your profile",
    step1Sub: "Give it a name. It can be your business's name or your own name.",
    placeholder: "E.g. Ana's Barbershop, or Ana Lopez",
    next: "Next",
    step2: (n: string) => `What is “${n}”?`,
    step2Sub: "Pick one, so Sevrii sets up the panel for exactly that.",
    existing: ["I already offer a service", "You have customers or already do this work. We build your page, you get paid with Sevrii and we bring you customers."],
    newer: ["I want to start a new service", "You have an idea or a skill. We help you turn it into a service that sells."],
    job: ["I'm looking for a job", "You want to get hired. We build your profile for companies and they message you on Sevrii Work."],
    jobTag: "Sevrii Work",
    jobTaken: "You already have your work profile (one per person).",
    fullPlan: "Your plan doesn't allow more businesses.",
    create: "Create profile",
    creating: "Creating your profile…",
    back: "Back",
    toProfiles: "Back to profiles",
    logout: "Sign out",
    affiliate: "Only want to earn as an affiliate?",
    affiliateLink: "Go to the affiliate panel",
    plans: "See plans",
    error: "We couldn't create the profile. Check your connection and try again.",
  },
};

export default function NewProfile({ lang, first, hasWork, roomForBusiness, initial }: { lang: Lang; first: boolean; hasWork: boolean; roomForBusiness: boolean; initial: Mode | null }) {
  const t = T[lang];
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState("");
  const usable = (m: Mode) => (m === "job" ? !hasWork : roomForBusiness);
  const [mode, setMode] = useState<Mode | null>(initial && usable(initial) ? initial : null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const clean = name.replace(/\s+/g, " ").trim();

  function create() {
    if (!mode || !clean) return;
    setError("");
    start(async () => {
      try {
        const r = await startProjectAction(mode, !first, clean);
        if (r && "error" in r) setError(r.error);
      } catch (err) {
        // Next's own navigation (into the new profile's panel) must go through.
        if (String((err as { digest?: string })?.digest || "").startsWith("NEXT_")) throw err;
        setError(t.error);
      }
    });
  }

  const card = (m: Mode, [title, text]: string[], tag?: string) => (
    <button key={m} type="button" className={`pf-type${mode === m ? " on" : ""}`} disabled={!usable(m)} onClick={() => setMode(m)} aria-pressed={mode === m}>
      {tag && <small>{tag}</small>}
      <b>{title}</b>
      <span>{!usable(m) ? (m === "job" ? t.jobTaken : t.fullPlan) : text}</span>
    </button>
  );

  return (
    <main className="pf-root">
      {pending && <SevriiLoader full label={t.creating} />}
      <div className="pf-top">
        <span className="pf-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/sevrii-logo.png" alt="" />
          Sevrii
        </span>
        {first ? (
          <form action={logoutAction}>
            <button type="submit" className="pf-link">{t.logout}</button>
          </form>
        ) : (
          <a href="/perfiles" className="pf-link">{t.toProfiles}</a>
        )}
      </div>

      <div className="pf-steps" aria-hidden="true">
        <i className="on" />
        <i className={step === 2 ? "on" : ""} />
      </div>

      {step === 1 ? (
        <form
          className="pf-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (clean) setStep(2);
          }}
        >
          <h1 className="pf-title">{t.step1}</h1>
          <p className="pf-sub">{t.step1Sub}</p>
          <input className="pf-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={t.placeholder} aria-label={t.step1} autoFocus />
          <button type="submit" className="pf-btn solid" disabled={!clean}>
            {t.next}
          </button>
          {first && (
            <p className="pf-note">
              {t.affiliate} <a href="/panel-afiliado">{t.affiliateLink}</a>
            </p>
          )}
        </form>
      ) : (
        <>
          <h1 className="pf-title">{t.step2(clean)}</h1>
          <p className="pf-sub">{t.step2Sub}</p>
          <div className="pf-types">
            {card("existing", t.existing)}
            {card("new", t.newer)}
            {card("job", t.job, t.jobTag)}
          </div>
          {!roomForBusiness && (
            <p className="pf-note">
              {t.fullPlan} <a href="/dashboard?view=plans&need=projects">{t.plans}</a>
            </p>
          )}
          <button type="button" className="pf-btn solid" disabled={!mode || pending} onClick={create}>
            {pending ? "…" : t.create}
          </button>
          {error && <p className="pf-err" role="alert">{error}</p>}
          <button type="button" className="pf-link" style={{ marginTop: 14 }} onClick={() => setStep(1)}>
            ← {t.back}
          </button>
        </>
      )}
    </main>
  );
}

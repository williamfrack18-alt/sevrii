"use client";

import { BRAIN_OFF, START_TEXT_NO_BRAIN } from "@/lib/brainOff";
import { useState, useTransition } from "react";
import { useLang, useT } from "@/components/LangProvider";
import { startProjectAction } from "@/app/actions";
import SevriiLoader from "@/components/SevriiLoader";

export default function PathPicker({ newProject = false, initial = null }: { newProject?: boolean; initial?: "existing" | "new" | "job" | "agent" | null }) {
  // AI agents and robots are coming soon: the two service paths and Empleo start a project.
  const [selected, setSelected] = useState<"existing" | "new" | "job" | null>(initial === "agent" ? null : initial);
  const [pending, start] = useTransition();
  // Why the project wasn't created (shown under the button, never a silent return).
  const [error, setError] = useState("");
  const t = useT();
  const es = useLang() === "es";
  const nb = START_TEXT_NO_BRAIN[es ? "es" : "en"];

  function go(mode: "existing" | "new" | "job") {
    setError("");
    start(async () => {
      try {
        const r = await startProjectAction(mode, newProject);
        if (r && "error" in r) setError(r.error);
      } catch (err) {
        // Next's own navigation (the redirect into the new project) must go through.
        if (String((err as { digest?: string })?.digest || "").startsWith("NEXT_")) throw err;
        setError(es ? "No pudimos crear el proyecto. Revisa tu conexión e inténtalo de nuevo." : "We couldn't create the project. Check your connection and try again.");
      }
    });
  }

  function cardStyle(active: boolean) {
    return `text-left rounded-2xl p-7 flex flex-col gap-4 border-2 transition ${
      active ? "border-ink bg-mint" : "border-border bg-white hover:border-borderStrong"
    }`;
  }

  return (
    <div className="flex flex-col items-center gap-7">
      {/* From the choice to the dashboard: Sevrii's logo loading */}
      {pending && <SevriiLoader full label={es ? "Preparando tu proyecto…" : "Getting your project ready…"} />}
      <div className={`grid grid-cols-1 ${!newProject || initial === "job" ? "md:grid-cols-3" : "md:grid-cols-2"} gap-5 w-full max-w-[1020px]`}>
        <button type="button" onClick={() => setSelected("existing")} className={cardStyle(selected === "existing")}>
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#122118" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="7" width="18" height="13" rx="2" />
            <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
            <path d="M3 12h18" />
          </svg>
          <div className="flex flex-col gap-1.5">
            <h3 className="text-[18px] font-semibold">{newProject ? t.start.newProjectExistingTitle : t.start.existingTitle}</h3>
            <p className="text-[14px] text-muted leading-relaxed">{newProject ? (BRAIN_OFF ? nb.newProjectExistingText : t.start.newProjectExistingText) : t.start.existingText}</p>
          </div>
        </button>
        <button type="button" onClick={() => setSelected("new")} className={cardStyle(selected === "new")}>
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#122118" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 18h6M10 21h4" />
            <path d="M12 3a6 6 0 0 0-4 10.4c.6.55 1 1.36 1 2.2v.4h6v-.4c0-.84.4-1.65 1-2.2A6 6 0 0 0 12 3z" />
          </svg>
          <div className="flex flex-col gap-1.5">
            <h3 className="text-[18px] font-semibold">{newProject ? t.start.newProjectNewTitle : t.start.newTitle}</h3>
            <p className="text-[14px] text-muted leading-relaxed">{BRAIN_OFF ? (newProject ? nb.newProjectNewText : nb.newText) : newProject ? t.start.newProjectNewText : t.start.newText}</p>
          </div>
        </button>
        {/* Empleo: working for someone else, with the same help (research, profile, page).
            A new project from inside "Mis negocios" is a business: Sevrii Work is its own space. */}
        {(!newProject || initial === "job") && (
        <button type="button" onClick={() => setSelected("job")} className={cardStyle(selected === "job")}>
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#122118" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="7.5" r="3.5" />
            <path d="M5 20a7 7 0 0 1 14 0" />
            <path d="M16.5 13.5l1.5 1.5 3-3" />
          </svg>
          <div className="flex flex-col gap-1.5">
            <h3 className="text-[18px] font-semibold">{t.start.jobTitle}</h3>
            <p className="text-[14px] text-muted leading-relaxed">{BRAIN_OFF ? nb.jobText : t.start.jobText}</p>
          </div>
        </button>
        )}
      </div>

      {/* Coming soon: shown, not usable yet */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-[1020px]">
        {[
          [es ? "Agente de IA" : "AI agent", es ? "Un agente que hace el servicio por ti, las 24 horas." : "An agent that does the service for you, 24/7."],
          [es ? "Robots" : "Robots", es ? "Robots que trabajan en tu negocio de servicios." : "Robots that work in your service business."],
        ].map(([title, text]) => (
          <div key={title} aria-disabled="true" className="rounded-2xl px-5 py-4 flex items-center gap-4 border border-border bg-white opacity-70">
            <div className="flex flex-col gap-0.5 min-w-0 grow">
              <span className="text-[15px] font-semibold">{title}</span>
              <span className="text-[13px] text-muted leading-snug">{text}</span>
            </div>
            <span className="shrink-0 text-[12px] font-semibold px-3 py-1 rounded-full bg-mint">{es ? "Próximamente" : "Coming soon"}</span>
          </div>
        ))}
      </div>

      <p className="text-[13px] text-mutedLight italic">{BRAIN_OFF ? nb.note : t.start.note}</p>

      <button
        type="button"
        disabled={!selected || pending}
        onClick={() => selected && go(selected)}
        className={`w-[220px] h-[48px] rounded-[10px] text-[15px] font-semibold ${
          selected && !pending ? "btn-primary" : "bg-borderStrong text-mutedLight cursor-not-allowed"
        }`}
      >
        {pending ? "…" : t.common.continue}
      </button>
      {error && (
        <p role="alert" className="max-w-[520px] text-center text-[14px] leading-relaxed text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

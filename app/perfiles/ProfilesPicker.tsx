"use client";

import "./profiles.css";
import { useState, useTransition } from "react";
import { deleteProjectAction, logoutAction } from "@/app/actions";
import { profileInitials as initials, profileTone as tone } from "@/lib/profileLook";

type Profile = { id: string; name: string; cover: string; work: boolean; published: boolean };
type Lang = "es" | "en";

const T = {
  es: {
    title: "¿Con qué perfil quieres entrar?",
    manageTitle: "Administrar perfiles",
    manageSub: "Toca un perfil para borrarlo.",
    add: "Agregar perfil",
    manage: "Administrar perfiles",
    done: "Listo",
    open: "Abierto",
    business: "Sevrii",
    work: "Sevrii Work",
    draft: "Borrador",
    limit: "Tu plan ya no admite más negocios.",
    plans: "Ver planes",
    back: "Volver al panel",
    logout: "Cerrar sesión",
    delAsk: (n: string) => `¿Borrar «${n}»?`,
    delWarn: "Se borran para siempre su página, sus paquetes, sus chats, sus campañas y sus links de pago. No se puede deshacer.",
    delYes: "Sí, borrar para siempre",
    deleting: "Borrando…",
    cancel: "Cancelar",
    delFailed: "No se pudo borrar. Inténtalo de nuevo.",
  },
  en: {
    title: "Which profile do you want to use?",
    manageTitle: "Manage profiles",
    manageSub: "Tap a profile to delete it.",
    add: "Add profile",
    manage: "Manage profiles",
    done: "Done",
    open: "Open",
    business: "Sevrii",
    work: "Sevrii Work",
    draft: "Draft",
    limit: "Your plan doesn't allow more businesses.",
    plans: "See plans",
    back: "Back to the panel",
    logout: "Sign out",
    delAsk: (n: string) => `Delete “${n}”?`,
    delWarn: "Its page, packages, chats, campaigns and payment links are deleted forever. This can't be undone.",
    delYes: "Yes, delete forever",
    deleting: "Deleting…",
    cancel: "Cancel",
    delFailed: "It couldn't be deleted. Please try again.",
  },
};

export default function ProfilesPicker({ lang, profiles, currentId, canAdd, atLimit }: { lang: Lang; profiles: Profile[]; currentId: string; canAdd: boolean; atLimit: boolean }) {
  const t = T[lang];
  const [manage, setManage] = useState(false);
  const [confirm, setConfirm] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  return (
    <main className="pf-root">
      <div className="pf-top">
        <a href="/dashboard" className="pf-brand" aria-label={t.back}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/sevrii-logo.png" alt="" />
          Sevrii
        </a>
        <form action={logoutAction}>
          <button type="submit" className="pf-link">{t.logout}</button>
        </form>
      </div>

      <h1 className="pf-title">{manage ? t.manageTitle : t.title}</h1>
      <p className="pf-sub">{manage ? t.manageSub : " "}</p>

      <div className="pf-grid">
        {profiles.map((p) => {
          const inner = (
            <>
              <span className="pf-tile" style={{ background: tone(p.id) }}>
                <span className="pf-initials">{initials(p.name)}</span>
                {p.cover && (
                  // A photo that doesn't load leaves the initials showing.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.cover} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                )}
                {!manage && p.id === currentId && <span className="pf-here">{t.open}</span>}
                {manage && (
                  <span className="pf-trash" aria-hidden="true">
                    <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
                  </span>
                )}
              </span>
              <span className="pf-name">{p.name}</span>
              <span className={`pf-tag${p.work ? " work" : ""}`}>
                {p.work ? t.work : t.business}
                {!p.published ? ` · ${t.draft}` : ""}
              </span>
            </>
          );
          return manage ? (
            <button key={p.id} type="button" className="pf-card pf-manage" onClick={() => { setError(""); setConfirm(p); }} aria-label={t.delAsk(p.name)}>
              {inner}
            </button>
          ) : (
            <a key={p.id} href={`/perfiles/ir?id=${encodeURIComponent(p.id)}`} className="pf-card">
              {inner}
            </a>
          );
        })}

        {!manage && canAdd && (
          <a href="/perfiles/nuevo" className="pf-card pf-add">
            <span className="pf-tile">
              <span className="pf-plus">+</span>
            </span>
            <span className="pf-name">{t.add}</span>
          </a>
        )}
      </div>

      {!manage && atLimit && (
        <p className="pf-note">
          {t.limit} <a href="/dashboard?view=plans&need=projects">{t.plans}</a>
        </p>
      )}

      <button type="button" className="pf-btn" onClick={() => setManage((m) => !m)}>
        {manage ? t.done : t.manage}
      </button>

      {confirm && (
        <div className="pf-modal" role="alertdialog" aria-modal="true" aria-label={t.delAsk(confirm.name)} onClick={() => !pending && setConfirm(null)}>
          <div className="pf-dialog" onClick={(e) => e.stopPropagation()}>
            <h2>{t.delAsk(confirm.name)}</h2>
            <p>{t.delWarn}</p>
            {error && <p style={{ color: "#f87171" }}>{error}</p>}
            <div className="pf-row">
              <button
                type="button"
                className="danger"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    setError("");
                    try {
                      const res = await deleteProjectAction(confirm.id, "profiles");
                      if (res?.error) setError(res.error === "invalid" ? t.delFailed : res.error);
                    } catch (err) {
                      // The redirect back to /perfiles (or /start) must go through.
                      if (String((err as { digest?: string })?.digest || "").startsWith("NEXT_")) throw err;
                      setError(t.delFailed);
                    }
                  })
                }
              >
                {pending ? t.deleting : t.delYes}
              </button>
              <button type="button" disabled={pending} onClick={() => setConfirm(null)}>
                {t.cancel}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

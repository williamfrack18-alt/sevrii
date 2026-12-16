"use client";

import { useCallback, useEffect, useState } from "react";
import { InterviewCard, VideoIcon } from "@/components/InterviewParts";
import { candidateCalendarAction, candidateInterviewAction, listCallsAction, type CallItem } from "@/app/interviewActions";
import { cachedView, loadView, putView } from "./viewCache";

// Store → Videollamadas: every video call of this page in one place. Customers
// call right now or ask for a day and time from the page's chat; the owner
// answers, joins, and after the call sends the payment link.

const T = {
  es: {
    title: "Videollamadas",
    titleJob: "Entrevistas por video",
    sub: "Atiende a tus clientes cara a cara, aquí mismo en Sevrii. Te llaman o te piden una hora desde el chat de tu página.",
    subJob: "Las empresas te invitan a una entrevista desde el chat de tu perfil. Contesta y entra desde aquí.",
    pending: "Por responder",
    next: "Próximas",
    past: "Anteriores",
    done: "Hechas",
    openChat: "Abrir chat",
    customer: "Cliente",
    emptyTitle: "Todavía no tienes videollamadas",
    emptyText: "En el chat de tu página tus clientes ven “Videollamada ahora” y “Agendar”. Cuando alguien te llame, te llega el aviso y aparece aquí.",
    seePage: "Ver mi página",
    how: [
      ["Te llaman o agendan", "Desde el chat de tu página, en dos toques."],
      ["Contestas aquí", "Aceptas, propones otra hora o entras a la llamada."],
      ["Cobras al terminar", "Le mandas el link de pago en el mismo chat."],
    ],
  },
  en: {
    title: "Video calls",
    titleJob: "Video interviews",
    sub: "Meet your customers face to face, right here on Sevrii. They call you or ask for a time from the chat on your page.",
    subJob: "Companies invite you to an interview from the chat on your profile. Answer and join from here.",
    pending: "Waiting for you",
    next: "Coming up",
    past: "Earlier",
    done: "Done",
    openChat: "Open chat",
    customer: "Customer",
    emptyTitle: "No video calls yet",
    emptyText: "In the chat on your page your customers see “Video call now” and “Schedule”. When someone calls, you get the notice and it shows up here.",
    seePage: "See my page",
    how: [
      ["They call or schedule", "From the chat on your page, in two taps."],
      ["You answer here", "Accept, suggest another time or join the call."],
      ["Get paid after", "Send the payment link in the same chat."],
    ],
  },
};

export default function CallsView({ businessId, lang, job = false, onOpenChat, onStore }: { businessId: string; lang: "es" | "en"; job?: boolean; onOpenChat: (conversationId: string, pay?: boolean) => void; onStore: () => void }) {
  const t = T[lang];
  const key = `calls:${businessId}`;
  const [list, setList] = useState<CallItem[] | null>(() => cachedView<CallItem[]>(key));

  const refresh = useCallback(() => {
    loadView(key, () => listCallsAction(businessId))
      .then((r) => {
        if (r) {
          setList(r);
          putView(key, r);
        }
      })
      .catch(() => {});
  }, [key, businessId]);

  useEffect(() => {
    refresh();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 10000);
    return () => clearInterval(id);
  }, [refresh]);

  const all = list ?? [];
  const pending = all.filter((c) => c.view.status === "proposed" && !c.view.mine);
  const next = all.filter((c) => (c.view.status === "proposed" && c.view.mine) || (c.view.status === "accepted" && !c.view.done));
  const past = all.filter((c) => !pending.includes(c) && !next.includes(c)).slice(0, 24);
  const doneN = all.filter((c) => c.view.done || c.view.status === "over").length;

  const group = (title: string, items: CallItem[]) =>
    items.length > 0 && (
      <section className="flex flex-col gap-3">
        <h2 className="text-[13px] font-semibold tracking-[.02em] uppercase text-pmuted">
          {title} <span className="text-pfaint">· {items.length}</span>
        </h2>
        <div className="calls-grid">
          {items.map((c) => (
            <div key={`${c.id}-${c.view.status}-${c.view.startsAt}`} className="call-item">
              <div className="call-who">
                <span className="call-av">{(c.name || t.customer).charAt(0).toUpperCase()}</span>
                <span className="min-w-0">
                  <b className="truncate">{c.name || t.customer}</b>
                  {c.email && <small className="truncate">{c.email}</small>}
                </span>
                <button type="button" className="pearl-btn shrink-0" onClick={() => onOpenChat(c.conversationId)}>
                  {t.openChat}
                </button>
              </div>
              <InterviewCard
                lang={lang}
                side="candidate"
                who={c.name || t.customer}
                run={(act, startsAt) =>
                  candidateInterviewAction({ id: c.id, act, startsAt }).then((v) => {
                    if (act) refresh();
                    return v;
                  })
                }
                calendar={() => candidateCalendarAction(c.id)}
                onCharge={job ? undefined : () => onOpenChat(c.conversationId, true)}
              />
            </div>
          ))}
        </div>
      </section>
    );

  return (
    <div className="min-h-[calc(100dvh-var(--hdr))] md:min-h-screen">
      <div className="max-w-[1120px] mx-auto px-4 md:px-10 pt-5 md:pt-14 pb-12 md:pb-20 flex flex-col gap-6 md:gap-8">
        <header className="calls-hero">
          <div className="calls-hero-top">
            <span className="calls-hero-ico">
              <VideoIcon size={22} color="#3ddc84" />
            </span>
            <div className="min-w-0">
              <h1>{job ? t.titleJob : t.title}</h1>
              <p>{job ? t.subJob : t.sub}</p>
            </div>
          </div>
          <div className="calls-kpis">
            <div className={pending.length ? "hot" : ""}>
              <span>{t.pending}</span>
              <b>{pending.length}</b>
            </div>
            <div>
              <span>{t.next}</span>
              <b>{next.length}</b>
            </div>
            <div>
              <span>{t.done}</span>
              <b>{doneN}</b>
            </div>
          </div>
        </header>

        {list && all.length === 0 && (
          <section className="calls-empty">
            <h2>{t.emptyTitle}</h2>
            <p>{t.emptyText}</p>
            <ol>
              {t.how.map(([b, s], i) => (
                <li key={b}>
                  <span>{i + 1}</span>
                  <div>
                    <b>{b}</b>
                    <small>{s}</small>
                  </div>
                </li>
              ))}
            </ol>
            <button type="button" className="calls-cta" onClick={onStore}>
              {t.seePage}
            </button>
          </section>
        )}
        {group(t.pending, pending)}
        {group(t.next, next)}
        {group(t.past, past)}
      </div>
    </div>
  );
}

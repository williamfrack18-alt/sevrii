"use client";

import { BRAIN_OFF } from "@/lib/brainOff";
import { useEffect, useRef, useState } from "react";
import StoreChat from "./StoreChat";
import CreatePage from "./CreatePage";
import UpgradeModal from "./UpgradeModal";
import ClaudeAssist from "./ClaudeAssist";
import ReviewsPanel from "./ReviewsPanel";
import type { ChatChip } from "./ChatPanel";
import { useT, useLang } from "@/components/LangProvider";
import { StoreTabs } from "./SectionTabs";
import { STORE_TEXT } from "@/lib/storeI18n";
import { PLANS_TEXT } from "@/lib/plansI18n";
import { toClientBusiness, type ClientBusiness, type ClientService } from "./types";
import { changePageLinkAction, fillStoreFromPlanAction, loadStoreAction, previewLinkAction, setPublishedAction } from "@/app/storeActions";
import { pageMatchesPlan, planReadyForStore } from "@/lib/planToStore";
import { cardsFor } from "@/lib/cards";
import { type PublishGap } from "@/lib/site";
import { MARKET_CATEGORY_EN, type MarketCategory } from "@/lib/marketCategories";
import { ACCENT, BRAND_BTN, INK } from "@/lib/panel";

type Msgs = { id: string; role: string; content: string }[];

// Store: a narrow chat on the left and, filling the rest, the real page as it
// is right now (it reloads after every change). On a phone one button switches
// between the two. Before the page exists, the owner picks how to start it.
export default function StoreView({
  business,
  services,
  initialMessages,
  greeting,
  onUpdated,
  onMessages,
  canPublish = true,
  onPlans,
  onChats,
  onPayments,
  onBrain,
  onAgent,
  onMarketing,
  onClaude,
  tab = "preview",
  onTab,
  onSection,
  unreadChats = 0,
}: {
  tab?: "edit" | "preview";
  /** Store's other tabs (Conversaciones, Estadísticas, Clientes): shown next to Editar and Vista previa. */
  onSection?: (view: "chats" | "calls" | "reviews" | "stats" | "customers") => void;
  unreadChats?: number;
  onTab?: (tab: "edit" | "preview") => void;
  onMarketing?: () => void;
  onClaude?: () => void;
  onAgent?: () => void;
  onBrain?: () => void;
  onChats?: () => void;
  onPayments?: () => void;
  canPublish?: boolean;
  onPlans?: () => void;
  business: ClientBusiness;
  services: ClientService[];
  initialMessages: Msgs;
  greeting: string;
  onUpdated: (business: ClientBusiness, services: ClientService[]) => void;
  onMessages?: (m: Msgs) => void;
}) {
  const t = useT();
  const lang = useLang();
  const es = lang === "es";
  const st = STORE_TEXT[lang].editor;
  const lk = PLANS_TEXT[lang].lock;
  const [previewKey, setPreviewKey] = useState(0);
  const bump = () => setPreviewKey((k) => k + 1);
  // A new value opens the chat's photo/video picker.
  const [pickKey, setPickKey] = useState(0);
  // Phones: the chat or the preview, one at a time.
  const [pane, setPane] = useState<"chat" | "preview">("chat");
  // The page's numbers (visits, chats, "Pedir" clicks, payments) and its Meta pixel.
  const [claudeOpen, setClaudeOpen] = useState(false);
  // Verified reviews: answer them or report one.
  const [showReviews, setShowReviews] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "gaps"; gaps: PublishGap[] } | { kind: "ok" } | { kind: "error" } | null>(null);
  // Free plan: publishing shows the Starter alert instead of jumping to Plans.
  const [upgrade, setUpgrade] = useState(false);

  async function publish(on: boolean) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await setPublishedAction(on);
      if (res.upgrade) setUpgrade(true);
      else if (res.ok) {
        onUpdated(toClientBusiness(res.business), services);
        bump();
        if (on) setNotice({ kind: "ok" });
      } else if (res.gaps.length) setNotice({ kind: "gaps", gaps: res.gaps });
      else setNotice({ kind: "error" });
    } catch {
      setNotice({ kind: "error" });
    } finally {
      setBusy(false);
    }
  }
  const liveUrl = `/site/${business.slug}`;
  // "Editar mi página": the same preview, in edit mode (texts, parts, design).
  const [editMode, setEditMode] = useState(false);
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [menu, setMenu] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  // Editing the page's content: the same form as when it was created (no AI).
  const [formOpen, setFormOpen] = useState(false);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.type === "sevrii-edit-done") {
        setEditMode(false);
        bump();
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  // The preview keeps its place when it reloads after a change.
  const frameRef = useRef<HTMLIFrameElement>(null);
  const scrollY = useRef(0);
  function onFrameLoad() {
    const w = frameRef.current?.contentWindow;
    if (!w) return;
    try {
      // The preview only ever shows the owner's page. A link that left it (the
      // page's "Ofrecer un servicio", Sevrii's logo, a payment link…) opens in
      // a new tab and the preview comes back to the page.
      if (w.location.pathname !== liveUrl) {
        const away = w.location.href;
        if (w.location.origin === window.location.origin && !away.startsWith("about:")) window.open(away, "_blank", "noopener");
        setPreviewKey((k) => k + 1);
        return;
      }
      w.document.addEventListener(
        "click",
        (e) => {
          const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
          if (!a || a.target === "_blank") return;
          const to = new URL(a.href, w.location.href);
          if (to.origin === w.location.origin && to.pathname === liveUrl) return; // same page (#sections)
          e.preventDefault();
          window.open(to.href, "_blank", "noopener");
        },
        true
      );
      if (scrollY.current) w.scrollTo(0, scrollY.current);
      w.addEventListener("scroll", () => (scrollY.current = w.scrollY), { passive: true });
    } catch {
      // Another origin (never expected): the preview still works, from the top.
    }
  }

  // The Brain's expediente is approved and the page doesn't reflect it yet.
  const planPending = planReadyForStore(business.plan) && !pageMatchesPlan(business.site.fromPlan, business.plan);
  const [filling, setFilling] = useState(false);
  const [fillError, setFillError] = useState(false);
  const [sync, setSync] = useState<{ key: number; messages: Msgs } | undefined>();

  // The Brain may have built the page (and written here) after this screen was
  // loaded: start from what the server has now.
  useEffect(() => {
    let alive = true;
    loadStoreAction()
      .then((res) => {
        if (!alive) return;
        onUpdated(
          toClientBusiness(res.business),
          res.services.map((x) => ({ id: x.id, name: x.name, price: x.price, description: x.description }))
        );
        if (res.messages.length !== initialMessages.length) {
          setSync({ key: Date.now(), messages: res.messages });
          onMessages?.(res.messages);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id]);

  const blank = business.site.start === "blank";
  const hasPage = services.length > 0 || Boolean(business.site.headline || business.pitch || business.category) || Boolean(business.serviceAgent.name) || planPending;
  const chips: ChatChip[] = blank
    ? [
        { label: es ? "Agregar mis paquetes" : "Add my packages", text: es ? "Agrega a mi página mis paquetes con sus precios." : "Add my packages with their prices to my page." },
        { label: es ? "Agregar mi presentación" : "Add my introduction", text: es ? "Agrega a mi página mi presentación." : "Add my introduction to my page." },
        { label: es ? "Agregar cómo trabajo" : "Add how I work", text: es ? "Agrega a mi página la sección de cómo trabajo." : "Add the how-I-work section to my page." },
        { label: es ? "Agregar preguntas frecuentes" : "Add FAQ", text: es ? "Agrega a mi página mis preguntas frecuentes." : "Add my FAQ to my page." },
        { label: es ? "Agregar fotos" : "Add photos", upload: true },
      ]
    : hasPage
      ? [
          // The chat builds the sections under the fixed first screen.
          { label: es ? "Agregar cómo trabajo" : "Add how I work", text: es ? "Agrega a mi página una sección de cómo trabajo, paso a paso." : "Add a how-I-work section to my page, step by step." },
          { label: es ? "Agregar preguntas frecuentes" : "Add FAQ", text: es ? "Agrega a mi página las preguntas frecuentes de mis clientes con sus respuestas." : "Add my customers' frequent questions and answers to my page." },
          { label: es ? "Por qué elegirme" : "Why choose me", text: es ? "Escribe en mi página una sección de por qué elegirme, con texto que venda." : "Write a why-choose-me section on my page, with copy that sells." },
          { label: es ? "Agregar fotos o video" : "Add photos or video", upload: true },
          business.site.offer
            ? { label: es ? "Cambiar la oferta" : "Change the offer", text: es ? "Cambia la oferta: " : "Change the offer: " }
            : { label: es ? "Agregar una oferta" : "Add an offer", text: es ? "Agrega esta oferta para clientes nuevos: " : "Add this offer for new customers: " },
          { label: es ? "Cambiar precios" : "Change prices", text: es ? "Cambia el precio de " : "Change the price of " },
        ]
      : [];

  async function fillFromPlan() {
    setFilling(true);
    setFillError(false);
    try {
      const res = await fillStoreFromPlanAction();
      if (!res.ok) setFillError(true);
      onUpdated(
        toClientBusiness(res.business),
        res.services.map((x) => ({ id: x.id, name: x.name, price: x.price, description: x.description }))
      );
      setSync({ key: Date.now(), messages: res.messages });
      onMessages?.(res.messages);
      bump();
    } catch {
      setFillError(true);
    } finally {
      setFilling(false);
    }
  }

  // The store opens only once the Brain's strategy is approved (a page that is
  // already published stays editable). Until then: what's left, and a way back.
  if (storeLocked(business)) return <StrategyGate area="store" business={business} lang={lang} onBrain={onBrain} />;

  // Store has two tabs: "Editar" (every field, then Guardar) and "Vista previa"
  // (the page as customers see it). Without onTab (older callers) the form
  // opens in place.
  const editing = onTab ? tab === "edit" : formOpen;
  const openEdit = () => (onTab ? onTab("edit") : setFormOpen(true));
  const closeEdit = () => (onTab ? onTab("preview") : setFormOpen(false));
  const tabs = onTab && onSection ? (
    <StoreTabs
      active={editing ? "editpage" : "store"}
      lang={es ? "es" : "en"}
      unreadChats={unreadChats}
      onGo={(id) => (id === "editpage" ? openEdit() : id === "store" ? closeEdit() : onSection(id))}
    />
  ) : onTab ? (
    <div className="store-tabs" role="tablist" aria-label={es ? "Tu página" : "Your page"}>
      {(["edit", "preview"] as const).map((k) => (
        <button key={k} type="button" role="tab" aria-selected={(k === "edit") === editing} className={(k === "edit") === editing ? "on" : ""} onClick={() => ((k === "edit") !== editing ? (k === "edit" ? openEdit() : closeEdit()) : undefined)}>
          {k === "edit" ? <BarIcon d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" size={15} /> : <BarIcon d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5" size={15} />}
          {k === "edit" ? (es ? "Editar" : "Edit") : es ? "Vista previa" : "Preview"}
        </button>
      ))}
    </div>
  ) : null;

  // Creating the page: first the required fields of the fixed template (like
  // a product listing). Then the Store, where the chat builds the sections below.
  // With the two tabs, "Vista previa" says there's nothing to see yet (instead
  // of showing the same form twice) and saving the form moves to it.
  if (!business.published && !business.site.start) {
    if (onTab && !editing)
      return (
        <div className="flex flex-col min-h-[calc(100dvh-var(--hdr))] md:min-h-screen">
          {tabs && <div className="store-tabs-bar">{tabs}</div>}
          <div className="flex-1 flex items-center justify-center px-5 py-16">
            <div className="glow-card max-w-[520px] w-full p-8 md:p-10 text-center flex flex-col items-center gap-4 text-white">
              <BarIcon d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5" size={30} />
              <h2 className="text-[22px] font-semibold text-white">{es ? "Tu página todavía no existe" : "Your page doesn't exist yet"}</h2>
              <p className="text-[14.5px] leading-relaxed" style={{ color: "rgba(255,255,255,.7)" }}>
                {es
                  ? "Llena lo básico en Editar (título, descripción y un paquete con precio) y aprieta Guardar. Aquí vas a ver tu página tal como la verán tus clientes."
                  : "Fill in the basics in Edit (title, description and one package with a price) and press Save. You'll see your page here just as your customers will."}
              </p>
              <button type="button" onClick={openEdit} className="glow-btn">
                {es ? "Ir a Editar" : "Go to Edit"}
              </button>
            </div>
          </div>
        </div>
      );
    return (
      <div className="flex flex-col min-h-[calc(100dvh-var(--hdr))] md:min-h-screen">
        {tabs && <div className="store-tabs-bar">{tabs}</div>}
        <CreatePage
          business={business}
          services={services}
          onClaude={onClaude}
          lang={lang}
          onDone={(res) => {
            onUpdated(
              toClientBusiness(res.business),
              res.services.map((x) => ({ id: x.id, name: x.name, price: x.price, description: x.description }))
            );
            setSync({ key: Date.now(), messages: res.messages });
            onMessages?.(res.messages);
            setPane("preview");
            onTab?.("preview");
            bump();
          }}
        />
      </div>
    );
  }


  if (editing)
    return (
      <div className="flex flex-col min-h-[calc(100dvh-var(--hdr))] md:min-h-screen">
        {tabs && <div className="store-tabs-bar">{tabs}</div>}
        <CreatePage
          mode="edit"
          business={business}
          services={services}
          lang={lang}
          onCancel={onTab ? undefined : closeEdit}
          onDone={(res) => {
            onUpdated(
              toClientBusiness(res.business),
              res.services.map((x) => ({ id: x.id, name: x.name, price: x.price, description: x.description }))
            );
            closeEdit();
            setPane("preview");
            bump();
          }}
        />
      </div>
    );

  const isAgent = business.plan.mode === "agent" || Boolean(business.serviceAgent.name);
  // Empleo pages aren't listed in the marketplace (shared by link).
  const category = business.site.kind === "job" ? "" : business.marketCategory ? (es ? business.marketCategory : MARKET_CATEGORY_EN[business.marketCategory as MarketCategory] ?? business.marketCategory) : "";

  return (
    <div className="chat-screen h-[calc(100dvh-var(--hdr))] md:h-screen flex flex-col">
      {/* No title line: the chat fills the screen beside the preview (the
          project and the section are already in the side menu). */}
      <div className="flex-1 min-h-0 flex">
        {/* The page itself, big, as it is right now */}
        <section className="flex flex-1 min-w-0 min-h-0 flex-col gap-2 px-2 md:px-4 pt-2 md:pt-4 pb-2 md:pb-4" aria-label={es ? "Vista previa de tu página" : "Preview of your page"}>
          {/* The whole page, as customers see it. Its content is edited with
              the form (no AI), in place («Editar»), or with the owner's Claude. */}
          {tabs && <div className="shrink-0">{tabs}</div>}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden rounded-[24px] bg-white" style={{ boxShadow: "0 0 0 1px rgba(255,255,255,0.04), 0 30px 60px -30px rgba(0,0,0,0.85)" }}>
            {/* One simple bar: where the page stands on the left; Claude, Edit
                and Publish on the right; everything else in "⋯". */}
            <div className="store-bar shrink-0 px-2.5 md:px-3 py-2 flex items-center gap-1.5 md:gap-2" style={{ borderBottom: "1px solid rgba(10,10,10,0.07)" }}>
              <a
                href={liveUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={business.published ? t.dashboard.openLive : st.viewDraft}
                className="store-url min-w-0 shrink"
              >
                <span className={`store-dot ${business.published ? "on" : ""}`} aria-hidden="true" />
                <span className="font-semibold shrink-0" style={{ color: business.published ? ACCENT : "#52525B" }}>
                  {business.published ? (es ? "Publicada" : "Live") : es ? "Borrador" : "Draft"}
                </span>
                <span className="truncate text-[#71717A] hidden lg:inline">sevrii.com/site/{business.slug}</span>
                {category && <span className="truncate text-[#A1A1AA] hidden 2xl:inline">· {category}</span>}
                <span className="shrink-0 text-[#71717A] hidden sm:inline" aria-hidden="true">
                  <BarIcon d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" size={14} />
                </span>
              </a>

              <span className="grow" />

              <div className="hidden lg:block shrink-0">
                <div className="store-seg" role="group" aria-label={es ? "Tamaño de la vista" : "Preview size"}>
                  {(["desktop", "phone"] as const).map((d) => (
                    <button key={d} type="button" aria-pressed={device === d} onClick={() => setDevice(d)} className={`icon ${device === d ? "on" : ""}`} title={d === "desktop" ? (es ? "Computadora" : "Desktop") : es ? "Celular" : "Phone"}>
                      {d === "desktop" ? <BarIcon d="M3 5h18v11H3zM8 20h8M12 16v4" /> : <BarIcon d="M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2" />}
                    </button>
                  ))}
                </div>
              </div>

              <button type="button" onClick={() => setClaudeOpen((v) => !v)} aria-expanded={claudeOpen} className={`store-tool shrink-0 ${claudeOpen ? "on" : ""}`} title={es ? "Hazlo con Claude" : "Do it with Claude"}>
                <BarIcon d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />
                <span className="hidden md:inline">Claude</span>
              </button>

              {!onTab && <button type="button" onClick={openEdit} className="store-edit shrink-0">
                <BarIcon d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" size={15} />
                {es ? "Editar" : "Edit"}
              </button>}

              {!business.published &&
                (canPublish ? (
                  <button type="button" disabled={busy} onClick={() => publish(true)} className="store-publish shrink-0">
                    {busy ? st.publishing : es ? "Publicar" : "Publish"}
                  </button>
                ) : (
                  <button type="button" onClick={() => setUpgrade(true)} className="store-publish soft shrink-0">
                    {es ? "Publicar" : "Publish"} →
                  </button>
                ))}

              <div className="relative shrink-0">
                <button type="button" onClick={() => setMenu((v) => !v)} aria-expanded={menu} aria-haspopup="menu" className={`store-tool ${menu ? "on" : ""}`} title={es ? "Más opciones" : "More options"}>
                  <BarIcon d="M5 12h.01M12 12h.01M19 12h.01" size={18} />
                </button>
                {menu && (
                  <>
                    <button type="button" aria-label={st.close} className="fixed inset-0 z-[30] cursor-default" onClick={() => setMenu(false)} />
                    <div role="menu" className="store-menu">
                      <a role="menuitem" href={liveUrl} target="_blank" rel="noopener noreferrer" onClick={() => setMenu(false)}>
                        {business.published ? t.dashboard.openLive : st.viewDraft} ↗
                      </a>
                      {!business.published && <PreviewLinkButton lang={lang} />}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenu(false);
                          setEditMode((v) => !v);
                          bump();
                        }}
                      >
                        {editMode ? (es ? "Terminar de editar sobre la página" : "Stop editing on the page") : es ? "Editar textos sobre la página" : "Edit text on the page"}
                      </button>
                      <button type="button" role="menuitem" onClick={() => { setMenu(false); if (onSection) onSection("reviews"); else setShowReviews(true); }}>
                        {es ? "Reseñas" : "Reviews"}
                      </button>
                      <button type="button" role="menuitem" onClick={() => { setMenu(false); setLinkOpen(true); }}>
                        {es ? "Cambiar el link de la página" : "Change the page link"}
                      </button>
                      {isAgent && onAgent && (
                        <button type="button" role="menuitem" onClick={() => { setMenu(false); onAgent(); }}>
                          {es ? "Tu agente" : "Your agent"} →
                        </button>
                      )}
                      {business.published && (
                        <button type="button" role="menuitem" disabled={busy} onClick={() => { setMenu(false); publish(false); }} className="muted">
                          {st.unpublish}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>

            {claudeOpen && (
              <div className="shrink-0 p-2.5 md:p-3" style={{ background: "#0b0f0c" }}>
                <ClaudeAssist lang={lang} variant="store" startOpen onClose={() => setClaudeOpen(false)} onRefresh={() => window.location.assign("/dashboard?view=store")} onConnect={onClaude} />
              </div>
            )}
            {editMode && (
              <div className="shrink-0 px-4 py-2 flex items-center justify-between gap-3 text-[13px]" style={{ background: "#F2F7F4", borderBottom: "1px solid rgba(10,10,10,0.06)" }}>
                <span className="text-[#27272A]">{es ? "Toca un texto de la página para cambiarlo." : "Tap any text on the page to change it."}</span>
                <button type="button" onClick={() => { setEditMode(false); bump(); }} className="shrink-0 font-semibold" style={{ color: "#15803D" }}>
                  {es ? "Listo" : "Done"}
                </button>
              </div>
            )}

            {linkOpen && (
              <PageLinkDialog
                lang={lang}
                slug={business.slug}
                published={Boolean(business.published)}
                onClose={() => setLinkOpen(false)}
                onSaved={() => {
                  setLinkOpen(false);
                  loadStoreAction()
                    .then((res) => onUpdated(toClientBusiness(res.business), res.services.map((x) => ({ id: x.id, name: x.name, price: x.price, description: x.description }))))
                    .catch(() => {});
                }}
              />
            )}
            {showReviews && <ReviewsPanel businessId={business.id} lang={lang} onClose={() => setShowReviews(false)} />}

            {planPending && (
              <div className="shrink-0 mx-3 md:mx-4 mt-2.5 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center gap-3 justify-between" style={{ background: "rgba(22,163,74,0.10)" }}>
                <div className="min-w-0">
                  <p className="text-[13px] text-pfg leading-relaxed">
                    {business.site.fromPlan
                      ? es ? "Hay una versión más nueva de tu página con lo que aprobaste en el Cerebro." : "There's a newer version of your page with what you approved in the Brain."
                      : es ? "Tu estrategia está aprobada y tu página aún no la tiene." : "Your strategy is approved and your page doesn't have it yet."}
                  </p>
                  {fillError && <p className="text-[12.5px] mt-1 text-red-600">{es ? "No se pudo. Inténtalo de nuevo." : "That didn't work. Try again."}</p>}
                </div>
                <button type="button" disabled={filling} onClick={fillFromPlan} className="h-9 px-4 rounded-full text-[13px] font-semibold shrink-0 self-start sm:self-auto disabled:opacity-60" style={BRAND_BTN}>
                  {filling ? (es ? "Armando…" : "Building…") : business.site.fromPlan ? (es ? "Actualizar mi página" : "Update my page") : es ? "Armar mi página" : "Build my page"}
                </button>
              </div>
            )}

            {notice && (
              <div className="shrink-0 mx-3 md:mx-4 mt-2.5 rounded-xl px-4 py-3 text-[13.5px] text-pfg flex items-start justify-between gap-3" style={{ background: "#FFFFFF", boxShadow: "0 0 0 1px rgba(10,10,10,0.085)" }}>
                <div className="min-w-0">
                  {notice.kind === "gaps" ? (
                    <>
                      <div className="font-medium">{st.gapsTitle}</div>
                      <ul className="mt-1 text-psub list-disc pl-5">
                        {notice.gaps.map((g) => (
                          <li key={g}>{st.gaps[g]}</li>
                        ))}
                      </ul>
                    </>
                  ) : notice.kind === "ok" ? (
                    <span>
                      <span style={{ color: ACCENT }}>✓ </span>
                      {st.publishedOk}
                      {category ? ` ${st.inMarket}: ${category}.` : ""}
                      {!business.payReady && onPayments && business.site.kind !== "job" && (
                        <>
                          {" "}
                          <button type="button" onClick={onPayments} className="font-semibold underline underline-offset-2" style={{ color: ACCENT }}>
                            {es ? "Conecta tus pagos para cobrar con tarjeta →" : "Connect your payments to charge by card →"}
                          </button>
                        </>
                      )}
                    </span>
                  ) : (
                    <span>{st.publishFailed}</span>
                  )}
                </div>
                <button type="button" onClick={() => setNotice(null)} className="tap text-pmuted text-[16px] leading-none shrink-0" aria-label={st.close} title={st.close}>
                  ×
                </button>
              </div>
            )}

            <div className={`flex-1 min-h-0 flex ${device === "phone" ? "store-phone-stage" : ""}`}>
              <iframe
                ref={frameRef}
                key={`${business.slug}-${previewKey}-${editMode ? "e" : "v"}`}
                src={`${liveUrl}?${editMode ? "editar=1" : "panel=1"}`}
                onLoad={onFrameLoad}
                title={business.published ? t.dashboard.livePageTitle : es ? "Vista previa de tu página (borrador)" : "Preview of your page (draft)"}
                className={`border-0 block ${device === "phone" ? "store-phone" : "w-full flex-1 min-h-0"}`}
                style={{ background: "#fff" }}
              />
            </div>
          </div>
        </section>
      </div>
      {upgrade && <UpgradeModal feature={business.site.kind === "job" ? "work" : "publish"} lang={lang} onPlans={() => { setUpgrade(false); onPlans?.(); }} onClose={() => setUpgrade(false)} />}
    </div>
  );
}


// Draft pages: a link to show the page to someone before publishing.
function BarIcon({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

// Change the page's address. The old one redirects when the page is already live.
function PageLinkDialog({ lang, slug, published, onClose, onSaved }: { lang: "es" | "en"; slug: string; published: boolean; onClose: () => void; onSaved: () => void }) {
  const es = lang === "es";
  const [value, setValue] = useState(slug);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const clean = value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 60);
  async function save() {
    setBusy(true);
    setError("");
    try {
      const r = await changePageLinkAction(clean);
      if (r.ok) onSaved();
      else
        setError(
          r.error === "taken"
            ? es ? "Ese link ya lo usa otra página. Prueba con otro (por ejemplo, con tu ciudad)." : "Another page already uses that link. Try another one (for example, with your city)."
            : r.error === "same"
              ? es ? "Ese ya es tu link." : "That's already your link."
              : r.error === "limit"
                ? es ? "Cambiaste el link muchas veces. Inténtalo más tarde." : "You changed the link many times. Try again later."
                : es ? "Usa al menos 3 letras o números." : "Use at least 3 letters or numbers."
        );
    } catch {
      setError(es ? "No se pudo guardar. Inténtalo otra vez." : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 px-4" role="dialog" aria-modal="true" aria-label={es ? "Cambiar el link" : "Change the link"} onClick={onClose}>
      <div className="w-full max-w-[460px] rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-[17px] font-semibold text-[#18181B]">{es ? "El link de tu página" : "Your page link"}</h3>
        <p className="mt-1 text-[13.5px] text-[#52525B]">
          {es ? "Usa el nombre de tu negocio para que se vea profesional. Quien tenga el link viejo llega igual: lo llevamos al nuevo." : "Use your business name so it looks professional. Anyone with the old link still gets there: we send them to the new one."}
        </p>
        <label className="mt-4 flex items-center rounded-xl border border-[#E4E4E7] px-3 py-2.5 text-[14px] focus-within:border-[#234f36]">
          <span className="shrink-0 text-[#71717A]">sevrii.com/site/</span>
          <input
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !busy) save(); if (e.key === "Escape") onClose(); }}
            className="min-w-0 flex-1 bg-transparent outline-none text-[#18181B]"
            maxLength={60}
            spellCheck={false}
          />
        </label>
        {clean && clean !== value && <p className="mt-1.5 text-[12.5px] text-[#71717A]">{es ? "Quedará así:" : "It will be:"} sevrii.com/site/{clean.replace(/-+$/, "")}</p>}
        {error && <p className="mt-2 text-[13px] text-[#B42318]">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-full px-4 py-2 text-[14px] text-[#3F3F46] hover:bg-[#F4F4F5]">
            {es ? "Cancelar" : "Cancel"}
          </button>
          <button type="button" disabled={busy || clean.replace(/-+$/, "").length < 3} onClick={save} className="store-publish">
            {busy ? (es ? "Guardando…" : "Saving…") : es ? "Guardar" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

function PreviewLinkButton({ lang }: { lang: "es" | "en" }) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");
  const es = lang === "es";
  async function copy() {
    try {
      const url = await previewLinkAction();
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("error");
    }
    setTimeout(() => setState("idle"), 2600);
  }
  return (
    <button
      type="button"
      onClick={copy}
      title={es ? "Cualquiera con este enlace ve tu borrador. El chat y los pagos se activan al publicar." : "Anyone with this link sees your draft. Chat and payments switch on when you publish."}
      role="menuitem"
    >
      {state === "copied" ? (es ? "Enlace copiado" : "Link copied") : state === "error" ? (es ? "No se pudo copiar, inténtalo otra vez" : "Couldn't copy, try again") : es ? "Copiar enlace de vista previa" : "Copy preview link"}
    </button>
  );
}

export function storeLocked(b: ClientBusiness): boolean {
  if (BRAIN_OFF) return false;
  return !b.published && b.plan.stage !== "approved";
}

// What's still missing in the Brain, said plainly, with one button back to it.
export function StrategyGate({ area, business, lang, onBrain }: { area: "store" | "marketing"; business: ClientBusiness; lang: "es" | "en"; onBrain?: () => void }) {
  const es = lang === "es";
  const p = business.plan;
  const parts = es
    ? { service: "tu servicio", pitch: "cómo te presentas", packages: "tus paquetes y precios", offer: "tu oferta de bienvenida", faq: "tus preguntas frecuentes" }
    : { service: "your service", pitch: "how you present yourself", packages: "your packages and prices", offer: "your welcome offer", faq: "your FAQ" };
  const pending = (Object.keys(parts) as (keyof typeof parts)[]).filter((k) => !p.approvals[k]);
  // The interview is a chat now: no cards left to count.
  const cardsLeft = 0;
  const cardsTotal = p.mode !== "agent" ? cardsFor(p.mode).length : 0;
  const where =
    cardsLeft > 0
      ? es
        ? `Te faltan ${cardsLeft} de ${cardsTotal} tarjetas por contestar en el Cerebro. Puedes poner «no sé» en las que no sepas.`
        : `${cardsLeft} of ${cardsTotal} cards are still to answer in the Brain. You can say "I don't know" on any of them.`
      : p.stage === "proposal" && p.mode !== "agent"
        ? es
          ? "Tu estrategia ya está lista en el Cerebro: revísala y toca «Confirmar y crear mi página»."
          : "Your strategy is ready in the Brain: review it and tap \"Confirm and build my page\"."
      : p.stage === "interview" || p.stage === "ready_check"
      ? es ? "Todavía estás en la entrevista con el Cerebro: contesta sus preguntas para que investigue tu zona." : "You're still in the interview with the Brain: answer its questions so it can research your area."
      : p.stage === "ideas_research" || p.stage === "research"
        ? es ? "El Cerebro está investigando tu zona. En unos minutos te muestra tu propuesta." : "The Brain is researching your area. In a few minutes it shows you your proposal."
        : p.stage === "choose"
          ? es ? "Escoge una de las propuestas del Cerebro (o pide otras)." : "Pick one of the Brain's proposals (or ask for others)."
          : pending.length
            ? es ? `Te falta aprobar en el Cerebro: ${pending.map((k) => parts[k]).join(", ")}.` : `Still to approve in the Brain: ${pending.map((k) => parts[k]).join(", ")}.`
            : // Every part is approved but the strategy isn't closed yet (a final check stopped it).
              es ? "Ya aprobaste todas las partes: entra al Cerebro para terminar de confirmar tu estrategia." : "You approved every part: open the Brain to finish confirming your strategy.";
  return (
    <div className="min-h-[calc(100dvh-var(--hdr))] md:min-h-screen flex items-center justify-center px-4">
      <div className="max-w-[520px] w-full rounded-[24px] bg-white p-6 md:p-8 flex flex-col gap-4" style={{ boxShadow: "0 0 0 1px rgba(10,10,10,.06), 0 10px 30px -14px rgba(10,10,10,.16)" }}>
        <span className="text-[12px] font-semibold uppercase tracking-[0.08em]" style={{ color: ACCENT }}>
          {area === "marketing" ? (es ? "Marketing · se abre al aprobar tu estrategia" : "Marketing · opens when your strategy is approved") : es ? "Store · se abre al aprobar tu estrategia" : "Store · opens when your strategy is approved"}
        </span>
        <h1 className="text-[22px] font-semibold text-pfg leading-tight">{es ? "Primero terminemos tu estrategia" : "Let's finish your strategy first"}</h1>
        <p className="text-[14.5px] text-psub leading-relaxed">
          {area === "marketing"
            ? es
              ? "Tus anuncios y tus videos se arman con lo que apruebes en el Cerebro: tu servicio, tus precios y tu oferta. Por eso Marketing se abre cuando tu estrategia esté aprobada."
              : "Your ads and videos are built from what you approve in the Brain: your service, prices and offer. That's why Marketing opens once your strategy is approved."
            : es
              ? "Tu tienda se arma sola con lo que apruebes en el Cerebro: tu servicio, tus precios, tu oferta y tus preguntas frecuentes. Por eso se abre cuando tu estrategia esté aprobada."
              : "Your store builds itself from what you approve in the Brain: your service, prices, offer and FAQ. That's why it opens once your strategy is approved."}
        </p>
        <p className="text-[14.5px] text-pfg leading-relaxed">{where}</p>
        {onBrain && (
          <button type="button" onClick={onBrain} className="self-start h-11 px-6 rounded-full text-[14.5px] font-semibold" style={BRAND_BTN}>
            {cardsLeft > 0 ? (es ? "Ir a contestar las tarjetas" : "Go answer the cards") : es ? "Ir al Cerebro a terminarla" : "Go to the Brain to finish it"}
          </button>
        )}
      </div>
    </div>
  );
}

"use client";

import { useRef, useState } from "react";
import { MARKET_CATEGORIES, MARKET_CATEGORY_EN, isMarketCategory, type MarketCategory } from "@/lib/marketCategories";
import { upload } from "@vercel/blob/client";
import ClaudeAssist from "./ClaudeAssist";
import PageCards, { cardsPayload, initCards, type CardsState } from "./PageCards";
import { createPageAction, setStoreVideoAction, uploadServiceImageAction, uploadStoreImageAction, type CreatePageResult } from "@/app/storeActions";
import { prepareImage } from "@/lib/clientImage";
import { isPlaceholderName } from "@/lib/site";
import type { ClientBusiness } from "./types";

// Creating the page, like a product listing on Amazon: the required fields of
// Sevrii's fixed first screen. Photos (one main + more, and a video), title,
// short description, packages with prices and the offer (or none). Then
// "Crear mi página" → the Store, where the chat builds the sections below.

type Pkg = { id?: string; name: string; price: string; description: string; imageUrl: string };
type Done = Extract<CreatePageResult, { ok: true }>;

const T = {
  es: {
    eyebrow: "Store · paso 1",
    title: "Crea tu página",
    sub: "Llena lo que va arriba en tu página: es la plantilla fija de Sevrii, probada para vender (como una página de producto en Amazon). Abajo llenas las tarjetas que convencen al cliente.",
    editEyebrow: "Store · editar",
    editTitle: "Edita tu página",
    editSub: "Cambia lo que quieras y toca «Guardar cambios». Lo de arriba es la plantilla fija de Sevrii; abajo están las tarjetas que convencen al cliente.",
    save: "Guardar cambios",
    saving: "Guardando…",
    cancel: "Volver a la vista previa",
    media: "Fotos y video",
    mediaHelp: "La foto principal es lo primero que ve el cliente: que se vea tu trabajo, con buena luz y que llame la atención. Agrega más fotos para el carrusel y, si tienes, un video corto.",
    main: "Foto principal",
    addMain: "Subir foto principal",
    more: "Más fotos",
    addMore: "Agregar fotos",
    video: "Video (opcional)",
    addVideo: "Subir video",
    videoOk: "Video listo ✓",
    makeMain: "Hacer principal",
    mainTag: "Principal",
    uploading: "Subiendo…",
    name: "Nombre de tu negocio o tu nombre",
    nameHelp: "Opcional. Sale centrado arriba de tus fotos.",
    namePh: "Ej. Limpiezas Ana",
    category: "Categoría",
    categoryHelp: "No sale en tu página: es dónde te encuentran los clientes en sevrii.com. Escoge la que más se parece a lo que haces.",
    categoryPh: "Escoge tu categoría",
    headline: "Título",
    headlineHelp: "Sale grande en el recuadro de la derecha, debajo de la oferta. Qué vendes, claro y con gancho.",
    headlinePh: "Ej. Limpieza profunda de sofás a domicilio en Houston",
    pitch: "Descripción",
    pitchHelp: "Sale en el recuadro de la derecha, debajo del título. En 2 o 3 frases: qué haces, para quién y por qué elegirte.",
    points: "Puntos clave (con ✓)",
    pointsHelp: "Salen con ✓ debajo de la descripción, en el recuadro de la derecha. 3 a 5 puntos cortos: un título y una línea. Solo cosas reales.",
    pointTitlePh: ["Ej. Precio fijo", "Ej. Productos seguros", "Ej. Atención en español", "Ej. Garantía", "Ej. Rápido"],
    pointTextPh: ["Ej. sabes cuánto pagas antes de empezar.", "Ej. para niños y mascotas.", "Ej. te respondo por el chat.", "Ej. si algo queda mal, lo arreglo.", "Ej. listo en 2 horas."],
    addPoint: "+ Agregar otro punto",
    pitchPh: "Ej. Dejamos tu sofá como nuevo en 2 horas, sin mudarlo de lugar. Productos seguros para niños y mascotas.",
    packages: "Todo lo que ofreces: paquetes y precios",
    packagesHelp: "Mínimo uno. Salen como tarjetas debajo de tus fotos, cada una con su botón Pagar cuando creas su link de pago. Si vendes un solo servicio, agrega sus paquetes (por ejemplo 1 clase, 5 clases, 10 clases).",
    pkgPhoto: "Foto",
    pkgName: "Nombre del paquete",
    pkgNamePh: "Ej. Sofá de 3 puestos",
    pkgPrice: "Precio",
    pkgPricePh: "Ej. $120",
    pkgDesc: "Qué incluye (opcional)",
    pkgDescPh: "Ej. Aspirado, lavado y secado",
    addPkg: "+ Agregar otro paquete",
    remove: "Quitar",
    offer: "Oferta",
    offerHelp: "Sale en la barra roja arriba del recuadro de la derecha, encima del título. Una oferta real vende más (por ejemplo para clientes nuevos o por tiempo limitado). Si no quieres, marca que no.",
    offerYes: "Sí, tengo una oferta",
    offerNo: "No por ahora",
    offerLabel: "La oferta",
    offerLabelPh: "Ej. 20% de descuento en tu primera limpieza",
    oldPrice: "Precio antes (opcional)",
    newPrice: "Precio ahora (opcional)",
    endsAt: "Termina (opcional)",
    create: "Crear mi página",
    creating: "Creando tu página…",
    required: "Obligatorio",
    missing: {
      headline: "Escribe el título.",
      pitch: "Escribe la descripción.",
      photo: "Sube la foto principal.",
      packages: "Agrega al menos un paquete con nombre y precio.",
      offer: "Elige si tienes oferta; si es sí, escribe cuál es.",
      category: "Escoge la categoría de tu servicio.",
    } as Record<string, string>,
    failed: "No se pudo. Revisa tu conexión e inténtalo otra vez.",
    photoErr: { tooBig: "La foto pesa más de 4 MB.", badType: "Usa una foto JPG, PNG o WEBP.", galleryFull: "Ya tienes el máximo de fotos (8).", unavailable: "Subir fotos no está disponible ahora.", failed: "No se pudo subir la foto.", rate: "Subiste muchas fotos. Espera un rato." } as Record<string, string>,
    videoErr: "No se pudo subir el video (máximo 200 MB, MP4 o MOV).",
  },
  en: {
    eyebrow: "Store · step 1",
    title: "Create your page",
    sub: "Fill in the top of your page: it's Sevrii's fixed template, proven to sell (like a product page on Amazon). Below, fill in the cards that convince customers.",
    editEyebrow: "Store · edit",
    editTitle: "Edit your page",
    editSub: "Change what you want and tap “Save changes”. The top is Sevrii's fixed template; below are the cards that convince customers.",
    save: "Save changes",
    saving: "Saving…",
    cancel: "Back to the preview",
    media: "Photos and video",
    mediaHelp: "The main photo is the first thing customers see: show your work, with good light, eye-catching. Add more photos for the carousel and, if you have one, a short video.",
    main: "Main photo",
    addMain: "Upload main photo",
    more: "More photos",
    addMore: "Add photos",
    video: "Video (optional)",
    addVideo: "Upload video",
    videoOk: "Video ready ✓",
    makeMain: "Make main",
    mainTag: "Main",
    uploading: "Uploading…",
    name: "Your business name or your name",
    nameHelp: "Optional. It shows centered above your photos.",
    namePh: "e.g. Ana's Cleaning",
    category: "Category",
    categoryHelp: "It doesn't show on your page: it's where customers find you on sevrii.com. Pick the one closest to what you do.",
    categoryPh: "Pick your category",
    headline: "Title",
    headlineHelp: "It shows big in the box on the right, under the offer. What you sell, clear and catchy.",
    headlinePh: "e.g. Deep sofa cleaning at your home in Houston",
    pitch: "Description",
    pitchHelp: "It shows in the box on the right, under the title. In 2 or 3 sentences: what you do, for whom and why choose you.",
    points: "Key points (with ✓)",
    pointsHelp: "They show with ✓ under the description, in the box on the right. 3 to 5 short points: a title and one line. Real things only.",
    pointTitlePh: ["e.g. Fixed price", "e.g. Safe products", "e.g. Spanish spoken", "e.g. Guarantee", "e.g. Fast"],
    pointTextPh: ["e.g. you know the price before we start.", "e.g. for kids and pets.", "e.g. I reply in the chat.", "e.g. if something's off, I fix it.", "e.g. done in 2 hours."],
    addPoint: "+ Add another point",
    pitchPh: "e.g. We make your sofa look new in 2 hours, without moving it. Products safe for kids and pets.",
    packages: "Everything you offer: packages and prices",
    packagesHelp: "At least one. They show as cards under your photos, each with a Pay button once you create its payment link. Each service or package with its price and, if you like, a photo. If you sell one service, add its packages (e.g. 1 class, 5 classes, 10 classes).",
    pkgPhoto: "Photo",
    pkgName: "Package name",
    pkgNamePh: "e.g. 3-seat sofa",
    pkgPrice: "Price",
    pkgPricePh: "e.g. $120",
    pkgDesc: "What's included (optional)",
    pkgDescPh: "e.g. Vacuum, wash and dry",
    addPkg: "+ Add another package",
    remove: "Remove",
    offer: "Offer",
    offerHelp: "It shows in the red bar at the top of the box on the right, above the title. A real offer sells more (for new customers or for a limited time, for example). If you don't want one, choose no.",
    offerYes: "Yes, I have an offer",
    offerNo: "Not for now",
    offerLabel: "The offer",
    offerLabelPh: "e.g. 20% off your first cleaning",
    oldPrice: "Price before (optional)",
    newPrice: "Price now (optional)",
    endsAt: "Ends (optional)",
    create: "Create my page",
    creating: "Creating your page…",
    required: "Required",
    missing: {
      headline: "Write the title.",
      pitch: "Write the description.",
      photo: "Upload the main photo.",
      packages: "Add at least one package with a name and price.",
      offer: "Choose whether you have an offer; if yes, write what it is.",
      category: "Pick your service's category.",
    } as Record<string, string>,
    failed: "That didn't work. Check your connection and try again.",
    photoErr: { tooBig: "The photo is over 4 MB.", badType: "Use a JPG, PNG or WEBP photo.", galleryFull: "You already have the most photos (8).", unavailable: "Photo upload isn't available right now.", failed: "Couldn't upload the photo.", rate: "Too many photos uploaded. Wait a bit." } as Record<string, string>,
    videoErr: "Couldn't upload the video (200 MB max, MP4 or MOV).",
  },
};

const JOB_T = {
  es: {
    mediaHelp: "Tu foto de perfil va primero: de frente, con buena luz y ropa de trabajo. Agrega fotos de tu trabajo y, si tienes, un video corto presentándote.",
    name: "Tu nombre",
    namePh: "Ej. Ana López",
    headline: "Tu puesto",
    headlineHelp: "El trabajo que buscas, claro, como lo buscaría una empresa.",
    headlinePh: "Ej. Ayudante de Shopify por horas, remoto",
    pitch: "Resumen",
    pitchHelp: "Sale en el recuadro de la derecha, debajo de tu puesto. En 2 o 3 frases: qué sabes hacer, tu experiencia y tu disponibilidad.",
    points: "Lo más importante (con ✓)",
    pointsHelp: "Salen con ✓ debajo de tu resumen. 3 a 5 puntos: disponibilidad, idiomas, experiencia, herramientas.",
    pointTitlePh: ["Ej. Disponibilidad", "Ej. Idiomas", "Ej. Experiencia", "Ej. Herramientas", "Ej. Transporte"],
    pointTextPh: ["Ej. lunes a viernes, mañanas.", "Ej. español e inglés.", "Ej. 3 años en tiendas.", "Ej. Shopify y Canva.", "Ej. tengo carro."],
    pitchPh: "Ej. Llevo 3 años manejando tiendas Shopify. Puedo trabajar 20 horas por semana, remoto y en español.",
    packages: "Pago esperado",
    packagesHelp: "Cuánto esperas ganar (por hora, por día o por mes) y, si quieres, tu disponibilidad. Mínimo uno.",
    pkgName: "Modalidad",
    pkgNamePh: "Ej. Por hora · 20 h por semana",
    pkgPrice: "Pago",
    pkgPricePh: "Ej. $20/hora",
    pkgDesc: "Detalles (opcional)",
    pkgDescPh: "Ej. Lunes a viernes, por la mañana",
    addPkg: "+ Agregar otra modalidad",
  },
  en: {
    mediaHelp: "Your profile photo goes first: facing the camera, good light, work clothes. Add photos of your work and, if you have one, a short intro video.",
    name: "Your name",
    namePh: "e.g. Ana Lopez",
    headline: "Your role",
    headlineHelp: "The job you're looking for, clearly, the way a company would search for it.",
    headlinePh: "e.g. Part-time remote Shopify assistant",
    pitch: "Summary",
    pitchHelp: "It shows in the box on the right, under your role. In 2 or 3 sentences: what you can do, your experience and your availability.",
    points: "What matters most (with ✓)",
    pointsHelp: "They show with ✓ under your summary. 3 to 5 points: availability, languages, experience, tools.",
    pointTitlePh: ["e.g. Availability", "e.g. Languages", "e.g. Experience", "e.g. Tools", "e.g. Transport"],
    pointTextPh: ["e.g. weekdays, mornings.", "e.g. Spanish and English.", "e.g. 3 years in retail.", "e.g. Shopify and Canva.", "e.g. I have a car."],
    pitchPh: "e.g. I've run Shopify stores for 3 years. I can work 20 hours a week, remotely, in Spanish and English.",
    packages: "Expected pay",
    packagesHelp: "What you expect to earn (per hour, day or month) and, if you like, your availability. At least one.",
    pkgName: "Arrangement",
    pkgNamePh: "e.g. Hourly · 20 h a week",
    pkgPrice: "Pay",
    pkgPricePh: "e.g. $20/hour",
    pkgDesc: "Details (optional)",
    pkgDescPh: "e.g. Monday to Friday, mornings",
    addPkg: "+ Add another arrangement",
  },
};

export default function CreatePage({ business, services = [], lang, onDone, onClaude, mode = "create", onCancel }: { business: ClientBusiness; services?: { id?: string; name: string; price: string | null; description: string | null }[]; lang: "es" | "en"; onDone: (res: Done) => void; onClaude?: () => void; mode?: "create" | "edit"; onCancel?: () => void }) {
  // A Sevrii Work profile: the same form, in the words of a job search.
  const t = business.site.kind === "job" ? { ...T[lang], ...JOB_T[lang] } : T[lang];
  const editing = mode === "edit";
  const [cards, setCards] = useState<CardsState>(() => initCards(business.site, lang, business.site.ownerName, business.site.kind === "job"));
  const [photos, setPhotos] = useState<string[]>([business.site.coverUrl, ...business.site.gallery].filter(Boolean));
  const [main, setMain] = useState<string>(business.site.gallery[0] || business.site.coverUrl || "");
  const [video, setVideo] = useState<string>(business.site.videoUrl || "");
  const [name, setName] = useState(isPlaceholderName(business.name) ? "" : business.name);
  const [headline, setHeadline] = useState(business.site.headline || "");
  const [pitch, setPitch] = useState(business.pitch || "");
  // The ✓ points under the description in the page's buy box.
  const [points, setPoints] = useState<{ title: string; text: string }[]>(() => {
    const list = (business.site.keyPoints || []).map((k) => ({ title: k.title || "", text: k.text || "" }));
    while (list.length < 3) list.push({ title: "", text: "" });
    return list.slice(0, 5);
  });
  const [cat, setCat] = useState<string>(isMarketCategory(business.marketCategory) ? business.marketCategory : "");
  // Packages Claude (or the chat) already added come in filled.
  const [pkgs, setPkgs] = useState<Pkg[]>(
    services.length ? services.slice(0, 12).map((x) => ({ id: x.id, name: x.name, price: x.price ?? "", description: x.description ?? "", imageUrl: "" })) : [{ name: "", price: "", description: "", imageUrl: "" }]
  );
  const [pkgBusy, setPkgBusy] = useState<number | null>(null);
  // A Sevrii Work profile has no offer (the person is hired, not a package sold).
  const isJob = business.site.kind === "job";
  const [hasOffer, setHasOffer] = useState<boolean | null>(isJob ? false : business.site.offer ? true : editing || business.site.declined.includes("offer") ? false : null);
  const [offer, setOffer] = useState({ label: business.site.offer?.label ?? "", oldPrice: business.site.offer?.oldPrice ?? "", newPrice: business.site.offer?.newPrice ?? "", endsAt: (business.site.offer?.endsAt ?? "").slice(0, 10) });
  const [busy, setBusy] = useState<"" | "photo" | "video" | "create">("");
  const [err, setErr] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  const mainInput = useRef<HTMLInputElement>(null);
  const moreInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);

  async function addPhotos(files: FileList | null, asMain: boolean) {
    if (!files?.length) return;
    setErr("");
    setBusy("photo");
    try {
      for (const [i, picked] of [...files].entries()) {
        const file = await prepareImage(picked);
        const fd = new FormData();
        fd.set("kind", "gallery");
        fd.set("file", file);
        const res = await uploadStoreImageAction(fd);
        if (!res.ok) {
          setErr(t.photoErr[res.error] ?? t.photoErr.failed);
          break;
        }
        const list = [res.business.site.coverUrl, ...res.business.site.gallery].filter(Boolean);
        const url = res.business.site.gallery[res.business.site.gallery.length - 1];
        setPhotos(list);
        if (url && ((asMain && i === 0) || !main)) setMain(url);
      }
    } catch {
      setErr(t.photoErr.failed);
    } finally {
      setBusy("");
      setMissing((m) => m.filter((x) => x !== "photo"));
    }
  }

  async function pkgPhoto(i: number, files: FileList | null) {
    const picked = files?.[0];
    if (!picked) return;
    setErr("");
    setPkgBusy(i);
    try {
      const file = await prepareImage(picked);
      const fd = new FormData();
      fd.set("file", file);
      const res = await uploadServiceImageAction(fd);
      if (res.ok) setPkgs((l) => l.map((x, j) => (j === i ? { ...x, imageUrl: res.url } : x)));
      else setErr(t.photoErr[res.error] ?? t.photoErr.failed);
    } catch {
      setErr(t.photoErr.failed);
    } finally {
      setPkgBusy(null);
    }
  }

  async function addVideo(files: FileList | null) {
    const picked = files?.[0];
    if (!picked) return;
    setErr("");
    if (picked.size > 200 * 1024 * 1024) return setErr(t.videoErr);
    setBusy("video");
    try {
      const ext = /\.mov$/i.test(picked.name) || picked.type === "video/quicktime" ? "mov" : picked.type === "video/webm" ? "webm" : "mp4";
      const blob = await upload(`stores/${business.id}/video-${Date.now()}.${ext}`, picked, { access: "public", handleUploadUrl: "/api/upload", multipart: picked.size > 30 * 1024 * 1024 });
      const res = await setStoreVideoAction(blob.url);
      if (!res.ok) throw new Error("save");
      setVideo(blob.url);
    } catch {
      setErr(t.videoErr);
    } finally {
      setBusy("");
    }
  }

  async function create() {
    setErr("");
    // Checked here first so the person sees everything that's missing at once.
    const miss: string[] = [];
    if (!headline.trim()) miss.push("headline");
    if (!pitch.trim()) miss.push("pitch");
    if (!cat) miss.push("category");
    if (!photos.length) miss.push("photo");
    if (!pkgs.some((p) => p.name.trim() && p.price.trim())) miss.push("packages");
    if (hasOffer === null || (hasOffer && !offer.label.trim())) miss.push("offer");
    setMissing(miss);
    if (miss.length) return;
    setBusy("create");
    try {
      const res = await createPageAction({
        name,
        headline,
        pitch,
        mainPhoto: main,
        packages: pkgs,
        offer: hasOffer ? offer : null,
        keyPoints: points.map((k) => ({ title: k.title.trim(), text: k.text.trim() })).filter((k) => k.title || k.text),
        sections: cardsPayload(cards, lang),
        marketCategory: cat,
      });
      if (res.ok) onDone(res);
      else if (res.missing.length) setMissing(res.missing);
      else setErr(t.failed);
    } catch {
      setErr(t.failed);
    } finally {
      setBusy("");
    }
  }

  const bad = (k: string) => missing.includes(k);
  const others = photos.filter((p) => p !== main);

  return (
    <div className="cp-page min-h-[calc(100dvh-var(--hdr))] md:min-h-screen px-4 py-6 md:py-12">
      <div className="max-w-[860px] mx-auto flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <span className="cp-eyebrow">{editing ? t.editEyebrow : t.eyebrow}</span>
          <h1 className="text-[30px] md:text-[42px] font-light tracking-[-0.02em] text-white leading-tight">{editing ? t.editTitle : t.title}</h1>
          <p className="text-[15px] leading-relaxed max-w-[680px]" style={{ color: "rgba(255,255,255,.7)" }}>{editing ? t.editSub : t.sub}</p>
          {editing && onCancel && (
            <button type="button" onClick={onCancel} className="self-start text-[14px] font-semibold mt-1" style={{ color: "#86efac" }}>
              ← {t.cancel}
            </button>
          )}
        </header>

        {!editing && <ClaudeAssist lang={lang} variant="create" onRefresh={() => window.location.assign("/dashboard?view=store")} onConnect={onClaude} />}

        <div className="cp-card">
          {/* Photos and video */}
          <section className={`cp-sec ${bad("photo") ? "bad" : ""}`}>
            <Head title={t.media} req={t.required} help={t.mediaHelp} />
            <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-4">
              <div className="flex flex-col gap-2">
                <span className="cp-label">{t.main}</span>
                <button type="button" onClick={() => mainInput.current?.click()} disabled={busy !== ""} className="cp-drop main">
                  {main ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={main} alt="" />
                  ) : (
                    <span className="flex flex-col items-center gap-2">
                      <Icon d="M4 16l4-4 3 3 5-5 4 4M4 6h16v12H4z" />
                      {busy === "photo" ? t.uploading : t.addMain}
                    </span>
                  )}
                </button>
                <input ref={mainInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { addPhotos(e.target.files, true); e.target.value = ""; }} />
              </div>
              <div className="flex flex-col gap-2">
                <span className="cp-label">{t.more}</span>
                <div className="grid grid-cols-3 gap-2">
                  {others.map((p) => (
                    <div key={p} className="cp-thumb">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p} alt="" />
                      <button type="button" onClick={() => setMain(p)}>{t.makeMain}</button>
                    </div>
                  ))}
                  {photos.length < 8 && (
                    <button type="button" onClick={() => moreInput.current?.click()} disabled={busy !== ""} className="cp-drop small">
                      {busy === "photo" ? "…" : "+"}
                    </button>
                  )}
                </div>
                <input ref={moreInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { addPhotos(e.target.files, false); e.target.value = ""; }} />
                <span className="cp-label mt-2">{t.video}</span>
                <button type="button" onClick={() => videoInput.current?.click()} disabled={busy !== ""} className="cp-btn-soft self-start">
                  {busy === "video" ? t.uploading : video ? t.videoOk : t.addVideo}
                </button>
                <input ref={videoInput} type="file" accept="video/mp4,video/quicktime,video/webm" hidden onChange={(e) => { addVideo(e.target.files); e.target.value = ""; }} />
              </div>
            </div>
          </section>

          {/* In the order of the page: the name over the photos; in the buy box the offer, the title, the description and the ✓ points */}
          <section className="cp-sec">
            <Head title={t.name} help={t.nameHelp} />
            <input value={name} onChange={(e) => setName(e.target.value.slice(0, 80))} placeholder={t.namePh} className="cp-input" />
          </section>

          {/* Offer (not on a Sevrii Work profile): on the page it sits at the top right */}
          {!isJob && (
            <section className={`cp-sec ${bad("offer") ? "bad" : ""}`}>
              <Head title={t.offer} req={t.required} help={t.offerHelp} />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setHasOffer(true)} aria-pressed={hasOffer === true} className={`cp-choice ${hasOffer === true ? "on" : ""}`}>
                  {t.offerYes}
                </button>
                <button type="button" onClick={() => setHasOffer(false)} aria-pressed={hasOffer === false} className={`cp-choice ${hasOffer === false ? "on" : ""}`}>
                  {t.offerNo}
                </button>
              </div>
              {hasOffer && (
                <div className="flex flex-col gap-2 mt-3">
                  <input value={offer.label} onChange={(e) => setOffer((o) => ({ ...o, label: e.target.value.slice(0, 160) }))} placeholder={t.offerLabelPh} aria-label={t.offerLabel} className="cp-input font-semibold" />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="cp-label">{t.oldPrice}</span>
                      <input value={offer.oldPrice} onChange={(e) => setOffer((o) => ({ ...o, oldPrice: e.target.value.slice(0, 30) }))} placeholder="$150" className="cp-input" />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="cp-label">{t.newPrice}</span>
                      <input value={offer.newPrice} onChange={(e) => setOffer((o) => ({ ...o, newPrice: e.target.value.slice(0, 30) }))} placeholder="$120" className="cp-input" />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="cp-label">{t.endsAt}</span>
                      <input type="date" value={offer.endsAt} onChange={(e) => setOffer((o) => ({ ...o, endsAt: e.target.value }))} className="cp-input" />
                    </label>
                  </div>
                </div>
              )}
            </section>
          )}

          <section className={`cp-sec ${bad("headline") ? "bad" : ""}`}>
            <Head title={t.headline} req={t.required} help={t.headlineHelp} />
            <input value={headline} onChange={(e) => setHeadline(e.target.value.slice(0, 200))} placeholder={t.headlinePh} className="cp-input text-[17px] font-semibold" />
          </section>
          <section className={`cp-sec ${bad("pitch") ? "bad" : ""}`}>
            <Head title={t.pitch} req={t.required} help={t.pitchHelp} />
            <textarea value={pitch} onChange={(e) => setPitch(e.target.value.slice(0, 700))} placeholder={t.pitchPh} rows={3} className="cp-input py-3 resize-y" />
          </section>

          {/* The ✓ points under the description, in the buy box */}
          <section className="cp-sec">
            <Head title={t.points} help={t.pointsHelp} />
            <div className="flex flex-col gap-3">
              {points.map((k, i) => (
                <div key={i} className="cp-pkg">
                  <input value={k.title} onChange={(e) => setPoints((l) => l.map((x, j) => (j === i ? { ...x, title: e.target.value.slice(0, 60) } : x)))} placeholder={t.pointTitlePh[i] ?? ""} aria-label={`${t.points} ${i + 1}`} className="cp-input font-semibold" />
                  <input value={k.text} onChange={(e) => setPoints((l) => l.map((x, j) => (j === i ? { ...x, text: e.target.value.slice(0, 200) } : x)))} placeholder={t.pointTextPh[i] ?? ""} aria-label={`${t.points} ${i + 1}`} className="cp-input" />
                  {points.length > 1 && (
                    <button type="button" onClick={() => setPoints((l) => l.filter((_, j) => j !== i))} className="cp-link self-end">
                      {t.remove}
                    </button>
                  )}
                </div>
              ))}
              {points.length < 5 && (
                <button type="button" onClick={() => setPoints((l) => [...l, { title: "", text: "" }])} className="cp-link self-start">
                  {t.addPoint}
                </button>
              )}
            </div>
          </section>

          {/* Packages */}
          <section className={`cp-sec ${bad("packages") ? "bad" : ""}`}>
            <Head title={t.packages} req={t.required} help={t.packagesHelp} />
            <div className="flex flex-col gap-3">
              {pkgs.map((p, i) => (
                <div key={i} className="cp-pkg">
                  <div className="grid grid-cols-[72px_minmax(0,1fr)] sm:grid-cols-[72px_minmax(0,1fr)_150px] gap-2 items-start">
                    <label className="cp-pkg-photo" title={t.pkgPhoto}>
                      {p.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.imageUrl} alt="" />
                      ) : (
                        <span>{pkgBusy === i ? "…" : `+ ${t.pkgPhoto}`}</span>
                      )}
                      <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={pkgBusy !== null} onChange={(e) => { pkgPhoto(i, e.target.files); e.target.value = ""; }} />
                    </label>
                    <input value={p.name} onChange={(e) => setPkgs((l) => l.map((x, j) => (j === i ? { ...x, name: e.target.value.slice(0, 100) } : x)))} placeholder={t.pkgNamePh} aria-label={t.pkgName} className="cp-input font-semibold" />
                    <input value={p.price} onChange={(e) => setPkgs((l) => l.map((x, j) => (j === i ? { ...x, price: e.target.value.slice(0, 80) } : x)))} placeholder={t.pkgPricePh} aria-label={t.pkgPrice} className="cp-input font-semibold col-start-2 sm:col-start-auto" />
                  </div>
                  <input value={p.description} onChange={(e) => setPkgs((l) => l.map((x, j) => (j === i ? { ...x, description: e.target.value.slice(0, 600) } : x)))} placeholder={t.pkgDescPh} aria-label={t.pkgDesc} className="cp-input" />
                  {pkgs.length > 1 && (
                    <button type="button" onClick={() => setPkgs((l) => l.filter((_, j) => j !== i))} className="cp-link self-end">
                      {t.remove}
                    </button>
                  )}
                </div>
              ))}
              {pkgs.length < 12 && (
                <button type="button" onClick={() => setPkgs((l) => [...l, { name: "", price: "", description: "", imageUrl: "" }])} className="cp-link self-start">
                  {t.addPkg}
                </button>
              )}
            </div>
          </section>

          <section className={`cp-sec ${bad("category") ? "bad" : ""}`}>
            <Head title={t.category} req={t.required} help={t.categoryHelp} />
            <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label={t.category} className={`cp-input cp-select ${cat ? "" : "empty"}`}>
              <option value="" disabled>
                {t.categoryPh}
              </option>
              {categoryOptions(lang).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </section>

          <PageCards value={cards} onChange={setCards} lang={lang} job={business.site.kind === "job"} />

          {missing.length > 0 && (
            <ul className="cp-missing">
              {missing.map((m) => (
                <li key={m}>{t.missing[m]}</li>
              ))}
            </ul>
          )}
          {err && <p className="text-[14px]" style={{ color: "#B42318" }}>{err}</p>}

          {/* Editing: "Guardar cambios" stays in view at the bottom while scrolling. */}
          <div className={editing ? "cp-savebar" : "flex flex-col"}>
            <button type="button" onClick={create} disabled={busy !== ""} className="cp-create w-full">
              {busy === "create" ? (editing ? t.saving : t.creating) : editing ? t.save : t.create}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Head({ title, req, help }: { title: string; req?: string; help?: string }) {
  return (
    <div className="flex flex-col gap-1 mb-3">
      <div className="flex items-center gap-2">
        <span className="text-[16px] font-bold text-[#0A0A0A]">{title}</span>
        {req && <span className="cp-req">{req}</span>}
      </div>
      {help && <span className="text-[13.5px] text-[#52525B] leading-relaxed">{help}</span>}
    </div>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

// Every marketplace category, A to Z in the page's language, "Otros servicios" last.
function categoryOptions(lang: "es" | "en"): [MarketCategory, string][] {
  const label = (c: MarketCategory) => (lang === "es" ? c : MARKET_CATEGORY_EN[c]);
  const other: MarketCategory = "Otros servicios";
  return MARKET_CATEGORIES.filter((c) => c !== other)
    .map((c): [MarketCategory, string] => [c, label(c)])
    .sort((a, b) => a[1].localeCompare(b[1], lang))
    .concat([[other, label(other)]]);
}

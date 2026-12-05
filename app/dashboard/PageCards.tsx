"use client";

import type { PageCardsInput } from "@/app/storeActions";
import type { SiteData } from "@/lib/site";

// The cards below the fixed top of the page, filled in by the owner (no AI):
// each one is a fixed layout of Sevrii's design with a short reason why it
// sells and an example. An empty card doesn't show on the page.

type CardKey = PageCardsInput["cards"][number]["key"];
type Item = { title: string; text: string; other: string };
type Card = { key: CardKey; eyebrow: string; title: string; intro: string; items: Item[] };
export type CardsState = { features: string[]; steps: { title: string; text: string }[]; faq: { q: string; a: string }[]; cards: Card[] };

const LAYOUT: Record<CardKey, string> = { pains: "problem_solution", forwho: "checklist", includes: "cards", compare: "compare", guarantee: "guarantee", about: "text" };
const ROWS: Record<CardKey, number> = { pains: 3, forwho: 5, includes: 6, compare: 4, guarantee: 3, about: 0 };

const T = {
  es: {
    head: "Lo que convence (abajo de tu página)",
    headHelp: "Llena las tarjetas que apliquen a tu negocio. Cada una responde una duda que frena al cliente antes de escribirte. Las que dejes vacías no salen en tu página.",
    groups: { trust: "Dolores y confianza", work: "Cómo trabajas", fear: "Quitar el miedo" },
    optional: "Recomendado",
    titleLbl: "Título de la tarjeta",
    addRow: "+ Agregar",
    remove: "Quitar",
    features: { title: "Sellos de confianza", why: "Hechos cortos que dan confianza de un vistazo (salen en una barra verde).", ph: ["Ej. Precio fijo", "Ej. Atención en español", "Ej. Respondo el mismo día", "Ej. 100% remoto", "Ej. Pago seguro con Sevrii"] },
    pains: { title: "¿Te pasa esto?", why: "Escribe lo que le pasa a tu cliente antes de encontrarte, con sus propias palabras, y cómo lo resuelves tú. Cuando el cliente se siente entendido, confía.", eyebrow: "Lo que nos cuentan", left: "Lo que le pasa al cliente", right: "Cómo lo resuelves tú", phL: ["Ej. «Pierdo clientes porque contesto tarde»", "Ej. «Me cobran de más al final»", "Ej. «Nadie me explica qué incluye»"], phR: ["Ej. Te respondo el mismo día", "Ej. Precio fijo antes de empezar", "Ej. Te digo todo lo que incluye por escrito"] },
    forwho: { title: "Esto es para ti si…", why: "Para quién es tu servicio. El cliente que se ve en la lista compra con más confianza.", eyebrow: "¿Es para ti?", phT: ["Ej. Tienes poco tiempo", "Ej. Quieres un precio claro", "Ej. Prefieres que te atiendan en español"], phX: ["y quieres que lo hagan por ti", "sin sorpresas al final", ""] },
    includes: { title: "Lo que recibes", why: "Lo que se lleva el cliente, una cosa por tarjeta. Quita la duda de «¿y qué me dan por ese precio?».", eyebrow: "Qué incluye", phT: ["Ej. Diagnóstico", "Ej. El trabajo completo", "Ej. Revisión final"], phX: ["Ej. Revisamos todo antes de empezar.", "Ej. Hecho por mí, con materiales de calidad.", "Ej. Te muestro el resultado y ajustamos."] },
    steps: { title: "Cómo funciona", why: "Del primer mensaje al resultado, en 3 o 4 pasos con tiempos. Quita el miedo a lo desconocido.", phT: ["Ej. Me escribes", "Ej. Te doy precio", "Ej. Hago el trabajo", "Ej. Quedas feliz"], phX: ["Ej. Me cuentas qué necesitas por el chat.", "Ej. En menos de 24 horas, precio fijo.", "Ej. El día que acordamos.", "Ej. Pagas con el link seguro de Sevrii."] },
    compare: { title: "¿Por qué conmigo?", why: "Compárate de forma honesta con lo que el cliente haría si no te contrata (hacerlo solo, la opción de siempre). No nombres a otros negocios.", eyebrow: "Compara", col: ["Tema", "Conmigo", "Otras opciones"], phT: ["Ej. Precio", "Ej. Tiempo", "Ej. Atención"], phX: ["Ej. Fijo, antes de empezar", "Ej. Listo en 3 días", "Ej. En español, por chat"], phO: ["Ej. Se sabe al final", "Ej. Semanas", "Ej. Cuando pueden"] },
    guarantee: { title: "Si no quedas contento, lo arreglamos", why: "Qué pasa si algo sale mal. Quitarle el riesgo al cliente es de lo que más ayuda a que pague hoy. Pon condiciones reales.", intro: "Explicación", introPh: "Ej. Avísame en los primeros 7 días y lo corrijo sin costo.", cond: "Condiciones (opcional)", phT: ["Ej. Sin letra pequeña", "Ej. Por escrito"], phX: ["Ej. solo avísame por el chat.", "Ej. te lo confirmo antes de empezar."] },
    about: { title: "Sobre ti", why: "Quién está detrás del servicio. La gente le compra a personas: cuenta quién eres, cómo trabajas y por qué lo haces (solo hechos reales).", eyebrow: "Sobre mí", introPh: "Ej. Soy Ana. Limpio casas en Houston desde 2019. Trabajo con productos seguros para niños y mascotas, y siempre llego a la hora." },
    faq: { title: "Preguntas frecuentes", why: "Las dudas que te hacen siempre, con respuestas honestas: cuánto tarda, qué no incluye, cómo se paga.", q: "Pregunta", a: "Respuesta", phQ: ["Ej. ¿Cuánto tarda?", "Ej. ¿Qué no incluye?", "Ej. ¿Cómo pago?"], phA: ["Ej. Entre 2 y 3 días.", "Ej. Los materiales especiales se cotizan aparte.", "Ej. Con el link de pago seguro de Sevrii."] },
  },
  en: {
    head: "What convinces (lower part of your page)",
    headHelp: "Fill in the cards that fit your business. Each one answers a doubt that stops customers before they write to you. The ones you leave empty don't show on your page.",
    groups: { trust: "Pains and trust", work: "How you work", fear: "Remove the fear" },
    optional: "Recommended",
    titleLbl: "Card title",
    addRow: "+ Add",
    remove: "Remove",
    features: { title: "Trust badges", why: "Short facts that build trust at a glance (they show in a green bar).", ph: ["e.g. Fixed price", "e.g. Spanish spoken", "e.g. Same-day reply", "e.g. 100% remote", "e.g. Secure payment with Sevrii"] },
    pains: { title: "Sound familiar?", why: "Write what happens to your customer before they find you, in their own words, and how you solve it. When customers feel understood, they trust you.", eyebrow: "What customers tell us", left: "What happens to the customer", right: "How you solve it", phL: ["e.g. “I lose customers because I reply late”", "e.g. “They charge me extra at the end”", "e.g. “Nobody tells me what's included”"], phR: ["e.g. I reply the same day", "e.g. Fixed price before we start", "e.g. Everything included, in writing"] },
    forwho: { title: "This is for you if…", why: "Who your service is for. Customers who see themselves on the list buy with more confidence.", eyebrow: "Is it for you?", phT: ["e.g. You're short on time", "e.g. You want a clear price", "e.g. You prefer Spanish"], phX: ["and want it done for you", "with no surprises at the end", ""] },
    includes: { title: "What you get", why: "What the customer takes home, one thing per card. It answers “what do I get for that price?”.", eyebrow: "What's included", phT: ["e.g. Assessment", "e.g. The full job", "e.g. Final review"], phX: ["e.g. We check everything before starting.", "e.g. Done by me, with quality materials.", "e.g. I show you the result and we adjust."] },
    steps: { title: "How it works", why: "From the first message to the result, in 3 or 4 steps with times. It removes the fear of the unknown.", phT: ["e.g. You message me", "e.g. I give you a price", "e.g. I do the job", "e.g. You're happy"], phX: ["e.g. Tell me what you need in the chat.", "e.g. In under 24 hours, fixed price.", "e.g. On the day we agree.", "e.g. You pay with Sevrii's secure link."] },
    compare: { title: "Why me?", why: "Compare yourself honestly with what the customer would do without you (do it themselves, the usual option). Don't name other businesses.", eyebrow: "Compare", col: ["Topic", "With me", "Other options"], phT: ["e.g. Price", "e.g. Time", "e.g. Service"], phX: ["e.g. Fixed, before we start", "e.g. Ready in 3 days", "e.g. By chat, in your language"], phO: ["e.g. Known at the end", "e.g. Weeks", "e.g. When they can"] },
    guarantee: { title: "Not happy? We fix it", why: "What happens if something goes wrong. Taking the risk off the customer is one of the things that most gets them to pay today. Use real conditions.", intro: "Explanation", introPh: "e.g. Tell me within 7 days and I'll fix it at no cost.", cond: "Conditions (optional)", phT: ["e.g. No fine print", "e.g. In writing"], phX: ["e.g. just tell me in the chat.", "e.g. I confirm it before we start."] },
    about: { title: "About you", why: "Who's behind the service. People buy from people: say who you are, how you work and why you do it (only real facts).", eyebrow: "About me", introPh: "e.g. I'm Ana. I've cleaned homes in Houston since 2019. I use products that are safe for kids and pets, and I'm always on time." },
    faq: { title: "FAQ", why: "The questions you always get, with honest answers: how long it takes, what's not included, how to pay.", q: "Question", a: "Answer", phQ: ["e.g. How long does it take?", "e.g. What's not included?", "e.g. How do I pay?"], phA: ["e.g. 2 to 3 days.", "e.g. Special materials are quoted separately.", "e.g. With Sevrii's secure payment link."] },
  },
};

const emptyItem = (): Item => ({ title: "", text: "", other: "" });

// The form's starting point: what the page already has, or empty cards.
export function initCards(site: SiteData, lang: "es" | "en", ownerName: string): CardsState {
  const t = T[lang];
  const taken = new Set<string>();
  const cards = (Object.keys(LAYOUT) as CardKey[]).map((key) => {
    const sec = site.sections.find((x) => x.id === key) ?? site.sections.find((x) => x.layout === LAYOUT[key] && !(Object.keys(LAYOUT) as string[]).includes(x.id) && !taken.has(x.id));
    if (sec) taken.add(sec.id);
    const d = t[key] as { title: string; eyebrow?: string };
    // "About me" starts with the owner's name, or empty (never "Hola, soy …" on the page).
    const title = key === "about" ? (ownerName ? (lang === "es" ? `Hola, soy ${ownerName}` : `Hi, I'm ${ownerName}`) : "") : d.title;
    const items = sec ? sec.items.map((i) => ({ title: i.title, text: i.text, other: i.other })) : [];
    const min = key === "about" ? 0 : key === "guarantee" ? 0 : 3;
    while (items.length < min) items.push(emptyItem());
    return { key, eyebrow: sec?.eyebrow ?? d.eyebrow ?? "", title: sec?.title || title, intro: sec?.intro ?? "", items };
  });
  const features = [...site.features];
  while (features.length < 5) features.push("");
  const steps = site.steps.map((s) => ({ title: s.title, text: s.text }));
  while (steps.length < 3) steps.push({ title: "", text: "" });
  const faq = site.faq.map((f) => ({ q: f.q, a: f.a }));
  while (faq.length < 3) faq.push({ q: "", a: "" });
  return { features, steps, faq, cards };
}

export function cardsPayload(s: CardsState): PageCardsInput {
  return {
    features: s.features.map((x) => x.trim()).filter(Boolean),
    steps: s.steps.filter((x) => x.title.trim() || x.text.trim()),
    faq: s.faq.filter((x) => x.q.trim() && x.a.trim()),
    cards: s.cards.map((c) => ({ ...c, items: c.items.filter((i) => i.title.trim() || i.text.trim()) })),
  };
}

export default function PageCards({ value, onChange, lang }: { value: CardsState; onChange: (v: CardsState) => void; lang: "es" | "en" }) {
  const t = T[lang];
  const card = (key: CardKey) => value.cards.find((c) => c.key === key)!;
  const setCard = (key: CardKey, patch: Partial<Card>) => onChange({ ...value, cards: value.cards.map((c) => (c.key === key ? { ...c, ...patch } : c)) });
  const setItem = (key: CardKey, i: number, patch: Partial<Item>) => setCard(key, { items: card(key).items.map((it, j) => (j === i ? { ...it, ...patch } : it)) });
  const addItem = (key: CardKey) => setCard(key, { items: [...card(key).items, emptyItem()] });
  const delItem = (key: CardKey, i: number) => setCard(key, { items: card(key).items.filter((_, j) => j !== i) });

  const titleInput = (key: CardKey, ph?: string) => (
    <label className="flex flex-col gap-1 mb-2">
      <span className="cp-label">{t.titleLbl}</span>
      <input value={card(key).title} onChange={(e) => setCard(key, { title: e.target.value.slice(0, 120) })} placeholder={ph} className="cp-input font-semibold" />
    </label>
  );
  const rows = (key: CardKey, phT: string[], phX: string[], opts: { two?: boolean; phO?: string[]; multiline?: boolean } = {}) => {
    const c = card(key);
    return (
      <div className="flex flex-col gap-2">
        {c.items.map((it, i) => (
          <div key={i} className={`cp-pkg ${opts.phO ? "" : ""}`}>
            <div className={`grid gap-2 ${opts.phO ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-1 sm:grid-cols-2"}`}>
              <input value={it.title} onChange={(e) => setItem(key, i, { title: e.target.value.slice(0, 80) })} placeholder={phT[i] ?? phT[phT.length - 1]} className="cp-input font-semibold" />
              <input value={it.text} onChange={(e) => setItem(key, i, { text: e.target.value.slice(0, 360) })} placeholder={phX[i] ?? phX[phX.length - 1]} className="cp-input" />
              {opts.phO && <input value={it.other} onChange={(e) => setItem(key, i, { other: e.target.value.slice(0, 200) })} placeholder={opts.phO[i] ?? opts.phO[opts.phO.length - 1]} className="cp-input" />}
            </div>
            {c.items.length > 1 && (
              <button type="button" onClick={() => delItem(key, i)} className="cp-link self-end text-[13px]">
                {t.remove}
              </button>
            )}
          </div>
        ))}
        {c.items.length < Math.max(ROWS[key], 3) && (
          <button type="button" onClick={() => addItem(key)} className="cp-link self-start">
            {t.addRow}
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      <section className="cp-sec">
        <div className="flex flex-col gap-1">
          <span className="text-[19px] font-bold text-[#0A0A0A]">{t.head}</span>
          <span className="text-[13.5px] text-[#52525B] leading-relaxed">{t.headHelp}</span>
        </div>
      </section>

      <Group title={t.groups.trust} />
      <Sec title={t.pains.title} why={t.pains.why} tag={t.optional}>
        {titleInput("pains")}
        <div className="hidden sm:grid grid-cols-2 gap-2 px-3.5 mb-1">
          <span className="cp-label">{t.pains.left}</span>
          <span className="cp-label">{t.pains.right}</span>
        </div>
        {rows("pains", t.pains.phL, t.pains.phR)}
      </Sec>
      <Sec title={t.forwho.title} why={t.forwho.why} tag={t.optional}>
        {titleInput("forwho")}
        {rows("forwho", t.forwho.phT, t.forwho.phX)}
      </Sec>
      <Sec title={t.features.title} why={t.features.why} tag={t.optional}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {value.features.map((f, i) => (
            <input key={i} value={f} onChange={(e) => onChange({ ...value, features: value.features.map((x, j) => (j === i ? e.target.value.slice(0, 40) : x)) })} placeholder={t.features.ph[i]} className="cp-input" />
          ))}
        </div>
      </Sec>

      <Group title={t.groups.work} />
      <Sec title={t.includes.title} why={t.includes.why} tag={t.optional}>
        {titleInput("includes")}
        {rows("includes", t.includes.phT, t.includes.phX)}
      </Sec>
      <Sec title={t.steps.title} why={t.steps.why} tag={t.optional}>
        <div className="flex flex-col gap-2">
          {value.steps.map((s, i) => (
            <div key={i} className="cp-pkg">
              <div className="grid grid-cols-[28px_minmax(0,1fr)] sm:grid-cols-[28px_minmax(0,1fr)_minmax(0,1.4fr)] gap-2 items-center">
                <span className="cp-step-num">{i + 1}</span>
                <input value={s.title} onChange={(e) => onChange({ ...value, steps: value.steps.map((x, j) => (j === i ? { ...x, title: e.target.value.slice(0, 80) } : x)) })} placeholder={t.steps.phT[i]} className="cp-input font-semibold" />
                <input value={s.text} onChange={(e) => onChange({ ...value, steps: value.steps.map((x, j) => (j === i ? { ...x, text: e.target.value.slice(0, 360) } : x)) })} placeholder={t.steps.phX[i]} className="cp-input col-start-2 sm:col-start-auto" />
              </div>
              {value.steps.length > 1 && (
                <button type="button" onClick={() => onChange({ ...value, steps: value.steps.filter((_, j) => j !== i) })} className="cp-link self-end text-[13px]">
                  {t.remove}
                </button>
              )}
            </div>
          ))}
          {value.steps.length < 4 && (
            <button type="button" onClick={() => onChange({ ...value, steps: [...value.steps, { title: "", text: "" }] })} className="cp-link self-start">
              {t.addRow}
            </button>
          )}
        </div>
      </Sec>
      <Sec title={t.compare.title} why={t.compare.why} tag={t.optional}>
        {titleInput("compare")}
        <div className="hidden sm:grid grid-cols-3 gap-2 px-3.5 mb-1">
          {t.compare.col.map((c) => (
            <span key={c} className="cp-label">{c}</span>
          ))}
        </div>
        {rows("compare", t.compare.phT, t.compare.phX, { phO: t.compare.phO })}
      </Sec>

      <Group title={t.groups.fear} />
      <Sec title={t.guarantee.title} why={t.guarantee.why} tag={t.optional}>
        {titleInput("guarantee")}
        <label className="flex flex-col gap-1 mb-2">
          <span className="cp-label">{t.guarantee.intro}</span>
          <textarea value={card("guarantee").intro} onChange={(e) => setCard("guarantee", { intro: e.target.value.slice(0, 400) })} placeholder={t.guarantee.introPh} rows={2} className="cp-input py-3 resize-y" />
        </label>
        <span className="cp-label mb-1 block">{t.guarantee.cond}</span>
        {rows("guarantee", t.guarantee.phT, t.guarantee.phX)}
      </Sec>
      <Sec title={t.about.title} why={t.about.why} tag={t.optional}>
        {titleInput("about", lang === "es" ? "Ej. Hola, soy Ana" : "e.g. Hi, I'm Ana")}
        <textarea value={card("about").intro} onChange={(e) => setCard("about", { intro: e.target.value.slice(0, 1200) })} placeholder={t.about.introPh} rows={4} className="cp-input py-3 resize-y" />
      </Sec>
      <Sec title={t.faq.title} why={t.faq.why} tag={t.optional}>
        <div className="flex flex-col gap-2">
          {value.faq.map((f, i) => (
            <div key={i} className="cp-pkg">
              <input value={f.q} onChange={(e) => onChange({ ...value, faq: value.faq.map((x, j) => (j === i ? { ...x, q: e.target.value.slice(0, 240) } : x)) })} placeholder={t.faq.phQ[i] ?? t.faq.q} aria-label={t.faq.q} className="cp-input font-semibold" />
              <textarea value={f.a} onChange={(e) => onChange({ ...value, faq: value.faq.map((x, j) => (j === i ? { ...x, a: e.target.value.slice(0, 900) } : x)) })} placeholder={t.faq.phA[i] ?? t.faq.a} aria-label={t.faq.a} rows={2} className="cp-input py-3 resize-y" />
              {value.faq.length > 1 && (
                <button type="button" onClick={() => onChange({ ...value, faq: value.faq.filter((_, j) => j !== i) })} className="cp-link self-end text-[13px]">
                  {t.remove}
                </button>
              )}
            </div>
          ))}
          {value.faq.length < 8 && (
            <button type="button" onClick={() => onChange({ ...value, faq: [...value.faq, { q: "", a: "" }] })} className="cp-link self-start">
              {t.addRow}
            </button>
          )}
        </div>
      </Sec>
    </>
  );
}

function Group({ title }: { title: string }) {
  return <div className="cp-group">{title}</div>;
}

function Sec({ title, why, tag, children }: { title: string; why: string; tag: string; children: React.ReactNode }) {
  return (
    <section className="cp-sec">
      <div className="flex flex-col gap-1 mb-3">
        <div className="flex items-center gap-2">
          <span className="text-[16px] font-bold text-[#0A0A0A]">{title}</span>
          <span className="cp-tag">{tag}</span>
        </div>
        <span className="text-[13.5px] text-[#52525B] leading-relaxed">{why}</span>
      </div>
      {children}
    </section>
  );
}

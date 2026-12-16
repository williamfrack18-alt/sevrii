// Automatic emails: welcome (new account) and "you got paid" (Payments).
// Both are best-effort: if email isn't set up or sending fails, nothing breaks.
import { emailReady, sendEmail, simpleEmail } from "./email";
import { siteUrl } from "./billing";
import { claimPaymentNotice, getUserById, hasPaymentNotice, releasePaymentNotice, type BusinessRow, type ConversationRow } from "./db";
import { getPaidSession, sevriiFeeCents } from "./payments";
import { allow } from "./guard";
import { addAdminEvent, type AdminEventKind } from "./adminEvents";
import { addUserNotice, type NoticeKind } from "./userNotices";

type Lang = "es" | "en";

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

const TEXT = {
  es: {
    welcomeSubject: "Bienvenido a Sevrii",
    welcomeTitle: "¡Bienvenido a Sevrii!",
    welcomeIntro: "Tu cuenta ya está lista. En pocos minutos puedes tener tu negocio en línea y empezar a recibir clientes. Así de fácil:",
    welcomeItems: [
      "1. Cuéntanos de tu negocio y armamos tu página por ti.",
      "2. Agrega tus servicios, precios y fotos.",
      "3. Activa Pagos y cobra con tarjeta desde un link.",
      "4. Comparte tu página por WhatsApp y redes sociales.",
    ],
    welcomeButton: "Ir a mi panel",
    welcomeOutro: "¿Tienes preguntas? Responde a este correo y te ayudamos.",
    paidSubject: (amt: string) => `Recibiste un pago de ${amt}`,
    paidTitle: "¡Recibiste un pago!",
    paidIntro: (who: string, title: string) => `${who} te pagó por "${title}" con tu link de Sevrii.`,
    someone: "Un cliente",
    amount: "Monto",
    fees: "Comisiones (Stripe + Sevrii)",
    net: "Recibes aprox.",
    client: "Cliente",
    paidButton: "Ver mis pagos",
    paidOutro:
      "Stripe deposita el dinero en tu cuenta bancaria según tu calendario de pagos (normalmente en 2 días hábiles; el primer depósito puede tardar un poco más).",
  },
  en: {
    welcomeSubject: "Welcome to Sevrii",
    welcomeTitle: "Welcome to Sevrii!",
    welcomeIntro: "Your account is ready. In a few minutes you can have your business online and start getting clients. It's this easy:",
    welcomeItems: [
      "1. Tell us about your business and we'll build your page for you.",
      "2. Add your services, prices and photos.",
      "3. Turn on Payments and get paid by card with a link.",
      "4. Share your page on WhatsApp and social media.",
    ],
    welcomeButton: "Go to my dashboard",
    welcomeOutro: "Questions? Just reply to this email and we'll help you.",
    paidSubject: (amt: string) => `You received a payment of ${amt}`,
    paidTitle: "You got paid!",
    paidIntro: (who: string, title: string) => `${who} paid you for "${title}" with your Sevrii link.`,
    someone: "A client",
    amount: "Amount",
    fees: "Fees (Stripe + Sevrii)",
    net: "You get approx.",
    client: "Client",
    paidButton: "See my payments",
    paidOutro:
      "Stripe sends the money to your bank account on your payout schedule (usually within 2 business days; the first payout can take a little longer).",
  },
};

// A short alert to Sevrii's admins (SEVRII_ADMIN_EMAILS), e.g. the AI credit is
// about to run out. Best-effort: never throws.
export async function notifyAdmins(subject: string, text: string, opts: { kind?: AdminEventKind; userId?: string | null; link?: string } = {}): Promise<void> {
  // Also kept in the internal panel (/admin/avisos), with the client it's about.
  try {
    await addAdminEvent({ kind: opts.kind, title: subject.replace(/^Sevrii · /, ""), body: text, link: opts.link, userId: opts.userId });
  } catch (err) {
    console.error("[admin-alert] could not keep it in the panel", (err as Error)?.message);
  }
  try {
    const to = (process.env.SEVRII_ADMIN_EMAILS || "").split(",").map((e) => e.trim()).filter(Boolean);
    if (!to.length || !emailReady()) {
      console.warn("[admin-alert]", subject, text);
      return;
    }
    const html = `<p>${text.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c] as string).replace(/\n/g, "<br>")}</p>`;
    for (const addr of to) await sendEmail(addr, subject, html, text);
  } catch (err) {
    console.error("[admin-alert] failed", err);
  }
}

// Sevrii's owner hears about the business as it happens: new accounts, plans
// paid or canceled, payments through Payments and affiliate activity.
// Best-effort and once per event (the key keeps webhook retries from repeating it).
export async function alertOwner(key: string, subject: string, lines: string[], opts: { kind: AdminEventKind; userId?: string | null; link?: string }): Promise<void> {
  try {
    if (!(await allow(`owner-alert:${key}`, 1, 400 * 24 * 60 * 60))) return;
    const link = opts.link ?? (opts.userId ? `/admin/clientes/${opts.userId}` : "/admin/avisos");
    await notifyAdmins(`Sevrii · ${subject}`, [...lines, "", `${siteUrl()}${link}`].join("\n"), { kind: opts.kind, userId: opts.userId, link });
  } catch (err) {
    console.error("[notify] owner alert failed", (err as Error)?.message);
  }
}

// A notice for a Sevrii client: it shows in their panel (Notificaciones) and,
// with email: true, also goes to their inbox. Best-effort: never throws.
export async function notifyUser(
  userId: string | null | undefined,
  n: { kind: NoticeKind; title: string; body?: string; link?: string; key?: string; fromSevrii?: boolean; email?: boolean }
): Promise<boolean> {
  if (!userId) return false;
  const added = await addUserNotice(userId, n);
  if (!added || !n.email || !emailReady()) return added;
  try {
    const user = await getUserById(userId);
    if (!user?.email) return added;
    const en = user.lang === "en";
    const { html, text } = simpleEmail({
      title: n.title,
      intro: n.body || "",
      button: en ? "See it in my panel" : "Verlo en mi panel",
      url: `${siteUrl()}/dashboard?view=notices`,
      outro: en ? "Questions? Just reply to this email." : "¿Preguntas? Responde a este correo.",
    });
    await sendEmail(user.email, n.fromSevrii ? `Sevrii: ${n.title}` : n.title, html, text);
  } catch (err) {
    console.error("[notify] user notice email failed", (err as Error)?.message);
  }
  return added;
}

export async function sendWelcomeEmail(email: string, lang: Lang): Promise<void> {
  if (!emailReady()) return;
  try {
    const t = TEXT[lang];
    const { html, text } = simpleEmail({
      title: t.welcomeTitle,
      intro: t.welcomeIntro,
      items: t.welcomeItems,
      button: t.welcomeButton,
      url: `${siteUrl()}/dashboard`,
      outro: t.welcomeOutro,
    });
    await sendEmail(email, t.welcomeSubject, html, text);
  } catch (err) {
    console.error("[notify] welcome failed", (err as Error)?.message);
  }
}

// "Your Starter plan is on": once per new subscription (lib/billing.ts
// applySubscription calls it the first time it sees that subscription).
const PLAN_TEXT = {
  es: {
    subject: "Tu plan Starter está activo",
    title: "¡Tu plan Starter ya está activo!",
    highlight: "Plan Starter",
    intro: (period: string, renews: string) => `Gracias por tu pago. Tu plan es ${period}${renews ? ` y se renueva el ${renews}` : ""}. Desde hoy puedes:`,
    items: [
      "Publicar tu página en sevrii.com y aparecer en el marketplace.",
      "Cobrar a tus clientes con links de pago (5% por pago, todo incluido).",
      "Anunciar tu servicio en Facebook e Instagram con Sevrii.",
      "Activar Afiliados para que otras personas vendan tu servicio.",
    ],
    button: "Ir a mi panel",
    outro: "Puedes ver tus facturas o cancelar cuando quieras desde Planes, en tu panel. ¿Preguntas? Responde a este correo.",
    periods: { quarter: "trimestral (cada 3 meses)", semester: "semestral (cada 6 meses)", year: "anual" } as Record<string, string>,
  },
  en: {
    subject: "Your Starter plan is on",
    title: "Your Starter plan is on!",
    highlight: "Starter plan",
    intro: (period: string, renews: string) => `Thanks for your payment. Your plan is ${period}${renews ? ` and renews on ${renews}` : ""}. From today you can:`,
    items: [
      "Publish your page on sevrii.com and show up in the marketplace.",
      "Charge your clients with payment links (5% per payment, all included).",
      "Advertise your service on Facebook and Instagram with Sevrii.",
      "Turn on Affiliates so other people sell your service.",
    ],
    button: "Go to my panel",
    outro: "You can see your invoices or cancel any time from Plans, in your panel. Questions? Just reply to this email.",
    periods: { quarter: "quarterly (every 3 months)", semester: "half-yearly (every 6 months)", year: "yearly" } as Record<string, string>,
  },
};

export async function sendPlanActiveEmail(email: string, lang: Lang, billing: string, renewsAt: string | null): Promise<void> {
  if (!emailReady()) return;
  try {
    const t = PLAN_TEXT[lang];
    const renews = renewsAt ? new Date(renewsAt).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { day: "numeric", month: "long", year: "numeric" }) : "";
    const { html, text } = simpleEmail({
      title: t.title,
      highlight: t.highlight,
      intro: t.intro(t.periods[billing] || t.periods.quarter, renews),
      items: t.items,
      button: t.button,
      url: `${siteUrl()}/dashboard?view=store`,
      outro: t.outro,
    });
    await sendEmail(email, t.subject, html, text);
  } catch (err) {
    console.error("[notify] plan email failed", (err as Error)?.message);
  }
}

// Emails the business owner once per paid Checkout session. Safe to call many
// times (the pay page and the Stripe webhook may both call it).
// Returns false only when it should be tried again (Stripe couldn't be read or
// the email didn't go out); true when sent, already sent, or nothing to send.
export async function notifyPaymentReceived(business: BusinessRow, sessionId: string): Promise<boolean> {
  if (!emailReady() || !business.stripeAccountId) return true;
  let claimed = false;
  try {
    if (await hasPaymentNotice(sessionId)) return true;
    const paid = await getPaidSession(business, sessionId, { throwOnError: true });
    if (!paid) return true;
    if (!(await claimPaymentNotice(sessionId, business.id))) return true;
    claimed = true;
    await alertOwner(`pay:${sessionId}`, `Pago recibido: ${money(paid.amountCents)}`, [
      `${business.name} cobró ${money(paid.amountCents)} por "${paid.title || business.name}" con un link de pago de Sevrii.`,
      `Comisión de Sevrii: ${money(sevriiFeeCents(paid.amountCents))} · Stripe y Sevrii en total: ${money(paid.feeCents)}.`,
    ], { kind: "payment", userId: business.userId });
    await notifyUser(business.userId, {
      kind: "payment",
      key: `pay:${sessionId}`,
      title: `Recibiste un pago de ${money(paid.amountCents)}`,
      body: `${paid.name || paid.email || "Un cliente"} te pagó por "${paid.title || business.name}". Recibes aprox. ${money(Math.max(0, paid.amountCents - paid.feeCents))} después de comisiones.`,
      link: "/dashboard?view=payments",
    });
    const owner = await getUserById(business.userId);
    if (!owner?.email) return true;
    const t = TEXT[owner.lang === "en" || owner.lang === "es" ? owner.lang : business.site.lang === "en" ? "en" : "es"];
    const amt = money(paid.amountCents);
    const who = paid.name || paid.email || t.someone;
    const client = [paid.name, paid.email].filter(Boolean).join(" · ");
    const items = [
      `${t.amount}: ${amt}`,
      `${t.fees}: −${money(paid.feeCents)}`,
      `${t.net}: ${money(Math.max(0, paid.amountCents - paid.feeCents))}`,
      ...(client ? [`${t.client}: ${client}`] : []),
    ];
    const { html, text } = simpleEmail({
      title: t.paidTitle,
      highlight: amt,
      intro: t.paidIntro(who, paid.title || business.name),
      items,
      button: t.paidButton,
      url: `${siteUrl()}/dashboard?view=payments`,
      outro: t.paidOutro,
    });
    if (await sendEmail(owner.email, t.paidSubject(amt), html, text)) return true;
    console.error("[notify] payment notice not sent", sessionId);
  } catch (err) {
    console.error("[notify] payment notice failed", (err as Error)?.message);
  }
  // Failed: free the claim so a later call (webhook retry, page reload) can send it.
  if (claimed) {
    try {
      await releasePaymentNotice(sessionId);
    } catch (err) {
      console.error("[notify] could not release payment notice", sessionId, (err as Error)?.message);
    }
  }
  return false;
}

// Visitor text can't carry clickable links into an email sent from Sevrii.
// Owner text sent to a customer: links only to Sevrii pages (pay links, the
// owner's page) survive; anything else becomes [link].
function keepSevriiLinks(s: string): string {
  const keep: string[] = [];
  const marked = s.replace(/\bhttps:\/\/(?:www\.)?sevrii\.com\/[^\s<>"']*/gi, (m) => `\u0000${keep.push(m) - 1}\u0000`);
  return defang(marked).replace(/\u0000(\d+)\u0000/g, (_, i) => keep[Number(i)] ?? "");
}

export function defang(s: string): string {
  return s
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, "[link]")
    .replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|xyz|info|biz|app|link|site|top|ru|cn)\b\S*/gi, "[link]");
}

// The owner gets an email when a chat needs them (throttled by the caller).
export async function notifyChatOwner(business: BusinessRow, conv: ConversationRow, why: "contact" | "handoff" | "message", detail: string): Promise<void> {
  if (!emailReady()) return;
  try {
    const owner = await getUserById(business.userId);
    if (!owner?.email) return;
    // The owner reads it: their language, not the page's.
    const es = owner.lang === "es" || owner.lang === "en" ? owner.lang === "es" : business.site.lang !== "en";
    const who = conv.name ? defang(conv.name) : es ? "Un cliente" : "A customer";
    const items = [
      ...(conv.name ? [`${es ? "Nombre" : "Name"}: ${defang(conv.name)}`] : []),
      ...(conv.phone ? [`${es ? "Teléfono" : "Phone"}: ${conv.phone}`] : []),
      ...(conv.email ? [`Email: ${conv.email}`] : []),
      ...(detail ? [`${why === "handoff" ? (es ? "Lo que quiere" : "What they want") : es ? "Último mensaje" : "Last message"}: ${defang(detail)}`] : []),
    ];
    const title =
      why === "handoff"
        ? es ? "Un cliente quiere que lo atiendas" : "A customer wants you to follow up"
        : why === "contact"
          ? es ? "Nuevo cliente en tu chat" : "New customer in your chat"
          : es ? "Nuevo mensaje en tu chat" : "New message in your chat";
    const { html, text } = simpleEmail({
      title,
      intro: es
        ? `${who} escribió en el chat de tu página de ${business.name}. Responde rápido: quien contesta primero se queda con el cliente. Puedes contestarle tú o pedirle a Claude que lo haga.`
        : `${who} wrote in the chat on your ${business.name} page. Reply fast: whoever answers first usually gets the job. You can answer yourself or ask Claude to do it.`,
      items,
      button: es ? "Contestar en Sevrii" : "Reply in Sevrii",
      url: `${siteUrl()}/dashboard?view=chats&c=${conv.id}`,
      outro: es
        ? `¿Prefieres que conteste Claude? Abre Claude (con Sevrii conectado) y dile: «Responde el chat de ${conv.name ? defang(conv.name).slice(0, 40) : "mi cliente nuevo"} en Sevrii». Claude te muestra la respuesta antes de enviarla. Cobra siempre con el link de pago de Sevrii.`
        : `Rather have Claude answer? Open Claude (with Sevrii connected) and say: "Reply to ${conv.name ? defang(conv.name).slice(0, 40) : "my new customer"}'s chat on Sevrii". Claude shows you the reply before sending it. Always charge with your Sevrii payment link.`,
    });
    await sendEmail(owner.email, `${title}${conv.name ? ` · ${defang(conv.name)}` : ""}`, html, text, conv.email || owner.email);
  } catch (err) {
    console.error("[notify] chat owner failed", (err as Error)?.message);
  }
}

// The owner answered after the visitor left the page: send it to their email.
export async function emailVisitorReply(business: BusinessRow, conv: ConversationRow, message: string): Promise<void> {
  if (!emailReady() || !conv.email) return;
  try {
    const owner = await getUserById(business.userId);
    const es = business.site.lang !== "en";
    const who = business.site.ownerName ? (es ? `${business.site.ownerName}, de ${business.name},` : `${business.site.ownerName} from ${business.name}`) : business.name;
    // The address was typed by the visitor (not verified): no links in the
    // owner's text, and the email says plainly who wrote it and that Sevrii
    // never asks for passwords or card numbers.
    const { html, text } = simpleEmail({
      title: es ? `${who} te respondió` : `${who} replied`,
      intro: keepSevriiLinks(message).slice(0, 2000),
      button: es ? "Seguir la conversación" : "Continue the conversation",
      url: `${siteUrl()}/site/${business.slug}?chat=1`,
      outro: es
        ? `Recibes esto porque dejaste este correo en el chat de ${business.name} en Sevrii. También puedes responder este correo. Sevrii nunca te pedirá contraseñas ni datos de tarjeta por correo.`
        : `You're getting this because you left this email in the ${business.name} chat on Sevrii. You can also reply to this email. Sevrii will never ask for passwords or card details by email.`,
    });
    const from = business.site.ownerName ? `${business.site.ownerName} (${business.name})` : business.name;
    await sendEmail(conv.email, es ? `Respuesta de ${from} · vía Sevrii` : `Reply from ${from} · via Sevrii`, html, text, owner?.email || undefined);
  } catch (err) {
    console.error("[notify] visitor reply failed", (err as Error)?.message);
  }
}

// After a purchase: the customer gets a link to review the business (works on
// any device; only someone who bought gets it).
export async function emailReviewLink(business: BusinessRow, to: string, name: string, token: string): Promise<void> {
  if (!emailReady()) return;
  try {
    const es = business.site.lang !== "en";
    const { html, text } = simpleEmail({
      title: es ? `¿Cómo te fue con ${business.name}?` : `How did it go with ${business.name}?`,
      intro: es
        ? `Hola${name ? ` ${name}` : ""}. Gracias por tu pago. Cuando ${business.name} termine tu servicio, cuéntale a otros cómo te fue: tu reseña aparece en su página como compra verificada.`
        : `Hi${name ? ` ${name}` : ""}. Thanks for your payment. Once ${business.name} finishes your service, tell others how it went: your review shows on their page as a verified purchase.`,
      button: es ? "Dejar mi reseña" : "Leave my review",
      url: `${siteUrl()}/resena/${token}`,
      outro: es ? "Puedes cambiar tu reseña cuando quieras con este mismo link." : "You can change your review anytime with this same link.",
    });
    await sendEmail(to, es ? `Tu reseña para ${business.name}` : `Your review for ${business.name}`, html, text);
  } catch (err) {
    console.error("[notify] review link failed", (err as Error)?.message);
  }
}

// "No olvides dejar tu reseña": a few days after paying (and once more a week
// later) when the customer hasn't reviewed the business yet.
export async function emailReviewReminder(business: BusinessRow, to: string, name: string, token: string, last: boolean): Promise<boolean> {
  if (!emailReady()) return false;
  try {
    const es = business.site.lang !== "en";
    const first = name.trim().split(/\s+/)[0] || "";
    const { html, text } = simpleEmail({
      title: es ? `¿Cómo te fue con ${business.name}?` : `How did it go with ${business.name}?`,
      intro: es
        ? `Hola${first ? ` ${first}` : ""}. ${last ? "Último recordatorio: " : ""}todavía no dejas tu reseña de ${business.name}. Toma menos de un minuto y ayuda muchísimo: otras personas deciden gracias a ti, y ${business.name} sabe qué hace bien. Aparece en su página como compra verificada.`
        : `Hi${first ? ` ${first}` : ""}. ${last ? "Last reminder: " : ""}you haven't reviewed ${business.name} yet. It takes less than a minute and helps a lot: other people decide thanks to you, and ${business.name} learns what they do well. It shows on their page as a verified purchase.`,
      button: es ? "Dejar mi reseña ★★★★★" : "Leave my review ★★★★★",
      url: `${siteUrl()}/resena/${token}`,
      outro: es ? "Si todavía no terminan tu servicio, déjala cuando termine con este mismo link." : "If your service isn't finished yet, leave it once it is with this same link.",
    });
    await sendEmail(to, es ? `No olvides tu reseña para ${business.name} ⭐` : `Don't forget your review for ${business.name} ⭐`, html, text);
    return true;
  } catch (err) {
    console.error("[notify] review reminder failed", (err as Error)?.message);
    return false;
  }
}

// Payments just turned on: the very next thing is a payment link for each
// package, or the page has no Pay buttons. Once per business.
export async function notifyPaymentsReady(business: BusinessRow): Promise<void> {
  try {
    const user = await getUserById(business.userId);
    const en = user?.lang === "en";
    await notifyUser(business.userId, {
      kind: "payment",
      key: `pay-ready:${business.id}`,
      email: true,
      link: "/dashboard?view=payments",
      title: en ? "Payments are on: now create your page's payments" : "Tus cobros están activos: ahora crea los pagos de tu página",
      body: en
        ? `Stripe approved ${business.name}. One step left before customers can pay you: create a payment link for each package on your page (same name and price). Until then your packages show no Pay button. In Sevrii → Payments it takes one tap.`
        : `Stripe aprobó ${business.name}. Falta un paso para que tus clientes te puedan pagar: crear un link de pago para cada paquete de tu página (mismo nombre y precio). Mientras no lo hagas, tus paquetes no muestran el botón Pagar. En Sevrii → Payments es un solo toque.`,
    });
  } catch (err) {
    console.error("[notify] payments ready", (err as Error)?.message);
  }
}

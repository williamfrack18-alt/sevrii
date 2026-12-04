// "Every payment inside Sevrii": the rule and its benefits, said the same way
// everywhere (business page, pay page, customer profile, chat, Payments,
// Terms). Plain module: used on the server and in the browser.

export const PAY_INSIDE_MARK = "🛡️";

export function payInsideNotice(en: boolean): string {
  return en
    ? `${PAY_INSIDE_MARK} Sevrii reminder: on Sevrii you only pay with the business's secure Sevrii link (card, Apple Pay or Google Pay). That's what gives you the Sevrii Guarantee, your receipt and your verified review. Never pay by Zelle, Cash App, cash or transfer, and if you're asked to, report it from the page.`
    : `${PAY_INSIDE_MARK} Recordatorio de Sevrii: en Sevrii solo se paga con el link seguro de Sevrii del negocio (tarjeta, Apple Pay o Google Pay). Así tienes la Garantía Sevrii, tu recibo y tu reseña verificada. Nunca pagues por Zelle, Cash App, efectivo o transferencia, y si te lo piden, repórtalo desde la página.`;
}

export const PAY_INSIDE = {
  es: {
    customerTitle: "Paga siempre dentro de Sevrii",
    customerBadge: "Pago protegido por Sevrii",
    customer: [
      ["Garantía Sevrii", "Si el servicio no se hace o no es lo acordado, reclamas desde tu perfil y Sevrii revisa tu caso y puede devolverte el dinero."],
      ["Tu reseña verificada", "Solo quien paga dentro de Sevrii puede reseñar al negocio."],
      ["Recibo y perfil", "Tu recibo, tu carrito y tus compras quedan guardados en tu perfil."],
      ["Pago seguro", "Tarjeta, Apple Pay o Google Pay. Ni el negocio ni Sevrii ven tu tarjeta."],
    ] as [string, string][],
    customerWarn: "Si te piden pagar por Zelle, Cash App, efectivo o transferencia, no lo hagas: pierdes la garantía. Repórtalo.",
    report: "Reportar que me pidieron pagar por fuera",
    providerTitle: "Todos tus cobros van dentro de Sevrii",
    providerRule:
      "Es la regla de Sevrii: a los clientes que te llegan por Sevrii (tu página, el chat, Descubrir, anuncios o afiliados) les cobras solo con tus links de pago de Sevrii (5% todo incluido). Pedir Zelle, Cash App, efectivo, transferencia o “págame directo” no está permitido: Sevrii lo detecta, ese mensaje no se envía y, si se repite, Sevrii suspende o cancela tu cuenta.",
    provider: [
      ["Más clientes te pagan", "Tu cliente paga con la Garantía Sevrii: confía más y te compra antes."],
      ["Reseñas verificadas", "Cada venta dentro de Sevrii puede dejarte una reseña verificada en tu página."],
      ["Más confianza en tu página", "Con Payments activo tu página muestra la insignia “Pago protegido por Sevrii”."],
      ["Afiliados y anuncios", "Las ventas que traen tus afiliados y tus anuncios solo cuentan si se pagan dentro de Sevrii."],
      ["Claude cobra por ti", "Claude y tu asistente crean el link, lo mandan en el chat y te avisan cuando te pagan."],
      ["Tu dinero ordenado", "Cobros, depósitos y clientes en un solo lugar, sin perseguir pagos."],
    ] as [string, string][],
    qrTitle: "Cobra en persona con QR",
    qrText: "Muestra este código en tu local: tu cliente lo escanea con su celular y paga dentro de Sevrii, sin efectivo.",
  },
  en: {
    customerTitle: "Always pay inside Sevrii",
    customerBadge: "Payment protected by Sevrii",
    customer: [
      ["Sevrii Guarantee", "If the service isn't done or isn't what you agreed, you file a claim from your profile and Sevrii reviews it and can give you your money back."],
      ["Your verified review", "Only people who pay inside Sevrii can review the business."],
      ["Receipt and profile", "Your receipt, your cart and your purchases are saved in your profile."],
      ["Secure payment", "Card, Apple Pay or Google Pay. Neither the business nor Sevrii sees your card."],
    ] as [string, string][],
    customerWarn: "If you're asked to pay by Zelle, Cash App, cash or transfer, don't: you lose the guarantee. Report it.",
    report: "Report being asked to pay outside Sevrii",
    providerTitle: "All your charges go through Sevrii",
    providerRule:
      "It's Sevrii's rule: customers who reach you through Sevrii (your page, the chat, Discover, ads or affiliates) are charged only with your Sevrii payment links (5% all included). Asking for Zelle, Cash App, cash, a transfer or “pay me directly” isn't allowed: Sevrii detects it, that message isn't sent and, if it happens again, Sevrii suspends or closes your account.",
    provider: [
      ["More customers pay you", "Your customer pays with the Sevrii Guarantee: they trust you more and buy sooner."],
      ["Verified reviews", "Every sale inside Sevrii can leave you a verified review on your page."],
      ["More trust on your page", "With Payments on, your page shows the “Payment protected by Sevrii” badge."],
      ["Affiliates and ads", "Sales from your affiliates and your ads only count when they're paid inside Sevrii."],
      ["Claude charges for you", "Claude and your assistant create the link, send it in the chat and tell you when you get paid."],
      ["Your money in order", "Charges, deposits and customers in one place, no chasing payments."],
    ] as [string, string][],
    qrTitle: "Charge in person with a QR",
    qrText: "Show this code at your place: your customer scans it with their phone and pays inside Sevrii, no cash.",
  },
};

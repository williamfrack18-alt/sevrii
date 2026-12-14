// Marketplace categories. Pure data, safe for client components.
// Sevrii's marketplace (sevrii.com): every published page appears there, in
// the category of its service. The owner picks it in Store → Editar (or asks
// their Claude); a page published without one gets it from its words.
// The keys are the data-category values used by public/index.html and
// public/en/index.html — keep them identical.
export const MARKET_CATEGORIES = [
  "Finanzas y Crédito",
  "Mudanzas",
  "Hogar y Limpieza",
  "Belleza y Cuidado",
  "Reparaciones",
  "Legal y Trámites",
  "Eventos",
  "Tecnología",
  "Salud y Bienestar",
  "Educación",
  "Automotriz",
  "Mascotas",
  "Fotografía",
  "Asesoría y Negocios",
  "Construcción y Remodelación",
  "Electricidad y Plomería",
  "Jardinería y Paisajismo",
  "Transporte y Envíos",
  "Comida y Catering",
  "Cuidado de Niños y Mayores",
  "Fitness y Deportes",
  "Diseño y Creatividad",
  "Marketing y Redes Sociales",
  "Música y Entretenimiento",
  "Bienes Raíces",
  "Viajes y Turismo",
  "Traducción e Idiomas",
  "Moda y Costura",
  "Seguridad",
  "Otros servicios",
] as const;
export type MarketCategory = (typeof MARKET_CATEGORIES)[number];

export const MARKET_CATEGORY_EN: Record<MarketCategory, string> = {
  "Finanzas y Crédito": "Finance & Credit",
  Mudanzas: "Moving",
  "Hogar y Limpieza": "Home & Cleaning",
  "Belleza y Cuidado": "Beauty & Care",
  Reparaciones: "Repairs",
  "Legal y Trámites": "Legal & Paperwork",
  Eventos: "Events",
  Tecnología: "Technology",
  "Salud y Bienestar": "Health & Wellness",
  Educación: "Education",
  Automotriz: "Automotive",
  Mascotas: "Pets",
  Fotografía: "Photography",
  "Asesoría y Negocios": "Consulting & Business",
  "Construcción y Remodelación": "Construction & Remodeling",
  "Electricidad y Plomería": "Electrical & Plumbing",
  "Jardinería y Paisajismo": "Gardening & Landscaping",
  "Transporte y Envíos": "Transport & Delivery",
  "Comida y Catering": "Food & Catering",
  "Cuidado de Niños y Mayores": "Child & Senior Care",
  "Fitness y Deportes": "Fitness & Sports",
  "Diseño y Creatividad": "Design & Creative",
  "Marketing y Redes Sociales": "Marketing & Social Media",
  "Música y Entretenimiento": "Music & Entertainment",
  "Bienes Raíces": "Real Estate",
  "Viajes y Turismo": "Travel & Tourism",
  "Traducción e Idiomas": "Translation & Languages",
  "Moda y Costura": "Fashion & Tailoring",
  Seguridad: "Security",
  "Otros servicios": "Other services",
};

export function isMarketCategory(v: unknown): v is MarketCategory {
  return typeof v === "string" && (MARKET_CATEGORIES as readonly string[]).includes(v);
}

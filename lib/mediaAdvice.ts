import type { BusinessRow } from "./db";
import { LIMITS } from "./site";

// Photos and video are the first thing a customer sees on a Sevrii page.
// This is the brief Claude coaches the owner from: what the page has, what's
// missing, and which photos and short videos sell best for this kind of work.
// Claude adapts it to the owner's real business and language.

type Kind = "automation" | "visual" | "digital" | "professional" | "general";

const KINDS: [Kind, RegExp][] = [
  ["automation", /\b(chat ?bots?|bots?|chatbot|inteligencia artificial|ia|ai|automatizaci[oó]n|automation|automatiza|asistente virtual|virtual assistant|crm|whatsapp business|agente de ia|ai agent)\b/i],
  ["digital", /\b(web|p[aá]gina|sitio|shopify|tienda online|ecommerce|e-commerce|wordpress|dise[nñ]o gr[aá]fico|graphic|logo|branding|marketing|redes sociales|social media|community|edici[oó]n|editor|video editing|software|app|programa|developer|desarrollo|seo|ads|anuncios|copywrit|ux|ui)\b/i],
  ["visual", /\b(barber|barber[ií]a|peluquer|hair|corte|u[nñ]as|nails|maquilla|makeup|cejas|pesta[nñ]|lash|tattoo|tatua|est[eé]tica|spa|masaje|comida|catering|food|chef|reposter|pastel|cake|panader|fotograf|photo|evento|event|decora|flor|jard[ií]n|landscap|lawn|construc|remodel|pintura|painting|piso|floor|roof|techo|limpieza|cleaning|detailing|car wash|lavado|mudanza|moving|plomer|plumb|electric|hvac|handyman|carpinter|soldadura|costura|sastre|mascota|pet|grooming)\b/i],
  ["professional", /\b(impuesto|tax|contab|account|bookkeep|legal|abogad|lawyer|inmigraci|immigration|notar|seguro|insurance|bienes ra[ií]ces|real estate|realtor|cr[eé]dito|credit|pr[eé]stamo|loan|tutor|clase|class|lesson|coach|consult|asesor|terapia|therapy|psic|nutrici|entrenador|trainer|fitness|traducci|translat|idioma|ingl[eé]s)\b/i],
];

function kindOf(text: string): Kind {
  for (const [k, re] of KINDS) if (re.test(text)) return k;
  return "general";
}

const SHOTS: Record<Kind, string[]> = {
  automation: [
    "Cover: a phone showing a real conversation with a bot you built (a customer asks, the bot answers instantly), next to a laptop with the setup.",
    "Screenshots of real chats answered by the bot: prices, hours, booking (hide customers' names and numbers).",
    "Before / after: the inbox full of unanswered messages vs. every message answered in seconds.",
    "A calendar with appointments the bot booked, or the alerts the owner gets (no private data).",
    "You at your desk setting it up, so customers see a real person behind the service.",
  ],
  visual: [
    "Cover: your single best finished result, close and sharp, in natural light, horizontal (e.g. a fresh cut from the side, a finished kitchen, a spotless room).",
    "Before / after of the same job from the same angle (two photos, or one side-by-side).",
    "You working: hands and tools in action, wearing your work clothes or uniform.",
    "Details that show quality: clean lines, finishes, materials, the tools you use.",
    "A happy customer with the result (only with their OK), or the finished job with the customer's thumbs up.",
    "Your space or your van/kit, clean and tidy (it signals you're professional).",
  ],
  digital: [
    "Cover: a project you built shown on a laptop and a phone at the same time (a real screenshot placed in a device frame, or a photo of your screen).",
    "2–4 screenshots of real projects: home page, product page, checkout, before/after of a redesign.",
    "A result you can prove: e.g. the client's store live, first orders, a speed or traffic improvement (hide private numbers or names unless the client agreed).",
    "You at your desk working, so customers see a real person behind the service.",
    "Your process in one image: a simple checklist or timeline of how you deliver.",
  ],
  professional: [
    "Cover: a professional portrait of you, smiling, looking at the camera, in natural light with a clean background.",
    "You with a client (only with their OK) or explaining something on a screen or paper.",
    "Your office or workspace, tidy and well lit (or your video-call setup if you work online).",
    "Something that builds trust without private data: a certificate on the wall, a seminar you gave, your team.",
  ],
  general: [
    "Cover: your best real result, sharp, in natural light, horizontal.",
    "You doing the work, so customers see who they hire.",
    "Before / after or the finished result in detail.",
    "Your workspace or tools, clean and tidy.",
  ],
};

const VIDEOS: Record<Kind, { title: string; length: string; outline: string[] }[]> = {
  automation: [
    { title: "Live demo: I text the bot", length: "15–30 s, vertical screen recording", outline: ["Hook: 'Le escribí a este negocio a las 11 de la noche… mira lo que pasó'.", "Record the phone screen: a question, the instant answer, the appointment booked.", "One line on what the owner gains (no more lost customers, more time).", "End: price from the page and 'Escríbeme en el chat de mi página'."] },
    { title: "Who I am and how I work", length: "30–45 s, face to camera", outline: ["Hi, I'm [name], I set up assistants that answer [WhatsApp/Instagram] for [who].", "The 3–4 steps and how long it takes.", "What's included and the price.", "Call to action: write to me in the chat on my page."] },
  ],
  visual: [
    { title: "The transformation", length: "15–30 s, vertical", outline: ["Second 0–3: the 'before' with a hook on screen (e.g. 'Mira este cambio').", "Fast cuts of the process.", "The 'after' revealed, held 2–3 seconds.", "End: your name and 'Escríbeme en el chat de mi página'."] },
    { title: "Who I am", length: "30–45 s, vertical, face to camera", outline: ["Hi, I'm [name] and I [what you do] in [area].", "What makes you different (fast, careful, bilingual, guaranteed...).", "What the customer gets and the price from the page.", "Call to action: book it on my Sevrii page."] },
  ],
  digital: [
    { title: "Screen walkthrough of a project", length: "30–60 s, vertical or square", outline: ["Hook: 'Esta tienda la monté en 5 días'.", "Scroll through the real site: home, product, checkout.", "One result or benefit for the client.", "End: price from the page and 'Pídela en mi página de Sevrii'."] },
    { title: "Who I am and how I work", length: "30–45 s, face to camera", outline: ["Hi, I'm [name], I build [service] for [who].", "The 3–4 steps of how you deliver and how long it takes.", "What's included and the fixed price.", "Call to action: write to me in the chat on my page."] },
  ],
  professional: [
    { title: "Who I am", length: "30–60 s, face to camera", outline: ["Hi, I'm [name], I help [who] with [problem].", "Your experience in one honest line (only real facts).", "How the first step works (call, documents, price).", "Call to action: book it on my Sevrii page."] },
    { title: "One common question answered", length: "20–40 s, face to camera", outline: ["Start with the question your clients ask most.", "Answer it simply in 2–3 points.", "Invite them to write in the chat for their case."] },
  ],
  general: [
    { title: "Who I am", length: "30–45 s, vertical, face to camera", outline: ["Hi, I'm [name] and I [what you do].", "Why customers choose you (real facts).", "What they get and the price from the page.", "Call to action: write to me in the chat on my page."] },
    { title: "The work in action", length: "15–30 s, vertical", outline: ["A strong first image in the first 3 seconds.", "The process in quick cuts.", "The finished result.", "Your name and the call to action."] },
  ],
};

const TIPS = [
  "Only real photos of the owner's own work, place or screenshots: never stock photos or someone else's work.",
  "Natural light (near a window or outside), clean background, phone camera lens wiped, no heavy filters.",
  "Cover photo horizontal; videos vertical (9:16) for phones and ads.",
  "The first 3 seconds of a video decide if people keep watching: start with the result or a clear hook.",
  "Show the owner's face at least once: people hire people.",
  "Add subtitles to videos (most people watch without sound).",
  "Every video ends with one call to action: write in the chat on the Sevrii page.",
];

export function mediaPlan(b: BusinessRow, serviceNames: string[]) {
  const s = b.site;
  const kind = kindOf([b.category, b.name, s.headline, ...serviceNames].filter(Boolean).join(" "));
  const photos = [s.coverUrl, ...s.gallery].filter(Boolean).length;
  const missing: string[] = [];
  if (!photos) missing.push("a cover photo (the first thing customers see) plus 3–5 more photos of real work");
  else if (photos < 4) missing.push(`${4 - photos} more photo${4 - photos === 1 ? "" : "s"} of real work (aim for 4–6 in total)`);
  if (!s.videoUrl) missing.push("a short presentation or work video");
  if (!s.logoUrl) missing.push("a logo (optional)");
  if (!s.ownerPhotoUrl) missing.push("the owner's photo for the chat (optional, builds trust)");
  return {
    business: b.name,
    category: b.category,
    kind,
    now_on_page: {
      cover_photo: Boolean(s.coverUrl),
      gallery_photos: s.gallery.length,
      gallery_max: LIMITS.gallery,
      video: Boolean(s.videoUrl),
      logo: Boolean(s.logoUrl),
      owner_photo: Boolean(s.ownerPhotoUrl),
    },
    missing,
    photos_to_take: SHOTS[kind],
    videos_to_record: VIDEOS[kind],
    tips: TIPS,
    how_to_add: {
      from_phone_or_computer: "The owner uploads them in Sevrii → Store (photos JPG/PNG/WEBP up to 4 MB each, up to 8 gallery photos plus the cover; one video up to 200 MB).",
      already_online: "A photo of their own that's already published on the internet (a direct link to the image file) can be added to the page by link.",
      ads: "Videos for ads go in Sevrii → Marketing → Videos.",
    },
    coach_note: "Adapt this list to the owner's real services and language, give them a short numbered shot list for this week, and ask them to tell you when they've uploaded so you can review the page.",
  };
}

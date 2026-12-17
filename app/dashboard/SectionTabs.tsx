"use client";

// The tabs at the top of Store and Marketing. The left menu shows one button
// per area; everything inside an area (edit, preview, chats, numbers,
// customers, videos) lives in these tabs, so the menu stays short.

export type StoreTab = "editpage" | "store" | "chats" | "calls" | "reviews" | "stats" | "customers";
export type MarketingTab = "marketing" | "mkvideos" | "mkinvoices";

export const STORE_TABS: StoreTab[] = ["editpage", "store", "chats", "calls", "reviews", "stats", "customers"];
export const MARKETING_TABS: MarketingTab[] = ["marketing", "mkvideos"];
// A business's Marketing: invest and results, the videos for ads, the invoices.
export const BUSINESS_MARKETING_TABS: MarketingTab[] = ["marketing", "mkvideos", "mkinvoices"];

const PATH: Record<StoreTab | MarketingTab, string> = {
  editpage: "M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4",
  store: "M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5",
  chats: "M4 5h16v11H8l-4 4z",
  reviews: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z",
  calls: "M3 7.5A1.5 1.5 0 0 1 4.5 6h10A1.5 1.5 0 0 1 16 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 3 16.5zM16 10.5l5-3v9l-5-3",
  stats: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  customers: "M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6 6 0 0 1 3.5 6",
  marketing: "M3 17l6-6 4 4 8-8M15 7h6v6",
  mkvideos: "M3 7.5A1.5 1.5 0 0 1 4.5 6h10A1.5 1.5 0 0 1 16 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 3 16.5zM16 10.5l5-3v9l-5-3",
  mkinvoices: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3",
};

const LABEL: Record<StoreTab | MarketingTab, [string, string]> = {
  editpage: ["Editar", "Edit"],
  store: ["Vista previa", "Preview"],
  chats: ["Conversaciones", "Conversations"],
  calls: ["Videollamadas", "Video calls"],
  reviews: ["Reseñas", "Reviews"],
  stats: ["Estadísticas", "Analytics"],
  customers: ["Clientes", "Customers"],
  marketing: ["Marketing", "Marketing"],
  mkvideos: ["Videos", "Videos"],
  mkinvoices: ["Facturas", "Invoices"],
};

function Tabs<T extends StoreTab | MarketingTab>({
  ids,
  active,
  lang,
  onGo,
  badge,
  label,
}: {
  ids: T[];
  active: T;
  lang: "es" | "en";
  onGo: (id: T) => void;
  badge?: Partial<Record<T, number>>;
  label: string;
}) {
  const i = lang === "es" ? 0 : 1;
  return (
    <div className="store-tabs" role="tablist" aria-label={label}>
      {ids.map((id) => {
        const n = badge?.[id] || 0;
        return (
          <button key={id} type="button" role="tab" aria-selected={id === active} className={id === active ? "on" : ""} onClick={() => id !== active && onGo(id)}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={PATH[id]} />
            </svg>
            {LABEL[id][i]}
            {n > 0 && <span className="store-tab-badge">{n > 99 ? "99+" : n}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function StoreTabs({ active, lang, onGo, unreadChats = 0 }: { active: StoreTab; lang: "es" | "en"; onGo: (id: StoreTab) => void; unreadChats?: number }) {
  return <Tabs ids={STORE_TABS} active={active} lang={lang} onGo={onGo} badge={{ chats: unreadChats }} label={lang === "es" ? "Tu tienda" : "Your store"} />;
}

export function MarketingTabs({ active, lang, onGo, ids = MARKETING_TABS }: { active: MarketingTab; lang: "es" | "en"; onGo: (id: MarketingTab) => void; ids?: MarketingTab[] }) {
  return <Tabs ids={ids} active={active} lang={lang} onGo={onGo} label="Marketing" />;
}

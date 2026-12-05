// The name of a project. A new project starts as "Proyecto nuevo" with a
// temporary address ("proyecto-1a2b3c4d") until the owner says the real name,
// in the Brain or in the Store chat: then both change (while it is a draft).
import { slugify } from "./ai";
import { addSlugRedirect, dropSlugRedirect, isSlugTaken, redirectedSlug, updateBusinessDetails, updateBusinessSlug } from "./db";
export { isPlaceholderName } from "./site";

export async function renameProject(b: { id: string; name: string; slug: string; published?: unknown }, name: string): Promise<void> {
  const clean = name.trim().slice(0, 80);
  if (!clean || clean === b.name) return;
  await updateBusinessDetails(b.id, { name: clean });
  // While the page is a draft its address follows the name: the temporary one
  // ("proyecto-…") or one made from the old name ("botpro-studio" → "arm-consulting").
  const fromOldName = slugify(b.name);
  const followsName = b.slug.startsWith("proyecto-") || (fromOldName !== "" && new RegExp(`^${fromOldName}(-\\d+)?$`).test(b.slug));
  if (!b.published && followsName) {
    const base = slugify(clean) || "negocio";
    let slug = base;
    for (let n = 2; slug !== b.slug && ((await isSlugTaken(slug)) || (await redirectedSlug(slug))); n++) slug = `${base}-${n}`;
    if (slug !== b.slug) {
      await updateBusinessSlug(b.id, slug);
      // A preview link the owner already shared keeps working.
      if (!b.slug.startsWith("proyecto-")) await addSlugRedirect(b.slug, b.id);
    }
  }
}

// The page's address (sevrii.com/site/<link>), chosen by the owner. The old
// address keeps working: it redirects to the new one.
export function cleanPageLink(raw: string): string {
  return slugify(raw).slice(0, 60).replace(/-+$/, "");
}

export async function changePageLink(b: { id: string; slug: string; published?: unknown }, raw: string): Promise<{ ok: true; slug: string } | { ok: false; error: "invalid" | "taken" | "same" }> {
  const slug = cleanPageLink(raw);
  if (slug.length < 3) return { ok: false, error: "invalid" };
  if (slug === b.slug) return { ok: false, error: "same" };
  const old = await redirectedSlug(slug);
  if (old && old.businessId !== b.id) return { ok: false, error: "taken" };
  if (!old && (await isSlugTaken(slug))) return { ok: false, error: "taken" };
  if (old) await dropSlugRedirect(slug); // taking back one of its own old addresses
  await updateBusinessSlug(b.id, slug);
  // The old link keeps working (a live page, or a draft's preview link already shared).
  await addSlugRedirect(b.slug, b.id);
  return { ok: true, slug };
}

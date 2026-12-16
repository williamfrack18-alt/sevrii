// A package shows a Pay button on the page when an active payment link has its
// name (the same rule as app/site/[slug]/page.tsx). Used to tell the owner,
// loudly, which packages still can't be paid.

export const normPay = (x: string) => x.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

export function hasPayLink(name: string, links: { title: string; active: boolean }[]): boolean {
  const n = normPay(name);
  if (!n) return false;
  return links.some((l) => l.active && (normPay(l.title) === n || normPay(l.title).includes(n)));
}

export function packagesWithoutPayLink<T extends { name: string }>(services: T[], links: { title: string; active: boolean }[]): T[] {
  return services.filter((s) => s.name.trim() && !hasPayLink(s.name, links));
}

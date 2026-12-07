import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getCurrentUser } from "@/lib/session";
import { countProjects, listProjects } from "@/lib/db";
import { limitsFor } from "@/lib/billing";
import { getLang } from "@/lib/lang";
import { isStartPath } from "@/lib/startPath";
import NewProfile from "./NewProfile";

// A new profile, the way every road into Sevrii starts: first its name, then
// what it is (a service you already offer, a new service, or a job search).

export const metadata = { robots: { index: false, follow: false }, title: "Sevrii · Nuevo perfil" };
export const dynamic = "force-dynamic";

const MAX_PROJECTS = 10; // same cap as app/actions.ts

export default async function NewProfilePage({ searchParams }: { searchParams: Promise<{ path?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const jar = await cookies();
  const first = !user.business;
  // Came from "Quiero ser afiliado" with nothing else: the affiliate panel.
  if (first && jar.get("sevrii_path")?.value === "affiliate") redirect("/panel-afiliado");
  const lang = (await getLang()) === "en" ? "en" : "es";
  const sp = (await searchParams) ?? {};
  const remembered = sp.path || jar.get("sevrii_path")?.value;
  const initial = isStartPath(remembered) && remembered !== "agent" ? remembered : null;
  const projects = first ? [] : await listProjects(user.id);
  const work = projects.find((p) => p.kind === "job");
  const roomForBusiness = first || (await countProjects(user.id)) < Math.min(MAX_PROJECTS, limitsFor(user).projects);
  // Nothing left to add: the plan is full and the work profile exists.
  if (!roomForBusiness && work) redirect("/dashboard?view=plans&need=projects");
  return <NewProfile lang={lang} first={first} hasWork={Boolean(work)} roomForBusiness={roomForBusiness} initial={initial} />;
}

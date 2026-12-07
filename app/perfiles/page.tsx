import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { countProjects, listProjects } from "@/lib/db";
import { limitsFor } from "@/lib/billing";
import { getLang } from "@/lib/lang";
import ProfilesPicker from "./ProfilesPicker";

// Like choosing a Netflix profile: every project of the account is a profile
// (a business on Sevrii or the Sevrii Work profile). Shown after signing in
// when there's more than one, and from the profile button in the panel.

const MAX_PROJECTS = 10; // same cap as app/actions.ts

export const metadata = { robots: { index: false, follow: false }, title: "Sevrii · Perfiles" };
export const dynamic = "force-dynamic";

export default async function ProfilesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.business) redirect("/perfiles/nuevo");
  const lang = (await getLang()) === "en" ? "en" : "es";
  const projects = await listProjects(user.id);
  const businesses = await countProjects(user.id);
  const hasWork = projects.some((p) => p.kind === "job");
  // "Add profile" is there while a business still fits the plan, or the Sevrii
  // Work profile (outside the limit) isn't made yet.
  const roomForBusiness = businesses < Math.min(MAX_PROJECTS, limitsFor(user).projects);
  return (
    <ProfilesPicker
      lang={lang}
      currentId={user.business.id}
      canAdd={roomForBusiness || !hasWork}
      atLimit={!roomForBusiness}
      profiles={projects.map((p) => ({ id: p.id, name: p.name, cover: p.coverUrl, work: p.kind === "job", published: p.published }))}
    />
  );
}

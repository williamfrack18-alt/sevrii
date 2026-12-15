import { notFound } from "next/navigation";
import { getBusinessById, getConversationForBusiness, getUserById } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getLang } from "@/lib/lang";
import { dailyReady, effectiveStatus, getInterview, interviewRoomUrl, interviewToken, roomWindow } from "@/lib/interviews";
import InterviewRoom, { InterviewWait } from "./InterviewRoom";

// The video interview room (Sevrii Work). The person looking for work enters
// signed in; the company enters with the private link from its chat or email.
export const dynamic = "force-dynamic";
export const metadata = { title: "Entrevista por video · Sevrii", robots: { index: false, follow: false } };

export default async function InterviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ k?: string }> }) {
  const { id } = await params;
  const { k } = (await searchParams) ?? {};
  const iv = await getInterview(id);
  if (!iv) notFound();
  const b = await getBusinessById(iv.businessId);
  if (!b) notFound();
  const conv = await getConversationForBusiness(b.id, iv.conversationId);
  const user = await getCurrentUser().catch(() => null);
  const side = user && user.id === b.userId ? "candidate" : typeof k === "string" && k === iv.visitorKey ? "employer" : null;
  const owner = side === "candidate" ? await getUserById(b.userId) : null;
  const lang: "es" | "en" = side === "candidate" ? (owner?.lang === "en" ? "en" : "es") : side === "employer" ? (b.site.lang === "en" ? "en" : "es") : (await getLang()) === "en" ? "en" : "es";
  const es = lang === "es";
  const company = conv?.name || (es ? "La empresa" : "The company");
  const person = b.site.ownerName || b.name;
  const title = side === "candidate" ? `${es ? "Entrevista con" : "Interview with"} ${company}` : `${es ? "Entrevista con" : "Interview with"} ${person}`;
  const back = side === "candidate" ? "/dashboard?view=chats" : `/site/${b.slug}`;

  if (!side) return <InterviewWait lang={lang} title={es ? "Entrevista por video" : "Video interview"} kind="noaccess" back="/login" />;
  const status = effectiveStatus(iv);
  if (status !== "accepted") return <InterviewWait lang={lang} title={title} kind={status === "proposed" ? "pending" : "closed"} back={back} />;
  const { opens } = roomWindow(iv);
  if (Date.now() < opens) return <InterviewWait lang={lang} title={title} kind="early" startsAt={iv.startsAt} opensAt={opens} back={back} />;
  if (!dailyReady()) return <InterviewWait lang={lang} title={title} kind="video-off" back={back} />;

  let url = "";
  let token = "";
  try {
    url = await interviewRoomUrl(iv, lang);
    token = await interviewToken(iv, side === "candidate" ? person : company, side === "candidate");
  } catch (err) {
    console.error("[interview] room", (err as Error)?.message);
    return <InterviewWait lang={lang} title={title} kind="error" back={back} />;
  }
  return <InterviewRoom lang={lang} title={title} sub={side === "candidate" ? company : person} url={url} token={token} back={back} />;
}

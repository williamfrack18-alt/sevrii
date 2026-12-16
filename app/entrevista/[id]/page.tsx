import { notFound } from "next/navigation";
import { getBusinessById, getConversationForBusiness, getUserById } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getLang } from "@/lib/lang";
import { dailyReady, effectiveStatus, getInterview, interviewRoomUrl, interviewToken, roomWindow } from "@/lib/interviews";
import InterviewRoom, { InterviewWait } from "./InterviewRoom";

// The video room: a Sevrii Work interview, or a customer's video call with a
// business. The owner enters signed in; the visitor with the private link from
// its chat or email.
export const dynamic = "force-dynamic";
export const metadata = { title: "Videollamada · Sevrii", robots: { index: false, follow: false } };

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
  // A service page: a customer's video call with the business (same room).
  const call = b.site.kind !== "job";
  const company = conv?.name || (call ? (es ? "Tu cliente" : "Your customer") : es ? "La empresa" : "The company");
  const person = b.site.ownerName || b.name;
  const noun = call ? (es ? "Videollamada con" : "Video call with") : es ? "Entrevista con" : "Interview with";
  const title = `${noun} ${side === "candidate" ? company : call ? b.name : person}`;
  const back = side === "candidate" ? "/dashboard?view=chats" : `/site/${b.slug}`;

  if (!side) return <InterviewWait lang={lang} title={call ? (es ? "Videollamada" : "Video call") : es ? "Entrevista por video" : "Video interview"} kind="noaccess" back="/login" call={call} />;
  const status = effectiveStatus(iv);
  if (status !== "accepted") return <InterviewWait lang={lang} title={title} kind={status === "proposed" ? "pending" : "closed"} back={back} call={call} />;
  const { opens } = roomWindow(iv);
  if (Date.now() < opens) return <InterviewWait lang={lang} title={title} kind="early" startsAt={iv.startsAt} opensAt={opens} back={back} call={call} />;
  if (!dailyReady()) return <InterviewWait lang={lang} title={title} kind="video-off" back={back} call={call} />;

  let url = "";
  let token = "";
  try {
    url = await interviewRoomUrl(iv, lang);
    token = await interviewToken(iv, side === "candidate" ? person : company, side === "candidate");
  } catch (err) {
    console.error("[interview] room", (err as Error)?.message);
    return <InterviewWait lang={lang} title={title} kind="error" back={back} call={call} />;
  }
  return <InterviewRoom lang={lang} title={title} sub={side === "candidate" ? company : person} url={url} token={token} back={back} call={call} />;
}

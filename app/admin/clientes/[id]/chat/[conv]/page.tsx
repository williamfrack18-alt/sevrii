import { notFound } from "next/navigation";
import { clientChatThread } from "@/lib/adminClients";
import { CARD, dayTime } from "../../../../ui";

// One conversation between a client's page and one of their customers, read-only.
export const dynamic = "force-dynamic";

const WHO: Record<string, string> = { visitor: "Cliente", owner: "Dueño", ai: "Automático" };

export default async function AdminChat({ params }: { params: Promise<{ id: string; conv: string }> }) {
  const { id, conv } = await params;
  const thread = await clientChatThread(id, conv);
  if (!thread) notFound();
  const { chat, messages } = thread;
  return (
    <main className="px-4 md:px-10 py-6 md:py-10">
      <div className="max-w-[760px] mx-auto flex flex-col gap-4">
        <a href={`/admin/clientes/${id}#chats`} className="text-[13.5px] text-[#71717A] hover:text-[#0A0A0A]">
          ← Volver al cliente
        </a>
        <div className="rounded-[22px] overflow-hidden" style={CARD}>
          <div className="px-5 py-4 text-white" style={{ background: "url(/assets/stars.png) repeat, linear-gradient(180deg,#04120d,#010504)" }}>
            <b className="text-[17px]">{chat.name || "Visitante"}</b>
            <span className="block text-[13px]" style={{ color: "rgba(255,255,255,.7)" }}>
              {[chat.phone, chat.email].filter(Boolean).join(" · ") || "Sin datos de contacto"} · escribió a {chat.businessName}
            </span>
          </div>
          <div className="px-4 md:px-6 py-5 flex flex-col gap-2.5" style={{ background: "#F7F7F5" }}>
            {messages.length === 0 && <p className="text-[14px] text-[#A1A1AA] text-center py-6">Sin mensajes.</p>}
            {messages.map((m) => {
              const mine = m.role !== "visitor";
              return (
                <div key={m.seq} className={`flex flex-col max-w-[82%] ${mine ? "self-end items-end" : "self-start items-start"}`}>
                  <span className="text-[11.5px] text-[#A1A1AA] px-1 mb-0.5">
                    {WHO[m.role]} · {dayTime(m.createdAt)}
                  </span>
                  <div className="px-3.5 py-2.5 rounded-[16px] text-[14.5px] leading-snug whitespace-pre-wrap break-words" style={mine ? { background: "#04120d", color: "#fff", borderBottomRightRadius: 4 } : { background: "#fff", color: "#18181B", boxShadow: "0 0 0 1px rgba(10,10,10,.08)", borderBottomLeftRadius: 4 }}>
                    {m.content}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </main>
  );
}

"use server";

import { getCurrentUser } from "@/lib/session";
import { listConnections, revokeConnection } from "@/lib/oauth";

export type AiConnection = { clientId: string; name: string; since: string };

// "Desconectar": that AI app's tokens stop working right away.
export async function disconnectAiAction(clientId: string): Promise<AiConnection[]> {
  const user = await getCurrentUser();
  if (!user) return [];
  const id = String(clientId || "").slice(0, 80);
  if (id) await revokeConnection(user.id, id);
  return listConnections(user.id);
}

// The AI apps this owner has connected (for the Claude page in the panel).
export async function listAiConnectionsAction(): Promise<AiConnection[]> {
  const user = await getCurrentUser();
  if (!user) return [];
  return listConnections(user.id).catch(() => []);
}

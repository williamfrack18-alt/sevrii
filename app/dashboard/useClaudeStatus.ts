"use client";

import { useEffect, useState } from "react";
import { listAiConnectionsAction, type AiConnection } from "@/app/oauth/connectActions";

// One shared "is Claude connected?" for the whole panel (menu, Claude page,
// Inicio banner). It checks again on its own: every few seconds while the
// owner is still connecting, and whenever they come back to the Sevrii tab
// (after pressing "Permitir" in Claude), so it turns to "Conectado" without
// reloading. Once connected it only re-checks on return to the tab.
let list: AiConnection[] | null = null;
let inflight: Promise<void> | null = null;
let lastAt = 0;
const subs = new Set<() => void>();

function publish(next: AiConnection[]) {
  list = next;
  lastAt = Date.now();
  subs.forEach((f) => f());
}

export function setClaudeConnections(next: AiConnection[]) {
  publish(next);
}

export function refreshClaudeStatus(force = false): Promise<void> {
  if (inflight) return inflight;
  if (!force && list !== null && Date.now() - lastAt < 2500) return Promise.resolve();
  inflight = listAiConnectionsAction()
    .then((l) => publish(Array.isArray(l) ? l : []))
    .catch(() => {
      if (list === null) publish([]);
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function useClaudeStatus(): { list: AiConnection[] | null; connected: boolean | null } {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    subs.add(f);
    refreshClaudeStatus();
    const back = () => {
      if (document.visibilityState === "visible") refreshClaudeStatus(true);
    };
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    // While not connected yet, keep looking (only one timer does the work: the
    // shared request skips repeats within 2.5 s).
    const id = setInterval(() => {
      if (document.visibilityState === "visible" && list !== null && list.length === 0) refreshClaudeStatus();
    }, 5000);
    return () => {
      subs.delete(f);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
      clearInterval(id);
    };
  }, []);
  return { list, connected: list === null ? null : list.length > 0 };
}

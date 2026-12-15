"use server";

import { getCurrentUser } from "@/lib/session";
import { listUserNotices, markUserNoticesRead, unreadUserNotices, type UserNotice } from "@/lib/userNotices";

// The client's notifications (the bell in their panel).

export async function unreadNoticesAction(): Promise<number> {
  const u = await getCurrentUser();
  return u ? unreadUserNotices(u.id) : 0;
}

// Opening Notificaciones shows them all and marks them read.
export async function openNoticesAction(): Promise<UserNotice[]> {
  const u = await getCurrentUser();
  if (!u) return [];
  const list = await listUserNotices(u.id);
  if (list.some((n) => !n.read)) await markUserNoticesRead(u.id);
  return list;
}

// Home shows the latest few without marking them read (that happens in Notificaciones).
export async function latestNoticesAction(): Promise<UserNotice[]> {
  const u = await getCurrentUser();
  return u ? listUserNotices(u.id, 3) : [];
}

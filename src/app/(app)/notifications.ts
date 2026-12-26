"use server";

import { createClient } from "@/lib/supabase/server";

import type { NotificationItem } from "@/lib/notification-view";

export type { NotificationItem };

// Mengambil 30 notifikasi terbaru & jumlah belum dibaca milik pengguna yang sedang login.
// RLS `read_own_notifications` sudah membatasi ke pemiliknya, sehingga tidak perlu query ekstra
// ke tabel employees. Parameter `sync` (default true) hanya dijalankan saat muat awal / berkala
// per 5 menit agar polling rutin cukup 1 ronde paralel (~200 ms) tanpa RPC tulis berulang.
export async function loadNotifications(
  options?: { sync?: boolean },
): Promise<{ items: NotificationItem[]; unread: number }> {
  const supabase = await createClient();
  const shouldSync = options?.sync !== false;
  if (shouldSync) {
    await supabase.rpc("sync_my_notifications");
  }

  const [listRes, unreadRes] = await Promise.all([
    supabase
      .from("notifications")
      .select(
        "id, kind, title, created_at, read_at, task_id, request_id, link, task:tasks(code, dept_code, deadline), actor:employees!notifications_actor_id_fkey(full_name)",
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(30),
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
  ]);

  return {
    items: (listRes.data ?? []) as unknown as NotificationItem[],
    unread: unreadRes.count ?? 0,
  };
}

export async function markNotificationRead(id: number): Promise<void> {
  const supabase = await createClient();
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id).is("read_at", null);
}

export async function markAllNotificationsRead(): Promise<void> {
  const supabase = await createClient();
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
}

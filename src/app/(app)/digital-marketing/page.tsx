import type { Metadata } from "next";
import { getCurrentEmployee } from "@/lib/auth";
import { todayJakarta } from "@/lib/format";
import {
  canManageDm,
  normalizePublishedLinks,
  type DmContentItem,
} from "@/lib/digital-marketing";
import { groupAttachmentsByRecord, MODULE_ATTACHMENT_COLUMNS } from "@/lib/module-attachments-server";
import type { ModuleAttachmentRow } from "@/lib/module-attachments";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import ContentBoard from "./ContentBoard";

export const metadata: Metadata = { title: "Content Planning - Digital Marketing - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const CONTENT_COLUMNS =
  "id, title, content_kind, pillar, platforms, language, status, publish_date, pic_content_id, pic_content_label, pic_design_id, pic_design_label, hook, key_points, caption, cta, design_url, published_links, notes, is_request, requested_by, requested_dept, created_by, updated_by, created_at, updated_at, requester:employees!dm_content_items_requested_by_fkey(full_name)";

export default async function DigitalMarketingPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");

  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const today = todayJakarta();

  const [itemsRes, empsRes, attRes] = await Promise.all([
    fetchAll<Record<string, unknown>>(() =>
      supabase
        .from("dm_content_items")
        .select(CONTENT_COLUMNS)
        .order("publish_date", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false }),
    ),
    supabase.from("employees").select("id, full_name, dept_code").eq("is_active", true).order("full_name"),
    fetchAll<ModuleAttachmentRow>(() =>
      supabase
        .from("module_attachments")
        .select(MODULE_ATTACHMENT_COLUMNS)
        .eq("module", "dm_content")
        .order("created_at"),
    ),
  ]);

  const migrationMissing = Boolean(
    itemsRes.error &&
      (itemsRes.error.message.includes("dm_content_items") ||
        itemsRes.error.message.includes("does not exist") ||
        itemsRes.error.message.includes("schema cache")),
  );

  const items: DmContentItem[] = migrationMissing
    ? []
    : itemsRes.data.map((raw) => {
        const reqRaw = Array.isArray(raw.requester) ? raw.requester[0] : raw.requester;
        return {
          ...(raw as unknown as DmContentItem),
          platforms: Array.isArray(raw.platforms) ? (raw.platforms as string[]) : [],
          published_links: normalizePublishedLinks(raw.published_links),
          requester: reqRaw && typeof reqRaw === "object" ? (reqRaw as { full_name: string }) : null,
        };
      });

  const employees = ((empsRes.data ?? []) as { id: string; full_name: string; dept_code: string | null }[]).sort(
    (a, b) => (a.dept_code === "DM" ? -1 : b.dept_code === "DM" ? 1 : a.full_name.localeCompare(b.full_name)),
  );
  const attachmentsByItem = groupAttachmentsByRecord(attRes.data);

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 pb-16">
      {migrationMissing && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">Modul Digital Marketing belum aktif di database</p>
          <p className="mt-1 text-xs text-amber-900">
            Jalankan file migrasi <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">migrations/115_digital_marketing.sql</code>{" "}
            (dan file impor lokal <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">seed/impor-digital-marketing-2026.sql</code>) di Supabase SQL Editor terlebih dahulu.
          </p>
        </div>
      )}

      <ContentBoard
        items={items}
        attachmentsByItem={attachmentsByItem}
        employees={employees}
        employeeId={me.id}
        canManage={canManageDm(me)}
        today={today}
        initial={{
          q: str("q"),
          kind: str("jenis"),
          itemId: str("item"),
          view:
            str("tampil") === "kanban" || str("tampil") === "kalender" || str("tampil") === "pic"
              ? (str("tampil") as "kanban" | "kalender" | "pic")
              : "daftar",
        }}
      />
    </main>
  );
}

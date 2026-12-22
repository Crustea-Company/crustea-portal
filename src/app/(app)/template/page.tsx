import type { Metadata } from "next";
import { getCurrentEmployee } from "@/lib/auth";
import { todayJakarta } from "@/lib/format";
import { groupAttachmentsByRecord, MODULE_ATTACHMENT_COLUMNS } from "@/lib/module-attachments-server";
import type { ModuleAttachmentRow } from "@/lib/module-attachments";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import {
  canManageTemplates,
  type CompanyTemplate,
  type TemplateViewTab,
} from "@/lib/templates";
import TemplateLibrary from "./TemplateLibrary";

export const metadata: Metadata = { title: "Template & Materi - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const TEMPLATE_COLUMNS =
  "id, title, category, sub_label, dept_code, status, platform, external_url, description, review_note, is_pinned, last_updated_on, updated_by_label, created_by, updated_by, created_at, updated_at";

export default async function TemplatePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const rawView = str("tampil");
  const initialView: TemplateViewTab =
    rawView === "archived" || rawView === "all" || rawView === "active" ? rawView : "active";

  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const today = todayJakarta();

  const [templatesRes, deptsRes, attachmentsRes] = await Promise.all([
    fetchAll<CompanyTemplate>(() =>
      supabase
        .from("company_templates")
        .select(TEMPLATE_COLUMNS)
        .order("is_pinned", { ascending: false })
        .order("last_updated_on", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false }),
    ),
    supabase.from("departments").select("code, name").order("name"),
    fetchAll<ModuleAttachmentRow>(() =>
      supabase
        .from("module_attachments")
        .select(MODULE_ATTACHMENT_COLUMNS)
        .eq("module", "template")
        .order("created_at"),
    ),
  ]);

  const migrationMissing = Boolean(
    templatesRes.error &&
      (templatesRes.error.message.includes("company_templates") ||
        templatesRes.error.message.includes("does not exist") ||
        templatesRes.error.message.includes("schema cache")),
  );

  const templates = migrationMissing ? [] : templatesRes.data;
  const attachmentsByTemplate = groupAttachmentsByRecord(attachmentsRes.data);
  const departments = (deptsRes.data ?? []) as { code: string; name: string }[];

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 pb-16">
      {migrationMissing && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">Perpustakaan Template &amp; Materi belum aktif di database</p>
          <p className="mt-1 text-xs text-amber-900">
            Jalankan file migrasi <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">migrations/114_perpustakaan_template.sql</code>{" "}
            (dan opsional file impor lokal <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">seed/impor-template-2026.sql</code>) di Supabase SQL Editor terlebih dahulu.
          </p>
        </div>
      )}

      <TemplateLibrary
        templates={templates}
        attachmentsByTemplate={attachmentsByTemplate}
        departments={departments}
        employeeId={me.id}
        canManage={canManageTemplates(me)}
        today={today}
        initial={{
          view: initialView,
          category: str("kategori"),
          dept: str("dept"),
          q: str("q"),
        }}
      />
    </main>
  );
}

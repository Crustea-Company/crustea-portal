import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { findProcedureFor, type SopForm } from "@/lib/sop-links";

// "Baca SOP-nya" di atas form pengajuan. Tidak tampil bila prosedurnya belum ada atau gagal dimuat.
export default async function SopLink({ form }: { form: SopForm }) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("procedures").select("id, title, sop_code").order("sort_order").order("title");
  if (error) return null;
  const p = findProcedureFor(data ?? [], form);
  if (!p) return null;
  return (
    <p className="text-sm">
      <Link href={`/prosedur/${p.id}`} className="font-medium text-brand-700 hover:underline">
        Baca SOP: {p.title}
        {p.sop_code ? ` (${p.sop_code})` : ""} →
      </Link>
    </p>
  );
}

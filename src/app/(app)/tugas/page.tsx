import { redirect } from "next/navigation";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

// Tahap 3 peleburan: semua pengelolaan tugas kini terpusat di /projects.
// Tautan lama ke /tugas (dari email, WA digest, notifikasi, atau bookmark) diarahkan mulus ke /projects?tab=tasks.
export default async function TugasPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const qs = new URLSearchParams();

  const proyek = one(sp.proyek) || one(sp.program);
  if (proyek && /^[0-9a-f-]{36}$/i.test(proyek)) {
    qs.set("proyek", proyek);
    qs.set("tab", "list");
  } else {
    qs.set("tab", "tasks");
    if (one(sp.dept) && one(sp.pic) !== "saya") {
      qs.set("proyek", "semua");
    }
  }

  const pic = one(sp.pic);
  if (pic) qs.set("pic", pic);

  const status = one(sp.status);
  if (status) qs.set("status", status);

  const sprint = one(sp.sprint);
  if (sprint && sprint !== "semua") qs.set("sprint", sprint);

  const tugas = one(sp.tugas);
  if (tugas) qs.set("tugas", tugas);

  redirect(`/projects?${qs.toString()}`);
}

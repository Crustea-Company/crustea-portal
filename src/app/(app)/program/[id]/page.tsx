import { redirect } from "next/navigation";

// Detail Program lama otomatis diarahkan ke ruang kerja proyek dengan ID yang sama (migrasi 119).
export default async function ProgramDetailRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (/^[0-9a-f-]{36}$/i.test(id)) {
    redirect(`/projects?proyek=${id}`);
  }
  redirect("/projects");
}

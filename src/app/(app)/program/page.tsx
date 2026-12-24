import { redirect } from "next/navigation";

// Halaman Program & Prioritas kini telah dilebur ke Proyek & Program (/projects, migrasi 119).
export default function ProgramRedirectPage() {
  redirect("/projects");
}

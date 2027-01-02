"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { showToast } from "@/lib/toast";
import { deleteProcedure } from "../actions";

export default function DeleteProcedureButton({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (!window.confirm(`Hapus prosedur "${title}"? Tindakan ini tercatat di riwayat perubahan.`)) return;
        startTransition(async () => {
          try {
            const res = await deleteProcedure(id);
            if (!res.ok) {
              showToast(res.message ?? "Gagal menghapus prosedur.", { variant: "error", durationMs: 5500 });
              return;
            }
            router.push("/prosedur");
          } catch {
            showToast("Koneksi ke server terputus. Periksa sinyal internet Anda lalu coba lagi.", {
              variant: "error",
              durationMs: 5500,
            });
          }
        });
      }}
      className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
    >
      Hapus
    </button>
  );
}

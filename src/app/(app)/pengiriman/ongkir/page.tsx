import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { todayJakarta } from "@/lib/format";
import { canManageShipments } from "@/lib/shipments";
import RateManager, { type RateRow } from "./RateManager";
import VolumeCalc from "./VolumeCalc";

export const metadata: Metadata = { title: "Cek Ongkir - Crustea Portal" };

// Prosedur pengiriman (diselaraskan dengan SOP Proses Pengiriman Produk kepada Customer).
const STEPS = [
  "Pastikan berat/volume alat, alamat penerima, dan alamat titik jemput (gudang Crustea atau workshop vendor). Minta foto packing dari pengirim/vendor.",
  "Cari ongkir di tabel di bawah, atau lewat rajaongkir.com, cek-ongkir.com, biteship.com, berdu.id (berat > 100 kg: J&T Cargo, JNE Trucking, Indah Cargo, Deliveree).",
  "Pilih ekspedisi paling ekonomis dan dekat titik jemput, lalu buat permintaan di Minta pengiriman (boleh diproses sejak pesanan DP 50%).",
  "Pilih penanggung ongkir: bila ditanggung perusahaan (F&A langsung / ditalangi karyawan), ajukan opsi ongkir ke F&A; bila ditanggung customer, info biaya ke Sales → customer lalu langsung booking (tanpa perlu approval F&A).",
  "Lakukan pemesanan ekspedisi maks. 1×24 jam, catat nama ekspedisi & no. resi (berikan resi ke Sales → customer), serta nama & no. HP pengirim dan penerima.",
  "Setelah barang sampai: tandai Diterima + kondisi barang + link bukti serah terima. Untuk pesanan DP 50%, Sales otomatis diingatkan menindaklanjuti pelunasan.",
  "Tutup kiriman ke Selesai: F&A/TechOps melengkapi nota ongkir (link nota opsional bila ongkir ditanggung customer).",
];

const NOTES = [
  "J&T Cargo: berat aktual, ada pick up.",
  "JNE Trucking: harga JTR, berat aktual.",
  "Indah Cargo & Anteraja: hitung volume.",
  "REX: tidak ada pick up, hitung berat dan volume.",
  "Wahana: maks. 50 kg.",
  "Lion Cargo: berat aktual & volume, ada pick up.",
];

export default async function CekOngkirPage() {
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  // Semua halaman (database maks. 1.000 baris per permintaan; audit S-19). Gagal = pesan, bukan daftar kosong.
  const { data, error } = await fetchAll(() =>
    supabase.from("shipping_rates").select("*").order("origin").order("destination").order("id"),
  );
  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-6">
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Gagal memuat tarif ongkir: {error.message}. Muat ulang halaman.
        </p>
      </main>
    );
  }
  const rates = ((data ?? []) as RateRow[]).map((r) => ({
    ...r,
    price: Number(r.price),
    final_price: Number(r.final_price),
    discount: r.discount === null ? null : Number(r.discount),
  }));

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
      <Link href="/pengiriman" className="text-sm font-medium text-brand-700 hover:underline">
        ← Pengiriman alat
      </Link>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Pengiriman alat</p>
        <h1 className="text-2xl font-bold text-slate-900">Cek ongkir & tarif</h1>
        <p className="mt-1 text-sm text-slate-600">
          Tarif tersimpan dari hasil cek sebelumnya (Raja Ongkir, berdu.id). Harga bisa berubah; pastikan ulang sebelum
          booking.{canManageShipments(me) ? " TechOps, F&A, admin, dan CEO bisa menambah, mengubah, dan menghapus tarif." : ""}
        </p>
      </div>

      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="font-semibold text-slate-900">Tarif ongkir</h2>
        <RateManager rates={rates} canEdit={canManageShipments(me)} today={todayJakarta()} exportedBy={me.full_name} />
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="font-semibold text-slate-900">Hitung berat volume</h2>
        <VolumeCalc />
      </section>

      <section className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
        <h2 className="font-semibold text-slate-900">Prosedur pengiriman</h2>
        <ol className="list-decimal space-y-1 pl-5 text-slate-700">
          {STEPS.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p className="mt-2 text-xs font-medium text-slate-500">Catatan ekspedisi</p>
        <ul className="list-disc space-y-0.5 pl-5 text-slate-600">
          {NOTES.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </section>
    </main>
  );
}

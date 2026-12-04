// Alamat IP pengunjung untuk membatasi percobaan kode di halaman publik (investor, verifikasi slip,
// langganan kalender). Audit S-25: dulu diambil dari entri PERTAMA X-Forwarded-For, yang bisa diisi
// sembarang oleh pengunjung (batas diakali, atau IP orang lain sengaja dikunci).
//
// Urutan sekarang:
// 1. CF-Connecting-IP: diisi ulang oleh Cloudflare di setiap permintaan (nilai kiriman pengunjung ditimpa).
//    Aman selama server hanya bisa dijangkau lewat Cloudflare (port aplikasi ditutup untuk umum).
// 2. Entri TERAKHIR X-Forwarded-For: ditambahkan oleh proxy terdekat, bukan oleh pengunjung.
// 3. X-Real-IP.
// Nilai yang bukan bentuk alamat IP diabaikan. Tanpa alamat = "tanpa-ip".

type HeaderSource = { get(name: string): string | null };

const IP_SHAPE = /^[0-9a-fA-F:.]{2,45}$/;

function ipOrNull(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  return IP_SHAPE.test(v) && /[.:]/.test(v) ? v.toLowerCase() : null;
}

export function clientIp(h: HeaderSource): string {
  const forwarded = (h.get("x-forwarded-for") ?? "").split(",");
  return (
    ipOrNull(h.get("cf-connecting-ip")) ??
    ipOrNull(forwarded[forwarded.length - 1]) ??
    ipOrNull(h.get("x-real-ip")) ??
    "tanpa-ip"
  );
}

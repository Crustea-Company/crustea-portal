// Struktur navigasi Crustea Portal: pengelompokan menu, pencarian cepat,
// deteksi halaman aktif, dan judul halaman di bilah atas.

export type IconName =
  | "home"
  | "grid"
  | "clipboard"
  | "clock"
  | "shield"
  | "chevron"
  | "book"
  | "folder"
  | "megaphone"
  | "receipt"
  | "box"
  | "chart"
  | "target"
  | "fish"
  | "org"
  | "chat"
  | "calendar"
  | "leave"
  | "truck"
  | "review"
  | "search"
  | "close"
  | "logout"
  | "menu"
  | "map-pin";

export type NavChild = {
  href: string;
  label: string;
  keywords?: string[];
  excludePrefixes?: string[];
};

export type NavItemConfig = {
  id: string;
  href: string;
  label: string;
  icon: IconName;
  keywords?: string[];
  excludePrefixes?: string[];
  children?: NavChild[];
};

export type NavSectionConfig = {
  id: string;
  title: string;
  items: NavItemConfig[];
};

export type QuickShortcut = {
  href: string;
  label: string;
  hint: string;
  keywords: string[];
};

export type NavFlags = {
  isAdmin: boolean;
  isCeo?: boolean;
  canSeeReview: boolean;
  canReviewFeedback: boolean;
};

export type NavSearchItem = {
  href: string;
  label: string;
  context: string;
  icon: IconName;
};

export type NavSearchResult = {
  shortcuts: QuickShortcut[];
  items: NavSearchItem[];
};

// Susunan menu sidebar dalam 4 kategori utama (+ Sistem khusus Admin).
// Semua karyawan tetap bisa mengakses seluruh menu operasional/referensi sesuai prinsip transparansi.
export function buildNavSections(flags: NavFlags): NavSectionConfig[] {
  const pengajuanItems: NavItemConfig[] = [
    {
      id: "pengajuan",
      href: "/pengajuan",
      label: "Pengajuan",
      icon: "receipt",
      excludePrefixes: ["/pengajuan/review"],
      keywords: [
        "reimburse",
        "pembayaran",
        "pengadaan",
        "dinas",
        "perjalanan dinas",
        "komisi",
        "klaim",
        "keuangan",
        "biaya",
        "uang",
      ],
    },
    ...(flags.canSeeReview
      ? [
          {
            id: "review-fa",
            href: "/pengajuan/review",
            label: "Review F&A",
            icon: "review" as IconName,
            keywords: ["finance", "keuangan", "persetujuan", "approve", "verifikasi", "transfer", "fa"],
          },
        ]
      : []),
    {
      id: "cuti-lembur",
      href: "/cuti-lembur",
      label: "Cuti & Lembur",
      icon: "leave",
      keywords: ["izin", "sakit", "cuti tahunan", "overtime", "libur", "absen"],
    },
  ];

  const sections: NavSectionConfig[] = [
    {
      id: "harian",
      title: "Kerja Harian",
      items: [
        {
          id: "beranda",
          href: "/",
          label: "Beranda",
          icon: "home",
          keywords: ["home", "hari ini", "ringkasan", "reminder", "pengingat"],
        },
        {
          id: "proyek-tugas",
          href: "/projects",
          label: "Proyek & Tugas",
          icon: "folder",
          keywords: [
            "project",
            "project management",
            "program",
            "prioritas",
            "workspace",
            "ruang kerja",
            "milestone",
            "timeline",
            "roadmap",
            "aquagrowth",
            "mini ras",
            "grant",
            "csr",
            "workshop",
            "trading",
            "krasty",
            "todo",
            "to-do",
            "sprint",
            "pekerjaan",
            "tugas",
          ],
          children: [
            {
              href: "/projects",
              label: "Ruang kerja & proyek",
              keywords: [
                "daftar proyek",
                "program",
                "ruang kerja",
                "aquagrowth",
                "budidaya",
                "peluang",
                "milestone",
                "sprint",
                "board",
                "daftar tugas",
                "semua tugas",
                "tugas saya",
              ],
            },
            {
              href: "/tugas/riwayat",
              label: "Riwayat tugas",
              keywords: ["arsip", "selesai"],
            },
            {
              href: "/tanggung-jawab",
              label: "Tanggung jawab",
              keywords: ["jobdesc", "job desk", "deskripsi kerja", "peran"],
            },
          ],
        },
        {
          id: "log-kerja",
          href: "/log-kerja",
          label: "Log Kerja",
          icon: "clock",
          keywords: ["ats", "jam kerja", "timesheet", "timer", "aktivitas", "harian"],
        },
        {
          id: "kalender",
          href: "/kalender",
          label: "Kalender",
          icon: "calendar",
          keywords: ["jadwal", "acara", "libur", "event", "meeting", "rapat"],
        },
      ],
    },
    {
      id: "pengajuan-izin",
      title: "Pengajuan & Izin",
      items: pengajuanItems,
    },
    {
      id: "bisnis-kinerja",
      title: "Bisnis & Kinerja",
      items: [
        {
          id: "penjualan",
          href: "/penjualan",
          label: "Penjualan",
          icon: "chart",
          keywords: ["sales", "crm", "omzet"],
          children: [
            {
              href: "/penjualan",
              label: "Pipeline penjualan",
              excludePrefixes: ["/penjualan/tiket"],
              keywords: ["lead", "prospek", "sales", "deal"],
            },
            {
              href: "/pelanggan",
              label: "Pelanggan",
              keywords: ["customer", "klien", "pembeli", "kontak"],
            },
            {
              href: "/penjualan/tiket",
              label: "Tiket after sales",
              keywords: ["komplain", "garansi", "perbaikan", "service", "kendala"],
            },
            {
              href: "/produk",
              label: "Produk & Komisi",
              keywords: ["harga", "katalog", "ebii", "aerator", "tarif komisi"],
            },
          ],
        },
        {
          id: "gudang-logistik",
          href: "/stok",
          label: "Gudang & Logistik",
          icon: "truck",
          keywords: ["gudang", "logistik"],
          children: [
            {
              href: "/stok",
              label: "Stok",
              keywords: ["persediaan", "mutasi", "gudang", "barang"],
            },
            {
              href: "/aset",
              label: "Aset",
              keywords: ["inventaris", "peralatan", "laptop", "alat", "peminjaman"],
            },
            {
              href: "/pengiriman",
              label: "Pengiriman alat",
              keywords: ["ongkir", "ekspedisi", "kirim", "resi", "logistik"],
            },
          ],
        },
        {
          id: "survei",
          href: "/survei",
          label: "Survei & Lapangan",
          icon: "map-pin",
          keywords: ["survei", "survey", "kunjungan", "tambak", "baseline", "kalkulator", "plts", "budidaya", "lokasi", "aquaculture"],
        },
        {
          id: "digital-marketing",
          href: "/digital-marketing",
          label: "Digital Marketing",
          icon: "megaphone",
          keywords: ["dm", "digimar", "sosmed", "marketing", "konten", "desain", "canva"],
          children: [
            {
              href: "/digital-marketing",
              label: "Content Planning",
              excludePrefixes: ["/digital-marketing/direktori"],
              keywords: ["konten", "sosmed", "instagram", "tiktok", "facebook", "linkedin", "artikel", "request konten", "kalender tayang"],
            },
            {
              href: "/digital-marketing/direktori",
              label: "Influencer & Komunitas",
              keywords: ["influencer", "endorse", "ratecard", "grup fb", "komunitas petambak"],
            },
            {
              href: "/template",
              label: "Template & Materi",
              keywords: ["template", "dokumen", "formulir", "presentasi", "deck", "canva", "compro", "pitchdeck", "surat", "brosur"],
            },
          ],
        },
        {
          id: "kinerja-tim",
          href: "/dashboard",
          label: "Kinerja & Tim",
          icon: "target",
          keywords: ["monitoring", "evaluasi", "strategi", "performa"],
          children: [
            {
              href: "/dashboard",
              label: "Dashboard tim",
              keywords: ["rekap jam", "ats tim", "beban kerja", "ringkasan tim"],
            },
            {
              href: "/kpi",
              label: "KPI & Target",
              keywords: ["monitoring kpi", "target kuartal", "okr", "pencapaian", "departemen"],
            },
            ...(flags.isCeo || flags.isAdmin
              ? [
                  {
                    href: "/review-gaji",
                    label: "Review Gaji CEO",
                    keywords: ["rekap gaji", "remunerasi", "payroll", "gaji", "catatan hr", "review gaji"],
                  },
                ]
              : []),
          ],
        },
        {
          id: "legal-persuratan",
          href: "/legal/surat",
          label: "Legal & Persuratan",
          icon: "folder",
          keywords: ["legal", "surat", "nomor surat", "kontrak", "pkwt", "nda", "pks", "mou", "bast"],
          children: [
            {
              href: "/legal/surat",
              label: "Penomoran surat",
              keywords: ["nomor surat", "surat keluar", "arsip surat", "database surat"],
            },
            {
              href: "/legal/dokumen",
              label: "Tracker dokumen",
              keywords: ["tracker legal", "tracker dokumen legal", "kontrak", "pkwt", "pkwtt", "nda", "pks", "mou", "bast", "spk"],
            },
          ],
        },
      ],
    },
    {
      id: "perusahaan",
      title: "Perusahaan & Panduan",
      items: [
        {
          id: "prosedur",
          href: "/prosedur",
          label: "Prosedur",
          icon: "book",
          keywords: ["sop", "panduan", "aturan", "kebijakan", "cara pakai", "manual"],
        },
        {
          id: "struktur-organisasi",
          href: "/struktur-organisasi",
          label: "Struktur Organisasi",
          icon: "org",
          keywords: ["bagan", "departemen", "divisi", "kepala", "karyawan", "siapa"],
        },
        {
          id: "komunitas",
          href: "/komunitas",
          label: "Masukan & Komunitas",
          icon: "chat",
          keywords: ["saran", "keluhan", "kritik", "anonim", "papan", "aspirasi", "pengumuman"],
        },
      ],
    },
  ];

  if (flags.isAdmin) {
    sections.push({
      id: "sistem",
      title: "Sistem",
      items: [
        {
          id: "admin",
          href: "/admin",
          label: "Admin",
          icon: "shield",
          keywords: [
            "pengaturan",
            "kelola",
            "konfigurasi",
            "karyawan",
            "periode ats",
            "tarif dinas",
            "gaji",
            "rekap gaji",
            "bot wa",
            "google drive",
            "riwayat perubahan",
          ],
        },
      ],
    });
  }

  return sections;
}

// Pintasan langsung yang muncul saat karyawan mengetik di kotak "Cari menu...".
export function buildQuickShortcuts(flags: NavFlags): QuickShortcut[] {
  const list: QuickShortcut[] = [
    {
      href: "/pengajuan/reimburse/baru",
      label: "Ajukan reimburse",
      hint: "Formulir pengajuan",
      keywords: ["reimburse", "penggantian", "nota", "struk", "klaim biaya", "talangan"],
    },
    {
      href: "/pengajuan/pembayaran/baru",
      label: "Permintaan pembayaran",
      hint: "Formulir pengajuan",
      keywords: ["pembayaran", "bayar vendor", "invoice", "tagihan", "transfer"],
    },
    {
      href: "/pengajuan/pengadaan/baru",
      label: "Pengadaan barang/jasa",
      hint: "Formulir pengajuan",
      keywords: ["pengadaan", "beli barang", "pr", "po", "procurement", "pembelian"],
    },
    {
      href: "/pengajuan/dinas/baru",
      label: "Perjalanan dinas",
      hint: "Formulir pengajuan",
      keywords: ["dinas", "perjalanan dinas", "sppd", "surat tugas", "luar kota", "perjadin"],
    },
    {
      href: "/pengajuan/komisi/baru",
      label: "Klaim komisi",
      hint: "Formulir pengajuan",
      keywords: ["komisi", "klaim komisi", "insentif", "bonus penjualan"],
    },
    {
      href: "/penjualan/baru",
      label: "Catat lead penjualan",
      hint: "Formulir penjualan",
      keywords: ["catat lead", "prospek baru", "penjualan baru", "tambah lead"],
    },
    {
      href: "/projects/baru",
      label: "Catat peluang proyek",
      hint: "Formulir proyek",
      keywords: ["proyek baru", "peluang proyek", "aquagrowth baru", "tambah proyek"],
    },
    {
      href: "/survei?aksi=baru",
      label: "Catat survei lapangan",
      hint: "Survei & Lapangan",
      keywords: ["survei baru", "kunjungan tambak", "baseline", "catat survei", "survey"],
    },
    {
      href: "/kpi/target",
      label: "Target kuartal",
      hint: "KPI & Target",
      keywords: ["target", "kuartal", "q1", "q2", "q3", "q4", "kpi target"],
    },
    {
      href: "/legal/surat",
      label: "Ambil nomor surat",
      hint: "Legal & Persuratan",
      keywords: ["nomor surat", "surat keluar", "penomoran surat", "pkwt", "nda", "pks"],
    },
    {
      href: "/legal/dokumen",
      label: "Tracker dokumen legal",
      hint: "Legal & Persuratan",
      keywords: ["tracker legal", "kontrak", "pkwt", "nda", "pks", "mou", "bast"],
    },
    {
      href: "/komunitas/kirim",
      label: "Kirim masukan",
      hint: "Masukan & Komunitas",
      keywords: ["kirim masukan", "saran", "keluhan", "anonim", "lapor"],
    },
    {
      href: "/komunitas/masukan",
      label: "Masukan saya",
      hint: "Masukan & Komunitas",
      keywords: ["masukan saya", "status masukan"],
    },
    {
      href: "/profil",
      label: "Profil & slip gaji",
      hint: "Akun saya",
      keywords: ["profil", "slip gaji", "gaji", "referral", "kode referral", "rekening", "notifikasi"],
    },
  ];

  if (flags.canReviewFeedback) {
    list.push({
      href: "/komunitas/tinjau",
      label: "Tinjauan masukan (CA)",
      hint: "Masukan & Komunitas",
      keywords: ["tinjauan ca", "review masukan", "corporate affairs"],
    });
  }

  if (flags.isCeo || flags.isAdmin) {
    list.push({
      href: "/review-gaji",
      label: "Review gaji CEO",
      hint: "Kinerja & Tim",
      keywords: ["review gaji", "rekap gaji", "remunerasi", "payroll", "catatan hr", "catatan ceo"],
    });
  }

  if (flags.isAdmin) {
    list.push(
      {
        href: "/admin?bagian=karyawan",
        label: "Karyawan",
        hint: "Admin",
        keywords: ["pegawai", "staf", "akun", "tambah karyawan", "serah terima"],
      },
      {
        href: "/admin?bagian=periode",
        label: "Periode ATS",
        hint: "Admin",
        keywords: ["tutup buku", "kunci periode", "remunerasi"],
      },
      {
        href: "/admin?bagian=dinas",
        label: "Tarif dinas",
        hint: "Admin",
        keywords: ["uang harian", "perjalanan dinas", "golongan"],
      },
      {
        href: "/admin?bagian=gaji",
        label: "Pengaturan gaji",
        hint: "Admin",
        keywords: ["gaji", "payroll", "slip gaji", "upah"],
      },
      {
        href: "/admin?bagian=rekap-gaji",
        label: "Rekap gaji",
        hint: "Admin",
        keywords: ["rekap gaji", "payroll", "remunerasi"],
      },
      {
        href: "/admin?bagian=whatsapp",
        label: "Bot WhatsApp",
        hint: "Admin",
        keywords: ["wa", "whatsapp", "bot", "pesan"],
      },
      {
        href: "/admin?bagian=drive",
        label: "Google Drive",
        hint: "Admin",
        keywords: ["drive", "gdrive", "lampiran", "storage"],
      },
      {
        href: "/admin?bagian=riwayat",
        label: "Riwayat perubahan",
        hint: "Admin",
        keywords: ["audit", "log perubahan"],
      },
    );
  }

  return list;
}

// Cocokkan path terhadap prefix dengan pengecualian (mis. /pengajuan tidak cocok dengan /pengajuan/review).
export function pathMatches(pathname: string, targetPath: string, excludePrefixes?: string[]): boolean {
  if (excludePrefixes?.some((ex) => pathname === ex || pathname.startsWith(`${ex}/`))) {
    return false;
  }
  if (targetPath === "/") return pathname === "/";
  return pathname === targetPath || pathname.startsWith(`${targetPath}/`);
}

export function isChildActive(
  child: NavChild,
  siblings: NavChild[],
  pathname: string,
  searchParams: { get: (name: string) => string | null },
): boolean {
  const url = new URL(child.href, "http://x");
  const params = [...url.searchParams.entries()];

  if (params.length > 0) {
    if (url.pathname !== pathname) return false;
    return params.every(([k, v]) => searchParams.get(k) === v);
  }

  if (!pathMatches(pathname, url.pathname, child.excludePrefixes)) return false;

  // Link tanpa parameter (mis. "Semua tugas") tidak aktif bila saudara berparameter di path yang sama sedang aktif.
  const paramSiblingActive = siblings.some((s) => {
    if (s.href === child.href || !s.href.includes("?")) return false;
    const sUrl = new URL(s.href, "http://x");
    if (sUrl.pathname !== url.pathname || sUrl.pathname !== pathname) return false;
    return [...sUrl.searchParams.entries()].every(([k, v]) => searchParams.get(k) === v);
  });

  return !paramSiblingActive;
}

export function isItemActive(item: NavItemConfig, pathname: string): boolean {
  if (item.children?.length) {
    return item.children.some((c) => {
      const targetPath = c.href.split("?")[0];
      return pathMatches(pathname, targetPath, c.excludePrefixes);
    });
  }
  return pathMatches(pathname, item.href, item.excludePrefixes);
}

export function findActiveExpandableId(sections: NavSectionConfig[], pathname: string): string | null {
  for (const section of sections) {
    for (const item of section.items) {
      if (item.children?.length && isItemActive(item, pathname)) {
        return item.id;
      }
    }
  }
  return null;
}

function normalize(text: string): string {
  return text.toLowerCase().trim().replace(/\s+/g, " ");
}

function matchesTokens(tokens: string[], fields: (string | undefined)[]): boolean {
  const haystack = fields.filter(Boolean).join(" ").toLowerCase();
  return tokens.every((t) => haystack.includes(t));
}

// Cari pintasan dan item menu berdasarkan kata kunci (mendukung multi-kata).
export function searchNavigation(
  sections: NavSectionConfig[],
  shortcuts: QuickShortcut[],
  rawQuery: string,
): NavSearchResult {
  const query = normalize(rawQuery);
  if (!query) return { shortcuts: [], items: [] };
  const tokens = query.split(" ");

  const matchedShortcuts = shortcuts.filter((s) => matchesTokens(tokens, [s.label, s.hint, ...s.keywords]));

  const matchedItems: NavSearchItem[] = [];
  const seenHrefs = new Set(matchedShortcuts.map((s) => s.href));

  for (const section of sections) {
    for (const item of section.items) {
      if (item.children?.length) {
        const parentMatched = matchesTokens(tokens, [item.label, section.title, ...(item.keywords ?? [])]);
        for (const child of item.children) {
          const childMatched = matchesTokens(tokens, [
            child.label,
            item.label,
            section.title,
            ...(child.keywords ?? []),
            ...(item.keywords ?? []),
          ]);
          if ((childMatched || parentMatched) && !seenHrefs.has(child.href)) {
            seenHrefs.add(child.href);
            matchedItems.push({
              href: child.href,
              label: child.label,
              context: item.label,
              icon: item.icon,
            });
          }
        }
      } else if (matchesTokens(tokens, [item.label, section.title, ...(item.keywords ?? [])])) {
        if (!seenHrefs.has(item.href)) {
          seenHrefs.add(item.href);
          matchedItems.push({
            href: item.href,
            label: item.label,
            context: section.title,
            icon: item.icon,
          });
        }
      }
    }
  }

  return { shortcuts: matchedShortcuts, items: matchedItems };
}

// Judul halaman di bilah atas aplikasi (urutan dari prefix paling spesifik ke umum).
const PAGE_TITLES: [string, string][] = [
  ["/tugas/riwayat", "Riwayat Tugas"],
  ["/tugas", "Tugas"],
  ["/tanggung-jawab", "Tanggung Jawab"],
  ["/dashboard", "Dashboard Tim"],
  ["/review-gaji", "Review Gaji CEO"],
  ["/kalender", "Kalender"],
  ["/reminder", "Pengingat"],
  ["/log-kerja", "Log Kerja"],
  ["/program", "Proyek & Program"],
  ["/admin/serah-terima", "Serah Terima Pekerjaan"],
  ["/admin", "Admin"],
  ["/pengajuan/review", "Review F&A"],
  ["/pengajuan/reimburse", "Reimburse"],
  ["/pengajuan/pembayaran", "Permintaan Pembayaran"],
  ["/pengajuan/dinas", "Perjalanan Dinas"],
  ["/pengajuan/pengadaan", "Pengadaan"],
  ["/pengajuan/komisi", "Klaim Komisi"],
  ["/pengajuan", "Pengajuan"],
  ["/cuti-lembur", "Cuti & Lembur"],
  ["/penjualan/tiket", "Tiket After Sales"],
  ["/penjualan", "Penjualan"],
  ["/pelanggan", "Pelanggan"],
  ["/produk", "Produk & Komisi"],
  ["/stok", "Stok"],
  ["/aset", "Aset"],
  ["/pengiriman", "Pengiriman Alat"],
  ["/projects/dashboard", "Dashboard Realisasi Proyek"],
  ["/projects/baru", "Catat Peluang Proyek"],
  ["/projects", "Proyek & Program"],
  ["/digital-marketing/direktori", "Influencer & Komunitas"],
  ["/digital-marketing", "Content Planning"],
  ["/kpi/target", "Target Kuartal"],
  ["/kpi", "KPI & Target"],
  ["/legal/surat", "Penomoran Surat"],
  ["/legal/dokumen", "Tracker Dokumen Legal"],
  ["/legal", "Legal & Persuratan"],
  ["/survei", "Survei & Lapangan"],
  ["/struktur-organisasi", "Struktur Organisasi"],
  ["/prosedur", "Prosedur"],
  ["/template", "Template & Materi"],
  ["/komunitas/kirim", "Kirim Masukan"],
  ["/komunitas/masukan", "Masukan Saya"],
  ["/komunitas/tinjau", "Tinjauan Masukan"],
  ["/komunitas", "Masukan & Komunitas"],
  ["/profil", "Profil Saya"],
  ["/cari", "Cari"],
];

const PAGE_ICONS: [string, IconName][] = [
  ["/tugas", "clipboard"],
  ["/tanggung-jawab", "clipboard"],
  ["/projects", "folder"],
  ["/program", "folder"],
  ["/log-kerja", "clock"],
  ["/kalender", "calendar"],
  ["/reminder", "calendar"],
  ["/pengajuan/review", "review"],
  ["/pengajuan", "receipt"],
  ["/cuti-lembur", "leave"],
  ["/penjualan", "chart"],
  ["/pelanggan", "chart"],
  ["/produk", "chart"],
  ["/stok", "box"],
  ["/aset", "box"],
  ["/pengiriman", "truck"],
  ["/survei", "map-pin"],
  ["/digital-marketing", "megaphone"],
  ["/template", "megaphone"],
  ["/dashboard", "target"],
  ["/review-gaji", "receipt"],
  ["/kpi", "target"],
  ["/legal", "folder"],
  ["/prosedur", "book"],
  ["/struktur-organisasi", "org"],
  ["/komunitas", "chat"],
  ["/admin", "shield"],
  ["/profil", "org"],
];

export function resolvePageTitle(pathname: string): string {
  if (pathname === "/") return "Beranda";
  return PAGE_TITLES.find(([prefix]) => pathMatches(pathname, prefix))?.[1] ?? "Crustea Portal";
}

export function resolvePageIcon(pathname: string, search?: string): IconName {
  if (pathname === "/") return "home";
  if (pathname === "/projects" && search && new URLSearchParams(search).get("tab") === "tasks") {
    return "clipboard";
  }
  return PAGE_ICONS.find(([prefix]) => pathMatches(pathname, prefix))?.[1] ?? "folder";
}

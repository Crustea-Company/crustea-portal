import type { AfterSalesTicket, TicketPriority } from "./after-sales";
import { stageRank, type AquaProject } from "./aquaculture";
import { dataPlanAlertOf, warrantyAlertOf } from "./asset-iot";
import { REVIEW_TABS, type RequestRow } from "./requests";
import { bookValue, type Asset, type StockRow } from "./sales";

const collator = new Intl.Collator("id", { sensitivity: "base", numeric: true });

// ---------- Aset (/aset) ----------

export const ASSET_SORTS = {
  terbaru: "Terbaru diterima",
  diperbarui: "Terakhir diperbarui",
  kuota_asc: "Kuota SIM paling cepat habis",
  garansi_asc: "Garansi paling cepat habis",
  nilai_desc: "Nilai buku tertinggi",
  nama_asc: "Nama / Kode A–Z",
} as const;

export type AssetSort = keyof typeof ASSET_SORTS;

export function isAssetSort(v: string): v is AssetSort {
  return v in ASSET_SORTS;
}

export function sortAssets(items: readonly Asset[], sort: AssetSort, today: string): Asset[] {
  const copy = [...items];
  const byNewest = (a: Asset, b: Asset) => {
    const r = (b.received_on ?? "").localeCompare(a.received_on ?? "");
    if (r !== 0) return r;
    return (b.created_at ?? "").localeCompare(a.created_at ?? "");
  };

  if (sort === "terbaru") {
    return copy.sort(byNewest);
  }

  if (sort === "diperbarui") {
    return copy.sort((a, b) => {
      const ua = a.updated_at ?? a.status_since ?? a.created_at ?? "";
      const ub = b.updated_at ?? b.status_since ?? b.created_at ?? "";
      const diff = ub.localeCompare(ua);
      return diff !== 0 ? diff : collator.compare(a.name, b.name);
    });
  }

  if (sort === "kuota_asc") {
    return copy.sort((a, b) => {
      const da = a.status !== "disposed" ? dataPlanAlertOf(a.data_plan_expires_on, today).daysLeft : null;
      const db = b.status !== "disposed" ? dataPlanAlertOf(b.data_plan_expires_on, today).daysLeft : null;
      if (da !== null && db !== null) {
        if (da !== db) return da - db;
        return collator.compare(a.name, b.name);
      }
      if (da !== null) return -1;
      if (db !== null) return 1;
      return byNewest(a, b);
    });
  }

  if (sort === "garansi_asc") {
    return copy.sort((a, b) => {
      const da = a.status !== "disposed" ? warrantyAlertOf(a.warranty_expires_on, today).daysLeft : null;
      const db = b.status !== "disposed" ? warrantyAlertOf(b.warranty_expires_on, today).daysLeft : null;
      if (da !== null && db !== null) {
        if (da !== db) return da - db;
        return collator.compare(a.name, b.name);
      }
      if (da !== null) return -1;
      if (db !== null) return 1;
      return byNewest(a, b);
    });
  }

  if (sort === "nilai_desc") {
    return copy.sort((a, b) => {
      const va = bookValue(a, today) ?? a.value;
      const vb = bookValue(b, today) ?? b.value;
      if (va !== null && vb !== null) {
        if (va !== vb) return vb - va;
        return collator.compare(a.name, b.name);
      }
      if (va !== null) return -1;
      if (vb !== null) return 1;
      return collator.compare(a.name, b.name);
    });
  }

  // nama_asc
  return copy.sort((a, b) => {
    const n = collator.compare(a.name, b.name);
    if (n !== 0) return n;
    return collator.compare(a.code ?? "", b.code ?? "");
  });
}

// ---------- Proyek Berjalan (/projects) ----------

export const PROJECT_SORTS = {
  tahap: "Tahap",
  terbaru: "Terbaru",
  diperbarui: "Terakhir diperbarui",
  pic: "PIC (A–Z)",
  nama_asc: "Nama A–Z",
} as const;

export type ProjectSort = keyof typeof PROJECT_SORTS;

export function isProjectSort(v: string): v is ProjectSort {
  return v in PROJECT_SORTS;
}

export function sortProjects(items: readonly AquaProject[], sort: ProjectSort): AquaProject[] {
  const copy = [...items];
  const byNewest = (a: AquaProject, b: AquaProject) => (b.created_at ?? "").localeCompare(a.created_at ?? "");

  if (sort === "terbaru") {
    return copy.sort(byNewest);
  }

  if (sort === "diperbarui") {
    return copy.sort((a, b) => {
      const ua = a.updated_at ?? a.stage_since ?? a.created_at ?? "";
      const ub = b.updated_at ?? b.stage_since ?? b.created_at ?? "";
      const diff = ub.localeCompare(ua);
      return diff !== 0 ? diff : collator.compare(a.name, b.name);
    });
  }

  if (sort === "tahap") {
    return copy.sort((a, b) => {
      const ra = a.stage === "cancelled" ? 999 : stageRank(a.stage);
      const rb = b.stage === "cancelled" ? 999 : stageRank(b.stage);
      if (ra !== rb) return ra - rb;
      return byNewest(a, b);
    });
  }

  if (sort === "pic") {
    return copy.sort((a, b) => {
      const pa = a.pic?.full_name?.trim() || "";
      const pb = b.pic?.full_name?.trim() || "";
      if (pa && pb) {
        const c = collator.compare(pa, pb);
        if (c !== 0) return c;
      } else if (pa) {
        return -1;
      } else if (pb) {
        return 1;
      }
      return collator.compare(a.name, b.name);
    });
  }

  // nama_asc
  return copy.sort((a, b) => {
    const n = collator.compare(a.name, b.name);
    if (n !== 0) return n;
    return collator.compare(a.number, b.number);
  });
}

// ---------- Stok (/stok) ----------

export const STOCK_SORTS = {
  kritis: "Kondisi paling kritis / tipis dulu",
  kebutuhan_desc: "Kebutuhan pipeline terbesar",
  stok_desc: "Stok terbanyak",
  diperbarui: "Terakhir diperbarui",
  nama_asc: "Nama A–Z",
} as const;

export type StockSort = keyof typeof STOCK_SORTS;

export function isStockSort(v: string): v is StockSort {
  return v in STOCK_SORTS;
}

// Peringkat keparahan stok: 0 Minus, 1 Kurang untuk pipeline, 2 Habis, 3 Menipis, 4 Cukup.
function stockSeverity(r: StockRow): number {
  if (r.onHand < 0) return 0;
  if (r.onHand < r.demand) return 1;
  if (r.onHand === 0) return 2;
  if (r.item.min_qty > 0 && r.onHand <= r.item.min_qty) return 3;
  return 4;
}

export function sortStockRows(
  rows: readonly StockRow[],
  sort: StockSort,
  lastUpdatedByItem: ReadonlyMap<string, string> = new Map(),
): StockRow[] {
  const copy = [...rows];
  const byName = (a: StockRow, b: StockRow) => {
    const n = collator.compare(a.item.name, b.item.name);
    return n !== 0 ? n : collator.compare(a.item.code, b.item.code);
  };

  if (sort === "kritis") {
    return copy.sort((a, b) => {
      const sa = stockSeverity(a);
      const sb = stockSeverity(b);
      if (sa !== sb) return sa - sb;
      // Untuk kurang/minus: selisih paling negatif (defisit terbesar) lebih dulu.
      const gapA = a.onHand - a.demand;
      const gapB = b.onHand - b.demand;
      if (sa <= 1 && gapA !== gapB) return gapA - gapB;
      if (a.onHand !== b.onHand) return a.onHand - b.onHand;
      return byName(a, b);
    });
  }

  if (sort === "kebutuhan_desc") {
    return copy.sort((a, b) => {
      if (b.demand !== a.demand) return b.demand - a.demand;
      if (a.onHand !== b.onHand) return a.onHand - b.onHand;
      return byName(a, b);
    });
  }

  if (sort === "stok_desc") {
    return copy.sort((a, b) => {
      if (b.onHand !== a.onHand) return b.onHand - a.onHand;
      return byName(a, b);
    });
  }

  if (sort === "diperbarui") {
    return copy.sort((a, b) => {
      const ua = lastUpdatedByItem.get(a.item.id) ?? a.item.updated_at ?? "";
      const ub = lastUpdatedByItem.get(b.item.id) ?? b.item.updated_at ?? "";
      const diff = ub.localeCompare(ua);
      return diff !== 0 ? diff : byName(a, b);
    });
  }

  // nama_asc
  return copy.sort(byName);
}

// ---------- Tiket After Sales (/penjualan/tiket) ----------

export const TICKET_SORTS = {
  sla: "Terlama belum selesai / SLA mepet",
  prioritas: "Prioritas P1 → P3",
  terbaru: "Terbaru masuk",
  diperbarui: "Terakhir diperbarui",
} as const;

export type TicketSort = keyof typeof TICKET_SORTS;

export function isTicketSort(v: string): v is TicketSort {
  return v in TICKET_SORTS;
}

const ticketPriorityRank = (p: TicketPriority) => (p === "p1" ? 0 : p === "p2" ? 1 : 2);

export function sortTickets(items: readonly AfterSalesTicket[], sort: TicketSort): AfterSalesTicket[] {
  const copy = [...items];

  if (sort === "sla") {
    return copy.sort((a, b) => {
      const closedA = a.status === "closed" ? 1 : 0;
      const closedB = b.status === "closed" ? 1 : 0;
      if (closedA !== closedB) return closedA - closedB;
      if (closedA === 0) {
        const dueA = a.sla_due_on ?? "";
        const dueB = b.sla_due_on ?? "";
        if (dueA && dueB && dueA !== dueB) return dueA.localeCompare(dueB);
        if (dueA && !dueB) return -1;
        if (!dueA && dueB) return 1;
      }
      // Tiket terbuka tanpa SLA atau sama: paling lama masuk duluan. Tiket ditutup: terbaru masuk duluan.
      const diff = closedA === 0 ? a.opened_at.localeCompare(b.opened_at) : b.opened_at.localeCompare(a.opened_at);
      if (diff !== 0) return diff;
      return ticketPriorityRank(a.priority) - ticketPriorityRank(b.priority);
    });
  }

  if (sort === "prioritas") {
    return copy.sort((a, b) => {
      const closedA = a.status === "closed" ? 1 : 0;
      const closedB = b.status === "closed" ? 1 : 0;
      if (closedA !== closedB) return closedA - closedB;
      const pDiff = ticketPriorityRank(a.priority) - ticketPriorityRank(b.priority);
      if (pDiff !== 0) return pDiff;
      return a.opened_at.localeCompare(b.opened_at);
    });
  }

  if (sort === "diperbarui") {
    return copy.sort((a, b) => {
      const ua = a.updated_at || a.opened_at;
      const ub = b.updated_at || b.opened_at;
      const diff = ub.localeCompare(ua);
      return diff !== 0 ? diff : b.opened_at.localeCompare(a.opened_at);
    });
  }

  // terbaru
  return copy.sort((a, b) => b.opened_at.localeCompare(a.opened_at));
}

// ---------- Pengajuan Saya (/pengajuan) ----------

export const REQUEST_SORTS = {
  terbaru: "Terbaru",
  diperbarui: "Terakhir diperbarui",
  nominal_desc: "Nominal terbesar",
  status: "Status",
} as const;

export type RequestSort = keyof typeof REQUEST_SORTS;

export function isRequestSort(v: string): v is RequestSort {
  return v in REQUEST_SORTS;
}

export function sortRequests(items: readonly RequestRow[], sort: RequestSort): RequestRow[] {
  const copy = [...items];
  const byNewest = (a: RequestRow, b: RequestRow) =>
    (b.submitted_at ?? b.created_at).localeCompare(a.submitted_at ?? a.created_at);

  if (sort === "terbaru") {
    return copy.sort(byNewest);
  }

  if (sort === "diperbarui") {
    return copy.sort((a, b) => {
      const ua = a.updated_at ?? a.status_since ?? a.created_at;
      const ub = b.updated_at ?? b.status_since ?? b.created_at;
      const diff = ub.localeCompare(ua);
      return diff !== 0 ? diff : byNewest(a, b);
    });
  }

  if (sort === "nominal_desc") {
    return copy.sort((a, b) => {
      if (b.amount !== a.amount) return b.amount - a.amount;
      return byNewest(a, b);
    });
  }

  // status
  return copy.sort((a, b) => {
    const ra = a.status === "draft" ? -1 : REVIEW_TABS.indexOf(a.status);
    const rb = b.status === "draft" ? -1 : REVIEW_TABS.indexOf(b.status);
    if (ra !== rb) return ra - rb;
    return byNewest(a, b);
  });
}

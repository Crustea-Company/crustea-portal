import { STATUS_LABEL, type TaskStatus } from "@/lib/tasks";

export type TaskGroupMode = "none" | "status" | "pic" | "project";

export interface SavedTaskViewFilters {
  search: string;
  statusFilter: "" | TaskStatus;
  overdueOnly: boolean;
  sprintFilter: string;
  picFilter: string;
  projectFilter: string;
  priorityOnly: boolean;
  hideDone: boolean;
  groupBy?: TaskGroupMode;
}

export interface SavedTaskView {
  id: string;
  name: string;
  filters: SavedTaskViewFilters;
  createdAt: string;
}

const STORAGE_PREFIX = "crustea-projects-saved-views-v1:";
const MAX_SAVED_VIEWS = 20;

const VALID_STATUSES = new Set<string>(["", "not_started", "in_progress", "in_review", "done"]);
const VALID_GROUPS = new Set<string>(["none", "status", "pic", "project"]);

function storageKey(userId: string) {
  return `${STORAGE_PREFIX}${userId || "anon"}`;
}

function normalizeFilters(raw: unknown): SavedTaskViewFilters {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawStatus = typeof obj.statusFilter === "string" && VALID_STATUSES.has(obj.statusFilter)
    ? (obj.statusFilter as "" | TaskStatus)
    : "";
  const rawGroup = typeof obj.groupBy === "string" && VALID_GROUPS.has(obj.groupBy)
    ? (obj.groupBy as TaskGroupMode)
    : undefined;
  return {
    search: typeof obj.search === "string" ? obj.search : "",
    statusFilter: rawStatus,
    overdueOnly: Boolean(obj.overdueOnly),
    sprintFilter: typeof obj.sprintFilter === "string" ? obj.sprintFilter : "",
    picFilter: typeof obj.picFilter === "string" ? obj.picFilter : "",
    projectFilter: typeof obj.projectFilter === "string" ? obj.projectFilter : "",
    priorityOnly: Boolean(obj.priorityOnly),
    hideDone: Boolean(obj.hideDone),
    ...(rawGroup ? { groupBy: rawGroup } : {}),
  };
}

export function loadSavedTaskViews(userId: string): SavedTaskView[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const result: SavedTaskView[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const id = typeof rec.id === "string" && rec.id.trim() ? rec.id : "";
      const name = typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : "";
      if (!id || !name) continue;
      result.push({
        id,
        name,
        filters: normalizeFilters(rec.filters),
        createdAt: typeof rec.createdAt === "string" ? rec.createdAt : new Date().toISOString(),
      });
      if (result.length >= MAX_SAVED_VIEWS) break;
    }
    return result;
  } catch {
    return [];
  }
}

export function persistSavedTaskViews(userId: string, views: SavedTaskView[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(views.slice(0, MAX_SAVED_VIEWS)));
  } catch {
    // Abaikan jika penyimpanan browser penuh atau diblokir
  }
}

export function filtersMatchView(
  current: SavedTaskViewFilters,
  saved: SavedTaskViewFilters,
  scopedToProject: boolean,
): boolean {
  if (current.search.trim() !== saved.search.trim()) return false;
  if (current.statusFilter !== saved.statusFilter) return false;
  if (current.overdueOnly !== saved.overdueOnly) return false;
  if (current.sprintFilter !== saved.sprintFilter) return false;
  if (current.picFilter !== saved.picFilter) return false;
  if (!scopedToProject && current.projectFilter !== saved.projectFilter) return false;
  if (current.priorityOnly !== saved.priorityOnly) return false;
  if (current.hideDone !== saved.hideDone) return false;
  return true;
}

export function hasActiveTaskFilters(
  current: SavedTaskViewFilters,
  scopedToProject: boolean,
): boolean {
  return Boolean(
    current.search.trim() ||
      current.statusFilter ||
      current.overdueOnly ||
      current.sprintFilter ||
      current.picFilter ||
      (!scopedToProject && current.projectFilter) ||
      current.priorityOnly ||
      current.hideDone,
  );
}

export function summarizeSavedView(
  filters: SavedTaskViewFilters,
  labels: {
    sprintName?: string;
    picName?: string;
    projectName?: string;
  },
): string {
  const parts: string[] = [];
  if (filters.statusFilter) parts.push(`Status: ${STATUS_LABEL[filters.statusFilter]}`);
  if (filters.overdueOnly) parts.push("Terlambat");
  if (filters.picFilter === "saya") parts.push("PIC: Tugas Saya");
  else if (filters.picFilter) parts.push(`PIC: ${labels.picName ?? "Terpilih"}`);
  if (filters.projectFilter === "tanpa") parts.push("Proyek: Tanpa proyek");
  else if (filters.projectFilter) parts.push(`Proyek: ${labels.projectName ?? "Terpilih"}`);
  if (filters.sprintFilter === "berjalan") parts.push("Periode: Berjalan");
  else if (filters.sprintFilter === "tanpa") parts.push("Periode: Tanpa periode");
  else if (filters.sprintFilter) parts.push(`Periode: ${labels.sprintName ?? "Terpilih"}`);
  if (filters.priorityOnly) parts.push("Prioritas");
  if (filters.hideDone) parts.push("Sembunyikan selesai");
  if (filters.search.trim()) parts.push(`Cari: "${filters.search.trim()}"`);
  return parts.length > 0 ? parts.join(" · ") : "Semua tugas (tanpa filter)";
}

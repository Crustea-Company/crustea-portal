"use client";

import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import DraftBanner from "@/components/DraftBanner";
import QuickNewProjectBox from "@/components/QuickNewProjectBox";
import SearchableSelect from "@/components/SearchableSelect";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import { useWorkTimer } from "@/components/WorkTimerProvider";
import { togglePinActivityShortcut } from "@/app/(app)/timer-actions";
import type { QuickProjectCreated } from "@/app/(app)/projects/workspace-actions";
import { addWorkLog, adminUpdateWorkLog, updateWorkLog, type FormState } from "./actions";
import { formatDuration } from "@/lib/ats";
import { useFormDraft } from "@/lib/use-form-draft";
import type { LogChoices, LogTaskChoice } from "@/lib/work-log-choices";
import {
  LOG_TASK_MODE_NEW_PROJECT_TASK,
  LOG_TASK_MODE_NEW_TASK,
  type LogTaskMode,
} from "@/lib/work-log-form";
import { groupKpiChoices, kpiChoiceLabel } from "@/lib/kpi-choices";
import {
  formItemsToModuleAttachments,
  moduleAttachmentsToFormItems,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import { normalizeText } from "@/lib/search";
import type { ActivityShortcutItem } from "@/lib/work-timer";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

// Isian jam/menit: lebar tetap supaya tidak terjepit di kolom sempit (mis. Beranda).
const numberClass = inputClass.replace("w-full", "w-20 shrink-0");

type Defaults = {
  log_date: string;
  activity: string;
  minutes: number;
  proof: string | null;
  task_id?: string | null;
  project_id?: string | null;
  kpi_item_id?: number | null;
};

type Choice = { id: string; label: string; status?: string };

// Pemilih tugas dengan pencarian cepat (tugas Berjalan di urutan teratas)
// + aksi "Tambahkan sebagai tugas" dan "Tambahkan ke dalam proyek baru".
function SearchableTaskSelect({
  options,
  current,
  controlledValue,
  onChangeValue,
  controlledMode,
  onChangeMode,
  activityText = "",
  newTaskTitle,
  onChangeNewTaskTitle,
  newTaskStatus,
  onChangeNewTaskStatus,
  newProjectName,
  onChangeNewProjectName,
  resetSignal,
  onSelect,
}: {
  options: LogTaskChoice[];
  current: Choice | null;
  controlledValue?: string;
  onChangeValue?: (id: string) => void;
  controlledMode?: LogTaskMode;
  onChangeMode?: (mode: LogTaskMode) => void;
  activityText?: string;
  newTaskTitle?: string;
  onChangeNewTaskTitle?: (v: string) => void;
  newTaskStatus?: "done" | "on_going";
  onChangeNewTaskStatus?: (s: "done" | "on_going") => void;
  newProjectName?: string;
  onChangeNewProjectName?: (v: string) => void;
  resetSignal?: number;
  onSelect?: (task: LogTaskChoice | null) => void;
}) {
  const list = useMemo(
    () => (current && !options.some((o) => o.id === current.id) ? [current, ...options] : options),
    [options, current],
  );
  const [innerId, setInnerId] = useState(current?.id ?? "");
  const isControlled = controlledValue !== undefined;
  const selectedId = isControlled ? controlledValue : innerId;
  const setSelectedId = (id: string) => {
    if (!isControlled) setInnerId(id);
    onChangeValue?.(id);
  };

  const [innerMode, setInnerMode] = useState<LogTaskMode>("");
  const isModeControlled = controlledMode !== undefined;
  const taskMode = isModeControlled ? controlledMode : innerMode;
  const setTaskMode = (m: LogTaskMode) => {
    if (!isModeControlled) setInnerMode(m);
    onChangeMode?.(m);
  };

  const [innerTitle, setInnerTitle] = useState("");
  const titleVal = newTaskTitle !== undefined ? newTaskTitle : innerTitle;
  const setTitleVal = (v: string) => {
    if (newTaskTitle === undefined) setInnerTitle(v);
    onChangeNewTaskTitle?.(v);
  };

  const [innerStatus, setInnerStatus] = useState<"done" | "on_going">("done");
  const statusVal = newTaskStatus !== undefined ? newTaskStatus : innerStatus;
  const setStatusVal = (s: "done" | "on_going") => {
    if (newTaskStatus === undefined) setInnerStatus(s);
    onChangeNewTaskStatus?.(s);
  };

  const [innerProjectName, setInnerProjectName] = useState("");
  const projectNameVal = newProjectName !== undefined ? newProjectName : innerProjectName;
  const setProjectNameVal = (v: string) => {
    if (newProjectName === undefined) setInnerProjectName(v);
    onChangeNewProjectName?.(v);
  };

  const containerRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  // Tutup dropdown hanya saat klik/tap di luar kontainer agar tidak menutup sendiri ketika digulir di HP.
  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    return () => document.removeEventListener("pointerdown", handleOutside);
  }, [open]);

  useEffect(() => {
    if (resetSignal) {
      if (!isControlled) setInnerId("");
      if (!isModeControlled) setInnerMode("");
      if (newTaskTitle === undefined) setInnerTitle("");
      if (newTaskStatus === undefined) setInnerStatus("done");
      if (newProjectName === undefined) setInnerProjectName("");
      setQuery("");
      setOpen(false);
    }
  }, [resetSignal, isControlled, isModeControlled, newTaskTitle, newTaskStatus, newProjectName]);

  const selected = !taskMode ? (list.find((o) => o.id === selectedId) ?? null) : null;
  const filtered = useMemo(() => {
    const q = normalizeText(query);
    if (!q) return list.slice(0, 30);
    return list.filter((o) => normalizeText(o.label).includes(q)).slice(0, 30);
  }, [list, query]);

  const isCreating = taskMode === LOG_TASK_MODE_NEW_TASK || taskMode === LOG_TASK_MODE_NEW_PROJECT_TASK;

  const chooseMode = (nextMode: LogTaskMode) => {
    setSelectedId("");
    setTaskMode(nextMode);
    if (nextMode === LOG_TASK_MODE_NEW_PROJECT_TASK && query.trim() && !projectNameVal.trim()) {
      setProjectNameVal(query.trim());
    } else if (nextMode === LOG_TASK_MODE_NEW_TASK && query.trim() && !titleVal.trim()) {
      setTitleVal(query.trim());
    }
    setQuery("");
    setOpen(false);
    onSelect?.(null);
  };

  return (
    <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
      <span>
        Tugas <span className="font-normal text-slate-500">(boleh kosong · pilih tugas atau jadikan tugas baru)</span>
      </span>
      <input type="hidden" name="task_id" value={isCreating ? "" : selectedId} />
      <input type="hidden" name="task_mode" value={taskMode} />

      {selected ? (
        <div className="anim-fade-in flex items-center justify-between gap-2 rounded-lg border border-brand-300 bg-brand-50 px-3 py-2 text-sm text-brand-900">
          <span className="min-w-0 truncate font-medium">{selected.label}</span>
          <button
            type="button"
            onClick={() => {
              setSelectedId("");
              setTaskMode("");
              setQuery("");
              setOpen(true);
              onSelect?.(null);
            }}
            className="shrink-0 text-xs font-semibold text-brand-700 hover:underline"
          >
            Ganti
          </button>
        </div>
      ) : isCreating ? (
        <div className="anim-pop-in flex flex-col gap-2.5 rounded-xl border border-brand-300 bg-brand-50/70 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-brand-900">
              {taskMode === LOG_TASK_MODE_NEW_PROJECT_TASK
                ? "+ Tambahkan ke dalam proyek baru"
                : "+ Tambahkan sebagai tugas"}
            </span>
            <button
              type="button"
              onClick={() => {
                setTaskMode("");
                setOpen(true);
              }}
              className="shrink-0 font-semibold text-brand-700 hover:underline"
            >
              Ganti
            </button>
          </div>

          {taskMode === LOG_TASK_MODE_NEW_PROJECT_TASK && (
            <label className="flex flex-col gap-1 font-semibold text-slate-700">
              <span>
                Nama proyek baru <span className="text-red-600">*</span>
              </span>
              <input
                type="text"
                name="new_project_name"
                required
                value={projectNameVal}
                onChange={(e) => setProjectNameVal(e.target.value)}
                placeholder="Contoh: Koordinasi Koperasi Sumbawa"
                autoFocus
                className="w-full rounded-lg border border-brand-300 bg-white px-2.5 py-2 text-sm font-normal text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
              />
            </label>
          )}

          <label className="flex flex-col gap-1 font-semibold text-slate-700">
            <span>
              Judul tugas <span className="font-normal text-slate-500">(kosongkan untuk pakai isi Aktivitas)</span>
            </span>
            <input
              type="text"
              name="new_task_title"
              value={titleVal}
              onChange={(e) => setTitleVal(e.target.value)}
              placeholder={activityText.trim() || "Sama dengan isi Aktivitas di atas"}
              className="w-full rounded-lg border border-brand-200 bg-white px-2.5 py-2 text-sm font-normal text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-700">Status tugas baru</span>
            <input type="hidden" name="new_task_status" value={statusVal} />
            <div className="inline-flex rounded-lg border border-brand-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setStatusVal("done")}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  statusVal === "done" ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                Selesai
              </button>
              <button
                type="button"
                onClick={() => setStatusVal("on_going")}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  statusVal === "on_going" ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                Berjalan
              </button>
            </div>
          </div>

          <p className="text-[11px] font-normal text-brand-900/80">
            {taskMode === LOG_TASK_MODE_NEW_PROJECT_TASK
              ? "Saat klik Simpan log, proyek baru dan tugas di dalamnya akan dibuat sekaligus dengan Anda sebagai PIC."
              : "Saat klik Simpan log, tugas baru akan dibuat otomatis di halaman Tugas (periode berjalan) dengan Anda sebagai PIC."}
          </p>
        </div>
      ) : (
        <div ref={containerRef} className="relative">
          <input
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            placeholder={
              list.length > 0
                ? "Cari tugas saya, atau tambah sebagai tugas baru..."
                : "Klik untuk jadikan tugas baru atau proyek baru..."
            }
            aria-label="Cari dan pilih tugas"
            className={inputClass}
          />
          {open && (
            <ul className="anim-pop-in absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-lg">
              <li>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSelectedId("");
                    setTaskMode("");
                    setOpen(false);
                    onSelect?.(null);
                  }}
                  className="w-full px-3 py-1.5 text-left text-xs text-slate-500 hover:bg-slate-50"
                >
                  Tidak tertaut ke tugas
                </button>
              </li>

              <li className="my-1 border-y border-slate-100 bg-brand-50/40 py-0.5">
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    chooseMode(LOG_TASK_MODE_NEW_TASK);
                  }}
                  className="flex w-full flex-col gap-0.5 px-3 py-2 text-left transition-colors hover:bg-brand-50"
                >
                  <span className="text-xs font-semibold text-brand-800">+ Tambahkan sebagai tugas</span>
                  <span className="text-[11px] font-normal text-slate-500">
                    Jadikan log kerja ini sebagai tugas tersendiri di halaman Tugas
                  </span>
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    chooseMode(LOG_TASK_MODE_NEW_PROJECT_TASK);
                  }}
                  className="flex w-full flex-col gap-0.5 px-3 py-2 text-left transition-colors hover:bg-brand-50"
                >
                  <span className="text-xs font-semibold text-brand-800">+ Tambahkan ke dalam proyek baru</span>
                  <span className="text-[11px] font-normal text-slate-500">
                    Buat proyek baru &amp; masukkan log ini sebagai tugas di dalamnya
                  </span>
                </button>
              </li>

              {filtered.length === 0 ? (
                <li className="px-3 py-2 text-xs text-slate-400">
                  {list.length === 0 ? "Belum ada tugas aktif milik Anda." : "Tidak ada tugas yang cocok."}
                </li>
              ) : (
                filtered.map((o) => (
                  <li key={o.id}>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setTaskMode("");
                        setSelectedId(o.id);
                        setQuery("");
                        setOpen(false);
                        onSelect?.(o);
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs text-slate-800 hover:bg-brand-50 hover:text-brand-900"
                    >
                      <span className="min-w-0 truncate">{o.label}</span>
                      {o.status === "on_going" && (
                        <span className="shrink-0 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                          Berjalan
                        </span>
                      )}
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// Pilihan opsional proyek + tombol "+ Tambah proyek baru" langsung dari dropdown.
function LinkSelect({
  name,
  label,
  options,
  current,
  value,
  onChange,
  defaultDeptCode,
  disabledByNewProject = false,
  newProjectPreviewName = "",
  onProjectCreated,
}: {
  name: string;
  label: string;
  options: Choice[];
  current: Choice | null;
  value?: string;
  onChange?: (v: string) => void;
  defaultDeptCode?: string | null;
  disabledByNewProject?: boolean;
  newProjectPreviewName?: string;
  onProjectCreated?: (proj: QuickProjectCreated) => void;
}) {
  const [innerVal, setInnerVal] = useState(current?.id ?? "");
  const [newProjectSeed, setNewProjectSeed] = useState<string | null>(null);
  const [extraProjects, setExtraProjects] = useState<Choice[]>([]);
  const isControlled = value !== undefined;
  const currentVal = isControlled ? value : innerVal;

  const setVal = (v: string) => {
    if (!isControlled) setInnerVal(v);
    onChange?.(v);
  };

  const merged = useMemo(() => {
    const seen = new Set<string>();
    const out: Choice[] = [];
    for (const item of [...(current ? [current] : []), ...extraProjects, ...options]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    return out;
  }, [current, extraProjects, options]);

  if (disabledByNewProject) {
    return (
      <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
        <span>{label}</span>
        <input type="hidden" name={name} value="" />
        <div className="rounded-lg border border-dashed border-brand-300 bg-brand-50/50 px-3 py-2 text-xs text-brand-900">
          Otomatis ditautkan ke proyek baru{newProjectPreviewName.trim() ? `: "${newProjectPreviewName.trim()}"` : " yang diisi di atas"}.
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
      <span>
        {label} <span className="font-normal text-slate-500">(boleh kosong)</span>
      </span>
      <SearchableSelect
        name={name}
        ariaLabel={label}
        searchPlaceholder={`Cari ${label.toLowerCase()}…`}
        value={currentVal}
        onChange={setVal}
        options={[
          { value: "", label: "— Belum dihubungkan ke proyek —" },
          ...merged.map((o) => ({ value: o.id, label: o.label })),
        ]}
        footerAction={{
          label: (q) => (q ? `+ Tambah proyek "${q}"` : "+ Tambah proyek baru"),
          onClick: (q) => setNewProjectSeed(q),
        }}
        className={inputClass}
      />
      {newProjectSeed !== null && (
        <QuickNewProjectBox
          initialName={newProjectSeed}
          defaultDeptCode={defaultDeptCode}
          onCreated={(proj) => {
            const labelText = `${proj.number ? `${proj.number} · ` : ""}${proj.name}`;
            setExtraProjects((cur) =>
              cur.some((x) => x.id === proj.id) ? cur : [{ id: proj.id, label: labelText }, ...cur],
            );
            onProjectCreated?.(proj);
            setVal(proj.id);
            setNewProjectSeed(null);
          }}
          onCancel={() => setNewProjectSeed(null)}
        />
      )}
    </div>
  );
}

// Kolom isian untuk form ubah (dengan validasi & auto-rapikan menit >= 60 seperti LogForm).
function EditLogFields({
  today,
  employeeId,
  defaults,
  initialAttachments,
  choices,
  currentTask,
  currentProject,
  onUploadingChange,
  onValidationChange,
}: {
  today: string;
  employeeId: string;
  defaults: Defaults;
  initialAttachments?: ModuleAttachmentRow[];
  choices?: LogChoices;
  currentTask?: Choice | null;
  currentProject?: Choice | null;
  onUploadingChange?: (uploading: boolean) => void;
  onValidationChange?: (hasError: boolean) => void;
}) {
  const [logDate, setLogDate] = useState(defaults.log_date ?? today);
  const [hours, setHours] = useState(String(Math.floor(defaults.minutes / 60)));
  const [minutes, setMinutes] = useState(String(defaults.minutes % 60));
  const [kpiId, setKpiId] = useState<string>(defaults.kpi_item_id != null ? String(defaults.kpi_item_id) : "");
  const [kpiFromTask, setKpiFromTask] = useState(false);
  const [editTaskMode, setEditTaskMode] = useState<LogTaskMode>("");
  const [editNewProjectName, setEditNewProjectName] = useState("");
  const [attachments, setAttachments] = useState<AttachmentItem[]>(() =>
    initialAttachments ? moduleAttachmentsToFormItems(initialAttachments, employeeId) : [],
  );

  const parsedHours = Math.max(0, Math.floor(Number(hours) || 0));
  const parsedMins = Math.max(0, Math.floor(Number(minutes) || 0));
  const totalDurationMins = parsedHours * 60 + parsedMins;
  const dateError = logDate && logDate > today ? "Tanggal tidak boleh di masa depan." : "";
  const durationError =
    totalDurationMins > 1440
      ? "Durasi melebihi 24 jam dalam satu catatan."
      : totalDurationMins === 0
        ? "Isi durasi minimal 1 menit."
        : "";

  useEffect(() => {
    onValidationChange?.(Boolean(dateError || durationError));
  }, [dateError, durationError, onValidationChange]);

  const normalizeOverflowMinutes = () => {
    const m = Math.floor(Number(minutes) || 0);
    if (m >= 60) {
      const extraHours = Math.floor(m / 60);
      const remMins = m % 60;
      const nextHours = Math.max(0, Math.floor(Number(hours) || 0)) + extraHours;
      setHours(String(nextHours));
      setMinutes(remMins > 0 ? String(remMins) : "0");
    }
  };

  const handleTaskSelect = (task: LogTaskChoice | null) => {
    if (task?.kpi_item_id != null) {
      setKpiId(String(task.kpi_item_id));
      setKpiFromTask(true);
    } else if (kpiFromTask) {
      setKpiId("");
      setKpiFromTask(false);
    }
  };

  return (
    <>
      <div className="@container">
        <div className="grid grid-cols-1 gap-3 @md:grid-cols-[1fr_auto]">
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Tanggal
            <input
              type="date"
              name="log_date"
              value={logDate}
              onChange={(e) => setLogDate(e.target.value)}
              max={today}
              required
              className={inputClass}
            />
            {dateError && <span className="text-xs font-normal text-red-600">{dateError}</span>}
          </label>
          <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Durasi
            <div className="flex items-center gap-2">
              <input
                type="number"
                name="hours"
                min={0}
                max={24}
                step={1}
                inputMode="numeric"
                placeholder="0"
                aria-label="Jam"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                className={numberClass}
              />
              <span className="text-slate-500">jam</span>
              <input
                type="number"
                name="minutes"
                min={0}
                step={1}
                inputMode="numeric"
                placeholder="0"
                aria-label="Menit"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                onBlur={normalizeOverflowMinutes}
                className={numberClass}
              />
              <span className="text-slate-500">menit</span>
            </div>
            {durationError && <span className="text-xs font-normal text-red-600">{durationError}</span>}
          </div>
        </div>
      </div>

      <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
        Aktivitas
        <textarea
          name="activity"
          required
          rows={2}
          placeholder="Contoh: Rapat dengan BUMDES Amanah"
          defaultValue={defaults.activity}
          className={inputClass}
        />
      </label>

      {choices && (
        <>
          <SearchableTaskSelect
            options={choices.tasks}
            current={currentTask ?? null}
            controlledMode={editTaskMode}
            onChangeMode={setEditTaskMode}
            newProjectName={editNewProjectName}
            onChangeNewProjectName={setEditNewProjectName}
            activityText={defaults.activity}
            onSelect={handleTaskSelect}
          />
          {(choices.kpis.length > 0 || kpiId) && (
            <div className="rounded-xl border border-brand-300 bg-brand-50/70 p-3">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-brand-900">KPI Terkait</span>
                <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-semibold text-brand-800">
                  {kpiFromTask ? "Otomatis dari Tugas" : "Disarankan · Opsional"}
                </span>
              </div>
              <SearchableSelect
                name="kpi_item_id"
                ariaLabel="KPI Terkait"
                searchPlaceholder="Cari KPI…"
                value={kpiId}
                onChange={(val) => {
                  setKpiId(val);
                  setKpiFromTask(false);
                }}
                options={[
                  { value: "", label: "— Belum dihubungkan ke KPI —" },
                  ...(kpiId && !choices.kpis.some((k) => String(k.id) === kpiId)
                    ? [{ value: kpiId, label: "(KPI saat ini)" }]
                    : []),
                  ...groupKpiChoices(choices.kpis, choices.myDept).flatMap((g) =>
                    g.items.map((k) => ({
                      value: String(k.id),
                      label: kpiChoiceLabel(k),
                      group: g.isPrimary ? `KPI Departemen Anda (${g.dept})` : `KPI Departemen ${g.dept}`,
                    })),
                  ),
                ]}
                className={`${inputClass} border-brand-300 text-sm`}
              />
            </div>
          )}
          <LinkSelect
            name="project_id"
            label="Proyek"
            options={choices.projects}
            current={currentProject ?? null}
            defaultDeptCode={choices.myDept}
            disabledByNewProject={editTaskMode === LOG_TASK_MODE_NEW_PROJECT_TASK}
            newProjectPreviewName={editNewProjectName}
          />
        </>
      )}

      <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
        Bukti <span className="font-normal text-slate-500">(link atau keterangan teks, boleh kosong)</span>
        <input
          type="text"
          name="proof"
          placeholder="https://... atau keterangan singkat"
          defaultValue={defaults.proof ?? undefined}
          className={inputClass}
        />
      </label>

      <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
        <span>
          Lampiran file <span className="font-normal text-slate-500">(opsional · foto/PDF/Office/video ke Drive atau link)</span>
        </span>
        <input
          type="hidden"
          name="attachments_json"
          value={JSON.stringify(formItemsToModuleAttachments(attachments))}
        />
        <FileOrLinkInput
          compact
          items={attachments}
          onChange={setAttachments}
          onUploadingChange={onUploadingChange}
          uploadContext={{ module: "work_log", purpose: "proof", employeeId }}
        />
      </div>
    </>
  );
}

type LogDraftData = {
  logDate: string;
  hours: string;
  minutes: string;
  activity: string;
  proof: string;
  taskId: string;
  taskMode?: LogTaskMode;
  newTaskTitle?: string;
  newTaskStatus?: "done" | "on_going";
  newProjectName?: string;
  kpiId: string;
  projectId: string;
};

export default function LogForm({
  today,
  employeeId,
  choices,
  shortcuts: initialShortcuts = [],
  draftKey = "log-kerja-baru",
}: {
  today: string;
  employeeId: string;
  choices?: LogChoices;
  shortcuts?: ActivityShortcutItem[];
  draftKey?: string;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(addWorkLog, null);
  const { timer, start: startTimer, openFinish } = useWorkTimer();
  const [startingTimer, setStartingTimer] = useState(false);

  const [logDate, setLogDate] = useState(today);
  const [hours, setHours] = useState("");
  const [minutes, setMinutes] = useState("");
  const [activity, setActivity] = useState("");
  const [proof, setProof] = useState("");
  const [taskId, setTaskId] = useState("");
  const [taskMode, setTaskMode] = useState<LogTaskMode>("");
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskStatus, setNewTaskStatus] = useState<"done" | "on_going">("done");
  const [newProjectName, setNewProjectName] = useState("");
  const [kpiId, setKpiId] = useState("");
  const [kpiFromTask, setKpiFromTask] = useState(false);
  const [projectId, setProjectId] = useState("");
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);

  const [shortcuts, setShortcuts] = useState<ActivityShortcutItem[]>(initialShortcuts);
  const [pinMsg, setPinMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pinBusy, startPinTransition] = useTransition();
  const lastHandledStateRef = useRef<FormState>(null);

  useEffect(() => {
    setShortcuts(initialShortcuts);
  }, [initialShortcuts]);

  useEffect(() => {
    if (!pinMsg) return;
    const t = window.setTimeout(() => setPinMsg(null), 3500);
    return () => window.clearTimeout(t);
  }, [pinMsg]);

  const draftValue = useMemo<LogDraftData>(
    () => ({
      logDate,
      hours,
      minutes,
      activity,
      proof,
      taskId,
      taskMode,
      newTaskTitle,
      newTaskStatus,
      newProjectName,
      kpiId,
      projectId,
    }),
    [logDate, hours, minutes, activity, proof, taskId, taskMode, newTaskTitle, newTaskStatus, newProjectName, kpiId, projectId],
  );
  const draft = useFormDraft<LogDraftData>({
    employeeId,
    formKey: draftKey,
    value: draftValue,
    hasContent: (d) =>
      Boolean(
        d.activity.trim() ||
          d.hours.trim() ||
          d.minutes.trim() ||
          d.proof.trim() ||
          d.taskId ||
          d.taskMode ||
          d.newTaskTitle?.trim() ||
          d.newProjectName?.trim() ||
          d.kpiId ||
          d.projectId,
      ),
    onRestore: (d) => {
      if (d.logDate && d.logDate <= today) setLogDate(d.logDate);
      setHours(d.hours ?? "");
      setMinutes(d.minutes ?? "");
      setActivity(d.activity ?? "");
      setProof(d.proof ?? "");
      setTaskId(d.taskId ?? "");
      setTaskMode(d.taskMode ?? "");
      setNewTaskTitle(d.newTaskTitle ?? "");
      setNewTaskStatus(d.newTaskStatus === "on_going" ? "on_going" : "done");
      setNewProjectName(d.newProjectName ?? "");
      setKpiId(d.kpiId ?? "");
      setProjectId(d.projectId ?? "");
    },
  });

  // Kosongkan aktivitas, durasi, bukti, dan draf setelah tersimpan; tanggal dibiarkan.
  useEffect(() => {
    if (state?.ok && state !== lastHandledStateRef.current) {
      lastHandledStateRef.current = state;
      setHours("");
      setMinutes("");
      setActivity("");
      setProof("");
      setTaskId("");
      setTaskMode("");
      setNewTaskTitle("");
      setNewTaskStatus("done");
      setNewProjectName("");
      setKpiId("");
      setKpiFromTask(false);
      setProjectId("");
      setAttachments([]);
      setResetSignal((n) => n + 1);
      draft.clear();
    }
  }, [state, draft]);

  const handleTaskSelect = (task: LogTaskChoice | null) => {
    if (task?.kpi_item_id != null) {
      setKpiId(String(task.kpi_item_id));
      setKpiFromTask(true);
    } else if (kpiFromTask) {
      setKpiId("");
      setKpiFromTask(false);
    }
  };

  const applyShortcut = (item: ActivityShortcutItem) => {
    setActivity(item.activity);
    if (item.minutes && item.minutes > 0) {
      setHours(String(Math.floor(item.minutes / 60)));
      setMinutes(String(item.minutes % 60));
    }
    setTaskMode("");
    setNewTaskTitle("");
    setNewProjectName("");
    setTaskId(item.task_id ?? "");
    setProjectId(item.project_id ?? "");
    setKpiId(item.kpi_item_id != null ? String(item.kpi_item_id) : "");
    setKpiFromTask(false);
  };

  const handleTogglePin = (item: ActivityShortcutItem) => {
    const prevShortcuts = shortcuts;
    const nextPinned = item.source !== "pinned";
    // Optimistic UI: ubah status bintang langsung di layar, kembalikan otomatis jika server gagal.
    setShortcuts((curr) => {
      const updated = curr.map((s) =>
        s.key === item.key
          ? { ...s, source: (nextPinned ? "pinned" : "recent") as ActivityShortcutItem["source"] }
          : s,
      );
      return [
        ...updated.filter((s) => s.source === "pinned"),
        ...updated.filter((s) => s.source !== "pinned"),
      ];
    });
    startPinTransition(async () => {
      const res = await togglePinActivityShortcut({
        pinnedId: item.pinnedId,
        activity: item.activity,
        defaultMinutes: item.minutes,
        taskId: item.task_id,
        projectId: item.project_id,
        kpiItemId: item.kpi_item_id,
      });
      if (!res.ok) {
        setShortcuts(prevShortcuts);
        return setPinMsg({ ok: false, text: res.message });
      }
      setShortcuts(res.shortcuts);
      setPinMsg({ ok: true, text: res.message });
    });
  };

  const handlePinCurrent = () => {
    if (!activity.trim()) return;
    const totalMins = (Number(hours) || 0) * 60 + (Number(minutes) || 0);
    startPinTransition(async () => {
      const res = await togglePinActivityShortcut({
        pinnedId: null,
        activity: activity.trim(),
        defaultMinutes: totalMins > 0 ? totalMins : null,
        taskId: taskId || null,
        projectId: projectId || null,
        kpiItemId: kpiId ? Number(kpiId) : null,
      });
      if (!res.ok) return setPinMsg({ ok: false, text: res.message });
      setShortcuts(res.shortcuts);
      setPinMsg({ ok: true, text: res.message });
    });
  };

  const handleStartTimer = async () => {
    setStartingTimer(true);
    try {
      await startTimer({
        activity: activity.trim(),
        taskId: taskId || null,
        projectId: projectId || null,
        kpiItemId: kpiId ? Number(kpiId) : null,
      });
    } finally {
      setStartingTimer(false);
    }
  };

  // Validasi langsung (Inline Validation) & rapikan menit >= 60 otomatis (Postel's Law).
  const parsedHours = Number(hours) || 0;
  const parsedMinutes = Number(minutes) || 0;
  const totalDurationMins = parsedHours * 60 + parsedMinutes;
  const dateError = logDate && logDate > today ? "Tanggal tidak boleh melebihi hari ini." : "";
  const durationError =
    parsedHours < 0 || parsedMinutes < 0
      ? "Jam dan menit tidak boleh negatif."
      : totalDurationMins > 1440
        ? "Total durasi maksimal 24 jam (1.440 menit) per log."
        : (hours.trim() !== "" || minutes.trim() !== "") && totalDurationMins === 0
          ? "Isi durasi minimal 1 menit."
          : "";

  const normalizeOverflowMinutes = () => {
    const m = Math.floor(Number(minutes) || 0);
    if (m >= 60) {
      const extraHours = Math.floor(m / 60);
      const remMins = m % 60;
      const nextHours = Math.max(0, Math.floor(Number(hours) || 0)) + extraHours;
      setHours(String(nextHours));
      setMinutes(remMins > 0 ? String(remMins) : "0");
    }
  };

  return (
    <form action={formAction} className="flex flex-col gap-3">
      {/* Bar Kontrol Timer Cepat */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50/70 px-3 py-2">
        {timer ? (
          <>
            <span className="text-xs font-medium text-brand-900">
              Timer sedang {timer.running_since ? "berjalan" : "dijeda"} di bilah atas layar.
            </span>
            <button
              type="button"
              onClick={openFinish}
              className="rounded-lg bg-brand-700 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-800"
            >
              Selesai &amp; Simpan
            </button>
          </>
        ) : (
          <>
            <span className="text-xs text-slate-700">
              Sedang mulai kerja? Hitung durasi otomatis (sinkron laptop &amp; HP).
            </span>
            <button
              type="button"
              onClick={handleStartTimer}
              disabled={startingTimer}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              <span aria-hidden>▶</span>
              {startingTimer ? "Memulai..." : "Mulai Timer"}
            </button>
          </>
        )}
      </div>

      {/* Strip Pintasan Aktivitas Rutin (Favorit Pin + 5-6 Aktivitas Terbaru) */}
      {shortcuts.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">
              Isi cepat <span className="font-normal text-slate-400">(klik untuk isi · ★ favoritkan)</span>
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {shortcuts.map((item) => {
              const pinned = item.source === "pinned";
              return (
                <div
                  key={item.key}
                  className={`inline-flex max-w-full items-center overflow-hidden rounded-full border text-xs transition-colors ${
                    pinned
                      ? "border-amber-300 bg-amber-50/90 text-amber-950"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-300 hover:bg-brand-50/50"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => applyShortcut(item)}
                    title={`Isi cepat: ${item.activity}${item.task_label ? ` (${item.task_label})` : ""}`}
                    className="flex min-w-0 items-center gap-1.5 px-2.5 py-1 text-left"
                  >
                    <span className="max-w-[180px] truncate font-medium sm:max-w-[230px]">{item.activity}</span>
                    {item.minutes != null && item.minutes > 0 && (
                      <span className="shrink-0 text-[10px] text-slate-500">{formatDuration(item.minutes)}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTogglePin(item)}
                    disabled={pinBusy}
                    aria-label={pinned ? `Lepas favorit ${item.activity}` : `Sematkan ${item.activity} ke favorit`}
                    title={pinned ? "Lepas dari favorit" : "Sematkan ke favorit agar selalu di atas"}
                    className={`border-l px-2 py-1 text-xs leading-none transition-colors disabled:opacity-50 ${
                      pinned
                        ? "border-amber-200 text-amber-600 hover:bg-amber-100"
                        : "border-slate-200 text-slate-400 hover:bg-white hover:text-amber-600"
                    }`}
                  >
                    {pinned ? "★" : "☆"}
                  </button>
                </div>
              );
            })}
          </div>
          {pinMsg && (
            <p className={`text-xs ${pinMsg.ok ? "text-brand-700" : "text-red-600"}`}>{pinMsg.text}</p>
          )}
        </div>
      )}

      <DraftBanner
        compact
        savedAt={draft.restoredAt}
        onDiscard={() =>
          draft.discard(() => {
            setLogDate(today);
            setHours("");
            setMinutes("");
            setActivity("");
            setProof("");
            setTaskId("");
            setTaskMode("");
            setNewTaskTitle("");
            setNewTaskStatus("done");
            setNewProjectName("");
            setKpiId("");
            setKpiFromTask(false);
            setProjectId("");
            setResetSignal((n) => n + 1);
          })
        }
      />

      {/* @container: susunan mengikuti lebar kotak form, bukan lebar layar. */}
      <div className="@container">
        <div className="grid grid-cols-1 gap-3 @md:grid-cols-[1fr_auto]">
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Tanggal
            <input
              type="date"
              name="log_date"
              value={logDate}
              onChange={(e) => setLogDate(e.target.value)}
              max={today}
              required
              aria-invalid={Boolean(dateError)}
              className={`${inputClass} ${dateError ? "border-red-400 focus:border-red-500 focus:ring-red-500/20" : ""}`}
            />
            {dateError && <span className="text-xs font-normal text-red-700">{dateError}</span>}
          </label>
          <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Durasi
            <div className="flex items-center gap-2">
              <input
                type="number"
                name="hours"
                min={0}
                max={24}
                step={1}
                inputMode="numeric"
                placeholder="0"
                aria-label="Jam"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                aria-invalid={Boolean(durationError)}
                className={`${numberClass} ${durationError ? "border-red-400 focus:border-red-500 focus:ring-red-500/20" : ""}`}
              />
              <span className="text-slate-500">jam</span>
              <input
                type="number"
                name="minutes"
                min={0}
                max={1440}
                step={1}
                inputMode="numeric"
                placeholder="0"
                aria-label="Menit"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                onBlur={normalizeOverflowMinutes}
                aria-invalid={Boolean(durationError)}
                className={`${numberClass} ${durationError ? "border-red-400 focus:border-red-500 focus:ring-red-500/20" : ""}`}
              />
              <span className="text-slate-500">menit</span>
            </div>
            {durationError ? (
              <span className="text-xs font-normal text-red-700">{durationError}</span>
            ) : parsedMinutes >= 60 ? (
              <span className="text-xs font-normal text-brand-700">
                {formatDuration(totalDurationMins)}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={`log-activity-${draftKey}`}>Aktivitas</label>
          {activity.trim().length > 0 && (
            <button
              type="button"
              onClick={handlePinCurrent}
              disabled={pinBusy}
              className="text-xs font-semibold text-amber-700 hover:underline disabled:opacity-50"
            >
              ☆ Sematkan jadi favorit
            </button>
          )}
        </div>
        <textarea
          id={`log-activity-${draftKey}`}
          name="activity"
          required
          rows={2}
          placeholder="Contoh: Rapat dengan BUMDES Amanah"
          value={activity}
          onChange={(e) => setActivity(e.target.value)}
          className={inputClass}
        />
      </div>

      {choices && (
        <>
          <SearchableTaskSelect
            options={choices.tasks}
            current={null}
            controlledValue={taskId}
            onChangeValue={setTaskId}
            controlledMode={taskMode}
            onChangeMode={setTaskMode}
            activityText={activity}
            newTaskTitle={newTaskTitle}
            onChangeNewTaskTitle={setNewTaskTitle}
            newTaskStatus={newTaskStatus}
            onChangeNewTaskStatus={setNewTaskStatus}
            newProjectName={newProjectName}
            onChangeNewProjectName={setNewProjectName}
            resetSignal={resetSignal}
            onSelect={handleTaskSelect}
          />
          {(choices.kpis.length > 0 || kpiId) && (
            <div className="rounded-xl border border-brand-300 bg-brand-50/70 p-3">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-brand-900">KPI Terkait</span>
                <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-semibold text-brand-800">
                  {kpiFromTask ? "Otomatis dari Tugas" : "Disarankan · Opsional"}
                </span>
              </div>
              <SearchableSelect
                name="kpi_item_id"
                ariaLabel="KPI Terkait"
                searchPlaceholder="Cari KPI…"
                value={kpiId}
                onChange={(val) => {
                  setKpiId(val);
                  setKpiFromTask(false);
                }}
                options={[
                  { value: "", label: "— Belum dihubungkan ke KPI —" },
                  ...(kpiId && !choices.kpis.some((k) => String(k.id) === kpiId)
                    ? [{ value: kpiId, label: "(KPI saat ini)" }]
                    : []),
                  ...groupKpiChoices(choices.kpis, choices.myDept).flatMap((g) =>
                    g.items.map((k) => ({
                      value: String(k.id),
                      label: kpiChoiceLabel(k),
                      group: g.isPrimary ? `KPI Departemen Anda (${g.dept})` : `KPI Departemen ${g.dept}`,
                    })),
                  ),
                ]}
                className={`${inputClass} border-brand-300 text-sm`}
              />
              <p className="mt-1 text-[11px] text-brand-800/90">
                Bila memilih Tugas yang sudah punya KPI, pilihan ini terisi otomatis. Anda juga bisa memilih KPI langsung.
              </p>
            </div>
          )}
          <LinkSelect
            name="project_id"
            label="Proyek"
            options={choices.projects}
            current={null}
            value={projectId}
            onChange={setProjectId}
            defaultDeptCode={choices.myDept}
            disabledByNewProject={taskMode === LOG_TASK_MODE_NEW_PROJECT_TASK}
            newProjectPreviewName={newProjectName}
          />
        </>
      )}

      <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
        Bukti <span className="font-normal text-slate-500">(link atau keterangan teks, boleh kosong)</span>
        <input
          type="text"
          name="proof"
          placeholder="https://... atau keterangan singkat"
          value={proof}
          onChange={(e) => setProof(e.target.value)}
          className={inputClass}
        />
      </label>

      <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
        <span>
          Lampiran file <span className="font-normal text-slate-500">(opsional · foto/PDF/Office/video ke Drive atau link)</span>
        </span>
        <input
          type="hidden"
          name="attachments_json"
          value={JSON.stringify(formItemsToModuleAttachments(attachments))}
        />
        <FileOrLinkInput
          compact
          items={attachments}
          onChange={setAttachments}
          onUploadingChange={setUploading}
          uploadContext={{ module: "work_log", purpose: "proof", employeeId }}
        />
      </div>

      {state && (
        <p
          className={`anim-pop-in rounded-lg px-3 py-2 text-sm ${
            state.ok ? "bg-brand-50 text-brand-800" : "bg-red-50 text-red-700"
          }`}
        >
          {state.message}
        </p>
      )}

      <button
        type="submit"
        disabled={pending || uploading || Boolean(dateError || durationError)}
        className="rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
      >
        {pending ? "Menyimpan..." : uploading ? "Menunggu unggahan..." : "Simpan log"}
      </button>
    </form>
  );
}

export function EditLogForm({
  id,
  today,
  employeeId,
  defaults,
  initialAttachments,
  choices,
  currentTask,
  currentProject,
  adminMode,
  onDone,
  onSaved,
}: {
  id: string;
  today: string;
  employeeId: string;
  defaults: Defaults;
  initialAttachments?: ModuleAttachmentRow[];
  choices?: LogChoices;
  currentTask?: Choice | null;
  currentProject?: Choice | null;
  adminMode: boolean; // koreksi admin: wajib alasan dan tercatat di audit_log
  onDone: () => void;
  onSaved?: () => void;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    adminMode ? adminUpdateWorkLog : updateWorkLog,
    null,
  );
  const [uploading, setUploading] = useState(false);
  const [hasValidationError, setHasValidationError] = useState(false);

  useEffect(() => {
    if (state?.ok) {
      onSaved?.();
      onDone();
    }
  }, [state, onDone, onSaved]);

  return (
    <form action={formAction} className="anim-page-in flex flex-col gap-3">
      <input type="hidden" name="id" value={id} />
      <EditLogFields
        today={today}
        employeeId={employeeId}
        defaults={defaults}
        initialAttachments={initialAttachments}
        // Koreksi admin tidak mengubah tautan (hanya tanggal, aktivitas, durasi, bukti).
        choices={adminMode ? undefined : choices}
        currentTask={currentTask}
        currentProject={currentProject}
        onUploadingChange={setUploading}
        onValidationChange={setHasValidationError}
      />

      {adminMode && (
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Alasan koreksi <span className="font-normal text-slate-500">(wajib, tercatat di riwayat)</span>
          <textarea name="reason" required rows={2} className={inputClass} />
        </label>
      )}

      {state && !state.ok && <p className="anim-pop-in rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.message}</p>}

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pending || uploading || hasValidationError}
          className="flex-1 rounded-lg bg-brand-700 px-4 py-2.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
        >
          {pending ? "Menyimpan..." : uploading ? "Menunggu unggahan..." : "Simpan perubahan"}
        </button>
        <button
          type="button"
          onClick={onDone}
          disabled={pending}
          className="rounded-lg border border-slate-300 px-4 py-2.5 font-medium text-slate-700 hover:bg-slate-100"
        >
          Batal
        </button>
      </div>
    </form>
  );
}

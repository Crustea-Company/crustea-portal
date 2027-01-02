// Bagian halaman yang bisa dibuka-tutup (klik judulnya). Ringkasan tetap terlihat saat tertutup.
export default function CollapsibleSection({
  title,
  summary,
  defaultOpen = true,
  children,
}: {
  title: string;
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details open={defaultOpen} className="group/csec">
      <summary className="mb-3 flex cursor-pointer select-none list-none items-start gap-2 rounded-lg py-0.5 hover:text-brand-800 [&::-webkit-details-marker]:hidden">
        <svg
          viewBox="0 0 24 24"
          className="mt-1 h-4 w-4 shrink-0 -rotate-90 text-slate-500 transition-transform duration-200 group-open/csec:rotate-0"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
          aria-hidden
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
          <span className="font-semibold text-slate-900">{title}</span>
          {summary && <span className="text-xs text-slate-500">{summary}</span>}
        </div>
        <span className="shrink-0 pt-0.5 text-xs font-medium text-brand-700 group-open/csec:hidden">Buka</span>
        <span className="hidden shrink-0 pt-0.5 text-xs font-medium text-slate-500 group-open/csec:inline">Tutup</span>
      </summary>
      {children}
    </details>
  );
}

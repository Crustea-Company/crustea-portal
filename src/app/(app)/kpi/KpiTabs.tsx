import Link from "next/link";

/** Navigasi terpadu antara halaman KPI Departemen dan Target Kuartal. */
export default function KpiTabs({ active }: { active: "kpi" | "target" }) {
  return (
    <nav
      aria-label="Menu Monitoring KPI"
      className="inline-flex w-full rounded-xl bg-slate-100 p-1 sm:w-auto"
    >
      <Link
        href="/kpi"
        aria-current={active === "kpi" ? "page" : undefined}
        className={`flex-1 rounded-lg px-4 py-2 text-center text-sm font-semibold transition-all sm:flex-initial ${
          active === "kpi"
            ? "bg-white text-brand-900 shadow-xs"
            : "text-slate-600 hover:text-slate-900"
        }`}
      >
        KPI departemen
      </Link>
      <Link
        href="/kpi/target"
        aria-current={active === "target" ? "page" : undefined}
        className={`flex-1 rounded-lg px-4 py-2 text-center text-sm font-semibold transition-all sm:flex-initial ${
          active === "target"
            ? "bg-white text-brand-900 shadow-xs"
            : "text-slate-600 hover:text-slate-900"
        }`}
      >
        Target kuartal
      </Link>
    </nav>
  );
}

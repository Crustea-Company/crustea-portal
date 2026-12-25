import PageSkeleton from "@/components/PageSkeleton";

export default function KpiLoading() {
  return <PageSkeleton label="Memuat KPI" maxWidth="max-w-5xl" stats={3} rows={5} />;
}

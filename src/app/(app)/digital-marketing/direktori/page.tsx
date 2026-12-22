import type { Metadata } from "next";
import { getCurrentEmployee } from "@/lib/auth";
import { canManageDm, type DmCommunity, type DmInfluencer } from "@/lib/digital-marketing";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import DirectoryView from "./DirectoryView";

export const metadata: Metadata = { title: "Influencer & Komunitas - Digital Marketing - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function DmDirectoryPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const tab = sp.tab === "komunitas" ? "komunitas" : "influencer";
  const q = typeof sp.q === "string" ? sp.q : "";

  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();

  const [infRes, commRes] = await Promise.all([
    fetchAll<DmInfluencer>(() =>
      supabase
        .from("dm_influencers")
        .select("id, name, platform, niche, followers, ratecard, profile_url, insight, status, notes, created_at, updated_at")
        .order("name"),
    ),
    fetchAll<DmCommunity>(() =>
      supabase
        .from("dm_communities")
        .select("id, name, platform, focus, status, group_url, notes, created_at, updated_at")
        .order("name"),
    ),
  ]);

  const migrationMissing = Boolean(
    (infRes.error &&
      (infRes.error.message.includes("dm_influencers") ||
        infRes.error.message.includes("does not exist") ||
        infRes.error.message.includes("schema cache"))) ||
      (commRes.error &&
        (commRes.error.message.includes("dm_communities") ||
          commRes.error.message.includes("does not exist"))),
  );

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 pb-16">
      {migrationMissing && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">Direktori Influencer &amp; Komunitas belum aktif di database</p>
          <p className="mt-1 text-xs text-amber-900">
            Jalankan file migrasi <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">migrations/115_digital_marketing.sql</code>{" "}
            di Supabase SQL Editor terlebih dahulu.
          </p>
        </div>
      )}

      <DirectoryView
        influencers={migrationMissing ? [] : infRes.data}
        communities={migrationMissing ? [] : commRes.data}
        canManage={canManageDm(me)}
        initialTab={tab}
        initialQuery={q}
      />
    </main>
  );
}

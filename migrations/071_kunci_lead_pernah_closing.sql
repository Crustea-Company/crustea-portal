-- 071: Produk/unit/nilai/kode referral lead tetap terkunci setelah pernah closing (audit S-15).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah: prepare_sales_lead (023) mengunci produk, unit, nilai, dan kode referral hanya bila tahap SAAT INI
-- Closing atau sesudahnya. Lead yang sudah closing (Sales Order terbit, F&A dikabari untuk invoice) boleh
-- ditandai Gagal (belum lunas), lalu manajer "Buka lagi" ke tahap Lead: kuncinya hilang, nilai bisa diubah
-- lalu di-closing ulang.
--
-- Perbaikan: trigger penjaga terpisah trg_sales_lead_closed_lock (BEFORE UPDATE, security invoker, hanya
-- aplikasi/API): bila lead pernah closing (closed_on terisi; kolom ini tidak dikosongkan saat Gagal/Buka lagi),
-- items, product_code, units, value, referral_code dikembalikan ke nilai lama. Sama dengan kunci di
-- prepare_sales_lead, jadi ringkasan produk tetap cocok dengan baris produknya.
-- Aturan yang sama di aplikasi: isLeadLocked (src/lib/sales.ts).
-- Fungsi alur (change_lead_stage, security definer) tidak terpengaruh.

create or replace function guard_closed_lead_items() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and old.closed_on is not null then
    new.items := old.items;
    new.product_code := old.product_code;
    new.units := old.units;
    new.value := old.value;
    new.referral_code := old.referral_code;
  end if;
  return new;
end $$;

drop trigger if exists trg_sales_lead_closed_lock on sales_leads;
create trigger trg_sales_lead_closed_lock
  before update on sales_leads
  for each row execute function guard_closed_lead_items();

-- Pemeriksaan (hanya membaca): lead yang pernah closing tetapi saat ini sebelum Closing (dibuka lagi) atau Gagal.
select l.number as nomor, l.customer, l.stage as tahap, l.so_number as no_so, l.closed_on as tanggal_closing, l.value as nilai
  from sales_leads l
 where l.closed_on is not null
   and (l.stage = 'lost' or lead_stage_rank(l.stage) < lead_stage_rank('won'))
 order by l.closed_on desc;

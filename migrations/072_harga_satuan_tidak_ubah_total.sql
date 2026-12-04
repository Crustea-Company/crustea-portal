-- 072: Total transaksi proyek tidak berubah karena pembulatan harga satuan (audit S-20).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah: penjualan dari mutasi stok "Terjual" (7 toples, total Rp250.000) menyimpan harga satuan dibulatkan
-- ke rupiah (Rp35.714), lalu prepare_project_transaction menghitung ulang total = 7 x 35.714 = Rp249.998.
--
-- Perbaikan: prepare_project_transaction = salinan 031 dengan satu perubahan [072]: total yang dikirim
-- dipertahankan bila harga satuan = total / jumlah dibulatkan 2 desimal (harga satuan memang turunan dari
-- total). Selain itu total tetap dihitung jumlah x harga satuan seperti sebelumnya.
-- Aplikasi mengirim harga satuan 2 desimal (unitPriceOf di src/lib/project-ledger.ts).
-- Data lama tidak diubah. Akhir file = transaksi yang totalnya mungkin terpotong pembulatan (hanya membaca).

create or replace function prepare_project_transaction() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_line project_budget_lines;
begin
  if new.qty is not null and new.unit_price is not null
     and (new.amount is null or new.qty = 0
          or round(new.amount::numeric / new.qty, 2) is distinct from new.unit_price) then   -- [072]
    new.amount := round(new.qty * new.unit_price)::bigint;
  end if;
  if new.budget_line_id is not null then
    select * into v_line from project_budget_lines where id = new.budget_line_id;
    if not found or v_line.project_id <> new.project_id then
      raise exception 'Pos anggaran bukan milik proyek ini.';
    end if;
  end if;
  new.category := trim(new.category);
  new.description := trim(new.description);
  new.uom := nullif(trim(coalesce(new.uom, '')), '');
  new.pond := nullif(trim(coalesce(new.pond, '')), '');
  new.proof := nullif(trim(coalesce(new.proof, '')), '');
  new.note := nullif(trim(coalesce(new.note, '')), '');
  if tg_op = 'UPDATE' then
    new.project_id := old.project_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_by := me();
    new.updated_at := now();
  else
    new.created_by := coalesce(me(), new.created_by);
    new.created_at := now();
    new.updated_at := now();
  end if;
  return new;
end $$;

-- Pemeriksaan (hanya membaca): transaksi dari penjualan stok yang totalnya tidak bulat ribuan karena pembulatan
-- harga satuan (mis. 249.998). Cek dengan catatan penjualan aslinya; ubah total di Jurnal bila perlu.
select p.number as proyek, t.tx_date as tanggal, t.description as uraian, t.qty as jumlah,
       t.unit_price as harga_satuan, t.amount as total
  from project_transactions t
  join aqua_projects p on p.id = t.project_id
 where t.qty is not null and t.unit_price is not null
   and t.amount % 100 <> 0
   and exists (select 1 from project_stock_moves m where m.transaction_id = t.id)
 order by t.tx_date desc;

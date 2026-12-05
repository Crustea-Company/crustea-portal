-- 081: Barang pengadaan bisa dicatat langsung ke stok PROYEK (audit I-13).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data lama.
-- Jalankan SETELAH 080.
--
-- Masalah: saat mencatat penerimaan pengadaan (record_procurement_receipt, migrasi 034), tujuannya hanya stok
-- perusahaan, aset baru, atau jasa. Bahan untuk proyek (mis. pakan, bahan baku Krasty Food) harus diketik ulang
-- sebagai "Bahan masuk" di Dashboard realisasi > Stok.
--
-- Perbaikan:
-- 1. project_stock_moves.request_id (sumber pengadaan; hanya diisi fungsi, dijaga guard_procurement_links 034).
-- 2. record_procurement_receipt (= 034 + [081]): baris tujuan "project_stock":
--      {"target":"project_stock","item_id":"<project_stock_items.id>","qty":<jumlah PR>,"stock_qty":<jumlah dlm satuan stok>}
--    Hanya bahan baku (kind material) proyek yang belum Batal; dicatat sebagai mutasi "Bahan masuk" (in) di stok
--    proyek dengan tanggal terima + referensi nomor PR/PO. qty dihitung ke total PR (sama dengan tujuan lain);
--    stock_qty = jumlah di satuan stok proyek (mis. 10 sak = 250 kg; kosong = sama dengan qty).
--    Riwayat proyek mencatat "Stok: ..." dan PIC proyek dikabari.

-- ---------- 1. Kolom ----------
alter table project_stock_moves add column if not exists request_id uuid references requests on delete set null;
create index if not exists project_stock_moves_request_idx on project_stock_moves (request_id) where request_id is not null;

drop trigger if exists trg_project_stock_move_request_guard on project_stock_moves;
create trigger trg_project_stock_move_request_guard
  before insert or update on project_stock_moves
  for each row execute function guard_procurement_links();

-- ---------- 2. Pencatatan penerimaan (salinan 034 + bagian [081]) ----------
create or replace function record_procurement_receipt(p_id uuid, p_lines jsonb, p_received_on date default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me     uuid := me();
  v_req    requests;
  v_today  date := (now() at time zone 'Asia/Jakarta')::date;
  v_date   date := coalesce(p_received_on, (now() at time zone 'Asia/Jakarta')::date);
  v_need   int;
  v_total  int := 0;
  v_line   jsonb;
  v_target text;
  v_qty    int;
  v_item   stock_items;
  v_name   text;
  v_cat    text;
  v_value  bigint;
  v_loc    text;
  v_ref    text;
  v_sum    jsonb := '[]';
  v_text   text := '';
  v_label  text;
  v_assets int := 0;
  v_pitem  project_stock_items;   -- [081]
  v_proj   aqua_projects;         -- [081]
  v_sqty   numeric;               -- [081]
begin
  if v_me is null or not (is_techops() or is_request_reviewer()) then
    raise exception 'Hanya TechOps / Finance yang mencatat barang pengadaan.';
  end if;
  select * into v_req from requests where id = p_id for update;
  if not found or v_req.kind <> 'procurement' then raise exception 'Pengadaan tidak ditemukan.'; end if;
  if v_req.status not in ('received', 'payment_approved', 'paid') then
    raise exception 'Barang baru bisa dicatat setelah diterima (GRN/BAST).';
  end if;
  if v_req.received_items is not null then raise exception 'Barang pengadaan ini sudah dicatat.'; end if;
  if v_date > v_today then raise exception 'Tanggal terima tidak boleh di masa depan.'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Isi minimal satu baris pencatatan.';
  end if;
  if jsonb_array_length(p_lines) > 20 then raise exception 'Maksimal 20 baris.'; end if;

  v_need := coalesce((v_req.data->>'quantity')::int, 0);
  v_ref := v_req.number || coalesce(' · ' || nullif(v_req.data->>'po_number', ''), '');

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_target := v_line->>'target';
    begin
      v_qty := (v_line->>'qty')::int;
    exception when others then v_qty := null;
    end;
    if v_qty is null or v_qty <= 0 then raise exception 'Jumlah tiap baris harus angka bulat lebih dari 0.'; end if;
    v_total := v_total + v_qty;

    if v_target = 'stock' then
      begin
        select * into v_item from stock_items where id = (v_line->>'item_id')::uuid and is_active;
      exception when others then v_item := null;
      end;
      if v_item.id is null then raise exception 'Pilih barang stok untuk setiap baris "Masuk stok".'; end if;
      insert into stock_moves (item_id, kind, qty, moved_on, reference, note, actor, request_id)
      values (v_item.id, 'in', v_qty, v_date, v_ref, 'Penerimaan pengadaan: ' || v_req.title, v_me, p_id);
      v_label := v_item.code || ' ' || v_item.name;

    elsif v_target = 'project_stock' then
      -- [081] Bahan baku proyek: mutasi "Bahan masuk" di stok proyek.
      v_pitem := null;
      begin
        select * into v_pitem from project_stock_items where id = (v_line->>'item_id')::uuid;
      exception when others then v_pitem := null;
      end;
      if v_pitem.id is null then raise exception 'Pilih bahan stok proyek untuk setiap baris "Stok proyek".'; end if;
      if v_pitem.kind <> 'material' then
        raise exception 'Barang pengadaan hanya masuk ke bahan baku proyek (bukan produk jadi).';
      end if;
      select * into v_proj from aqua_projects where id = v_pitem.project_id;
      if v_proj.stage = 'cancelled' then raise exception 'Proyek % sudah batal.', v_proj.number; end if;
      begin
        v_sqty := coalesce(nullif(v_line->>'stock_qty', '')::numeric, v_qty);
      exception when others then v_sqty := null;
      end;
      if v_sqty is null or v_sqty <= 0 or v_sqty > 99999999999 then
        raise exception 'Jumlah masuk stok proyek harus lebih dari 0.';
      end if;
      v_sqty := round(v_sqty, 3);
      insert into project_stock_moves (project_id, item_id, move_date, kind, qty, reference, note, request_id)
      values (v_proj.id, v_pitem.id, v_date, 'in', v_sqty, v_ref, 'Penerimaan pengadaan: ' || v_req.title, p_id);
      v_label := v_proj.number || ' ' || v_pitem.name || coalesce(' ' || nullif(v_pitem.size, ''), '')
                 || ' (' || trim(trailing '.' from trim(trailing '0' from v_sqty::text)) || ' ' || v_pitem.unit || ')';
      insert into aqua_project_events (project_id, actor, action, note)
      values (v_proj.id, v_me, 'ledger', 'Stok: bahan masuk "' || v_pitem.name || '" dari pengadaan ' || v_req.number);
      perform notify_people(array[v_proj.pic_id], 'aqua',
        v_proj.number || ' · Bahan dari ' || v_req.number || ' masuk stok proyek: ' || v_pitem.name,
        '/projects/dashboard?proyek=' || v_proj.id || '&bagian=stok');

    elsif v_target = 'asset' then
      v_name := nullif(trim(coalesce(v_line->>'name', '')), '');
      v_cat := coalesce(v_line->>'category', 'other');
      v_loc := nullif(trim(coalesce(v_line->>'location', '')), '');
      begin
        v_value := nullif(v_line->>'value_each', '')::bigint;
      exception when others then
        raise exception 'Nilai per unit aset tidak valid.';
      end;
      if v_name is null then raise exception 'Nama aset wajib diisi.'; end if;
      if v_cat not in ('ebii', 'smart_energy', 'aerator', 'solar', 'tools', 'other') then
        raise exception 'Kategori aset tidak dikenal.';
      end if;
      if v_value is not null and v_value < 0 then raise exception 'Nilai per unit aset tidak valid.'; end if;
      if v_assets + v_qty > 50 then raise exception 'Maksimal 50 aset sekali catat.'; end if;
      for i in 1..v_qty loop
        insert into assets (name, category, received_on, location, value, reference, notes, request_id, created_by)
        values (v_name, v_cat, v_date, v_loc, v_value, v_ref, 'Dari pengadaan ' || v_req.number, p_id, v_me);
      end loop;
      v_assets := v_assets + v_qty;
      v_label := v_name;

    elsif v_target = 'none' then
      v_label := 'Jasa / habis pakai';
    else
      raise exception 'Tujuan pencatatan tidak dikenal.';
    end if;

    v_sum := v_sum || jsonb_build_object('target', v_target, 'qty', v_qty, 'label', v_label);
    v_text := v_text || case when v_text = '' then '' else '; ' end ||
              case v_target when 'stock' then 'Masuk stok ' when 'asset' then 'Aset baru '
                            when 'project_stock' then 'Stok proyek ' else '' end ||
              v_label || ' ×' || v_qty;
  end loop;

  if v_need > 0 and v_total <> v_need then
    raise exception 'Total yang dicatat (%) harus sama dengan jumlah di PR (%).', v_total, v_need;
  end if;

  update requests
     set received_items = jsonb_build_object('at', now(), 'by', v_me, 'received_on', v_date, 'lines', v_sum)
   where id = p_id;
  insert into request_events (request_id, actor, action, note)
  values (p_id, v_me, 'note', 'Barang dicatat: ' || v_text);
end $$;

revoke execute on function record_procurement_receipt(uuid, jsonb, date) from public, anon;
grant execute on function record_procurement_receipt(uuid, jsonb, date) to authenticated;

-- ---------- Pemeriksaan (hanya membaca) ----------
-- Bahan baku proyek yang bisa dipilih sebagai tujuan penerimaan pengadaan.
select p.number as proyek, i.name, i.size, i.unit
from project_stock_items i
join aqua_projects p on p.id = i.project_id
where i.kind = 'material' and p.stage <> 'cancelled'
order by p.number, i.sort;

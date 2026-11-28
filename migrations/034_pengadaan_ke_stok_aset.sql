-- 034: Sambungan Pengadaan -> Stok / Aset.
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Tidak menghapus dan tidak mengubah data lama; hanya menambah kolom, fungsi, dan pengaman.
--
-- Setelah barang pengadaan diterima (status Diterima / Approval bayar / Dibayar), TechOps atau Finance mencatat
-- ke mana barangnya: masuk stok (barang stok yang ada), jadi aset baru (status Diterima, F&A diberi notifikasi
-- registrasi), atau jasa/habis pakai (tidak dicatat). Jumlah boleh dibagi, totalnya harus sama dengan jumlah PR.
-- Tahap "Selesai" pengadaan baru bisa dipilih setelah pencatatan ini.

-- ---------- A. Kolom penghubung ----------
alter table stock_moves add column if not exists request_id uuid references requests;
alter table assets      add column if not exists request_id uuid references requests;
create index if not exists stock_moves_request_idx on stock_moves (request_id) where request_id is not null;
create index if not exists assets_request_idx on assets (request_id) where request_id is not null;

-- Ringkasan pencatatan di pengajuan: {"at", "by", "lines": [{"target", "qty", "label"}]}.
alter table requests add column if not exists received_items jsonb;

-- Kolom penghubung hanya diisi lewat record_procurement_receipt (bukan langsung dari aplikasi).
create function guard_procurement_links() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_table_name = 'requests' then
      if new.received_items is distinct from old.received_items then
        raise exception 'Pencatatan barang hanya lewat tombol "Catat ke Stok / Aset".';
      end if;
    elsif tg_op = 'INSERT' then
      new.request_id := null;
    elsif new.request_id is distinct from old.request_id then
      raise exception 'Sumber pengadaan tidak bisa diubah.';
    end if;
  end if;
  return new;
end $$;

create trigger trg_request_received_items_guard
before update on requests
for each row execute function guard_procurement_links();

create trigger trg_stock_move_request_guard
before insert on stock_moves
for each row execute function guard_procurement_links();

create trigger trg_asset_request_guard
before insert or update on assets
for each row execute function guard_procurement_links();

-- Pengadaan tidak bisa "Selesai" sebelum barangnya dicatat.
create function require_procurement_receipt() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.kind = 'procurement' and new.status = 'completed' and old.status <> 'completed'
     and new.received_items is null then
    raise exception 'Catat dulu barang ke Stok / Aset (atau pilih Jasa / habis pakai) sebelum menandai selesai.';
  end if;
  return new;
end $$;

create trigger trg_request_require_receipt
before update on requests
for each row execute function require_procurement_receipt();

-- ---------- B. Fungsi pencatatan ----------
-- p_lines: [{"target":"stock","item_id":"…","qty":5},
--           {"target":"asset","name":"…","category":"aerator","qty":3,"value_each":2150000,"location":"…"},
--           {"target":"none","qty":1}]
create function record_procurement_receipt(p_id uuid, p_lines jsonb, p_received_on date default null)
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
              case v_target when 'stock' then 'Masuk stok ' when 'asset' then 'Aset baru ' else '' end ||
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

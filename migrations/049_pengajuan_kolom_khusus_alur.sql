-- 049: Nomor surat tugas, nomor PO, "barang diterima", dan tanda lunas komisi hanya bisa diisi alur pengajuan
--      (temuan audit P-4, 4 Des 2026).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak menghapus atau mengubah data lama.
-- Aman dijalankan baik migrasi 034 (kolom received_items) sudah maupun belum dijalankan.
--
-- Masalah: saat membuat draf lewat API, pemohon bisa mengisi sendiri:
--   - st_number (nomor surat tugas) atau data.po_number dengan isi palsu, mis. "ST-2026-abc".
--     Penomoran berikutnya mengambil angka terbesar dari nomor yang ada; isi bukan angka membuat
--     "Terbitkan surat tugas" / "Terbitkan PO" error untuk SEMUA pengajuan sampai akhir tahun.
--   - received_items (barang diterima), sehingga pengadaan bisa "Selesai" tanpa barangnya pernah
--     dicatat ke stok/aset, dan tombol "Catat ke Stok / Aset" menolak karena dianggap sudah dicatat.
--   - data.sales_paid (klaim komisi), sehingga halaman menampilkan "Sudah dikonfirmasi F&A" padahal belum.
--   data.po_number dan data.sales_paid* juga bisa diubah saat draf / perlu perbaikan.
--
-- Perbaikan (hanya untuk permintaan dari aplikasi/API; fungsi alur dan SQL Editor tidak terpengaruh):
--   1. prepare_request (saat draf dibuat): kosongkan st_number, received_items, dan buang
--      data.po_number, data.sales_paid, data.sales_paid_by, data.sales_paid_at.
--   2. guard_request_update (saat draf/perbaikan diubah): isi data tersebut dikembalikan ke nilai lama
--      (st_number sudah dijaga sejak migrasi 009, received_items sejak 034).
--   3. Pemeriksaan di akhir: menampilkan pengajuan yang SUDAH terlanjur berisi nomor/isian tanpa alurnya.
--      Hasil yang diharapkan: "No rows returned". Kalau ada baris, kirim tangkapan layarnya ke Claude.

-- Isi data yang hanya boleh ditulis fungsi alur (change_request_status).
create or replace function request_flow_only_keys() returns text[]
language sql immutable as $$
  select array['po_number', 'sales_paid', 'sales_paid_by', 'sales_paid_at']
$$;

-- Sama dengan versi 015, ditambah langkah 1 di atas.
create or replace function prepare_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_prefix text := case new.kind
    when 'reimburse' then 'RB' when 'payment' then 'PP' when 'procurement' then 'PR'
    when 'travel' then 'PD' when 'commission' then 'KK' when 'aqua_plan' then 'RA' end;
  v_year text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY');
  v_next int;
begin
  perform pg_advisory_xact_lock(hashtext('request-number:' || v_prefix || v_year));
  select coalesce(max(split_part(number, '-', 3)::int), 0) + 1 into v_next
    from requests where number like v_prefix || '-' || v_year || '-%';
  new.number := v_prefix || '-' || v_year || '-' || lpad(v_next::text, 4, '0');
  select dept_code into new.dept_code from employees where id = new.requester_id;
  new.status_since := now();
  new.submitted_at := null;
  new.paid_on := null;
  new.created_at := now();
  new.updated_at := now();

  -- Fungsi ini "security definer" (current_user = pemilik), jadi asal permintaan dibaca dari peran di token
  -- login: authenticated/anon = aplikasi/API. SQL Editor (tanpa token) dan kunci server tidak terpengaruh.
  if coalesce(auth.jwt() ->> 'role', '') in ('authenticated', 'anon') then
    new.st_number := null;
    new.data := coalesce(new.data, '{}'::jsonb) - request_flow_only_keys();
    if to_jsonb(new) ? 'received_items' then   -- kolom dari migrasi 034
      new := jsonb_populate_record(new, '{"received_items": null}'::jsonb);
    end if;
  end if;
  return new;
end $$;

-- Sama dengan versi 009, ditambah langkah 2 di atas.
create or replace function guard_request_update() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    if (new.kind, new.number, new.requester_id, new.dept_code, new.status, new.status_since,
        new.submitted_at, new.paid_on, new.created_at, new.st_number)
       is distinct from
       (old.kind, old.number, old.requester_id, old.dept_code, old.status, old.status_since,
        old.submitted_at, old.paid_on, old.created_at, old.st_number) then
      raise exception 'Kolom ini hanya bisa diubah lewat alur pengajuan.';
    end if;
    -- Form mengirim isi data utuh; isi khusus alur selalu dikembalikan ke nilai lama (ada atau tidak ada).
    new.data := (coalesce(new.data, '{}'::jsonb) - request_flow_only_keys())
             || coalesce((select jsonb_object_agg(k, old.data -> k)
                            from unnest(request_flow_only_keys()) k
                           where old.data ? k), '{}'::jsonb);
  end if;
  new.updated_at := now();
  return new;
end $$;

-- ---------- Pemeriksaan data yang sudah ada (hanya membaca) ----------
select r.number as pengajuan, r.status, x.masalah
  from requests r
  cross join lateral (
    select 'Nomor surat tugas ' || r.st_number || ' tanpa penerbitan surat tugas' as masalah
     where r.st_number is not null
       and not exists (select 1 from request_events e where e.request_id = r.id and e.to_status = 'st_issued')
    union all
    select 'Nomor PO ' || (r.data->>'po_number') || ' tanpa penerbitan PO'
     where r.data ? 'po_number'
       and not exists (select 1 from request_events e where e.request_id = r.id and e.to_status = 'po_issued')
    union all
    select 'Tanda lunas komisi tanpa diterima F&A'
     where r.data ? 'sales_paid'
       and not exists (select 1 from request_events e where e.request_id = r.id and e.to_status in ('approved', 'ceo_review'))
    union all
    select 'Barang diterima terisi tanpa pencatatan Stok / Aset'
     where jsonb_typeof(to_jsonb(r) -> 'received_items') = 'object'
       and not exists (select 1 from request_events e
                        where e.request_id = r.id and e.action = 'note' and e.note like 'Barang dicatat:%')
  ) x
 order by r.created_at;

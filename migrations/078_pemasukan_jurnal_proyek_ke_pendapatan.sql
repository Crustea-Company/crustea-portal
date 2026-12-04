-- 078: Pemasukan di jurnal proyek otomatis menjadi pendapatan (target kuartal) (audit I-2).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data lama.
-- Jalankan SETELAH 077.
--
-- Masalah: pemasukan yang dicatat di jurnal proyek (mis. penjualan Krasty Food, juga yang dibuat mutasi stok Terjual)
-- tidak dibaca target kuartal. F&A harus mengetik ulang sebagai pendapatan, atau realisasi target kurang. Sebaliknya,
-- "Catat dana masuk" di halaman proyek menulis pendapatan tetapi tidak masuk jurnal proyek.
--
-- Perbaikan (satu sumber = jurnal proyek):
-- 1. project_transactions.revenue_sync: baris jurnal BARU = true. Baris lama = false (tidak disalin, supaya tidak dobel
--    dengan pendapatan yang mungkin sudah diketik F&A). Pemeriksaan di akhir file + cara menyalakannya per proyek.
-- 2. revenues.project_tx_id: pendapatan "cermin" satu baris jurnal (unik).
-- 3. Trigger trg_project_transaction_revenue (security definer): baris jurnal jenis Pemasukan (income) dengan
--    revenue_sync, proyek selain Aquagrowth (modal/panen Aquagrowth tidak ke target, keputusan 4 Des 2026), membuat /
--    mengubah / menghapus pendapatan cerminnya. Status pendapatan:
--      - jurnal Belum lunas -> Belum lunas;
--      - jurnal Lunas dicatat F&A/admin/CEO (atau SQL Editor) -> Lunas;
--      - jurnal Lunas dari mutasi stok Terjual (project_stock_moves.transaction_id, mis. Krasty Food) -> Lunas
--        (keputusan Athar 5 Des 2026; trigger trg_project_stock_sold_revenue menandainya setelah mutasi tersimpan);
--      - jurnal Lunas lain dicatat orang lain (tim AQ, PIC) -> Belum lunas sampai F&A menandai Lunas di halaman Target
--        (aturan lama: realisasi target hanya dari yang dicatat F&A/admin/CEO). Bila nominal/tanggalnya diubah
--        orang lain lagi, kembali Belum lunas.
--    Alokasi (sumber target) dipilih F&A di halaman Target; "Catat dana masuk" mengisinya dari pilihan form.
-- 4. Trigger trg_revenue_project_tx_guard (security invoker, hanya aplikasi/API): pendapatan cermin hanya boleh
--    diubah alokasi & statusnya; nilai/tanggal/keterangan diubah di jurnal proyek, hapus di jurnal proyek.
-- 5. record_aqua_income (= 077 + [078]): proyek selain Aquagrowth menulis satu baris jurnal Pemasukan (kategori
--    "Dana masuk", Lunas); pendapatan dibuat oleh trigger (bukan lagi langsung).
-- 6. log_revenue_project_change (= 074 + [078]): perubahan pendapatan cermin dari trigger jurnal tidak dicatat dua
--    kali di riwayat proyek (jurnal sudah mencatat "Jurnal: ...").

alter table project_transactions add column if not exists revenue_sync boolean not null default false;
alter table project_transactions alter column revenue_sync set default true;

alter table revenues add column if not exists project_tx_id uuid;   -- tanpa FK: trigger jurnal yang menghapus cerminnya
create unique index if not exists revenues_project_tx_id_key on revenues (project_tx_id) where project_tx_id is not null;

-- ---------- 3. Jurnal -> pendapatan ----------
create or replace function sync_project_income_revenue() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_p       aqua_projects;
  v_rev     revenues;
  v_trusted boolean;
  v_status  text;
  v_desc    text;
begin
  if tg_op = 'DELETE' then
    delete from revenues where project_tx_id = old.id;
    return null;
  end if;

  select * into v_p from aqua_projects where id = new.project_id;
  select * into v_rev from revenues where project_tx_id = new.id;

  if not (new.kind = 'income' and new.revenue_sync and v_p.id is not null and v_p.type <> 'aquagrowth') then
    if v_rev.id is not null then delete from revenues where id = v_rev.id; end if;
    return null;
  end if;

  v_trusted := coalesce(auth.jwt() ->> 'role', '') not in ('authenticated', 'anon') or can_record_revenue()
               or exists (select 1 from project_stock_moves m where m.transaction_id = new.id and m.kind = 'sold');
  v_desc := concat_ws(' · ', v_p.number, new.description);

  if v_rev.id is null then
    insert into revenues (revenue_date, amount, allocation, status, description, aqua_project_id, project_tx_id)
    values (new.tx_date, new.amount, nullif(current_setting('crustea.revenue_allocation', true), ''),
            case when new.status = 'paid' and v_trusted then 'paid' else 'unpaid' end,
            v_desc, new.project_id, new.id);
  else
    v_status := case
      when new.status <> 'paid' then 'unpaid'
      when v_trusted then 'paid'
      when (new.amount, new.tx_date) is distinct from (v_rev.amount, v_rev.revenue_date) then 'unpaid'
      else v_rev.status
    end;
    update revenues
       set revenue_date = new.tx_date, amount = new.amount, description = v_desc, status = v_status
     where id = v_rev.id
       and (revenue_date, amount, description, status) is distinct from (new.tx_date, new.amount, v_desc, v_status);
  end if;
  return null;
end $$;

drop trigger if exists trg_project_transaction_revenue on project_transactions;
create trigger trg_project_transaction_revenue
  after insert or update or delete on project_transactions
  for each row execute function sync_project_income_revenue();

-- Mutasi stok Terjual: baris jurnalnya dibuat lebih dulu (pendapatan masih Belum lunas), lalu mutasinya. Setelah
-- mutasi tersimpan, pendapatan cerminnya ditandai Lunas bila jurnalnya Lunas.
create or replace function mark_stock_sale_revenue_paid() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'sold' and new.transaction_id is not null then
    update revenues r set status = 'paid'
      from project_transactions t
     where r.project_tx_id = new.transaction_id and t.id = new.transaction_id
       and t.status = 'paid' and r.status <> 'paid';
  end if;
  return null;
end $$;

drop trigger if exists trg_project_stock_sold_revenue on project_stock_moves;
create trigger trg_project_stock_sold_revenue
  after insert or update of transaction_id, kind on project_stock_moves
  for each row execute function mark_stock_sale_revenue_paid();

-- ---------- 4. Pengaman pendapatan cermin (security invoker: current_user = peran pemanggil) ----------
create or replace function guard_project_income_revenue() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'INSERT' then
    new.project_tx_id := null;   -- tautan jurnal hanya dibuat trigger
    return new;
  end if;
  if old.project_tx_id is null then
    if tg_op = 'UPDATE' then new.project_tx_id := null; return new; end if;
    return old;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Pendapatan ini berasal dari jurnal proyek. Hapus baris pemasukannya di jurnal proyek.'
      using errcode = '42501';
  end if;
  if (new.revenue_date, new.amount, new.description, new.aqua_project_id, new.project_tx_id)
     is distinct from (old.revenue_date, old.amount, old.description, old.aqua_project_id, old.project_tx_id) then
    raise exception 'Pendapatan ini berasal dari jurnal proyek. Ubah tanggal/nilai/keterangan di jurnal proyek; di sini hanya alokasi dan status.'
      using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_revenue_project_tx_guard on revenues;
create trigger trg_revenue_project_tx_guard
  before insert or update or delete on revenues
  for each row execute function guard_project_income_revenue();

-- ---------- 5. Catat dana masuk ----------
create or replace function record_aqua_income(p_id uuid, p_date date, p_amount bigint, p_allocation text, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_p     aqua_projects;
  v_alloc text := nullif(trim(coalesce(p_allocation, '')), '');
  v_note  text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not can_record_revenue() then raise exception 'Dana masuk dicatat oleh F&A, admin, atau CEO.'; end if;
  select * into v_p from aqua_projects where id = p_id;
  if not found then raise exception 'Proyek tidak ditemukan.'; end if;
  if simple_stages(v_p.type) is not null then
    if v_p.stage not in ('execution', 'reporting', 'completed') then
      raise exception 'Dana masuk proyek ini dicatat mulai tahap Eksekusi & monitoring.';
    end if;
  elsif aqua_stage_rank(v_p.stage) is null or aqua_stage_rank(v_p.stage) < aqua_stage_rank('signed') then
    raise exception 'Dana masuk dicatat setelah kontrak ditandatangani.';
  end if;
  if p_date is null or p_date > (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Tanggal dana masuk belum diisi atau di masa depan.';
  end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Nominal harus lebih dari 0.'; end if;

  -- [077] Aquagrowth: modal investor -> jurnal proyek saja (bukan pendapatan, tidak ke target).
  if v_p.type = 'aquagrowth' then
    insert into project_transactions (project_id, tx_date, kind, category, description, amount, status)
    values (p_id, p_date, 'capital_in', 'Modal investor', coalesce(v_note, 'Modal investor'), p_amount, 'paid');
    perform notify_people(array[v_p.pic_id], 'aqua', v_p.number || ' · Modal investor masuk: ' || v_p.name, '/projects/' || p_id);
    return;
  end if;

  -- [078] Jenis lain: satu baris jurnal Pemasukan; pendapatan (dengan alokasi pilihan form) dibuat trigger jurnal.
  perform set_config('crustea.revenue_allocation', coalesce(v_alloc, ''), true);
  insert into project_transactions (project_id, tx_date, kind, category, description, amount, status, revenue_sync)
  values (p_id, p_date, 'income', 'Dana masuk', coalesce(v_note, 'Dana masuk'), p_amount, 'paid', true);
  perform set_config('crustea.revenue_allocation', '', true);
  perform notify_people(array[v_p.pic_id], 'aqua', v_p.number || ' · Dana masuk tercatat: ' || v_p.name, '/projects/' || p_id);
end $$;

-- ---------- 6. Riwayat proyek saat pendapatan diubah (salinan 074 + [078]) ----------
create or replace function log_revenue_project_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_p    aqua_projects;
  v_desc text;
  v_rp   text;
begin
  if pg_trigger_depth() > 1 then return null; end if;   -- [078] diubah trigger jurnal: jurnal sudah mencatat
  if tg_op = 'UPDATE' and (new.amount, new.revenue_date, new.allocation, new.status, new.aqua_project_id)
     is not distinct from (old.amount, old.revenue_date, old.allocation, old.status, old.aqua_project_id) then
    return null;
  end if;

  -- Proyek lama: diubah atau dilepas/dihapus.
  if old.aqua_project_id is not null then
    select * into v_p from aqua_projects where id = old.aqua_project_id;
    if found then
      if tg_op = 'DELETE' or new.aqua_project_id is distinct from old.aqua_project_id then
        v_desc := 'Dana masuk ' || to_char(old.revenue_date, 'DD-MM-YYYY') || ' Rp' || old.amount
                  || case when tg_op = 'DELETE' then ' dihapus' else ' dilepas dari proyek' end
                  || ' (halaman Target)';
        insert into aqua_project_events (project_id, actor, action, note, amount)
        values (v_p.id, me(), 'income', v_desc, -old.amount);
      else
        v_rp := case when new.amount <> old.amount then ' · Rp' || old.amount || ' → Rp' || new.amount else '' end;
        v_desc := 'Dana masuk diubah (halaman Target): ' || to_char(old.revenue_date, 'DD-MM-YYYY')
                  || case when new.revenue_date <> old.revenue_date then ' → ' || to_char(new.revenue_date, 'DD-MM-YYYY') else '' end
                  || v_rp
                  || case when new.allocation is distinct from old.allocation
                          then ' · alokasi ' || coalesce(old.allocation, '-') || ' → ' || coalesce(new.allocation, '-') else '' end
                  || case when new.status <> old.status then ' · status ' || old.status || ' → ' || new.status else '' end;
        insert into aqua_project_events (project_id, actor, action, note, amount)
        values (v_p.id, me(), 'income', v_desc, new.amount - old.amount);
      end if;
      perform notify_people(array[v_p.pic_id], 'aqua',
        v_p.number || ' · Dana masuk diubah di halaman Target: ' || v_p.name, '/projects/' || v_p.id);
    end if;
  end if;

  -- Proyek baru: ditautkan ke proyek lain.
  if tg_op = 'UPDATE' and new.aqua_project_id is not null and new.aqua_project_id is distinct from old.aqua_project_id then
    select * into v_p from aqua_projects where id = new.aqua_project_id;
    if found then
      insert into aqua_project_events (project_id, actor, action, note, amount)
      values (v_p.id, me(), 'income',
              'Dana masuk ' || to_char(new.revenue_date, 'DD-MM-YYYY') || ' Rp' || new.amount || ' ditautkan (halaman Target)',
              new.amount);
    end if;
  end if;

  return null;
end $$;

-- ---------- Pemeriksaan (hanya membaca) ----------
-- Proyek (selain Aquagrowth) yang punya pemasukan LAMA di jurnal (belum tersambung ke target), dibandingkan dengan
-- pendapatan yang sudah tercatat untuk proyek itu. Bila pemasukan jurnal belum pernah diketik ulang sebagai
-- pendapatan (mis. Krasty Food), sambungkan proyek itu dengan menjalankan (ganti PL-xxx):
--   update project_transactions set revenue_sync = true
--    where kind = 'income' and not revenue_sync
--      and project_id = (select id from aqua_projects where number = 'PL-xxx');
-- (dari SQL Editor pendapatannya langsung Lunas bila jurnalnya Lunas; alokasi dipilih di halaman Target).
select p.number, p.name,
       count(t.id)                                                         as pemasukan_jurnal_lama,
       sum(t.amount) filter (where t.status = 'paid')                      as lunas_di_jurnal,
       (select coalesce(sum(r.amount), 0) from revenues r where r.aqua_project_id = p.id) as pendapatan_tercatat
from aqua_projects p
join project_transactions t on t.project_id = p.id and t.kind = 'income' and not t.revenue_sync
where p.type <> 'aquagrowth'
group by p.id, p.number, p.name
order by p.number;

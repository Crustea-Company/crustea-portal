-- 099: Dana modal investor Aquagrowth masuk ke realisasi Target Kuartal & KPI (keputusan Athar, 17 Des 2026).
-- Jalankan SEKALI di Supabase SQL Editor SETELAH 098. Aman dijalankan ulang.
--
-- Perubahan dari migrasi 077/078:
--   1. Trigger sync_project_income_revenue: baris jurnal `capital_in` (Modal investor) pada proyek `aquagrowth`
--      yang memiliki `revenue_sync = true` otomatis dibuatkan / diperbarui / dihapus baris cerminnya di tabel `revenues`
--      dengan alokasi bawaan 'Aquagrowth' (bisa diubah F&A kapan saja di /kpi/target).
--   2. RPC record_aqua_income: saat mencatat dana masuk di proyek Aquagrowth, otomatis menyalakan `revenue_sync = true`
--      dengan alokasi pilihan form (default 'Aquagrowth'), sehingga masuk jurnal proyek sekaligus target kuartal.
--   3. Baris jurnal lama yang sudah memiliki `revenue_sync = false` TIDAK diubah otomatis agar tidak dobel dengan
--      pendapatan manual yang sudah terlanjur dicatat di /kpi/target.

-- ---------- 1. Trigger jurnal proyek -> revenues ----------
create or replace function sync_project_income_revenue() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_p           aqua_projects;
  v_rev         revenues;
  v_trusted     boolean;
  v_status      text;
  v_desc        text;
  v_should_sync boolean;
  v_alloc       text;
begin
  if tg_op = 'DELETE' then
    delete from revenues where project_tx_id = old.id;
    return null;
  end if;

  select * into v_p from aqua_projects where id = new.project_id;
  select * into v_rev from revenues where project_tx_id = new.id;

  v_should_sync := v_p.id is not null and new.revenue_sync and (
    (v_p.type = 'aquagrowth' and new.kind = 'capital_in')
    or (v_p.type <> 'aquagrowth' and new.kind = 'income')
  );

  if not v_should_sync then
    if v_rev.id is not null then delete from revenues where id = v_rev.id; end if;
    return null;
  end if;

  v_trusted := coalesce(auth.jwt() ->> 'role', '') not in ('authenticated', 'anon') or can_record_revenue()
               or exists (select 1 from project_stock_moves m where m.transaction_id = new.id and m.kind = 'sold');
  v_desc := concat_ws(' · ', v_p.number, new.description);
  v_alloc := nullif(current_setting('crustea.revenue_allocation', true), '');
  if v_alloc is null and v_p.type = 'aquagrowth' then
    v_alloc := 'Aquagrowth';
  end if;

  if v_rev.id is null then
    insert into revenues (revenue_date, amount, allocation, status, description, aqua_project_id, project_tx_id)
    values (new.tx_date, new.amount, v_alloc,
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

-- ---------- 2. Catat dana masuk proyek ----------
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

  -- [099] Aquagrowth: modal investor -> masuk jurnal proyek (capital_in) sekaligus otomatis ke tabel revenues (target KPI).
  if v_p.type = 'aquagrowth' then
    perform set_config('crustea.revenue_allocation', coalesce(v_alloc, 'Aquagrowth'), true);
    insert into project_transactions (project_id, tx_date, kind, category, description, amount, status, revenue_sync)
    values (p_id, p_date, 'capital_in', 'Modal investor', coalesce(v_note, 'Modal investor'), p_amount, 'paid', true);
    perform set_config('crustea.revenue_allocation', '', true);
    perform notify_people(array[v_p.pic_id], 'aqua', v_p.number || ' · Modal investor masuk: ' || v_p.name, '/projects/' || p_id);
    return;
  end if;

  -- Jenis lain: satu baris jurnal Pemasukan; pendapatan (dengan alokasi pilihan form) dibuat trigger jurnal.
  perform set_config('crustea.revenue_allocation', coalesce(v_alloc, ''), true);
  insert into project_transactions (project_id, tx_date, kind, category, description, amount, status, revenue_sync)
  values (p_id, p_date, 'income', 'Dana masuk', coalesce(v_note, 'Dana masuk'), p_amount, 'paid', true);
  perform set_config('crustea.revenue_allocation', '', true);
  perform notify_people(array[v_p.pic_id], 'aqua', v_p.number || ' · Dana masuk tercatat: ' || v_p.name, '/projects/' || p_id);
end $$;

-- ---------- Pemeriksaan (hanya membaca): cek modal investor di jurnal vs pendapatan Aquagrowth ----------
select
  p.number,
  p.name,
  (select coalesce(sum(t.amount), 0) from project_transactions t where t.project_id = p.id and t.kind = 'capital_in' and t.status = 'paid') as modal_di_jurnal,
  (select coalesce(sum(r.amount), 0) from revenues r where r.aqua_project_id = p.id and r.status = 'paid') as pendapatan_tertaut_proyek
from aqua_projects p
where p.type = 'aquagrowth'
order by p.number;

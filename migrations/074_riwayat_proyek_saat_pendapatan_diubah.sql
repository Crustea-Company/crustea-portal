-- 074: Dana masuk proyek yang diubah/dihapus di halaman Target tercatat di riwayat proyek (audit S-24).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah: dana masuk proyek dicatat lewat record_aqua_income: satu baris revenues (aqua_project_id terisi) dan
-- satu baris riwayat proyek (aqua_project_events action 'income'). Baris revenues itu juga bisa diubah atau
-- dihapus F&A/admin/CEO di /kpi/target. Riwayat proyek tidak ikut tercatat, sehingga jumlah dana masuk di
-- halaman proyek berubah tanpa jejak.
--
-- Perbaikan: trigger trg_revenue_project_log (AFTER UPDATE / DELETE di revenues, security definer): bila baris
-- bertaut proyek (lama atau baru) diubah nominal/tanggal/alokasi/status/proyeknya, atau dihapus, riwayat proyek
-- mendapat baris action 'income' (pelaku, data lama -> baru) dan PIC proyek diberi tahu.
-- Pencatatan baru tetap lewat record_aqua_income (tidak dicatat dua kali: trigger tidak berjalan saat INSERT).

create or replace function log_revenue_project_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_p    aqua_projects;
  v_desc text;
  v_rp   text;
begin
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

drop trigger if exists trg_revenue_project_log on revenues;
create trigger trg_revenue_project_log
  after update or delete on revenues
  for each row execute function log_revenue_project_change();

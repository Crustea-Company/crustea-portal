-- Migrasi 107: Fitur @Mention Rekan Kerja di 5 Ruang Komentar
-- Jalankan file ini di Supabase -> SQL Editor setelah ditinjau oleh Athar.
--
-- Tujuan:
-- 1. Menambahkan jenis notifikasi `'mention'` ke tabel `notifications` (tampil di Lonceng
--    Portal dan otomatis ikut terkirim ke Push Notifikasi HP/Komputer, patuh jam tenang).
-- 2. Menambahkan fungsi RPC `notify_comment_mentions(...)` untuk mengirim notifikasi
--    `@Mention` secara aman ke penerima aktif, mencegah duplikasi dengan notifikasi komentar
--    tugas bawaan, dan meneruskan info ringkas ke grup WA divisi penerima KHUSUS modul
--    non-privat (Tugas, Proyek, Penjualan, Komunitas — TIDAK PERNAH untuk Pengajuan privat).

-- ---------- 1. Notifikasi: tambah jenis 'mention' ----------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'reminder', 'delegation', 'deadline', 'request', 'sla', 'sales', 'asset',
    'aqua', 'feedback', 'comment', 'program', 'delivery', 'event', 'leave', 'mention'
  ));

-- ---------- 2. RPC: Kirim Notifikasi @Mention (Lonceng + Push HP + WA Divisi non-privat) ----------
create or replace function public.notify_comment_mentions(
  p_recipient_ids uuid[],
  p_module        text,
  p_record_title  text,
  p_link          text,
  p_snippet       text default null,
  p_is_private    boolean default false,
  p_task_id       uuid default null
) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me          uuid := public.me();
  v_actor_name  text;
  v_mod_label   text;
  v_wa_mod      text;
  v_clean_title text;
  v_notif_title text;
  v_rec_ids     uuid[];
  v_count       integer := 0;
  v_dept_row    record;
  v_has_wa      boolean;
begin
  if v_me is null then
    raise exception 'Sesi login tidak ditemukan.';
  end if;
  if p_link is null or left(p_link, 1) <> '/' or left(p_link, 2) = '//' then
    raise exception 'Alamat tautan notifikasi tidak valid.';
  end if;
  if p_module not in ('tugas', 'pengajuan', 'proyek', 'penjualan', 'komunitas') then
    raise exception 'Modul mention tidak dikenali.';
  end if;

  select full_name into v_actor_name
    from public.employees
   where id = v_me and is_active;
  if v_actor_name is null then
    raise exception 'Akun karyawan tidak aktif.';
  end if;

  -- Saring penerima: hanya karyawan aktif, unik, bukan diri sendiri, maks. 15 orang per komentar.
  select coalesce(array_agg(id), '{}')
    into v_rec_ids
    from (
      select distinct e.id
        from unnest(coalesce(p_recipient_ids, '{}')) as r(rid)
        join public.employees e on e.id = r.rid
       where e.is_active
         and e.id <> v_me
       limit 15
    ) s;

  v_count := coalesce(array_length(v_rec_ids, 1), 0);
  if v_count = 0 then
    return 0;
  end if;

  v_mod_label := case p_module
    when 'tugas'      then 'Tugas'
    when 'pengajuan'  then 'Pengajuan'
    when 'proyek'     then 'Proyek'
    when 'penjualan'  then 'Penjualan'
    when 'komunitas'  then 'Komunitas'
    else p_module
  end;

  v_clean_title := left(btrim(coalesce(p_record_title, '')), 120);
  v_notif_title := v_actor_name || ' menyebut Anda di ' || v_mod_label ||
                   case when v_clean_title <> '' then ': ' || v_clean_title else '' end;

  -- Anti-dobel khusus Tugas: hapus notifikasi 'comment' yg baru saja dibuat trigger beberapa detik lalu
  -- untuk penerima yang sama agar PIC yang di-@mention hanya mendapat 1 notifikasi yang lebih spesifik.
  if p_module = 'tugas' and p_task_id is not null then
    delete from public.notifications
     where kind = 'comment'
       and task_id = p_task_id
       and actor_id = v_me
       and employee_id = any(v_rec_ids)
       and created_at >= now() - interval '15 seconds';
  end if;

  -- 1. Kirim ke Lonceng Portal (otomatis ikut dikirim ke Push Notifikasi HP oleh /api/cron/notifikasi).
  insert into public.notifications (employee_id, kind, title, link, task_id, actor_id)
  select rid, 'mention', v_notif_title, p_link, p_task_id, v_me
    from unnest(v_rec_ids) as rid;

  -- 2. Kirim ringkasan ke Grup WA divisi orang yang disebut — HANYA untuk modul non-privat!
  -- Pengajuan privat tidak pernah masuk grup WA.
  if not coalesce(p_is_private, false) and p_module <> 'pengajuan' then
    v_has_wa := to_regprocedure('public.wa_enqueue(text[],text,text,text,uuid,bigint,text,text)') is not null;
    if v_has_wa then
      v_wa_mod := case when p_module = 'komunitas' then 'masukan' else p_module end;
      for v_dept_row in
        select e.dept_code,
               string_agg(split_part(e.full_name, ' ', 1), ', ' order by e.full_name) as names
          from public.employees e
         where e.id = any(v_rec_ids)
           and e.dept_code is not null
         group by e.dept_code
      loop
        perform public.wa_enqueue(
          array[v_dept_row.dept_code],
          v_wa_mod,
          'note',
          'Menyebut ' || v_dept_row.names || ' di ' || v_mod_label ||
            case when v_clean_title <> '' then ': ' || v_clean_title else '' end,
          v_me,
          null,
          left(btrim(coalesce(p_snippet, '')), 160),
          p_link
        );
      end loop;
    end if;
  end if;

  return v_count;
end
$$;
revoke execute on function public.notify_comment_mentions(uuid[], text, text, text, text, boolean, uuid) from public, anon;
grant execute on function public.notify_comment_mentions(uuid[], text, text, text, text, boolean, uuid) to authenticated;

-- Pemeriksaan ringan setelah migrasi dijalankan (harus mengembalikan 1 baris fungsi notify_comment_mentions)
select proname, prosecdef
from pg_proc
where pronamespace = 'public'::regnamespace
  and proname = 'notify_comment_mentions';

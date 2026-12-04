-- 077: Dana masuk Aquagrowth = modal investor, dicatat satu kali di jurnal proyek (audit D-1).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah: dana masuk proyek tercatat di tiga tempat: daftar investor proyek (modal yang dijanjikan di kontrak),
-- baris "Lunas" di pendapatan (revenues, lewat record_aqua_income) yang dihitung ke target kuartal, dan baris
-- "Modal investor" di jurnal proyek (dashboard realisasi & dashboard investor) yang diketik ulang tim.
-- Keputusan Athar 4 Des 2026: dana masuk Aquagrowth = modal investor, bukan penjualan, jadi tidak ke target.
--
-- Perbaikan: record_aqua_income (= versi 027 + bagian [077]) untuk proyek Aquagrowth menulis satu transaksi
-- jurnal "Modal masuk" (kategori "Modal investor", Lunas) dan TIDAK lagi membuat baris pendapatan. Riwayat proyek
-- tercatat otomatis oleh trigger jurnal ("Jurnal: menambah ..."), PIC tetap dikabari. Jenis proyek lain tidak
-- berubah (tetap ke pendapatan + target).
-- Baris pendapatan Aquagrowth yang sudah ada tidak dihapus; aplikasi tidak lagi menghitungnya ke target
-- (isInvestorCapital di src/lib/kpi.ts). Pemeriksaan di akhir file membandingkannya dengan jurnal.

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

  insert into revenues (revenue_date, amount, allocation, status, description, aqua_project_id)
  values (p_date, p_amount, v_alloc, 'paid', concat_ws(' · ', v_p.number, v_p.name, v_note), p_id);
  insert into aqua_project_events (project_id, actor, action, note, amount)
  values (p_id, me(), 'income', concat_ws(' · ', to_char(p_date, 'DD-MM-YYYY'), 'alokasi ' || coalesce(v_alloc, '-'), v_note), p_amount);
  perform notify_people(array[v_p.pic_id], 'aqua', v_p.number || ' · Dana masuk tercatat: ' || v_p.name, '/projects/' || p_id);
end $$;

-- Pemeriksaan (hanya membaca): proyek Aquagrowth yang punya baris pendapatan lama. Bandingkan dengan jurnal:
-- bila "modal di jurnal" kurang dari "pendapatan lama", modal itu belum dicatat di jurnal (tambahkan lewat
-- Dashboard realisasi > Jurnal, jenis Modal masuk). Baris pendapatan lama boleh dibiarkan (tidak dihitung ke target).
select p.number, p.name,
       count(r.id)                                         as baris_pendapatan_lama,
       sum(r.amount)                                       as pendapatan_lama,
       (select coalesce(sum(t.amount), 0) from project_transactions t
         where t.project_id = p.id and t.kind = 'capital_in') as modal_di_jurnal
from aqua_projects p
join revenues r on r.aqua_project_id = p.id
where p.type = 'aquagrowth'
group by p.id, p.number, p.name
order by p.number;

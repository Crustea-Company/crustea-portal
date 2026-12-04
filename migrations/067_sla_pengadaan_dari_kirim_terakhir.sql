-- 067: SLA pengadaan "PR -> PO maks. 5 hari kerja" dihitung dari pengiriman TERAKHIR (audit S-8).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah: sla_due (versi 015) untuk tahap Disetujui head s.d. Disetujui CEO memakai
--   least(2 hari kerja sejak tahap ini, 5 hari kerja sejak submitted_at).
-- submitted_at hanya diisi sekali (pertama kali dikirim). PR yang diminta revisi lalu dikirim ulang
-- seminggu kemudian langsung "Lewat SLA" di semua tahap berikutnya.
--
-- Perbaikan: batas 5 hari kerja dihitung dari pengiriman terakhir (request_events action 'submit', dicatat
-- change_request_status setiap kali dikirim/dikirim ulang). Bila riwayat kosong (data impor), tetap memakai
-- submitted_at seperti sebelumnya. submitted_at tidak diubah ("Diajukan" tetap tanggal pertama kali).
-- Selain itu sla_due sama persis dengan versi 015.
-- Pembantu last_submitted_at: security definer supaya tidak memeriksa aturan akses riwayat per baris daftar;
-- hanya mengembalikan satu waktu untuk satu pengajuan, dan hanya dipanggil oleh sla_due.

create or replace function last_submitted_at(p_request uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select max(at) from request_events where request_id = p_request and action = 'submit'
$$;
revoke execute on function last_submitted_at(uuid) from public, anon;
grant execute on function last_submitted_at(uuid) to authenticated, service_role;

create or replace function sla_due(r requests) returns timestamptz
language sql stable as $$
  select case
    when r.kind = 'procurement' then case
      when r.status = 'submitted' then r.status_since + interval '24 hours'
      when r.status = 'ceo_review' then r.status_since + interval '48 hours'
      when r.status in ('head_approved', 'vendor_compared', 'fa_verified', 'fa_approved', 'ceo_approved')
        then least(workday_add(r.status_since, 2),
                   workday_add(coalesce(last_submitted_at(r.id), r.submitted_at, r.status_since), 5))  -- [067]
      when r.status in ('received', 'payment_approved') then workday_add(r.status_since, 2)
      when r.status = 'paid' then workday_add(r.status_since, 5)
    end
    when r.status in ('submitted', 'in_review', 'ceo_review', 'assigner_approved', 'st_issued')
      or (r.status = 'approved' and r.kind <> 'aqua_plan'
          and (r.kind <> 'travel' or coalesce((r.data->>'advance')::boolean, false)))
    then workday_add(r.status_since, 2) end
$$;

-- Pemeriksaan (hanya membaca): PR yang pernah dikirim ulang dan saat ini di tahap verifikasi,
-- dengan tenggat lama (dari pengiriman pertama) dan tenggat baru (dari pengiriman terakhir).
select r.number as nomor, r.status, r.submitted_at as pertama_dikirim, last_submitted_at(r.id) as terakhir_dikirim,
       least(workday_add(r.status_since, 2), workday_add(coalesce(r.submitted_at, r.status_since), 5)) as tenggat_lama,
       sla_due(r) as tenggat_baru
  from requests r
 where r.kind = 'procurement'
   and r.status in ('head_approved', 'vendor_compared', 'fa_verified', 'fa_approved', 'ceo_approved')
   and last_submitted_at(r.id) > r.submitted_at
 order by r.number;

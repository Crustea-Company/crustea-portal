-- =====================================================================
-- 103: Batasi Notifikasi WA Modul Pengajuan Khusus ke Grup Finance (FA)
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Langsung aktif tanpa perlu deploy ulang server aplikasi.
-- Aman dijalankan ulang (idempoten). Tidak mengubah data pengajuan atau hak akses.
-- =====================================================================
--
-- Ringkasan:
--   A. Perbarui trigger `wa_on_request_event()` (dari migrasi 095) agar
--      aktivitas modul `pengajuan` (reimburse, pembayaran, pengadaan, dinas,
--      klaim komisi, RAB) HANYA dikirim ke grup WhatsApp Finance & Accounting (`FA`),
--      tidak lagi ke grup divisi pemohon (`TO`, `CA`, `BDS`, `DM`, `AQ`, `MGT`).
--   B. Lewati (`skipped`) antrean `wa_outbox` pengajuan yang masih `pending`
--      untuk divisi selain `FA` agar tidak telanjur terkirim.

-- ---------- A. Trigger `wa_on_request_event` khusus Finance (`FA`) ----------
create or replace function wa_on_request_event() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_req    requests;
  v_status text;
  v_title  text;
  v_type   text := 'status';
begin
  if new.action = 'edit' then
    return null;
  end if;

  select * into v_req from requests where id = new.request_id;
  if not found or v_req.status = 'draft' then
    return null;
  end if;

  v_status := coalesce(new.to_status, v_req.status);

  -- Pengajuan di WhatsApp hanya boleh masuk ke grup Finance (FA).
  if not (
    v_req.dept_code = 'FA'
    or v_req.kind in ('reimburse', 'payment', 'commission', 'aqua_plan')
    or (v_req.kind = 'travel' and v_status in ('st_issued', 'approved', 'paid', 'completed', 'needs_revision', 'rejected'))
    or (v_req.kind = 'procurement' and v_status in ('vendor_compared', 'fa_verified', 'fa_approved', 'ceo_approved', 'po_issued', 'received', 'returned', 'payment_approved', 'paid', 'completed', 'needs_revision', 'rejected'))
  ) then
    return null;
  end if;

  if new.action = 'note' then
    v_type := 'note';
    v_title := 'Catatan di ' || coalesce(v_req.number, wa_request_kind_label(v_req.kind)) || ' · ' || v_req.title;
  else
    v_title := coalesce(v_req.number, wa_request_kind_label(v_req.kind)) || ' · ' || v_req.title
               || ' — ' || wa_request_status_label(v_status, v_req.kind);
  end if;

  perform wa_enqueue(
    array['FA'],
    'pengajuan',
    v_type,
    v_title,
    new.actor,
    nullif(v_req.amount, 0),
    new.note,
    '/pengajuan/' || v_req.id
  );
  return null;
exception when others then
  raise warning 'wa_on_request_event gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function wa_on_request_event() from public, anon, authenticated;

drop trigger if exists trg_wa_request_event on request_events;
create trigger trg_wa_request_event
after insert on request_events
for each row execute function wa_on_request_event();

-- ---------- B. Bersihkan antrean `pending` pengajuan untuk grup selain FA ----------
update wa_outbox
   set status = 'skipped',
       error  = 'Notifikasi pengajuan dibatasi khusus grup Finance (migrasi 103).'
 where status = 'pending'
   and module = 'pengajuan'
   and dept_code <> 'FA';

-- ---------- C. Pemeriksaan ringan (harus 0 baris) ----------
select count(*) as sisa_antrean_pengajuan_non_fa
  from wa_outbox
 where status = 'pending'
   and module = 'pengajuan'
   and dept_code <> 'FA';

-- 068: Pemohon bisa menarik pengajuan "Perlu perbaikan"; PR pengadaan bisa dibatalkan setelah PO terbit / retur
--      (audit S-9; keputusan Athar 4 Des 2026: status akhir = Ditolak, alasan wajib).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah: mesin pengajuan tidak punya jalan batal. PR yang PO-nya sudah terbit atau sedang retur (mis. vendor
-- gagal kirim) tertahan selamanya; pengajuan "Perlu perbaikan" yang tidak jadi diajukan tidak bisa ditarik.
--
-- Perbaikan: RPC cancel_request(id, alasan) -> status Ditolak + riwayat + notifikasi.
-- - Pemohon: pengajuannya sendiri yang berstatus needs_revision (semua jenis). Catatan "Ditarik pemohon: …".
--   Yang terakhir meminta perbaikan dikabari.
-- - Head F&A, admin, CEO: PR pengadaan berstatus po_issued / returned. Catatan "PR dibatalkan: …".
--   Pemohon dan tim TechOps dikabari. Di tahap ini barang belum dicatat ke stok/aset (pencatatan mulai Diterima).
-- Status Ditolak sudah dipahami aturan lain (klaim komisi ganda, paket RAB proyek, arsip, pengingat SLA).
-- Aturan yang sama di aplikasi: cancelModeOf di src/lib/requests.ts.
-- Security definer (seperti change_request_status): penjaga kolom 049 (current_user) tidak menghalangi.

create or replace function cancel_request(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me     uuid := me();
  v_req    requests;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_note   text;
  v_by     uuid;
begin
  if v_me is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if v_reason is null then raise exception 'Alasan wajib diisi.'; end if;
  select * into v_req from requests where id = p_id for update;
  if not found then raise exception 'Pengajuan tidak ditemukan.'; end if;

  if v_req.status = 'needs_revision' and v_req.requester_id = v_me then
    v_note := 'Ditarik pemohon: ' || v_reason;
  elsif v_req.kind = 'procurement' and v_req.status in ('po_issued', 'returned')
        and (is_fa_head() or my_role() in ('admin', 'ceo')) then
    v_note := 'PR dibatalkan: ' || v_reason;
  else
    raise exception 'Pengajuan ini tidak bisa ditarik/dibatalkan pada status "%".',
      request_status_label(v_req.status, v_req.kind) using errcode = '42501';
  end if;

  update requests set status = 'rejected', status_since = now() where id = p_id;

  insert into request_events (request_id, actor, action, from_status, to_status, note)
  values (p_id, v_me, 'status', v_req.status, 'rejected', v_note);

  if v_req.status = 'needs_revision' then
    -- Yang terakhir meminta perbaikan.
    select actor into v_by from request_events
     where request_id = p_id and to_status = 'needs_revision' order by at desc limit 1;
    if v_by is not null and v_by <> v_me then
      insert into notifications (employee_id, kind, request_id, title, actor_id)
      values (v_by, 'request', p_id, v_req.number || ' · Ditarik pemohon: ' || v_req.title, v_me);
    end if;
  else
    insert into notifications (employee_id, kind, request_id, title, actor_id)
    select e.id, 'request', p_id, v_req.number || ' · PR dibatalkan: ' || v_req.title, v_me
      from employees e
     where e.is_active and e.id <> v_me
       and (e.id = v_req.requester_id or e.dept_code = 'TO');
  end if;
end $$;

revoke execute on function cancel_request(uuid, text) from public, anon;
grant execute on function cancel_request(uuid, text) to authenticated;

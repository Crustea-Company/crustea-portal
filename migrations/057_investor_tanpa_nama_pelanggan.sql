-- 057: Nama pelanggan / channel tidak tampil di halaman investor (temuan audit P-14, 4 Des 2026).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Tidak mengubah tabel, data, atau hak akses (investor_dashboard tetap hanya bisa dipanggil server aplikasi).
-- Boleh dijalankan ulang.
--
-- Masalah: mencatat "Terjual" di stok proyek sekaligus membuat pemasukan di jurnal dengan uraian
-- "Penjualan <produk> · <channel / pelanggan>". Uraian jurnal ikut tampil di halaman investor, sehingga nama
-- pembeli (mis. "Toko X") terlihat investor, padahal kolom channel di stok sengaja tidak dikirim ke investor.
--
-- Perbaikan:
--   - Aplikasi (versi ini) tidak lagi menulis channel di uraian; channel tetap tersimpan di mutasi stok dan di
--     catatan internal transaksi (tidak tampil ke investor).
--   - Untuk transaksi lama, investor_dashboard (salinan versi 032, satu baris berubah, ditandai [057]) memotong
--     akhiran " · <channel>" dari uraian transaksi yang dibuat dari mutasi Terjual. Data di database tidak diubah;
--     tim tetap melihat uraian lengkap di dashboard internal.

-- Uraian transaksi untuk investor: tanpa akhiran " · <channel>" bila transaksi itu dibuat dari mutasi stok Terjual.
create or replace function investor_tx_description(p_tx uuid, p_desc text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((
    select left(p_desc, length(p_desc) - length(' · ' || m.channel))
      from project_stock_moves m
     where m.transaction_id = p_tx and nullif(btrim(coalesce(m.channel, '')), '') is not null
       and right(p_desc, length(' · ' || m.channel)) = ' · ' || m.channel
     limit 1), p_desc)
$$;
revoke execute on function investor_tx_description(uuid, text) from public, anon, authenticated;

create or replace function investor_dashboard(p_code text, p_client text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_client text := left(coalesce(nullif(trim(p_client), ''), 'tanpa-ip'), 100);
  v_c      project_access_codes;
  v_p      aqua_projects;
  v_plan   jsonb;
  v_comm   jsonb;
begin
  if (select count(*) from investor_code_attempts
       where client = v_client and not ok and created_at > now() - interval '15 minutes') >= 10 then
    raise exception 'Terlalu banyak percobaan kode. Coba lagi 15 menit lagi.';
  end if;
  delete from investor_code_attempts where created_at < now() - interval '1 day';

  select * into v_c from project_access_codes
   where code_hash = hash_access_code(p_code) and revoked_at is null
     and (expires_on is null or expires_on >= (now() at time zone 'Asia/Jakarta')::date);
  if not found or length(normalize_access_code(p_code)) <> 15 then
    insert into investor_code_attempts (client, ok) values (v_client, false);
    return null;
  end if;
  insert into investor_code_attempts (client, ok) values (v_client, true);
  update project_access_codes set last_used_at = now(), use_count = use_count + 1 where id = v_c.id;

  select * into v_p from aqua_projects where id = v_c.project_id;
  select data->'params', data->'commodity' into v_plan, v_comm from requests where id = v_p.plan_id;

  return jsonb_build_object(
    'label', v_c.label,
    'project', jsonb_build_object(
      'id', v_p.id, 'number', v_p.number, 'type', v_p.type, 'name', v_p.name, 'location', v_p.location,
      'stage', v_p.stage, 'category', v_p.category, 'contract_signed_on', v_p.contract_signed_on,
      'investor_capital', (select coalesce(sum((i->>'capital')::numeric), 0) from jsonb_array_elements(v_p.investors) i),
      'investor_count', jsonb_array_length(v_p.investors),
      'params', coalesce(v_plan, '{}'::jsonb),
      'commodity', coalesce(v_comm, '{}'::jsonb)),
    'budget', coalesce((select jsonb_agg(jsonb_build_object(
        'id', b.id, 'kind', b.kind, 'grp', b.grp, 'item', b.item, 'note', b.note, 'qty', b.qty, 'uom', b.uom,
        'price', b.price, 'amount', b.amount, 'sort', b.sort) order by b.sort, b.created_at)
      from project_budget_lines b where b.project_id = v_p.id), '[]'::jsonb),
    'transactions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'tx_date', t.tx_date, 'kind', t.kind, 'category', t.category, 'budget_line_id', t.budget_line_id,
        'description', investor_tx_description(t.id, t.description), 'qty', t.qty, 'uom', t.uom, 'unit_price', t.unit_price, 'amount', t.amount,  -- [057]
        'cycle', t.cycle, 'pond', t.pond, 'kg_per_sack', t.kg_per_sack, 'fish_per_kg', t.fish_per_kg,
        'status', t.status) order by t.tx_date, t.created_at)
      from project_transactions t where t.project_id = v_p.id), '[]'::jsonb),
    'stock_items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'kind', s.kind, 'name', s.name, 'size', s.size, 'unit', s.unit, 'plan_qty', s.plan_qty,
        'sale_price', s.sale_price, 'sort', s.sort) order by s.sort, s.name)
      from project_stock_items s where s.project_id = v_p.id), '[]'::jsonb),
    'stock_moves', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'item_id', m.item_id, 'move_date', m.move_date, 'kind', m.kind, 'qty', m.qty,
        'material_item_id', m.material_item_id, 'material_qty', m.material_qty) order by m.move_date, m.id)
      from project_stock_moves m where m.project_id = v_p.id), '[]'::jsonb),
    'updated_at', now()
  );
end $$;

-- Pemeriksaan (hanya membaca): uraian yang tampil ke investor dan masih memuat " · " walau dibuat dari mutasi Terjual
-- (mis. channel mutasinya diubah belakangan). Cek satu per satu; bila memuat nama pembeli, ubah uraiannya di Jurnal.
-- Hasil kosong ("No rows returned") = aman.
select p.number as proyek, t.tx_date as tanggal, investor_tx_description(t.id, t.description) as uraian_untuk_investor
  from project_transactions t
  join aqua_projects p on p.id = t.project_id
 where exists (select 1 from project_stock_moves m where m.transaction_id = t.id)
   and investor_tx_description(t.id, t.description) like '% · %'
 order by p.number, t.tx_date;

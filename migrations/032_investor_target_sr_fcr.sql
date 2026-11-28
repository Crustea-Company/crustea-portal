-- 032: Dashboard investor menampilkan target SR (survival rate) dan FCR dari RAB (paket kelayakan) proyek.
-- Hanya mengganti isi fungsi investor_dashboard(): menambah kunci project.commodity (target SR, FCR, siklus per tahun).
-- Tidak mengubah tabel dan tidak mengubah hak akses (tetap hanya bisa dipanggil server aplikasi).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.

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
        'description', t.description, 'qty', t.qty, 'uom', t.uom, 'unit_price', t.unit_price, 'amount', t.amount,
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

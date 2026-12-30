-- Fonctions atomiques pour les stocks et les ventes.
-- À exécuter une fois dans Supabase après schema.sql et patch_permissions.sql.

create or replace function public.add_stock(
  p_business_id uuid,
  p_product_id uuid,
  p_quantity numeric,
  p_unit_cost numeric default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_movement_id uuid;
begin
  if not public.user_owns_business(p_business_id) then
    raise exception 'Accès refusé à ce commerce';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'La quantité doit être supérieure à zéro';
  end if;
  if not exists (select 1 from public.products where id = p_product_id and business_id = p_business_id and is_active) then
    raise exception 'Produit introuvable ou inactif';
  end if;

  update public.products
  set quantity = quantity + p_quantity,
      purchase_price = coalesce(p_unit_cost, purchase_price),
      updated_at = now()
  where id = p_product_id and business_id = p_business_id;

  insert into public.stock_movements (business_id, product_id, movement_type, quantity_delta, unit_cost, note, created_by)
  values (p_business_id, p_product_id, 'purchase', p_quantity, p_unit_cost, p_note, auth.uid())
  returning id into v_movement_id;

  return v_movement_id;
end;
$$;

create or replace function public.record_sale(
  p_business_id uuid,
  p_items jsonb,
  p_sold_at timestamptz default now()
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale_id uuid;
  v_item record;
  v_product public.products%rowtype;
  v_total numeric(14,2) := 0;
  v_cost numeric(14,2) := 0;
begin
  if not public.user_owns_business(p_business_id) then
    raise exception 'Accès refusé à ce commerce';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La vente doit contenir au moins un produit';
  end if;

  insert into public.sales (business_id, sold_at, created_by)
  values (p_business_id, coalesce(p_sold_at, now()), auth.uid())
  returning id into v_sale_id;

  for v_item in select * from jsonb_to_recordset(p_items) as item(product_id uuid, quantity numeric)
  loop
    if v_item.quantity is null or v_item.quantity <= 0 then
      raise exception 'La quantité vendue doit être supérieure à zéro';
    end if;

    select * into v_product
    from public.products
    where id = v_item.product_id and business_id = p_business_id and is_active
    for update;

    if not found then
      raise exception 'Produit introuvable ou inactif';
    end if;
    if v_product.quantity < v_item.quantity then
      raise exception 'Stock insuffisant pour le produit : %', v_product.name;
    end if;

    insert into public.sale_items (sale_id, product_id, quantity, unit_sale_price, unit_cost_price)
    values (v_sale_id, v_product.id, v_item.quantity, v_product.sale_price, v_product.purchase_price);

    update public.products
    set quantity = quantity - v_item.quantity, updated_at = now()
    where id = v_product.id;

    insert into public.stock_movements (business_id, product_id, movement_type, quantity_delta, unit_cost, reference_id, created_by)
    values (p_business_id, v_product.id, 'sale', -v_item.quantity, v_product.purchase_price, v_sale_id, auth.uid());

    v_total := v_total + (v_item.quantity * v_product.sale_price);
    v_cost := v_cost + (v_item.quantity * v_product.purchase_price);
  end loop;

  update public.sales set total_amount = v_total, total_cost = v_cost where id = v_sale_id;
  return v_sale_id;
end;
$$;

grant execute on function public.add_stock(uuid, uuid, numeric, numeric, text) to authenticated;
grant execute on function public.record_sale(uuid, jsonb, timestamptz) to authenticated;


-- À exécuter une fois dans Supabase pour activer les corrections de stock.

create or replace function public.adjust_stock(
  p_business_id uuid,
  p_product_id uuid,
  p_quantity numeric,
  p_movement_type text,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_delta numeric(14,3);
  v_new_quantity numeric(14,3);
  v_movement_id uuid;
begin
  if not public.user_owns_business(p_business_id) then
    raise exception 'Accès refusé à ce commerce';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'La quantité doit être supérieure à zéro';
  end if;
  if p_movement_type not in ('loss', 'return', 'adjustment') then
    raise exception 'Type de mouvement invalide';
  end if;

  v_delta := case when p_movement_type = 'loss' then -abs(p_quantity) else abs(p_quantity) end;
  select quantity + v_delta into v_new_quantity
  from public.products
  where id = p_product_id and business_id = p_business_id and is_active
  for update;

  if not found then raise exception 'Produit introuvable ou inactif'; end if;
  if v_new_quantity < 0 then raise exception 'La correction rendrait le stock négatif'; end if;

  update public.products set quantity = v_new_quantity, updated_at = now() where id = p_product_id;
  insert into public.stock_movements (business_id, product_id, movement_type, quantity_delta, note, created_by)
  values (p_business_id, p_product_id, p_movement_type, v_delta, p_note, auth.uid())
  returning id into v_movement_id;
  return v_movement_id;
end;
$$;

grant execute on function public.adjust_stock(uuid, uuid, numeric, text, text) to authenticated;


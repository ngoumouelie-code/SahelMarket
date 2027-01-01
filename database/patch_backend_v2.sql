-- Migration non destructive v2 pour le backend SahelMarket AI.
-- À exécuter une seule fois dans le SQL Editor de Supabase après schema.sql,
-- patch_permissions.sql, patch_stock_sales.sql et patch_stock_corrections.sql.
-- Compatible avec les données et le frontend existants.

-- 1. Produits : support des quantités entières par défaut et décimales pour poids/volume.
alter table public.products
  add column if not exists allow_decimal_quantity boolean not null default false;

update public.products
set allow_decimal_quantity = true
where lower(btrim(unit)) in (
  'kg', 'kilogramme', 'kilogrammes', 'kilo', 'kilos',
  'g', 'gr', 'gramme', 'grammes',
  't', 'tonne', 'tonnes',
  'l', 'litre', 'litres',
  'cl', 'centilitre', 'centilitres',
  'ml', 'millilitre', 'millilitres'
);

-- Empêcher les doublons actifs (insensible à la casse) pour un même commerce + nom + unité.
create unique index if not exists products_active_unique_name_unit_idx
  on public.products (business_id, lower(btrim(name)), lower(btrim(unit)))
  where is_active = true;

-- 2. Historique des prix (achat et vente) : table append-only avec RLS.
create table if not exists public.product_price_history (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  price_type text not null check (price_type in ('purchase', 'sale')),
  old_price numeric(14,0) check (old_price is null or old_price >= 0),
  new_price numeric(14,0) not null check (new_price >= 0),
  effective_unit_cost numeric(14,0) check (effective_unit_cost is null or effective_unit_cost >= 0),
  reason text not null check (reason in ('initial', 'manual_update', 'restock', 'ai_restock')),
  stock_movement_id uuid references public.stock_movements(id) on delete set null,
  note text,
  changed_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index if not exists product_price_history_product_type_idx
  on public.product_price_history (product_id, price_type, created_at desc);

create index if not exists product_price_history_business_created_idx
  on public.product_price_history (business_id, created_at desc);

alter table public.product_price_history enable row level security;

drop policy if exists product_price_history_owner on public.product_price_history;
create policy product_price_history_owner on public.product_price_history
  for all
  using (public.user_owns_business(business_id))
  with check (public.user_owns_business(business_id));

grant select, insert on public.product_price_history to authenticated;

-- Initialiser l'historique des produits déjà existants (idempotent).
insert into public.product_price_history (
  business_id, product_id, price_type, old_price, new_price, effective_unit_cost, reason, note, changed_by, created_at
)
select
  p.business_id,
  p.id,
  'purchase',
  null,
  round(p.purchase_price),
  round(p.purchase_price),
  'initial',
  'Reprise initiale lors de la migration v2',
  b.owner_id,
  p.created_at
from public.products p
join public.businesses b on b.id = p.business_id
where not exists (
  select 1 from public.product_price_history h
  where h.product_id = p.id and h.price_type = 'purchase'
);

insert into public.product_price_history (
  business_id, product_id, price_type, old_price, new_price, effective_unit_cost, reason, note, changed_by, created_at
)
select
  p.business_id,
  p.id,
  'sale',
  null,
  round(p.sale_price),
  null,
  'initial',
  'Reprise initiale lors de la migration v2',
  b.owner_id,
  p.created_at
from public.products p
join public.businesses b on b.id = p.business_id
where not exists (
  select 1 from public.product_price_history h
  where h.product_id = p.id and h.price_type = 'sale'
);

-- 3. Ventes : statut d'annulation logique (extourne) et idempotence.
alter table public.sales
  add column if not exists status text not null default 'completed';

alter table public.sales
  drop constraint if exists sales_status_check;
alter table public.sales
  add constraint sales_status_check check (status in ('completed', 'cancelled'));

alter table public.sales
  add column if not exists client_request_id text,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references public.profiles(id) on delete restrict,
  add column if not exists cancel_reason text;

create unique index if not exists sales_business_client_request_idx
  on public.sales (business_id, client_request_id)
  where client_request_id is not null;

-- 4. Dépenses : idempotence anti-doublon.
alter table public.expenses
  add column if not exists client_request_id text;

create unique index if not exists expenses_business_client_request_idx
  on public.expenses (business_id, client_request_id)
  where client_request_id is not null;

-- 5. Mouvements de stock : types initial/reversal + idempotence.
alter table public.stock_movements
  add column if not exists client_request_id text;

create unique index if not exists stock_movements_business_client_request_idx
  on public.stock_movements (business_id, client_request_id)
  where client_request_id is not null;

alter table public.stock_movements
  drop constraint if exists stock_movements_movement_type_check;
alter table public.stock_movements
  add constraint stock_movements_movement_type_check
  check (movement_type in ('initial', 'purchase', 'sale', 'adjustment', 'loss', 'return', 'reversal'));

-- 6. Interactions IA : suivi du statut, fournisseur, latence, réponse et expiration.
alter table public.ai_interactions
  add column if not exists status text not null default 'pending',
  add column if not exists intent text,
  add column if not exists provider text,
  add column if not exists model_name text,
  add column if not exists latency_ms integer,
  add column if not exists result_reference_id uuid,
  add column if not exists response_text text,
  add column if not exists error_message text,
  add column if not exists confirmed_at timestamptz,
  add column if not exists expires_at timestamptz;

alter table public.ai_interactions
  drop constraint if exists ai_interactions_status_check;
alter table public.ai_interactions
  add constraint ai_interactions_status_check
  check (status in ('pending', 'confirmed', 'cancelled', 'expired', 'answered', 'failed'));

update public.ai_interactions
set status = 'confirmed'
where confirmed = true and status = 'pending';

create index if not exists ai_interactions_profile_business_created_idx
  on public.ai_interactions (profile_id, business_id, created_at desc);

-- Note : la politique de précision (prix XAF entiers, quantités entières sauf poids/volume)
-- est appliquée côté API FastAPI sans altérer destructivement les colonnes existantes.

create extension if not exists pgcrypto;

-- Ce script est prévu pour l'éditeur SQL de Supabase.
-- Il ne doit pas être exécuté depuis le frontend.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete restrict,
  name text not null,
  currency char(3) not null default 'XAF' check (currency = 'XAF'),
  timezone text not null default 'Africa/Douala',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  name text not null,
  category text,
  unit text not null default 'unité',
  purchase_price numeric(14,2) not null check (purchase_price >= 0),
  sale_price numeric(14,2) not null check (sale_price >= 0),
  quantity numeric(14,3) not null default 0 check (quantity >= 0),
  low_stock_threshold numeric(14,3) not null default 0 check (low_stock_threshold >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  total_amount numeric(14,2) not null default 0 check (total_amount >= 0),
  total_cost numeric(14,2) not null default 0 check (total_cost >= 0),
  sold_at timestamptz not null default now(),
  created_by uuid not null references public.profiles(id) on delete restrict
);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_sale_price numeric(14,2) not null check (unit_sale_price >= 0),
  unit_cost_price numeric(14,2) not null check (unit_cost_price >= 0),
  line_total numeric(14,2) generated always as (quantity * unit_sale_price) stored,
  line_cost numeric(14,2) generated always as (quantity * unit_cost_price) stored
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  category text not null check (category in ('transport', 'rent', 'electricity', 'labor', 'other')),
  amount numeric(14,2) not null check (amount > 0),
  description text,
  occurred_at timestamptz not null default now(),
  created_by uuid not null references public.profiles(id) on delete restrict
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  movement_type text not null check (movement_type in ('purchase', 'sale', 'adjustment', 'loss', 'return')),
  quantity_delta numeric(14,3) not null check (quantity_delta <> 0),
  unit_cost numeric(14,2) check (unit_cost >= 0),
  reference_id uuid,
  note text,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.ai_interactions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete restrict,
  business_id uuid references public.businesses(id) on delete restrict,
  input_text text not null,
  proposed_payload jsonb,
  confirmed boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists products_business_id_idx on public.products(business_id);
create index if not exists sales_business_sold_at_idx on public.sales(business_id, sold_at);
create index if not exists expenses_business_occurred_at_idx on public.expenses(business_id, occurred_at);
create index if not exists stock_movements_product_created_at_idx on public.stock_movements(product_id, created_at);

create or replace function public.set_updated_at()
returns trigger language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists businesses_set_updated_at on public.businesses;
create trigger businesses_set_updated_at before update on public.businesses
for each row execute function public.set_updated_at();

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at before update on public.products
for each row execute function public.set_updated_at();

-- Création automatique du profil applicatif après inscription Supabase.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, phone)
  values (new.id, new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'phone');
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.products enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.expenses enable row level security;
alter table public.stock_movements enable row level security;
alter table public.ai_interactions enable row level security;

create or replace function public.user_owns_business(target_business_id uuid)
returns boolean language sql security definer set search_path = public
as $$ select exists (select 1 from public.businesses where id = target_business_id and owner_id = auth.uid()); $$;

drop policy if exists profiles_self on public.profiles;
create policy profiles_self on public.profiles for all using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists businesses_owner on public.businesses;
create policy businesses_owner on public.businesses for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists products_owner on public.products;
create policy products_owner on public.products for all using (public.user_owns_business(business_id)) with check (public.user_owns_business(business_id));
drop policy if exists sales_owner on public.sales;
create policy sales_owner on public.sales for all using (public.user_owns_business(business_id)) with check (public.user_owns_business(business_id));
drop policy if exists sale_items_owner on public.sale_items;
create policy sale_items_owner on public.sale_items for all using (
  exists (select 1 from public.sales s join public.products p on p.business_id = s.business_id
    where s.id = sale_id and p.id = product_id and public.user_owns_business(s.business_id))
) with check (
  exists (select 1 from public.sales s join public.products p on p.business_id = s.business_id
    where s.id = sale_id and p.id = product_id and public.user_owns_business(s.business_id))
);
drop policy if exists expenses_owner on public.expenses;
create policy expenses_owner on public.expenses for all using (public.user_owns_business(business_id)) with check (public.user_owns_business(business_id));
drop policy if exists stock_movements_owner on public.stock_movements;
create policy stock_movements_owner on public.stock_movements for all using (public.user_owns_business(business_id)) with check (public.user_owns_business(business_id));
drop policy if exists ai_interactions_owner on public.ai_interactions;
create policy ai_interactions_owner on public.ai_interactions for all using (profile_id = auth.uid()) with check (profile_id = auth.uid());

-- Droits SQL de base pour les utilisateurs authentifiés.
-- Les politiques RLS ci-dessus restent la protection d'isolation principale.
grant usage on schema public to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.businesses to authenticated;
grant select, insert, update on public.products to authenticated;
grant select, insert, update on public.sales to authenticated;
grant select, insert, update on public.sale_items to authenticated;
grant select, insert, update on public.expenses to authenticated;
grant select, insert, update on public.stock_movements to authenticated;
grant select, insert, update on public.ai_interactions to authenticated;

-- Les fonctions add_stock et record_sale sont également présentes dans
-- database/patch_stock_sales.sql pour les projets ayant déjà exécuté ce schéma.


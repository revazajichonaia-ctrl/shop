-- Applied to the Supabase project on 2026-12-20. Kept here so the database can be rebuilt.

-- ===== Admin allow-list =====
create table public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admin_users where user_id = (select auth.uid()));
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create policy "admin_users read own row" on public.admin_users
  for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ===== Catalog =====
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories(id) on delete set null,
  name text not null check (char_length(name) between 1 and 200),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text,
  price numeric(10,2) not null check (price >= 0),
  compare_at_price numeric(10,2) check (compare_at_price is null or compare_at_price >= price),
  stock integer not null default 0 check (stock >= 0),
  image_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index products_category_idx on public.products(category_id);
create index products_active_idx on public.products(is_active) where is_active;
create trigger products_updated_at before update on public.products
  for each row execute function public.set_updated_at();

-- ===== Orders =====
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number bigint generated always as identity (start with 1001) unique,
  customer_name text not null check (char_length(customer_name) between 2 and 120),
  phone text not null check (phone ~ '^\+?[0-9 ()-]{7,20}$'),
  email text check (email is null or char_length(email) <= 200),
  city text not null check (char_length(city) between 2 and 80),
  address text not null check (char_length(address) between 3 and 300),
  note text check (note is null or char_length(note) <= 500),
  payment_method text not null check (payment_method in ('cod','online')),
  payment_status text not null default 'pending' check (payment_status in ('pending','paid','failed','refunded')),
  status text not null default 'new' check (status in ('new','confirmed','shipped','delivered','cancelled')),
  subtotal numeric(10,2) not null check (subtotal >= 0),
  delivery_fee numeric(10,2) not null default 0 check (delivery_fee >= 0),
  total numeric(10,2) not null check (total >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_status_created_idx on public.orders(status, created_at desc);
create trigger orders_updated_at before update on public.orders
  for each row execute function public.set_updated_at();

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  unit_price numeric(10,2) not null check (unit_price >= 0),
  quantity integer not null check (quantity between 1 and 99)
);
create index order_items_order_idx on public.order_items(order_id);
create index order_items_product_idx on public.order_items(product_id);

-- ===== Settings (non-secret, publicly readable) =====
create table public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.settings(key, value) values
  ('store_name', '"My Store"'::jsonb),
  ('delivery_fee', '5'::jsonb),
  ('free_delivery_from', '100'::jsonb);

-- ===== Row Level Security =====
alter table public.categories  enable row level security;
alter table public.products    enable row level security;
alter table public.orders      enable row level security;
alter table public.order_items enable row level security;
alter table public.settings    enable row level security;

create policy "categories public read" on public.categories
  for select to anon, authenticated using (is_active);
create policy "products public read" on public.products
  for select to anon, authenticated using (is_active);
create policy "settings public read" on public.settings
  for select to anon, authenticated using (true);

create policy "categories admin all" on public.categories
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "products admin all" on public.products
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "settings admin all" on public.settings
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "orders admin all" on public.orders
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "order_items admin all" on public.order_items
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

revoke all on public.orders, public.order_items, public.admin_users from anon;

-- ===== Place an order (the only way for visitors to create one) =====
-- Prices and stock are read from the database, never trusted from the browser.
create or replace function public.place_order(
  p_name text,
  p_phone text,
  p_city text,
  p_address text,
  p_payment_method text,
  p_items jsonb,
  p_email text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid := gen_random_uuid();
  v_subtotal numeric(10,2) := 0;
  v_fee numeric(10,2) := 0;
  v_fee_cfg numeric;
  v_free_cfg numeric;
  v_total numeric(10,2);
  v_num bigint;
  v_item record;
  v_prod record;
begin
  if p_payment_method not in ('cod', 'online') then
    raise exception 'INVALID_PAYMENT';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50 then
    raise exception 'INVALID_ITEMS';
  end if;

  insert into public.orders (id, customer_name, phone, email, city, address, note,
                             payment_method, subtotal, delivery_fee, total)
  values (v_order_id, btrim(p_name), btrim(p_phone), nullif(btrim(p_email), ''),
          btrim(p_city), btrim(p_address), nullif(btrim(p_note), ''),
          p_payment_method, 0, 0, 0);

  for v_item in
    select (e ->> 'product_id')::uuid as product_id,
           sum((e ->> 'qty')::int)    as qty
    from jsonb_array_elements(p_items) as e
    group by 1
    order by 1
  loop
    if v_item.qty < 1 or v_item.qty > 99 then
      raise exception 'INVALID_QTY';
    end if;

    update public.products
       set stock = stock - v_item.qty
     where id = v_item.product_id and is_active and stock >= v_item.qty
    returning name, price into v_prod;

    if not found then
      raise exception 'OUT_OF_STOCK';
    end if;

    insert into public.order_items (order_id, product_id, product_name, unit_price, quantity)
    values (v_order_id, v_item.product_id, v_prod.name, v_prod.price, v_item.qty);

    v_subtotal := v_subtotal + v_prod.price * v_item.qty;
  end loop;

  select (value #>> '{}')::numeric into v_fee_cfg  from public.settings where key = 'delivery_fee';
  select (value #>> '{}')::numeric into v_free_cfg from public.settings where key = 'free_delivery_from';
  v_fee := coalesce(v_fee_cfg, 0);
  if v_free_cfg is not null and v_subtotal >= v_free_cfg then
    v_fee := 0;
  end if;
  v_total := v_subtotal + v_fee;

  update public.orders
     set subtotal = v_subtotal, delivery_fee = v_fee, total = v_total
   where id = v_order_id
  returning order_number into v_num;

  return jsonb_build_object('order_number', v_num, 'total', v_total,
                            'payment_method', p_payment_method);
end;
$$;

revoke all on function public.place_order(text, text, text, text, text, jsonb, text, text) from public;
grant execute on function public.place_order(text, text, text, text, text, jsonb, text, text)
  to anon, authenticated;

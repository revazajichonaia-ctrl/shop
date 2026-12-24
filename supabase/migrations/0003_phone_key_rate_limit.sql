-- Applied 2026-12-21. Adds order rate limiting inside place_order.
-- Same phone written differently (+995 555..., 555 ..., (555)-...) counts as one number.
-- Limits: 5 orders / hour per phone number, 40 orders / minute for the whole shop.
-- Everything else in place_order is unchanged from 0001; see that file for the full body.
-- The relevant additions:

create or replace function public.phone_key(p text)
returns text language sql immutable set search_path = ''
as $$ select right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 9); $$;

create index orders_phone_key_created_idx on public.orders (public.phone_key(phone), created_at desc);

-- inside place_order, after the payment/items validation:
--   v_key text := public.phone_key(p_phone);
--   if (select count(*) from public.orders
--         where public.phone_key(phone) = v_key and created_at > now() - interval '1 hour') >= 5
--      or (select count(*) from public.orders
--            where created_at > now() - interval '1 minute') >= 40 then
--     raise exception 'RATE_LIMIT';
--   end if;
--
-- NOTE: the live database function includes this. To rebuild from scratch, re-run 0001,
-- then apply this change to place_order.

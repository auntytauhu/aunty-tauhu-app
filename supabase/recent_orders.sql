-- Recent orders for the customer form (migration "recent_orders", applied).
-- recent_orders(phone): public; last 3 direct, not-cancelled orders for that phone.
-- Returns only order no, date, delivery yes/no, outlet and items (menu id, filling, qty, name).
-- No name, no address, no price: delivery addresses are saved on the customer's own phone (localStorage), not served by phone number.
create or replace function public.recent_orders(p_phone text)
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(x order by x->>'at' desc), '[]'::jsonb) from (
    select jsonb_build_object('no', o.data->>'no', 'date', o.data->>'date', 'at', o.data->>'createdAt',
      'delivery', jsonb_typeof(o.data->'delivery') = 'object', 'loc', coalesce(o.data->>'loc','hq'),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i->>'menuId', 'opt', coalesce(i->>'opt',''), 'qty', (i->>'qty')::int, 'name', i->>'name')), '[]'::jsonb)
                from jsonb_array_elements(o.data->'items') i)) x
    from public.orders o
    where length(public.norm_phone(p_phone)) between 9 and 15
      and o.data->>'channel' = 'direct' and coalesce(o.data->>'status','') <> 'cancelled'
      and public.norm_phone(o.data->>'phone') = public.norm_phone(p_phone)
    order by (o.data->>'createdAt')::bigint desc nulls last limit 3) t;
$$;
revoke all on function public.recent_orders(text) from public;
grant execute on function public.recent_orders(text) to anon, authenticated;

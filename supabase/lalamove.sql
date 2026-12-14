-- ============================================================
-- Aunty Tauhu: delivery charge + Lalamove booking
-- Safe to run again. Run after schema.sql.
--
-- How it works
--   1) Customer pins the address on order.html. The "delivery" Edge Function
--      asks Lalamove for the price and saves a quote (delivery_quotes).
--      Customer charge = Lalamove price + buffer, rounded up, at least the minimum.
--   2) submit_order takes the quote, so the order arrives with the delivery
--      charge already set. The customer sees the full total and pays straight away.
--   3) On the delivery day staff tap "Book Lalamove". The function books the rider
--      and saves the booking in deliveries. The customer's tracking page
--      (track.html) shows the rider and the Lalamove live map link.
--
-- Settings live in kv id 'delivery' (owner edits them in the app).
-- mode = 'manual' keeps the old way (staff type the charge) until Lalamove is connected.
-- ============================================================

insert into public.kv (id, data, updated_at) values ('delivery', jsonb_build_object(
  'mode', 'manual',            -- 'manual' or 'lalamove'
  'buffer', 500,               -- sen added on top of the Lalamove price (RM5)
  'roundTo', 100,              -- round the customer charge up to RM1
  'minFee', 800,               -- lowest charge (RM8)
  'absorb', 500,               -- on the day: book without asking if Lalamove is at most this much above what the customer paid
  'service', 'MOTORCYCLE',
  'lead', 45,                  -- minutes before the chosen time that the rider should pick up
  'maxKm', 40,
  'pickupLat', 3.0068, 'pickupLng', 101.5987,
  'pickupAddress', '12-1 SP 3/5 Taman Saujana Puchong 47100 Puchong, Selangor'
), now()) on conflict (id) do nothing;

-- quotes shown to customers (only the Edge Function and submit_order touch these)
create table if not exists public.delivery_quotes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  lat double precision not null, lng double precision not null,
  address text not null,
  order_date date, order_time text,
  lm_price int not null,        -- sen, what Lalamove quoted
  fee int not null,             -- sen, what the customer pays
  distance_m int,
  used boolean not null default false);
alter table public.delivery_quotes enable row level security;
revoke all on public.delivery_quotes from anon, authenticated;
grant all on public.delivery_quotes to service_role;

-- Lalamove bookings, one per order (written only by the Edge Function)
create table if not exists public.deliveries (
  order_id text primary key,
  provider text not null default 'lalamove',
  lm_order_id text,
  status text,                  -- ASSIGNING_DRIVER, ON_GOING, PICKED_UP, COMPLETED, CANCELED, REJECTED, EXPIRED
  share_link text,
  price int,                    -- sen, Lalamove price when booked
  priority_fee int not null default 0,
  driver jsonb,                 -- {name, phone, plate}
  booked_by text,
  booked_at timestamptz,
  updated_at timestamptz not null default now(),
  log jsonb not null default '[]'::jsonb);
alter table public.deliveries enable row level security;
revoke all on public.deliveries from anon;
grant select on public.deliveries to authenticated;
grant all on public.deliveries to service_role;
drop policy if exists staff_read on public.deliveries;
create policy staff_read on public.deliveries for select to authenticated using (public.my_role() in ('owner', 'kitchen'));
grant select, update on public.orders to service_role;
grant select on public.kv, public.profiles to service_role;

-- order form: tell the page whether to pin the address and show a live charge
create or replace function public.order_form_info()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'menu', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.data->>'name', 'cat', m.data->>'cat', 'price', (m.data->>'price')::int)
              order by
                case m.data->>'cat' when 'Tauhu' then 0 when 'Popia' then 1 when 'Add-on' then 2 else 5 end,
                case when m.data->>'name' ~* '(small|kecil)' then 0 when m.data->>'name' ~* '(medium|sederhana)' then 1
                     when m.data->>'name' ~* '(big|large|besar)' then 2 when m.data->>'name' ~* '(frozen|beku)' then 3 else 4 end,
                (m.data->>'price')::int, m.data->>'name')
              from public.menu m where coalesce((m.data->>'active')::boolean, true)), '[]'::jsonb),
    'shop', (select jsonb_build_object('name', k.data->>'name', 'phone', k.data->>'phone') from public.kv k where k.id = 'business'),
    'delivery', (select jsonb_build_object('mode', coalesce(k.data->>'mode', 'manual'),
                   'pickupLat', (k.data->>'pickupLat')::float8, 'pickupLng', (k.data->>'pickupLng')::float8)
                 from public.kv k where k.id = 'delivery'),
    'today', to_char((now() at time zone 'Asia/Kuala_Lumpur')::date, 'YYYY-MM-DD'),
    'now', to_char(now() at time zone 'Asia/Kuala_Lumpur', 'HH24:MI'),
    'cutoff', '15:00');
$$;
revoke all on function public.order_form_info() from public;
grant execute on function public.order_form_info() to anon, authenticated;

create or replace function public.submit_order(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
  v_name text := btrim(coalesce(p->>'name', ''));
  v_phone text := btrim(coalesce(p->>'phone', ''));
  v_digits text := regexp_replace(coalesce(p->>'phone', ''), '\D', '', 'g');
  v_addr text := btrim(coalesce(p->>'address', ''));
  v_notes text := btrim(coalesce(p->>'notes', ''));
  v_del boolean := coalesce((p->>'delivery')::boolean, false);
  v_time text := btrim(coalesce(p->>'time', ''));
  v_mode text := coalesce((select k.data->>'mode' from public.kv k where k.id = 'delivery'), 'manual');
  v_opt text; v_quote record; v_delivery jsonb; v_fee int := 0; v_track text;
  v_date date; v_items jsonb := '[]'::jsonb; v_total int := 0;
  it jsonb; m record; q int; n int; v_no text; v_id text;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 60 then raise exception 'name' using errcode = 'P0001'; end if;
  if char_length(v_digits) < 9 or char_length(v_digits) > 15 or char_length(v_phone) > 20 then raise exception 'phone' using errcode = 'P0001'; end if;
  if v_del and (char_length(v_addr) < 10 or char_length(v_addr) > 300) then raise exception 'address' using errcode = 'P0001'; end if;
  if char_length(v_notes) > 300 then raise exception 'notes' using errcode = 'P0001'; end if;
  -- time slots: 9:00 AM to 6:00 PM, every hour
  if v_time not in ('9:00 AM','10:00 AM','11:00 AM','12:00 PM','1:00 PM','2:00 PM','3:00 PM','4:00 PM','5:00 PM','6:00 PM') then raise exception 'time' using errcode = 'P0001'; end if;
  begin v_date := (p->>'date')::date; exception when others then raise exception 'date' using errcode = 'P0001'; end;
  if v_date is null or v_date < v_today or v_date > v_today + 180 then raise exception 'date' using errcode = 'P0001'; end if;
  -- same-day orders: only until 3:00 PM, and only for a time that has not passed
  if v_date = v_today then
    if (now() at time zone 'Asia/Kuala_Lumpur')::time >= time '15:00' then raise exception 'same_day_closed' using errcode = 'P0001'; end if;
    if to_timestamp(v_time, 'HH12:MI AM')::time <= (now() at time zone 'Asia/Kuala_Lumpur')::time then raise exception 'time_passed' using errcode = 'P0001'; end if;
  end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 or jsonb_array_length(p->'items') > 40 then raise exception 'items' using errcode = 'P0001'; end if;
  for it in select * from jsonb_array_elements(p->'items') loop
    select id, data->>'name' as name, (data->>'price')::int as price, data->>'cat' as cat into m from public.menu where id = it->>'id' and coalesce((data->>'active')::boolean, true);
    if not found then raise exception 'items' using errcode = 'P0001'; end if;
    begin q := (it->>'qty')::int; exception when others then raise exception 'items' using errcode = 'P0001'; end;
    if q is null or q < 1 or q > 200 then raise exception 'items' using errcode = 'P0001'; end if;
    -- filling: Daging / Ayam / Veggie for every item except add-ons
    v_opt := btrim(coalesce(it->>'opt', ''));
    if lower(coalesce(m.cat, '')) like 'add%' then
      if v_opt <> '' then raise exception 'items' using errcode = 'P0001'; end if;
    elsif v_opt not in ('Daging','Ayam','Veggie') then raise exception 'filling' using errcode = 'P0001'; end if;
    if v_items @> jsonb_build_array(jsonb_build_object('menuId', m.id, 'opt', v_opt)) then raise exception 'items' using errcode = 'P0001'; end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('menuId', m.id, 'name', m.name || case when v_opt <> '' then ' - ' || v_opt else '' end, 'qty', q, 'price', m.price, 'opt', v_opt));
    v_total := v_total + q * m.price;
  end loop;
  -- delivery charge
  if v_del and v_mode = 'lalamove' then
    begin
      select * into v_quote from public.delivery_quotes
        where id = (p->>'quote_id')::uuid and not used and created_at > now() - interval '30 minutes' and order_date = v_date
        for update;
    exception when others then raise exception 'quote' using errcode = 'P0001'; end;
    if not found then raise exception 'quote' using errcode = 'P0001'; end if;
    update public.delivery_quotes set used = true where id = v_quote.id;
    v_fee := v_quote.fee;
    v_delivery := jsonb_build_object('fee', v_fee, 'address', v_addr, 'lat', v_quote.lat, 'lng', v_quote.lng,
      'mapAddress', v_quote.address, 'quoteId', v_quote.id, 'quotedLm', v_quote.lm_price, 'km', round(coalesce(v_quote.distance_m, 0) / 100.0) / 10);
  elsif v_del then
    v_delivery := jsonb_build_object('fee', 0, 'address', v_addr, 'feeTbc', true);
  end if;
  -- simple limits against spam
  if (select count(*) from public.orders where data->>'src' = 'form' and regexp_replace(data->>'phone', '\D', '', 'g') = v_digits
        and (data->>'createdAt')::bigint > (extract(epoch from now()) * 1000)::bigint - 86400000) >= 5 then raise exception 'too_many' using errcode = 'P0001'; end if;
  if (select count(*) from public.orders where data->>'src' = 'form'
        and (data->>'createdAt')::bigint > (extract(epoch from now()) * 1000)::bigint - 3600000) >= 40 then raise exception 'busy' using errcode = 'P0001'; end if;
  insert into public.counters (kind, n) values ('order_direct', 1) on conflict (kind) do update set n = public.counters.n + 1 returning public.counters.n into n;
  v_no := 'AT-' || lpad(n::text, 4, '0');
  v_id := 'web' || substr(md5(random()::text || clock_timestamp()::text), 1, 12);
  v_track := substr(md5(random()::text || clock_timestamp()::text || v_id), 1, 16);
  insert into public.orders (id, data, updated_at) values (v_id, jsonb_build_object(
    'id', v_id, 'channel', 'direct', 'no', v_no, 'createdAt', (extract(epoch from now()) * 1000)::bigint,
    'date', to_char(v_date, 'YYYY-MM-DD'), 'time', v_time, 'customer', v_name, 'phone', v_phone, 'notes', v_notes, 'items', v_items,
    'delivery', v_delivery, 'track', v_track,
    'status', 'new', 'paid', false, 'pending', true, 'src', 'form', 'by', 'Customer form'), now());
  begin perform public.notify_new_order(v_id); exception when others then null; end;
  return jsonb_build_object('no', v_no, 'total', v_total, 'fee', v_fee, 'feeSet', v_delivery is not null and not coalesce((v_delivery->>'feeTbc')::boolean, false),
    'date', to_char(v_date, 'YYYY-MM-DD'), 'time', v_time, 'delivery', v_del, 'track', v_track);
end $$;
revoke all on function public.submit_order(jsonb) from public;
grant execute on function public.submit_order(jsonb) to anon, authenticated;

-- customer tracking page: order no + secret key from the order link
create or replace function public.order_track(p_no text, p_key text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'no', o.data->>'no', 'id', o.id, 'date', o.data->>'date', 'time', o.data->>'time',
    'name', split_part(o.data->>'customer', ' ', 1),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', i->>'name', 'qty', (i->>'qty')::int, 'price', (i->>'price')::int)), '[]'::jsonb)
              from jsonb_array_elements(coalesce(o.data->'items', '[]'::jsonb)) i),
    'delivery', o.data->'delivery' is not null and jsonb_typeof(o.data->'delivery') = 'object',
    'fee', coalesce((o.data->'delivery'->>'fee')::int, 0),
    'feeTbc', coalesce((o.data->'delivery'->>'feeTbc')::boolean, false),
    'address', o.data->'delivery'->>'address',
    'paid', coalesce((o.data->>'paid')::boolean, false),
    'cancelled', o.data->>'status' = 'cancelled',
    'done', o.data->>'status' = 'collected',
    'lm', (select jsonb_build_object('status', d.status, 'link', d.share_link,
             'driver', case when d.driver is null then null else jsonb_build_object('name', d.driver->>'name', 'plate', d.driver->>'plate') end,
             'updated', d.updated_at)
           from public.deliveries d where d.order_id = o.id))
  from public.orders o
  where o.data->>'no' = p_no and o.data->>'track' = p_key and coalesce(p_key, '') <> ''
  limit 1;
$$;
revoke all on function public.order_track(text, text) from public;
grant execute on function public.order_track(text, text) to anon, authenticated;

-- Lalamove to vendors / suppliers (book_place in the delivery function).
-- Places are saved by the owner in kv 'delivery'.places; bookings go into deliveries with order_id 'place:<id>:<ms>'.
alter table public.deliveries add column if not exists meta jsonb;  -- {kind:'place', place, name, dir, loc, outlet, item, note, phone}

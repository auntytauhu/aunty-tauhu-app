// Aunty Tauhu delivery logic (Lalamove API v3). Kept apart from index.ts so it can be tested.
//
// Actions (POST JSON { action, ... }):
//   quote        public  map pin + date/time -> customer delivery charge (saves a quote)
//   track        public  order no + key -> refresh the Lalamove status for the tracking page
//   book         staff   book the rider for a paid delivery order (one tap on the day; now:true = rider comes now)
//   book_place   staff   book a rider now to / from a saved place (vendor DD, Kuekas, ayam supplier…); asks to confirm the price first
//   refresh      staff   get the latest rider/status from Lalamove
//   cancel       staff   cancel while Lalamove is still finding a rider
//   priority     staff   add a priority fee (tip) so a rider accepts faster
//   test         owner   check the Lalamove keys work
//   webhook_on   owner   tell Lalamove to send status updates to this function
//   (no action, body has eventType) = Lalamove webhook

export type Settings = {
  mode: string; buffer: number; roundTo: number; minFee: number; absorb: number; service: string;
  lead: number; maxKm: number; pickupLat: number; pickupLng: number; pickupAddress: string;
  outlets?: Outlet[];
  places?: Place[];
};
/** A saved Lalamove place (vendor or supplier). dir 'to' = send from our outlet to the place; 'from' = collect from the place to our outlet. */
export type Place = { id: string; name: string; address: string; lat: number; lng: number; contact?: string; phone?: string; note?: string; dir?: 'to' | 'from'; loc?: string; item?: string };
/** A shop the rider picks up from (HQ, Central Market kiosk). from = earliest time slot, e.g. "1:00 PM". */
export type Outlet = { id: string; name: string; address: string; lat: number; lng: number; phone?: string; from?: string; maps?: string };
export function outletOf(s: Settings, id?: string | null): Outlet {
  const list = Array.isArray(s.outlets) ? s.outlets : [];
  const hq: Outlet = list.find((o) => o.id === 'hq') || { id: 'hq', name: 'HQ', address: s.pickupAddress, lat: s.pickupLat, lng: s.pickupLng };
  const o = list.find((x) => x.id === (id || 'hq')) || hq;
  return { ...o, lat: Number(o.lat), lng: Number(o.lng) };
}
export type Delivery = {
  order_id: string; lm_order_id?: string | null; status?: string | null; share_link?: string | null; price?: number | null;
  priority_fee?: number; driver?: Record<string, unknown> | null; booked_by?: string | null; booked_at?: string | null;
  updated_at?: string; log?: unknown[]; meta?: Record<string, unknown> | null;
};
export type Deps = {
  lm: (method: string, path: string, body?: unknown) => Promise<{ status: number; json: any }>;
  lmReady: () => boolean;
  db: {
    settings(): Promise<Settings>;
    business(): Promise<{ name?: string; phone?: string }>;
    quotesSince(minutes: number): Promise<number>;
    insertQuote(q: Record<string, unknown>): Promise<string>;
    order(id: string): Promise<any | null>;
    orderByNo(no: string, key: string): Promise<any | null>;
    delivery(orderId: string): Promise<Delivery | null>;
    deliveryByLm(lmId: string): Promise<Delivery | null>;
    saveDelivery(d: Delivery): Promise<void>;
  };
  user: (authHeader: string | null) => Promise<{ name: string; role: string } | null>;
  now: () => number;
  selfUrl: string;
};

export const SLOTS = ['9:00 AM', '10:00 AM', '11:00 AM', '12:00 PM', '1:00 PM', '2:00 PM', '3:00 PM', '4:00 PM', '5:00 PM', '6:00 PM'];
const ACTIVE = ['ASSIGNING_DRIVER', 'ON_GOING', 'PICKED_UP'];
const FINAL_BAD = ['CANCELED', 'REJECTED', 'EXPIRED'];

class Fail extends Error { constructor(msg: string, public status = 400) { super(msg); } }

export const sen = (rm: string | number) => Math.round(Number(rm) * 100);
export const rmStr = (s: number) => (s / 100).toFixed(2);
export function e164(phone: string) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '6' + d;
  if (!d.startsWith('60')) d = '60' + d;
  return '+' + d;
}
export function km(aLat: number, aLng: number, bLat: number, bLng: number) {
  const r = (x: number) => (x * Math.PI) / 180, R = 6371;
  const dLat = r(bLat - aLat), dLng = r(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export function customerFee(lmSen: number, s: Settings) {
  const step = Math.max(1, s.roundTo || 1);
  return Math.max(s.minFee || 0, Math.ceil((lmSen + (s.buffer || 0)) / step) * step);
}
/** Malaysia date + slot ("2026-12-07", "11:00 AM") -> epoch ms */
export function slotMs(date: string, time: string) {
  const m = /^(\d+):(\d+) (AM|PM)$/.exec(time);
  if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const h = (Number(m[1]) % 12) + (m[3] === 'PM' ? 12 : 0);
  return Date.parse(`${date}T${String(h).padStart(2, '0')}:${m[2]}:00+08:00`);
}
/** When the rider should pick up: slot minus lead time. null = book now (immediate). */
export function pickupAt(date: string, time: string, lead: number, now: number) {
  const t = slotMs(date, time) - (lead || 0) * 60000;
  if (!isFinite(t) || t < now + 10 * 60000) return null; // too close: immediate order
  if (t > now + 29 * 86400000) return null;               // Lalamove schedules up to 30 days ahead: price it as now
  return new Date(t).toISOString();
}
function lmError(json: any, fallback: string) {
  const e = json?.errors?.[0];
  const id = String(e?.id || '');
  if (/ERR_OUT_OF_SERVICE_AREA|ERR_INVALID_LOCATION|OUT_OF_SERVICE/i.test(id)) return 'Sorry, Lalamove does not deliver to this address. Please choose self pick up or WhatsApp us.';
  if (/ERR_INSUFFICIENT_CREDIT|INSUFFICIENT/i.test(id)) return 'Lalamove wallet balance is too low. Please top up the Lalamove wallet, then try again.';
  if (/ERR_INVALID_SCHEDULE|SCHEDULE/i.test(id)) return 'Lalamove could not schedule that time. Try again closer to the delivery time.';
  return e?.message ? `${fallback} (Lalamove: ${e.message})` : fallback;
}

async function quoteLm(deps: Deps, s: Settings, from: Outlet, lat: number, lng: number, address: string, scheduleAt: string | null) {
  const body = {
    data: {
      ...(scheduleAt ? { scheduleAt } : {}),
      serviceType: s.service || 'MOTORCYCLE',
      language: 'en_MY',
      stops: [
        { coordinates: { lat: String(from.lat), lng: String(from.lng) }, address: from.address },
        { coordinates: { lat: String(lat), lng: String(lng) }, address },
      ],
      isRouteOptimized: false,
      item: { quantity: '1', weight: 'LESS_THAN_3_KG', categories: ['FOOD_DELIVERY'], handlingInstructions: ['KEEP_UPRIGHT'] },
    },
  };
  const r = await deps.lm('POST', '/v3/quotations', body);
  if (r.status >= 300 || !r.json?.data?.quotationId) throw new Fail(lmError(r.json, "Couldn't get the delivery charge right now. Please try again."), 502);
  const d = r.json.data;
  return {
    quotationId: String(d.quotationId),
    price: sen(d.priceBreakdown?.total ?? d.priceBreakdown?.totalExcludePriorityFee ?? 0),
    distance: Number(d.distance?.value ?? 0),
    stops: d.stops as { stopId: string }[],
  };
}

function logPush(d: Delivery, text: string, by: string, now: number) {
  const log = Array.isArray(d.log) ? d.log.slice(-30) : [];
  log.push({ at: new Date(now).toISOString(), text, by });
  d.log = log;
}

async function refreshFromLm(deps: Deps, d: Delivery, by = 'Lalamove') {
  if (!d.lm_order_id) return d;
  const r = await deps.lm('GET', `/v3/orders/${d.lm_order_id}`);
  if (r.status >= 300 || !r.json?.data) return d;
  const o = r.json.data;
  const before = d.status;
  d.status = o.status ?? d.status;
  d.share_link = o.shareLink ?? d.share_link;
  if (o.priceBreakdown?.total) d.price = sen(o.priceBreakdown.total) - (d.priority_fee || 0) || d.price;
  if (o.driverId && String(o.driverId) !== '0') {
    const dr = await deps.lm('GET', `/v3/orders/${d.lm_order_id}/drivers/${o.driverId}`);
    if (dr.status < 300 && dr.json?.data) {
      const x = dr.json.data;
      d.driver = { name: x.name ?? null, phone: x.phone ?? null, plate: x.plateNumber ?? null };
    }
  }
  d.updated_at = new Date(deps.now()).toISOString();
  if (before !== d.status) logPush(d, `Lalamove status: ${d.status}`, by, deps.now());
  await deps.db.saveDelivery(d);
  return d;
}

async function staff(deps: Deps, req: Request, owner = false) {
  const u = await deps.user(req.headers.get('authorization'));
  if (!u || !['owner', 'kitchen'].includes(u.role)) throw new Fail('Please log in again.', 401);
  if (owner && u.role !== 'owner') throw new Fail('Only the owner can do this.', 403);
  return u;
}
function needLm(deps: Deps) {
  if (!deps.lmReady()) throw new Fail('Lalamove is not connected yet. Add the Lalamove keys in Supabase first.', 503);
}

export async function handle(deps: Deps, req: Request, body: any): Promise<unknown> {
  // Lalamove webhook: never trust the body, just re-read the order from Lalamove
  if (!body?.action && body?.eventType) {
    const lmId = String(body?.data?.order?.orderId ?? body?.data?.orderId ?? '');
    if (lmId && deps.lmReady()) {
      const d = await deps.db.deliveryByLm(lmId);
      if (d) await refreshFromLm(deps, d);
    }
    return { ok: true };
  }
  const a = String(body?.action || '');

  if (a === 'quote') {
    needLm(deps);
    const s = await deps.db.settings();
    if (s.mode !== 'lalamove') throw new Fail('Delivery charge is set by Aunty Tauhu staff.');
    const lat = Number(body.lat), lng = Number(body.lng);
    const address = String(body.address ?? '').trim().slice(0, 300);
    const date = String(body.date ?? ''), time = String(body.time ?? '');
    if (!(lat > 0.8 && lat < 7.5 && lng > 99.5 && lng < 119.5)) throw new Fail('Please put the pin on your address on the map.');
    if (address.length < 5) throw new Fail('Please enter the full delivery address.');
    if (!SLOTS.includes(time) || !isFinite(slotMs(date, time))) throw new Fail('Please choose the date and time first.');
    const out = outletOf(s, String(body.loc || 'hq'));
    if (body.loc && out.id !== body.loc) throw new Fail('Please choose the outlet again.');
    if (out.from && slotMs(date, time) < slotMs(date, out.from)) throw new Fail(`${out.name} is open for orders from ${out.from}. Please choose a later time.`);
    const dist = km(out.lat, out.lng, lat, lng);
    if (dist > (s.maxKm || 40)) throw new Fail(`Sorry, this address is too far for delivery (about ${Math.round(dist)} km). Please choose self pick up or WhatsApp us.`);
    if ((await deps.db.quotesSince(10)) >= 150) throw new Fail('Many people are ordering right now. Please try again in a few minutes.', 429);
    const q = await quoteLm(deps, s, out, lat, lng, address, pickupAt(date, time, s.lead, deps.now()));
    const fee = customerFee(q.price, s);
    const id = await deps.db.insertQuote({ lat, lng, address, order_date: date, order_time: time, lm_price: q.price, fee, distance_m: q.distance || null, loc: out.id });
    return { quote_id: id, fee, km: q.distance ? Math.round(q.distance / 100) / 10 : Math.round(dist * 10) / 10 };
  }

  if (a === 'track') {
    const o = await deps.db.orderByNo(String(body.no ?? ''), String(body.key ?? ''));
    if (!o) throw new Fail('Order not found.', 404);
    const d = await deps.db.delivery(o.id);
    if (d && deps.lmReady() && ACTIVE.includes(String(d.status)) &&
        deps.now() - Date.parse(d.updated_at || '1970-01-01') > 45000) await refreshFromLm(deps, d);
    return { ok: true };
  }

  if (a === 'book') {
    const u = await staff(deps, req);
    needLm(deps);
    const s = await deps.db.settings();
    const o = await deps.db.order(String(body.order_id ?? ''));
    if (!o) throw new Fail('Order not found.', 404);
    const del = o.delivery;
    if (!del || typeof del !== 'object') throw new Fail('This order is self pick up.');
    if (o.status === 'cancelled') throw new Fail('This order is cancelled.');
    if (!(o.paid === true)) throw new Fail('Mark the order as Paid first.');
    if (!(Number(del.lat) && Number(del.lng))) throw new Fail('This order has no map pin (it came in before Lalamove was connected). Book it in the Lalamove app.');
    const old = await deps.db.delivery(o.id);
    if (old && old.lm_order_id && !FINAL_BAD.includes(String(old.status))) return { delivery: old, already: true };
    // now: true = the food is ready, rider comes straight away (no schedule)
    const at = body.now === true ? null : pickupAt(o.date, o.time, s.lead, deps.now());
    const out = outletOf(s, o.loc);
    const q = await quoteLm(deps, s, out, Number(del.lat), Number(del.lng), String(del.mapAddress || del.address), at);
    const charged = Number(del.fee || 0);
    if (q.price > charged + (s.absorb || 0) && !body.confirm) {
      return { need_confirm: true, price: q.price, charged, extra: q.price - charged };
    }
    const biz = await deps.db.business();
    // only the rider's note goes to Lalamove (the kitchen note stays in the app)
    const riderNote = String(del.note || '').trim();
    const remarks = [`Aunty Tauhu order ${o.no}`, String(del.address || ''), riderNote ? `Note: ${riderNote}` : ''].filter(Boolean).join('\n').slice(0, 1000);
    const r = await deps.lm('POST', '/v3/orders', {
      data: {
        quotationId: q.quotationId,
        // the staff phone of that outlet (Central Market staff change), else the business phone
        sender: { stopId: q.stops[0].stopId, name: `${biz.name || 'Aunty Tauhu'}${out.id !== 'hq' ? ` (${out.name})` : ''}`.slice(0, 60), phone: e164(out.phone || biz.phone || '0193111128') },
        recipients: [{ stopId: q.stops[1].stopId, name: String(o.customer || 'Customer').slice(0, 60), phone: e164(o.phone), remarks }],
        isPODEnabled: false,
        metadata: { orderNo: String(o.no) },
      },
    });
    if (r.status >= 300 || !r.json?.data?.orderId) throw new Fail(lmError(r.json, "Couldn't book Lalamove. Please try again or book in the Lalamove app."), 502);
    const lo = r.json.data;
    const d: Delivery = old || { order_id: o.id, log: [] };
    Object.assign(d, {
      lm_order_id: String(lo.orderId), status: lo.status || 'ASSIGNING_DRIVER', share_link: lo.shareLink || null,
      price: q.price, priority_fee: 0, driver: null, booked_by: u.name, booked_at: new Date(deps.now()).toISOString(),
      updated_at: new Date(deps.now()).toISOString(),
    });
    logPush(d, `Booked Lalamove RM${rmStr(q.price)}${at ? ` · pickup ${new Date(at).toLocaleTimeString('en-MY', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kuala_Lumpur' })}` : ' · now'} (customer paid RM${rmStr(charged)})`, u.name, deps.now());
    await deps.db.saveDelivery(d);
    return { delivery: d };
  }

  if (a === 'book_place') {
    const u = await staff(deps, req);
    needLm(deps);
    const s = await deps.db.settings();
    const pl = (Array.isArray(s.places) ? s.places : []).find((x) => x && x.id === String(body.place_id ?? ''));
    if (!pl) throw new Fail('This place is not saved. Ask the owner to add it.', 404);
    const lat = Number(pl.lat), lng = Number(pl.lng);
    if (!(lat > 0.8 && lat < 7.5 && lng > 99.5 && lng < 119.5)) throw new Fail(`${pl.name} has no map pin yet. Ask the owner to set the address on the map.`);
    if (String(pl.address || '').trim().length < 5) throw new Fail(`${pl.name} has no address yet.`);
    const out = outletOf(s, String(body.loc || pl.loc || 'hq'));
    const dir = pl.dir === 'from' ? 'from' : 'to';
    const placeStop = { id: '', name: String(pl.contact || pl.name), phone: String(pl.phone || ''), address: String(pl.address), lat, lng };
    const biz = await deps.db.business();
    const ourStop = { id: '', name: `${biz.name || 'Aunty Tauhu'}${out.id !== 'hq' ? ` (${out.name})` : ''}`, phone: String(out.phone || biz.phone || '0193111128'), address: out.address, lat: out.lat, lng: out.lng };
    const [A, B] = dir === 'to' ? [ourStop, placeStop] : [placeStop, ourStop];
    if (!A.phone.replace(/\D/g, '') || !B.phone.replace(/\D/g, '')) throw new Fail(`Add ${pl.name}'s phone number first (owner: Vendors → Lalamove places).`);
    const q = await quoteLm(deps, s, { ...out, id: out.id, address: A.address, lat: A.lat, lng: A.lng }, B.lat, B.lng, B.address, null);
    const limit = Math.round(Number(body.max ?? -1));
    if (!body.confirm || !(limit >= q.price)) return { need_confirm: true, price: q.price, place: pl.name, dir, from: dir === 'to' ? out.name : pl.name };
    const note = String(body.note ?? pl.note ?? '').trim().slice(0, 300);
    const item = String(body.item ?? pl.item ?? '').trim().slice(0, 200);
    const remarks = [`Aunty Tauhu${dir === 'to' ? ` to ${pl.name}` : ` from ${pl.name}`}`, item ? `Items: ${item}` : '', note ? `Note: ${note}` : ''].filter(Boolean).join('\n').slice(0, 1000);
    const r = await deps.lm('POST', '/v3/orders', {
      data: {
        quotationId: q.quotationId,
        sender: { stopId: q.stops[0].stopId, name: A.name.slice(0, 60), phone: e164(A.phone) },
        recipients: [{ stopId: q.stops[1].stopId, name: B.name.slice(0, 60), phone: e164(B.phone), remarks }],
        isPODEnabled: false,
        metadata: { place: String(pl.name).slice(0, 60) },
      },
    });
    if (r.status >= 300 || !r.json?.data?.orderId) throw new Fail(lmError(r.json, "Couldn't book Lalamove. Please try again or book in the Lalamove app."), 502);
    const lo = r.json.data;
    const now = deps.now();
    const d: Delivery = {
      order_id: `place:${pl.id}:${now}`, lm_order_id: String(lo.orderId), status: lo.status || 'ASSIGNING_DRIVER', share_link: lo.shareLink || null,
      price: q.price, priority_fee: 0, driver: null, booked_by: u.name, booked_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString(), log: [],
      meta: { kind: 'place', place: pl.id, name: pl.name, dir, loc: out.id, outlet: out.name, item, note, phone: pl.phone || '' },
    };
    logPush(d, `Booked Lalamove RM${rmStr(q.price)} · ${dir === 'to' ? `${out.name} → ${pl.name}` : `${pl.name} → ${out.name}`}`, u.name, now);
    await deps.db.saveDelivery(d);
    return { delivery: d };
  }

  if (a === 'refresh' || a === 'cancel' || a === 'priority') {
    const u = await staff(deps, req);
    needLm(deps);
    const d = await deps.db.delivery(String(body.order_id ?? ''));
    if (!d || !d.lm_order_id) throw new Fail('This order is not booked on Lalamove.');
    if (a === 'refresh') return { delivery: await refreshFromLm(deps, d, u.name) };
    if (a === 'cancel') {
      const r = await deps.lm('DELETE', `/v3/orders/${d.lm_order_id}`);
      if (r.status >= 300) throw new Fail(lmError(r.json, 'Lalamove would not cancel (a rider may already be on the way). Cancel in the Lalamove app.'), 502);
      d.status = 'CANCELED'; d.updated_at = new Date(deps.now()).toISOString();
      logPush(d, 'Lalamove booking cancelled', u.name, deps.now());
      await deps.db.saveDelivery(d);
      return { delivery: d };
    }
    const amt = Math.round(Number(body.amount));
    if (!(amt >= 1 && amt <= 30)) throw new Fail('Tip must be RM1 to RM30.');
    if (d.status !== 'ASSIGNING_DRIVER') throw new Fail('A rider has already accepted.');
    const r = await deps.lm('POST', `/v3/orders/${d.lm_order_id}/priority-fee`, { data: { priorityFee: String(amt) } });
    if (r.status >= 300) throw new Fail(lmError(r.json, "Couldn't add the tip."), 502);
    d.priority_fee = (d.priority_fee || 0) + amt * 100; d.updated_at = new Date(deps.now()).toISOString();
    logPush(d, `Priority fee +RM${amt}`, u.name, deps.now());
    await deps.db.saveDelivery(d);
    return { delivery: d };
  }

  if (a === 'test' || a === 'webhook_on') {
    await staff(deps, req, true);
    needLm(deps);
    if (a === 'test') {
      const r = await deps.lm('GET', '/v3/cities');
      if (r.status >= 300) throw new Fail(lmError(r.json, 'Lalamove keys did not work. Check the key, secret and sandbox/production setting.'), 502);
      return { ok: true };
    }
    const r = await deps.lm('PATCH', '/v3/webhook', { data: { url: deps.selfUrl } });
    if (r.status >= 300) throw new Fail(lmError(r.json, "Couldn't set the Lalamove webhook."), 502);
    return { ok: true, url: deps.selfUrl };
  }

  throw new Fail('Unknown action.');
}

export async function serve(deps: Deps, req: Request): Promise<Response> {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
  const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return out({ ok: true });
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  try {
    return out(await handle(deps, req, body));
  } catch (e) {
    if (e instanceof Fail) return out({ error: e.message }, e.status);
    console.error(e);
    return out({ error: 'Something went wrong. Please try again.' }, 500);
  }
}

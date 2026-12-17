// Run: tsx tests/delivery.test.mts   (fake Lalamove + fake database, no internet needed)
import assert from 'node:assert/strict';
import { handle, customerFee, pickupAt, e164, slotMs, type Deps, type Delivery } from '../supabase/functions/delivery/handler.ts';

const S = { mode: 'lalamove', buffer: 500, roundTo: 100, minFee: 800, absorb: 500, service: 'MOTORCYCLE', lead: 45, maxKm: 40,
  pickupLat: 3.0068, pickupLng: 101.5987, pickupAddress: 'HQ',
  outlets: [{ id: 'hq', name: 'HQ Saujana Puchong', address: 'HQ', lat: 3.0068, lng: 101.5987, phone: '', from: '' },
    { id: 'cm', name: 'Kiosk KW07, Central Market', address: 'Santa Grand Classic Hotel, Lebuh Pudu', lat: 3.14605, lng: 101.6958, phone: '011-2222 3333', from: '1:00 PM' }],
  places: [{ id: 'dd', name: 'DD', address: 'DD Cafe, Jalan Kenari, Puchong', lat: 3.03, lng: 101.62, contact: 'Kak Dee', phone: '017-555 6666', note: 'Pass to cashier', dir: 'to' as const, item: '10 packs tauhu' },
    { id: 'ayam', name: 'Ayam supplier', address: 'Pasar Borong Selangor, Seri Kembangan', lat: 3.02, lng: 101.70, phone: '013-777 8888', dir: 'from' as const },
    { id: 'kk', name: 'Kuekas', address: '', lat: 0, lng: 0, phone: '' }] };
let NOW = Date.parse('2026-12-07T01:00:00Z'); // 9:00 AM Malaysia

function setup(over: Partial<{ price: string; lmReady: boolean; role: string; status: number }> = {}) {
  const calls: { method: string; path: string; body: any }[] = [];
  const quotes: any[] = [];
  const dels = new Map<string, Delivery>();
  const orders: Record<string, any> = {
    o1: { id: 'o1', no: 'AT-0100', date: '2026-12-07', time: '3:00 PM', customer: 'Siti Aminah', phone: '012-345 6789', notes: 'leave the box empty',
      paid: true, status: 'new', track: 'k1', delivery: { fee: 2400, address: '50 Jalan PJS 2D/7', lat: 3.08, lng: 101.62, mapAddress: 'PJS 2D/7, Petaling Jaya', note: 'call first' } },
    o2: { id: 'o2', no: 'AT-0101', date: '2026-12-07', time: '3:00 PM', customer: 'Ali', phone: '0123456789', paid: false, status: 'new', delivery: { fee: 2400, address: 'x', lat: 3.08, lng: 101.62 } },
    o3: { id: 'o3', no: 'AT-0102', date: '2026-12-07', time: '3:00 PM', customer: 'Ali', phone: '0123456789', paid: true, status: 'new', delivery: { fee: 0, feeTbc: true, address: 'old order' } },
    o5: { id: 'o5', no: 'AT-0104', date: '2026-12-07', time: '3:00 PM', customer: 'Mei', phone: '0123456789', paid: true, status: 'new', loc: 'cm', delivery: { fee: 2400, address: 'z', lat: 3.15, lng: 101.70 } },
    o4: { id: 'o4', no: 'AT-0103', date: '2026-12-07', time: '9:30 AM', customer: 'Ah Kow', phone: '0123456789', paid: true, status: 'new', delivery: { fee: 1000, address: 'y', lat: 3.08, lng: 101.62 } },
  };
  let price = over.price ?? '18.40';
  const deps: Deps = {
    lmReady: () => over.lmReady ?? true,
    async lm(method, path, body) {
      calls.push({ method, path, body });
      if (path === '/v3/quotations') return { status: 201, json: { data: { quotationId: 'Q' + calls.length, priceBreakdown: { total: price, currency: 'MYR' },
        distance: { value: '12345', unit: 'm' }, stops: [{ stopId: 'S1' }, { stopId: 'S2' }] } } };
      if (path === '/v3/orders') return { status: over.status ?? 201, json: over.status ? { errors: [{ id: 'ERR_INSUFFICIENT_CREDIT', message: 'no money' }] }
        : { data: { orderId: 'LM1', status: 'ASSIGNING_DRIVER', shareLink: 'https://share.lalamove.com/x' } } };
      if (path === '/v3/orders/LM1' && method === 'GET') return { status: 200, json: { data: { orderId: 'LM1', status: 'ON_GOING', driverId: '77', shareLink: 'https://share.lalamove.com/x', priceBreakdown: { total: '18.40' } } } };
      if (path === '/v3/orders/LM1/drivers/77') return { status: 200, json: { data: { name: 'Rider Ahmad', phone: '+60111', plateNumber: 'VAB 1234' } } };
      if (path === '/v3/orders/LM1' && method === 'DELETE') return { status: 204, json: null };
      if (path.endsWith('/priority-fee')) return { status: 200, json: { data: {} } };
      return { status: 404, json: { errors: [{ id: 'NOT_FOUND' }] } };
    },
    db: {
      settings: async () => ({ ...S }),
      business: async () => ({ name: 'Aunty Tauhu Enterprise', phone: '019-311 1128' }),
      quotesSince: async () => quotes.length,
      insertQuote: async (q) => { quotes.push(q); return 'uuid-' + quotes.length; },
      order: async (id) => orders[id] || null,
      orderByNo: async (no, key) => Object.values(orders).find((o: any) => o.no === no && o.track === key) || null,
      delivery: async (id) => dels.get(id) || null,
      deliveryByLm: async (lm) => [...dels.values()].find((d) => d.lm_order_id === lm) || null,
      saveDelivery: async (d) => { dels.set(d.order_id, JSON.parse(JSON.stringify(d))); },
    },
    user: async (h) => (h ? { name: 'Kak Yah', role: over.role ?? 'kitchen' } : null),
    now: () => NOW,
    selfUrl: 'https://x.supabase.co/functions/v1/delivery',
  };
  const req = (auth = true) => new Request('https://x', { method: 'POST', headers: auth ? { authorization: 'Bearer t' } : {} });
  return { deps, calls, quotes, dels, orders, req, setPrice: (p: string) => { price = p; } };
}
const rejects = async (p: Promise<unknown>, re: RegExp) => { await assert.rejects(p, (e: any) => re.test(e.message)); };
let n = 0; const t = async (name: string, f: () => Promise<void>) => { await f(); n++; console.log('ok -', name); };

await t('fee rule: price + RM5, round up to RM1, min RM8', async () => {
  assert.equal(customerFee(1840, S), 2400);
  assert.equal(customerFee(1900, S), 2400);
  assert.equal(customerFee(200, S), 800);
  assert.equal(customerFee(1901, S), 2500);
});
await t('phone to +60', async () => {
  assert.equal(e164('012-345 6789'), '+60123456789');
  assert.equal(e164('60193111128'), '+60193111128');
  assert.equal(e164('+60 19-311 1128'), '+60193111128');
});
await t('pickup time = slot minus 45 min (Malaysia time)', async () => {
  assert.equal(slotMs('2026-12-07', '3:00 PM'), Date.parse('2026-12-07T07:00:00Z'));
  assert.equal(pickupAt('2026-12-07', '3:00 PM', 45, NOW), '2026-12-07T06:15:00.000Z');
  assert.equal(pickupAt('2026-12-07', '9:00 AM', 45, NOW), null); // already past -> now
  assert.equal(pickupAt('2027-03-01', '3:00 PM', 45, NOW), null); // > 30 days -> priced as now
});
await t('quote: customer charge saved, Lalamove asked with pickup time', async () => {
  const x = setup();
  const r: any = await handle(x.deps, x.req(false), { action: 'quote', lat: 3.08, lng: 101.62, address: 'PJS 2D/7, Petaling Jaya', date: '2026-12-08', time: '11:00 AM' });
  assert.equal(r.fee, 2400); assert.equal(r.quote_id, 'uuid-1'); assert.equal(r.km, 12.3);
  assert.equal(x.quotes[0].lm_price, 1840); assert.equal(x.quotes[0].fee, 2400);
  assert.equal(x.calls[0].body.data.scheduleAt, '2026-12-08T02:15:00.000Z');
  assert.equal(x.calls[0].body.data.stops[0].address, 'HQ');
});
await t('quote: rejects bad pin, too far, missing slot, not connected', async () => {
  const x = setup();
  await rejects(handle(x.deps, x.req(false), { action: 'quote', lat: 0, lng: 0, address: 'abcdef', date: '2026-12-08', time: '11:00 AM' }), /pin/);
  await rejects(handle(x.deps, x.req(false), { action: 'quote', lat: 5.4, lng: 100.3, address: 'Penang here', date: '2026-12-08', time: '11:00 AM' }), /too far/);
  await rejects(handle(x.deps, x.req(false), { action: 'quote', lat: 3.08, lng: 101.62, address: 'PJS 2D/7', date: '2026-12-08', time: '7:00 PM' }), /date and time/);
  const y = setup({ lmReady: false });
  await rejects(handle(y.deps, y.req(false), { action: 'quote', lat: 3.08, lng: 101.62, address: 'PJS 2D/7', date: '2026-12-08', time: '11:00 AM' }), /not connected/);
});
await t('book: needs login, paid, map pin', async () => {
  const x = setup();
  await rejects(handle(x.deps, x.req(false), { action: 'book', order_id: 'o1' }), /log in/);
  await rejects(handle(x.deps, x.req(), { action: 'book', order_id: 'o2' }), /Paid first/);
  await rejects(handle(x.deps, x.req(), { action: 'book', order_id: 'o3' }), /no map pin/);
});
await t('book: one tap books a scheduled rider and saves tracking link', async () => {
  const x = setup();
  const r: any = await handle(x.deps, x.req(), { action: 'book', order_id: 'o1' });
  assert.equal(r.delivery.lm_order_id, 'LM1'); assert.equal(r.delivery.share_link, 'https://share.lalamove.com/x');
  assert.equal(r.delivery.booked_by, 'Kak Yah');
  const q = x.calls.find((c) => c.path === '/v3/quotations')!; assert.equal(q.body.data.scheduleAt, '2026-12-07T06:15:00.000Z');
  const o = x.calls.find((c) => c.path === '/v3/orders')!;
  assert.equal(o.body.data.quotationId, 'Q1');
  assert.deepEqual(o.body.data.sender, { stopId: 'S1', name: 'Aunty Tauhu Enterprise', phone: '+60193111128' });
  assert.equal(o.body.data.recipients[0].phone, '+60123456789');
  assert.match(o.body.data.recipients[0].remarks, /AT-0100[\s\S]*call first/);
  assert.doesNotMatch(o.body.data.recipients[0].remarks, /leave the box empty/); // kitchen note stays in the app
  // second tap does not double book
  const r2: any = await handle(x.deps, x.req(), { action: 'book', order_id: 'o1' });
  assert.equal(r2.already, true); assert.equal(x.calls.filter((c) => c.path === '/v3/orders').length, 1);
});
await t('book now: food ready -> rider now even for a later slot', async () => {
  const x = setup();
  const r: any = await handle(x.deps, x.req(), { action: 'book', order_id: 'o1', now: true });
  const q = x.calls.find((c) => c.path === '/v3/quotations')!; assert.equal(q.body.data.scheduleAt, undefined);
  assert.equal(r.delivery.lm_order_id, 'LM1'); assert.match(JSON.stringify(r.delivery.log), /now/);
});
await t('book: slot soon -> rider now (no schedule)', async () => {
  const x = setup();
  await handle(x.deps, x.req(), { action: 'book', order_id: 'o4' });
  assert.equal(x.calls[0].body.data.scheduleAt, undefined);
});
await t('book: price jumped more than RM5 over what customer paid -> ask first', async () => {
  const x = setup({ price: '30.00' });
  const r: any = await handle(x.deps, x.req(), { action: 'book', order_id: 'o1' });
  assert.equal(r.need_confirm, true); assert.equal(r.extra, 600);
  assert.equal(x.calls.filter((c) => c.path === '/v3/orders').length, 0);
  const r2: any = await handle(x.deps, x.req(), { action: 'book', order_id: 'o1', confirm: true });
  assert.equal(r2.delivery.price, 3000);
});
await t('book: price up but within RM5 -> books without asking', async () => {
  const x = setup({ price: '29.00' });
  const r: any = await handle(x.deps, x.req(), { action: 'book', order_id: 'o1' });
  assert.equal(r.delivery.lm_order_id, 'LM1');
});
await t('book: wallet empty -> clear message', async () => {
  const x = setup({ status: 422 });
  await rejects(handle(x.deps, x.req(), { action: 'book', order_id: 'o1' }), /top up/);
});
await t('refresh + webhook + track update rider details', async () => {
  const x = setup();
  await handle(x.deps, x.req(), { action: 'book', order_id: 'o1' });
  const r: any = await handle(x.deps, x.req(), { action: 'refresh', order_id: 'o1' });
  assert.equal(r.delivery.status, 'ON_GOING'); assert.deepEqual(r.delivery.driver, { name: 'Rider Ahmad', phone: '+60111', plate: 'VAB 1234' });
  const y = setup(); await handle(y.deps, y.req(), { action: 'book', order_id: 'o1' });
  await handle(y.deps, y.req(false), { eventType: 'ORDER_STATUS_CHANGED', data: { order: { orderId: 'LM1', status: 'ON_GOING' } } });
  assert.equal(y.dels.get('o1')!.status, 'ON_GOING');
  const z = setup(); await handle(z.deps, z.req(), { action: 'book', order_id: 'o1' });
  NOW += 60000;
  await handle(z.deps, z.req(false), { action: 'track', no: 'AT-0100', key: 'k1' });
  assert.equal(z.dels.get('o1')!.driver!.name, 'Rider Ahmad');
  await rejects(handle(z.deps, z.req(false), { action: 'track', no: 'AT-0100', key: 'bad' }), /not found/);
  NOW -= 60000;
});
await t('cancel, tip, owner-only test', async () => {
  const x = setup();
  await handle(x.deps, x.req(), { action: 'book', order_id: 'o1' });
  const tip: any = await handle(x.deps, x.req(), { action: 'priority', order_id: 'o1', amount: 3 });
  assert.equal(tip.delivery.priority_fee, 300);
  const c: any = await handle(x.deps, x.req(), { action: 'cancel', order_id: 'o1' });
  assert.equal(c.delivery.status, 'CANCELED');
  // after cancel, booking again is allowed
  const again: any = await handle(x.deps, x.req(), { action: 'book', order_id: 'o1' });
  assert.equal(again.delivery.status, 'ASSIGNING_DRIVER');
  await rejects(handle(x.deps, x.req(), { action: 'test' }), /Only the owner/);
  const o = setup({ role: 'owner' });
  await rejects(handle(o.deps, o.req(), { action: 'test' }), /keys did not work/); // fake /v3/cities = 404
});
await t('Central Market outlet: quote + booking pick up at Santa Grand, sender = kiosk staff phone; before 1 PM refused', async () => {
  const x = setup();
  const q: any = await handle(x.deps, x.req(false), { action: 'quote', loc: 'cm', lat: 3.15, lng: 101.70, address: 'Jalan Ampang 1', date: '2026-12-07', time: '3:00 PM' });
  assert.equal(x.quotes[0].loc, 'cm');
  assert.equal(x.calls[0].body.data.stops[0].address, 'Santa Grand Classic Hotel, Lebuh Pudu');
  assert.equal(x.calls[0].body.data.stops[0].coordinates.lat, '3.14605');
  assert.ok(q.km > 0);
  await rejects(handle(x.deps, x.req(false), { action: 'quote', loc: 'cm', lat: 3.15, lng: 101.70, address: 'Jalan Ampang 1', date: '2026-12-07', time: '11:00 AM' }), /from 1:00 PM/);
  const b: any = await handle(x.deps, x.req(), { action: 'book', order_id: 'o5' });
  const o = x.calls.find((c) => c.path === '/v3/orders')!;
  assert.equal(o.body.data.sender.phone, '+601122223333');
  assert.match(o.body.data.sender.name, /Central Market/);
  assert.equal(b.delivery.lm_order_id, 'LM1');
  const qb = x.calls.filter((c) => c.path === '/v3/quotations').pop()!;
  assert.equal(qb.body.data.stops[0].address, 'Santa Grand Classic Hotel, Lebuh Pudu');
});

await t('book_place: staff sees the price first, then books HQ -> DD with contact, items and note', async () => {
  const x = setup({ price: '14.50' });
  await rejects(handle(x.deps, x.req(false), { action: 'book_place', place_id: 'dd' }), /log in/);
  const r: any = await handle(x.deps, x.req(), { action: 'book_place', place_id: 'dd' });
  assert.equal(r.need_confirm, true); assert.equal(r.price, 1450); assert.equal(r.dir, 'to');
  assert.equal(x.calls.filter((c) => c.path === '/v3/orders').length, 0);
  assert.equal(x.calls[0].body.data.scheduleAt, undefined); // rider now
  assert.equal(x.calls[0].body.data.stops[0].address, 'HQ');
  // price went up since staff saw it -> ask again
  x.setPrice('16.00');
  const r1: any = await handle(x.deps, x.req(), { action: 'book_place', place_id: 'dd', confirm: true, max: 1450 });
  assert.equal(r1.need_confirm, true); assert.equal(r1.price, 1600);
  const r2: any = await handle(x.deps, x.req(), { action: 'book_place', place_id: 'dd', confirm: true, max: 1600, item: '12 packs tauhu' });
  assert.equal(r2.delivery.lm_order_id, 'LM1'); assert.match(r2.delivery.order_id, /^place:dd:/);
  assert.equal(r2.delivery.meta.name, 'DD'); assert.equal(r2.delivery.booked_by, 'Kak Yah');
  const o = x.calls.find((c) => c.path === '/v3/orders')!;
  assert.deepEqual(o.body.data.sender, { stopId: 'S1', name: 'Aunty Tauhu Enterprise', phone: '+60193111128' });
  assert.equal(o.body.data.recipients[0].name, 'Kak Dee'); assert.equal(o.body.data.recipients[0].phone, '+60175556666');
  assert.match(o.body.data.recipients[0].remarks, /to DD[\s\S]*12 packs tauhu[\s\S]*Pass to cashier/);
  // refresh / cancel work on the place booking too
  const id = r2.delivery.order_id;
  const r3: any = await handle(x.deps, x.req(), { action: 'refresh', order_id: id });
  assert.equal(r3.delivery.status, 'ON_GOING'); assert.equal(r3.delivery.meta.name, 'DD');
});
await t('book_place: collect from supplier (pickup there, drop at HQ); missing pin/phone refused', async () => {
  const x = setup({ price: '20.00' });
  const r: any = await handle(x.deps, x.req(), { action: 'book_place', place_id: 'ayam', confirm: true, max: 2000 });
  const q = x.calls.find((c) => c.path === '/v3/quotations')!;
  assert.equal(q.body.data.stops[0].address, 'Pasar Borong Selangor, Seri Kembangan'); assert.equal(q.body.data.stops[1].address, 'HQ');
  const o = x.calls.find((c) => c.path === '/v3/orders')!;
  assert.equal(o.body.data.sender.phone, '+60137778888'); assert.equal(o.body.data.recipients[0].phone, '+60193111128');
  assert.equal(r.delivery.meta.dir, 'from');
  await rejects(handle(x.deps, x.req(), { action: 'book_place', place_id: 'kk' }), /no map pin/);
  await rejects(handle(x.deps, x.req(), { action: 'book_place', place_id: 'nope' }), /not saved/);
  // from Central Market kiosk
  const y = setup();
  await handle(y.deps, y.req(), { action: 'book_place', place_id: 'dd', loc: 'cm', confirm: true, max: 5000 });
  const o2 = y.calls.find((c) => c.path === '/v3/orders')!;
  assert.match(o2.body.data.sender.name, /Central Market/); assert.equal(o2.body.data.sender.phone, '+60112222333' + '3');
});
console.log(`\n${n} tests passed`);

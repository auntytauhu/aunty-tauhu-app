// Click-through tests for order.html, track.html and the staff Pre-orders tab.
// Run: NODE_PATH=$(npm root -g) node tests/e2e/run.mjs   (no internet: Supabase + Leaflet are faked)
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const FAKE_SB = fs.readFileSync(path.join(ROOT, 'tests/e2e/fake-supabase.js'), 'utf8');
const FAKE_L = fs.readFileSync(path.join(ROOT, 'tests/e2e/fake-leaflet.js'), 'utf8');
const SHOTS = path.join(ROOT, 'tests/e2e/shots'); fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/json', '.css': 'text/css' };
const klToday = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);

const browser = await chromium.launch();
let n = 0; const ok = (m) => { n++; console.log('ok -', m); };

async function newPage(init) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Kuala_Lumpur',
    geolocation: { latitude: 3.0801, longitude: 101.6205 }, permissions: ['geolocation'], serviceWorkers: 'block' });
  await ctx.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.host === 'app.test') {
      const f = path.join(ROOT, decodeURIComponent(u.pathname));
      if (fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'application/octet-stream' });
      return route.fulfill({ status: 404, body: '' });
    }
    if (u.host === 'cdn.jsdelivr.net' && u.pathname.includes('supabase-js')) return route.fulfill({ body: FAKE_SB, contentType: 'text/javascript' });
    if (u.host === 'cdnjs.cloudflare.com' && u.pathname.endsWith('leaflet.min.js')) return route.fulfill({ body: FAKE_L, contentType: 'text/javascript' });
    if (u.host === 'cdnjs.cloudflare.com') return route.fulfill({ body: '', contentType: 'text/css' });
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(init);
  return { page, errors, ctx };
}

const MENU = [{ id: 'm1', name: 'Tauhu Small', cat: 'Tauhu', price: 1200 }, { id: 'm2', name: 'Popia Small', cat: 'Popia', price: 1000 }, { id: 'm9', name: 'Extra Kuah', cat: 'Add-on', price: 200 }];
const formInit = (mode, quote) => `window.__rpc={order_form_info:()=>({menu:${JSON.stringify(MENU)},shop:{name:'Aunty Tauhu Enterprise',phone:'019-311 1128'},delivery:{mode:'${mode}',pickupLat:3.0068,pickupLng:101.5987},today:'2026-12-07',now:'09:00',cutoff:'15:00'}),
  submit_order:(a)=>{window.__sent=a.p;if('${mode}'==='lalamove'&&a.p.delivery&&a.p.quote_id!=='q1')throw new Error('quote');return{no:'AT-0200',total:2400,fee:a.p.delivery?(${mode === 'lalamove'}?2400:0):0,feeSet:${mode === 'lalamove'}&&a.p.delivery,date:a.p.date,time:a.p.time,delivery:a.p.delivery,track:'abc123'};}};
  window.__fn=async(b)=>{window.__quotes=(window.__quotes||0)+1;${quote}};`;

// ---------- order form, Lalamove mode ----------
{
  const { page, errors } = await newPage(formInit('lalamove', `return b.address.includes('Penang')?{error:'Sorry, this address is too far for delivery (about 300 km).'}:{quote_id:'q1',fee:2400,km:12.3};`));
  await page.goto('https://app.test/order.html');
  await page.locator('#sName').fill('Siti Aminah'); await page.locator('#sPhone').fill('12-345 6789');
  await page.locator('[data-a="start"]').click();
  await page.locator('[data-a="pick"][data-id="m1"]').click();
  await page.locator('[data-a="inc"][data-id="m1|Ayam"]').click();
  await page.locator('[data-a="inc"][data-id="m1|Ayam"]').click();
  await page.locator('.sheet [data-a="close"]').click();
  await page.locator('[data-a="del"][data-id="1"]').click();
  assert.equal(await page.locator('#mapBox').count(), 1);
  assert.match(await page.locator('#feeLine').innerText(), /put the pin/);
  ok('delivery shows the map and asks for a pin');
  await page.locator('[data-a="here"]').click();
  await page.waitForFunction(() => window.__pin);
  assert.match(await page.locator('#feeLine').innerText(), /choose the time/);
  await page.locator('[data-a="time"][data-id="11:00 AM"]').click();
  await page.locator('#fAddr').fill('50 Jalan PJS 2D/7 Taman Medan 46000 PJ');
  await page.waitForFunction(() => /RM24\.00/.test(document.querySelector('#feeLine')?.innerText || ''));
  assert.match(await page.locator('#feeLine').innerText(), /12\.3 km/);
  assert.equal(await page.locator('#tot').innerText(), 'RM48.00'); // 2 x 12 + 24
  assert.match(await page.locator('.bar small').innerText(), /delivery RM24\.00/);
  ok('pin + time + address → delivery charge RM24 shown, total includes it');
  // qty change keeps the map + quote
  await page.locator('[data-a="pick"][data-id="m1"]').click();
  await page.locator('[data-a="inc"][data-id="m1|Ayam"]').click();
  await page.locator('.sheet [data-a="close"]').click();
  assert.equal(await page.locator('#tot').innerText(), 'RM60.00');
  assert.equal(await page.locator('#mapBox').count(), 1);
  const q1 = await page.evaluate(() => window.__quotes);
  // moving the pin asks again
  await page.evaluate(() => { window.__map.fire('click', { latlng: { lat: 3.09, lng: 101.63 } }); });
  await page.waitForFunction((q) => window.__quotes > q, q1);
  ok('map stays when items change; moving the pin re-checks the charge');
  await page.screenshot({ path: path.join(SHOTS, 'order-lalamove.png'), fullPage: true });
  await page.waitForFunction(() => /RM24\.00/.test(document.querySelector('#feeLine')?.innerText || ''));
  await page.locator('[data-a="review"]').click();
  assert.match(await page.locator('#app').innerText(), /Review your order[\s\S]*Siti Aminah[\s\S]*RM60\.00/);
  ok('review page shows the order before paying');
  await page.locator('[data-a="send"]').click();
  await page.waitForSelector('text=Order AT-0200 received');
  const sent = await page.evaluate(() => window.__sent);
  assert.equal(sent.quote_id, 'q1'); assert.equal(sent.delivery, true);
  const body = await page.locator('#app').innerText();
  assert.match(body, /Please pay RM48\.00/); // fake server returns items 24 + fee 24
  assert.match(body, /Maybank 5623 4860 3461/);
  const wa = decodeURIComponent(await page.locator('#waBtn').getAttribute('href'));
  assert.match(wa, /^https:\/\/wa\.me\/60193111128/);
  assert.match(wa, /I have paid for order AT-0200/); assert.match(wa, /track\.html\?o=AT-0200&k=abc123/);
  assert.equal(await page.locator('a[href*="track.html?o=AT-0200&k=abc123"]').count(), 1);
  assert.equal(page.url(), 'https://app.test/order.html'); // did not jump to WhatsApp
  await page.screenshot({ path: path.join(SHOTS, 'order-pay.png'), fullPage: true });
  ok('place order → pay screen with total, DuitNow QR, WhatsApp receipt + tracking link');
  assert.deepEqual(errors, []);
}
// ---------- too far ----------
{
  const { page } = await newPage(formInit('lalamove', `return b.address.includes('Penang')?{error:'Sorry, this address is too far for delivery (about 300 km).'}:{quote_id:'q1',fee:2400,km:12.3};`));
  await page.goto('https://app.test/order.html');
  await page.locator('#sName').fill('Ali'); await page.locator('#sPhone').fill('123456789');
  await page.locator('[data-a="start"]').click();
  await page.locator('[data-a="pick"][data-id="m1"]').click();
  await page.locator('[data-a="inc"][data-id="m1|Ayam"]').click();
  await page.locator('.sheet [data-a="close"]').click();
  await page.locator('[data-a="del"][data-id="1"]').click();
  await page.locator('[data-a="here"]').click();
  await page.locator('[data-a="time"][data-id="11:00 AM"]').click();
  await page.locator('#fAddr').fill('Jalan Burma, Penang 10050');
  await page.waitForSelector('.fee.bad');
  assert.match(await page.locator('#feeLine').innerText(), /too far/);
  await page.locator('[data-a="review"]').click();
  assert.match(await page.locator('#err').innerText(), /wait for the delivery charge/);
  assert.equal(await page.evaluate(() => window.__sent), undefined);
  ok('too far → clear message, order cannot be sent without a charge');
  // pickup in Lalamove mode → pay screen too
  await page.locator('[data-a="del"][data-id="0"]').click();
  await page.locator('[data-a="review"]').click();
  await page.locator('[data-a="send"]').click();
  await page.waitForSelector('text=Order AT-0200 received');
  assert.match(await page.locator('#app').innerText(), /Please pay RM24\.00/);
  ok('self pick up → pay screen straight away');
}
// ---------- manual mode unchanged ----------
{
  const { page, errors } = await newPage(formInit('manual', 'return {error:"x"};'));
  await page.goto('https://app.test/order.html');
  await page.locator('#sName').fill('Ali'); await page.locator('#sPhone').fill('123456789');
  await page.locator('[data-a="start"]').click();
  await page.locator('[data-a="pick"][data-id="m1"]').click();
  await page.locator('[data-a="inc"][data-id="m1|Daging"]').click();
  await page.locator('.sheet [data-a="close"]').click();
  await page.locator('[data-a="del"][data-id="1"]').click();
  assert.equal(await page.locator('#mapBox').count(), 0);
  assert.match(await page.locator('#app').innerText(), /We will reply on WhatsApp with the charge/);
  assert.equal(await page.locator('[data-a="review"]').innerText(), 'Review order');
  await page.locator('[data-a="time"][data-id="2:00 PM"]').click();
  await page.locator('#fAddr').fill('50 Jalan PJS 2D/7 Taman Medan');
  await page.locator('[data-a="review"]').click();
  assert.equal(await page.locator('[data-a="send"]').innerText(), 'Confirm & send');
  await page.locator('[data-a="send"]').click();
  await page.waitForSelector('text=Almost done!');
  assert.equal(await page.evaluate(() => window.__quotes), undefined);
  ok('manual mode: old WhatsApp flow, no map, no Lalamove calls');
  assert.deepEqual(errors, []);
}
// ---------- tracking page ----------
{
  const order = (lm, paid = true) => `{no:'AT-0200',id:'w1',date:'2026-12-07',time:'3:00 PM',name:'Siti',items:[{name:'Tauhu Small - Ayam',qty:2,price:1200}],delivery:true,fee:2400,feeTbc:false,address:'50 Jalan PJS 2D/7',paid:${paid},cancelled:false,done:false,lm:${lm}}`;
  const { page, errors } = await newPage(`window.__rpc={order_track:(a)=>a.p_key==='abc123'?${order(`{status:'ON_GOING',link:'https://share.lalamove.com/?MY&abc',driver:{name:'Rider Ahmad',plate:'VAB 1234'}}`)}:null};window.__fn=async()=>({ok:true});`);
  await page.goto('https://app.test/track.html?o=AT-0200&k=abc123');
  await page.waitForSelector('text=Rider Ahmad');
  const t = await page.locator('#app').innerText();
  assert.match(t, /Hi Siti/); assert.match(t, /VAB 1234/); assert.match(t, /RM48\.00/);
  assert.equal(await page.locator('a.live').getAttribute('href'), 'https://share.lalamove.com/?MY&abc');
  assert.equal(await page.locator('.steps li.ok').count(), 3);
  assert.ok(await page.evaluate(() => window.__calls.some((c) => c.fn === 'delivery' && c.body.action === 'track')));
  await page.screenshot({ path: path.join(SHOTS, 'track.png'), fullPage: true });
  ok('tracking page: steps, rider, live map link');
  await page.goto('https://app.test/track.html?o=AT-0200&k=wrong');
  await page.waitForSelector('text=Order not found');
  ok('tracking page: wrong key shows nothing');
  const p2 = await newPage(`window.__rpc={order_track:()=>(${order('null', false)})};window.__fn=async()=>({ok:true});`);
  await p2.page.goto('https://app.test/track.html?o=AT-0200&k=abc123');
  await p2.page.waitForSelector('text=How to pay');
  assert.match(await p2.page.locator('#app').innerText(), /We book the rider on the delivery day/);
  ok('tracking page before payment: how to pay + booking note');
  assert.deepEqual(errors, []);
}
// ---------- staff app: one-tap booking ----------
async function staffPage(role, delivery, fnBody) {
  const t = klToday();
  const orders = [
    { id: 'w1', no: 'AT-0300', channel: 'direct', src: 'form', date: t, time: '3:00 PM', customer: 'Siti Aminah', phone: '012-345 6789', track: 'k1', notes: '',
      items: [{ menuId: 'm1', name: 'Tauhu Small - Ayam', qty: 2, price: 1200 }], delivery: { fee: 2400, address: '50 Jalan PJS 2D/7', lat: 3.08, lng: 101.62, km: 12.3 },
      status: 'new', paid: true, pending: false, paidAt: Date.now(), createdAt: Date.now() },
    { id: 'w2', no: 'AT-0301', channel: 'direct', src: 'form', date: t, time: '5:00 PM', customer: 'Ali', phone: '0123456789', track: 'k2',
      items: [{ menuId: 'm1', name: 'Tauhu Small - Daging', qty: 1, price: 1200 }], delivery: { fee: 1500, address: 'Bangsar', lat: 3.13, lng: 101.67 },
      status: 'new', paid: false, pending: true, createdAt: Date.now() },
  ];
  const T = { profiles: [{ id: 'u1', name: role === 'owner' ? 'Izzah' : 'Kak Yah', role }], kv: [{ id: 'delivery', data: delivery }, { id: 'business', data: { name: 'Aunty Tauhu Enterprise', phone: '019-311 1128' } }],
    orders: orders.map((o) => ({ id: o.id, data: o })), menu: [], booths: [], booth_entries: [], vendors: [], vendor_entries: [], audit: [], deliveries: [] };
  return newPage(`window.__T=${JSON.stringify(T)};window.__session={user:{id:'u1'}};window.__rpc={};window.__fn=async(b)=>{${fnBody}};
    window.confirm=(m)=>{window.__confirm=m;return true;};window.open=(u)=>{window.__opened=u;};`);
}
{
  const LM = { mode: 'lalamove', buffer: 500, roundTo: 100, minFee: 800, absorb: 500, lead: 45, pickupLat: 3.0068, pickupLng: 101.5987, pickupAddress: 'HQ Saujana Puchong', service: 'MOTORCYCLE', maxKm: 40 };
  const fn = `if(b.action==='book'&&!b.confirm)return{need_confirm:true,price:3100,charged:2400,extra:700};
    if(b.action==='book')return{delivery:{order_id:b.order_id,lm_order_id:'LM1',status:'ASSIGNING_DRIVER',share_link:'https://share.lalamove.com/x',price:3100,priority_fee:0,booked_by:'Kak Yah'}};
    if(b.action==='priority')return{delivery:{order_id:b.order_id,lm_order_id:'LM1',status:'ASSIGNING_DRIVER',share_link:'https://share.lalamove.com/x',price:3100,priority_fee:200,booked_by:'Kak Yah'}};
    if(b.action==='refresh')return{delivery:{order_id:b.order_id,lm_order_id:'LM1',status:'ON_GOING',share_link:'https://share.lalamove.com/x',price:3100,priority_fee:200,booked_by:'Kak Yah',driver:{name:'Rider Ahmad',plate:'VAB 1234',phone:'+60111'}}};
    return{error:'?'};`;
  const { page, errors } = await staffPage('kitchen', LM, fn);
  await page.goto('https://app.test/index.html');
  await page.locator('[data-a="tab"][data-id="pre"]').first().click();
  await page.waitForSelector('text=Today\'s deliveries');
  const book = page.locator('[data-a="preLmBook"][data-id="w1"]');
  assert.equal(await book.count(), 1);
  assert.match(await book.innerText(), /Book Lalamove for 3:00 PM/);
  assert.equal(await page.locator('[data-a="preLmBook"][data-id="w2"]').count(), 0);
  assert.match(await page.locator('body').innerText(), /Book Lalamove after the customer has paid/);
  assert.match(await page.locator('body').innerText(), /Customer already saw the total/);
  await page.screenshot({ path: path.join(SHOTS, 'staff-before.png'), fullPage: true });
  ok('staff: paid order today has one Book Lalamove button; unpaid waits');
  await book.click();
  await page.waitForSelector('[data-a="preTrack"][data-id="w1"]');
  assert.match(await page.evaluate(() => window.__confirm), /Lalamove now costs RM31\.00\. Customer paid RM24\.00/);
  assert.match(await page.locator('body').innerText(), /Finding rider/);
  ok('staff: price jump asks first, then books → "Finding rider"');
  await page.locator('[data-a="preLmTip"][data-id="w1"]').first().click();
  await page.waitForFunction(() => /tip RM2\.00/.test(document.body.innerText));
  await page.locator('[data-a="preLmRefresh"][data-id="w1"]').first().click();
  await page.waitForSelector('text=Rider Ahmad');
  await page.locator('[data-a="preTrack"][data-id="w1"]').first().click();
  const wa = decodeURIComponent(await page.evaluate(() => window.__opened));
  assert.match(wa, /wa\.me\/60123456789/); assert.match(wa, /Rider: Rider Ahmad \(VAB 1234\)/); assert.match(wa, /track\.html\?o=AT-0300&k=k1/);
  await page.screenshot({ path: path.join(SHOTS, 'staff-booked.png'), fullPage: true });
  ok('staff: tip, update rider, send tracking link on WhatsApp');
  assert.deepEqual(errors, []);
}
{
  const { page, errors } = await staffPage('owner', { mode: 'manual', buffer: 500, roundTo: 100, minFee: 800, absorb: 500, lead: 45, pickupLat: 3.0068, pickupLng: 101.5987, pickupAddress: 'HQ Saujana Puchong 47100', service: 'MOTORCYCLE', maxKm: 40 }, `return b.action==='test'?{error:'Lalamove is not connected yet. Add the Lalamove keys in Supabase first.'}:{ok:true};`);
  await page.goto('https://app.test/index.html');
  await page.locator('[data-a="tab"][data-id="pre"]').first().click();
  assert.equal(await page.locator('[data-a="preLmBook"]').count(), 0);
  assert.doesNotMatch(await page.locator('body').innerText(), /Today's deliveries/);
  ok('manual mode: no Lalamove buttons for staff');
  await page.locator('header [data-a="home"]').click();
  await page.locator('[data-a="tab"][data-id="settings"]').first().click();
  await page.waitForSelector('text=Delivery charge & Lalamove');
  await page.locator('[data-a="preDlvMode"][data-id="lalamove"]').click();
  await page.locator('#dlB').fill('6'); await page.locator('#dlLat').fill('3.00123');
  await page.locator('[data-a="preDlvSave"]').click();
  await page.waitForTimeout(600);
  const saved = await page.evaluate(() => window.__T.kv.find((r) => r.id === 'delivery').data);
  assert.equal(saved.mode, 'lalamove'); assert.equal(saved.buffer, 600); assert.equal(saved.pickupLat, 3.00123);
  ok('owner: switch to Lalamove + change buffer and HQ pin → saved to database');
  await page.locator('[data-a="preDlvTest"]').click();
  await page.waitForSelector('.toast.err');
  assert.match(await page.locator('.toast').innerText(), /not connected yet/);
  await page.screenshot({ path: path.join(SHOTS, 'settings.png'), fullPage: true });
  ok('owner: Test Lalamove keys shows the result');
  assert.deepEqual(errors, []);
}
await browser.close();
console.log(`\n${n} checks passed`);

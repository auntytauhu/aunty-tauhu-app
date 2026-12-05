// Supabase Edge Function: delivery  (deploy with "Verify JWT" OFF — it checks logins itself)
//
// Secrets (Supabase → Edge Functions → Secrets):
//   LALAMOVE_API_KEY     pk_test_... (sandbox) or pk_prod_...
//   LALAMOVE_API_SECRET  sk_test_... or sk_prod_...
//   LALAMOVE_ENV         sandbox  or  production
import { createClient } from 'npm:@supabase/supabase-js@2';
import { serve, type Deps, type Settings, type Delivery } from './handler.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const KEY = (Deno.env.get('LALAMOVE_API_KEY') ?? '').trim();
const SECRET = (Deno.env.get('LALAMOVE_API_SECRET') ?? '').trim();
const ENV = (Deno.env.get('LALAMOVE_ENV') ?? (KEY.startsWith('pk_prod') ? 'production' : 'sandbox')).trim();
const BASE = ENV === 'production' ? 'https://rest.lalamove.com' : 'https://rest.sandbox.lalamove.com';
const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });

async function hmacHex(secret: string, msg: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const DEFAULTS: Settings = {
  mode: 'manual', buffer: 500, roundTo: 100, minFee: 800, absorb: 500, service: 'MOTORCYCLE', lead: 45, maxKm: 40,
  pickupLat: 3.0068, pickupLng: 101.5987, pickupAddress: '12-1 SP 3/5 Taman Saujana Puchong 47100 Puchong, Selangor',
};
const one = async (q: any) => { const { data, error } = await q; if (error) throw error; return data; };

const deps: Deps = {
  lmReady: () => !!(KEY && SECRET),
  async lm(method, path, body) {
    const text = body === undefined ? '' : JSON.stringify(body);
    const time = Date.now().toString();
    const sig = await hmacHex(SECRET, `${time}\r\n${method}\r\n${path}\r\n\r\n${text}`);
    const res = await fetch(BASE + path, {
      method,
      headers: {
        Authorization: `hmac ${KEY}:${time}:${sig}`,
        Market: 'MY',
        'Request-ID': crypto.randomUUID(),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: text || undefined,
    });
    const raw = await res.text();
    let json: any = null;
    try { json = raw ? JSON.parse(raw) : null; } catch { json = { errors: [{ message: raw.slice(0, 200) }] }; }
    if (res.status >= 300) console.error('lalamove', method, path, res.status, raw.slice(0, 500));
    return { status: res.status, json };
  },
  db: {
    async settings() {
      const r = await one(db.from('kv').select('data').eq('id', 'delivery').maybeSingle());
      return { ...DEFAULTS, ...(r?.data || {}) };
    },
    async business() {
      const r = await one(db.from('kv').select('data').eq('id', 'business').maybeSingle());
      return r?.data || {};
    },
    async quotesSince(minutes) {
      const { count, error } = await db.from('delivery_quotes').select('id', { count: 'exact', head: true })
        .gt('created_at', new Date(Date.now() - minutes * 60000).toISOString());
      if (error) throw error;
      return count || 0;
    },
    async insertQuote(q) {
      const r = await one(db.from('delivery_quotes').insert(q).select('id').single());
      return r.id;
    },
    async order(id) {
      const r = await one(db.from('orders').select('data').eq('id', id).maybeSingle());
      return r?.data || null;
    },
    async orderByNo(no, key) {
      if (!no || !key) return null;
      const r = await one(db.from('orders').select('data').eq('data->>no', no).eq('data->>track', key).maybeSingle());
      return r?.data || null;
    },
    async delivery(orderId) {
      return (await one(db.from('deliveries').select('*').eq('order_id', orderId).maybeSingle())) as Delivery | null;
    },
    async deliveryByLm(lmId) {
      return (await one(db.from('deliveries').select('*').eq('lm_order_id', lmId).maybeSingle())) as Delivery | null;
    },
    async saveDelivery(d) {
      await one(db.from('deliveries').upsert(d));
    },
  },
  async user(auth) {
    const token = (auth || '').replace(/^Bearer\s+/i, '');
    if (!token || token === ANON) return null;
    const { data, error } = await db.auth.getUser(token);
    if (error || !data?.user) return null;
    const p = await one(db.from('profiles').select('name, role').eq('id', data.user.id).maybeSingle());
    return p ? { name: p.name || 'Staff', role: p.role } : null;
  },
  now: () => Date.now(),
  selfUrl: `${URL_}/functions/v1/delivery`,
};

Deno.serve((req) => serve(deps, req));

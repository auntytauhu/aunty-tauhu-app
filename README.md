# Aunty Tauhu app

Booths (BWA consignment), vendors (DD, Kuekas), customer orders (BWA and direct),
invoices and PDF reports for **Aunty Tauhu Enterprise**.

- **App:** `index.html` (opens from the Home Screen like an app)
- **Setup guide:** `setup.html`
- **Database:** `supabase/schema.sql` (paste into Supabase SQL Editor)
- **Settings:** `config.js` (Supabase Project URL + anon public key)

Hosted free on GitHub Pages. Data is stored in Supabase and protected by login:
the owner sees everything; kitchen staff see customer orders only; new accounts
wait for the owner's approval.

## Delivery charge + Lalamove booking

- **Database:** `supabase/lalamove.sql` (already applied; safe to run again)
- **Edge Function:** `supabase/functions/delivery` (deployed, "Verify JWT" off; it checks logins itself)
- **Customer tracking page:** `track.html?o=<order no>&k=<key>` (link is sent to the customer automatically)

How it works when **Settings → Delivery charge & Lalamove** is on **Lalamove (automatic)**:

1. Customer pins the address on `order.html`. The delivery charge appears straight away
   (Lalamove price + "Add on top", rounded up, at least the minimum).
2. Customer places the order, sees the full total and the DuitNow QR, pays and sends the receipt on WhatsApp.
3. Staff check the receipt and tap **Paid**.
4. On the delivery day the order shows under **Today's deliveries**. Staff tap **Book Lalamove**.
   The rider picks up about 45 minutes before the customer's time. If Lalamove now costs more than
   the customer paid plus the allowed amount (RM5), the app asks first.
5. Staff tap **Send tracking link on WhatsApp** (optional: the customer already has the link).

**Staff type the charge** keeps the old way. Orders that came in before switching have no map pin, so book them in the Lalamove app.

### Connecting Lalamove (from an iPhone)

1. Sign up at **partnerportal.lalamove.com** with the business Lalamove account (Malaysia). Get the **sandbox** API key (`pk_test_…`) and secret (`sk_test_…`).
2. Supabase → project **aunty-tauhu-app** → Edge Functions → **Secrets** → add:
   `LALAMOVE_API_KEY`, `LALAMOVE_API_SECRET`, and `LALAMOVE_ENV` = `sandbox`.
3. In the app (owner): Settings → **Test Lalamove keys**, then **Turn on live rider updates**.
4. At HQ: Settings → **Use my location here** → **Save delivery settings** (puts the pick up pin exactly on the shop).
5. Switch to **Lalamove (automatic)** and place a test order. Sandbox bookings are not real riders.
6. When it works: change the secrets to the **production** key/secret and `LALAMOVE_ENV` = `production`, top up the Lalamove wallet, and run **Test Lalamove keys** again.

### Tests

```
tsx tests/delivery.test.mts                           # Lalamove logic with a fake Lalamove
NODE_PATH=$(npm root -g) node tests/e2e/run.mjs       # click-through of order form, tracking page, staff app
```

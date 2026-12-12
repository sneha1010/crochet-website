# crochet.learningg store

Mobile-first handmade crochet storefront with a shopping bag and Razorpay Standard Checkout scaffold. The admin panel is available at `/admin`.

## Run locally
1. Install Node.js 18 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Add Razorpay test credentials and set a strong, private `ADMIN_PASSWORD`.
5. Run `npm start` and open http://localhost:3000.
6. Open http://localhost:3000/admin and sign in with `ADMIN_PASSWORD`.

## Admin panel (prototype)
- Overview: paid order count, revenue, fulfilment queue and low-stock count.
- Products: add, edit, hide, and update stock.
- Orders: view paid orders and update fulfilment status.
- Admin login: server-side password check, short-lived in-memory session token, and basic per-IP attempt limiting.

## Prototype limitations — do not use for live sales yet
The app currently stores products, pending payments, orders, admin sessions and stock in server memory. All of this resets when the server restarts, and multiple server instances will not share state. Add PostgreSQL persistence, proper admin user accounts/roles, durable sessions, CSRF protections, Razorpay webhooks and idempotency, image upload storage, audit logs, and automated tests before production. The admin password must be configured as a server environment variable and must never be committed.

The public repository contains no real secrets. Keep your actual `.env` file out of Git.

Payment flow: server creates the Razorpay order, checkout collects payment, and the server verifies the payment signature before confirming the order. Use Razorpay test mode until the full integration has been tested.

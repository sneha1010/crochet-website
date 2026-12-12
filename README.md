# crochet.learningg store starter

Mobile-first custom storefront with product cards, cart, delivery form and a Razorpay Standard Checkout integration scaffold.

## Run locally
1. Install Node.js 18 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Add Razorpay **test mode** Key ID and Key Secret to `.env`.
5. Run `npm start` and open http://localhost:3000.

## Important
This is a starter prototype, not production-ready. The demo keeps orders in memory, so they disappear on server restart. Before taking real orders, add a database, persistent order/payment records, stock management, shipping calculation, email notifications, privacy/terms/refund/shipping policies, and backups. Test successful, failed and cancelled payments before switching to live keys. Never expose the Razorpay Key Secret in frontend code.

Payment flow: server creates the Razorpay order, checkout collects payment, and the server verifies the payment signature before confirming it. Follow the official docs:
- https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/
- https://razorpay.com/docs/payments/server-integration/nodejs/payment-gateway/build-integration/

Initial products: Single crochet sunflower ₹199; pair ₹299. Keep prices consistent between `server.js` and `public/app.js` until the catalogue is moved to a database.

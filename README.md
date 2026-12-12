# crochet.learningg store

Mobile-first handmade crochet storefront with an admin panel and Razorpay checkout scaffold. PostgreSQL is the persistent source of truth; Prisma manages schema and queries.

## Run locally
1. Install Node.js 18+ and PostgreSQL 14+.
2. Create a database, for example: `createdb crochet_learningg`.
3. Run `npm install`.
4. Copy `.env.example` to `.env`; set `DATABASE_URL`, Razorpay test credentials, and a strong `ADMIN_PASSWORD`.
5. Run `npx prisma generate`.
6. Run `npx prisma migrate deploy`.
7. Run `npm run db:seed` to insert the starter products without overwriting existing edits.
8. Run `npm start`; storefront: http://localhost:3000; admin: http://localhost:3000/admin.

## Database
Products, customers, orders, order items, payment references and inventory are stored in PostgreSQL. Prisma schema: `prisma/schema.prisma`; initial migration: `prisma/migrations/20261212000000_init/migration.sql`.

## Remaining production work
Admin sessions and pending Razorpay state are currently in server memory. Firebase customer OTP, durable admin sessions, Razorpay webhooks/idempotency, image uploads, CSRF protection, audit logs and automated tests are still required before production. Never commit `.env`.

# crochet.learningg store

Mobile-first handmade crochet storefront with an admin panel, Razorpay checkout and Firebase phone OTP verification. PostgreSQL is the persistent source of truth; Prisma manages schema and queries.

## Run locally
1. Install Node.js 18+ and PostgreSQL 14+.
2. Create a database, for example: `createdb crochet_learningg`.
3. Run `npm install`.
4. Copy `.env.example` to `.env`; set `DATABASE_URL`, Razorpay test credentials, a strong `ADMIN_PASSWORD`, and the Firebase settings below.
5. Run `npx prisma generate`.
6. Run `npx prisma migrate deploy`.
7. Run `npm run db:seed` to insert the starter products without overwriting existing edits.
8. Run `npm start`; storefront: http://localhost:3000; admin: http://localhost:3000/admin.

## Firebase phone OTP setup
1. Create a Firebase project at https://console.firebase.google.com/ (or select your existing project).
2. Add a **Web app** in Project settings and copy its config values into `.env`: `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`, and `FIREBASE_APP_ID`.
3. In Authentication > Sign-in method, enable **Phone**.
4. In Authentication > Settings, set the SMS region policy to allow India (+91).
5. In Authentication > Settings > Authorized domains, add the actual site domain you will use.
6. In Project settings > Service accounts, generate a Firebase Admin SDK private key. Save the JSON outside this repository, then set `GOOGLE_APPLICATION_CREDENTIALS` to its absolute path in local `.env`. Never commit the JSON or share its private key.
7. Restart the server. The checkout asks for the phone number, sends an OTP through Firebase, and reveals delivery details only after OTP verification. The backend independently verifies the Firebase ID token before creating a Razorpay order.

**Local testing note:** Firebase's current web phone-auth guide says `localhost` is not an authorized hosted domain for phone authentication. Use Firebase's fictional test phone numbers in Authentication settings for development, and use an authorized HTTPS staging domain to test the real SMS flow. Do not disable reCAPTCHA or use test numbers in production. Firebase may apply SMS quotas and abuse protections.

Phone numbers are sent to and stored by Google for Firebase Authentication and abuse prevention. Inform customers and obtain their consent before sending an OTP.

## Database
Products, customers, orders, order items, payment references and inventory are stored in PostgreSQL. Prisma schema: `prisma/schema.prisma`; initial migration: `prisma/migrations/20261212000000_init/migration.sql`.

## Remaining production work
Durable admin sessions, Razorpay webhooks/idempotency, image uploads, CSRF protection, audit logs and automated tests are still required before production. Never commit `.env` or Firebase service-account credentials.

# Shop

Online store skeleton: storefront + cart + checkout (cash on delivery now, online payment later) and an admin panel. Plain JavaScript, Vite, Supabase.

- `index.html` / `src/store.js` — storefront
- `admin.html` / `src/admin.js` — admin panel (products, orders, categories, settings)
- `supabase/migrations/` — database schema and security rules (already applied to the project)

## Run locally

```bash
cp .env.example .env     # fill in the project URL and the publishable key
npm install
npm run dev              # storefront: /   admin: /admin.html
npm test
npm run build            # output in dist/
```

The URL and the publishable key are public by design. **Never** put a `service_role` or secret key in this repo or in `.env`.

## Create the first admin

1. Supabase dashboard → Authentication → Users → **Add user** (email + password, tick "auto confirm").
2. Copy that user's UID, then run in the SQL editor:

```sql
insert into public.admin_users (user_id) values ('PASTE-USER-UID-HERE');
```

3. Open `/admin.html` and sign in. Also turn **off** public sign-ups (Authentication → Sign In / Providers) so nobody else can create accounts.

## How security works

- The admin page only hides the UI. The real protection is Row Level Security: every write is rejected by Postgres unless the user is in `admin_users`.
- Visitors can only read active products/categories/settings and call `place_order`. They cannot read orders.
- `place_order` reads prices and stock from the database, so a tampered browser cannot change what is charged.
- Production builds ship a strict Content-Security-Policy and `public/_headers` (used by Netlify and Cloudflare Pages).

## Before going live (not done yet)

- **Spam protection** on `place_order` (rate limit or CAPTCHA). Right now anyone can submit unlimited fake orders.
- **Online payment**: orders with `payment_method = 'online'` are only stored as `pending`. A payment provider must be connected, and its webhook (not the browser) should set `payment_status = 'paid'`. Then set `ONLINE_PAYMENT_ENABLED = true` in `src/lib/config.js`.
- Product images: for now an image URL is pasted in the admin. A Supabase Storage bucket can be added.
- Order notifications (email / Telegram) for the shop owner.
- Legal pages (privacy policy, terms, return policy) and real contact details.

## Launch checklist (security)

1. Supabase → Authentication → Sign In / Providers → turn OFF "Allow new users to sign up".
   Then create the first admin in Authentication → Users (Add user), copy its UID and run in SQL editor:
   `insert into public.admin_users (user_id) values ('UID');`
2. Error monitoring: Sentry project `supplements-shop`. Set `VITE_SENTRY_DSN` (public) in Netlify env vars.
3. Product photos: upload from the admin form. Files are shrunk to max 1000px WebP in the browser;
   bucket `product-images` accepts only jpeg/png/webp up to 1 MB, writes are admin-only.
4. Backups: `SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node scripts/backup.mjs` (run weekly on your own
   computer; the service key is a secret, never commit or paste it anywhere).
5. Test online payments in the provider's test mode before enabling `ONLINE_PAYMENT_ENABLED`.

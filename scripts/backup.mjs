// Backup of shop data to a JSON file. Run by the OWNER on their own computer:
//   SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node scripts/backup.mjs
// The service key is a SECRET: keep it only in your terminal, never in the repo or chat.
import { writeFileSync, mkdirSync } from 'node:fs';
const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
if (!url || !key) { console.error('Set SUPABASE_URL and SUPABASE_SERVICE_KEY'); process.exit(1); }
const tables = ['categories', 'products', 'orders', 'order_items', 'settings', 'admin_users'];
const out = {};
for (const t of tables) {
  const r = await fetch(`${url}/rest/v1/${t}?select=*`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!r.ok) { console.error(t, r.status); process.exit(1); }
  out[t] = await r.json();
}
mkdirSync('backups', { recursive: true });
const f = `backups/shop-${new Date().toISOString().slice(0, 10)}.json`;
writeFileSync(f, JSON.stringify(out, null, 2));
console.log('saved', f);

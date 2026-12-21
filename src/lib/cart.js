// Cart lives in the browser only (productId -> quantity). Prices are never stored here.
const KEY = 'shop_cart_v1';
const MAX_QTY = 99;

function read() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

function write(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* private mode: cart is per-page only */ }
}

let memory = read();

export const entries = () => Object.entries(memory).filter(([, q]) => q > 0);
export const qty = (id) => memory[id] || 0;
export const count = () => entries().reduce((t, [, q]) => t + q, 0);

export function set(id, q, max = MAX_QTY) {
  const n = Math.max(0, Math.min(Math.floor(Number(q) || 0), max, MAX_QTY));
  if (n === 0) delete memory[id]; else memory[id] = n;
  write(memory);
}

export const add = (id, max) => set(id, qty(id) + 1, max);
export const remove = (id) => set(id, 0);
export function clearAll() { memory = {}; write(memory); }

/** Drop items that no longer exist / are sold out, and clamp quantities to stock. */
export function reconcile(products) {
  const byId = new Map(products.map((p) => [p.id, p]));
  for (const [id, q] of entries()) {
    const p = byId.get(id);
    if (!p || p.stock < 1) delete memory[id];
    else if (q > p.stock) memory[id] = p.stock;
  }
  write(memory);
}

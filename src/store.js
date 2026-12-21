import { sb, configured } from './lib/supabase.js';
import { h, $, clear, money, safeUrl } from './lib/dom.js';
import * as cart from './lib/cart.js';
import { totals, round2 } from './lib/pricing.js';
import { ONLINE_PAYMENT_ENABLED } from './lib/config.js';

const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;

const ORDER_ERRORS = {
  OUT_OF_STOCK: 'ზოგი პროდუქტი აღარ არის საკმარისი რაოდენობით. გთხოვთ, შეამოწმოთ კალათა.',
  INVALID_ITEMS: 'კალათა ცარიელია ან არასწორია.',
  INVALID_QTY: 'რაოდენობა არასწორია.',
  INVALID_PAYMENT: 'გადახდის ტიპი არასწორია.',
};

const state = {
  products: [],
  categories: [],
  settings: {},
  cat: 'all',
  view: 'cart', // cart | checkout | done
  done: null,
  loadError: '',
};

const app = $('#app');
const ui = {};

/* ---------- data ---------- */

async function load() {
  const [c, p, s] = await Promise.all([
    sb.from('categories').select('id,name,slug,sort_order').order('sort_order').order('name'),
    sb.from('products')
      .select('id,category_id,name,slug,description,price,compare_at_price,stock,image_url')
      .order('created_at', { ascending: false }),
    sb.from('settings').select('key,value'),
  ]);
  const error = c.error || p.error || s.error;
  if (error) throw error;
  state.categories = c.data;
  state.products = p.data;
  state.settings = Object.fromEntries(s.data.map((r) => [r.key, r.value]));
  cart.reconcile(state.products);
}

/* ---------- layout ---------- */

function buildShell() {
  clear(app);
  ui.brand = h('a', { class: 'brand', href: '/' }, 'მაღაზია');
  ui.badge = h('span', { class: 'badge' }, '0');
  ui.cartBtn = h('button', { class: 'btn', type: 'button', onclick: openCart }, 'კალათა ', ui.badge);
  ui.chips = h('div', { class: 'chips', role: 'tablist' });
  ui.grid = h('div', { class: 'grid' });
  ui.status = h('p', { class: 'muted center' });
  ui.dialog = h('dialog', { class: 'drawer', 'aria-label': 'კალათა' });
  ui.dialog.addEventListener('click', (e) => { if (e.target === ui.dialog) ui.dialog.close(); });

  app.append(
    h('header', { class: 'bar' }, h('div', { class: 'wrap bar-in' }, ui.brand, ui.cartBtn)),
    h('main', { class: 'wrap' }, ui.chips, ui.status, ui.grid),
    ui.dialog,
  );
}

function renderBrand() {
  const name = state.settings.store_name;
  if (typeof name === 'string' && name.trim()) {
    ui.brand.textContent = name.trim();
    document.title = name.trim();
  }
}

function renderBadge() {
  ui.badge.textContent = String(cart.count());
}

function renderChips() {
  clear(ui.chips);
  if (!state.categories.length) return;
  const mk = (id, label) =>
    h('button', {
      class: `chip${state.cat === id ? ' on' : ''}`,
      type: 'button',
      onclick: () => { state.cat = id; renderChips(); renderGrid(); },
    }, label);
  ui.chips.append(mk('all', 'ყველა'), ...state.categories.map((c) => mk(c.id, c.name)));
}

function renderGrid() {
  clear(ui.grid);
  const list = state.products.filter((p) => state.cat === 'all' || p.category_id === state.cat);
  ui.status.textContent = list.length ? '' : 'პროდუქტები ჯერ არ არის დამატებული.';
  for (const p of list) ui.grid.append(card(p));
}

function card(p) {
  const img = safeUrl(p.image_url);
  const out = p.stock < 1;
  const inCart = cart.qty(p.id);
  return h('article', { class: 'card' },
    img
      ? h('img', { src: img, alt: p.name, loading: 'lazy', class: 'ph' })
      : h('div', { class: 'ph empty', 'aria-hidden': 'true' }, '🛍'),
    h('div', { class: 'body' },
      h('h3', {}, p.name),
      p.description ? h('p', { class: 'muted clamp' }, p.description) : null,
      h('p', { class: 'price' },
        money(p.price),
        p.compare_at_price ? h('s', { class: 'old' }, money(p.compare_at_price)) : null),
      h('button', {
        class: 'btn primary',
        type: 'button',
        disabled: out || inCart >= p.stock,
        onclick: () => { cart.add(p.id, p.stock); renderBadge(); renderGrid(); },
      }, out ? 'მარაგი ამოიწურა' : inCart >= p.stock ? 'მაქსიმუმი კალათაშია' : 'კალათაში დამატება'),
    ),
  );
}

/* ---------- cart drawer ---------- */

function openCart() {
  state.view = 'cart';
  renderDrawer();
  if (!ui.dialog.open) ui.dialog.showModal();
}

function closeBtn() {
  return h('button', { class: 'btn ghost', type: 'button', onclick: () => ui.dialog.close() }, 'დახურვა');
}

function cartLines() {
  const byId = new Map(state.products.map((p) => [p.id, p]));
  return cart.entries()
    .map(([id, q]) => ({ p: byId.get(id), q }))
    .filter((l) => l.p);
}

function summary(lines) {
  const sub = lines.reduce((t, l) => t + l.p.price * l.q, 0);
  const t = totals(sub, state.settings);
  return h('dl', { class: 'sum' },
    h('dt', {}, 'პროდუქტები'), h('dd', {}, money(t.subtotal)),
    h('dt', {}, 'მიწოდება'), h('dd', {}, t.fee ? money(t.fee) : 'უფასო'),
    h('dt', { class: 'tot' }, 'ჯამი'), h('dd', { class: 'tot' }, money(t.total)),
  );
}

function renderDrawer() {
  clear(ui.dialog);
  const box = h('div', { class: 'drawer-in' });
  ui.dialog.append(box);
  if (state.view === 'done') return renderDone(box);
  const lines = cartLines();
  if (!lines.length) {
    box.append(h('h2', {}, 'კალათა'), h('p', { class: 'muted' }, 'კალათა ცარიელია.'), closeBtn());
    return undefined;
  }
  return state.view === 'checkout' ? renderCheckout(box, lines) : renderCart(box, lines);
}

function renderCart(box, lines) {
  box.append(
    h('h2', {}, 'კალათა'),
    h('ul', { class: 'lines' }, lines.map(({ p, q }) =>
      h('li', {},
        h('div', { class: 'grow' }, h('strong', {}, p.name), h('div', { class: 'muted' }, money(p.price))),
        h('div', { class: 'qty' },
          h('button', { type: 'button', 'aria-label': 'ერთით ნაკლები', onclick: () => change(p, q - 1) }, '−'),
          h('span', {}, String(q)),
          h('button', {
            type: 'button', 'aria-label': 'ერთით მეტი', disabled: q >= p.stock, onclick: () => change(p, q + 1),
          }, '+')),
        h('button', { class: 'link', type: 'button', onclick: () => change(p, 0) }, 'წაშლა'),
      ))),
    summary(lines),
    h('div', { class: 'row end' },
      closeBtn(),
      h('button', { class: 'btn primary', type: 'button', onclick: () => { state.view = 'checkout'; renderDrawer(); } }, 'შეკვეთის გაფორმება')),
  );
}

function change(p, q) {
  cart.set(p.id, q, p.stock);
  renderBadge();
  renderGrid();
  renderDrawer();
}

function field(label, name, attrs = {}) {
  const input = attrs.tag === 'textarea'
    ? h('textarea', { name, rows: 2, maxlength: attrs.maxlength, autocomplete: attrs.autocomplete })
    : h('input', { name, type: attrs.type || 'text', required: attrs.required, maxlength: attrs.maxlength, autocomplete: attrs.autocomplete, inputmode: attrs.inputmode });
  return h('label', { class: 'field' }, h('span', {}, label), input);
}

function renderCheckout(box, lines) {
  const status = h('p', { class: 'form-err', role: 'alert' });
  const submit = h('button', { class: 'btn primary', type: 'submit' }, 'შეკვეთის დადასტურება');
  const form = h('form', { class: 'form', novalidate: true },
    h('h2', {}, 'შეკვეთის გაფორმება'),
    field('სახელი და გვარი', 'name', { required: true, maxlength: 120, autocomplete: 'name' }),
    field('ტელეფონი', 'phone', { required: true, type: 'tel', maxlength: 20, autocomplete: 'tel', inputmode: 'tel' }),
    field('ქალაქი', 'city', { required: true, maxlength: 80, autocomplete: 'address-level2' }),
    field('მისამართი', 'address', { required: true, maxlength: 300, autocomplete: 'street-address' }),
    field('ელფოსტა (არასავალდებულო)', 'email', { type: 'email', maxlength: 200, autocomplete: 'email' }),
    field('კომენტარი (არასავალდებულო)', 'note', { tag: 'textarea', maxlength: 500 }),
    h('fieldset', { class: 'pay' },
      h('legend', {}, 'გადახდის წესი'),
      h('label', {}, h('input', { type: 'radio', name: 'payment', value: 'cod', checked: true }), ' გადახდა კურიერთან მიღებისას'),
      h('label', { class: ONLINE_PAYMENT_ENABLED ? '' : 'muted' },
        h('input', { type: 'radio', name: 'payment', value: 'online', disabled: !ONLINE_PAYMENT_ENABLED }),
        ONLINE_PAYMENT_ENABLED ? ' ონლაინ გადახდა' : ' ონლაინ გადახდა (მალე)'),
    ),
    summary(lines),
    status,
    h('div', { class: 'row end' },
      h('button', { class: 'btn ghost', type: 'button', onclick: () => { state.view = 'cart'; renderDrawer(); } }, 'უკან'),
      submit),
  );
  form.addEventListener('submit', (e) => { e.preventDefault(); submitOrder(form, submit, status); });
  box.append(form);
}

async function submitOrder(form, submit, status) {
  status.textContent = '';
  const fd = new FormData(form);
  const val = (k) => String(fd.get(k) || '').trim();

  if (val('name').length < 2) return fail('გთხოვთ, მიუთითოთ სახელი.');
  if (!PHONE_RE.test(val('phone'))) return fail('ტელეფონის ნომერი არასწორია.');
  if (val('city').length < 2) return fail('გთხოვთ, მიუთითოთ ქალაქი.');
  if (val('address').length < 3) return fail('გთხოვთ, მიუთითოთ მისამართი.');
  const payment = val('payment');
  if (payment !== 'cod' && !(payment === 'online' && ONLINE_PAYMENT_ENABLED)) return fail('აირჩიეთ გადახდის წესი.');

  submit.disabled = true;
  submit.textContent = 'იგზავნება...';
  const { data, error } = await sb.rpc('place_order', {
    p_name: val('name'),
    p_phone: val('phone'),
    p_city: val('city'),
    p_address: val('address'),
    p_payment_method: payment,
    p_items: cart.entries().map(([product_id, q]) => ({ product_id, qty: q })),
    p_email: val('email') || null,
    p_note: val('note') || null,
  });

  if (error) {
    const known = Object.keys(ORDER_ERRORS).find((k) => String(error.message).includes(k));
    submit.disabled = false;
    submit.textContent = 'შეკვეთის დადასტურება';
    if (known === 'OUT_OF_STOCK') { try { await load(); renderGrid(); renderBadge(); } catch { /* keep going */ } }
    return fail(known ? ORDER_ERRORS[known] : 'შეკვეთა ვერ გაიგზავნა. სცადეთ ხელახლა.');
  }

  cart.clearAll();
  state.done = data;
  state.view = 'done';
  renderBadge();
  renderDrawer();
  try { await load(); renderGrid(); } catch { /* stock refresh is best-effort */ }
  return undefined;

  function fail(msg) { status.textContent = msg; return undefined; }
}

function renderDone(box) {
  const d = state.done || {};
  box.append(
    h('h2', {}, 'მადლობა! შეკვეთა მიღებულია'),
    h('p', {}, 'შეკვეთის ნომერი: ', h('strong', {}, `#${d.order_number}`)),
    h('p', {}, 'ჯამი: ', h('strong', {}, money(round2(d.total)))),
    h('p', { class: 'muted' }, 'მალე დაგიკავშირდებით დასადასტურებლად.'),
    closeBtn(),
  );
}

/* ---------- boot ---------- */

async function boot() {
  buildShell();
  renderBadge();
  if (!configured) {
    ui.status.textContent = 'საიტი ჯერ არ არის გამართული: .env ფაილში მიუთითეთ Supabase-ის მონაცემები.';
    return;
  }
  ui.status.textContent = 'იტვირთება...';
  try {
    await load();
  } catch (e) {
    console.error(e);
    clear(ui.grid);
    ui.status.textContent = '';
    ui.status.append(
      'მონაცემები ვერ ჩაიტვირთა. ',
      h('button', { class: 'btn', type: 'button', onclick: boot }, 'თავიდან ცდა'),
    );
    return;
  }
  ui.status.textContent = '';
  renderBrand();
  renderChips();
  renderGrid();
  renderBadge();
}

boot();

import '@fontsource-variable/noto-sans-georgian';
import './lib/monitor.js';
import { sb, configured } from './lib/supabase.js';
import { h, $, clear, money, safeUrl } from './lib/dom.js';
import * as cart from './lib/cart.js';
import { totals, round2 } from './lib/pricing.js';
import { ONLINE_PAYMENT_ENABLED } from './lib/config.js';

const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;

const ORDER_ERRORS = {
  OUT_OF_STOCK: 'ზოგი პროდუქტი აღარ არის საკმარისი რაოდენობით. გადაამოწმეთ კალათა.',
  INVALID_ITEMS: 'კალათა ცარიელია ან არასწორია.',
  INVALID_QTY: 'რაოდენობა არასწორია.',
  INVALID_PAYMENT: 'გადახდის ტიპი არასწორია.',
  RATE_LIMIT: 'ამ ნომრიდან ბოლო საათში ძალიან ბევრი შეკვეთა გაიგზავნა. სცადეთ მოგვიანებით.',
};

const state = {
  products: [],
  categories: [],
  settings: {},
  cat: 'all',
  q: '',
  view: 'cart', // cart | checkout | done
  done: null,
};

const app = $('#app');
const ui = {};

/* ---------- data ---------- */

async function load() {
  const [c, p, s] = await Promise.all([
    sb.from('categories').select('id,name,slug,sort_order').order('sort_order').order('name'),
    sb.from('products')
      .select('id,category_id,name,slug,description,price,compare_at_price,stock,image_url,brand,size_label,ingredients,usage')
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

const notice = () => (typeof state.settings.health_notice === 'string' ? state.settings.health_notice.trim() : '');
const freeFrom = () => {
  const v = Number(state.settings.free_delivery_from);
  return Number.isFinite(v) && v > 0 ? v : 0;
};

/* ---------- layout ---------- */

function buildShell() {
  clear(app);
  ui.brand = h('a', { class: 'brand', href: '/' }, 'მაღაზია');
  ui.badge = h('span', { class: 'badge' }, '0');
  ui.cartBtn = h('button', { class: 'btn cart-top', type: 'button', onclick: openCart, 'aria-label': 'კალათა' }, 'კალათა', ui.badge);
  ui.search = h('input', {
    class: 'search', type: 'search', placeholder: 'მოძებნეთ პროდუქტი ან ბრენდი', 'aria-label': 'ძებნა',
    autocomplete: 'off', enterkeyhint: 'search', maxlength: 80,
  });
  ui.search.addEventListener('input', () => { state.q = ui.search.value.trim().toLowerCase(); renderGrid(); });
  ui.promo = h('div', { class: 'promo', hidden: true });
  ui.heroNote = h('span', {});
  ui.hero = h('section', { class: 'hero' }, h('div', { class: 'wrap hero-in' },
    h('div', { class: 'hero-copy' },
      h('h1', {}, 'საკვები დანამატები სახლამდე მიწოდებით'),
      h('p', {}, 'ცილა, ვიტამინები, ამინომჟავები და სხვა. შემადგენლობა და გამოყენების წესი თითოეულ პროდუქტზე წერია.'),
      h('a', { class: 'btn hero-cta', href: '#catalog' }, 'კატალოგის ნახვა')),
    h('div', { class: 'hero-art', 'aria-hidden': 'true' }, h('i', { class: 'pill p1' }), h('i', { class: 'pill p2' }), h('i', { class: 'pill p3' }))));
  ui.trust = h('ul', { class: 'wrap trust' },
    h('li', {}, h('b', {}, 'გადახდა კურიერთან'), h('span', {}, 'ნაღდი ანგარიშსწორება მიღებისას')),
    h('li', {}, h('b', {}, 'მიწოდება'), ui.heroNote),
    h('li', {}, h('b', {}, 'სრული ინფორმაცია'), h('span', {}, 'შემადგენლობა და გამოყენება')));
  ui.chips = h('div', { class: 'chips', role: 'tablist', 'aria-label': 'კატეგორიები' });
  ui.grid = h('div', { class: 'grid' });
  ui.status = h('p', { class: 'muted center status' });
  ui.footNotice = h('p', { class: 'notice' });
  ui.dialog = h('dialog', { class: 'sheet', 'aria-label': 'კალათა' });
  ui.detail = h('dialog', { class: 'sheet', 'aria-label': 'პროდუქტი' });
  for (const d of [ui.dialog, ui.detail]) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  ui.cartbarCount = h('span', {});
  ui.cartbarSum = h('strong', {});
  ui.cartbar = h('button', { class: 'cartbar', type: 'button', hidden: true, onclick: openCart, 'aria-label': 'კალათის გახსნა' },
    h('span', { class: 'cb-l' }, 'კალათა ', ui.cartbarCount), ui.cartbarSum);

  app.append(
    ui.promo,
    h('header', { class: 'bar' }, h('div', { class: 'wrap' },
      h('div', { class: 'bar-top' }, ui.brand, ui.cartBtn),
      ui.search)),
    ui.hero, ui.trust,
    h('main', { class: 'wrap main', id: 'catalog' }, ui.chips, ui.status, ui.grid),
    h('footer', { class: 'wrap foot' }, ui.footNotice),
    ui.cartbar, ui.dialog, ui.detail,
  );
}

function renderBrand() {
  const name = state.settings.store_name;
  if (typeof name === 'string' && name.trim()) {
    ui.brand.textContent = name.trim();
    document.title = name.trim();
  }
  const f = freeFrom();
  ui.promo.hidden = !f;
  ui.promo.textContent = f ? `უფასო მიწოდება ${money(f)}-დან` : '';
  ui.heroNote.textContent = f ? `უფასოა ${money(f)}-დან` : 'ფასი გაიგებთ გაფორმებისას';
  ui.footNotice.textContent = notice();
}

function cartSubtotal() {
  const byId = new Map(state.products.map((p) => [p.id, p]));
  return cart.entries().reduce((t, [id, q]) => t + (byId.get(id)?.price || 0) * q, 0);
}

function renderBadge() {
  const n = cart.count();
  ui.badge.textContent = String(n);
  ui.cartBtn.classList.toggle('has', n > 0);
  ui.cartbar.hidden = n === 0;
  ui.cartbarCount.textContent = `${n} ცალი`;
  ui.cartbarSum.textContent = money(cartSubtotal());
  document.body.classList.toggle('has-cartbar', n > 0);
}

function renderChips() {
  clear(ui.chips);
  if (!state.categories.length) return;
  const mk = (id, label) =>
    h('button', {
      class: `chip${state.cat === id ? ' on' : ''}`,
      type: 'button', role: 'tab', 'aria-selected': state.cat === id,
      onclick: () => { state.cat = id; renderChips(); renderGrid(); },
    }, label);
  ui.chips.append(mk('all', 'ყველა'), ...state.categories.map((c) => mk(c.id, c.name)));
}

function visibleProducts() {
  return state.products.filter((p) => {
    if (state.cat !== 'all' && p.category_id !== state.cat) return false;
    if (!state.q) return true;
    return [p.name, p.brand, p.description].some((v) => String(v || '').toLowerCase().includes(state.q));
  });
}

function renderGrid() {
  clear(ui.grid);
  const list = visibleProducts();
  if (list.length) ui.status.textContent = '';
  else if (!state.products.length) ui.status.textContent = 'პროდუქტები მალე დაემატება.';
  else ui.status.textContent = 'ვერაფერი მოიძებნა. სცადეთ სხვა სიტყვა ან კატეგორია.';
  for (const p of list) ui.grid.append(card(p));
}

const discount = (p) => (p.compare_at_price && p.compare_at_price > p.price
  ? Math.round((1 - p.price / p.compare_at_price) * 100) : 0);

function photo(p, cls = 'ph') {
  const src = safeUrl(p.image_url);
  return src
    ? h('img', { src, alt: p.name, loading: 'lazy', class: cls, width: 600, height: 600 })
    : h('div', { class: `${cls} empty`, 'aria-hidden': 'true' }, h('span', { class: 'pill-art' }));
}

function addLabel(p) {
  const n = cart.qty(p.id);
  if (p.stock < 1) return 'მარაგი ამოიწურა';
  if (n >= p.stock) return 'მაქსიმუმი კალათაშია';
  return n ? `კალათაშია ${n}, დამატება` : 'კალათაში დამატება';
}

function addToCart(p) {
  cart.add(p.id, p.stock);
  renderBadge();
  renderGrid();
}

function card(p) {
  const d = discount(p);
  const out = p.stock < 1;
  return h('article', { class: `card${out ? ' soldout' : ''}` },
    h('button', { class: 'ph-wrap', type: 'button', onclick: () => openDetail(p), 'aria-label': `${p.name}: დეტალები` },
      photo(p), d ? h('span', { class: 'off' }, `−${d}%`) : null),
    h('div', { class: 'body' },
      p.brand ? h('p', { class: 'brand-l' }, p.brand) : null,
      h('h3', {}, h('button', { class: 'title', type: 'button', onclick: () => openDetail(p) }, p.name)),
      p.size_label ? h('p', { class: 'muted small' }, p.size_label) : null,
      h('p', { class: 'price' }, money(p.price), p.compare_at_price ? h('s', { class: 'old' }, money(p.compare_at_price)) : null),
      !out && p.stock <= 5 ? h('p', { class: 'low' }, `დარჩა ${p.stock} ცალი`) : null,
      h('button', {
        class: 'btn primary add', type: 'button', disabled: out || cart.qty(p.id) >= p.stock,
        onclick: () => addToCart(p),
      }, addLabel(p))),
  );
}

/* ---------- product detail (bottom sheet on phones) ---------- */

function openDetail(p) {
  clear(ui.detail);
  const d = discount(p);
  const out = p.stock < 1;
  const section = (title, text) => (text ? h('section', { class: 'sec' }, h('h3', {}, title), h('p', { class: 'pre' }, text)) : null);
  const addBtn = h('button', {
    class: 'btn primary add big', type: 'button', disabled: out || cart.qty(p.id) >= p.stock,
    onclick: () => { addToCart(p); addBtn.textContent = addLabel(p); addBtn.disabled = out || cart.qty(p.id) >= p.stock; },
  }, addLabel(p));

  ui.detail.append(h('div', { class: 'sheet-in' },
    h('button', { class: 'x', type: 'button', onclick: () => ui.detail.close(), 'aria-label': 'დახურვა' }, '✕'),
    h('div', { class: 'detail-ph' }, photo(p, 'ph big-ph'), d ? h('span', { class: 'off' }, `−${d}%`) : null),
    p.brand ? h('p', { class: 'brand-l' }, p.brand) : null,
    h('h2', {}, p.name),
    p.size_label ? h('p', { class: 'muted' }, p.size_label) : null,
    h('p', { class: 'price lg' }, money(p.price), p.compare_at_price ? h('s', { class: 'old' }, money(p.compare_at_price)) : null),
    out ? h('p', { class: 'low' }, 'მარაგი ამოიწურა') : p.stock <= 5 ? h('p', { class: 'low' }, `დარჩა ${p.stock} ცალი`) : null,
    section('აღწერა', p.description),
    section('შემადგენლობა', p.ingredients),
    section('გამოყენება', p.usage),
    notice() ? h('p', { class: 'notice in' }, notice()) : null,
    h('div', { class: 'sticky-add' }, addBtn),
  ));
  ui.detail.showModal();
}

/* ---------- cart sheet ---------- */

function openCart() {
  if (ui.detail.open) ui.detail.close();
  state.view = 'cart';
  renderDrawer();
  if (!ui.dialog.open) ui.dialog.showModal();
}

function closeBtn(label = 'დახურვა') {
  return h('button', { class: 'btn ghost', type: 'button', onclick: () => ui.dialog.close() }, label);
}

function cartLines() {
  const byId = new Map(state.products.map((p) => [p.id, p]));
  return cart.entries().map(([id, q]) => ({ p: byId.get(id), q })).filter((l) => l.p);
}

function summary(lines) {
  const sub = lines.reduce((t, l) => t + l.p.price * l.q, 0);
  const t = totals(sub, state.settings);
  const f = freeFrom();
  const left = f && t.subtotal < f ? round2(f - t.subtotal) : 0;
  return h('div', {},
    h('dl', { class: 'sum' },
      h('dt', {}, 'პროდუქტები'), h('dd', {}, money(t.subtotal)),
      h('dt', {}, 'მიწოდება'), h('dd', {}, t.fee ? money(t.fee) : 'უფასო'),
      h('dt', { class: 'tot' }, 'ჯამი'), h('dd', { class: 'tot' }, money(t.total))),
    left ? h('p', { class: 'muted small' }, `უფასო მიწოდებამდე დაგრჩათ ${money(left)}`) : null);
}

function renderDrawer() {
  clear(ui.dialog);
  const box = h('div', { class: 'sheet-in' });
  ui.dialog.append(box);
  if (state.view === 'done') { renderDone(box); return; }
  const lines = cartLines();
  if (!lines.length) {
    box.append(h('h2', {}, 'კალათა'), h('p', { class: 'muted' }, 'კალათა ცარიელია. დაამატეთ პროდუქტი კატალოგიდან.'), closeBtn('კატალოგზე დაბრუნება'));
    return;
  }
  if (state.view === 'checkout') renderCheckout(box, lines); else renderCart(box, lines);
}

function renderCart(box, lines) {
  box.append(
    h('h2', {}, 'კალათა'),
    h('ul', { class: 'lines' }, lines.map(({ p, q }) =>
      h('li', {},
        h('div', { class: 'grow' }, h('strong', {}, p.name), h('div', { class: 'muted small' }, money(p.price))),
        h('div', { class: 'qty' },
          h('button', { type: 'button', 'aria-label': 'ერთით ნაკლები', onclick: () => change(p, q - 1) }, '−'),
          h('span', {}, String(q)),
          h('button', { type: 'button', 'aria-label': 'ერთით მეტი', disabled: q >= p.stock, onclick: () => change(p, q + 1) }, '+')),
        h('button', { class: 'link', type: 'button', onclick: () => change(p, 0) }, 'წაშლა')))),
    summary(lines),
    h('div', { class: 'row end' },
      closeBtn('გაგრძელება'),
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
  const common = { name, required: attrs.required, maxlength: attrs.maxlength, autocomplete: attrs.autocomplete };
  const input = attrs.tag === 'textarea'
    ? h('textarea', { ...common, rows: 2 })
    : h('input', { ...common, type: attrs.type || 'text', inputmode: attrs.inputmode, enterkeyhint: 'next' });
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
    field('ელფოსტა (არასავალდებულო)', 'email', { type: 'email', maxlength: 200, autocomplete: 'email', inputmode: 'email' }),
    field('კომენტარი (არასავალდებულო)', 'note', { tag: 'textarea', maxlength: 500 }),
    h('fieldset', { class: 'pay' },
      h('legend', {}, 'გადახდის წესი'),
      h('label', { class: 'opt' }, h('input', { type: 'radio', name: 'payment', value: 'cod', checked: true }), 'გადახდა კურიერთან მიღებისას'),
      h('label', { class: `opt${ONLINE_PAYMENT_ENABLED ? '' : ' muted'}` },
        h('input', { type: 'radio', name: 'payment', value: 'online', disabled: !ONLINE_PAYMENT_ENABLED }),
        ONLINE_PAYMENT_ENABLED ? 'ონლაინ გადახდა' : 'ონლაინ გადახდა (მალე)')),
    summary(lines),
    status,
    h('div', { class: 'row end' },
      h('button', { class: 'btn ghost', type: 'button', onclick: () => { state.view = 'cart'; renderDrawer(); } }, 'უკან'),
      submit));
  form.addEventListener('submit', (e) => { e.preventDefault(); submitOrder(form, submit, status); });
  box.append(form);
}

async function submitOrder(form, submit, status) {
  const fail = (msg) => { status.textContent = msg; };
  status.textContent = '';
  const fd = new FormData(form);
  const val = (k) => String(fd.get(k) || '').trim();

  if (val('name').length < 2) return fail('მიუთითეთ სახელი.');
  if (!PHONE_RE.test(val('phone'))) return fail('ტელეფონის ნომერი არასწორია.');
  if (val('city').length < 2) return fail('მიუთითეთ ქალაქი.');
  if (val('address').length < 3) return fail('მიუთითეთ მისამართი.');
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
}

function renderDone(box) {
  const d = state.done || {};
  box.append(
    h('h2', {}, 'შეკვეთა მიღებულია'),
    h('p', {}, 'შეკვეთის ნომერი: ', h('strong', {}, `#${d.order_number}`)),
    h('p', {}, 'ჯამი: ', h('strong', {}, money(round2(d.total)))),
    h('p', { class: 'muted' }, 'კურიერი დაგიკავშირდებათ დასადასტურებლად.'),
    closeBtn('კატალოგზე დაბრუნება'));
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
    ui.status.append('მონაცემები ვერ ჩაიტვირთა. ', h('button', { class: 'btn', type: 'button', onclick: boot }, 'თავიდან ცდა'));
    return;
  }
  ui.status.textContent = '';
  renderBrand();
  renderChips();
  renderGrid();
  renderBadge();
}

boot();

import '@fontsource-variable/noto-sans-georgian';
import './lib/monitor.js';
import { sb, configured } from './lib/supabase.js';
import { h, $, clear, money, toastFactory } from './lib/dom.js';
import { slugify } from './lib/slug.js';

/*
 * Admin panel. Security note: this page only HIDES the UI from non-admins.
 * The real protection is Row Level Security in the database: every write below
 * is rejected by Postgres unless the signed-in user is listed in `admin_users`.
 */

const app = $('#app');
const toast = toastFactory();

const STATUS = { new: 'ახალი', confirmed: 'დადასტურებული', shipped: 'გაგზავნილი', delivered: 'მიტანილი', cancelled: 'გაუქმებული' };
const PAY_STATUS = { pending: 'მოლოდინში', paid: 'გადახდილი', failed: 'ჩაიშალა', refunded: 'დაბრუნებული' };
const PAY_METHOD = { cod: 'კურიერთან', online: 'ონლაინ' };

/* ---------- small helpers ---------- */

const fail = (error, fallback = 'შეცდომა') => toast(`${fallback}: ${error?.message || error}`, true);

function inputRow(label, name, props = {}) {
  const tag = props.tag || 'input';
  const el = h(tag, { name, ...props, tag: undefined });
  return h('label', { class: 'field' }, h('span', {}, label), el);
}

function selectEl(options, current, props = {}) {
  const sel = h('select', props);
  for (const [value, label] of Object.entries(options)) {
    sel.append(h('option', { value, selected: value === current }, label));
  }
  return sel;
}

/* ---------- auth screens ---------- */

function screen(...children) {
  clear(app);
  app.append(h('div', { class: 'wrap narrow' }, ...children));
}

function configMissing() {
  screen(h('h1', {}, 'ადმინ პანელი'), h('p', { class: 'muted' }, 'Supabase-ის მონაცემები (.env) არ არის მითითებული.'));
}

function loginView() {
  const err = h('p', { class: 'form-err', role: 'alert' });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, 'შესვლა');
  const form = h('form', { class: 'form' },
    inputRow('ელფოსტა', 'email', { type: 'email', required: true, autocomplete: 'username' }),
    inputRow('პაროლი', 'password', { type: 'password', required: true, autocomplete: 'current-password' }),
    err, btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    btn.disabled = true;
    const fd = new FormData(form);
    const { error } = await sb.auth.signInWithPassword({
      email: String(fd.get('email')).trim(),
      password: String(fd.get('password')),
    });
    btn.disabled = false;
    if (error) { err.textContent = 'ელფოსტა ან პაროლი არასწორია.'; return; }
    enter();
  });
  screen(h('h1', {}, 'ადმინ პანელი'), form);
}

function deniedView() {
  screen(
    h('h1', {}, 'წვდომა არ გაქვთ'),
    h('p', { class: 'muted' }, 'ეს ანგარიში ადმინების სიაში არ არის.'),
    h('button', { class: 'btn', type: 'button', onclick: () => sb.auth.signOut() }, 'გასვლა'),
  );
}

/* ---------- dashboard ---------- */

const TABS = [
  ['products', 'პროდუქტები', productsTab],
  ['orders', 'შეკვეთები', ordersTab],
  ['categories', 'კატეგორიები', categoriesTab],
  ['settings', 'პარამეტრები', settingsTab],
];

async function enter() {
  const { data: ok, error } = await sb.rpc('is_admin');
  if (error || ok !== true) { deniedView(); return; }

  const content = h('div', { class: 'tab-body' });
  const nav = h('nav', { class: 'tabs' });
  const show = (key) => {
    for (const b of nav.children) b.classList.toggle('on', b.dataset.key === key);
    const tab = TABS.find((t) => t[0] === key);
    clear(content);
    content.append(h('p', { class: 'muted' }, 'იტვირთება...'));
    tab[2](content).catch((e) => { clear(content); content.append(h('p', { class: 'form-err' }, String(e.message || e))); });
  };
  for (const [key, label] of TABS) {
    const b = h('button', { class: 'tab', type: 'button', onclick: () => show(key) }, label);
    b.dataset.key = key;
    nav.append(b);
  }
  clear(app);
  app.append(
    h('header', { class: 'bar' }, h('div', { class: 'wrap bar-in' },
      h('strong', {}, 'ადმინ პანელი'),
      h('button', { class: 'btn ghost', type: 'button', onclick: () => sb.auth.signOut() }, 'გასვლა'))),
    h('main', { class: 'wrap' }, nav, content),
  );
  show('products');
}

/* ---------- products ---------- */

async function productsTab(box) {
  const [p, c] = await Promise.all([
    sb.from('products').select('*').order('created_at', { ascending: false }),
    sb.from('categories').select('id,name').order('sort_order'),
  ]);
  if (p.error) throw p.error;
  if (c.error) throw c.error;
  const catName = new Map(c.data.map((x) => [x.id, x.name]));
  const reload = () => productsTab(box).catch((e) => fail(e));

  clear(box);
  box.append(
    h('div', { class: 'row between' },
      h('h2', {}, `პროდუქტები (${p.data.length})`),
      h('button', { class: 'btn primary', type: 'button', onclick: () => productForm(box, null, c.data, reload) }, '+ ახალი პროდუქტი')),
    h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, ['დასახელება', 'კატეგორია', 'ფასი', 'მარაგი', 'აქტიური', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, p.data.map((row) => h('tr', {},
        h('td', {}, row.name),
        h('td', {}, catName.get(row.category_id) || '—'),
        h('td', {}, money(row.price)),
        h('td', {}, String(row.stock)),
        h('td', {}, h('input', {
          type: 'checkbox', checked: row.is_active, 'aria-label': 'აქტიური',
          onchange: async (e) => {
            const { error } = await sb.from('products').update({ is_active: e.target.checked }).eq('id', row.id);
            if (error) { e.target.checked = !e.target.checked; fail(error); } else toast('შენახულია');
          },
        })),
        h('td', { class: 'actions' },
          h('button', { class: 'link', type: 'button', onclick: () => productForm(box, row, c.data, reload) }, 'რედაქტირება'),
          h('button', {
            class: 'link danger', type: 'button',
            onclick: async () => {
              if (!confirm(`წავშალო „${row.name}“?`)) return;
              const { error } = await sb.from('products').delete().eq('id', row.id);
              if (error) fail(error); else { toast('წაიშალა'); reload(); }
            },
          }, 'წაშლა'))))))),
  );
}

// Shrinks a photo in the browser (max 1000px, WebP) before upload, so pages stay fast.
async function shrinkImage(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('image'))), 'image/webp', 0.82));
}

function productForm(box, row, categories, done) {
  const isNew = !row;
  const f = {
    name: inputRow('დასახელება', 'name', { required: true, maxlength: 200, value: row?.name || '' }),
    slug: inputRow('ბმულის სახელი (a-z, 0-9, -)', 'slug', { required: true, maxlength: 200, value: row?.slug || '' }),
    price: inputRow('ფასი', 'price', { type: 'number', step: '0.01', min: '0', required: true, value: row?.price ?? '' }),
    compare: inputRow('ძველი ფასი (არასავალდებულო)', 'compare_at_price', { type: 'number', step: '0.01', min: '0', value: row?.compare_at_price ?? '' }),
    stock: inputRow('მარაგი (ცალი)', 'stock', { type: 'number', step: '1', min: '0', required: true, value: row?.stock ?? 0 }),
    image: inputRow('სურათის ბმული (https://...)', 'image_url', { type: 'url', value: row?.image_url || '' }),
    desc: inputRow('აღწერა', 'description', { tag: 'textarea', rows: 3, value: row?.description || '' }),
    brand: inputRow('ბრენდი', 'brand', { maxlength: 80, value: row?.brand || '' }),
    size: inputRow('ზომა / ფასოება (მაგ. 900 გ, 60 კაფსულა)', 'size_label', { maxlength: 60, value: row?.size_label || '' }),
    ingr: inputRow('შემადგენლობა', 'ingredients', { tag: 'textarea', rows: 4, maxlength: 4000, value: row?.ingredients || '' }),
    usage: inputRow('გამოყენების წესი', 'usage', { tag: 'textarea', rows: 3, maxlength: 2000, value: row?.usage || '' }),
  };
  const cat = selectEl({ '': '— კატეგორიის გარეშე —', ...Object.fromEntries(categories.map((c) => [c.id, c.name])) }, row?.category_id || '', { name: 'category_id' });
  const active = h('input', { type: 'checkbox', name: 'is_active', checked: row ? row.is_active : true });
  const input = (k) => f[k].querySelector('input,textarea');
  const pick = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp' });
  const pickRow = h('label', { class: 'field' }, h('span', {}, 'ან ატვირთე სურათი (ავტომატურად დაპატარავდება)'), pick);
  pick.addEventListener('change', async () => {
    const file = pick.files[0];
    if (!file) return;
    try {
      const blob = await shrinkImage(file);
      const path = `${crypto.randomUUID()}.webp`;
      const { error } = await sb.storage.from('product-images').upload(path, blob, { contentType: 'image/webp' });
      if (error) throw error;
      input('image').value = sb.storage.from('product-images').getPublicUrl(path).data.publicUrl;
      toast('სურათი აიტვირთა');
    } catch (err) { fail(err, 'სურათი ვერ აიტვირთა'); }
  });

  // Suggest a slug from the name until the user edits the slug by hand.
  let touched = !isNew;
  input('slug').addEventListener('input', () => { touched = true; });
  input('name').addEventListener('input', () => { if (!touched) input('slug').value = slugify(input('name').value); });

  const form = h('form', { class: 'form panel' },
    h('h3', {}, isNew ? 'ახალი პროდუქტი' : 'პროდუქტის რედაქტირება'),
    f.name, f.brand, f.size, f.slug, h('label', { class: 'field' }, h('span', {}, 'კატეგორია'), cat),
    f.price, f.compare, f.stock, f.image, pickRow, f.desc, f.ingr, f.usage,
    h('label', { class: 'check' }, active, ' აქტიურია (ჩანს საიტზე)'),
    h('div', { class: 'row end' },
      h('button', { class: 'btn ghost', type: 'button', onclick: () => done() }, 'გაუქმება'),
      h('button', { class: 'btn primary', type: 'submit' }, 'შენახვა')));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const num = (k) => (input(k).value === '' ? null : Number(input(k).value));
    const payload = {
      name: input('name').value.trim(),
      slug: input('slug').value.trim(),
      category_id: cat.value || null,
      price: num('price'),
      compare_at_price: num('compare'),
      stock: Math.floor(num('stock') ?? 0),
      image_url: input('image').value.trim() || null,
      description: input('desc').value.trim() || null,
      brand: input('brand').value.trim() || null,
      size_label: input('size').value.trim() || null,
      ingredients: input('ingr').value.trim() || null,
      usage: input('usage').value.trim() || null,
      is_active: active.checked,
    };
    const q = isNew ? sb.from('products').insert(payload) : sb.from('products').update(payload).eq('id', row.id);
    const { error } = await q;
    if (error) return fail(error, 'ვერ შეინახა');
    toast('შენახულია');
    return done();
  });

  clear(box);
  box.append(form);
}

/* ---------- orders ---------- */

async function ordersTab(box) {
  const { data, error } = await sb.from('orders')
    .select('*, order_items(product_name, unit_price, quantity)')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;

  clear(box);
  box.append(h('h2', {}, `შეკვეთები (${data.length})`));
  if (!data.length) box.append(h('p', { class: 'muted' }, 'შეკვეთები ჯერ არ არის.'));

  const update = async (id, patch, label) => {
    const { error: e } = await sb.from('orders').update(patch).eq('id', id);
    if (e) fail(e, label); else toast('შენახულია');
  };

  for (const o of data) {
    box.append(h('article', { class: 'panel order' },
      h('div', { class: 'row between' },
        h('strong', {}, `#${o.order_number}`),
        h('span', { class: 'muted' }, new Date(o.created_at).toLocaleString('ka-GE'))),
      h('p', {}, `${o.customer_name} · `, h('a', { href: `tel:${o.phone.replace(/[^0-9+]/g, '')}` }, o.phone)),
      h('p', { class: 'muted' }, `${o.city}, ${o.address}`),
      o.note ? h('p', { class: 'muted' }, `კომენტარი: ${o.note}`) : null,
      h('ul', { class: 'items' }, o.order_items.map((i) => h('li', {}, `${i.product_name} × ${i.quantity} — ${money(i.unit_price * i.quantity)}`))),
      h('p', {}, `მიწოდება: ${money(o.delivery_fee)} · `, h('strong', {}, `ჯამი: ${money(o.total)}`), ` · ${PAY_METHOD[o.payment_method] || o.payment_method}`),
      h('div', { class: 'row' },
        h('label', { class: 'inline' }, 'სტატუსი ',
          selectEl(STATUS, o.status, { onchange: (e) => update(o.id, { status: e.target.value }, 'სტატუსი') })),
        h('label', { class: 'inline' }, 'გადახდა ',
          selectEl(PAY_STATUS, o.payment_status, { onchange: (e) => update(o.id, { payment_status: e.target.value }, 'გადახდა') }))),
    ));
  }
}

/* ---------- categories ---------- */

async function categoriesTab(box) {
  const { data, error } = await sb.from('categories').select('*').order('sort_order').order('name');
  if (error) throw error;
  const reload = () => categoriesTab(box).catch((e) => fail(e));

  const name = inputRow('დასახელება', 'name', { required: true, maxlength: 120 });
  const slug = inputRow('ბმულის სახელი', 'slug', { required: true, maxlength: 120 });
  const order = inputRow('რიგითობა', 'sort_order', { type: 'number', step: '1', value: data.length });
  const n = (el) => el.querySelector('input');
  let touched = false;
  n(slug).addEventListener('input', () => { touched = true; });
  n(name).addEventListener('input', () => { if (!touched) n(slug).value = slugify(n(name).value); });

  const form = h('form', { class: 'form panel' }, h('h3', {}, 'ახალი კატეგორია'), name, slug, order,
    h('div', { class: 'row end' }, h('button', { class: 'btn primary', type: 'submit' }, 'დამატება')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { error: err } = await sb.from('categories').insert({
      name: n(name).value.trim(), slug: n(slug).value.trim(), sort_order: Math.floor(Number(n(order).value) || 0),
    });
    if (err) return fail(err, 'ვერ დაემატა');
    toast('დაემატა');
    return reload();
  });

  clear(box);
  box.append(
    h('h2', {}, `კატეგორიები (${data.length})`),
    h('ul', { class: 'plain' }, data.map((c) => h('li', { class: 'row between' },
      h('span', {}, `${c.name} `, h('span', { class: 'muted' }, `(${c.slug})`)),
      h('span', { class: 'actions' },
        h('label', { class: 'check' }, h('input', {
          type: 'checkbox', checked: c.is_active,
          onchange: async (e) => {
            const { error: err } = await sb.from('categories').update({ is_active: e.target.checked }).eq('id', c.id);
            if (err) { e.target.checked = !e.target.checked; fail(err); } else toast('შენახულია');
          },
        }), ' აქტიური'),
        h('button', {
          class: 'link danger', type: 'button',
          onclick: async () => {
            if (!confirm(`წავშალო „${c.name}“? პროდუქტები დარჩება, კატეგორიის გარეშე.`)) return;
            const { error: err } = await sb.from('categories').delete().eq('id', c.id);
            if (err) fail(err); else { toast('წაიშალა'); reload(); }
          },
        }, 'წაშლა'))))),
    form,
  );
}

/* ---------- settings ---------- */

async function settingsTab(box) {
  const { data, error } = await sb.from('settings').select('key,value');
  if (error) throw error;
  const s = Object.fromEntries(data.map((r) => [r.key, r.value]));

  const name = inputRow('მაღაზიის სახელი', 'store_name', { maxlength: 80, value: s.store_name ?? '' });
  const fee = inputRow('მიწოდების ფასი', 'delivery_fee', { type: 'number', step: '0.01', min: '0', value: s.delivery_fee ?? 0 });
  const free = inputRow('უფასო მიწოდება ამ თანხიდან (ცარიელი = არასოდეს)', 'free_delivery_from', { type: 'number', step: '0.01', min: '0', value: s.free_delivery_from ?? '' });
  const notice = inputRow('ჯანმრთელობის გაფრთხილება (ჩანს საიტზე; ცარიელი = არ ჩანს)', 'health_notice', { tag: 'textarea', rows: 5, maxlength: 800, value: s.health_notice ?? '' });
  const v = (el) => el.querySelector('input,textarea').value;

  const form = h('form', { class: 'form panel' }, h('h3', {}, 'პარამეტრები'), name, fee, free, notice,
    h('div', { class: 'row end' }, h('button', { class: 'btn primary', type: 'submit' }, 'შენახვა')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const now = new Date().toISOString();
    const rows = [
      { key: 'store_name', value: v(name).trim() || 'მაღაზია', updated_at: now },
      { key: 'delivery_fee', value: Number(v(fee)) || 0, updated_at: now },
      { key: 'health_notice', value: v(notice).trim(), updated_at: now },
    ];
    if (v(free) === '') {
      const { error: err } = await sb.from('settings').delete().eq('key', 'free_delivery_from');
      if (err) return fail(err, 'ვერ შეინახა');
    } else {
      rows.push({ key: 'free_delivery_from', value: Number(v(free)), updated_at: now });
    }
    const { error: err } = await sb.from('settings').upsert(rows, { onConflict: 'key' });
    if (err) return fail(err, 'ვერ შეინახა');
    return toast('შენახულია');
  });

  clear(box);
  box.append(form);
}

/* ---------- boot ---------- */

async function boot() {
  if (!configured) { configMissing(); return; }
  const { data } = await sb.auth.getSession();
  if (data.session) await enter(); else loginView();
  // Synchronous UI work only inside this callback (awaiting Supabase calls here can deadlock).
  sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') loginView(); });
}

boot();

import { CURRENCY } from './config.js';

/**
 * Tiny DOM builder. Text is always added as text nodes (never as HTML),
 * so data coming from the database cannot inject markup or scripts.
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = Boolean(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const $ = (selector, root = document) => root.querySelector(selector);

export const clear = (el) => el.replaceChildren();

export const money = (n) => `${(Number(n) || 0).toFixed(2)} ${CURRENCY}`;

/** Only allow http(s) image/link URLs coming from the database. */
export function safeUrl(u) {
  if (!u) return '';
  try {
    const x = new URL(String(u), location.href);
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : '';
  } catch {
    return '';
  }
}

export function toastFactory() {
  const el = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
  document.body.append(el);
  let timer;
  return (msg, bad = false) => {
    el.textContent = msg;
    el.className = `toast show${bad ? ' bad' : ''}`;
    clearTimeout(timer);
    timer = setTimeout(() => { el.className = 'toast'; }, 4000);
  };
}

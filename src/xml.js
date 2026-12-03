// Tiny XML reader/writer for invoices: namespaces are reduced to local names. No dependencies.
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const dec = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e]));
export function parse(xml) {
  xml = xml.replace(/^﻿/, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '');
  const root = { name: '#root', attrs: {}, kids: [], text: '' }, stack = [root]; const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w.:-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g; let m;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[1] != null) { top.text += m[1]; continue; }
    if (m[6] != null) { top.text += dec(m[6]); continue; }
    const local = m[3].includes(':') ? m[3].split(':').pop() : m[3];
    if (m[2]) { if (stack.length > 1) stack.pop(); continue; }
    const attrs = {}; for (const a of m[4].matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1].includes(':') && !a[1].startsWith('xmlns') ? a[1].split(':').pop() : a[1]] = dec(a[2] ?? a[3]);
    const el = { name: local, attrs, kids: [], text: '' }; top.kids.push(el); if (!m[5]) stack.push(el);
  }
  const doc = root.kids[0]; if (!doc) throw new Error('not XML'); return doc;
}
// path helpers: q(el, 'AccountingSupplierParty/Party/PartyName/Name')
export const all = (el, p) => { let cur = [el]; for (const part of p.split('/')) cur = cur.flatMap((e) => e.kids.filter((k) => k.name === part)); return cur; };
export const one = (el, p) => (el ? all(el, p)[0] || null : null);
export const txt = (el, p) => { const e = p ? one(el, p) : el; return e ? e.text.trim() : null; };
export const num = (el, p) => { const t = txt(el, p); return t == null || t === '' ? null : +t; };
// writer
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const attrStr = (attrs) => Object.entries(attrs || {}).filter(([, x]) => x != null && x !== '').map(([k, x]) => ` ${k}="${esc(x)}"`).join('');
export function el(name, attrs, ...kids) {   // children are XML strings made by el() / v()
  kids = kids.flat().filter((k) => k != null && k !== false && k !== '');
  if (!kids.length) return '';   // empty elements are left out on purpose (invoice rules dislike empty tags)
  return `<${name}${attrStr(attrs)}>${kids.join('')}</${name}>`;
}
export const v = (name, value, attrs) => (value == null || value === '' ? null : `<${name}${attrStr(attrs)}>${esc(value)}</${name}>`);
export function pretty(xml) {   // indent for humans
  let depth = 0; return xml.replace(/></g, '>\n<').split('\n').map((l) => { if (/^<\//.test(l)) depth--; const out = '  '.repeat(Math.max(0, depth)) + l; if (/^<[^/!?][^>]*[^/]>$/.test(l) && !/<\/[^>]+>$/.test(l)) depth++; return out; }).join('\n');
}

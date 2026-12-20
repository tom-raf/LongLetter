// Shared encryption helpers for the reader and the author page.
// The letter is stored in letter.json. Each entry is encrypted with AES-GCM.
// The key comes from the shared password through PBKDF2, so the repo and the
// public site only ever hold encrypted text.

const LL = (() => {
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const KEY_STORE = 'll:key';
  const CHECK_TEXT = 'the-long-letter';

  const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  async function deriveKey(password, saltB64, iterations) {
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: fromB64(saltB64), iterations, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptText(key, text) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
    return { iv: toB64(iv), ct: toB64(ct) };
  }

  async function decryptText(key, box) {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(box.iv) }, key, fromB64(box.ct));
    return dec.decode(pt);
  }

  // Returns the key if the password is right, otherwise null.
  async function unlock(letter, password) {
    const key = await deriveKey(password, letter.salt, letter.iterations);
    try {
      if ((await decryptText(key, letter.check)) === CHECK_TEXT) return key;
    } catch (e) { /* wrong password */ }
    return null;
  }

  async function newLetter(password) {
    const salt = toB64(crypto.getRandomValues(new Uint8Array(16)));
    const iterations = 250000;
    const key = await deriveKey(password, salt, iterations);
    const check = await encryptText(key, CHECK_TEXT);
    return { letter: { v: 1, salt, iterations, check, entries: [] }, key };
  }

  async function decryptEntries(letter, key) {
    const out = [];
    for (const e of letter.entries) {
      const data = JSON.parse(await decryptText(key, e));
      out.push({ id: e.id, date: data.date, text: data.text });
    }
    out.sort((a, b) => (a.date < b.date ? -1 : 1));
    return out;
  }

  async function saveKey(key, salt) {
    const raw = await crypto.subtle.exportKey('raw', key);
    localStorage.setItem(KEY_STORE, JSON.stringify({ salt, k: toB64(raw) }));
  }

  async function loadKey(letter) {
    try {
      const s = JSON.parse(localStorage.getItem(KEY_STORE) || 'null');
      if (!s || s.salt !== letter.salt) return null;
      const key = await crypto.subtle.importKey('raw', fromB64(s.k), 'AES-GCM', true, ['encrypt', 'decrypt']);
      if ((await decryptText(key, letter.check)) === CHECK_TEXT) return key;
    } catch (e) { /* stale key */ }
    return null;
  }

  function forgetKey() { localStorage.removeItem(KEY_STORE); }

  async function fetchLetter() {
    const res = await fetch('letter.json?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('letter.json not found');
    return res.json();
  }

  // Very small Markdown: paragraphs, line breaks, *italic*, **bold**.
  function render(text) {
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return text.trim().split(/\n\s*\n/).map((para) => {
      let h = esc(para.trim());
      h = h.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
      return '<p>' + h.replace(/\n/g, '<br>') + '</p>';
    }).join('');
  }

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dateLabels(iso) {
    const d = new Date(iso);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return { paper: d.getDate() + ' ' + MONTHS[d.getMonth()], dark: dd + '.' + mm, month: d.getFullYear() + '-' + mm };
  }

  return { encryptText, unlock, newLetter, decryptEntries, saveKey, loadKey, forgetKey, fetchLetter, render, dateLabels, MONTHS };
})();

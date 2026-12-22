// Shared encryption helpers for the reader and the author page.
// The letter is stored in letter.json. Each entry is encrypted with AES-GCM.
// The key comes from the shared password through PBKDF2, so the repo and the
// public site only ever hold encrypted text.

const LL = (() => {
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const KEY_STORE = 'll:key';
  const CHECK_TEXT = 'the-long-letter';
  // Early pieces were saved without the author's local time. They were written in the UK.
  const OLD_ENTRY_ZONE = 'Europe/London';

  // In chunks, because a long text has too many bytes for one call.
  function toB64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  // Text to base64 and back, for the GitHub API.
  const textToB64 = (text) => toB64(enc.encode(text));
  const b64ToText = (s) => dec.decode(fromB64(s.replace(/\s/g, '')));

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
      out.push({ id: e.id, date: data.date, local: data.local || localStamp(new Date(data.date), OLD_ENTRY_ZONE), text: data.text });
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
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  // The author's clock when a piece is added, as 'YYYY-MM-DDTHH:MM'. It is saved
  // with the piece, so every reader sees the author's day whatever their time zone.
  function localStamp(d, timeZone) {
    const p = {};
    new Intl.DateTimeFormat('en-GB', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(d).forEach((x) => { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute;
  }

  // Takes a localStamp string. Never convert it with new Date(): that brings back
  // the reader's time zone.
  function dateLabels(local) {
    const [day, time] = local.split('T');
    const [y, mm, dd] = day.split('-');
    const m = Number(mm) - 1;
    const long = Number(dd) + ' ' + MONTHS_LONG[m] + ' ' + y;
    return { paper: Number(dd) + ' ' + MONTHS[m], dark: dd + '.' + mm, month: y + '-' + mm, day, long, full: long + ', ' + time };
  }

  return { textToB64, b64ToText, encryptText, decryptText, unlock, newLetter, decryptEntries, saveKey, loadKey, forgetKey, fetchLetter, render, localStamp, dateLabels, MONTHS };
})();

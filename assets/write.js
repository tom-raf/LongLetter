(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const show = (id) => ['connect', 'setup', 'unlock', 'write'].forEach((s) => $(s).classList.toggle('hidden', s !== id));
  const status = (id, msg, kind) => { $(id).textContent = msg; $(id).className = 'status' + (kind ? ' ' + kind : ''); };

  function setTheme(t) {
    root.dataset.theme = t;
    localStorage.setItem('ll:theme', t);
    document.querySelectorAll('[data-set-theme]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.setTheme === t)));
  }
  document.querySelectorAll('[data-set-theme]').forEach((b) => b.addEventListener('click', () => setTheme(b.dataset.setTheme)));
  setTheme(root.dataset.theme || 'dark');

  // ---- GitHub settings ----
  const cfg = JSON.parse(localStorage.getItem('ll:gh') || '{}');
  function guessRepo() {
    const m = location.hostname.match(/^([^.]+)\.github\.io$/);
    const name = location.pathname.split('/').filter(Boolean)[0];
    return m && name && !name.endsWith('.html') ? m[1] + '/' + name : '';
  }
  $('repo').value = cfg.repo || guessRepo();
  $('branch').value = cfg.branch || 'main';
  $('token').value = cfg.token || '';
  $('settings-btn').addEventListener('click', () => show('connect'));

  const api = (path, opts = {}) => fetch('https://api.github.com/repos/' + cfg.repo + path, {
    ...opts,
    headers: { Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
  });

  const b64encode = (str) => {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  const b64decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

  // Returns { letter, sha } or { letter: null } when the file does not exist yet.
  async function readLetter() {
    const res = await api('/contents/letter.json?ref=' + encodeURIComponent(cfg.branch), { cache: 'no-store' });
    if (res.status === 404) return { letter: null, sha: null };
    if (!res.ok) throw new Error('GitHub said ' + res.status + '. Check the repository name and token.');
    const j = await res.json();
    return { letter: JSON.parse(b64decode(j.content)), sha: j.sha };
  }

  async function writeLetter(letter, sha, message) {
    const res = await api('/contents/letter.json', {
      method: 'PUT',
      body: JSON.stringify({ message, branch: cfg.branch, content: b64encode(JSON.stringify(letter, null, 1) + '\n'), ...(sha ? { sha } : {}) }),
    });
    if (!res.ok) throw new Error('GitHub said ' + res.status + ' when saving.');
    return (await res.json()).content.sha;
  }

  $('connect-save').addEventListener('click', async () => {
    cfg.repo = $('repo').value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '');
    cfg.branch = $('branch').value.trim() || 'main';
    cfg.token = $('token').value.trim();
    localStorage.setItem('ll:gh', JSON.stringify(cfg));
    status('connect-status', 'Checking…');
    start();
  });

  // ---- State ----
  let key = null;
  let entries = [];

  async function start() {
    if (!cfg.repo || !cfg.token) return show('connect');
    let r;
    try { r = await readLetter(); } catch (e) { show('connect'); return status('connect-status', e.message, 'bad'); }
    if (!r.letter) return show('setup');
    key = await LL.loadKey(r.letter);
    if (!key) return show('unlock');
    await openWriter(r.letter);
  }

  $('setup-go').addEventListener('click', async () => {
    const a = $('new-pw').value, b = $('new-pw2').value;
    if (a.length < 6) return status('setup-status', 'Use at least 6 characters.', 'bad');
    if (a !== b) return status('setup-status', 'The two passwords do not match.', 'bad');
    status('setup-status', 'Creating…');
    try {
      const made = await LL.newLetter(a);
      await writeLetter(made.letter, null, 'Start the long letter');
      key = made.key;
      await LL.saveKey(key, made.letter.salt);
      await openWriter(made.letter);
    } catch (e) { status('setup-status', e.message, 'bad'); }
  });

  $('unlock-go').addEventListener('click', async () => {
    status('unlock-status', 'Unlocking…');
    try {
      const { letter } = await readLetter();
      key = await LL.unlock(letter, $('pw').value);
      if (!key) return status('unlock-status', 'Wrong password.', 'bad');
      await LL.saveKey(key, letter.salt);
      await openWriter(letter);
    } catch (e) { status('unlock-status', e.message, 'bad'); }
  });

  // ---- Writing ----
  const DRAFT = 'll:draft';
  $('text').value = localStorage.getItem(DRAFT) || '';
  $('today').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  async function openWriter(letter) {
    entries = await LL.decryptEntries(letter, key);
    show('write');
    updatePreview();
    $('text').focus();
  }

  function entryHTML(e, cls) {
    const d = LL.dateLabels(e.local);
    const sec = document.createElement('section');
    sec.className = 'entry ' + cls;
    sec.innerHTML = '<span class="date"><span class="d-paper"></span><span class="d-dark"></span></span>' + LL.render(e.text || ' ');
    sec.querySelector('.d-paper').textContent = d.paper;
    sec.querySelector('.d-dark').textContent = d.dark;
    return sec;
  }

  function updatePreview() {
    const text = $('text').value;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    $('count').textContent = words + (words === 1 ? ' word' : ' words') + ' · draft saved on this device';
    localStorage.setItem(DRAFT, text);
    const p = $('preview');
    p.innerHTML = '';
    entries.slice(-2).forEach((e) => p.appendChild(entryHTML(e, 'old')));
    if (!entries.length) {
      const s = document.createElement('p');
      s.className = 'salutation';
      s.textContent = 'Dear Ayo,';
      p.appendChild(s);
    }
    if (text.trim()) p.appendChild(entryHTML({ local: LL.localStamp(new Date()), text }, 'is-new'));
  }
  $('text').addEventListener('input', updatePreview);

  $('add').addEventListener('click', async () => {
    const text = $('text').value.trim();
    if (!text) return status('write-status', 'Write something first.', 'bad');
    $('add').disabled = true;
    status('write-status', 'Saving…');
    try {
      const { letter, sha } = await readLetter(); // re-read so nothing is lost
      const now = new Date();
      const local = LL.localStamp(now);
      const id = now.toISOString().replace(/[-:.]/g, '').slice(0, 15) + Math.random().toString(36).slice(2, 6);
      const box = await LL.encryptText(key, JSON.stringify({ date: now.toISOString(), local, text }));
      letter.entries.push({ id, ...box });
      await writeLetter(letter, sha, 'Add to the letter, ' + local.slice(0, 10));
      entries = await LL.decryptEntries(letter, key);
      $('text').value = '';
      updatePreview();
      status('write-status', 'Added. Readers will see it in a minute or two, once GitHub Pages updates.', 'ok');
    } catch (e) {
      status('write-status', e.message + ' Your text is still here.', 'bad');
    }
    $('add').disabled = false;
  });

  start();
})();

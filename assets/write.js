(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const show = (id) => ['connect', 'setup', 'unlock', 'write', 'comments'].forEach((s) => $(s).classList.toggle('hidden', s !== id));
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

  // Returns { letter, sha } or { letter: null } when the file does not exist yet.
  async function readLetter() {
    const res = await api('/contents/letter.json?ref=' + encodeURIComponent(cfg.branch), { cache: 'no-store' });
    if (res.status === 404) return { letter: null, sha: null };
    if (!res.ok) throw new Error('GitHub said ' + res.status + '. Check the repository name and token.');
    const j = await res.json();
    return { letter: JSON.parse(LL.b64ToText(j.content)), sha: j.sha };
  }

  async function writeLetter(letter, sha, message) {
    const res = await api('/contents/letter.json', {
      method: 'PUT',
      body: JSON.stringify({ message, branch: cfg.branch, content: LL.textToB64(JSON.stringify(letter, null, 1) + '\n'), ...(sha ? { sha } : {}) }),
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
    $('comments-btn').classList.remove('hidden');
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

  // Marks the cursor's place in the text, so the preview can scroll to it.
  // The mark goes after the last letter or star before the cursor. There it
  // cannot split a paragraph or break *italic* and **bold**.
  const MARK = '\uE000';
  function withMark(text, pos) {
    while (pos > 0 && /\s/.test(text[pos - 1])) pos--;
    if (pos === 0) pos = text.search(/\S/);
    while (text[pos] === '*') pos++;
    return text.slice(0, pos) + MARK + text.slice(pos);
  }

  // Swaps the mark for an empty element and returns it.
  function takeMark(el) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const at = walk.currentNode.data.indexOf(MARK);
      if (at < 0) continue;
      const rest = walk.currentNode.splitText(at);
      rest.deleteData(0, MARK.length);
      const spot = document.createElement('span');
      rest.before(spot);
      return spot;
    }
    return null;
  }

  // Scrolls only the preview box, and only when the spot is near an edge or out of sight.
  function follow(p, spot) {
    if (!spot) { p.scrollTop = p.scrollHeight; return; }
    const box = p.getBoundingClientRect();
    const at = spot.getBoundingClientRect();
    const room = Math.min(72, box.height / 4);
    if (at.bottom > box.bottom - room) p.scrollTop += at.bottom - (box.bottom - room);
    else if (at.top < box.top + room) p.scrollTop -= box.top + room - at.top;
  }

  function updatePreview() {
    const text = $('text').value;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    $('count').textContent = words + (words === 1 ? ' word' : ' words') + ' · draft saved on this device';
    localStorage.setItem(DRAFT, text);
    const p = $('preview');
    const top = p.scrollTop;
    p.innerHTML = '';
    entries.slice(-2).forEach((e) => p.appendChild(entryHTML(e, 'old')));
    if (!entries.length) {
      const s = document.createElement('p');
      s.className = 'salutation';
      s.textContent = 'Dear Ayo,';
      p.appendChild(s);
    }
    let spot = null;
    if (text.trim()) {
      const el = entryHTML({ local: LL.localStamp(new Date()), text: withMark(text, $('text').selectionEnd) }, 'is-new');
      spot = takeMark(el);
      p.appendChild(el);
    }
    p.scrollTop = top;
    follow(p, spot);
  }
  $('text').addEventListener('input', updatePreview);
  // Clicking or moving to another part of the text brings the preview there too.
  document.addEventListener('selectionchange', () => {
    if (document.activeElement === $('text')) updatePreview();
  });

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

  // ---- Reader comments ----
  const commentsState = (on) => {
    $('comments-state').textContent = on ? 'Comments are on.' : 'Comments are off.';
    $('comments-off').classList.toggle('hidden', !on);
    $('comments-on').textContent = on ? 'Save new token' : 'Turn on comments';
  };

  $('comments-btn').addEventListener('click', async () => {
    show('comments');
    status('comments-status', 'Checking…');
    try {
      const { letter } = await readLetter();
      const now = await LLComments.settings(letter, key);
      $('comments-repo').value = now ? now.repo : cfg.repo + 'Comments';
      commentsState(!!now);
      status('comments-status', '');
    } catch (e) { status('comments-status', e.message, 'bad'); }
  });
  $('comments-back').addEventListener('click', () => show('write'));

  $('comments-on').addEventListener('click', async () => {
    const repo = $('comments-repo').value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '');
    const token = $('comments-token').value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return status('comments-status', 'Write the repository as owner/name.', 'bad');
    if (repo.toLowerCase() === cfg.repo.toLowerCase()) return status('comments-status', 'Use a separate repository, not the one that holds the letter.', 'bad');
    if (!token) return status('comments-status', 'Paste the token for the comments repository.', 'bad');
    if (token === cfg.token) return status('comments-status', 'That is your own token for the letter. Make a new one for the comments repository only.', 'bad');
    $('comments-on').disabled = true;
    status('comments-status', 'Checking the token…');
    try {
      const gh = LLComments.client(repo, token);
      if (await gh.canWriteTo(cfg.repo, 'README.md')) throw new Error('This token can also change your letter. Make one that can only reach the comments repository.');
      try { await gh.change(() => {}); } catch (e) { throw new Error(e.message + ' Check the repository name, and that the token has Contents: read and write on it.'); }
      const box = await LLComments.lockSettings(key, repo, token);
      const { letter, sha } = await readLetter();
      letter.comments = box;
      await writeLetter(letter, sha, 'Turn on reader comments');
      $('comments-token').value = '';
      commentsState(true);
      status('comments-status', 'Comments are on. Your reader will see them in a minute or two, once GitHub Pages updates.', 'ok');
    } catch (e) { status('comments-status', e.message, 'bad'); }
    $('comments-on').disabled = false;
  });

  $('comments-off').addEventListener('click', async () => {
    status('comments-status', 'Turning off…');
    try {
      const { letter, sha } = await readLetter();
      delete letter.comments;
      await writeLetter(letter, sha, 'Turn off reader comments');
      commentsState(false);
      status('comments-status', 'Comments are off. Delete the comments token on GitHub too, because old copies of the letter still hold it in locked form.', 'ok');
    } catch (e) { status('comments-status', e.message, 'bad'); }
  });

  start();
})();

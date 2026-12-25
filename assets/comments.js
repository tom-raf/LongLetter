// Reader comments. One comment per piece, of any length, encrypted with the letter key.
//
// Comments live in comments.json in a separate repository. The token that can
// write there is stored in letter.json, encrypted with the letter key, so only
// someone with the reader password can use it. It must not reach the letter repo.

const LLComments = (() => {
  const READER = 'Ayo';
  const FILE = 'comments.json';
  const CACHE = 'll:comments';
  const SEEN = 'll:commentsSeen';
  const SHOWN = 'll:commentsShown';
  const DRAFT = 'll:commentDraft:';
  const TIMEOUT = 30000;

  function store(name, value) {
    try {
      if (value === null) localStorage.removeItem(name);
      else localStorage.setItem(name, value);
    } catch (e) { /* storage full or blocked */ }
  }

  // ---- Reading and writing one JSON file through the GitHub API ----
  // The file is comments.json unless another one is named.
  function client(repo, token, { name = FILE, empty = { v: 1, comments: {} }, message = 'Update comments' } = {}) {
    async function call(path, opts = {}) {
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), TIMEOUT);
      try {
        const res = await fetch('https://api.github.com/repos/' + repo + path, {
          ...opts,
          cache: 'no-store',
          signal: stop.signal,
          headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
        });
        const text = await res.text();
        let body = null;
        try { body = JSON.parse(text); } catch (e) { /* not JSON */ }
        return { status: res.status, ok: res.ok, body };
      } finally {
        clearTimeout(timer);
      }
    }

    function fail(status) {
      const err = new Error('GitHub said ' + status + '.');
      err.status = status;
      return err;
    }

    async function read() {
      const r = await call('/contents/' + name);
      if (r.status === 404) return { file: structuredClone(empty), sha: null };
      if (!r.ok) throw fail(r.status);
      let content = r.body.content;
      if (r.body.encoding === 'none') { // GitHub leaves the content out above 1 MB
        const blob = await call('/git/blobs/' + r.body.sha);
        if (!blob.ok) throw fail(blob.status);
        content = blob.body.content;
      }
      return { file: JSON.parse(LL.b64ToText(content)), sha: r.body.sha };
    }

    async function changeOnce(apply) {
      for (let attempt = 0; ; attempt++) {
        const { file, sha } = await read();
        await apply(file);
        const r = await call('/contents/' + name, {
          method: 'PUT',
          body: JSON.stringify({ message, content: LL.textToB64(JSON.stringify(file, null, 1) + '\n'), ...(sha ? { sha } : {}) }),
        });
        if (r.ok) return file;
        // 409 or 422: another device saved first. Read again and reapply.
        if ((r.status !== 409 && r.status !== 422) || attempt === 3) throw fail(r.status);
        await new Promise((done) => setTimeout(done, 400 * (attempt + 1)));
      }
    }

    // One change at a time, so two quick saves never race each other.
    let queue = Promise.resolve();
    function change(apply) {
      const job = queue.then(() => changeOnce(apply));
      queue = job.catch(() => {});
      return job;
    }

    // True when the token is also allowed to write to another repo. The made-up
    // sha can never match, so GitHub refuses the write in every case: with 403 or
    // 404 when the token has no access, and with 409 or 422 when it has.
    async function canWriteTo(otherRepo, path) {
      const res = await fetch('https://api.github.com/repos/' + otherRepo + '/contents/' + path, {
        method: 'PUT',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
        body: JSON.stringify({ message: 'Access check', content: 'Lg==', sha: '0'.repeat(40) }),
      });
      return res.ok || res.status === 409 || res.status === 422;
    }

    return { read, change, canWriteTo };
  }

  // The settings kept in letter.json. Returns null when comments are off.
  async function settings(letter, key) {
    if (!letter.comments) return null;
    return JSON.parse(await LL.decryptText(key, letter.comments));
  }
  const lockSettings = (key, repo, token) => LL.encryptText(key, JSON.stringify({ repo, token }));

  // The piece id is inside the encrypted text, so a comment cannot be moved to
  // another piece without the password.
  async function decryptAll(file, key) {
    const out = new Map();
    for (const [id, box] of Object.entries(file.comments)) {
      try {
        const c = JSON.parse(await LL.decryptText(key, box));
        if (c.entry === id) out.set(id, c);
      } catch (e) { /* not written with this key */ }
    }
    return out;
  }

  // ---- On the reading page ----
  // entries: [{ id, el }] where el holds .c-toggle and .comment.
  // author: true on the author's own device, which shows comments but cannot write them.
  async function mount({ letter, key, entries, author, onNew }) {
    let conf;
    try { conf = await settings(letter, key); } catch (e) { return; }
    if (!conf) return;
    document.body.classList.add('has-comments');
    const gh = client(conf.repo, conf.token);
    const paint = new Map();
    let comments = new Map();
    let loaded = false;

    function make(tag, cls, text) {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      if (text !== undefined) el.textContent = text;
      return el;
    }
    function button(cls, text, onClick) {
      const b = make('button', cls, text);
      b.type = 'button';
      b.addEventListener('click', onClick);
      return b;
    }

    // The button at the top shows or hides every comment. Until it is used, comments
    // show where there is a margin for them, and stay closed on small screens.
    const wide = matchMedia('(min-width: 1280px)');
    const allButtons = document.querySelectorAll('.c-all');
    const chosen = localStorage.getItem(SHOWN);
    let shown = chosen ? chosen === 'yes' : wide.matches;

    function updateAll() {
      document.body.classList.toggle('comments-hidden', !shown && comments.size > 0);
      allButtons.forEach((b) => {
        b.textContent = shown ? 'hide comments' : 'show comments';
        b.classList.toggle('hidden', !comments.size);
      });
    }
    function showAll(on) {
      shown = on;
      paint.forEach((p, id) => p.setOpen(on && comments.has(id)));
      updateAll();
    }
    allButtons.forEach((b) => b.addEventListener('click', () => {
      showAll(!shown);
      store(SHOWN, shown ? 'yes' : 'no');
    }));
    wide.addEventListener('change', () => { if (loaded && !localStorage.getItem(SHOWN)) showAll(wide.matches); });

    const lastSeen = localStorage.getItem(SEEN) || '';
    const isNew = (c) => author && c.at > lastSeen;

    function setup({ id, el }) {
      const box = el.querySelector('.comment');
      const toggle = el.querySelector('.c-toggle');
      const draftKey = DRAFT + id;
      let mode = 'view'; // view, edit, saving, confirm
      let problem = '';

      const getDraft = () => localStorage.getItem(draftKey);
      const setDraft = (text) => store(draftKey, text);
      const setOpen = (open) => { el.classList.toggle('is-open', open); toggle.setAttribute('aria-expanded', String(open)); };

      function go(next) { mode = next; draw(); }

      function edit() {
        setOpen(true);
        go('edit');
        const area = box.querySelector('textarea');
        area.focus();
        area.setSelectionRange(area.value.length, area.value.length);
      }

      // text === null deletes the comment.
      async function save(text) {
        problem = '';
        if (text !== null) setDraft(text);
        go('saving');
        try {
          const now = new Date();
          const c = text === null ? null : { entry: id, at: now.toISOString(), local: LL.localStamp(now), text };
          const locked = c && await LL.encryptText(key, JSON.stringify(c));
          const file = await gh.change((f) => { if (locked) f.comments[id] = locked; else delete f.comments[id]; });
          store(CACHE, JSON.stringify(file));
          if (c) comments.set(id, c); else comments.delete(id);
          setDraft(null);
          if (!c) setOpen(false);
          updateAll();
        } catch (e) {
          const what = text === null ? 'The comment is not deleted yet.' : 'Your comment is safe on this device.';
          problem = e.status === 401 || e.status === 403 || e.status === 404
            ? 'Comments have stopped working. Please tell the author. ' + what
            : 'Could not reach GitHub. ' + what;
        }
        go('view');
      }

      function head(when, extra) {
        const h = make('div', 'c-head');
        h.append(make('span', 'c-who', READER), document.createTextNode(' · '), when);
        if (extra) h.append(extra);
        return h;
      }
      function dateOf(c) {
        const d = LL.dateLabels(c.local);
        const s = make('span');
        s.title = d.full;
        s.append(make('span', 'd-paper', d.paper), make('span', 'd-dark', d.dark));
        return s;
      }
      function row(...items) {
        const r = make('div', 'c-row');
        r.append(...items);
        return r;
      }

      function drawEditor(c) {
        const old = getDraft();
        const label = make('label', 'c-label', 'Your comment');
        const area = make('textarea', 'c-field');
        area.id = 'c-' + id;
        area.rows = 4;
        area.value = old !== null ? old : (c ? c.text : '');
        label.htmlFor = area.id;
        area.addEventListener('input', () => setDraft(area.value));
        box.append(label, area, row(
          button('btn primary', 'Save', () => { const t = area.value.trim(); if (t) save(t); else area.focus(); }),
          button('c-link', 'Cancel', () => { setDraft(null); problem = ''; if (!comments.has(id)) setOpen(false); go('view'); })
        ));
      }

      function draw() {
        box.textContent = '';
        const c = comments.get(id);
        const draft = author ? null : getDraft();
        const unsent = draft !== null && draft.trim() !== '' && !(c && c.text === draft.trim());

        toggle.classList.toggle('hidden', !loaded || (author && !c));
        if (mode === 'edit') toggle.textContent = 'Writing';
        else if (unsent) toggle.textContent = 'Not sent';
        else toggle.textContent = c ? 'Comment' : '+ Comment';
        if (!loaded) return;

        if (mode === 'edit') return drawEditor(c);

        if (mode === 'saving') {
          const busy = make('span', 'c-busy', 'Saving…');
          busy.setAttribute('role', 'status');
          box.append(make('div', 'c-head', ''), make('p', 'c-text', draft !== null ? draft : (c ? c.text : '')));
          box.firstChild.append(make('span', 'c-who', READER), document.createTextNode(' · '), busy);
          return;
        }

        if (unsent) {
          box.append(head(make('span', 'c-bad', 'not sent yet')), make('p', 'c-text', draft));
          if (problem) { const p = make('p', 'c-problem', problem); p.setAttribute('role', 'alert'); box.append(p); }
          box.append(row(
            button('btn primary', problem ? 'Try again' : 'Send', () => save(draft.trim())),
            button('c-link', 'Edit', edit),
            button('c-link', 'Discard', () => { setDraft(null); problem = ''; if (!c) setOpen(false); go('view'); })
          ));
          return;
        }

        if (!c) {
          if (!author) box.append(button('c-link c-add', 'Add a comment', edit));
          return;
        }

        box.append(head(dateOf(c), isNew(c) ? make('span', 'c-new', 'new') : null), make('p', 'c-text', c.text));
        if (problem) { const p = make('p', 'c-problem', problem); p.setAttribute('role', 'alert'); box.append(p); }
        if (author) return;
        if (mode === 'confirm') {
          box.append(make('p', 'c-ask', 'Delete this comment?'), row(
            button('btn primary', 'Delete', () => save(null)),
            button('c-link', 'Keep it', () => go('view'))
          ));
          return;
        }
        box.append(row(button('c-link', 'Edit', edit), button('c-link', 'Delete', () => { problem = ''; go('confirm'); })));
      }

      toggle.addEventListener('click', () => {
        if (el.classList.contains('is-open')) return setOpen(false);
        if (mode === 'view' && !comments.has(id) && getDraft() === null) return edit();
        setOpen(true);
      });
      paint.set(id, { draw, setOpen });
    }

    entries.forEach(setup);

    async function use(file) {
      comments = await decryptAll(file, key);
      loaded = true;
      paint.forEach((p) => p.draw());
      showAll(shown);
    }

    const note = document.getElementById('comments-note');
    async function load() {
      note.classList.add('hidden');
      let file;
      try {
        file = (await gh.read()).file;
        store(CACHE, JSON.stringify(file));
      } catch (e) {
        // Fall back to the last copy on this device, which is still encrypted.
        let old = null;
        try { old = JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch (e2) { /* ignore */ }
        if (old && !loaded) await use(old);
        note.textContent = 'Could not load the latest comments. ';
        note.append(button('c-link', 'Try again', load));
        note.classList.remove('hidden');
        return;
      }
      await use(file);
      if (!author) return;
      const fresh = entries.filter(({ id }) => comments.has(id) && isNew(comments.get(id)));
      if (fresh.length) {
        if (wide.matches) showAll(true);
        fresh.forEach(({ id }) => paint.get(id).setOpen(true));
        onNew(fresh.length, fresh[0].el);
      }
      const newest = [...comments.values()].reduce((m, c) => (c.at > m ? c.at : m), lastSeen);
      if (newest) store(SEEN, newest);
    }
    await load();
  }

  return { client, settings, lockSettings, mount };
})();

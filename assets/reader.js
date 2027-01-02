(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;

  // Dark / paper switch
  function setTheme(t) {
    root.dataset.theme = t;
    localStorage.setItem('ll:theme', t);
    document.querySelectorAll('[data-set-theme]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.setTheme === t)));
  }
  document.querySelectorAll('[data-set-theme]').forEach((b) => b.addEventListener('click', () => setTheme(b.dataset.setTheme)));
  setTheme(root.dataset.theme || 'dark');
  $('print').addEventListener('click', () => window.print());

  let letter;

  async function start() {
    try {
      letter = await LL.fetchLetter();
    } catch (e) {
      showGate();
      $('gate-error').textContent = 'The letter has not been started yet.';
      $('open').disabled = true;
      return;
    }
    const key = await LL.loadKey(letter);
    if (key) return open(key);
    showGate();
  }

  function showGate() {
    $('gate').classList.remove('hidden');
    $('pw').focus();
  }

  $('gate-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    $('gate-error').textContent = '';
    $('open').disabled = true;
    $('open').textContent = 'Opening…';
    const key = await LL.unlock(letter, $('pw').value);
    $('open').disabled = false;
    $('open').textContent = 'Open the letter';
    if (!key) {
      $('gate-error').textContent = 'That word does not open it. Try again.';
      return;
    }
    if ($('remember').checked) await LL.saveKey(key, letter.salt);
    $('gate').classList.add('hidden');
    open(key);
  });

  async function open(key) {
    const entries = await LL.decryptEntries(letter, key);
    const lastSeen = localStorage.getItem('ll:lastSeen');
    const box = $('entries');
    const months = new Map();
    let marker = null;
    let newCount = 0;
    const parts = [];

    entries.forEach((e) => {
      const isNew = lastSeen && e.id > lastSeen;
      if (isNew && !marker) {
        marker = document.createElement('div');
        marker.className = 'marker';
        marker.id = 'new';
        marker.textContent = 'New since your last visit';
        box.appendChild(marker);
      }
      if (isNew) newCount++;
      const d = LL.dateLabels(e.local);
      const el = document.createElement('section');
      el.className = 'entry' + (isNew ? ' is-new' : '');
      el.id = 'e-' + e.id;
      el.innerHTML = '<div class="entry-head"><span class="date"><span class="d-paper"></span><span class="d-dark"></span></span>'
        + '<button type="button" class="c-toggle hidden" aria-expanded="false"></button></div>'
        + '<div class="entry-text">' + LLMarkdown.render(e.text) + '</div><aside class="comment" aria-label="Comment"></aside>';
      el.querySelector('.d-paper').textContent = d.paper;
      el.querySelector('.d-dark').textContent = d.dark;
      el.querySelector('.date').title = d.full;
      box.appendChild(el);
      parts.push({ id: e.id, el });
      if (!months.has(d.month)) months.set(d.month, { id: el.id, el, count: 0, fresh: 0 });
      months.get(d.month).count++;
      if (isNew) months.get(d.month).fresh++;
    });

    if (!entries.length) box.innerHTML = '<p class="empty">Nothing here yet.</p>';

    // Header text
    if (entries.length) {
      const first = LL.dateLabels(entries[0].local);
      const firstText = root.dataset.theme === 'dark' ? first.day : first.long;
      $('meta').textContent = 'since ' + firstText + ' · ' + entries.length + (entries.length === 1 ? ' entry' : ' entries');
    }

    // Month list
    const ol = $('months');
    const monthLinks = [];
    const keys = [...months.keys()];
    keys.forEach((m, i) => {
      const info = months.get(m);
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = '#' + info.id;
      a.textContent = m + (info.fresh ? ' (' + info.fresh + ' new)' : '');
      li.appendChild(a);
      ol.appendChild(li);
      monthLinks.push({ a, el: info.el });
    });
    if (keys.length > 1) $('rail').classList.remove('hidden');

    $('reader').classList.remove('hidden');
    $('print').classList.remove('hidden');

    // Remember the entry that was added last. It may not be the last on the page,
    // because the author can give an entry an earlier date.
    if (entries.length) localStorage.setItem('ll:lastSeen', entries.map((e) => e.id).sort().pop());

    // Pill: jump to new entries, or continue where you left off.
    const pill = $('pill');
    const saved = parseFloat(localStorage.getItem('ll:pos') || '0');
    if (marker && marker.getBoundingClientRect().top > innerHeight * 0.7) {
      pill.textContent = '↓ Jump to ' + newCount + ' new ' + (newCount === 1 ? 'entry' : 'entries');
      pill.onclick = () => { marker.scrollIntoView(); pill.classList.add('hidden'); };
      pill.classList.remove('hidden');
    } else if (saved > 0.04 && saved < 0.98) {
      pill.textContent = 'Continue where you left off';
      pill.onclick = () => {
        const max = document.documentElement.scrollHeight - innerHeight;
        scrollTo(0, saved * max);
        pill.classList.add('hidden');
      };
      pill.classList.remove('hidden');
    }

    // Reading progress and bookmark
    let tick = false;
    addEventListener('scroll', () => {
      if (tick) return;
      tick = true;
      requestAnimationFrame(() => {
        tick = false;
        const max = document.documentElement.scrollHeight - innerHeight;
        const p = max > 0 ? Math.min(1, scrollY / max) : 1;
        $('progress').style.width = (p * 100).toFixed(1) + '%';
        localStorage.setItem('ll:pos', p.toFixed(4));
        if (scrollY > 200 && !pill.classList.contains('hidden') && !marker) pill.classList.add('hidden');
        if (marker && marker.getBoundingClientRect().top < innerHeight * 0.6) pill.classList.add('hidden');
        let current = null;
        monthLinks.forEach((m) => { if (m.el.getBoundingClientRect().top < innerHeight * 0.4) current = m; });
        monthLinks.forEach((m) => m.a.classList.toggle('active', m === current));
      });
    }, { passive: true });
    dispatchEvent(new Event('scroll'));

    // Comments load after the letter, so a slow connection never holds it up.
    // A device with the author's GitHub token shows comments but cannot write them.
    let author = false;
    try { author = !!JSON.parse(localStorage.getItem('ll:gh') || '{}').token; } catch (e) { /* not the author */ }
    LLYearn.mount({ letter, key, author });
    LLComments.mount({
      letter, key, entries: parts, author,
      onNew: (count, el) => {
        const words = count + ' new ' + (count === 1 ? 'comment' : 'comments');
        $('meta').textContent = words;
        pill.textContent = '↓ Jump to ' + words;
        pill.onclick = () => { el.scrollIntoView(); pill.classList.add('hidden'); };
        pill.classList.remove('hidden');
      },
    });
  }

  start();
})();

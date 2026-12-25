// Yearn Counter. The reader presses a button and a number at the top goes up.
//
// The numbers live in yearns.json in the comments repository, saved with the
// comments token and encrypted with the letter key. Each device keeps its own
// running total and only ever writes that one number. The page shows the sum.
// So saving the same number twice is harmless, and two devices never overwrite
// each other.

const LLYearn = (() => {
  const FILE = 'yearns.json';
  const MINE = 'll:yearns'; // this device: { id, n, saved }
  const CACHE = 'll:yearnsFile';
  const WAIT = 2000; // save this long after the last press
  const MAX_WAIT = 10000; // but never hold presses back longer than this
  const RETRY = [5000, 20000, 60000, 300000];

  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
  const whole = (n) => (Number.isSafeInteger(n) && n > 0 ? n : 0);

  // author: true on the author's own device, which shows the number without the button.
  async function mount({ letter, key, author }) {
    let conf;
    try { conf = await LLComments.settings(letter, key); } catch (e) { return; }
    if (!conf) return;
    const gh = LLComments.client(conf.repo, conf.token, { name: FILE, empty: { v: 1, counts: {} }, message: 'Update yearns' });

    const box = document.getElementById('yearn');
    const label = document.getElementById('yearn-label');
    const number = document.getElementById('yearn-number');
    const add = document.getElementById('yearn-add');

    // Storage is read again each time, because another tab may have changed it.
    let memory = { id: newId(), n: 0, saved: 0 };
    function mine() {
      try {
        const m = JSON.parse(localStorage.getItem(MINE) || 'null');
        // Numbers only go up, so the larger one is the newer one.
        if (m && m.id) memory = m.id === memory.id
          ? { id: m.id, n: Math.max(whole(m.n), memory.n), saved: Math.max(whole(m.saved), memory.saved) }
          : { id: m.id, n: whole(m.n), saved: whole(m.saved) };
      } catch (e) { /* storage blocked: keep the copy in memory */ }
      return memory;
    }
    function keep(m) {
      memory = m;
      try { localStorage.setItem(MINE, JSON.stringify(m)); } catch (e) { /* storage full or blocked */ }
    }

    let others = null; // sum from all other devices, or null until it is known
    let failed = false;

    function draw() {
      const m = mine();
      const waiting = m.n - m.saved;
      if (others !== null) number.textContent = others + m.n;
      else number.textContent = waiting > 0 ? '+' + waiting : '…';
      const unsaved = failed && waiting > 0;
      label.textContent = unsaved ? 'Not saved yet' : 'Yearn Counter';
      box.classList.toggle('is-unsaved', unsaved);
      box.title = unsaved ? 'Could not reach GitHub. Your yearns are safe on this device and will be saved later.' : '';
    }

    // The device id is inside the encrypted text, so a number cannot be copied
    // to another device's place without the password.
    async function countOf(file, id) {
      try {
        const c = JSON.parse(await LL.decryptText(key, file.counts[id]));
        return c.device === id ? whole(c.n) : 0;
      } catch (e) { return 0; }
    }

    async function use(file) {
      const id = mine().id;
      let sum = 0;
      let own = 0;
      for (const d of Object.keys(file.counts)) {
        const n = await countOf(file, d);
        if (d === id) own = n; else sum += n;
      }
      others = sum;
      const m = mine();
      keep({ id: m.id, n: Math.max(m.n, own), saved: own });
      draw();
    }
    function cache(file) {
      try { localStorage.setItem(CACHE, JSON.stringify(file)); } catch (e) { /* storage full or blocked */ }
    }

    let timer = null;
    let due = 0;
    let tries = 0;
    let saving = false;

    function schedule(wait) {
      clearTimeout(timer);
      timer = setTimeout(save, wait);
    }

    async function save() {
      clearTimeout(timer);
      if (author || saving || mine().n <= mine().saved) return;
      saving = true;
      due = 0;
      try {
        const file = await gh.change(async (f) => {
          const m = mine();
          const n = Math.max(m.n, await countOf(f, m.id));
          f.counts[m.id] = await LL.encryptText(key, JSON.stringify({ device: m.id, n }));
        });
        cache(file);
        failed = false;
        tries = 0;
        await use(file);
      } catch (e) {
        failed = true;
        draw();
      }
      saving = false;
      if (failed) schedule(RETRY[Math.min(tries++, RETRY.length - 1)]);
      else if (mine().n > mine().saved) schedule(WAIT); // pressed again while saving
    }

    function press() {
      const m = mine();
      keep({ ...m, n: m.n + 1 });
      draw();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        number.classList.remove('is-up');
        void number.offsetWidth; // restart the animation
        number.classList.add('is-up');
        const plus = document.createElement('span');
        plus.className = 'yearn-plus';
        plus.textContent = '+1';
        plus.setAttribute('aria-hidden', 'true');
        plus.addEventListener('animationend', () => plus.remove());
        add.after(plus);
      }
      if (!due) due = Date.now() + MAX_WAIT;
      if (!saving) schedule(Math.max(0, Math.min(WAIT, due - Date.now())));
    }

    add.classList.toggle('hidden', author);
    add.addEventListener('click', press);
    addEventListener('storage', (ev) => { if (ev.key === MINE) draw(); });
    addEventListener('online', save);
    // Leaving the page: save now. If there is no time, the next visit saves it.
    document.addEventListener('visibilitychange', save);

    draw();
    document.body.classList.add('has-yearn');
    box.classList.remove('hidden');

    try {
      const { file } = await gh.read();
      cache(file);
      await use(file);
    } catch (e) {
      // Fall back to the last copy on this device, which is still encrypted.
      let old = null;
      try { old = JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch (e2) { /* ignore */ }
      if (old && others === null) await use(old);
    }
    save(); // presses left over from an earlier visit
  }

  return { mount };
})();

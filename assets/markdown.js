// Turns the author's Markdown into HTML, for the letter and for the preview.
//
// It differs from standard Markdown in two ways, both on purpose:
// - One line break stays a line break.
// - *italic*, **bold** and ~~crossed out~~ can run over several paragraphs.
const LLMarkdown = (() => {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
  const HEADING = /^ {0,3}(#{1,3})\s+(?=\S)/;
  const QUOTE = /^ {0,3}> ?/;
  // At most three digits, so a line that starts "2026. " is not a list.
  const ITEM = /^(\s*)(?:([-*+])|(\d{1,3})[.)])\s+(?=\S)/;
  const LINK = /^\[((?:\\.|[^[\]\\])+)\]\(((?:https?:\/\/|mailto:)[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)/;
  const PUNCT = /[\p{P}\p{S}]/u;

  // ---- Blocks ----
  // A line is { text, at }, where `at` is its place in the author's text.
  const cut = (line, n) => ({ text: line.text.slice(n), at: line.at + n });
  const isItem = (line) => !RULE.test(line.text) && line.text.match(ITEM);

  function parseBlocks(lines) {
    const blocks = [];
    let i = 0;
    let para = null; // the paragraph or list item that the next plain line joins
    while (i < lines.length) {
      const line = lines[i];
      let m;
      if (!line.text.trim()) {
        para = null;
        i++;
      } else if (RULE.test(line.text)) {
        blocks.push({ type: 'hr', at: line.at });
        para = null;
        i++;
      } else if ((m = line.text.match(HEADING))) {
        blocks.push({ type: 'h' + (m[1].length + 1), lines: [cut(line, m[0].length)] });
        para = null;
        i++;
      } else if (QUOTE.test(line.text)) {
        const inside = [];
        while (i < lines.length && (m = lines[i].text.match(QUOTE))) inside.push(cut(lines[i++], m[0].length));
        blocks.push({ type: 'blockquote', blocks: parseBlocks(inside) });
        para = null;
      } else if ((m = isItem(line)) && !(para && para.type === 'p' && m[3] && m[3] !== '1')) {
        let list = blocks[blocks.length - 1];
        if (!list || list.type !== 'list') blocks.push(list = { type: 'list', items: [] });
        para = { type: 'li', indent: m[1].replace(/\t/g, '    ').length, start: m[3] ? Number(m[3]) : null, lines: [cut(line, m[0].length)] };
        list.items.push(para);
        i++;
      } else {
        if (para) para.lines.push(line);
        else blocks.push(para = { type: 'p', lines: [line] });
        i++;
      }
    }
    return blocks;
  }

  // Every piece of the letter that holds words, in reading order.
  const textBlocks = (blocks) => blocks.flatMap((b) => (b.blocks ? textBlocks(b.blocks) : b.items || (b.lines ? [b] : [])));

  // ---- Words ----
  // Splits text into plain text, HTML and runs of * _ ~. `src` holds the place of
  // each letter in the author's text.
  function tokenize(text, src, cursor) {
    const out = [];
    const plain = (s, k) => {
      const last = out[out.length - 1];
      if (last && last.type === 'text') { last.text += s; for (let n = 0; n < s.length; n++) last.src.push(src[k + n]); }
      else out.push({ type: 'text', text: s, src: src.slice(k, k + s.length) });
    };
    let k = 0;
    while (k < text.length) {
      const c = text[k];
      const rest = text.slice(k);
      let m;
      if (c === '\\' && /[!-/:-@[-`{-~]/.test(text[k + 1] || '')) {
        plain(text[k + 1], k + 1);
        k += 2;
      } else if (c === '\n') {
        out.push({ type: 'html', html: '<br>' });
        k++;
      } else if (c === '[' && (m = rest.match(LINK))) {
        const label = tokenize(m[1], src.slice(k + 1, k + 1 + m[1].length), cursor);
        pairUp(label);
        out.push({ type: 'link', href: m[2], tokens: label });
        k += m[0].length;
      } else if (c === '*' || c === '_' || c === '~') {
        const n = rest.match(c === '*' ? /^\*+/ : c === '_' ? /^_+/ : /^~+/)[0].length;
        if (c === '~' && n !== 2) plain(rest.slice(0, n), k);
        else out.push(delimiter(c, n, text[k - 1] || ' ', text[k + n] || ' '));
        k += n;
      } else {
        plain(c, k);
        k++;
      }
    }
    return out;
  }

  // The standard Markdown rules for whether a run can start or end emphasis.
  // They keep "5 * 3" and "snake_case" as they are.
  function delimiter(c, n, before, after) {
    const space = (x) => /\s/.test(x);
    const left = !space(after) && (!PUNCT.test(after) || space(before) || PUNCT.test(before));
    const right = !space(before) && (!PUNCT.test(before) || space(after) || PUNCT.test(after));
    return {
      type: 'run', c, n, size: n, opens: [], closes: [],
      canOpen: c === '_' ? left && (!right || PUNCT.test(before)) : left,
      canClose: c === '_' ? right && (!left || PUNCT.test(after)) : right,
    };
  }

  // Matches each closing run with the nearest opening run before it.
  function pairUp(tokens) {
    const waiting = [];
    tokens.filter((t) => t.type === 'run').forEach((close) => {
      for (let i = waiting.length - 1; close.canClose && close.n && i >= 0; i--) {
        const open = waiting[i];
        if (open.c !== close.c) continue;
        if ((open.canClose || close.canOpen) && (open.size + close.size) % 3 === 0 && (open.size % 3 || close.size % 3)) continue;
        waiting.length = i + 1; // runs in between can no longer match
        while (open.n && close.n) {
          const both = open.n > 1 && close.n > 1;
          const tag = open.c === '~' ? 'del' : both ? 'strong' : 'em';
          open.n -= both ? 2 : 1;
          close.n -= both ? 2 : 1;
          open.opens.unshift(tag);
          close.closes.push(tag);
        }
        if (!open.n) waiting.pop();
      }
      if (close.canOpen && close.n) waiting.push(close);
    });
  }

  // ---- HTML ----
  // With a cursor, the result holds one empty <span class="cursor-spot"> at that
  // place in the text, so the preview can scroll to it.
  function render(text, cursor = -1) {
    let at = 0;
    const lines = text.split('\n').map((t) => { const line = { text: t, at }; at += t.length + 1; return line; });
    const blocks = parseBlocks(lines);

    let spotted = cursor < 0;
    const spot = () => { spotted = true; return '<span class="cursor-spot"></span>'; };

    const leaves = textBlocks(blocks);
    leaves.forEach((b) => {
      const src = [];
      const parts = b.lines.map((l, i) => {
        const lead = l.text.length - l.text.trimStart().length;
        const t = l.text.trim();
        if (i) src.push(l.at - 1);
        for (let n = 0; n < t.length; n++) src.push(l.at + lead + n);
        return t;
      });
      b.end = src[src.length - 1] + 1;
      b.tokens = tokenize(parts.join('\n'), src, cursor);
    });
    // All blocks together, because emphasis can run over several paragraphs.
    pairUp(leaves.flatMap((b) => b.tokens));

    function textHTML(t) {
      const i = spotted ? -1 : t.src.findIndex((p) => p >= cursor);
      return i < 0 ? esc(t.text) : esc(t.text.slice(0, i)) + spot() + esc(t.text.slice(i));
    }

    function tokensHTML(tokens, open) {
      return tokens.map((t) => {
        if (t.type === 'text') return textHTML(t);
        if (t.type === 'html') return t.html;
        if (t.type === 'link') return '<a href="' + esc(t.href) + '" target="_blank" rel="noopener noreferrer">' + tokensHTML(t.tokens, []) + '</a>';
        t.closes.forEach(() => open.pop());
        open.push(...t.opens);
        return t.closes.map((x) => '</' + x + '>').join('') + t.c.repeat(t.n) + t.opens.map((x) => '<' + x + '>').join('');
      }).join('');
    }

    // Emphasis that is still open at the end of a block closes there and starts
    // again in the next one.
    const open = [];
    function wordsHTML(b) {
      const before = open.map((x) => '<' + x + '>').join('');
      let h = tokensHTML(b.tokens, open);
      if (!spotted && cursor <= b.end) h += spot();
      return before + h + open.slice().reverse().map((x) => '</' + x + '>').join('');
    }

    function listHTML(items) {
      const levels = []; // the lists that are open, outermost first
      let h = '';
      const closeLevel = () => { h += '</li></' + levels.pop().tag + '>'; };
      items.forEach((it) => {
        const tag = it.start === null ? 'ul' : 'ol';
        // Two spaces or more start a list inside the item above.
        while (levels.length > 1 && it.indent < levels[levels.length - 1].indent) closeLevel();
        let top = levels[levels.length - 1];
        if (top && it.indent < top.indent + 2 && top.tag !== tag) { closeLevel(); top = null; }
        if (!top || it.indent >= top.indent + 2) {
          levels.push({ tag, indent: it.indent });
          h += '<' + tag + (it.start !== null && it.start !== 1 ? ' start="' + it.start + '"' : '') + '>';
        } else h += '</li>';
        h += '<li>' + wordsHTML(it);
      });
      while (levels.length) closeLevel();
      return h;
    }

    const blocksHTML = (list) => list.map((b) => {
      if (b.type === 'hr') return '<hr>' + (!spotted && cursor <= b.at + 3 ? spot() : '');
      if (b.type === 'blockquote') return '<blockquote>' + blocksHTML(b.blocks) + '</blockquote>';
      if (b.type === 'list') return listHTML(b.items);
      return '<' + b.type + '>' + wordsHTML(b) + '</' + b.type + '>';
    }).join('');
    return blocksHTML(blocks);
  }

  return { render };
})();

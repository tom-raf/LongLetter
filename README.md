# LongLetter

One long letter that keeps growing. The author adds short pieces, and readers see them join the end of a single A4 sheet.

- **Dark mode (default):** black terminal style in IBM Plex Serif and IBM Plex Mono.
- **Paper mode:** classic paper in EB Garamond, with handwritten-style dates in the margin.

## How it works

- There is no server. GitHub Pages serves plain files.
- The whole letter lives in `letter.json`. Each entry is encrypted (AES-GCM, with a key made from the reader password by PBKDF2). The repository and the website never hold readable text, so the repo can stay public.
- `index.html` is the reading page. The reader types the shared password once and the browser decrypts the letter. "Remember me" keeps the key on that device.
- `write.html` is the author page. It encrypts your new piece in the browser and saves it to `letter.json` through the GitHub API, using a token that stays in your browser.
- Reader comments (optional) live in `comments.json` in a second repository, encrypted with the same key. See *Reader comments* below.
- Fonts live in `assets/fonts`, because Google Fonts is blocked in China.

## First-time setup

1. Push these files to `main` on GitHub.
2. In the repository, open **Settings > Pages**. Set **Source** to *Deploy from a branch*, branch `main`, folder `/ (root)`.
3. Make a fine-grained token at **GitHub > Settings > Developer settings > Fine-grained tokens**:
   - Repository access: only `LongLetter`
   - Permissions: **Contents: Read and write**
4. Open `https://tom-raf.github.io/LongLetter/write.html`, paste the token, and choose the reader password. This creates `letter.json`.
5. Write the first piece. Send the reader the site link and the password, separately.

## Day to day

- **Write:** open `write.html`, write, press *Add to the letter*. Pages updates in about a minute.
- **Markdown:** `*italic*`, `**bold**`, `~~crossed out~~`, headings, lists, quotes, links and `---` work. Emphasis can run over several paragraphs. The write page has a short guide.
- **Choose the date:** a new piece gets today's date. To give it an earlier one, change **Date** above the text box.
- **Change the date of an old piece:** press **dates** at the top of `write.html`, pick the piece and the day, and save. Its comment stays with it.
- **Fix a typo in an old entry:** not built yet. For now you can only add entries and change their dates.
- **Change the password:** this means starting a new `letter.json`, so it isn't offered yet.

## Reader comments

The reader can leave one comment, of any length, beside each piece, and edit or delete it later. Comments stay off until you turn them on:

1. Make a second public repository, for example `LongLetterComments`.
2. Make a fine-grained token with access to **only that repository** and **Contents: Read and write**.
3. Open `write.html`, press **comments**, and paste both. The page refuses a token that can also change the letter.

How it works:

- The token is stored in `letter.json`, encrypted with the letter key. The reader's password unlocks it, so the reader needs no GitHub account.
- A button at the top shows or hides all comments. Each device remembers the choice.
- Anyone with the password can add, change or delete comments. Use a long password, because the locked token is public.
- When the token expires, commenting stops. Make a new one and paste it on the same page.
- A deleted comment leaves the page, but its encrypted copy stays in the repository history.
- Anyone can see when comments were saved and how many there are, but not what they say.
- The browser that holds your author token shows comments without the write buttons. To see what the reader sees, open the site in a private window.

## Yearn Counter

The reader presses **+ Yearn** at the top of the letter and the number beside it goes up. It works whenever reader comments are on, because it uses the same second repository and the same token.

- The numbers live in `yearns.json`, encrypted with the letter key. Each device saves its own total, and the page shows the sum.
- A run of presses is saved together, about two seconds after the last one.
- If GitHub cannot be reached, the presses stay on the reader's device and the page tries again later. Until then the label says *Not saved yet*.
- The browser that holds your author token shows the number without the button.
- Other devices see the new number when they load the page. It does not change live.
- To start again from zero, delete `yearns.json` in the comments repository, and clear the site's data on the reader's devices.

## Reader features

- Each piece shows the author's date, the same for every reader in any time zone
- Dark / paper switch, saved per device
- "New since your last visit" line and a *Jump to new entries* button
- Reading progress line, and *Continue where you left off*
- Month list on wide screens
- Print gives clean A4 pages in paper style
- Chinese text falls back to the reader's own system serif font

## Test locally

```
npx http-server . -p 8080
```

Then open http://localhost:8080/write.html. The author page still saves to GitHub, so use a test repository if you don't want to touch the real letter.

## Notes for China

github.io can be slow or blocked in mainland China. If the reader has trouble, the same files can also go on a second host (for example Cloudflare Pages with your own domain). Reading the letter does not depend on GitHub, but `write.html` and reader comments do: they need `api.github.com`. If the reader cannot reach it, the comment stays on their device and they can try again.

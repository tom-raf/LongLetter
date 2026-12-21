# LongLetter

One long letter that keeps growing. The author adds short pieces, and readers see them join the end of a single A4 sheet.

- **Dark mode (default):** black terminal style in IBM Plex Serif and IBM Plex Mono.
- **Paper mode:** classic paper in EB Garamond, with handwritten-style dates in the margin.

## How it works

- There is no server. GitHub Pages serves plain files.
- The whole letter lives in `letter.json`. Each entry is encrypted (AES-GCM, with a key made from the reader password by PBKDF2). The repository and the website never hold readable text, so the repo can stay public.
- `index.html` is the reading page. The reader types the shared password once and the browser decrypts the letter. "Remember me" keeps the key on that device.
- `write.html` is the author page. It encrypts your new piece in the browser and saves it to `letter.json` through the GitHub API, using a token that stays in your browser.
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
- **Fix a typo in an old entry:** not built yet. For now the entries can only be added.
- **Change the password:** this means starting a new `letter.json`, so it isn't offered yet.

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

github.io can be slow or blocked in mainland China. If the reader has trouble, the same files can also go on a second host (for example Cloudflare Pages with your own domain). Nothing in the site depends on GitHub except `write.html`, which only the author uses.

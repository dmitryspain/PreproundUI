# Technology logos

Monochrome logos for the stack table on `/` (PRP-033). Source: [simple-icons](https://simpleicons.org) 13.21.0, licensed CC0 1.0. The brands themselves stay their owners' trademarks.

Topics without a brand of their own (C# and PHPUnit logos are not in simple-icons; concept topics such as architecture or concurrency) use pictograms from [Lucide](https://lucide.dev) 1.83.0, ISC licence: `boxes`, `cloud`, `cpu`, `database`, `flaskconical`, `gauge`, `gitmerge`, `globe`, `hash`, `orbit`, `plug`, `shieldcheck`, `sparkles`, `squareterminal`, `zap` (file names without the hyphen, so they fit the slug format). They are stroked rather than filled, which works the same way as a mask.

- The file name is the slug the API gives as `icon` of a stack or topic (`<icon>.svg`); content sets it in `field.yaml` / `topics/*.yaml` of the `Prepround` repo (ADR 002, rule 13).
- The app draws them as a CSS `mask` filled with `currentColor`, so they take the colour of the theme: keep the files single-colour, without `fill` or `style` (except own-colour files, below).
- **Own colours (slug ending in `color`):** such a file keeps its brand colours and is drawn as an image, not a theme mask (`claudecolor` — the Claude mark from simple-icons 13.21.0 in its brand colour `#D97757`, owner's choice 2026-12-07; `googlegeminicolor` — the Google Gemini mark from simple-icons 13.21.0 in `#8E75B2`). Use it sparingly: it does not follow the theme or the selected cell's ink.
- A new slug in content needs its file here; without it the logo is simply not drawn.
- `microsoftazure.svg` is the monochrome Microsoft Azure "A" mark (the path simple-icons shipped before Microsoft asked to remove its logos); added 2026-11-29 instead of the `cloud` pictogram.

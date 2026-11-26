# Technology logos

Monochrome logos for the stack table on `/` (PRP-033). Source: [simple-icons](https://simpleicons.org) 13.21.0, licensed CC0 1.0. The brands themselves stay their owners' trademarks.

- The file name is the slug the API gives as `icon` of a stack or topic (`<icon>.svg`); content sets it in `field.yaml` / `topics/*.yaml` of the `Prepround` repo (ADR 002, rule 13).
- The app draws them as a CSS `mask` filled with `currentColor`, so they take the colour of the theme: keep the files single-colour, without `fill` or `style`.
- A new slug in content needs its file here; without it the logo is simply not drawn.

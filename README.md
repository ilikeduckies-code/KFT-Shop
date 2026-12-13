# KFT Shop pages

One page per item on the public "KFT Website Menu" sheet, served at https://shop.kungfuteacalgary.ca.

- `build.js` reads the sheet and writes `docs/` (pages, photos, sitemap). `test.js` is its self-check.
- GitHub Actions rebuilds every 3 hours and commits any change; GitHub Pages serves `docs/` from `main`.
- Run now: Actions tab → "Build shop pages" → Run workflow.
- A changed photo is not re-downloaded: delete `docs/img/<slug>.jpg` and run the workflow.

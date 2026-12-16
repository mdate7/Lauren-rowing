# Rowing training log

A phone-first web app for one rower: weekly training schedule, ergo log, and races (calendar with
countdowns, results, boat type and crew). Seat race prep is still to come.

- Plain HTML, CSS and JavaScript. No build step: edit a file, push, and the site updates.
- Data is saved in the phone's browser storage only. Use **Back up** in the app to save a file,
  and **Restore** to load it back.
- Splits are time per 500m; power uses watts = 2.80 / (seconds per metre)^3.
- `sw.js` keeps the app working offline. Bump `VERSION` in it when files change.

To try it locally: `python3 -m http.server` in this folder, then open http://localhost:8000.

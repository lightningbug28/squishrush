# Seeded test saves

Late-game saves from the challenge-focused sim bot (scripts/seed-save.mjs), for agent playtests.
Regenerate with `npm run seed-saves` after economy changes.

| File | Lifetime coins |
|---|---|
| seed-10T.json | 10 trillion |
| seed-100T.json | 100 trillion |
| seed-1Qa.json | 1 quadrillion |

Load one on a **test port only** (never your real save on 5173). In the browser console:

```js
const s = await (await fetch("/saves/seed-100T.json")).json(); // or paste the JSON
s.lastSavedAt = Date.now();
localStorage.setItem("squishrush-save", JSON.stringify(s));
location.reload();
```

The fetch path works when the dev server serves the project root; otherwise paste the file's JSON.

# Buy2Sell
Run: `npm install && npm run dev`. Build: `npm run build` (static site in `out/`). Deploy: import into Vercel, or upload `out/`.

Limits: data lives in one browser only; clearing site data erases it, so back up often. No sync between devices.
A forgotten password cannot be recovered. Login is client-side, not server-enforced: someone with access to the device can bypass app controls or delete data.
Records are encrypted at rest; CSV exports are not. Use one tab at a time.

# Buy2Sell

## Run locally

1. Create a Supabase project.
2. In the Supabase SQL Editor, run [`supabase/schema.sql`](./supabase/schema.sql). This creates the shared data tables and row-level security policies.
3. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from the Supabase project's API settings. The publishable/anon key is intended for browser use; never use a service-role key in this app.
4. Run `npm install && npm run dev`.

Deploy to Vercel by importing the repository, using Node.js 22 or newer, and adding the same two environment variables in the project's settings. Redeploy after changing environment variables. In Supabase Auth URL Configuration, set the Site URL to your deployed Vercel URL and allow that URL as a redirect URL so confirmation links return to the app.

Users can register with email and password. If email confirmation is enabled in Supabase Auth, users must confirm their email before signing in. The shared tables let all signed-in users read all sales, purchases, outlets, and suppliers, with live updates while the app is open. Row-level security only lets each user insert, update, and delete records they own; this is enforced by Supabase, not just the UI.

The Backup page can import an encrypted local vault from the previous device-only version. Imported records become owned by the account performing the import. It can also export the visible shared data as JSON. CSV exports are not encrypted.

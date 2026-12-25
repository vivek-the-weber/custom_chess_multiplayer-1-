# Custom Chess Online

## 1. Set up Supabase (free)
1. Create a free project at https://supabase.com.
2. Open **SQL Editor**, paste the contents of `schema.sql`, and click **Run**.
3. Open **Project Settings -> API** and copy the **Project URL** and the **service_role** key.

## 2. Run it locally
1. Install Node.js 18 or newer.
2. Copy `.env.example` to `.env` and fill in the two values from step 1.
3. Run:
   ```
   npm install
   export $(cat .env | xargs) && npm start      (Windows: set the variables in your terminal, then run npm start)
   ```
4. Open http://localhost:3000.

If you skip the Supabase step, the game still runs, but games are kept in memory only.

## 3. Deploy (free)
On Render, add `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` under **Environment**. Never put the service_role key in the browser code or in a public GitHub repository.

## How it works
- `server.js` runs the games and checks every move against the rules.
- `store.js` saves each game and every move to Supabase.
- Players get a private seat token. If the browser refreshes or the connection drops, the game reconnects using that token.
- `public/rules.js` holds the rules. The browser and the server use the same file.

## Sound effects
Place the ElevenLabs sound files in `public/sounds/` as `move.mp3` (piece placed) and `capture.mp3` (piece captured). The game plays a built-in click until those files exist. Players can turn sound on or off with the button under the board.

## Accounts
1. In Supabase, open **SQL Editor** and run `schema_accounts.sql` (after `schema.sql`).
2. In Supabase, open **Authentication → Providers** and confirm **Email** is enabled. Under **Authentication → Sign In / Providers → Email**, choose whether new accounts must confirm their email.
3. Copy the **publishable key** from **Project Settings → API Keys** and set it as `SUPABASE_PUBLISHABLE_KEY` (locally in `.env`, on Render under Environment). Redeploy.

With accounts on, players sign in before creating or joining a game. **My games** lists every game on the account, and **Resume** reopens it. Without the publishable key, the game works without accounts.

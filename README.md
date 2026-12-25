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

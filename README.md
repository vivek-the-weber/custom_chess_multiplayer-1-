# Custom Chess Online

## Run it on your computer
1. Install Node.js 18 or newer from https://nodejs.org
2. Open a terminal in this folder and run:
   ```
   npm install
   npm start
   ```
3. Open http://localhost:3000 in a browser.
4. Click **Create new game**, then send the code to a friend. They open the same address and click **Join** with the code.

To play with someone on another network, deploy this folder to a host that supports WebSockets (for example Render, Railway or Fly.io), or use a tunnel such as ngrok (`ngrok http 3000`).

## How it works
- `server.js` runs the games. It checks every move against the rules, so a player cannot cheat by changing the browser.
- `public/rules.js` holds the rules (movement, check, checkmate, stalemate, en passant, promotion). The browser and the server use the same file.
- `public/index.html` is the game screen. Pieces can be dragged or clicked. Each player sees the board from their own side.

## Notes
- Games are kept in memory. If the server restarts, games in progress are lost.
- Castling is not used, because there are no rooks.

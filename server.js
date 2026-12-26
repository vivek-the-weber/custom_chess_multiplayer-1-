// Weird Chess multiplayer server: serves the game, checks every move, runs the clocks, saves games, and handles accounts.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { WebSocketServer } = require('ws');
const Rules = require('./public/rules.js');
const store = require('./store');

const PUBLIC = path.join(__dirname, 'public');
const PORT = process.env.PORT || 3000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.png': 'image/png', '.css': 'text/css', '.json': 'application/json', '.mp3': 'audio/mpeg' };
// Accounts (including guest accounts) need Supabase storage and the publishable key.
const AUTH_ON = store.enabled && !!process.env.SUPABASE_PUBLISHABLE_KEY;

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/config.json') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      authEnabled: AUTH_ON,
      supabaseUrl: process.env.SUPABASE_URL || '',
      supabaseKey: process.env.SUPABASE_PUBLISHABLE_KEY || '',
      timeMs: store.TIME_MS
    }));
  }
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
const rooms = new Map();           // games with players connected right now (cache of the database)
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

async function makeCode() {
  let code;
  do { code = Array.from({ length: 5 }, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join(''); }
  while (rooms.has(code) || await store.exists(code));
  return code;
}

function send(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function broadcast(room, obj) { send(room.players.w, obj); send(room.players.b, obj); }
function fail(ws, message) { send(ws, { type: 'error', message }); }

// ---------- clocks ----------
// A clock runs only while both players are seated and the game is open.
// It pauses when a player disconnects, and resumes when both are back.
function currentClocks(room) {
  const c = { w: room.clocks.w, b: room.clocks.b };
  if (room.running) c[room.running] = Math.max(0, c[room.running] - (Date.now() - room.lastTick));
  return c;
}

function startClock(room) {
  if (room.running || room.over || !(room.players.w && room.players.b)) return;
  room.running = room.turn;
  room.lastTick = Date.now();
  room.timer = setTimeout(() => {
    timeout(room).catch(err => console.error('Timeout error:', err));
  }, Math.max(0, room.clocks[room.turn]));
}

function stopClock(room) {
  clearTimeout(room.timer);
  room.timer = null;
  if (room.running) {
    const used = Date.now() - room.lastTick;
    room.clocks[room.running] = Math.max(0, room.clocks[room.running] - used);
    room.running = null;
  }
}

async function timeout(room) {
  if (room.over || !room.running) return;
  const loser = room.running;
  stopClock(room);
  room.clocks[loser] = 0;
  room.over = true;
  room.result = `${loser === 'w' ? 'Black' : 'White'} wins on time.`;
  await persist(room);
  broadcast(room, stateMsg(room));
}

// Saves the game with the clocks as they are right now.
function persist(room) {
  return store.save({ ...room, clocks: currentClocks(room) });
}

function stateMsg(room) {
  const st = Rules.status(room.board, room.turn, room.ep);
  return {
    type: 'state', board: room.board, turn: room.turn, ep: room.ep, last: room.last,
    inCheck: st.inCheck, over: room.over, result: room.result,
    waiting: !(room.players.w && room.players.b),
    history: room.history || [],
    clocks: currentClocks(room), running: room.running, serverNow: Date.now()
  };
}

// Use the cached game, or load it from Supabase if it isn't in memory (for example after a restart).
async function getRoom(code) {
  if (!code) return null;
  if (rooms.has(code)) return rooms.get(code);
  const row = await store.load(code);
  if (row) rooms.set(code, row);
  return row;
}

function requireUser(ws) {
  if (!AUTH_ON || ws.userId) return true;
  fail(ws, 'Sign in to play online.');
  return false;
}

// Which seat (w or b) belongs to this signed-in account in this game, if any.
function ownerSeat(room, userId) {
  if (!userId) return null;
  if (room.users.w === userId) return 'w';
  if (room.users.b === userId) return 'b';
  return null;
}

function takeSeat(ws, room, color) {
  room.players[color] = ws;
  ws.room = room.code;
  ws.color = color;
  send(ws, { type: 'joined', code: room.code, color, token: room.tokens[color] });
  startClock(room);
  broadcast(room, stateMsg(room));
}

wss.on('connection', ws => {
  ws.room = null;
  ws.color = null;
  ws.userId = null;
  ws.queue = Promise.resolve();    // handle each socket's messages in order
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (e) { return fail(ws, 'Bad message.'); }
    ws.queue = ws.queue
      .then(() => handle(ws, msg))
      .catch(err => { console.error('Handler error:', err); fail(ws, 'Server error. Please try again.'); });
  });
  ws.on('close', () => {
    const room = ws.room && rooms.get(ws.room);
    if (!room) return;
    if (room.players[ws.color] === ws) {
      room.players[ws.color] = null;
      stopClock(room);                       // pause while a player is away
    }
    if (!room.players.w && !room.players.b) {
      stopClock(room);
      persist(room).catch(() => {});
      rooms.delete(room.code);
      return;
    }
    broadcast(room, { type: 'opponent_left' });
    broadcast(room, stateMsg(room));
  });
});

async function handle(ws, msg) {
  switch (msg.type) {
    // Checks the sign-in token sent by the browser. Later messages on this socket use the account.
    case 'auth': {
      if (!AUTH_ON) return send(ws, { type: 'auth_ok' });
      if (!msg.token) { ws.userId = null; return send(ws, { type: 'auth_ok' }); }
      const uid = await store.verifyToken(msg.token);
      if (!uid) { ws.userId = null; return fail(ws, 'Your sign-in has expired. Sign in again.'); }
      ws.userId = uid;
      return send(ws, { type: 'auth_ok' });
    }

    case 'create': {
      if (!requireUser(ws)) return;
      const code = await makeCode();
      const token = randomUUID();
      const room = {
        code, players: { w: ws, b: null }, tokens: { w: token, b: null }, users: { w: ws.userId, b: null },
        board: Rules.initialBoard(), turn: 'w', ep: null, over: false, result: null, last: null, moveCount: 0, history: [],
        clocks: { w: store.TIME_MS, b: store.TIME_MS }, running: null, timer: null, lastTick: null
      };
      rooms.set(code, room);
      ws.room = code; ws.color = 'w';
      await persist(room);
      send(ws, { type: 'joined', code, color: 'w', token });
      send(ws, stateMsg(room));
      return;
    }

    case 'join': {
      if (!requireUser(ws)) return;
      const code = String(msg.code || '').toUpperCase().trim();
      const room = await getRoom(code);
      if (!room) return fail(ws, 'No game with that code.');
      if (room.tokens.b) return fail(ws, 'That game already has two players.');
      if (ws.userId && room.users.w === ws.userId) return fail(ws, 'You are already playing this game.');
      const token = randomUUID();
      room.players.b = ws;
      room.tokens.b = token;
      room.users.b = ws.userId;
      ws.room = code; ws.color = 'b';
      await persist(room);
      send(ws, { type: 'joined', code, color: 'b', token });
      startClock(room);
      broadcast(room, stateMsg(room));
      return;
    }

    // Reconnect with the seat token saved in the browser (after a refresh or dropped connection).
    case 'rejoin': {
      const code = String(msg.code || '').toUpperCase().trim();
      const room = await getRoom(code);
      if (!room) return fail(ws, 'Game not found.');
      let color = null;
      if (msg.token && msg.token === room.tokens.w) color = 'w';
      else if (msg.token && msg.token === room.tokens.b) color = 'b';
      else color = ownerSeat(room, ws.userId);
      if (!color) return fail(ws, 'Could not restore your seat.');
      takeSeat(ws, room, color);
      return;
    }

    // Resume a game from the account's "My games" list.
    case 'resume': {
      if (!requireUser(ws)) return;
      const code = String(msg.code || '').toUpperCase().trim();
      const room = await getRoom(code);
      if (!room) return fail(ws, 'Game not found.');
      const color = ownerSeat(room, ws.userId);
      if (!color) return fail(ws, 'That game is not on your account.');
      takeSeat(ws, room, color);
      return;
    }

    case 'my_games': {
      if (!requireUser(ws)) return;
      const games = AUTH_ON ? await store.listGames(ws.userId) : [];
      send(ws, { type: 'my_games', games });
      return;
    }

    case 'move': {
      const room = ws.room && rooms.get(ws.room);
      if (!room) return fail(ws, 'You are not in a game.');
      if (room.over) return fail(ws, 'The game is over.');
      if (!(room.players.w && room.players.b)) return fail(ws, 'Waiting for your opponent.');
      if (ws.color !== room.turn) return fail(ws, "It's not your turn.");
      if (currentClocks(room)[ws.color] <= 0) {
        await timeout(room);
        return fail(ws, 'Time is up.');
      }
      const { fr, fc, tr, tc } = msg;
      const matches = Rules.legalMoves(room.board, room.turn, room.ep)
        .filter(m => m.fr === fr && m.fc === fc && m.tr === tr && m.tc === tc);
      if (!matches.length) return fail(ws, 'Illegal move.');
      let m = matches[0];
      if (matches.length > 1) {
        if (!msg.promo) return fail(ws, 'Choose a promotion piece.');
        m = matches.find(x => x.promo === msg.promo);
        if (!m) return fail(ws, 'Invalid promotion piece.');
      }
      const mover = ws.color;
      stopClock(room);                       // deduct the time this move took
      const before = room.board;
      room.ep = Rules.epAfter(before, m);
      room.board = Rules.applyMove(before, m);
      room.last = { fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, promo: m.promo || null };
      room.turn = room.turn === 'w' ? 'b' : 'w';
      room.moveCount += 1;
      room.history = room.history || [];
      room.history.push({ fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, promo: m.promo || null });
      const st = Rules.status(room.board, room.turn, room.ep);
      if (st.mate) { room.over = true; room.result = `Checkmate! ${room.turn === 'w' ? 'Black' : 'White'} wins.`; }
      else if (st.stalemate) { room.over = true; room.result = 'Stalemate - draw.'; }
      else startClock(room);                 // the other player's clock starts
      await persist(room);
      await store.recordMove(room.code, room.moveCount, mover, m);
      broadcast(room, stateMsg(room));
      return;
    }

    case 'resign': {
      const room = ws.room && rooms.get(ws.room);
      if (!room || room.over || !ws.color) return;
      stopClock(room);
      room.over = true;
      room.result = `${ws.color === 'w' ? 'Black' : 'White'} wins - opponent resigned.`;
      await persist(room);
      broadcast(room, stateMsg(room));
      return;
    }

    default:
      return fail(ws, 'Unknown message.');
  }
}

server.listen(PORT, () => console.log(`Weird Chess server running on port ${PORT} (accounts ${AUTH_ON ? 'on' : 'off'}, ${store.TIME_MS / 60000} minutes each)`));

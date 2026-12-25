// Custom Chess multiplayer server: serves the game, checks every move, and saves games to Supabase.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { WebSocketServer } = require('ws');
const Rules = require('./public/rules.js');
const store = require('./store');

const PUBLIC = path.join(__dirname, 'public');
const PORT = process.env.PORT || 3000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.png': 'image/png', '.css': 'text/css' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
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

function stateMsg(room) {
  const st = Rules.status(room.board, room.turn, room.ep);
  return {
    type: 'state', board: room.board, turn: room.turn, ep: room.ep, last: room.last,
    inCheck: st.inCheck, over: room.over, result: room.result,
    waiting: !(room.players.w && room.players.b)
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

wss.on('connection', ws => {
  ws.room = null;
  ws.color = null;
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (e) { return fail(ws, 'Bad message.'); }
    handle(ws, msg).catch(err => { console.error('Handler error:', err); fail(ws, 'Server error. Please try again.'); });
  });
  ws.on('close', () => {
    const room = ws.room && rooms.get(ws.room);
    if (!room) return;
    if (room.players[ws.color] === ws) room.players[ws.color] = null;
    // Save the game in Supabase. Remove it from memory once nobody is connected.
    if (!room.players.w && !room.players.b) { rooms.delete(room.code); return; }
    broadcast(room, { type: 'opponent_left' });
    broadcast(room, stateMsg(room));
  });
});

async function handle(ws, msg) {
  switch (msg.type) {
    case 'create': {
      const code = await makeCode();
      const token = randomUUID();
      const room = {
        code, players: { w: ws, b: null }, tokens: { w: token, b: null },
        board: Rules.initialBoard(), turn: 'w', ep: null, over: false, result: null, last: null, moveCount: 0
      };
      rooms.set(code, room);
      ws.room = code; ws.color = 'w';
      await store.save(room);
      send(ws, { type: 'joined', code, color: 'w', token });
      send(ws, stateMsg(room));
      return;
    }

    case 'join': {
      const code = String(msg.code || '').toUpperCase().trim();
      const room = await getRoom(code);
      if (!room) return fail(ws, 'No game with that code.');
      if (room.tokens.b) return fail(ws, 'That game already has two players.');
      const token = randomUUID();
      room.players.b = ws;
      room.tokens.b = token;
      ws.room = code; ws.color = 'b';
      await store.save(room);
      send(ws, { type: 'joined', code, color: 'b', token });
      broadcast(room, stateMsg(room));
      return;
    }

    // Reconnect to a seat using the token saved in the browser (after a refresh or dropped connection).
    case 'rejoin': {
      const code = String(msg.code || '').toUpperCase().trim();
      const room = await getRoom(code);
      if (!room) return fail(ws, 'Game not found.');
      let color = null;
      if (msg.token && msg.token === room.tokens.w) color = 'w';
      else if (msg.token && msg.token === room.tokens.b) color = 'b';
      if (!color) return fail(ws, 'Could not restore your seat.');
      room.players[color] = ws;
      ws.room = code; ws.color = color;
      send(ws, { type: 'joined', code, color, token: msg.token });
      broadcast(room, stateMsg(room));
      return;
    }

    case 'move': {
      const room = ws.room && rooms.get(ws.room);
      if (!room) return fail(ws, 'You are not in a game.');
      if (room.over) return fail(ws, 'The game is over.');
      if (!(room.players.w && room.players.b)) return fail(ws, 'Waiting for your opponent.');
      if (ws.color !== room.turn) return fail(ws, "It's not your turn.");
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
      const before = room.board;
      room.ep = Rules.epAfter(before, m);
      room.board = Rules.applyMove(before, m);
      room.last = { fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, promo: m.promo || null };
      room.turn = room.turn === 'w' ? 'b' : 'w';
      room.moveCount += 1;
      const st = Rules.status(room.board, room.turn, room.ep);
      if (st.mate) { room.over = true; room.result = `Checkmate! ${room.turn === 'w' ? 'Black' : 'White'} wins.`; }
      else if (st.stalemate) { room.over = true; room.result = 'Stalemate - draw.'; }
      await store.save(room);
      await store.recordMove(room.code, room.moveCount, mover, m);
      broadcast(room, stateMsg(room));
      return;
    }

    case 'resign': {
      const room = ws.room && rooms.get(ws.room);
      if (!room || room.over || !ws.color) return;
      room.over = true;
      room.result = `${ws.color === 'w' ? 'Black' : 'White'} wins - opponent resigned.`;
      await store.save(room);
      broadcast(room, stateMsg(room));
      return;
    }

    default:
      return fail(ws, 'Unknown message.');
  }
}

server.listen(PORT, () => console.log(`Custom Chess server running on port ${PORT}`));

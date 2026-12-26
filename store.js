// Saves games and checks sign-ins with Supabase. If SUPABASE_URL / SUPABASE_SERVICE_KEY are not set,
// the game still works, but games are kept in memory only and accounts are turned off.
let client = null;
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_KEY;
if (url && key) {
  const { createClient } = require('@supabase/supabase-js');
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  console.log('Supabase storage enabled.');
} else {
  console.log('Supabase not configured: games are kept in memory only.');
}

function toRow(room) {
  return {
    code: room.code,
    board: room.board,
    turn: room.turn,
    ep: room.ep,
    last: room.last,
    over: room.over,
    result: room.result,
    white_token: room.tokens.w,
    black_token: room.tokens.b,
    white_user: room.users.w,
    black_user: room.users.b,
    white_ms: room.clocks.w,
    black_ms: room.clocks.b,
    move_count: room.moveCount,
    updated_at: new Date().toISOString()
  };
}

exports.enabled = !!client;

// Each player's time at the start of a game. Set GAME_MINUTES to change it (default 10).
exports.TIME_MS = Math.round(Number(process.env.GAME_MINUTES || 10) * 60 * 1000);

// Returns the user id for a valid sign-in token, or null.
exports.verifyToken = async token => {
  if (!client || !token) return null;
  const { data, error } = await client.auth.getUser(token);
  if (error || !data || !data.user) return null;
  return data.user.id;
};

// Games this user plays in, newest first.
exports.listGames = async userId => {
  if (!client || !userId) return [];
  const { data, error } = await client
    .from('games')
    .select('code, turn, over, result, white_user, black_user, updated_at')
    .or(`white_user.eq.${userId},black_user.eq.${userId}`)
    .order('updated_at', { ascending: false })
    .limit(30);
  if (error) { console.error('Supabase list error:', error.message); return []; }
  return data || [];
};

exports.exists = async code => {
  if (!client) return false;
  const { data, error } = await client.from('games').select('code').eq('code', code).maybeSingle();
  if (error) { console.error('Supabase exists error:', error.message); return false; }
  return !!data;
};

// Saving failures are logged but do not stop the game.
exports.save = async room => {
  if (!client) return;
  const { error } = await client.from('games').upsert(toRow(room), { onConflict: 'code' });
  if (error) console.error('Supabase save error:', error.message);
};

exports.recordMove = async (code, moveNo, color, m) => {
  if (!client) return;
  const { error } = await client.from('game_moves').insert({
    game_code: code, move_no: moveNo, color,
    fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, promo: m.promo || null
  });
  if (error) console.error('Supabase move error:', error.message);
};

// Loading a game is required to resume it, so errors are thrown.
exports.load = async code => {
  if (!client) return null;
  const { data, error } = await client.from('games').select('*').eq('code', code).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { data: moves, error: moveErr } = await client
    .from('game_moves').select('fr, fc, tr, tc, promo').eq('game_code', code).order('move_no', { ascending: true });
  if (moveErr) throw moveErr;
  return {
    history: (moves || []).map(x => ({ fr: x.fr, fc: x.fc, tr: x.tr, tc: x.tc, promo: x.promo || null })),
    code: data.code,
    players: { w: null, b: null },
    tokens: { w: data.white_token, b: data.black_token },
    users: { w: data.white_user, b: data.black_user },
    clocks: { w: data.white_ms ?? exports.TIME_MS, b: data.black_ms ?? exports.TIME_MS },
    running: null, timer: null, lastTick: null,
    board: data.board, turn: data.turn, ep: data.ep, last: data.last,
    over: data.over, result: data.result, moveCount: data.move_count
  };
};

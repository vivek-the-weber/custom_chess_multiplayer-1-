// Saves games to Supabase. If SUPABASE_URL / SUPABASE_SERVICE_KEY are not set,
// the game still works, but it is only kept in memory.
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
    move_count: room.moveCount,
    updated_at: new Date().toISOString()
  };
}

// Saving failures are logged but do not stop the game.
exports.enabled = !!client;

exports.exists = async code => {
  if (!client) return false;
  const { data, error } = await client.from('games').select('code').eq('code', code).maybeSingle();
  if (error) { console.error('Supabase exists error:', error.message); return false; }
  return !!data;
};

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
  return {
    code: data.code,
    players: { w: null, b: null },
    tokens: { w: data.white_token, b: data.black_token },
    board: data.board, turn: data.turn, ep: data.ep, last: data.last,
    over: data.over, result: data.result, moveCount: data.move_count
  };
};

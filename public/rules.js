// Shared rules for Weird Chess. Used by the browser (window.Rules) and the Node server (require).
(function () {
  const ORTHO = [[1,0],[-1,0],[0,1],[0,-1]];
  const DIAG = [[1,1],[1,-1],[-1,1],[-1,-1]];
  const ALL = ORTHO.concat(DIAG);
  const KNIGHT = [[2,1],[2,-1],[-2,1],[-2,-1],[1,2],[1,-2],[-1,2],[-1,-2]];
  const ZEBRA = [[3,2],[3,-2],[-3,2],[-3,-2],[2,3],[2,-3],[-2,3],[-2,-3]];
  const SLIDE = { C: ORTHO, P: DIAG };
  const LEAP = { K: ALL, C: KNIGHT, P: KNIGHT, Z: ZEBRA };
  const PROMO = ['C', 'P', 'G', 'Z'];

  const inB = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
  const other = s => (s === 'w' ? 'b' : 'w');

  function initialBoard() {
    const b = Array.from({ length: 8 }, () => Array(8).fill(null));
    const back = ['P', 'Z', 'G', 'C', 'K', 'G', 'Z', 'P'];
    for (let c = 0; c < 8; c++) {
      b[0][c] = { t: back[c], s: 'b' };
      b[1][c] = { t: 'p', s: 'b' };
      b[6][c] = { t: 'p', s: 'w' };
      b[7][c] = { t: back[c], s: 'w' };
    }
    return b;
  }

  // Pseudo-legal moves for the piece on (r,c). attackOnly=true returns squares it attacks
  // (pawns attack their diagonals even when empty).
  function pseudo(b, r, c, ep, attackOnly) {
    const p = b[r][c], out = [];
    const isEnemy = q => q && q.s !== p.s;
    if (p.t === 'p') {
      const d = p.s === 'w' ? -1 : 1, start = p.s === 'w' ? 6 : 1;
      if (!attackOnly && inB(r + d, c) && !b[r + d][c]) {
        out.push({ fr: r, fc: c, tr: r + d, tc: c });
        if (r === start && !b[r + 2 * d][c]) out.push({ fr: r, fc: c, tr: r + 2 * d, tc: c });
      }
      for (const dc of [-1, 1]) {
        const tr = r + d, tc = c + dc;
        if (!inB(tr, tc)) continue;
        if (attackOnly || isEnemy(b[tr][tc])) out.push({ fr: r, fc: c, tr, tc });
        else if (ep && ep.r === tr && ep.c === tc) out.push({ fr: r, fc: c, tr, tc, ep: true });
      }
      return out;
    }
    if (p.t === 'G') {
      for (const [dr, dc] of ALL) {
        let rr = r + dr, cc = c + dc;
        while (inB(rr, cc) && !b[rr][cc]) { rr += dr; cc += dc; }
        if (!inB(rr, cc)) continue;
        const lr = rr + dr, lc = cc + dc;
        if (inB(lr, lc) && (!b[lr][lc] || isEnemy(b[lr][lc]))) out.push({ fr: r, fc: c, tr: lr, tc: lc });
      }
      return out;
    }
    for (const [dr, dc] of (SLIDE[p.t] || [])) {
      let rr = r + dr, cc = c + dc;
      while (inB(rr, cc)) {
        if (!b[rr][cc]) out.push({ fr: r, fc: c, tr: rr, tc: cc });
        else { if (isEnemy(b[rr][cc])) out.push({ fr: r, fc: c, tr: rr, tc: cc }); break; }
        rr += dr; cc += dc;
      }
    }
    for (const [dr, dc] of (LEAP[p.t] || [])) {
      const tr = r + dr, tc = c + dc;
      if (inB(tr, tc) && (!b[tr][tc] || isEnemy(b[tr][tc]))) out.push({ fr: r, fc: c, tr, tc });
    }
    return out;
  }

  function findKing(b, s) {
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const q = b[r][c];
      if (q && q.t === 'K' && q.s === s) return [r, c];
    }
    return null;
  }

  function isAttacked(b, r, c, by) {
    for (let er = 0; er < 8; er++) for (let ec = 0; ec < 8; ec++) {
      const q = b[er][ec];
      if (q && q.s === by && pseudo(b, er, ec, null, true).some(m => m.tr === r && m.tc === c)) return true;
    }
    return false;
  }

  function inCheck(b, s) {
    const k = findKing(b, s);
    return !!k && isAttacked(b, k[0], k[1], other(s));
  }

  // Returns a new board; the original is not changed.
  function applyMove(b, m) {
    const nb = b.map(row => row.slice());
    const p = b[m.fr][m.fc];
    if (m.ep) nb[m.fr][m.tc] = null;
    nb[m.tr][m.tc] = m.promo ? { t: m.promo, s: p.s } : p;
    nb[m.fr][m.fc] = null;
    return nb;
  }

  function legalMoves(b, turn, ep) {
    const out = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const q = b[r][c];
      if (!q || q.s !== turn) continue;
      for (const m of pseudo(b, r, c, ep, false)) {
        const promoRow = q.t === 'p' && (m.tr === 0 || m.tr === 7);
        const variants = promoRow ? PROMO.map(t => ({ ...m, promo: t })) : [m];
        for (const v of variants) {
          if (!inCheck(applyMove(b, v), turn)) out.push(v);
        }
      }
    }
    return out;
  }

  function status(b, turn, ep) {
    const chk = inCheck(b, turn);
    const any = legalMoves(b, turn, ep).length > 0;
    return { inCheck: chk, mate: chk && !any, stalemate: !chk && !any };
  }

  // En passant target created by a move (only after a two-square pawn push).
  function epAfter(b, m) {
    const p = b[m.fr][m.fc];
    return p && p.t === 'p' && Math.abs(m.tr - m.fr) === 2 ? { r: (m.fr + m.tr) / 2, c: m.fc } : null;
  }

  const api = { initialBoard, legalMoves, applyMove, status, epAfter, inCheck,
    pseudo: (b, r, c) => pseudo(b, r, c, null, false) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.Rules = api;
})();

/*
 * Board Game Football — rules engine (no DOM).
 *
 * Coordinates are in HALF-UNITS. The board is 8x8 squares, so every position
 * is a lattice point (x, y) with 0 <= x, y <= 16. Square centers are at odd
 * coordinates; square edges/corners are at even coordinates.
 * y grows toward the defense (offense moves "up" the board).
 * One half-unit is one "yard".
 */
(function (global) {
  'use strict';

  const SIZE = 16;          // board spans 0..16 half-units
  const LOS = 6;            // line of scrimmage: 3 squares from offense's edge
  const FIRST_DOWN = 10;    // yards (half-units) needed
  const MAX_DOWNS = 4;
  const OFF_ROW = 5;        // center of the row just behind the LOS
  const QB_ROW = 1;         // default: two squares behind the center lineman
  const QB_ROWS = [3, 1];   // the QB may line up one or two squares behind the center
  const MIN_DEF_ROW = 7;    // center of the row just in front of the LOS
  const MAX_PLAN_STEP = 8;
  const NUM_PLANS = 2;      // passing plans per play
  const PLAN_LABELS = 'ABC';
  const FILES = 'abcdefgh';

  const ROLES = {
    OL: { team: 'O', name: 'Offensive lineman' },
    WR: { team: 'O', name: 'Receiver' },
    QB: { team: 'O', name: 'Quarterback' },
    DL: { team: 'D', name: 'Defensive lineman' },
    CB: { team: 'D', name: 'Cornerback' },
    S:  { team: 'D', name: 'Safety' },
  };

  // Every non-zero move: half a unit (1) or one unit (2) in 8 directions.
  const MOVES = [];
  for (const k of [1, 2]) {
    for (const dy of [1, 0, -1]) {
      for (const dx of [-1, 0, 1]) {
        if (dx || dy) MOVES.push({ dx: dx * k, dy: dy * k });
      }
    }
  }

  const inBounds = (x, y) => x >= 0 && x <= SIZE && y >= 0 && y <= SIZE;
  const isLegalDelta = (dx, dy) =>
    (dx === 0 && dy === 0) || MOVES.some((m) => m.dx === dx && m.dy === dy);
  // "Within half a unit": the 3x3 box of lattice points around a position
  // (diagonal half-unit neighbours count, matching how movement is defined).
  const near = (p, x, y) => Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) <= 1;
  const isSquareCenter = (x, y) =>
    x % 2 === 1 && y % 2 === 1 && x > 0 && x < SIZE && y > 0 && y < SIZE;
  // Passes may also go to an imaginary square just off either sideline
  // (x = -1 or SIZE + 1); a receiver on the edge of the board can catch it there.
  const isSidelineTarget = (x, y) =>
    (x === -1 || x === SIZE + 1) && y % 2 === 1 && y > 0 && y < SIZE;
  const isPassTarget = (x, y) => isSquareCenter(x, y) || isSidelineTarget(x, y);
  /** A lattice point as text: the square name at a square's center, else coordinates relative to the board. */
  const squareOrPoint = (x, y) => (x % 2 === 1 && y % 2 === 1 ? squareName(x, y) : `the ${y - LOS >= 0 ? '+' : ''}${y - LOS} yd line`);
  const squareName = (x, y) => {
    const row = (y - 1) / 2 + 1;
    if (x < 0) return `left sideline ${row}`;
    if (x > SIZE) return `right sideline ${row}`;
    return FILES[(x - 1) / 2] + row;
  };
  const ordinal = (n) => ['1st', '2nd', '3rd', '4th'][n - 1] || n + 'th';
  const yds = (n) => `${n} yard${Math.abs(n) === 1 ? '' : 's'}`;

  /* ----------------------------------------------------------------- game */

  function createGame() {
    return {
      down: 1, gained: 0, toGo: FIRST_DOWN, playNumber: 1,
      over: false, winner: null, history: [],
    };
  }

  function defaultOffense() {
    return [
      { id: 'WR1', role: 'WR', x: 1, y: OFF_ROW },
      { id: 'OL1', role: 'OL', x: 5, y: OFF_ROW },
      { id: 'OL2', role: 'OL', x: 7, y: OFF_ROW },
      { id: 'OL3', role: 'OL', x: 9, y: OFF_ROW },
      { id: 'WR2', role: 'WR', x: 15, y: OFF_ROW },
      { id: 'QB', role: 'QB', x: 7, y: QB_ROW },
    ];
  }

  function defaultDefense() {
    return [
      { id: 'CB1', role: 'CB', x: 1, y: 7 },
      { id: 'DL1', role: 'DL', x: 5, y: 7 },
      { id: 'DL2', role: 'DL', x: 7, y: 7 },
      { id: 'DL3', role: 'DL', x: 9, y: 7 },
      { id: 'CB2', role: 'CB', x: 15, y: 7 },
      { id: 'S',   role: 'S',  x: 7, y: 11 },
    ];
  }

  /**
   * The QB lines up directly behind the center (middle) lineman, one or two
   * squares back. Keeps the depth of a QB already in `off` (default: two).
   */
  function qbSpot(off) {
    const ol = off.filter((p) => p.role === 'OL').sort((a, b) => a.x - b.x);
    const c = ol[Math.floor(ol.length / 2)];
    const qb = off.find((p) => p.role === 'QB');
    return { x: c.x, y: qb && QB_ROWS.includes(qb.y) ? qb.y : QB_ROW };
  }

  function countRoles(list) {
    const c = {};
    for (const p of list) c[p.role] = (c[p.role] || 0) + 1;
    return c;
  }

  function validateOffense(off) {
    const c = countRoles(off);
    if (c.OL !== 3 || c.WR !== 2 || (c.QB || 0) > 1 || off.length !== 5 + (c.QB || 0)) {
      return 'Offense needs 3 linemen, 2 receivers and a quarterback.';
    }
    const xs = new Set();
    for (const p of off) {
      if (p.role === 'QB') {
        const spot = qbSpot(off);
        if (p.x !== spot.x || !QB_ROWS.includes(p.y)) return 'The QB must line up one or two squares directly behind the center lineman.';
        continue;
      }
      if (p.y !== OFF_ROW || !isSquareCenter(p.x, p.y)) return `${p.id} must be on the row just behind the line of scrimmage.`;
      if (xs.has(p.x)) return 'Two offensive players are on the same square.';
      xs.add(p.x);
    }
    // Only the players on the ends of the line are eligible receivers: one
    // receiver must be left of all the linemen and the other right of them.
    const olX = off.filter((p) => p.role === 'OL').map((p) => p.x);
    const wrX = off.filter((p) => p.role === 'WR').map((p) => p.x).sort((a, b) => a - b);
    if (!(wrX[0] < Math.min(...olX) && wrX[1] > Math.max(...olX))) {
      return 'Receivers must be on the ends of the line: one to the left of all three linemen and one to the right.';
    }
    return null;
  }

  function validateDefense(def) {
    const c = countRoles(def);
    if (c.DL !== 3 || c.CB !== 2 || c.S !== 1 || def.length !== 6) return 'Defense needs 3 linemen, 2 cornerbacks and 1 safety.';
    const seen = new Set();
    for (const p of def) {
      if (!isSquareCenter(p.x, p.y) || p.y < MIN_DEF_ROW) return `${p.id} must start in a square at or beyond the row in front of the line of scrimmage.`;
      const k = p.x + ',' + p.y;
      if (seen.has(k)) return 'Two defenders are on the same square.';
      seen.add(k);
    }
    return null;
  }

  function validatePassPlans(plans) {
    if (!Array.isArray(plans) || plans.length !== NUM_PLANS) return `You need exactly ${NUM_PLANS} passing plans.`;
    for (let i = 0; i < plans.length; i++) {
      const p = plans[i];
      const name = 'Plan ' + PLAN_LABELS[i];
      if (!Number.isInteger(p.step) || p.step < 1 || p.step > MAX_PLAN_STEP) return `${name}: pick a step from 1 to ${MAX_PLAN_STEP}.`;
      if (p.x == null || !isPassTarget(p.x, p.y)) return `${name}: choose a target square (on the board or just off a sideline).`;
    }
    return null;
  }

  function createPlay(game, off, def, plans) {
    const err = validateOffense(off) || validateDefense(def) || validatePassPlans(plans);
    if (err) throw new Error(err);
    const qb = qbSpot(off);
    const players = [...off.filter((p) => p.role !== 'QB'), { id: 'QB', role: 'QB', x: qb.x, y: qb.y }, ...def]
      .map((p) => ({ id: p.id, role: p.role, team: ROLES[p.role].team, x: p.x, y: p.y }));
    return {
      players,
      // `receiver` and `call` are optional notes the computer offense keeps on
      // its (secret) plans: the intended receiver, and a designed run call.
      passPlans: plans.map((p, i) => ({ label: PLAN_LABELS[i], step: p.step, x: p.x, y: p.y, receiver: p.receiver || null, call: p.call || null })),
      step: 1,
      ball: { state: 'held', carrier: 'QB' },
      lineToGain: LOS + game.toGo,
      down: game.down,
      toGo: game.toGo,
      over: false,
      result: null,
      log: [],
    };
  }

  /* ------------------------------------------------------------- helpers */

  const getPlayer = (play, id) => play.players.find((p) => p.id === id);
  const occupant = (play, x, y, exceptId) =>
    play.players.find((p) => p.id !== exceptId && p.x === x && p.y === y);

  function legalDestinations(play, id) {
    const p = getPlayer(play, id);
    if (!p) return [];
    return MOVES
      .map((m) => ({ dx: m.dx, dy: m.dy, x: p.x + m.dx, y: p.y + m.dy }))
      .filter((d) => inBounds(d.x, d.y))
      .map((d) => ({ ...d, occupied: !!occupant(play, d.x, d.y, id) }));
  }

  /** Plans whose throw step is the current step (only while the QB has the ball). */
  function availableThrows(play) {
    if (play.over || play.ball.state !== 'held' || play.ball.carrier !== 'QB') return [];
    return play.passPlans.map((p, i) => ({ ...p, index: i })).filter((p) => p.step === play.step);
  }

  /**
   * Once the QB is on or past the line of scrimmage he can't throw forward
   * (to a square ahead of him). `qb` is where he is when the ball is thrown.
   */
  const canThrowFrom = (qb, plan) => !(qb.y >= LOS && plan.y > qb.y);

  /**
   * The throws the QB can make this step: plans due this step that are legal
   * from where he stands now (he throws at the start of the step).
   */
  function throwOptions(play) {
    const qb = getPlayer(play, 'QB');
    return availableThrows(play).filter((p) => canThrowFrom(qb, p));
  }

  /** True if the QB still has a passing plan for this step or a later one. */
  function hasThrowsLeft(play) {
    if (play.ball.state !== 'held' || play.ball.carrier !== 'QB') return false;
    return play.passPlans.some((p) => p.step >= play.step);
  }

  function validateOrders(play, team, orders) {
    const moves = (orders && orders.moves) || {};
    const dests = new Map();
    for (const [id, m] of Object.entries(moves)) {
      const p = getPlayer(play, id);
      if (!p) return `Unknown player ${id}.`;
      if (p.team !== team) return `${id} is not on your team.`;
      if (!m || (m.dx === 0 && m.dy === 0)) continue;
      if (!isLegalDelta(m.dx, m.dy)) return `${id} has an illegal move.`;
      const x = p.x + m.dx, y = p.y + m.dy;
      if (!inBounds(x, y)) return `${id} cannot move off the board.`;
      const k = x + ',' + y;
      if (dests.has(k)) return `${dests.get(k)} and ${id} are both headed to the same spot.`;
      dests.set(k, id);
    }
    if (team === 'O' && orders && orders.throwPlan != null) {
      if (!throwOptions(play).some((t) => t.index === orders.throwPlan)) return 'That pass cannot be thrown this step.';
    }
    return null;
  }

  /**
   * Move a group of players according to their planned moves. A player whose
   * destination is occupied, or whose path passes directly through another
   * player (1-unit moves), stays where they are. Teammates in the same group
   * are resolved repeatedly so one player can step into a spot a teammate
   * just vacated.
   */
  function moveGroup(play, ids, moves, events, blocked, carrierId = null) {
    let pending = ids
      .map((id) => ({ p: getPlayer(play, id), m: moves[id] }))
      .filter((o) => o.p && o.m && (o.m.dx || o.m.dy));
    let moved = false;
    let progress = true;
    while (progress && pending.length) {
      progress = false;
      for (const o of [...pending]) {
        const { p, m } = o;
        const tx = p.x + m.dx, ty = p.y + m.dy;
        const midBlocked = (Math.abs(m.dx) === 2 || Math.abs(m.dy) === 2) &&
          occupant(play, p.x + m.dx / 2, p.y + m.dy / 2, p.id);
        if (!inBounds(tx, ty) || occupant(play, tx, ty, p.id) || midBlocked) continue;
        p.x = tx; p.y = ty;
        pending = pending.filter((q) => q !== o);
        progress = true;
        moved = true;
      }
    }
    for (const { p, m } of pending) {
      const tx = p.x + m.dx, ty = p.y + m.dy;
      // Whoever he runs into first: the midpoint of a 1-unit move, then the destination.
      const by = occupant(play, p.x + m.dx / 2, p.y + m.dy / 2, p.id) || occupant(play, tx, ty, p.id);
      const entry = { id: p.id, x: p.x, y: p.y, tx, ty };
      if (p.id === carrierId && by && by.team !== p.team) {
        // The ball carrier ran into a defender: he's tackled at the point of contact.
        entry.contact = { id: by.id, x: by.x, y: by.y };
        events.push(`${p.id} runs into ${by.id}.`);
      } else {
        events.push(`${p.id} was blocked${by ? ' by ' + by.id : ''} and stayed put.`);
      }
      blocked.push(entry);
    }
    return moved;
  }

  function snapshot(play, label) {
    return {
      label,
      positions: play.players.map((p) => ({ id: p.id, role: p.role, team: p.team, x: p.x, y: p.y })),
      ball: { ...play.ball },
    };
  }

  function endPlay(play, type, text, gain, x, y) {
    play.over = true;
    play.result = { type, text, gain };
    play.ball = { ...play.ball, state: 'dead', x, y };
  }

  /**
   * Resolve one step given both teams' secret orders:
   *   1. the QB throws (if the offense chose to; decided at the start of the
   *      step, so the defense's moves were planned without knowing),
   *   2. all defenders move, 3. all offensive players move (the QB first),
   *   4. a thrown ball lands (see the catch rules below),
   *   5. tackles and sacks.
   * offOrders = { moves: {id: {dx,dy}}, throwPlan: index|null }
   * defOrders = { moves: {id: {dx,dy}} }
   * Mutates `play`; returns { step, frames, events, blocked }.
   */
  function resolveStep(play, offOrders, defOrders) {
    if (play.over) throw new Error('The play is already over.');
    const err = validateOrders(play, 'O', offOrders) || validateOrders(play, 'D', defOrders);
    if (err) throw new Error(err);

    const s = play.step;
    const events = [];
    const blocked = [];
    const frames = [snapshot(play, `Step ${s}: start`)];
    // Public record of where everyone stood at the start of the last step
    // (so a player can see which way an opponent just moved).
    play.prev = Object.fromEntries(play.players.map((p) => [p.id, { x: p.x, y: p.y }]));
    const ids = (...roles) => play.players.filter((p) => roles.includes(p.role)).map((p) => p.id);
    const offMoves = offOrders.moves || {};
    const defMoves = defOrders.moves || {};

    // 1. The throw, at the start of the step.
    if (offOrders.throwPlan != null) {
      const plan = play.passPlans[offOrders.throwPlan];
      const qb = getPlayer(play, 'QB');
      play.ball = {
        state: 'air', x: plan.x, y: plan.y, fromX: qb.x, fromY: qb.y,
        throwStep: s, landStep: s, plan: offOrders.throwPlan,
      };
      events.push(`QB throws Plan ${plan.label} to ${squareName(plan.x, plan.y)}. It lands at the end of this step.`);
      frames.push(snapshot(play, `QB throws to ${squareName(plan.x, plan.y)}!`));
    }

    // 2. All defenders move, then 3. all offensive players (QB included).
    const carrierId = play.ball.state === 'held' ? play.ball.carrier : null;
    if (moveGroup(play, ids('DL', 'CB', 'S'), defMoves, events, blocked)) frames.push(snapshot(play, 'Defense moves'));
    // The QB moves first within the offense, so his own linemen can't step into his path.
    if (moveGroup(play, [...ids('QB'), ...ids('OL', 'WR')], offMoves, events, blocked, carrierId)) frames.push(snapshot(play, 'Offense moves'));
    const contact = carrierId && (blocked.find((b) => b.id === carrierId && b.contact) || {}).contact;

    // 4. The ball lands.
    const defenders = play.players.filter((p) => p.team === 'D');
    const dist = (p, x, y) => Math.hypot(p.x - x, p.y - y);
    const closest = (list, x, y) => list.slice().sort((a, b) => dist(a, x, y) - dist(b, x, y))[0];

    if (play.ball.state === 'air' && play.ball.landStep === s) {
      const { x, y } = play.ball;
      const sq = squareName(x, y);
      // Catch rules, in order:
      //   - a receiver on the exact spot catches it (and is tackled right
      //     there if a defender is within ½ square: see step 5), unless two
      //     or more defenders are within ½ square (double coverage: incomplete);
      //   - a defender on the exact spot intercepts it;
      //   - a receiver and a defender both within ½ square: incomplete;
      //   - only one side within ½ square: that side gets the ball;
      //   - nobody near it: incomplete.
      const recv = play.players.filter((p) => p.role === 'WR' && near(p, x, y));
      const defs = defenders.filter((p) => near(p, x, y));
      const on = (p) => p.x === x && p.y === y;
      const recvOn = recv.find(on);
      const defOn = defs.find(on);
      if (recvOn && defs.length >= 2) {
        const names = defs.map((p) => p.id).join(' & ');
        events.push(`${recvOn.id} is double covered at ${sq} (${names}): incomplete pass.`);
        endPlay(play, 'incomplete', `Pass to ${sq} broken up — ${recvOn.id} double covered by ${names}.`, 0, x, y);
      } else if (recvOn) {
        play.ball = { state: 'held', carrier: recvOn.id, caughtStep: s };
        events.push(`${recvOn.id} catches the ball right on ${sq}!`);
      } else if (defOn) {
        events.push(`INTERCEPTED by ${defOn.id}, right on ${sq}!`);
        endPlay(play, 'interception', `Intercepted by ${defOn.id} at ${sq}.`, null, x, y);
      } else if (recv.length && defs.length) {
        const names = [closest(recv, x, y), closest(defs, x, y)].map((p) => p.id).join(' and ');
        events.push(`Contested at ${sq} (${names}): incomplete pass.`);
        endPlay(play, 'incomplete', `Pass to ${sq} broken up — contested by ${names}.`, 0, x, y);
      } else if (defs.length) {
        const d = closest(defs, x, y);
        events.push(`INTERCEPTED by ${d.id} at ${sq}!`);
        endPlay(play, 'interception', `Intercepted by ${d.id} at ${sq}.`, null, x, y);
      } else if (recv.length) {
        const r = closest(recv, x, y);
        play.ball = { state: 'held', carrier: r.id, caughtStep: s };
        events.push(`${r.id} catches the ball at ${sq}!`);
      } else {
        events.push(`Nobody near ${sq}: incomplete pass.`);
        endPlay(play, 'incomplete', `Incomplete pass to ${sq}.`, 0, x, y);
      }
    }

    // 5. Tackles and sacks. A ball carrier who ran into a defender is
    //    tackled right there, at the point of contact.
    if (!play.over && contact) {
      const c = getPlayer(play, carrierId);
      const gain = contact.y - LOS;
      const where = squareOrPoint(contact.x, contact.y);
      if (c.id === 'QB' && contact.y < LOS) {
        events.push(`SACKED by ${contact.id}!`);
        endPlay(play, 'sack', `QB ran into ${contact.id} and was sacked at ${where} for a loss of ${yds(-gain)}.`, gain, contact.x, contact.y);
      } else {
        events.push(`${c.id} is tackled by ${contact.id} at ${where}.`);
        endPlay(play, 'tackle', `${c.id} ran into ${contact.id} and was tackled at ${where} for ${gain >= 0 ? 'a gain of ' + yds(gain) : 'a loss of ' + yds(-gain)}.`, gain, contact.x, contact.y);
      }
    }
    if (!play.over && play.ball.state === 'held') {
      const c = getPlayer(play, play.ball.carrier);
      const gain = c.y - LOS;
      const tacklers = defenders.filter((d) => near(d, c.x, c.y));
      const names = tacklers.map((t) => t.id).join(' & ');
      const gainText = gain >= 0 ? 'a gain of ' + yds(gain) : 'a loss of ' + yds(-gain);
      if (tacklers.length && c.id === 'QB' && c.y < LOS) {
        events.push(`SACKED by ${names}!`);
        endPlay(play, 'sack', `QB sacked by ${names} for a loss of ${yds(-gain)}.`, gain, c.x, c.y);
      } else if (tacklers.length) {
        events.push(`${c.id} is tackled by ${names}.`);
        endPlay(play, 'tackle', `${c.id} tackled by ${names} for ${gainText}.`, gain, c.x, c.y);
      } else if (c.y >= play.lineToGain) {
        events.push(`${c.id} crosses the line to gain!`);
        endPlay(play, 'firstdown', `${c.id} reaches the line to gain: ${yds(gain)}.`, gain, c.x, c.y);
      } else if (c.y >= SIZE) {
        events.push(`${c.id} reaches the far edge of the board.`);
        endPlay(play, 'edge', `${c.id} reaches the far edge of the board: ${yds(gain)}.`, gain, c.x, c.y);
      }
    }

    frames.push(snapshot(play, play.over ? 'Play over: ' + play.result.text : `End of step ${s}`));
    if (!events.length) events.push('No contact. Play continues.');
    play.log.push({ step: s, events });
    play.step = s + 1;
    return { step: s, frames, events, blocked };
  }

  /** Apply a finished play to the game (downs, yardage, winner). */
  function applyResult(game, play) {
    if (!play.over) throw new Error('Play is not over.');
    const r = play.result;
    const entry = { play: game.playNumber, down: game.down, toGo: game.toGo, type: r.type, text: r.text, gain: r.gain };
    game.history.push(entry);
    if (r.type === 'interception') {
      game.over = true;
      game.winner = 'D';
      game.reason = 'Interception! Turnover — the defense wins.';
      return entry;
    }
    game.gained += r.gain;
    game.toGo = FIRST_DOWN - game.gained;
    if (game.toGo <= 0) {
      game.over = true;
      game.winner = 'O';
      game.reason = `First down! The offense gained ${yds(game.gained)}.`;
    } else if (game.down >= MAX_DOWNS) {
      game.over = true;
      game.winner = 'D';
      game.reason = `Turnover on downs: the offense was ${yds(game.toGo)} short.`;
    } else {
      game.down += 1;
      game.playNumber += 1;
    }
    return entry;
  }

  const Engine = {
    SIZE, LOS, FIRST_DOWN, MAX_DOWNS, OFF_ROW, QB_ROW, QB_ROWS, MIN_DEF_ROW, MAX_PLAN_STEP, NUM_PLANS, PLAN_LABELS, FILES, ROLES, MOVES,
    inBounds, near, isSquareCenter, isSidelineTarget, isPassTarget, squareName, ordinal, yds,
    createGame, defaultOffense, defaultDefense, qbSpot,
    validateOffense, validateDefense, validatePassPlans, validateOrders,
    createPlay, getPlayer, legalDestinations, availableThrows, throwOptions, canThrowFrom, hasThrowsLeft,
    resolveStep, applyResult,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
  else global.Engine = Engine;
})(typeof window !== 'undefined' ? window : globalThis);

/*
 * Board Game Football — computer player.
 *
 * Heuristic, one-step-lookahead AI for both sides. It only uses information
 * the team it plays would legitimately have:
 *   - Defense never reads the offense's passing plans (play.passPlans); it
 *     sees players, and the ball once it is thrown or caught.
 *   - Neither side sees the other's orders for the current step.
 * A little randomness keeps it from being perfectly predictable.
 */
(function (global) {
  'use strict';

  const E = global.Engine || require('./engine.js');

  const N = E.SIZE + 1;
  const key = (x, y) => x + ',' + y;
  const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const eu = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const noise = (amt) => Math.random() * amt;
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const byX = (a, b) => a.x - b.x;

  /* ------------------------------------------------------------ setup */

  const SETUP = { qbDepths: [1, 1, 3] };
  const OFF_FORMATIONS = [
    { WR: [1, 15], OL: [5, 7, 9] },   // the README default
    { WR: [1, 15], OL: [7, 9, 11] },
    { WR: [3, 13], OL: [5, 7, 9] },   // tight
    { WR: [1, 13], OL: [5, 7, 9] },
    { WR: [3, 15], OL: [7, 9, 11] },
  ];

  function offenseSetup() {
    const f = pick(OFF_FORMATIONS);
    return [
      { id: 'WR1', role: 'WR', x: f.WR[0], y: E.OFF_ROW },
      { id: 'OL1', role: 'OL', x: f.OL[0], y: E.OFF_ROW },
      { id: 'OL2', role: 'OL', x: f.OL[1], y: E.OFF_ROW },
      { id: 'OL3', role: 'OL', x: f.OL[2], y: E.OFF_ROW },
      { id: 'WR2', role: 'WR', x: f.WR[1], y: E.OFF_ROW },
      // QB under center (one square back) or in the shotgun (two back).
      { id: 'QB', role: 'QB', x: f.OL[1], y: pick(SETUP.qbDepths) },
    ];
  }

  function defenseSetup(game, off) {
    const ol = off.filter((p) => p.role === 'OL').sort(byX);
    const wr = off.filter((p) => p.role === 'WR').sort(byX);
    const taken = new Set();
    const def = [];
    const place = (id, role, x, y) => {
      // nearest free square to the wish, staying on the defense's side
      const cands = [];
      for (let cy = E.MIN_DEF_ROW; cy < E.SIZE; cy += 2) {
        for (let cx = 1; cx < E.SIZE; cx += 2) {
          if (!taken.has(key(cx, cy))) cands.push({ x: cx, y: cy, d: Math.abs(cx - x) + Math.abs(cy - y) * 1.1 });
        }
      }
      cands.sort((a, b) => a.d - b.d);
      const c = cands[0];
      taken.add(key(c.x, c.y));
      def.push({ id, role, x: c.x, y: c.y });
    };
    // Linemen head-up on the offensive linemen; sometimes one slants a gap over.
    ol.forEach((o, i) => {
      const shift = Math.random() < 0.2 ? pick([-2, 2]) : 0;
      place('DL' + (i + 1), 'DL', clamp(o.x + shift, 1, 15), E.MIN_DEF_ROW);
    });
    // Corners over the receivers: press (row in front) or off coverage.
    wr.forEach((w, i) => place('CB' + (i + 1), 'CB', w.x, pick([7, 9, 9])));
    // Safety deep, shaded toward the receivers.
    const mid = (wr[0].x + wr[1].x) / 2;
    const sx = clamp(2 * Math.round((mid - 1) / 2) + 1, 1, 15);
    place('S', 'S', sx, pick([11, 13]));
    return E.validateDefense(def) ? E.defaultDefense() : def;
  }

  /**
   * Passing plans: one per receiver, then the best remaining route as the
   * extra plan(s) (preferably on a step not already used). Candidate routes are generated with a
   * quick heuristic, then each is test-played a few times against the AI's
   * model of this defensive formation; the best-scoring routes are kept.
   */
  function passPlans(game, off, def) {
    const wr = off.filter((p) => p.role === 'WR').sort(byX);
    const plans = [];
    const pool = [];
    for (const w of wr) {
      const cands = [];
      for (const s of ROUTE.steps) {
        const reach = 2 * s;                 // receiver moves on steps 1..s, onto the spot
        const scored = [];
        for (let y = E.MIN_DEF_ROW; y < E.SIZE; y += 2) {
          for (let x = -1; x <= E.SIZE + 1; x += 2) {   // incl. just off the sidelines
            const t = { x, y };
            const d = cheb(w, t);
            if (d > reach) continue;
            const lateral = Math.abs(x - w.x);
            const breakBonus = lateral >= 2 && lateral <= 6 ? 2 : 0; // breaks beat trailing coverage
            const space = Math.min(6, ...def.map((dd) => cheb(dd, t)));
            scored.push({ step: s, x, y, receiver: w.id,
              h: (y - E.LOS) * 0.8 + space * 1.3 + breakBonus - Math.abs(reach - d) * 0.3 + noise(3) });
          }
        }
        scored.sort((a, b) => b.h - a.h);
        cands.push(...scored.slice(0, ROUTE.perStep));
      }
      // Successive halving: a quick test of every candidate, then a longer
      // test of the best few.
      for (const c of cands) c.score = testRoute(game, off, def, c, ROUTE.quick);
      cands.sort((a, b) => b.score - a.score);
      const finalists = cands.slice(0, ROUTE.finalists);
      for (const c of finalists) {
        c.score = (c.score * ROUTE.quick + testRoute(game, off, def, c, ROUTE.long) * ROUTE.long) / (ROUTE.quick + ROUTE.long) + noise(1);
      }
      cands.splice(0, cands.length, ...finalists.sort((a, b) => b.score - a.score));
      pool.push(...cands);
      // Prefer a different (or, with ROUTE.sameStep, the same) throw step from the first receiver's plan.
      const chosen = !plans.length ? cands[0]
        : ROUTE.sameStep ? (cands.find((c) => c.step === plans[0].step && c.score > cands[0].score - ROUTE.sameSlack) || cands[0])
        : (cands.find((c) => c.step !== plans[0].step && c.score > cands[0].score - 1.5) || cands[0]);
      plans.push({ step: chosen.step, x: chosen.x, y: chosen.y, receiver: w.id });
    }
    // Extra plan(s): the best tested route not already chosen, preferring a new step.
    pool.sort((a, b) => b.score - a.score);
    while (plans.length < E.NUM_PLANS) {
      const fresh = pool.filter((c) => !plans.some((p) => p.step === c.step && p.x === c.x && p.y === c.y));
      const c = ROUTE.extraOption
        // Option: same step as an existing plan, but for the other receiver.
        ? (fresh.find((f) => plans.some((p) => p.step === f.step && p.receiver !== f.receiver)) || fresh[0])
        : (fresh.find((f) => !plans.some((p) => p.step === f.step) && f.score > fresh[0].score - 1.5) || fresh[0]);
      plans.push({ step: c.step, x: c.x, y: c.y, receiver: c.receiver });
    }
    return callPlay(game, off, def, plans);
  }

  /*
   * Designed QB runs. `start` is the step the QB takes off (before that he
   * fakes a pass and can still throw if someone's open); `lane` is the x he
   * aims for, as a function of the formations.
   */
  const RUN_CALLS = {
    keeper: { start: 1, lane: (qb) => qb.x },
    draw:   { start: 2, lane: (qb) => qb.x },
    sweepL: { start: 1, lane: () => 3 },
    sweepR: { start: 1, lane: () => 13 },
  };
  const CALL = { enabled: true, samples: 12, margin: 5, temp: 0.4, laneWeight: 0.8 };

  /** Average value of running `plans` (with any call) start to finish, using the rollout policies. */
  function testPlay(game, off, def, plans, samples) {
    let total = 0;
    for (let k = 0; k < samples; k++) {
      const play = E.createPlay(game, off, def, plans);
      for (let n = 0; !play.over && n < 14; n++) simStep(play, quickThrow);
      total += outcomeValue(play, play);
    }
    return total / samples;
  }

  /** Pick the play call: the passing plans as drawn up, or one of the designed QB runs. */
  function callPlay(game, off, def, plans) {
    if (!CALL.enabled) return plans;
    if (CALL.force !== undefined) {
      const out = plans.map((p) => ({ ...p, call: CALL.force }));
      out.call = CALL.force;
      return out;
    }
    const options = [{ name: null, ev: testPlay(game, off, def, plans, CALL.samples) + CALL.margin }];
    for (const name of Object.keys(RUN_CALLS)) {
      const withCall = plans.map((p) => ({ ...p, call: name }));
      options.push({ name, ev: testPlay(game, off, def, withCall, CALL.samples) });
    }
    // Softmax-ish: mostly the best option, sometimes a close second (keeps the defense guessing).
    const best = Math.max(...options.map((o) => o.ev));
    const w = options.map((o) => Math.exp((o.ev - best) / CALL.temp));
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    let pickIdx = 0;
    while (r > w[pickIdx]) { r -= w[pickIdx]; pickIdx++; }
    const call = options[Math.min(pickIdx, options.length - 1)].name;
    const out = plans.map((p) => ({ ...p, call }));
    out.call = call;        // (for test harnesses)
    return out;
  }

  const callOf = (play) => (play.passPlans[0] && play.passPlans[0].call ? play.passPlans[0].call : null);

  const ROUTE = { steps: [1, 2, 3], perStep: 10, quick: 3, finalists: 10, long: 6, sameStep: false, sameSlack: 3, extraOption: true };
  const THROW = { samples: 12 };
  const QUICK = { defMin: 3 };
  const BLOCK = { range: 8, reach: 4 };
  const MATCH = { reach: 3, radius: 1, nextReach: 5, nextRadius: 3, nextWeight: 0, depthWeight: 0.5, jitter: 0.3 };
  const TUNE = { ROUTE, THROW, BLOCK, SETUP, MATCH, get CALL() { return CALL; } };

  /** Average outcome (yards, turnovers heavily penalised) of always throwing `plan`. */
  function testRoute(game, off, def, plan, samples) {
    let total = 0;
    for (let k = 0; k < samples; k++) {
      const play = E.createPlay(game, off, def, Array(E.NUM_PLANS).fill(plan));
      let steps = 0;
      const policy = (sim) => (E.throwOptions(sim).some((t) => t.index === 0) ? 0 : null);
      while (!play.over && steps++ < 12) simStep(play, policy);
      const r = play.result;
      if (!r) continue;
      total += r.type === 'interception' ? -14 : r.gain;
    }
    return total / samples;
  }

  /** True when the QB has the ball and should be treated as a runner. */
  function qbIsRunner(play) {
    if (play.ball.state !== 'held' || play.ball.carrier !== 'QB') return false;
    const call = RUN_CALLS[callOf(play)];
    if (call && play.step >= call.start) return true;
    return get(play, 'QB').y >= E.LOS || !E.hasThrowsLeft(play);
  }

  /* ------------------------------------------------------------ helpers */

  const get = (play, id) => play.players.find((p) => p.id === id);

  /** Moves for `p` that aren't blocked right now and don't collide with teammates' plans. */
  const occBuf = new Uint8Array(N * N);
  function options(play, p, claimed) {
    const out = [{ dx: 0, dy: 0, x: p.x, y: p.y }];
    occBuf.fill(0);
    for (const q of play.players) if (q !== p) occBuf[q.x * N + q.y] = 1;
    for (const m of E.MOVES) {
      const x = p.x + m.dx, y = p.y + m.dy;
      if (x < 0 || y < 0 || x > E.SIZE || y > E.SIZE || occBuf[x * N + y] || claimed.has(key(x, y))) continue;
      if ((m.dx === 2 || m.dx === -2 || m.dy === 2 || m.dy === -2) && occBuf[(p.x + m.dx / 2) * N + (p.y + m.dy / 2)]) continue;
      out.push({ dx: m.dx, dy: m.dy, x, y });
    }
    return out;
  }

  function choose(play, p, claimed, cost, jitter = 0.25) {
    let best = null;
    for (const o of options(play, p, claimed)) {
      const c = cost(o) + noise(jitter);
      if (!best || c < best.c) best = { o, c };
    }
    return best.o;
  }

  /**
   * BFS distance (in moves) from every lattice point to the squares within a
   * half unit of the QB, treating `blockers` as walls (destination and the
   * midpoint of 1-unit moves). Flat typed arrays plus a memo keyed on the
   * position, because Monte Carlo rollouts revisit the same positions a lot.
   */
  const NEIGHBORS = [];          // per cell: [target, midpoint or -1, ...]
  for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) {
    const list = [];
    for (const m of E.MOVES) {
      const nx = x + m.dx, ny = y + m.dy;
      if (!E.inBounds(nx, ny)) continue;
      const far = Math.abs(m.dx) === 2 || Math.abs(m.dy) === 2;
      list.push(nx * N + ny, far ? (x + m.dx / 2) * N + (y + m.dy / 2) : -1);
    }
    NEIGHBORS[x * N + y] = Int16Array.from(list);
  }
  const UNREACHED = 255;
  const fieldCache = new Map();
  const wallBuf = new Uint8Array(N * N);
  const queue = new Int16Array(N * N);

  function rushField(qb, blockers) {
    let k = qb.x * N + qb.y + ':';
    for (const b of blockers) k += (b.x * N + b.y) + ',';
    let dist = fieldCache.get(k);
    if (!dist) {
      dist = new Uint8Array(N * N).fill(UNREACHED);
      wallBuf.fill(0);
      for (const b of blockers) wallBuf[b.x * N + b.y] = 1;
      let head = 0, tail = 0;
      for (let x = Math.max(0, qb.x - 1); x <= Math.min(N - 1, qb.x + 1); x++) {
        for (let y = Math.max(0, qb.y - 1); y <= Math.min(N - 1, qb.y + 1); y++) {
          const c = x * N + y;
          if (!wallBuf[c]) { dist[c] = 0; queue[tail++] = c; }
        }
      }
      while (head < tail) {
        const c = queue[head++], d = dist[c] + 1, nb = NEIGHBORS[c];
        for (let i = 0; i < nb.length; i += 2) {
          const t = nb[i], mid = nb[i + 1];
          if (dist[t] !== UNREACHED || wallBuf[t] || (mid >= 0 && wallBuf[mid])) continue;
          dist[t] = d;
          queue[tail++] = t;
        }
      }
      if (fieldCache.size > 20000) fieldCache.clear();
      fieldCache.set(k, dist);
    }
    return (pt) => { const d = dist[pt.x * N + pt.y]; return d === UNREACHED ? Infinity : d; };
  }

  /** How the defensive line rushes the QB (also used by the offense to predict it). */
  function dlRush(play, claimed, jitter, only = null) {
    const qb = get(play, 'QB');
    const blockers = play.players.filter((p) => p.team === 'O');
    const field = rushField(qb, blockers);
    const moves = {};
    const dls = play.players.filter((p) => p.role === 'DL' && (!only || only.includes(p.id)))
      .sort((a, b) => field(a) - field(b));
    for (const d of dls) {
      const o = choose(play, d, claimed, (o) => {
        const f = field(o);
        return (f === Infinity ? 20 + cheb(o, qb) : f * 2) + eu(o, qb) * 0.05;
      }, jitter);
      moves[d.id] = o;
      claimed.add(key(o.x, o.y));
    }
    return moves;
  }

  /** How attractive a spot is for the ball carrier (lower is better). */
  function runCost(play, m, defs) {
    let c = -m.y * 1.2;
    if (m.y >= play.lineToGain) c -= 60;
    for (const d of defs) {
      const dd = cheb(d, m);
      if (dd <= 1) c += 14; else if (dd <= 3) c += 5; else if (dd <= 4) c += 1;
    }
    return c;
  }

  const nearestDefDist = (defs, pt) => Math.min(...defs.map((d) => cheb(d, pt)));

  /* ------------------------------------------------------------ offense */

  function clonePlay(play) {
    return {
      ...play,
      players: play.players.map((p) => ({ ...p })),
      passPlans: play.passPlans.map((p) => ({ ...p })),
      ball: { ...play.ball },
      result: null,
      log: [],
    };
  }

  /** How good a finished play is for the offense, given the down. */
  function outcomeValue(play, sim) {
    const r = sim.result;
    const lastDown = play.down === E.MAX_DOWNS;
    if (!r) return 0;
    if (r.type === 'interception') return lastDown ? -8 : -14;   // a turnover ends the game
    if (lastDown) return r.gain >= play.toGo ? 10 : -8 + r.gain * 0.1;
    return r.gain + (r.gain >= play.toGo ? 3 : 0);
  }

  /** Play one step in a simulation; `policy(sim)` picks this step's throw (or null). */
  function simStep(sim, policy) {
    E.resolveStep(sim, offenseOrders(sim, policy(sim)), defenseOrders(sim));
  }

  /**
   * Cheap throw policy used inside rollouts: throw if a receiver can get
   * within ½ square of the spot this step and no defender is close to it.
   */
  function quickThrow(play) {
    if (qbIsRunner(play)) return null;
    const defs = play.players.filter((p) => p.team === 'D');
    const wrs = play.players.filter((p) => p.role === 'WR');
    for (const t of E.throwOptions(play)) {
      const w = Math.min(...wrs.map((p) => cheb(p, t)));
      const d = Math.min(...defs.map((p) => cheb(p, t)));
      if (w <= 2 && d >= QUICK.defMin) return t.index;
    }
    return null;
  }

  /**
   * Monte Carlo lookahead: throw `throwIdx` this step (or keep the ball), then
   * play the rest of the play out several times against the AI's own model
   * of the defense.
   */
  function rollout(play, throwIdx, samples) {
    let total = 0;
    for (let k = 0; k < samples; k++) {
      const sim = clonePlay(play);
      simStep(sim, () => throwIdx);
      for (let n = 0; !sim.over && n < 10; n++) simStep(sim, quickThrow);
      total += outcomeValue(play, sim);
    }
    return total / samples;
  }

  /**
   * The QB's decision for this step, made from the board as it stands (the
   * ball is thrown at the start of the step and lands at its end): a passing
   * plan index, or null to keep the ball.
   */
  function throwDecision(play) {
    const SAMPLES = THROW.samples;
    const opts = E.throwOptions(play);
    if (!opts.length) return null;
    let best = { idx: null, ev: rollout(play, null, SAMPLES) };
    for (const t of opts) {
      const ev = rollout(play, t.index, SAMPLES);
      if (ev > best.ev + (Math.random() - 0.5) * 0.4) best = { idx: t.index, ev };
    }
    return best.idx;
  }

  /**
   * Where the QB steps while he still wants to pass: away from where the rush
   * is predicted to land (a sack is checked before the throw), and always
   * behind the line of scrimmage so a forward pass stays legal.
   */
  function qbEvadeCost(play, m, predictedDL, dbs) {
    let c = m.y >= E.LOS ? 100 : 0;
    for (const p of predictedDL) {
      const d = cheb(p, m);
      c += d <= 1 ? 40 : d <= 2 ? 6 : d <= 3 ? 1.5 : 0;
    }
    for (const p of dbs) {
      const d = cheb(p, m);
      c += d <= 3 ? 25 : d <= 4 ? 3 : 0;
    }
    if (m.dx || m.dy) c += 0.4;
    return c;
  }

  function offenseOrders(play, forcedThrow) {
    const moves = {};
    const claimed = new Set();
    const commit = (p, o) => { moves[p.id] = { dx: o.dx, dy: o.dy }; claimed.add(key(o.x, o.y)); };
    const qb = get(play, 'QB');
    const ball = play.ball;
    const defs = play.players.filter((p) => p.team === 'D');
    const wrs = play.players.filter((p) => p.role === 'WR');
    const ols = play.players.filter((p) => p.role === 'OL');

    const qbRuns = qbIsRunner(play);
    const throwPlan = forcedThrow !== undefined ? forcedThrow
      : (!qbRuns && E.throwOptions(play).length ? throwDecision(play) : null);

    const carrier = ball.state === 'held' && (ball.carrier !== 'QB' || qbRuns) ? get(play, ball.carrier) : null;
    const predicted = carrier ? null : dlRush(play, new Set(), 0);   // where the DL will probably step

    // --- Quarterback: run with it, or buy time in the pocket.
    if (carrier === qb) {
      const call = RUN_CALLS[callOf(play)];
      const laneX = call && qb.y < E.LOS + 2 ? clamp(call.lane(qb), 1, 15) : null;
      commit(qb, choose(play, qb, claimed, (m) => runCost(play, m, defs) + (laneX == null ? 0 : Math.abs(m.x - laneX) * CALL.laneWeight), 0.6));
    } else if (ball.state === 'held' && ball.carrier === 'QB' && throwPlan == null) {
      const predDL = Object.values(predicted);
      const dbs = defs.filter((d) => d.role !== 'DL');
      commit(qb, choose(play, qb, claimed, (m) => qbEvadeCost(play, m, predDL, dbs), 0.3));
    }
    // The ball (if thrown now) lands at the end of this step.
    const target = throwPlan != null ? play.passPlans[throwPlan] : null;

    // --- A ball carrier: he picks his move first, everyone else blocks for him.
    if (carrier) {
      if (carrier !== qb) commit(carrier, choose(play, carrier, claimed, (m) => runCost(play, m, defs), 0.6));
      blockFor(play, carrier, [...ols, ...wrs].filter((p) => p !== carrier), defs, claimed, commit);
      return { moves, throwPlan: null };
    }

    // --- Offensive line: get in front of the rushers' predicted path.
    {
      const predSet = new Set(Object.values(predicted).map((m) => key(m.x, m.y)));
      const dls = Object.entries(predicted).map(([id, m]) => ({ id, x: m.x, y: m.y }))
        .sort((a, b) => cheb(a, qb) - cheb(b, qb));
      const free = ols.slice();
      for (const d of dls) {
        if (!free.length) break;
        free.sort((a, b) => cheb(a, d) - cheb(b, d));
        const o = free.shift();
        // Stand right in front of the rusher, between him and the QB.
        const spot = { x: d.x + Math.sign(qb.x - d.x), y: d.y + Math.sign(qb.y - d.y) };
        commit(o, choose(play, o, claimed, (m) =>
          (predSet.has(key(m.x, m.y)) ? 50 : 0) + cheb(m, spot) + eu(m, spot) * 0.3 + (m.y > E.LOS + 2 ? 2 : 0)));
      }
      for (const o of free) commit(o, { dx: 0, dy: 0, x: o.x, y: o.y });
    }

    // --- Receivers.
    const assigned = (w) => {
      const mine = play.passPlans.filter((p) => p.receiver === w.id && p.step >= play.step);
      if (mine.length) return mine.sort((a, b) => a.step - b.step)[0];
      const any = play.passPlans.filter((p) => p.step >= play.step && !wrs.some((x) => x.id === p.receiver && x !== w));
      return any.sort((a, b) => cheb(w, a) - cheb(w, b))[0] || null;
    };
    let chaser = null;
    if (target) chaser = wrs.slice().sort((a, b) => cheb(a, target) - cheb(b, target))[0];

    for (const w of wrs) {
      if (target && w === chaser) {
        // The ball lands at the end of this step: get onto the exact spot (that
        // beats a nearby defender), or at least within ½ square of it.
        commit(w, choose(play, w, claimed, (m) => {
          const d = cheb(m, target);
          return (d === 0 ? 0 : d === 1 ? 4 : 10 * d) - Math.min(nearestDefDist(defs, m), 4) * 0.3;
        }));
      } else {
        // Run the route: be on the plan's target at the end of its step.
        const plan = target ? null : assigned(w);
        if (!plan) {
          commit(w, choose(play, w, claimed, (m) => -Math.min(nearestDefDist(defs, m), 5) - m.y * 0.2));
          continue;
        }
        const allowed = 2 * Math.max(0, plan.step - play.step);
        commit(w, choose(play, w, claimed, (m) => {
          const d = cheb(m, plan);
          return Math.max(0, d - allowed) * 10 + d * 0.4 - Math.min(nearestDefDist(defs, m), 4) * 0.8;
        }, 0.8));
      }
    }
    return { moves, throwPlan };
  }

  /**
   * Blocking for a ball carrier: each blocker takes a different defender
   * (closest threats first) and steps into the square in front of him, on
   * the carrier's side. Spare blockers lead the way upfield.
   */
  function blockFor(play, carrier, blockers, defs, claimed, commit) {
    const free = blockers.slice();
    const threats = defs.slice().sort((a, b) => cheb(a, carrier) - cheb(b, carrier)).filter((d) => cheb(d, carrier) <= BLOCK.range);
    for (const t of threats) {
      if (!free.length) break;
      const spot = { x: t.x + Math.sign(carrier.x - t.x), y: t.y + Math.sign(carrier.y - t.y) };
      free.sort((a, b) => cheb(a, spot) - cheb(b, spot));
      if (cheb(free[0], spot) > BLOCK.reach) continue;
      const b = free.shift();
      commit(b, choose(play, b, claimed, (m) => cheb(m, spot) + eu(m, spot) * 0.2, 0.2));
    }
    const lead = { x: carrier.x, y: clamp(carrier.y + 3, 0, E.SIZE) };
    for (const b of free) commit(b, choose(play, b, claimed, (m) => cheb(m, lead) + eu(m, lead) * 0.2, 0.3));
  }

  /* ------------------------------------------------------------ defense */

  // Each play the defense secretly picks a coverage scheme. It's stored per
  // play object, so the offense's lookahead (which runs on copies) can't see
  // it and has to plan against all of them.
  //   cb: what the corners do   s: what the safety does   dl: what the line does
  const PACKAGES = {
    trail:     { cb: 'trail',  s: 'deep',   dl: 'rush' },
    press:     { cb: 'press',  s: 'deep',   dl: 'rush' },
    zone:      { cb: 'zone',   s: 'deep',   dl: 'rush' },
    inside:    { cb: 'inside', s: 'deep',   dl: 'rush' },
    blitz:     { cb: 'trail',  s: 'blitz',  dl: 'rush' },
    robber:    { cb: 'trail',  s: 'robber', dl: 'rush' },
    drop:      { cb: 'trail',  s: 'deep',   dl: 'drop' },
    dropPress: { cb: 'press',  s: 'deep',   dl: 'drop' },
    dropInside:{ cb: 'inside', s: 'deep',   dl: 'drop' },
    spy:       { cb: 'trail',  s: 'deep',   dl: 'spy' },
    zoneBlitz: { cb: 'zone',   s: 'blitz',  dl: 'drop' },
    match:     { cb: 'match',  s: 'match',  dl: 'rush' },
    dropMatch: { cb: 'match',  s: 'match',  dl: 'dropMatch' },
    drop2Match:{ cb: 'match',  s: 'match',  dl: 'drop2Match' },
    dropMatchBlitz: { cb: 'match', s: 'blitz', dl: 'dropMatch' },
    matchBlitz:{ cb: 'match',  s: 'blitz',  dl: 'rush' },
  };
  // Chosen by computer-vs-computer testing (see README): match coverage with a
  // lineman dropping into it held up best, even against an offense that knows the mix.
  let MIX = ['dropMatch', 'dropMatch', 'drop2Match', 'dropMatchBlitz', 'match'];
  const schemes = new WeakMap();
  function schemeFor(play) {
    if (!schemes.has(play)) schemes.set(play, PACKAGES[pick(MIX)]);
    return schemes.get(play);
  }

  function defenseOrders(play) {
    // NOTE: deliberately never reads play.passPlans.
    const moves = {};
    const claimed = new Set();
    const commit = (p, o) => { moves[p.id] = { dx: o.dx, dy: o.dy }; claimed.add(key(o.x, o.y)); };
    const ball = play.ball;
    const off = play.players.filter((p) => p.team === 'O');
    const wrs = off.filter((p) => p.role === 'WR');
    const dls = play.players.filter((p) => p.role === 'DL');
    const dbs = play.players.filter((p) => p.role === 'CB' || p.role === 'S');
    // A QB who has crossed the line (or is past every possible throw step) is
    // just a runner. (The defense can't know his actual plans.)
    const qbNow = get(play, 'QB');
    const qbRuns = ball.state === 'held' && ball.carrier === 'QB' &&
      (qbNow.y >= E.LOS || play.step > E.MAX_PLAN_STEP);
    const carrier = ball.state === 'held' && (ball.carrier !== 'QB' || qbRuns) ? get(play, ball.carrier) : null;
    const matchers = [];        // defenders playing match coverage this step

    // --- After a catch: everyone pursues, covering the runner's likely next spots.
    if (carrier) {
      pursue(play, carrier, [...dls, ...dbs], claimed, commit);
      return { moves };
    }

    // --- Defensive line. (A thrown ball lands in the same step, so the
    //     defense never gets to react to one.)
    {
      const pkg = schemeFor(play);
      const qb = get(play, 'QB');
      let rushers = dls;
      if (pkg.dl === 'drop' && dls.length) {
        // The lineman nearest the more open receiver drops into the short zone underneath him.
        const openness = (w) => Math.min(...dbs.map((d) => cheb(d, w)));
        const w = wrs.slice().sort((a, b) => openness(b) - openness(a))[0];
        const spot = { x: clamp(w.x + Math.sign(8 - w.x) * 2, 1, 15), y: Math.max(w.y + 2, E.LOS + 3) };
        const dropper = dls.slice().sort((a, b) => cheb(a, spot) - cheb(b, spot))[0];
        commit(dropper, choose(play, dropper, claimed, (m) => cheb(m, spot) + eu(m, spot) * 0.2, 0.4));
        rushers = dls.filter((d) => d !== dropper);
      } else if ((pkg.dl === 'dropMatch' || pkg.dl === 'drop2Match') && dls.length) {
        // The lineman (or two) with the longest way to the QB drops and joins the coverage (below).
        const field = rushField(qb, off);
        const n = pkg.dl === 'drop2Match' ? 2 : 1;
        const droppers = dls.slice().sort((a, b) => field(b) - field(a)).slice(0, n);
        matchers.push(...droppers);
        rushers = dls.filter((d) => !droppers.includes(d));
      } else if (pkg.dl === 'spy' && dls.length) {
        // One lineman mirrors the QB just past the line, ready for a scramble.
        const spot = { x: qb.x, y: E.LOS + 1 };
        const spyer = dls.slice().sort((a, b) => cheb(a, spot) - cheb(b, spot))[0];
        const near = cheb(spyer, qb) <= 3;
        commit(spyer, choose(play, spyer, claimed, (m) => (near ? cheb(m, qb) : cheb(m, spot) + eu(m, spot) * 0.2), 0.3));
        rushers = dls.filter((d) => d !== spyer);
      }
      const rush = dlRush(play, claimed, 0.5, rushers.map((d) => d.id));
      for (const d of rushers) moves[d.id] = { dx: rush[d.id].dx, dy: rush[d.id].dy };
    }

    // --- Defensive backs.
    {
      // Coverage, according to this play's (secret) scheme.
      const pkg = schemeFor(play);
      const scheme = pkg.cb;
      const cbs = dbs.filter((d) => d.role === 'CB');
      const safety = dbs.find((d) => d.role === 'S');
      const pairs = [];
      if (cbs.length === 2 && wrs.length === 2) {
        const a = cheb(cbs[0], wrs[0]) + cheb(cbs[1], wrs[1]);
        const b = cheb(cbs[0], wrs[1]) + cheb(cbs[1], wrs[0]);
        if (a <= b) pairs.push([cbs[0], wrs[0]], [cbs[1], wrs[1]]);
        else pairs.push([cbs[0], wrs[1]], [cbs[1], wrs[0]]);
      }
      if (scheme === 'match') pairs.length = 0, matchers.push(...cbs);
      if (safety && pkg.s === 'match') matchers.push(safety);
      for (const [cb, w] of pairs) {
        let spot;
        if (scheme === 'press') spot = { x: w.x, y: w.y + 1 };                       // stay in his hip pocket
        else if (scheme === 'zone') spot = { x: clamp(w.x + Math.sign(8 - w.x) * 2, 1, 15), y: Math.max(w.y + 4, 12) };
        else if (scheme === 'inside') spot = { x: w.x + Math.sign(8 - w.x) * 2, y: w.y + 2 }; // take away the break
        else spot = { x: w.x, y: w.y + 2 + pick([1, 1, 2]) };                       // trail over the top
        spot.y = clamp(spot.y, 0, E.SIZE);
        commit(cb, choose(play, cb, claimed, (m) => cheb(m, spot) * 1.5 + eu(m, spot) * 0.2, 0.6));
      }
      if (matchers.length) matchCoverage(play, matchers, wrs, claimed, commit);
      if (safety && pkg.s === 'match') {
        // (covered above)
      } else if (safety && pkg.s === 'robber') {
        // Sit in the short middle, between the receivers.
        const spot = { x: clamp(Math.round((wrs[0].x + wrs[1].x) / 2), 3, 13), y: clamp(Math.max(...wrs.map((w) => w.y)) + 3, E.LOS + 3, 13) };
        commit(safety, choose(play, safety, claimed, (m) => cheb(m, spot) + eu(m, spot) * 0.2, 0.6));
      } else if (safety && pkg.s === 'blitz') {
        const qb = get(play, 'QB');
        const field = rushField(qb, off);
        commit(safety, choose(play, safety, claimed, (m) => (field(m) === Infinity ? 20 + cheb(m, qb) : field(m) * 2)));
      } else if (safety) {
        const deep = wrs.slice().sort((a, b) => b.y - a.y)[0];
        const spot = {
          x: Math.round((wrs[0].x + wrs[1].x + deep.x) / 3),
          y: clamp(Math.max(...wrs.map((w) => w.y)) + 5, 13, 15),   // always keep someone deep
        };
        commit(safety, choose(play, safety, claimed, (m) => cheb(m, spot) + eu(m, spot) * 0.2, 0.6));
      }
    }
    for (const p of [...dls, ...dbs]) if (!moves[p.id]) moves[p.id] = { dx: 0, dy: 0 };
    return { moves };
  }

  /**
   * Match coverage. A pass is thrown at the start of a step and lands at its
   * end, so the defense never sees it coming: a throw is broken up (or
   * picked off) only if a defender *ends this step* within ½ square of the
   * target (and the receiver isn't right on the spot). Each defender, in turn, takes the move that covers the most
   * still-uncovered value of the squares a receiver could catch at this step
   * (within 3 half-units of a receiver now), deeper squares being worth more,
   * plus a smaller weight for squares a receiver could reach next step.
   */
  function matchCoverage(play, defenders, wrs, claimed, commit) {
    const T = [];
    for (let y = E.MIN_DEF_ROW; y < E.SIZE; y += 2) {
      for (let x = -1; x <= E.SIZE + 1; x += 2) {   // incl. just off the sidelines
        const dw = Math.min(...wrs.map((w) => cheb(w, { x, y })));
        const value = (y - E.LOS) * MATCH.depthWeight + 1;
        if (dw <= MATCH.reach) T.push({ x, y, r: MATCH.radius, w: value });
        if (dw <= MATCH.nextReach) T.push({ x, y, r: MATCH.nextRadius, w: value * MATCH.nextWeight });
      }
    }
    const order = defenders.slice().sort((a, b) =>
      Math.min(...wrs.map((w) => cheb(a, w))) - Math.min(...wrs.map((w) => cheb(b, w))));
    for (const d of order) {
      const o = choose(play, d, claimed, (m) => {
        let cover = 0;
        for (const t of T) if (t.w > 0 && cheb(m, t) <= t.r) cover += t.w;
        return -cover;
      }, MATCH.jitter);
      commit(d, o);
      for (const t of T) if (cheb(o, t) <= t.r) t.w = 0;
    }
  }

  /**
   * Pursuit: predict a spread of likely runner moves (using the runner's own
   * scoring), then greedily give each defender the move that covers the most
   * still-uncovered probability (a tackle needs ½ unit at the end of the step).
   */
  function pursue(play, carrier, defenders, claimed, commit) {
    const defs = play.players.filter((p) => p.team === 'D');
    const opts = options(play, carrier, new Set());
    const costs = opts.map((o) => runCost(play, o, defs));
    const min = Math.min(...costs);
    const spots = opts.map((o, i) => ({ x: o.x, y: o.y, w: Math.exp(-(costs[i] - min) / 2.5) }));
    const total = spots.reduce((a, b) => a + b.w, 0);
    spots.forEach((sp) => { sp.w /= total; });
    const cutoff = { x: carrier.x, y: clamp(carrier.y + 3, 0, E.SIZE) };
    const order = defenders.slice().sort((a, b) => cheb(a, carrier) - cheb(b, carrier));
    for (const d of order) {
      const o = choose(play, d, claimed, (m) => {
        let cover = 0;
        for (const sp of spots) if (cheb(m, sp) <= 1) cover += sp.w;
        return -cover * 20 + cheb(m, cutoff) * 0.5 + cheb(m, carrier) * 0.3;
      }, 0.2);
      commit(d, o);
      for (const sp of spots) if (cheb(o, sp) <= 1) sp.w = 0;
    }
  }

  /** Orders for `team` for the current step. */
  function orders(play, team) {
    return team === 'O' ? offenseOrders(play) : defenseOrders(play);
  }

  const AI = {
    offenseSetup, defenseSetup, passPlans, orders, throwDecision,
    // Testing hooks: force one defensive package, or set the package mix.
    _forceScheme: (name) => { MIX = [name]; },
    _setMix: (mix) => { MIX = mix.slice(); },
    _set: (obj) => { for (const [k, v] of Object.entries(obj)) Object.assign(TUNE[k], v); },
    PACKAGES,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = AI;
  else global.AI = AI;
})(typeof window !== 'undefined' ? window : globalThis);

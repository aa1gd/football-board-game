// Run with: node tests/secrecy.test.js [games]
// Verifies the computer defense can't see the offense's passing plans before
// a throw, using positions from real computer-vs-computer games:
//   1. Tracing: every property read the defense makes on the play is
//      recorded; touching `passPlans` or `log` (which records "QB keeps the
//      ball") fails the test.
//   2. Differential: the same position with completely different passing
//      plans (and log) must produce exactly the same defensive orders, with
//      the random number generator seeded identically. This also catches
//      indirect leaks (shared caches, engine helpers, etc.).
//   3. Neither offense call mutates the play (in spectator mode the offense
//      plans first, on the same play object the defense then sees).
//   4. Before the QB's decision, nothing public from resolveStep (events,
//      frame labels) mentions a plan.
'use strict';
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const AI = require('../js/ai.js');

const GAMES = +process.argv[2] || 15;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const realRandom = Math.random;
function withSeed(seed, fn) {
  Math.random = mulberry32(seed);
  try { return fn(); } finally { Math.random = realRandom; }
}

const deepCopy = (o) => JSON.parse(JSON.stringify(o));
const SECRET_KEYS = new Set(['passPlans', 'log']);

function traced(play, reads) {
  return new Proxy(play, {
    get(target, key, recv) {
      if (SECRET_KEYS.has(key)) reads.add(String(key));
      return Reflect.get(target, key, recv);
    },
  });
}

function randomPlans() {
  const sq = () => 2 * Math.floor(realRandom() * 8) + 1;
  return ['A', 'B'].map((label) => ({
    label, step: 1 + Math.floor(realRandom() * E.MAX_PLAN_STEP), x: sq(), y: sq(),
    receiver: realRandom() < 0.5 ? 'WR1' : 'WR2',
  }));
}

const stats = { positions: 0, traced: 0, differential: 0 };

function checkDefense(play) {
  stats.positions++;
  // 1. Tracing.
  const reads = new Set();
  withSeed(1, () => AI.orders(traced(deepCopy(play), reads), 'D'));
  assert.deepEqual([...reads], [], `defense read ${[...reads].join(', ')} at step ${play.step}`);
  stats.traced++;

  // 2. Differential: real plans vs. random other plans (and a fake log). Each
  //    copy goes through a full step's planning (offense, then defense) so
  //    anything the offense might leave behind in shared state is exercised;
  //    the RNG is reseeded before the defense so only a real leak can differ.
  const seedO = Math.floor(realRandom() * 1e9);
  const seedD = Math.floor(realRandom() * 1e9);
  const a = deepCopy(play);
  const b = deepCopy(play);
  b.passPlans = randomPlans();
  b.log = [{ step: 1, events: ['The QB keeps the ball.'] }];
  const defenseAfterOffense = (p) => {
    withSeed(seedO, () => AI.orders(p, 'O'));
    return withSeed(seedD, () => AI.orders(p, 'D'));
  };
  const oa = defenseAfterOffense(a);
  const ob = defenseAfterOffense(b);
  assert.deepEqual(oa, ob, `defense orders changed with the passing plans at step ${play.step}`);
  stats.differential++;
}

function playGame() {
  const game = E.createGame();
  while (!game.over) {
    const off = AI.offenseSetup(game);
    // The defense sets up before passing plans even exist.
    const def = AI.defenseSetup(game, deepCopy(off));
    const play = E.createPlay(game, off, def, AI.passPlans(game, off, def));
    while (!play.over) {
      const before = JSON.stringify(play);
      const o = AI.orders(play, 'O');
      assert.equal(JSON.stringify(play), before, 'offense orders mutated the play');
      checkDefense(play);
      const d = AI.orders(play, 'D');
      const r = E.resolveStep(play, o, d);
      // 4. Public output before the decision never mentions a plan.
      for (const text of [...r.events, ...r.frames.map((f) => f.label)]) {
        assert.ok(!/Plan [AB]/.test(text), `public step output mentions a plan: "${text}"`);
      }
      if (play.awaitingThrow) {
        const snap = JSON.stringify(play);
        const t = AI.throwDecision(play);
        assert.equal(JSON.stringify(play), snap, 'throwDecision mutated the play');
        E.resolveThrow(play, t);
      }
    }
    E.applyResult(game, play);
  }
}

for (let i = 0; i < GAMES; i++) playGame();
console.log(`${GAMES} games, ${stats.positions} positions: defense never read the passing plans or log ` +
  `(${stats.traced} traced), and its orders were identical with different plans (${stats.differential} checked).`);

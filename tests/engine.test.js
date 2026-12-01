// Run with: node tests/engine.test.js
'use strict';
const assert = require('node:assert/strict');
const E = require('../js/engine.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.error('FAIL  ' + name + '\n      ' + e.message); process.exitCode = 1; }
}

const plans = (a = [2, 5, 13], b = [3, 11, 13]) => [
  { step: a[0], x: a[1], y: a[2] },
  { step: b[0], x: b[1], y: b[2] },
];
const newPlay = (game = E.createGame(), p = plans()) =>
  E.createPlay(game, E.defaultOffense(), E.defaultDefense(), p);
const pos = (play, id) => { const p = E.getPlayer(play, id); return [p.x, p.y]; };
const place = (play, id, x, y) => { const p = E.getPlayer(play, id); p.x = x; p.y = y; };
const O = (moves = {}, throwPlan = null) => ({ moves, throwPlan });
const D = (moves = {}) => ({ moves });
/** Resolve a step, then make the QB's end-of-step decision (o.throwPlan, or keep). */
const run = (play, o, d) => {
  const r = E.resolveStep(play, o, d);
  if (play.awaitingThrow) E.resolveThrow(play, o.throwPlan);
  else if (!play.over) assert.equal(o.throwPlan, null, 'test expected a throw option');
  return r;
};

test('default formations are valid and QB lines up behind the center', () => {
  assert.equal(E.validateOffense(E.defaultOffense()), null);
  assert.equal(E.validateDefense(E.defaultDefense()), null);
  assert.deepEqual(E.qbSpot(E.defaultOffense()), { x: 7, y: 1 });
});

test('QB may line up one or two squares behind the center, nowhere else', () => {
  const off = E.defaultOffense();
  const qb = off.find((p) => p.role === 'QB');
  qb.y = 3;
  assert.equal(E.validateOffense(off), null);
  assert.deepEqual(E.qbSpot(off), { x: 7, y: 3 });
  qb.y = 5;
  assert.match(E.validateOffense(off), /behind the center/);
  qb.y = 1; qb.x = 9;
  assert.match(E.validateOffense(off), /behind the center/);
  qb.x = 7; qb.y = 3;
  const play = E.createPlay(E.createGame(), off, E.defaultDefense(), plans());
  assert.deepEqual(pos(play, 'QB'), [7, 3]);
});

test('setup rules are enforced', () => {
  const off = E.defaultOffense(); off[0].y = 3;
  assert.match(E.validateOffense(off), /behind the line/);
  const def = E.defaultDefense(); def[0].y = 5;
  assert.match(E.validateDefense(def), /in front of the line/);
  assert.match(E.validatePassPlans([{ step: 1, x: null, y: null }, { step: 2, x: 1, y: 1 }]), /target/);
});

test('legal destinations: 16 moves in the open, fewer near the edge (QB included)', () => {
  const play = newPlay();
  assert.equal(E.legalDestinations(play, 'S').length, 16);
  assert.equal(E.legalDestinations(play, 'WR1').length, 13); // x=1: can't go 1 unit left
  assert.equal(E.legalDestinations(play, 'QB').length, 13);  // y=1: can't go 1 unit back
});

test('defensive lineman cannot move onto an offensive lineman', () => {
  const play = newPlay();
  const r = run(play, O(), D({ DL2: { dx: 0, dy: -2 } }));
  assert.deepEqual(pos(play, 'DL2'), [7, 7]);
  assert.equal(r.blocked[0].id, 'DL2');
});

test('offensive lineman is blocked by where the DL just moved', () => {
  const play = newPlay();
  place(play, 'DL2', 7, 9);
  run(play, O({ OL2: { dx: 0, dy: 2 } }), D({ DL2: { dx: 0, dy: -2 } }));
  assert.deepEqual(pos(play, 'DL2'), [7, 7]);
  assert.deepEqual(pos(play, 'OL2'), [7, 5]);
});

test('a one-unit move cannot pass through a player', () => {
  const play = newPlay();
  place(play, 'S', 7, 11);
  place(play, 'CB1', 7, 10);
  run(play, O(), D({ S: { dx: 0, dy: -2 } }));
  assert.deepEqual(pos(play, 'S'), [7, 11]);
});

test('teammate can step into a spot vacated in the same group', () => {
  const play = newPlay();
  run(play, O(), D({ DL1: { dx: 2, dy: 0 }, DL2: { dx: 0, dy: 2 } }));
  assert.deepEqual(pos(play, 'DL2'), [7, 9]);
  assert.deepEqual(pos(play, 'DL1'), [7, 7]);
});

test('all defenders move before the offense: receiver blocked by DB arrival', () => {
  const play = newPlay();
  run(play, O({ WR1: { dx: 0, dy: 1 } }), D({ CB1: { dx: 0, dy: -1 } }));
  assert.deepEqual(pos(play, 'CB1'), [1, 6]);
  assert.deepEqual(pos(play, 'WR1'), [1, 5]);
});

test('completed pass, then tackle gives yardage', () => {
  const play = newPlay(E.createGame(), plans([1, 1, 9], [3, 15, 13]));
  place(play, 'CB1', 3, 13); // corner lurking downfield
  run(play, O({ WR1: { dx: 0, dy: 2 } }, 0), D());
  assert.equal(play.ball.state, 'air');
  const r = run(play, O({ WR1: { dx: 0, dy: 2 } }), D());
  assert.equal(play.ball.carrier, 'WR1', r.events.join(' '));
  assert.equal(play.over, false);
  run(play, O({ WR1: { dx: 0, dy: 1 } }), D({ CB1: { dx: -2, dy: -2 } }));
  assert.equal(play.result.type, 'tackle');
  assert.equal(play.result.gain, 10 - 6);
});

test('defender near the ball intercepts', () => {
  const play = newPlay(E.createGame(), plans([1, 1, 9], [3, 15, 13]));
  run(play, O({ WR1: { dx: 0, dy: 2 } }, 0), D());
  run(play, O({ WR1: { dx: 0, dy: 2 } }), D({ CB1: { dx: 0, dy: 1 } }));
  assert.equal(play.result.type, 'interception');
});

test('passes can go to a square just off the sideline and be caught on the edge', () => {
  assert.equal(E.validatePassPlans(plans([1, -1, 9], [2, 17, 11])), null);
  assert.match(E.validatePassPlans(plans([1, -3, 9], [2, 17, 11])), /target/);
  assert.match(E.validatePassPlans(plans([1, 1, 17], [2, 17, 11])), /target/);
  assert.equal(E.squareName(-1, 9), 'left sideline 5');
  const play = newPlay(E.createGame(), plans([1, -1, 9], [3, 17, 13]));
  place(play, 'CB1', 5, 13);
  run(play, O({ WR1: { dx: -1, dy: 1 } }, 0), D());   // WR1 to the edge at (0, 6)
  assert.equal(play.ball.state, 'air');
  run(play, O({ WR1: { dx: 0, dy: 2 } }), D());
  assert.equal(play.ball.carrier, 'WR1');
  assert.deepEqual(pos(play, 'WR1'), [0, 8]);
});

test('nobody near the ball: incomplete', () => {
  const play = newPlay(E.createGame(), plans([1, 15, 15], [3, 15, 13]));
  run(play, O({}, 0), D());
  run(play, O(), D());
  assert.equal(play.result.type, 'incomplete');
  assert.equal(play.result.gain, 0);
});

test('defender next to QB sacks him, even if he planned to throw (throw is last)', () => {
  let play = newPlay();
  place(play, 'DL2', 8, 3);
  run(play, O(), D({ DL2: { dx: 0, dy: -1 } }));
  assert.equal(play.result.type, 'sack');
  assert.equal(play.result.gain, 1 - 6);

  play = newPlay(E.createGame(), plans([1, 15, 15], [3, 15, 13]));
  place(play, 'DL2', 8, 3);
  run(play, O({}, 0), D({ DL2: { dx: 0, dy: -1 } }));
  assert.equal(play.result.type, 'sack');
  assert.equal(play.ball.state, 'dead');
});

test('QB can scramble away from a rusher and still throw', () => {
  const play = newPlay(E.createGame(), plans([1, 15, 15], [3, 15, 13]));
  place(play, 'DL2', 8, 3);
  run(play, O({ QB: { dx: -2, dy: 0 } }, 0), D({ DL2: { dx: 0, dy: -1 } }));
  assert.equal(play.over, false);
  assert.equal(play.ball.state, 'air');
  assert.equal(play.ball.fromX, 5);
});

test('holding the ball past every plan does not end the play; the QB can run', () => {
  const game = E.createGame();
  const play = newPlay(game, plans([1, 5, 13], [1, 11, 13]));
  run(play, O(), D());
  assert.equal(play.over, false);
  assert.equal(E.hasThrowsLeft(play), false);
  place(play, 'QB', 13, 5);
  run(play, O({ QB: { dx: 0, dy: 2 } }), D());
  assert.equal(play.over, false);
  assert.deepEqual(pos(play, 'QB'), [13, 7]);
  run(play, O({ QB: { dx: 0, dy: 2 } }), D({ CB2: { dx: -1, dy: 1 } }));
  assert.equal(play.result.type, 'tackle');
  assert.equal(play.result.gain, 9 - 6);
});

test('QB tackled on the line of scrimmage is a tackle for no gain, not a sack', () => {
  const play = newPlay();
  place(play, 'QB', 11, 5);
  run(play, O({ QB: { dx: 0, dy: 1 } }), D({ DL3: { dx: 1, dy: 0 } }));
  assert.equal(play.result.type, 'tackle');
  assert.equal(play.result.gain, 0);
});

test('the throw is decided at the end of the step, after everyone has moved', () => {
  const play = newPlay(E.createGame(), plans([1, 15, 15], [3, 15, 13]));
  const r = E.resolveStep(play, O({ WR2: { dx: 0, dy: 2 } }), D({ CB2: { dx: 0, dy: 2 } }));
  assert.equal(r.awaitingThrow, true);
  assert.equal(play.step, 1);                      // step isn't finished yet
  assert.deepEqual(pos(play, 'CB2'), [15, 9]);      // QB can see the coverage
  assert.deepEqual(E.throwOptions(play).map((t) => t.index), [0]);
  assert.throws(() => E.resolveStep(play, O(), D()), /decide/);
  assert.throws(() => E.resolveThrow(play, 1), /cannot be thrown/);
  E.resolveThrow(play, null);                       // keep the ball
  assert.equal(play.step, 2);
  assert.equal(play.ball.state, 'held');
  assert.ok(play.log[0].events.includes('The QB keeps the ball.'));
});

test('no decision when there is no plan for this step', () => {
  const play = newPlay();                           // plans on steps 2 and 3
  const r = E.resolveStep(play, O(), D());
  assert.equal(r.awaitingThrow, false);
  assert.equal(play.step, 2);
  assert.throws(() => E.resolveThrow(play, 0), /no throw/);
});

test('QB on or past the line of scrimmage cannot throw forward', () => {
  let play = newPlay(E.createGame(), plans([1, 15, 15], [1, 1, 1]));
  place(play, 'QB', 13, 5);
  E.resolveStep(play, O({ QB: { dx: 0, dy: 1 } }), D());
  // Only the backward throw (to a square behind him) is offered.
  assert.deepEqual(E.throwOptions(play).map((t) => t.index), [1]);
  assert.throws(() => E.resolveThrow(play, 0), /cannot be thrown/);
  E.resolveThrow(play, 1);
  assert.equal(play.ball.state, 'air');

  // Past the line with only forward plans: no decision, he just keeps running.
  play = newPlay(E.createGame(), plans([1, 15, 15], [1, 13, 13]));
  place(play, 'QB', 13, 7);
  const r = E.resolveStep(play, O(), D());
  assert.equal(r.awaitingThrow, false);
  assert.equal(play.ball.state, 'held');
});

test('cannot throw a plan on the wrong step', () => {
  const play = newPlay(E.createGame(), plans([1, 15, 15], [3, 15, 13]));
  E.resolveStep(play, O(), D());
  assert.throws(() => E.resolveThrow(play, 1), /cannot be thrown/);
});

test('carrier reaching the line to gain ends the play with a first down', () => {
  const game = E.createGame();
  const play = newPlay(game, plans([1, 15, 13], [3, 15, 13]));
  place(play, 'WR2', 15, 11);
  place(play, 'CB2', 1, 15);
  run(play, O({}, 0), D());
  run(play, O({ WR2: { dx: 0, dy: 2 } }), D());
  assert.equal(play.ball.carrier, 'WR2');
  run(play, O({ WR2: { dx: 0, dy: 2 } }), D());
  assert.equal(play.over, false);
  run(play, O({ WR2: { dx: 0, dy: 1 } }), D());
  assert.equal(play.result.type, 'firstdown');
  E.applyResult(game, play);
  assert.equal(game.winner, 'O');
});

test('four failed downs: defense wins', () => {
  const game = E.createGame();
  for (let i = 0; i < 4; i++) {
    const play = newPlay(game, plans([1, 15, 15], [2, 15, 15]));
    run(play, O({}, 0), D());
    run(play, O(), D());
    assert.equal(play.result.type, 'incomplete');
    E.applyResult(game, play);
  }
  assert.equal(game.over, true);
  assert.equal(game.winner, 'D');
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);

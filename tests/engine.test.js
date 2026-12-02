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
const run = (play, o, d) => E.resolveStep(play, o, d);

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

test('receivers must be on the ends of the line, one on each side of the linemen', () => {
  const twins = E.defaultOffense();
  twins.find((p) => p.id === 'WR1').x = 13;       // both receivers right of the line
  assert.match(E.validateOffense(twins), /ends of the line/);
  const inside = E.defaultOffense();
  inside.find((p) => p.id === 'OL1').x = 1;       // a lineman outside a receiver
  inside.find((p) => p.id === 'WR1').x = 3;
  assert.match(E.validateOffense(inside), /ends of the line/);
  const wide = E.defaultOffense();                // spread out, but still on the ends
  wide.find((p) => p.id === 'WR1').x = 3;
  wide.find((p) => p.id === 'WR2').x = 11;
  assert.equal(E.validateOffense(wide), null);
});

test('setup rules are enforced', () => {
  const off = E.defaultOffense(); off[0].y = 3;
  assert.match(E.validateOffense(off), /behind the line/);
  const def = E.defaultDefense(); def[0].y = 5;
  assert.match(E.validateDefense(def), /in front of the line/);
  assert.match(E.validatePassPlans([{ step: 1, x: null, y: null }, { step: 2, x: 1, y: 1 }]), /target/);
  assert.match(E.validatePassPlans(plans().slice(0, 1)), /exactly 2/);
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

test('the QB moves first within the offense: a lineman can\'t cut into his path', () => {
  const play = newPlay();
  place(play, 'OL2', 7, 4);
  // OL2 heads for (7, 2), the midpoint of the QB's 1-unit move from (7, 1) to (7, 3).
  run(play, O({ QB: { dx: 0, dy: 2 }, OL2: { dx: 0, dy: -2 } }), D());
  assert.deepEqual(pos(play, 'QB'), [7, 3]);
  assert.deepEqual(pos(play, 'OL2'), [7, 4]);     // OL2 is the one blocked (by the QB)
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

test('the throw happens at the start of the step and lands at its end: catch, then tackle', () => {
  const play = newPlay(E.createGame(), plans([1, 3, 7], [3, 15, 13]));
  place(play, 'CB1', 5, 11);
  const r = run(play, O({ WR1: { dx: 2, dy: 2 } }, 0), D());
  assert.equal(r.frames[1].label, 'QB throws to b4!');     // before anyone moves
  assert.equal(play.ball.carrier, 'WR1', r.events.join(' '));
  assert.equal(play.over, false);
  run(play, O({ WR1: { dx: 0, dy: 2 } }), D({ CB1: { dx: -1, dy: -1 } }));
  assert.equal(play.result.type, 'tackle');
  assert.equal(play.result.gain, 9 - 6);
});

test('receiver on the exact spot catches it, and is tackled right there if a defender is close', () => {
  const play = newPlay(E.createGame(), plans([1, 3, 7], [3, 15, 13]));
  run(play, O({ WR1: { dx: 2, dy: 2 } }, 0), D({ CB1: { dx: 1, dy: 0 } }));   // CB1 ½ square away
  assert.equal(play.result.type, 'tackle');
  assert.equal(play.result.gain, 7 - 6);
  assert.match(play.log[0].events.join(' '), /WR1 catches the ball right on b4/);
});

test('double coverage: two defenders within ½ square of a receiver on the spot: incomplete', () => {
  const play = newPlay(E.createGame(), plans([1, 3, 7], [3, 15, 13]));
  place(play, 'DL1', 5, 9);
  run(play, O({ WR1: { dx: 2, dy: 2 } }, 0), D({ CB1: { dx: 1, dy: 0 }, DL1: { dx: -1, dy: -1 } }));
  assert.deepEqual(pos(play, 'WR1'), [3, 7]);
  assert.equal(play.result.type, 'incomplete');
  assert.match(play.result.text, /double covered by/);
});

test('defender on the exact spot intercepts, even with a receiver ½ square away', () => {
  const play = newPlay(E.createGame(), plans([1, 3, 7], [3, 15, 13]));
  run(play, O({ WR1: { dx: 1, dy: 1 } }, 0), D({ CB1: { dx: 2, dy: 0 } }));
  assert.deepEqual(pos(play, 'WR1'), [2, 6]);
  assert.equal(play.result.type, 'interception');
});

test('receiver and defender both ½ square away (nobody on the spot): incomplete', () => {
  const play = newPlay(E.createGame(), plans([1, 3, 7], [3, 15, 13]));
  run(play, O({ WR1: { dx: 1, dy: 1 } }, 0), D({ CB1: { dx: 1, dy: 1 } }));
  assert.equal(play.result.type, 'incomplete');
  assert.match(play.result.text, /contested by WR1 and CB1/);
});

test('only a receiver ½ square away: caught', () => {
  const play = newPlay(E.createGame(), plans([1, 3, 7], [3, 15, 13]));
  place(play, 'CB1', 1, 13);
  run(play, O({ WR1: { dx: 1, dy: 1 } }, 0), D());
  assert.equal(play.ball.carrier, 'WR1');
  assert.equal(play.over, false);
});

test('passes can go to a square just off the sideline and be caught on the edge', () => {
  assert.equal(E.validatePassPlans(plans([1, -1, 9], [2, 17, 11])), null);
  assert.match(E.validatePassPlans(plans([1, -3, 9], [2, 17, 11])), /target/);
  assert.match(E.validatePassPlans(plans([1, 1, 17], [2, 17, 11])), /target/);
  assert.equal(E.squareName(-1, 9), 'left sideline 5');
  const play = newPlay(E.createGame(), plans([1, -1, 7], [3, 17, 13]));
  run(play, O({ WR1: { dx: -1, dy: 1 } }, 0), D());   // WR1 to the edge at (0, 6)
  assert.equal(play.ball.carrier, 'WR1');
  assert.deepEqual(pos(play, 'WR1'), [0, 6]);
});

test('nobody near the ball: incomplete', () => {
  const play = newPlay(E.createGame(), plans([1, 15, 15], [3, 15, 13]));
  run(play, O({}, 0), D());
  assert.equal(play.result.type, 'incomplete');
  assert.equal(play.result.gain, 0);
});

test('defender next to QB sacks him; a QB who throws that step is already rid of it', () => {
  let play = newPlay();
  place(play, 'DL2', 8, 3);
  run(play, O(), D({ DL2: { dx: 0, dy: -1 } }));
  assert.equal(play.result.type, 'sack');
  assert.equal(play.result.gain, 1 - 6);

  play = newPlay(E.createGame(), plans([1, 15, 15], [3, 15, 13]));
  place(play, 'DL2', 8, 3);
  run(play, O({ QB: { dx: -2, dy: 0 } }, 0), D({ DL2: { dx: 0, dy: -1 } }));
  assert.equal(play.result.type, 'incomplete');
  assert.equal(play.log[0].events[0], 'QB throws Plan A to h8. It lands at the end of this step.');
});

test('the throw goes from where the QB stood at the start of the step', () => {
  const play = newPlay(E.createGame(), plans([1, 15, 15], [3, 15, 13]));
  const r = run(play, O({ QB: { dx: -2, dy: 0 } }, 0), D());
  const thrown = r.frames.find((f) => f.ball.state === 'air').ball;
  assert.equal(thrown.fromX, 7);
  assert.deepEqual(pos(play, 'QB'), [5, 1]);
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

test('a ball carrier who runs into a defender is tackled at the point of contact', () => {
  const play = newPlay(E.createGame(), plans([1, 3, 7], [3, 15, 13]));
  place(play, 'CB1', 3, 11);
  run(play, O({ WR1: { dx: 2, dy: 2 } }, 0), D());          // caught on b4 (3, 7)
  assert.equal(play.ball.carrier, 'WR1');
  // CB1 stands right in the path of WR1's 1-unit move (at its midpoint).
  place(play, 'CB1', 3, 8);
  run(play, O({ WR1: { dx: 0, dy: 2 } }), D());
  assert.equal(play.result.type, 'tackle');
  assert.equal(play.result.gain, 8 - 6);                     // where CB1 stands, not where WR1 was
  assert.deepEqual(pos(play, 'WR1'), [3, 7]);
  assert.match(play.result.text, /ran into CB1/);

  // A defender on the destination square: tackled there.
  const p2 = newPlay(E.createGame(), plans([1, 3, 7], [3, 15, 13]));
  place(p2, 'CB1', 3, 13);
  run(p2, O({ WR1: { dx: 2, dy: 2 } }, 0), D());
  place(p2, 'CB1', 3, 9);
  run(p2, O({ WR1: { dx: 0, dy: 2 } }), D());
  assert.equal(p2.result.type, 'tackle');
  assert.equal(p2.result.gain, 9 - 6);
});

test('a QB who runs into a defender behind the line is sacked there; teammates just block', () => {
  let play = newPlay();
  place(play, 'DL2', 7, 3);
  run(play, O({ QB: { dx: 0, dy: 2 } }), D());
  assert.equal(play.result.type, 'sack');
  assert.equal(play.result.gain, 3 - 6);
  play = newPlay();
  place(play, 'QB', 7, 3);
  run(play, O({ QB: { dx: 0, dy: 2 } }), D());              // into his own center: just blocked
  assert.equal(play.over, false);
  assert.deepEqual(pos(play, 'QB'), [7, 3]);
});

test('QB tackled on the line of scrimmage is a tackle for no gain, not a sack', () => {
  const play = newPlay();
  place(play, 'QB', 11, 5);
  run(play, O({ QB: { dx: 0, dy: 1 } }), D({ DL3: { dx: 1, dy: 0 } }));
  assert.equal(play.result.type, 'tackle');
  assert.equal(play.result.gain, 0);
});

test('QB on or past the line of scrimmage cannot throw forward', () => {
  const play = newPlay(E.createGame(), plans([1, 15, 15], [1, 1, 1]));
  place(play, 'QB', 13, 7);
  assert.deepEqual(E.throwOptions(play).map((t) => t.index), [1]);  // only the backward one
  assert.throws(() => run(play, O({}, 0), D()), /cannot be thrown/);
  run(play, O({}, 1), D());
  assert.equal(play.result.type, 'incomplete');
});

test('cannot throw a plan on the wrong step', () => {
  const play = newPlay(E.createGame(), plans([1, 15, 15], [3, 15, 13]));
  assert.throws(() => run(play, O({}, 1), D()), /cannot be thrown/);
});

test('carrier reaching the line to gain ends the play with a first down', () => {
  const game = E.createGame();
  const play = newPlay(game, plans([1, 15, 13], [3, 15, 13]));
  place(play, 'WR2', 15, 11);
  place(play, 'CB2', 1, 15);
  run(play, O({ WR2: { dx: 0, dy: 2 } }, 0), D());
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
    assert.equal(play.result.type, 'incomplete');
    E.applyResult(game, play);
  }
  assert.equal(game.over, true);
  assert.equal(game.winner, 'D');
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);

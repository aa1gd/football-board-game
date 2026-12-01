// Run with: node tests/ai.test.js [games]
// Plays computer-vs-computer games and checks every AI decision is legal.
'use strict';
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const AI = require('../js/ai.js');

const GAMES = +process.argv[2] || 40;
const stats = { O: 0, D: 0, plays: 0, steps: 0, maxSteps: 0, types: {}, gains: [] };

function playGame() {
  const game = E.createGame();
  while (!game.over) {
    const off = AI.offenseSetup(game);
    assert.equal(E.validateOffense(off), null);
    assert.ok(off.some((p) => p.role === "QB"));
    const def = AI.defenseSetup(game, off);
    assert.equal(E.validateDefense(def), null);
    const plans = AI.passPlans(game, off, def);
    assert.equal(E.validatePassPlans(plans), null);
    const play = E.createPlay(game, off, def, plans);
    // Defense must not depend on the hidden passing plans.
    const hidden = play.passPlans;
    let steps = 0;
    while (!play.over) {
      const o = AI.orders(play, 'O');
      play.passPlans = [];
      const d = AI.orders(play, 'D');
      play.passPlans = hidden;
      assert.equal(E.validateOrders(play, 'O', o), null);
      assert.equal(E.validateOrders(play, 'D', d), null);
      E.resolveStep(play, o, d);
      if (play.awaitingThrow) {
        const t = AI.throwDecision(play);
        assert.ok(t === null || E.throwOptions(play).some((x) => x.index === t), 'illegal throw choice');
        E.resolveThrow(play, t);
      }
      steps++;
      assert.ok(steps < 60, 'play never ended');
    }
    stats.plays++;
    stats.steps += steps;
    stats.maxSteps = Math.max(stats.maxSteps, steps);
    stats.types[play.result.type] = (stats.types[play.result.type] || 0) + 1;
    if (play.result.gain != null) stats.gains.push(play.result.gain);
    E.applyResult(game, play);
  }
  stats[game.winner]++;
}

for (let i = 0; i < GAMES; i++) playGame();

const avg = (a) => (a.reduce((s, x) => s + x, 0) / a.length).toFixed(2);
console.log(`${GAMES} games: offense won ${stats.O}, defense won ${stats.D}`);
console.log(`${stats.plays} plays, avg ${(stats.steps / stats.plays).toFixed(1)} steps/play (max ${stats.maxSteps}), avg gain ${avg(stats.gains)} yd`);
console.log('play results:', stats.types);

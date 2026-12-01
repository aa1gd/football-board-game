/*
 * Board Game Football — hot-seat browser UI.
 * All private input (passing plans, each team's step orders) is entered behind
 * a full-screen hand-off cover so the other player never sees it.
 */
(function () {
  'use strict';

  const E = window.Engine;
  const H = 32;                 // pixels per half-unit
  const M = 36;                 // margin around the board
  const MX = M + 2 * H;         // wider side margins: room for the off-board sideline squares
  const VB = E.SIZE * H + 2 * M;
  const VBW = E.SIZE * H + 2 * MX;
  const px = (x) => MX + x * H;
  const py = (y) => M + (E.SIZE - y) * H;
  const R = 13;                 // piece radius

  const TEAM = { O: 'Offense', D: 'Defense' };
  const other = (t) => (t === 'O' ? 'D' : 'O');
  const ROLE_ORDER = ['DL', 'OL', 'WR', 'CB', 'S', 'QB'];
  const byRole = (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.id.localeCompare(b.id);
  const ARROWS = { '0,1': '↑', '1,1': '↗', '1,0': '→', '1,-1': '↘', '0,-1': '↓', '-1,-1': '↙', '-1,0': '←', '-1,1': '↖' };
  const FRAME_MS = 800;

  const $ = (s) => document.querySelector(s);
  const svg = $('#board');
  const layers = {
    field: $('#layer-field'), under: $('#layer-under'), pieces: $('#layer-pieces'),
    ball: $('#layer-ball'), over: $('#layer-over'),
  };
  svg.setAttribute('viewBox', `0 0 ${VBW} ${VB}`);

  /* ---------------------------------------------------------------- state */

  const S = {};

  /**
   * mode: 'hotseat' (two humans pass the laptop), 'vsai' (one human vs the
   * computer) or 'spectate' (computer vs computer).
   * ai:   which teams the computer controls, e.g. { O: false, D: true }.
   */
  function newGame(mode = S.mode, ai = S.ai) {
    clearTimeout(S.timer);
    clearTimeout(S.autoTimer);
    Object.assign(S, {
      mode,
      ai: { ...ai },
      autoplay: S.autoplay || false,
      autoTimer: null,
      thinking: null,
      game: E.createGame(),
      screen: null,
      handoff: null,
      offSetup: E.defaultOffense(),
      defSetup: E.defaultDefense(),
      passPlans: [{ step: 2, x: null, y: null }, { step: 3, x: null, y: null }],
      picking: null,
      play: null,
      orders: { O: null, D: null },
      planTeam: null,
      draft: null,
      selected: null,
      error: null,
      resolve: null,
      lastPlanner: 'O',
      summary: null,
      throwNote: null,
      timer: null,
    });
    beginPlay(true);
  }

  function showMenu() {
    clearTimeout(S.timer);
    clearTimeout(S.autoTimer);
    S.screen = 'menu';
    render();
  }

  const copy = (list) => list.map((p) => ({ ...p }));
  const moveText = (m) => {
    if (!m || (!m.dx && !m.dy)) return 'stays';
    const dist = Math.max(Math.abs(m.dx), Math.abs(m.dy)) === 2 ? '1 square' : '½ square';
    return `${ARROWS[Math.sign(m.dx) + ',' + Math.sign(m.dy)]} ${dist}`;
  };
  const sq = (x, y) => (x == null ? '—' : E.squareName(x, y));
  const downText = (down, toGo) => `${E.ordinal(down)} & ${toGo}`;
  const isAI = (t) => !!(S.ai && S.ai[t]);
  const hotseat = () => S.mode === 'hotseat';
  const spectating = () => S.mode === 'spectate';
  /** Name for a team as shown to the user, e.g. "Computer (Defense)". */
  const who = (t) => (isAI(t) && !spectating() ? `the computer (${TEAM[t]})` : TEAM[t]);

  /* ---------------------------------------------------------------- flow */

  function goHandoff(team, text, then, secret = true) {
    S.screen = 'handoff';
    S.handoff = { team, text, then, secret };
    S.selected = null;
    S.error = null;
    render();
  }

  /** Give control to a human team: behind a hand-off cover only in hot-seat mode. */
  function goTo(team, text, then, secret = true) {
    if (hotseat()) return goHandoff(team, text, then, secret);
    S.handoff = { then };
    S.selected = null;
    acceptHandoff();
  }

  function acceptHandoff() {
    const t = S.handoff.then;
    S.handoff = null;
    if (t.screen === 'plan') startPlanning(t.team);
    else S.screen = t.screen;
    render();
  }

  /** Run computer work after letting the "thinking" indicator paint. */
  function think(label, fn) {
    S.thinking = label;
    render();
    setTimeout(() => {
      S.thinking = null;
      fn();
    }, 40);
  }

  function beginPlay(first = false) {
    S.play = null;
    S.summary = null;
    S.resolve = null;
    S.orders = { O: null, D: null };
    S.screen = null;   // blank board until the next setup screen is ready
    if (isAI('O')) {
      return think('Computer is choosing a formation…', () => {
        S.offSetup = AI.offenseSetup(S.game);
        toDefSetup();
      });
    }
    const text = first ? 'New game! The offense sets its formation first.'
      : `${downText(S.game.down, S.game.toGo)}. Offense, set your formation.`;
    goTo('O', text, { screen: 'off-setup' }, false);
  }

  function toDefSetup() {
    if (isAI('D')) {
      S.defSetup = AI.defenseSetup(S.game, copy(S.offSetup));
      return toPassPlans();
    }
    goTo('D', 'Defense: look at the offense’s formation and set up your defenders.', { screen: 'def-setup' }, false);
  }

  function toPassPlans() {
    if (isAI('O')) {
      return think('Computer is drawing up passing plans…', () => {
        S.passPlans = AI.passPlans(S.game, copy(S.offSetup), copy(S.defSetup));
        startPlay();
      });
    }
    goTo('O', 'Offense: secretly choose your passing plans.', { screen: 'off-passplan' });
  }

  function startPlay() {
    S.play = E.createPlay(S.game, copy(S.offSetup), copy(S.defSetup), copy(S.passPlans));
    S.picking = null;
    S.lastPlanner = 'O';
    if (spectating()) {
      S.screen = 'spec-pre';
      return render();
    }
    toPlan('O', true); // the offense is already holding the laptop
  }

  /** Ask `team` for its orders for the current step. */
  function toPlan(team, direct = false) {
    if (isAI(team)) {
      return think('Computer is planning its moves…', () => {
        S.orders[team] = AI.orders(S.play, team);
        afterOrders(team);
      });
    }
    if (direct) {
      startPlanning(team);
      return render();
    }
    const o = other(team);
    const text = S.orders[o]
      ? `Step ${S.play.step}: ${TEAM[team]}, plan your moves. ${TEAM[o]} has locked in.`
      : `Step ${S.play.step}: ${TEAM[team]} plans first this time.`;
    goTo(team, text, { screen: 'plan', team });
  }

  function afterOrders(team) {
    S.lastPlanner = team;
    if (!S.orders[other(team)]) toPlan(other(team));
    else runResolve();
  }

  function startPlanning(team) {
    S.screen = 'plan';
    S.planTeam = team;
    S.draft = { moves: {} };
    S.selected = null;
    S.error = null;
  }

  function submitOrders() {
    const team = S.planTeam;
    const err = E.validateOrders(S.play, team, S.draft);
    if (err) { S.error = err; return render(); }
    S.orders[team] = S.draft;
    S.draft = null;
    S.selected = null;
    S.screen = 'waiting';   // read-only board while the other side plans
    afterOrders(team);
  }

  /** Spectator mode: both computers plan, then the step is revealed. */
  function spectatorStep() {
    think('Computers are planning…', () => {
      S.orders.O = AI.orders(S.play, 'O');
      S.orders.D = AI.orders(S.play, 'D');
      runResolve();
    });
  }

  function runResolve() {
    const res = E.resolveStep(S.play, S.orders.O, S.orders.D);
    S.throwNote = null;
    // A computer QB makes its end-of-step throw decision right away, and the
    // throw is shown as the last part of the step.
    if (S.play.awaitingThrow && isAI('O')) {
      const idx = AI.throwDecision(S.play);
      const t = E.resolveThrow(S.play, idx);
      res.frames.push(...t.frames.slice(1));
      noteThrow(idx);
      // Only spectators learn that the QB passed up a throw.
      if (idx == null && !spectating()) res.events = res.events.filter((e) => !t.events.includes(e));
    }
    S.orders = { O: null, D: null };
    S.selected = null;
    S.handoff = null;
    S.resolve = { ...res, idx: 0, done: false };
    S.screen = 'resolve';
    playAnimation();
  }

  function playAnimation() {
    clearTimeout(S.timer);
    const r = S.resolve;
    r.idx = 0;
    r.done = r.frames.length <= 1;
    svg.classList.remove('animating');
    render();
    void svg.getBoundingClientRect(); // commit start positions before enabling transitions
    svg.classList.add('animating');
    scheduleFrame();
  }

  function scheduleFrame() {
    S.timer = setTimeout(() => {
      const r = S.resolve;
      if (S.screen !== 'resolve' || r.done) return;
      r.idx += 1;
      if (r.idx >= r.frames.length - 1) r.done = true;
      render();
      if (!r.done) scheduleFrame();
    }, FRAME_MS);
  }

  function continueAfterResolve() {
    clearTimeout(S.timer);
    if (S.play.over) {
      if (!S.summary) S.summary = E.applyResult(S.game, S.play);
      S.screen = S.game.over ? 'game-over' : 'play-summary';
      return render();
    }
    if (spectating()) return spectatorStep();
    const qbHasBall = S.play.ball.state === 'held' && S.play.ball.carrier === 'QB';
    // While the QB holds the ball, the offense always takes the laptop next
    // (with the same message), so the defense can't tell when a throw was possible.
    const text = `End of step ${S.resolve.step}: Offense — your QB’s call, then plan step ${S.resolve.step + 1}.`;
    if (S.play.awaitingThrow) return goTo('O', text, { screen: 'throw' });
    if (qbHasBall && hotseat()) return goTo('O', text, { screen: 'plan', team: 'O' });
    toPlan(S.lastPlanner);
  }

  function noteThrow(idx) {
    const pl = idx == null ? null : S.play.passPlans[idx];
    S.throwNote = { step: S.play.step - 1, plan: pl };
  }

  /** The human offense's end-of-step decision; then it plans the next step. */
  function qbDecides(idx) {
    E.resolveThrow(S.play, idx);
    noteThrow(idx);
    S.lastPlanner = 'O';
    toPlan('O', true);
  }

  function nextPlay() {
    beginPlay(false);
  }

  /** Spectator auto-play: advance on a timer once each screen has settled. */
  function maybeAutoAdvance() {
    clearTimeout(S.autoTimer);
    S.autoTimer = null;
    if (!spectating() || !S.autoplay || S.thinking) return;
    let action = null;
    let delay = 1300;
    if (S.screen === 'spec-pre') action = spectatorStep;
    else if (S.screen === 'resolve' && S.resolve.done) action = continueAfterResolve;
    else if (S.screen === 'play-summary') { action = nextPlay; delay = 3000; }
    if (action) S.autoTimer = setTimeout(() => { S.autoTimer = null; action(); }, delay);
  }

  /* ---------------------------------------------------------------- input */

  svg.addEventListener('click', (e) => {
    if (S.thinking) return;
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const d = t.dataset;
    if (d.act === 'piece') onPieceClick(d.id);
    else if (d.act === 'cell') onCellClick(+d.x, +d.y);
    else if (d.act === 'dest') onDestClick(+d.dx, +d.dy);
  });

  function onPieceClick(id) {
    S.error = null;
    if (S.screen === 'off-setup' && S.offSetup.some((p) => p.id === id)) {
      S.selected = S.selected === id ? null : id;
    } else if (S.screen === 'def-setup' && S.defSetup.some((p) => p.id === id)) {
      S.selected = S.selected === id ? null : id;
    } else if (S.screen === 'plan') {
      const p = E.getPlayer(S.play, id);
      if (!p || p.team !== S.planTeam) return;
      if (S.selected === id) {
        delete S.draft.moves[id];  // clicking the selected player again = stay put
        S.selected = null;
      } else {
        S.selected = id;
      }
    } else {
      return;
    }
    render();
  }

  function onCellClick(x, y) {
    S.error = null;
    if (S.screen === 'off-setup' || S.screen === 'def-setup') {
      const list = S.screen === 'off-setup' ? S.offSetup : S.defSetup;
      const p = list.find((q) => q.id === S.selected);
      if (!p) { S.error = 'Click one of your players first.'; return render(); }
      if (list.some((q) => q.x === x && q.y === y)) return;
      if (S.screen === 'off-setup' && !offSetupCells().some((c) => c.x === x && c.y === y)) return;
      p.x = x; p.y = y;
      if (S.screen === 'off-setup') snapQB();
      S.selected = null;
    } else if (S.screen === 'off-passplan' && S.picking != null) {
      S.passPlans[S.picking].x = x;
      S.passPlans[S.picking].y = y;
      S.picking = null;
    } else {
      return;
    }
    render();
  }

  function onDestClick(dx, dy) {
    if (S.screen !== 'plan' || !S.selected) return;
    const me = E.getPlayer(S.play, S.selected);
    const tx = me.x + dx, ty = me.y + dy;
    const clash = Object.entries(S.draft.moves).find(([id, m]) => {
      if (id === me.id || (!m.dx && !m.dy)) return false;
      const p = E.getPlayer(S.play, id);
      return p.x + m.dx === tx && p.y + m.dy === ty;
    });
    if (clash) {
      S.error = `${clash[0]} is already headed there.`;
      return render();
    }
    S.error = null;
    S.draft.moves[me.id] = { dx, dy };
    // Auto-advance to the next player in the list.
    const mine = movablePlayers(S.planTeam);
    const i = mine.findIndex((p) => p.id === me.id);
    S.selected = i >= 0 && i < mine.length - 1 ? mine[i + 1].id : null;
    render();
  }

  const movablePlayers = (team) =>
    S.play.players.filter((p) => p.team === team).sort(byRole);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (S.selected || S.picking != null)) {
      S.selected = null;
      S.picking = null;
      render();
    }
  });

  $('#panel').addEventListener('click', (e) => {
    const b = e.target.closest('[data-action]');
    if (!b || b.disabled || S.thinking) return;
    const a = b.dataset.action;
    S.error = null;
    switch (a) {
      case 'reset-off': S.offSetup = E.defaultOffense(); S.selected = null; break;
      case 'reset-def': S.defSetup = E.defaultDefense(); S.selected = null; break;
      case 'done-off-setup': {
        const err = E.validateOffense(S.offSetup);
        if (err) { S.error = err; break; }
        return toDefSetup();
      }
      case 'done-def-setup': {
        const err = E.validateDefense(S.defSetup);
        if (err) { S.error = err; break; }
        return toPassPlans();
      }
      case 'pick-target': S.picking = +b.dataset.i; break;
      case 'cancel-pick': S.picking = null; break;
      case 'done-passplan': {
        const err = E.validatePassPlans(S.passPlans);
        if (err) { S.error = err; break; }
        return startPlay();
      }
      case 'select-player': S.selected = S.selected === b.dataset.id ? null : b.dataset.id; break;
      case 'clear-moves': S.draft.moves = {}; S.selected = null; break;
      case 'submit-orders': return submitOrders();
      case 'qb-throw': return qbDecides(b.dataset.i === '' ? null : +b.dataset.i);
      case 'replay': return playAnimation();
      case 'skip': clearTimeout(S.timer); S.resolve.idx = S.resolve.frames.length - 1; S.resolve.done = true; break;
      case 'continue': return continueAfterResolve();
      case 'spec-start': return spectatorStep();
      case 'menu': return showMenu();
      case 'next-play': return nextPlay();
      case 'new-game': return newGame();
      default: return;
    }
    render();
  });

  $('#panel').addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'autoplay') S.autoplay = t.checked;
    else if (t.name === 'plan-step') S.passPlans[+t.dataset.i].step = +t.value;
    else return;
    render();
  });

  $('#cover').addEventListener('click', (e) => {
    const b = e.target.closest('[data-action]');
    if (!b) return;
    if (b.dataset.action === 'accept-handoff') acceptHandoff();
    else if (b.dataset.action === 'start') {
      const mode = b.dataset.mode;
      const human = b.dataset.human;   // team the human plays in 'vsai'
      const ai = mode === 'spectate' ? { O: true, D: true }
        : mode === 'vsai' ? { O: human !== 'O', D: human !== 'D' }
        : { O: false, D: false };
      newGame(mode, ai);
    }
  });

  $('#menu-btn').addEventListener('click', () => {
    const inProgress = S.game && !S.game.over && S.screen !== 'menu' && (S.play || S.game.history.length);
    if (!inProgress || window.confirm('Leave this game and return to the menu?')) showMenu();
  });

  /* ---------------------------------------------------------------- render */

  function render() {
    renderScoreboard();
    const cover = $('#cover');
    const app = $('#app');
    const toast = $('#toast');
    toast.hidden = !S.thinking;
    toast.textContent = S.thinking || '';
    if (S.screen === 'handoff' || S.screen === 'menu') {
      if (S.screen === 'menu') renderMenu(); else renderCover();
      app.classList.add('hidden');
      return;
    }
    cover.hidden = true;
    cover.innerHTML = '';
    app.classList.remove('hidden');
    if (S.screen !== 'resolve') svg.classList.remove('animating');
    renderBoard(boardView());
    renderPanel();
    maybeAutoAdvance();
  }

  function renderMenu() {
    const c = $('#cover');
    c.className = 'cover menu';
    c.hidden = false;
    c.innerHTML = `
      <div class="cover-card menu-card">
        <div class="cover-kicker">Board Game Football</div>
        <div class="cover-team">Kickoff</div>
        <p>Gain 10 yards in 4 downs — or stop them.</p>
        <div class="menu-options">
          <div class="menu-option">
            <h3>Two players</h3>
            <p>Pass the laptop back and forth. Plans stay hidden behind hand-off screens.</p>
            <button class="primary" data-action="start" data-mode="hotseat">Play hot-seat</button>
          </div>
          <div class="menu-option">
            <h3>Play the computer</h3>
            <p>Choose your side.</p>
            <div class="btn-row center">
              <button class="primary team-O" data-action="start" data-mode="vsai" data-human="O">I’ll play Offense</button>
              <button class="primary team-D" data-action="start" data-mode="vsai" data-human="D">I’ll play Defense</button>
            </div>
          </div>
          <div class="menu-option">
            <h3>Watch</h3>
            <p>Computer vs computer. Step through each play, or let it run.</p>
            <button data-action="start" data-mode="spectate">Spectate</button>
          </div>
        </div>
      </div>`;
  }

  function renderCover() {
    const h = S.handoff;
    const c = $('#cover');
    c.className = 'cover team-' + h.team;
    c.hidden = false;
    c.innerHTML = `
      <div class="cover-card">
        <div class="cover-kicker">Pass the laptop to</div>
        <div class="cover-team">${TEAM[h.team].toUpperCase()}</div>
        <p>${h.text}</p>
        ${h.secret ? `<p class="peek">${TEAM[other(h.team)]}: no peeking!</p>` : ''}
        <button class="primary team-${h.team}" data-action="accept-handoff">I’m ${TEAM[h.team]} — show my screen</button>
      </div>`;
    c.querySelector('button').focus();
  }

  function renderScoreboard() {
    const g = S.game;
    if (!g || S.screen === 'menu') { $('#scoreboard').innerHTML = ''; return; }
    const cells = [];
    const modeText = S.mode === 'hotseat' ? 'Hot-seat'
      : S.mode === 'spectate' ? 'Spectating'
      : `You: ${TEAM[isAI('O') ? 'D' : 'O']}`;
    cells.push(['Mode', modeText]);
    if (g.over) {
      cells.push(['Result', g.winner === 'O' ? 'Offense wins' : 'Defense wins']);
    } else {
      const p = S.play;   // while a play is on screen, show its down & distance
      const down = p ? p.down : g.down;
      const toGo = p ? p.toGo : g.toGo;
      cells.push(['Down', downText(down, toGo)]);
    }
    cells.push(['Gained', `${g.gained} / ${E.FIRST_DOWN} yd`]);
    cells.push(['Play', String(S.summary ? S.summary.play : g.playNumber)]);
    if (S.play) {
      const step = S.screen === 'resolve' ? S.resolve.step : (S.play.over ? S.play.step - 1 : S.play.step);
      cells.push(['Step', String(step)]);
      cells.push(['Ball', ballStatus(S.screen === 'resolve' ? S.resolve.frames[S.resolve.idx].ball : S.play.ball)]);
    }
    $('#scoreboard').innerHTML = cells
      .map(([l, v]) => `<div class="cell"><span class="lbl">${l}</span><span class="val">${v}</span></div>`)
      .join('');
  }

  function ballStatus(b) {
    if (!b) return '—';
    if (b.state === 'held') return b.carrier === 'QB' ? 'QB' : b.carrier;
    if (b.state === 'air') return `In air → ${sq(b.x, b.y)}`;
    return 'Dead';
  }

  /* ----- board view model ----- */

  function setupOffense() {
    return S.offSetup.map((p) => ({ ...p, team: 'O' }));
  }

  /** Keep the QB lined up behind the center after a lineman moves. */
  function snapQB() {
    const qb = S.offSetup.find((p) => p.role === 'QB');
    if (qb) Object.assign(qb, E.qbSpot(S.offSetup));
  }

  /** Squares the selected offensive player may be placed on during setup. */
  function offSetupCells() {
    const sel = S.offSetup.find((p) => p.id === S.selected);
    if (sel && sel.role === 'QB') {
      const cx = E.qbSpot(S.offSetup).x;
      return E.QB_ROWS.filter((y) => y !== sel.y).map((y) => ({ x: cx, y }));
    }
    return allCells((x, y) => y === E.OFF_ROW && !S.offSetup.some((p) => p.role !== 'QB' && p.x === x));
  }

  function allCells(filter) {
    const out = [];
    for (let y = 1; y < E.SIZE; y += 2) for (let x = 1; x < E.SIZE; x += 2) if (!filter || filter(x, y)) out.push({ x, y });
    return out;
  }

  function sidelineCells() {
    const out = [];
    for (let y = 1; y < E.SIZE; y += 2) out.push({ x: -1, y }, { x: E.SIZE + 1, y });
    return out;
  }

  function boardView() {
    const v = {
      players: [], ball: null, allowed: [], targets: [], arrows: [], dests: [], pick: false,
      blocked: [], clickable: null, planned: new Set(), label: S.thinking || '', ltg: E.LOS + S.game.toGo,
    };
    const play = S.play;
    switch (S.screen) {
      case 'off-setup':
        v.players = setupOffense();
        v.ball = { state: 'held', carrier: 'QB' };
        v.allowed = offSetupCells();
        v.clickable = 'O';
        v.label = S.selected ? `Move ${S.selected}: click a highlighted square` : 'Offense: set your formation';
        break;
      case 'def-setup':
        v.players = [...setupOffense(), ...S.defSetup.map((p) => ({ ...p, team: 'D' }))];
        v.ball = { state: 'held', carrier: 'QB' };
        v.allowed = allCells((x, y) => y >= E.MIN_DEF_ROW && !S.defSetup.some((p) => p.x === x && p.y === y));
        v.clickable = 'D';
        v.label = S.selected ? `Move ${S.selected}: click a highlighted square` : 'Defense: set your formation';
        break;
      case 'off-passplan':
        v.players = [...setupOffense(), ...S.defSetup.map((p) => ({ ...p, team: 'D' }))];
        v.ball = { state: 'held', carrier: 'QB' };
        v.targets = S.passPlans.map((p, i) => ({ ...p, label: 'AB'[i], cls: S.picking === i ? 'pending' : '' }));
        v.pick = S.picking != null;
        v.label = v.pick ? `Click the target square for Plan ${'AB'[S.picking]}` : 'Offense: secret passing plans';
        break;
      case 'plan': {
        v.players = play.players;
        v.ball = play.ball;
        v.ltg = play.lineToGain;
        v.clickable = S.planTeam;
        if (S.planTeam === 'O' && play.ball.state === 'held' && play.ball.carrier === 'QB') {
          v.targets = play.passPlans.map((p) => ({ ...p, cls: p.step < play.step ? 'expired' : '' }));
        }
        for (const [id, m] of Object.entries(S.draft.moves)) {
          if (!m.dx && !m.dy) continue;
          const p = E.getPlayer(play, id);
          v.arrows.push({ x1: p.x, y1: p.y, x2: p.x + m.dx, y2: p.y + m.dy, cls: 'team-' + S.planTeam });
          v.planned.add(id);
        }
        if (S.selected) {
          const chosen = S.draft.moves[S.selected];
          v.dests = E.legalDestinations(play, S.selected).map((d) => ({
            ...d, chosen: chosen && chosen.dx === d.dx && chosen.dy === d.dy,
          }));
        }
        v.label = `Step ${play.step} · ${TEAM[S.planTeam]} planning`;
        break;
      }
      case 'resolve': {
        const r = S.resolve;
        const f = r.frames[r.idx];
        v.players = f.positions;
        v.ball = f.ball;
        v.ltg = play.lineToGain;
        v.label = f.label;
        if (r.done) v.blocked = r.blocked;
        if (canSeePlans() && f.ball.state === 'held' && f.ball.carrier === 'QB') {
          v.targets = play.passPlans.map((p) => ({ ...p, cls: p.step < r.step ? 'expired' : '' }));
        }
        break;
      }
      case 'throw': {
        v.players = play.players;
        v.ball = play.ball;
        v.ltg = play.lineToGain;
        const opts = E.throwOptions(play);
        const qb = E.getPlayer(play, 'QB');
        v.targets = play.passPlans.map((p, i) => ({ ...p, cls: opts.some((o) => o.index === i) ? '' : 'expired' }));
        for (const o of opts) v.arrows.push({ x1: qb.x, y1: qb.y, x2: o.x, y2: o.y, cls: 'team-O' });
        v.label = `End of step ${play.step} · QB: throw or keep it?`;
        break;
      }
      case 'waiting':
        v.players = play.players;
        v.ball = play.ball;
        v.ltg = play.lineToGain;
        break;
      case 'spec-pre':
        v.players = play.players;
        v.ball = play.ball;
        v.ltg = play.lineToGain;
        v.targets = play.passPlans.map((p) => ({ ...p, cls: '' }));
        v.label = 'Formations set — offense’s secret plans shown';
        break;
      case 'play-summary':
      case 'game-over':
        v.players = play.players;
        v.ball = play.ball;
        v.ltg = play.lineToGain;
        v.targets = play.passPlans.map((p, i) => ({ ...p, cls: wasThrown(i) ? 'thrown' : 'expired' }));
        v.label = S.game.over ? (S.game.winner === 'O' ? 'Offense wins!' : 'Defense wins!') : 'Play over — plans revealed';
        break;
    }
    return v;
  }

  /** Spectators, and a human offense playing the computer, may see the passing plans mid-play. */
  const canSeePlans = () => spectating() || (S.mode === 'vsai' && !isAI('O'));

  function wasThrown(i) {
    return S.play.log.some((l) => l.events.some((e) => e.startsWith(`QB throws Plan ${'AB'[i]}`)));
  }

  /* ----- board drawing ----- */

  function renderBoard(v) {
    $('#frame-label').textContent = v.label;

    // Field
    let f = '';
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        f += `<rect class="${(r + c) % 2 ? 'sq-b' : 'sq-a'}" x="${px(2 * c)}" y="${py(2 * r + 2)}" width="${2 * H}" height="${2 * H}"/>`;
      }
    }
    // Imaginary squares just off each sideline (passes can be caught there from the edge).
    for (const c of sidelineCells()) {
      f += `<rect class="sideline-sq" x="${px(c.x - 1) + 2}" y="${py(c.y + 1) + 2}" width="${2 * H - 4}" height="${2 * H - 4}" rx="4"/>`;
    }
    for (let i = 0; i < 8; i++) {
      f += `<text class="coord" x="${px(2 * i + 1)}" y="${py(0) + 22}" text-anchor="middle">${E.FILES[i]}</text>`;
      f += `<text class="coord" x="${px(-2) - 14}" y="${py(2 * i + 1) + 4}" text-anchor="middle">${i + 1}</text>`;
    }
    for (let x = 0; x <= E.SIZE; x++) {
      for (let y = 0; y <= E.SIZE; y++) f += `<circle class="lattice" cx="${px(x)}" cy="${py(y)}" r="1.6"/>`;
    }
    // Yard markers on the right, relative to the line of scrimmage
    for (let y = 0; y <= E.SIZE; y += 2) {
      if (y === E.LOS || y === v.ltg) continue;
      const d = y - E.LOS;
      f += `<text class="coord" x="${px(E.SIZE + 2) + 6}" y="${py(y) + 4}" style="font-size:10px;font-weight:500">${d > 0 ? '+' : ''}${d}</text>`;
    }
    f += `<line class="line-los" x1="${px(0)}" x2="${px(E.SIZE)}" y1="${py(E.LOS)}" y2="${py(E.LOS)}"/>`;
    f += `<text class="line-label los" x="${px(E.SIZE + 2) + 5}" y="${py(E.LOS) + 4}">LOS</text>`;
    if (v.ltg <= E.SIZE) {
      f += `<line class="line-ltg" x1="${px(0)}" x2="${px(E.SIZE)}" y1="${py(v.ltg)}" y2="${py(v.ltg)}"/>`;
      f += `<text class="line-label ltg" x="${px(E.SIZE + 2) + 5}" y="${py(v.ltg) + 4}">GAIN</text>`;
    } else {
      f += `<text class="line-label ltg" x="${VBW / 2}" y="${M - 12}" text-anchor="middle">Line to gain is ${v.ltg - E.SIZE} yd beyond the top edge</text>`;
    }
    for (const c of v.allowed) {
      f += `<rect class="cell-allowed" data-act="cell" data-x="${c.x}" data-y="${c.y}" x="${px(c.x - 1) + 3}" y="${py(c.y + 1) + 3}" width="${2 * H - 6}" height="${2 * H - 6}" rx="6"/>`;
    }
    layers.field.innerHTML = f;

    // Under: pass targets and planned arrows
    let u = '';
    for (const t of v.targets) {
      if (t.x == null) continue;
      u += `<g class="target ${t.cls || ''}"><rect x="${px(t.x - 1) + 3}" y="${py(t.y + 1) + 3}" width="${2 * H - 6}" height="${2 * H - 6}" rx="4"/>` +
        `<text x="${px(t.x - 1) + 7}" y="${py(t.y + 1) + 16}">${t.label} · s${t.step}</text></g>`;
    }
    for (const a of v.arrows) u += arrowSVG(a.x1, a.y1, a.x2, a.y2, a.cls);
    for (const b of v.blocked) {
      u += arrowSVG(b.x, b.y, b.tx, b.ty, 'blocked');
      const cx = px(b.tx), cy = py(b.ty);
      u += `<path class="blocked-x" d="M${cx - 6},${cy - 6} L${cx + 6},${cy + 6} M${cx + 6},${cy - 6} L${cx - 6},${cy + 6}"/>`;
    }
    layers.under.innerHTML = u;

    syncPieces(v);

    // Ball (when not in someone's hands)
    let b = '';
    const ball = v.ball;
    if (ball && ball.state === 'air') {
      b += `<line class="ball-path" x1="${px(ball.fromX)}" y1="${py(ball.fromY)}" x2="${px(ball.x)}" y2="${py(ball.y)}"/>`;
      b += `<circle class="ball-ring" cx="${px(ball.x)}" cy="${py(ball.y)}" r="${H - 4}"/>`;
      b += footballSVG(px(ball.x), py(ball.y));
      b += `<text class="ball-text" x="${px(ball.x)}" y="${py(ball.y) + H + 2}" text-anchor="middle">lands end of step ${ball.landStep}</text>`;
    } else if (ball && ball.state === 'dead' && !ball.carrier) {
      b += footballSVG(px(ball.x), py(ball.y));
      if (S.play && S.play.result && S.play.result.type === 'incomplete') {
        const cx = px(ball.x), cy = py(ball.y);
        b += `<path class="dead-x" d="M${cx - 14},${cy - 14} L${cx + 14},${cy + 14} M${cx + 14},${cy - 14} L${cx - 14},${cy + 14}"/>`;
      }
    }
    layers.ball.innerHTML = b;

    // Over: destination dots and target picking
    let o = '';
    for (const d of v.dests) {
      const big = Math.max(Math.abs(d.dx), Math.abs(d.dy)) === 2;
      o += `<circle class="dest team-${S.planTeam}${d.occupied ? ' occupied' : ''}${d.chosen ? ' chosen' : ''}" data-act="dest" data-dx="${d.dx}" data-dy="${d.dy}" cx="${px(d.x)}" cy="${py(d.y)}" r="${big ? 9 : 6.5}"><title>${moveText(d)}${d.occupied ? ' (currently occupied — will be blocked unless it clears)' : ''}</title></circle>`;
    }
    if (v.pick) {
      for (const c of [...allCells(), ...sidelineCells()]) {
        o += `<rect class="cell-pick" data-act="cell" data-x="${c.x}" data-y="${c.y}" x="${px(c.x - 1)}" y="${py(c.y + 1)}" width="${2 * H}" height="${2 * H}"/>`;
      }
    }
    layers.over.innerHTML = o;
  }

  function footballSVG(cx, cy, scale = 1) {
    return `<g transform="translate(${cx},${cy}) rotate(-35) scale(${scale})"><ellipse class="ball" rx="9" ry="5.5"/><line class="ball-lace" x1="-3.5" y1="0" x2="3.5" y2="0"/></g>`;
  }

  function arrowSVG(x1, y1, x2, y2, cls) {
    const X1 = px(x1), Y1 = py(y1), X2 = px(x2), Y2 = py(y2);
    const len = Math.hypot(X2 - X1, Y2 - Y1);
    const ux = (X2 - X1) / len, uy = (Y2 - Y1) / len;
    const s = R + 1, e = 3;
    return `<line class="arrow ${cls}" x1="${X1 + ux * s}" y1="${Y1 + uy * s}" x2="${X2 - ux * e}" y2="${Y2 - uy * e}"/>`;
  }

  /** Pieces are kept as persistent elements so CSS transitions can animate moves. */
  function syncPieces(v) {
    const layer = layers.pieces;
    const seen = new Set();
    const ball = v.ball;
    const holder = ball && (ball.state === 'held' || ball.state === 'dead') ? ball.carrier : null;
    for (const p of v.players) {
      seen.add(p.id);
      let g = layer.querySelector(`[data-id="${p.id}"]`);
      if (!g) {
        g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.dataset.id = p.id;
        g.dataset.act = 'piece';
        g.innerHTML = `<circle class="ring" r="${R + 4}"/><circle class="body" r="${R}"/><text>${p.id}</text>` +
          `<g class="pball" style="display:none">${footballSVG(R - 1, -R + 1, 0.85)}</g>`;
        layer.appendChild(g);
      }
      const clickable = v.clickable === p.team && S.screen !== 'off-passplan';
      g.setAttribute('class', [
        'piece', 'team-' + p.team, 'role-' + p.role,
        clickable ? 'clickable' : '',
        S.selected === p.id ? 'selected' : '',
        v.planned.has(p.id) ? 'planned' : '',
        v.clickable && p.team !== v.clickable && S.screen !== 'plan' ? 'dim' : '',
      ].join(' '));
      g.style.transform = `translate(${px(p.x)}px, ${py(p.y)}px)`;
      g.querySelector('.pball').style.display = holder === p.id ? '' : 'none';
    }
    for (const g of [...layer.children]) if (!seen.has(g.dataset.id)) g.remove();
  }

  /* ----- side panel ----- */

  function renderPanel() {
    const panel = $('#panel');
    let h = '';
    switch (S.screen) {
      case 'off-setup': h = panelOffSetup(); break;
      case 'def-setup': h = panelDefSetup(); break;
      case 'off-passplan': h = panelPassPlan(); break;
      case 'plan': h = panelPlan(); break;
      case 'throw': h = panelThrow(); break;
      case 'resolve': h = panelResolve(); break;
      case 'play-summary': h = panelSummary(); break;
      case 'game-over': h = panelGameOver(); break;
      case 'spec-pre': h = panelSpecPre(); break;
      default: h = S.thinking ? `<p class="muted">${S.thinking}</p>` : '';
    }
    if (S.error) h = h.replace('<!--error-->', `<div class="error">${S.error}</div>`);
    h += historyHTML() + rulesHTML();
    panel.innerHTML = h;
  }

  const errorSlot = '<!--error-->';

  function panelOffSetup() {
    return `
      <span class="secret public">Formation — visible to both</span>
      <h2 class="team-O-text">Offense · Set your formation</h2>
      <p>Click one of your players, then click a highlighted square on the row just behind the line of scrimmage.</p>
      <p class="muted">3 linemen (OL) + 2 receivers (WR). The quarterback (QB) lines up directly behind the center (middle) lineman, either <b>one square</b> back (under center) or <b>two squares</b> back (shotgun): click the QB to switch. Only receivers can catch passes.</p>
      ${errorSlot}
      <div class="btn-row">
        <button data-action="reset-off">Default formation</button>
        <button class="primary team-O" data-action="done-off-setup">Done — ${isAI('D') ? 'computer sets its defense' : 'pass to Defense'}</button>
      </div>`;
  }

  function panelDefSetup() {
    return `
      <span class="secret public">Formation — visible to both</span>
      <h2 class="team-D-text">Defense · Set your formation</h2>
      <p>Click one of your defenders, then click any highlighted square (the row in front of the line of scrimmage or farther back).</p>
      <p class="muted">3 defensive linemen (DL), 2 cornerbacks (CB) and a safety (S). Every step, all defenders move first, then the whole offense moves.</p>
      ${errorSlot}
      <div class="btn-row">
        <button data-action="reset-def">Default formation</button>
        <button class="primary team-D" data-action="done-def-setup">Done — ${isAI('O') ? 'start the play' : 'pass to Offense'}</button>
      </div>`;
  }

  function panelPassPlan() {
    const rows = S.passPlans.map((p, i) => {
      const opts = Array.from({ length: E.MAX_PLAN_STEP }, (_, k) => k + 1)
        .map((n) => `<option value="${n}"${n === p.step ? ' selected' : ''}>${n}</option>`).join('');
      const picking = S.picking === i;
      return `
        <div class="plan-row${picking ? ' picking' : ''}">
          <strong>Plan ${'AB'[i]}</strong>
          <label>throw on step <select name="plan-step" data-i="${i}">${opts}</select></label>
          <span>to <span class="tgt">${sq(p.x, p.y)}</span></span>
          ${picking
            ? '<button class="small" data-action="cancel-pick">Cancel</button>'
            : `<button class="small" data-action="pick-target" data-i="${i}">${p.x == null ? 'Choose square' : 'Change'}</button>`}
        </div>`;
    }).join('');
    return `
      ${secretBadge('D')}
      <h2 class="team-O-text">Offense · Passing plans</h2>
      <p>You get one passing plan per receiver. Each plan says <b>which step</b> the ball can be thrown and <b>which square</b> it goes to — any square on the board, or one of the dashed squares just off a sideline (a receiver on the edge of the board can catch it there).</p>
      ${rows}
      ${S.picking != null ? `<p class="warning">Click a square on the board for Plan ${'AB'[S.picking]}.</p>` : ''}
      <p class="muted">At the end of each planned step — after everyone has moved — you'll see the board and decide whether to actually throw. The ball lands at the end of the following step. A QB who's sacked that step never gets the throw off. If you don't throw, the QB keeps the ball and can scramble or run — but once he's on or past the line of scrimmage he can't throw forward.</p>
      ${errorSlot}
      <div class="btn-row">
        <button class="primary team-O" data-action="done-passplan">Lock in plans — plan step 1</button>
      </div>`;
  }

  function panelPlan() {
    const play = S.play;
    const team = S.planTeam;
    const opp = other(team);
    const list = movablePlayers(team).map((p) => {
      const m = S.draft.moves[p.id];
      const moving = m && (m.dx || m.dy);
      const ball = play.ball.state === 'held' && play.ball.carrier === p.id ? ' 🏈' : '';
      return `<li class="${S.selected === p.id ? 'selected' : ''}" data-action="select-player" data-id="${p.id}">
        <span class="who">${p.id}${ball}</span><span class="what${moving ? ' moving' : ''}">${moveText(m)}</span></li>`;
    }).join('');
    const doneWord = S.orders[opp] || isAI(opp) ? 'reveal the step' : `pass to ${TEAM[opp]}`;
    return `
      ${secretBadge(opp)}
      ${throwNoteHTML(team)}
      <h2 class="team-${team}-text">Step ${play.step} · ${TEAM[team]} moves</h2>
      <p class="muted">Click a player, then a dot: small dots move ½ square, big dots move 1 square. Click the selected player again to keep them still. Hollow dots are currently occupied.</p>
      <ul class="orders">${list}</ul>
      ${ballSection(team)}
      ${errorSlot}
      <div class="btn-row">
        <button data-action="clear-moves">Reset moves</button>
        <button class="primary team-${team}" data-action="submit-orders">Lock in — ${doneWord}</button>
      </div>`;
  }

  function ballSection(team) {
    const play = S.play;
    const b = play.ball;
    if (b.state === 'air') {
      const lands = b.landStep === play.step ? 'at the end of <b>this</b> step' : `at the end of step ${b.landStep}`;
      return `<h3>Ball</h3><p>The ball is in the air to <b>${sq(b.x, b.y)}</b> and lands ${lands}. A receiver within ½ square catches it — unless a defender is also within ½ square (interception).</p>`;
    }
    if (b.state === 'held' && b.carrier !== 'QB') {
      const c = E.getPlayer(play, b.carrier);
      return team === 'O'
        ? `<h3>Ball</h3><p><b>${c.id}</b> has the ball. Move him toward the line to gain; he's tackled if a defender ends a step within ½ square.</p>`
        : `<h3>Ball</h3><p><b>${c.id}</b> has the ball. End a step within ½ square of him to make the tackle.</p>`;
    }
    // QB has the ball
    const qb = E.getPlayer(play, 'QB');
    const threat = play.players.filter((p) => p.team === 'D' && Math.max(Math.abs(p.x - qb.x), Math.abs(p.y - qb.y)) <= 3);
    const pastLos = qb.y >= E.LOS;
    if (team === 'D') {
      return `<h3>Ball</h3><p>The QB has the ball. End a step within ½ square of him to sack him — a sack happens before his throw, so he never gets it off. ${pastLos ? 'He’s past the line of scrimmage: tackle him like any runner.' : 'He may scramble, or run the ball himself.'}</p>`;
    }
    const m = S.draft.moves.QB || { dx: 0, dy: 0 };
    const dest = { x: qb.x + m.dx, y: qb.y + m.dy };
    const avail = E.availableThrows(play);
    let h = '<h3>Quarterback</h3>';
    if (avail.length) {
      h += `<p>${avail.map((t) => `Plan ${t.label} (→ <b>${sq(t.x, t.y)}</b>)`).join(' and ')} can be thrown at the <b>end of this step</b>. You’ll decide then, after seeing where everyone moved — as long as the QB isn’t sacked.</p>`;
      const bad = avail.filter((t) => !E.canThrowFrom(dest, t));
      if (bad.length) h += `<p class="warning">Where the QB is headed (on or past the line of scrimmage) he can’t throw Plan ${bad.map((t) => t.label).join(' or ')} forward.</p>`;
    } else {
      const next = play.passPlans.filter((p) => p.step > play.step).sort((a, b2) => a.step - b2.step)[0];
      h += `<p class="muted">No pass planned for this step.${next ? ` Next throw option: Plan ${next.label} on step ${next.step}.` : ' No passing plans left — the QB is a runner now.'}</p>`;
    }
    h += `<p class="muted">The QB can move like any player. ${pastLos ? 'He’s on or past the line of scrimmage, so he can’t throw forward.' : 'Once he’s on or past the line of scrimmage he can’t throw forward.'}</p>`;
    if (threat.length) {
      h += `<p class="warning">Pressure: ${threat.map((t) => t.id).join(', ')} could reach the QB this step.</p>`;
    }
    return h;
  }

  function throwNoteHTML(team) {
    const n = S.throwNote;
    if (!n || n.step !== S.play.step - 1) return '';
    if (n.plan) return `<p class="note">End of step ${n.step}: the QB threw${team === 'O' || canSeePlans() ? ` Plan ${n.plan.label}` : ''} to <b>${sq(n.plan.x, n.plan.y)}</b>. It lands at the end of step ${n.step + 1}.</p>`;
    return team === 'O' ? `<p class="note">End of step ${n.step}: the QB kept the ball.</p>` : '';
  }

  function panelThrow() {
    const play = S.play;
    const opts = E.throwOptions(play);
    return `
      ${secretBadge('D')}
      <h2 class="team-O-text">End of step ${play.step} · QB’s call</h2>
      <p>Everyone has moved and the QB wasn’t sacked. Throw now, or keep the ball?</p>
      <p class="muted">A thrown ball lands at the end of step ${play.step + 1}. Next step the defense moves first, then your receivers: a receiver within ½ square of the ball catches it, but any defender within ½ square intercepts it.</p>
      <div class="btn-col">
        ${opts.map((t) => `<button class="primary team-O" data-action="qb-throw" data-i="${t.index}">Throw Plan ${t.label} to ${sq(t.x, t.y)}</button>`).join('')}
        <button data-action="qb-throw" data-i="">Keep the ball</button>
      </div>`;
  }

  function panelResolve() {
    const r = S.resolve;
    const play = S.play;
    const events = r.done
      ? `<ol class="events">${r.events.map((e) => `<li>${e}</li>`).join('')}</ol>`
      : '<p class="muted">Resolving: defense moves → offense moves → catches, tackles &amp; sacks → QB may throw…</p>';
    const next = play.over ? 'See play result' : spectating() ? `Next: step ${r.step + 1} ▶` : `Continue to step ${r.step + 1}`;
    return `
      ${publicBadge()}
      <h2>Step ${r.step} results</h2>
      ${events}
      ${r.done && r.blocked.length ? '<p class="muted">Dashed yellow arrows show moves that were blocked.</p>' : ''}
      <div class="btn-row">
        <button data-action="replay">Replay</button>
        ${r.done ? '' : '<button data-action="skip">Skip</button>'}
        <button class="primary" data-action="continue"${r.done ? '' : ' disabled'}>${next}</button>
      </div>
      ${autoplayHTML()}`;
  }

  function panelSpecPre() {
    const p = S.play;
    return `
      ${publicBadge()}
      <h2>Play ${S.game.playNumber}: ${downText(p.down, p.toGo)}</h2>
      <p>Both computers have set their formations. As a spectator you can see the offense’s secret passing plans (yellow squares). The defense can’t.</p>
      ${callHTML()}
      <ul class="history">${p.passPlans.map((pl) => `<li>Plan ${pl.label} (${pl.receiver || 'any receiver'}): throw on step ${pl.step} → ${sq(pl.x, pl.y)}</li>`).join('')}</ul>
      <div class="btn-row"><button class="primary" data-action="spec-start">Start play ▶</button></div>
      ${autoplayHTML()}`;
  }

  function secretBadge(opp) {
    return hotseat()
      ? `<span class="secret">Secret — ${TEAM[opp]} look away</span>`
      : '<span class="secret public">Your move — the computer can’t see this</span>';
  }

  function publicBadge() {
    if (spectating()) return '<span class="secret spectate-badge">Spectating — computer vs computer</span>';
    return hotseat() ? '<span class="secret public">Public — both players can look</span>' : '';
  }

  function autoplayHTML() {
    if (!spectating()) return '';
    return `<label class="autoplay"><input type="checkbox" name="autoplay"${S.autoplay ? ' checked' : ''}> Auto-play (advance automatically)</label>`;
  }

  const BANNERS = {
    sack: 'SACKED!', incomplete: 'Incomplete', tackle: 'Tackled',
    interception: 'INTERCEPTED!', firstdown: 'FIRST DOWN!', edge: 'Out of room',
  };

  const CALL_NAMES = { keeper: 'QB keeper', draw: 'QB draw (fake pass, then run)', sweepL: 'QB sweep left', sweepR: 'QB sweep right' };
  function callHTML() {
    const c = S.play.passPlans[0] && S.play.passPlans[0].call;
    return c ? `<p><b>Play call: ${CALL_NAMES[c] || c}</b></p>` : '';
  }

  function plansHTML() {
    return `${callHTML()}<h3>Offense's passing plans (revealed)</h3><ul class="history">${S.play.passPlans.map((p, i) =>
      `<li>Plan ${p.label}: step ${p.step} → ${sq(p.x, p.y)}${wasThrown(i) ? ' <b>(thrown)</b>' : ''}</li>`).join('')}</ul>`;
  }

  function panelSummary() {
    const r = S.play.result;
    const good = r.gain != null && r.gain > 0;
    const g = S.game;
    return `
      ${publicBadge()}
      <div class="result-banner ${good ? 'good' : 'bad'}">${BANNERS[r.type]}</div>
      <p>${r.text}</p>
      <p>Total gained: <b>${g.gained}</b> of ${E.FIRST_DOWN} yards. Next: <b>${downText(g.down, g.toGo)}</b>.</p>
      ${plansHTML()}
      <div class="btn-row"><button class="primary" data-action="next-play">${spectating() ? 'Next play ▶' : 'Set up next play'}</button></div>
      ${autoplayHTML()}`;
  }

  function panelGameOver() {
    const g = S.game;
    const r = S.play.result;
    return `
      <span class="secret public">Game over</span>
      <div class="result-banner ${g.winner === 'O' ? 'good' : 'bad'}">${TEAM[g.winner].toUpperCase()} WINS!</div>
      <p><b>${BANNERS[r.type]}</b> — ${r.text}</p>
      <p>${g.reason}</p>
      ${resultForYou()}
      ${plansHTML()}
      <div class="btn-row">
        <button class="primary" data-action="new-game">${spectating() ? 'Watch another game' : 'Play again'}</button>
        <button data-action="menu">Menu</button>
      </div>`;
  }

  function resultForYou() {
    if (S.mode !== 'vsai') return '';
    const you = isAI('O') ? 'D' : 'O';
    return S.game.winner === you ? '<p><b>You beat the computer!</b></p>' : '<p><b>The computer wins this one.</b></p>';
  }

  function historyHTML() {
    const hist = S.game.history;
    if (!hist.length) return '';
    return `<h3>Drive</h3><ul class="history">${hist.map((e) =>
      `<li><span class="dd">${downText(e.down, e.toGo)}</span>${e.text}</li>`).join('')}</ul>`;
  }

  function rulesHTML() {
    return `
      <details class="rules">
        <summary>Rules summary</summary>
        <ul>
          <li>Offense moves up the board. 1 square = 2 yards. Gain <b>10 yards in 4 downs</b> to win; otherwise the defense wins. Each play starts from a fresh line of scrimmage.</li>
          <li>The QB lines up one or two squares directly behind the center lineman.</li>
          <li>Each step, every player (QB included) may stay, or move ½ or 1 square in any of 8 directions. Players can't end on, or pass through, another player and can't leave the board.</li>
          <li>Order within a step: <b>all defenders move → all offensive players move → catches, tackles &amp; sacks → QB may throw</b>. A player whose spot (or path) is occupied when it's their turn stays put.</li>
          <li>Passing: 2 secret plans (step + square). At the end of a planned step, after everyone has moved, the offense sees the board and decides whether to throw. The ball lands at the end of the next step. Once on or past the line of scrimmage, the QB can't throw forward.</li>
          <li>Catch: a receiver within ½ square of the ball catches it — unless a defender is also within ½ square (interception). Nobody nearby: incomplete. Passes may also target the dashed squares just off either sideline, caught by a player on the edge.</li>
          <li>Tackle/sack: a defender ending a step within ½ square of the ball carrier. A QB caught behind the line of scrimmage is sacked before he can throw. A QB who doesn't throw keeps playing: he can scramble or run for a gain.</li>
          <li>"Within ½ square" includes the diagonal neighbors (the 3×3 box of half-square points).</li>
          <li>An interception ends the game (turnover). A ball carrier reaching the line to gain ends the play with a first down.</li>
        </ul>
      </details>`;
  }

  showMenu();
})();

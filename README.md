# Board Game Football

A simple, two-person strategy game mimicking the play of American football that
can be played using chess pieces on an 8x8 chess board.
One person plays offense, one person plays defense.

## Goal
A unit is the side length of a square.

Offense wants to gain 5 units (10 half-units) in 4 downs.

## Setup
Both teams have 6 players. Offense has 3 offensive linemen, 2
recievers, and 1 quarterback. Defense has 3 defensive linemen, 2 cornerbacks, and 1
safety.

All players must start in the center of a square. Offensive linemen and
recievers must start on the row behind the line of scrimmage. The quarterback
must line up directly behind the center lineman, either 1 square behind him
(under center) or 2 squares behind him (shotgun).

The offense sets their formation, then the defense sets up their formation. No
defender can start closer than the row in front of the line of scrimmage.

This will be the default configuration: (lines represent grid lines, X
represents offensive players, O represents defensive players)

+-+-+-+-+-+-+-+-+
| | | | | | | | |
+-+-+-+-+-+-+-+-+
| | | | | | | | |
+-+-+-+-+-+-+-+-+
| | | |O| | | | |
+-+-+-+-+-+-+-+-+
| | | | | | | | |
+-+-+-+-+-+-+-+-+
|O| |O|O|O| | |O|
+-+-+-+-+-+-+-+-+ ==> line of scrimmage
|X| |X|X|X| | |X|
+-+-+-+-+-+-+-+-+
| | | | | | | | |
+-+-+-+-+-+-+-+-+
| | | |X| | | | |
+-+-+-+-+-+-+-+-+

The recievers here are on the ends of the line and are eligible recievers.
Offensive linemen are not eligible recievers.

The defense does not have to mirror the offense; it is mirrored for ease of
illustration.

## Play
### Movement
All players can move, including the quarterback.

Players can move half a unit, meaning:
- Left, right, up, or down half a unit
- 45 degrees, 135 degrees, 225 degrees, or 315 degrees by half a unit
(e.g. moving from the left side edge of a square to the top side edge of a
square)

Players can also move one unit, meaning:
- Left, right, up, or down one unit
- 45 degrees, 135 degrees, 225 degrees, or 315 degrees by a unit
(e.g. moving from the left side edge of a square to the left side edge of
another square)

Players on the edge of the board are in bounds, but cannot move off the board.

When it is a player's turn to move, they cannot move on top of another player,
nor can they move directly "through" another player.

### Turns
Each play progresses step by step. Movements for that step are planned by both
teams before the step.

The play when the center snapping the ball to the quarterback (instantaneous).

#### Order within a step
Within each step, all defensive players move first. After the defense moves,
all offensive players (including the quarterback) move. If a defensive player
is now in the way of an offensive player's planned move, the offensive player
remains at their location.

After everyone has moved, catches, tackles and sacks are checked. The throw is
always the last event of the step.

### Passes
#### Plans
Quarterbacks must plan their passes before the play starts. The quarterback has
the same number of passing plans as the number of recievers. A plan consists of:
- On which step number the ball will be thrown
- To which square the ball will be thrown (the ball must be thrown to the center
  of a square). The ball may also be thrown to the center of an imaginary
  square just off either sideline (adjacent to the left or right edge of the
  board), where it can be caught by a reciever on the edge of the board.

#### Reads and Throws
The ball can only be thrown according to a plan.

Within a step, the ball is thrown last, after every player has moved. If a
defender gets within half a unit of the quarterback before the throw, he is
sacked and does not throw.

The quarterback decides whether or not to throw at the end of a planned step,
after everyone has moved, based on where his recievers and the defenders ended
up.

If the quarterback does not throw the ball on any of his plans, the play does
not end: he keeps the ball and may scramble or run, and play continues until he
is sacked or tackled.

The quarterback may run the ball forward for a gain, but once he is on or in
front of the line of scrimmage he cannot throw the ball forward.

#### Catches/Interceptions
The ball lands at the end of the step one step after the throw.

On the step after a throw, if a reciever is on the square, or within half a unit
of the thrown ball, the reciever catches the ball, EXCEPT if a defender is also
within half a unit of the thrown ball, in which case, the ball is intercepted by
the defense.

If no player is within half a unit of the thrown ball, it is an incomplete pass
and the play is over.

Play continues after a catch (regardless of if its the offense or defense that
caught it).

### Tackles/Sacks
#### Tackles
If the ball is caught and the play is live, at the end of a step, if a defender
is within half a unit of the ball carrier, the ball carrier is tackled and the
play is over.

#### Sacks
At the end of a step, if a defender is within half a unit of the quarterback
while he still has the ball behind the line of scrimmage, the quarterback is
sacked. Because the throw is the last event of a step, a quarterback who is
sacked that step does not get his throw off; he has to move out of reach (or
throw on an earlier step) to avoid the sack.

A quarterback who runs past the line of scrimmage is a ball carrier like any
other and is tackled (not sacked).




## Playing in the browser

Open `index.html` in a browser (no server or install needed). The start menu
offers three modes:

- **Two players (hot-seat):** pass the laptop back and forth. A full-screen
  hand-off screen appears whenever the other player needs to take over, so
  neither player sees the other's secret input.
- **Play the computer:** choose to play offense or defense against the AI.
- **Spectate:** watch the computer play itself. Step through each step and
  play with the Next button, or tick *Auto-play*. Spectators can see the
  offense's secret passing plans.

Each play goes:
1. Offense sets its formation, including whether the QB lines up 1 or 2
   squares behind the center lineman (he follows the center if it moves).
2. Defense sets its formation.
3. Offense secretly picks its 2 passing plans (step + target square).
4. Each step, both teams secretly plan moves (the QB included), then the step
   is revealed and animated for both.
5. At the end of a step with a passing plan, if the QB still has the ball and
   wasn't sacked, the offense sees the board and decides whether to throw. In
   hot-seat mode, whenever the QB holds the ball after a step the laptop goes
   to the offense first (with the same message either way), so the defense
   can't tell when a throw was possible.

Run the rules tests with `node tests/engine.test.js`, and a batch of
computer-vs-computer games (checking every AI move is legal) with
`node tests/ai.test.js [games]`. `node tests/secrecy.test.js [games]` checks
that the computer defense can't see the passing plans: it traces every
property the defense reads, and confirms its orders are identical when the
same position is given completely different plans.

### The computer player (`js/ai.js`)
- Only uses information its side would have: the defense never reads the
  offense's passing plans, and neither side sees the other's orders.
- Offense: varies its formation and QB depth, picks passing routes by
  test-playing candidate routes against the defense's formation, and makes
  each end-of-step throw decision by playing the rest of the play out several
  times (throw now vs keep the ball), weighing completions and
  run-after-catch against interceptions and sacks. While he still has throws left, the QB steps away
  from where the rush is headed, staying behind the line of scrimmage; once
  he's out of throws (or past the line) he runs for the line to gain.
- The offense also has designed QB runs (keeper, draw with a fake pass that
  can still turn into a throw, sweeps left/right). Before each play it
  test-plays the passing plans and each run call against the defense's
  formation; runs are only called when they look clearly better, because in
  testing they were usually worse than passing.
- Defense: each play it secretly picks a package from a mix. The main idea is
  *match coverage*: a pass is decided after the defense has moved, and any
  defender within 1½ squares of the target then intercepts, so defenders
  greedily take the spots that cover the most valuable squares a receiver
  could still reach. In most packages one or two defensive linemen with the
  longest path to the QB drop back into that coverage; the rest rush along
  the shortest path around blockers (sometimes with the safety blitzing).
  Everyone breaks on a thrown ball and pursues the ball carrier by covering
  his most likely next spots. A QB who crosses the line of scrimmage is
  chased like any runner.
- Tuned by computer-vs-computer testing, with the offense knowing the
  defense's mix (so the defense can't win just by being unpredictable).
  With the current rules the offense wins about 40% of games when both sides
  play this way.

### Rule interpretations used by the web version
- 1 half-unit = 1 yard, so the goal is 10 yards in 4 downs. Each play starts
  from a fresh line of scrimmage, so the line to gain can be past the board's top edge.
- "Within half a unit" includes diagonal half-unit neighbours (the 3x3 box of
  half-unit points around a position), matching how movement is defined.
- Order within a step: all defenders move → all offensive players move → a
  thrown ball lands → tackles/sacks → the QB may throw.
- The throw decision is made at the end of the plan's step, after the moves
  are revealed. The "can't throw forward" check uses where the QB is then: a
  throw to a square ahead of him is not offered once he is on or past the
  line of scrimmage (a throw to a square behind him still is).
- A QB caught behind the line of scrimmage is a sack; on or past it, a tackle.
  A QB who reaches the line to gain earns the first down.
- A ball landing near only defenders (no receiver) is an interception.
- Sideline passes: targets just off the left or right edge (not beyond the far
  edge). The usual ½-square rule applies, so a player standing on the edge
  next to the target can catch (or intercept) it.
- An interception ends the game (defense wins); the return isn't played out.
- The play ends with a first down when the ball carrier reaches the line to
  gain, or when the carrier reaches the far edge of the board.
- Within one team's move, a player can step into a spot a teammate vacated
  during the same move. Two teammates can't plan to move to the same spot.

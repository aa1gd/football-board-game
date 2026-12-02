# Board Game Football

A two-player strategy game of American football, played with chess pieces on
an ordinary 8×8 chess board. One player is the **offense**, the other the
**defense**. Moves are written down in secret and revealed at the same time,
so the game is about outguessing each other.

## What you need

- A chess board and pieces (6 per side).
- Paper and a pencil for each player, to write down secret plans and moves.
- A coin to mark where a pass is thrown.

## The goal

The offense has **4 plays** (downs) to gain **10 yards** in total. If it does,
the offense wins. If it doesn't, or if a pass is intercepted, the defense wins.

Then swap sides and play again.

## The board

Sit the offense at the white side (rank 1) and the defense at the black side
(rank 8). Squares are named like chess squares: files **a–h** from the
offense's left to right, and ranks **1–8** going away from the offense.

The **line of scrimmage** is the line between ranks 3 and 4. Every play starts
from this same line: after each play, put the pieces back and keep the yards
on paper.

**Half squares.** A piece can stand in three kinds of place:
- the middle of a square,
- the middle of an edge between two squares, or
- a corner where squares meet.

One half square is **1 yard**. Gains are counted in half squares from the line
of scrimmage. For example, the middle of rank 4 is 1 yard, the line between
ranks 4 and 5 is 2 yards, and the far edge of the board is 10 yards. Behind the
line, the middle of rank 3 is −1 yard and the back edge is −6 yards.

**Directions.** Both players use the same compass, seen from the offense's
side. **N** is toward rank 8 (the defense's end), **S** is toward rank 1,
**W** is toward file a, and **E** is toward file h.

## The teams

Each side has 6 players. Any pieces will do, but each one must be easy to tell
apart from the others. A dab of tape or a numbered sticker works for
duplicates. Number the linemen and receivers left to right as they line up.

| Offense (white)                  | Defense (black)                 |
|----------------------------------|---------------------------------|
| Quarterback **QB**: king         | Linemen **D1 D2 D3**: pawns     |
| Linemen **L1 L2 L3**: pawns      | Cornerbacks **C1 C2**: bishops  |
| Receivers **R1 R2**: knights     | Safety **S**: queen             |

## Playing a play

### 1. Set up

**The offense sets up first.** All pieces go in the middle of squares, one
per square:
- The 3 linemen and the 2 receivers line up on rank 3, the row just behind
  the line.
- One receiver must be to the left of all three linemen and the other to the
  right of them. Gaps are allowed.
- The QB lines up directly behind the middle lineman, either on rank 2 (under
  center) or on rank 1 (shotgun).

**Then the defense sets up.** All 6 pieces go in the middle of squares, one
per square, anywhere on ranks 4–8.

This is the default setup (R = receiver, L = offensive lineman, Q = QB,
C = cornerback, D = defensive lineman, S = safety):

```
     a b c d e f g h
  8 | | | | | | | | |
  7 | | | | | | | | |
  6 | | | |S| | | | |
  5 | | | | | | | | |
  4 |C| |D|D|D| | |C|
    ================== line of scrimmage
  3 |R| |L|L|L| | |R|
  2 | | | | | | | | |
  1 | | | |Q| | | | |
```

### 2. The offense writes two passing plans (secretly)

Each plan says:
- the **step** the ball may be thrown (1–8), and
- the **target square** where the ball will land. This can be any square, or
  an imaginary square just off the left or right edge of the board (for
  example, "left sideline 6" is the square that would sit just left of a6).

Call them **Plan A** and **Plan B**. The QB can only ever throw to one of
these, and only on its step. Keep the plans hidden until the play is over.

### 3. Play it out step by step

Each step:
1. **Both players secretly write a move for every one of their pieces:** a
   direction and a distance, or "stay". If one of the offense's plans is for
   this step, the offense also writes **Throw A** (or B), or nothing to keep
   the ball.
2. **Reveal** both sheets.
3. **Resolve** the step in this order:
   1. **The throw.** If the offense wrote "Throw", put the coin on the target
      square. The QB throws from where he stands now.
   2. **The defense moves**, all of its pieces.
   3. **The offense moves**, the QB first, then everyone else.
   4. **The ball lands** (see the catch rules below).
   5. **Tackles and sacks** are checked.

Keep going, step after step, until the play ends.

## Moving

Every piece, the QB included, moves in one of 8 directions (N, NE, E, SE, S,
SW, W, NW), either **½** or **1** square:
- **½ square:** for example, from the middle of a square to the middle of its
  edge, or diagonally to its corner.
- **1 square:** for example, from the middle of a square to the middle of the
  next square, including diagonally.

Write moves like `N1`, `SW½` or `stay`.

**Moving rules:**
- A piece can't leave the board. The edges and corners of the board are in
  bounds.
- A piece can't end its move on another piece. On a 1-square move, it can't
  pass through a piece standing at the halfway point.
- A piece whose move is blocked just **stays where it was**.
- **Exception:** a ball carrier blocked by a defender is **tackled at that
  defender's spot**. A QB still behind the line is **sacked** there.
- Two teammates can't be told to move to the same spot. If a piece is blocked
  only by a teammate who hasn't moved yet, move the teammate first.

## Throwing and catching

- The QB can only throw on a plan's step, and only if he still has the ball.
  If he doesn't throw, the play goes on: he can keep running and use a later
  plan.
- Once the QB is on or past the line of scrimmage, he can't throw to a square
  ahead of him.
- The ball lands at the end of the same step it's thrown, after everyone has
  moved. So the defense never knows a pass is coming until it's too late.
- Only receivers can catch for the offense.

**Who gets the ball.** A player is **on the target** if he stands on the exact
middle of the target square. He is **touching the target** if he stands on one
of that square's edges or corners. For a sideline square, those are the three
points along the board's edge beside it. Check these in order:

1. **A receiver is on the target:**
   - **Two or more defenders touching it:** incomplete (double coverage).
   - **One defender touching it:** caught, but the receiver is tackled right
     there.
   - **No defender touching it:** caught, and he keeps running.
2. **A defender is on the target:** intercepted.
3. **A receiver and a defender are both touching it:** incomplete.
4. **Only a defender is touching it:** intercepted.
5. **Only a receiver is touching it:** caught.
6. **Nobody is near:** incomplete.

## Tackles and sacks

At the end of every step, if a defender is **within ½ square** of the ball
carrier (any of the 8 spots one half-move away, diagonals included), the
carrier is **tackled** where he stands.

If the carrier is the QB and he's still behind the line of scrimmage, that's a
**sack**: the offense loses the yards. A QB who has already thrown can't be
sacked.

## The end of a play

| What happens                                       | Result                             |
|----------------------------------------------------|------------------------------------|
| Tackle or sack                                     | Gain (or loss) to where he was stopped |
| Incomplete pass                                    | No gain                            |
| Interception                                       | The defense wins the game          |
| Ball carrier reaches the line to gain              | 10 yards reached: the offense wins |
| Ball carrier reaches the far edge of the board     | Play ends at that spot             |

After each play, add the gain to the offense's total. The **line to gain** is
however many yards the offense still needs, counted from the line of
scrimmage. Mark it on the side of the board with a pencil or a coin. For
example, after a 4-yard first play it's 6 yards out: the line between ranks 6
and 7.

Then reset the pieces for the next down. After the 4th down, if the offense
hasn't reached 10 yards, the defense wins.

## Example order sheet (offense)

```
Plan A: step 2, f5
Plan B: step 3, left sideline 7

Step 1:  QB S½    L1 stay   L2 N½    L3 stay   R1 N1    R2 NW1
Step 2:  Throw A  QB stay   L1 stay  L2 stay   L3 E½    R1 N1    R2 NW1
```

Here R2 goes h3 → g4 → f5, landing right on Plan A's target as the ball
arrives.

The defense's sheet looks the same, without the plans or throws.

## Tips

- A receiver standing on the exact middle of the target beats a single
  defender, but not two.
- The defense can't see a throw coming, so it has to guess where a receiver
  will be at the end of each step. A receiver who breaks the opposite way to
  his defender gets open.
- Your linemen block simply by being in the way: nobody can move onto or
  through them.

## Digital version

`index.html` is a browser version of the same game, with no install needed.
You can play two players on one computer, play against the computer, or watch
the computer play itself. Run the tests with `node tests/engine.test.js`,
`node tests/ai.test.js` and `node tests/secrecy.test.js`.

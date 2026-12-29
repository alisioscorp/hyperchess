# Hyper-Chess

**Topology-aware chess — play on a flat board, a cylinder, or a Möbius strip — in 2D or interactive 3D, against a friend or Sibila®.**

A recreational project by [Alisios Corporation](https://alisioscorporation.com). Version **0.9.6**.

The whole game is a single self-contained `index.html`: no build step, no server, no dependencies to install. Double-click it, or serve it anywhere (including GitHub Pages). Also, play it live [here](https://alisioscorp.github.io/hyperchess/) .

---

## Run it

- **Locally:** open `index.html` in any modern browser (Chrome, Edge, Safari, Firefox). No server needed.
- **Hosted:** any static host works. With GitHub Pages, enable Pages on this repo and it serves `index.html` directly.

The Alisios favicon (`alisios-favicon.png`, the same as in the Sibila Rooms) is embedded in `index.html` by the build.

Keep `alisios-logo.png` next to `index.html` if you want the brand mark in the header; the game runs fine without it.

The layout adapts automatically: a single centred column on phones and portrait tablets, and a two-column layout (board on the left, controls and the move report in a sidebar) on laptops and landscape tablets, so the screen width is actually used. The 3D view re-renders crisply on high-DPI displays and supports touch (drag to rotate, pinch to zoom, tap a piece to move).

## The three boards

The board always has 64 squares. What changes is how the left and right edges relate:

- **Flat** — standard chess. The edges are walls; nothing wraps.
- **Cylinder** — the a-file and h-file are glued with no twist (standard cylindrical adjacency). Slide off the right edge and reappear on the left, on the *same* rank.
- **Möbius** — the a-file and h-file are glued with a *half-twist*, so ranks flip across the seam and **h1 is adjacent to a8**. Moves that exist *only* because of the twist are highlighted in amber.

## Which variant is this?

This is **our own convention**, not a published rule set. It uses a single 64-square board with the a-/h-file identification described above. It is **not** Menno Dekker's 128-square "phasing" Möbius Chess (two boards joined into a strip, with a phasing move), and it implements **no check-by-phasing rule** — there is no second board and no phasing here.

## Playing Sibila®

Set **Opponent → Sibila®** and choose a difficulty. You play White; Sibila® plays Black and moves on its own (the board locks while it thinks). The engine searches through the same topology-aware move generator the board uses, so it plays correct chess on every board, seam included.

- **Easy** — shallow look-ahead with heavy randomness. Forgiving.
- **Medium** — a couple of moves deep, light randomness.
- **Hard** — deeper alpha-beta search with a capture-aware quiescence pass and no randomness (up to ~1.5 s per move).

While she plays, Sibila® also makes light, cheeky comments under the status line. They are chosen at random from the `BANTER` list in `src/js/game.js`, and none repeats until all have been used.

Sibila® is named, in fun, after Alisios Corporation's Sibila® prediction engine. Evaluation is material-based plus mate/stalemate detection — deliberately, since positional heuristics assume a fixed orientation the seam invalidates.

## Move report & captured pieces

The sidebar keeps a running record of the game:

- **Captured-pieces trays** show what each side has taken, with a running material balance.
- The **Move report** (opened from its button in the sidebar, like Help) logs every ply in readable form — piece, from-square, to-square, captures (`×`), promotions (`=Q`), checks (`+`) and checkmate (`#`), and a marker when a move crosses the Möbius/cylinder seam. The status line also shows the most recent move at a glance.

## What this build does and doesn't do (v0.9.6)

- **Castling** — not implemented (ambiguous across a seam; left out for now).
- **En passant** — not implemented, for the same reason.
- **Promotion** — pawns reaching the last rank auto-promote to a **queen**; no underpromotion yet.
- Check, checkmate, and stalemate are detected using the active topology's geometry.

## How it's built

- **Engine** (`src/js/engine.js`) — a topology-aware move generator; a single `fold()` defines how coordinates wrap.
- **Geometry** (`src/js/geometry.js`) — the 3D surface maths.
- **Views** — a 2D grid and an interactive 3D surface (`src/js/view3d.js`) on [three.js](https://threejs.org).
- **AI** (`src/js/ai.js`) — negamax + alpha-beta, MVV-LVA ordering, iterative deepening with a per-move time budget, quiescence at the leaves.
- **Controller** (`src/js/game.js`) — shared state, the 2D renderer, the move report, and the Sibila® move loop.

The shipped `index.html` is generated from `src/` by `build_standalone.py`, which inlines every module plus three.js into one file. To rebuild after editing `src/`:

```bash
python3 build_standalone.py   # writes index.html
```

## Visit statistics

The public site (`alisioscorp.github.io`) counts visits anonymously and without cookies using [GoatCounter](https://www.goatcounter.com); the dashboard is `hyperchesss.goatcounter.com` (three "s"). The counter is a small script in `src/index.html` that runs only on that address, so local copies and forks send nothing.

## Roadmap (growing from v0.9.6)

- Underpromotion (choose knight / rook / bishop).
- A considered convention for castling and en passant on wrapped boards.
- Move the AI search to a Web Worker so the board never pauses.
- PGN-style export of the move report.

## Licence

Released under the **Alisios Open Non-Commercial License (AONCL) v1.0** — free for non-commercial research, education, and personal play; commercial use requires prior written authorisation. See [`LICENSE`](LICENSE) for full terms. Also viewable in-app from the footer link.

This project bundles [three.js](https://threejs.org) (© three.js authors, MIT License).

## Contact

Ángel G. Muñoz — angel.g.munoz@alisioscorporation.com
Alisios Corporation — https://alisioscorporation.com

*Sibila® is a registered mark of Alisios Corporation.*

# ⚽ Mini Soccer
Zero‑dependency top‑down 2D two‑player soccer browser game.

> No build tools, no frameworks, no CDN, no external image assets.
> All graphics rendered by Canvas2D, sound effects synthesized via WebAudio.
> **Just double‑click `index.html` to play.**

[![Demo](https://your‑github‑pages‑url)](https://your‑github‑pages‑url)
> Replace link with your GitHub Pages preview address.

## Features
- 🎮 Local 2‑player hot‑seat multiplayer on one keyboard
- 🤖 Built‑in AI with 3 difficulty levels: Easy / Normal / Hard
- ⚡ Charge shot, slide tackle, stamina sprint mechanics
- 🎁 8 different power‑ups (toggleable in‑game menu)
- ⏱ Configurable match duration, golden‑goal overtime for draws
- 🛡 Anti‑stuck system prevents ball/player corner traps
- 🔍 Built‑in debug panel & automated test suites
- 🔊 Procedurally generated audio, no audio files required

## Controls

| Action                | Player 1 (Red)        | Player 2 (Blue)       |
|-----------------------|-----------------------|-----------------------|
| Move                  | W / A / S / D         | Arrow keys            |
| Charge shot / Tackle  | F / Space             | K / Enter             |
| Stamina Sprint        | G / Left Shift        | L / Right Shift       |

Global hotkeys
- `Esc / P` — Pause
- `R` — Restart match
- `M` — Toggle mute
- `F3` — Open debug panel
- Add `?debug=1` to URL to enable debug mode on load

> Shot: Hold to charge (0.15‑0.9s), release to kick. Short tap triggers slide tackle with cooldown.
> Sprint consumes stamina, stamina regenerates after depletion.

## Run locally

### Option 1: Direct open
Open `index.html` directly in modern browser (Chrome / Edge / Firefox).
> This project avoids ES Modules to work under `file://` protocol. Scripts load via ordinary `<script>` tags under `window.Soccer` namespace.

### Option 2: Static http server (recommended)
```bash
npx serve .
# or
python -m http.server

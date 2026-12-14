# tinyhttp walkthrough

A ten-episode narrated code read of this repo's server (`../src`), for engineers who know C syntax
but haven't done POSIX or network programming. Narration is Kokoro TTS; animation is Motion Canvas.
Code on screen is read from `../src` at build time, so it can't drift from the codebase.

Narration register: peer to peer, no analogies. Name the real mechanism (`SO_REUSEADDR`, `EINTR`, TOCTOU),
and for each non-obvious line say what was decided, the alternative, and the failure it prevents.

## Prerequisites
macOS (Apple Silicon), Node 24, [`uv`](https://docs.astral.sh/uv/) (Python 3.12 is fetched automatically),
ffmpeg, and CMake + a C compiler for the episode 10 demo capture.

## Setup
```sh
npm install
make models          # downloads the Kokoro model files (~340 MB) into models/
make audio EP=01     # repeat for 02 … 10: writes audio/epNN.wav + src/timings/epNN.json
```
Audio files are gitignored (regenerate them); timings are committed.

## Preview and render
```sh
make dev             # open the URL it prints, pick an episode
```
Press play to preview. To export one by hand: **Video Settings → Render**. Each episode is preset to
1920×1080, 30 fps, the ffmpeg exporter with audio; the MP4 lands in `output/`.

To render without the editor:
```sh
make render          # every episode → output/ep01.mp4 … output/ep10.mp4
make render EP=03    # one episode
```
This starts Vite, opens each episode in a headless Chromium-based browser (Chrome, Chromium, Brave or
Edge; or set `CHROME_PATH`) and presses Render. It stops with a message if an episode's audio is missing
or its scene throws.

## Layout
```
narration/epNN.txt     the script: a "[segment_id]" line, then the paragraph to speak
tts/generate.py        Kokoro (voice af_heart, speed 1.25) → WAV + per-segment timings
src/scenes/epNN.tsx    the animation for one episode
src/projects/epNN.ts   one Motion Canvas project per episode (its own audio track)
src/lib/               theme, components, say() sync, snippet() anchors, select()/morph() highlights
src/demo/ep10.json     real curl output captured by tools/capture_demo.sh (make demo; builds into ../build)
```

## How sync works
`yield* say(T, 'segment_id', ...animations)` waits until that narration segment starts, runs the animations in
parallel, then holds until the segment ends. To change what's said, edit `narration/epNN.txt`, re-run
`make audio EP=NN`; scenes pick up the new timings automatically. Keep one segment per visual beat.

## When the C code changes
Scenes cut code with `snippet(source, startAnchor, endAnchor?)` and highlight with `select(ref, pattern)`.
Both throw, naming the anchor or pattern, if the text is no longer in the repo; the editor shows the error
instead of rendering a stale or blank panel. Update the anchor (and the narration, if the code's meaning changed).

## Adding an episode
Write `narration/epNN.txt`, `make audio EP=NN`, add `src/scenes/epNN.tsx` and `src/projects/epNN.ts`
(copy an existing one), copy an existing `.meta` for render settings, and add `'epNN'` to `EPISODES` in
`vite.config.ts`.

## Tests
`make test` runs the script-parser tests (Python) and the snippet/sync tests (`node --test`).

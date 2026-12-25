# Mini Performance Cut Editor

A browser-based audio clip editor built for dance studio production workflows. Load one MP3, mark exact sections on the waveform, save them as clips, arrange them into a performance sequence, and copy a clean cut plan — all without leaving the browser.

---

## Getting started

```bash
npm start
```

Then open [http://localhost:3000](http://localhost:3000).

> **Why a server?** The app uses ES modules (`type="module"`), which browsers block on `file://` due to CORS restrictions. `npm start` runs `npx serve .` — no install required.

---

## Features

### Waveform editor

- Full-width canvas waveform rendered from decoded PCM data
- Scrollable timeline with a time ruler that updates with zoom level
- Click anywhere on the **ruler** to instantly seek the playhead to that position
- **Double-click** anywhere on the waveform canvas to seek
- Playhead animates in real time during playback

### Clip selection

- **Click-drag** on the waveform to create a selection range
- Drag the **left or right handle** to trim the in/out points precisely
- Drag the **body of the selection** to slide it to a new position without changing its duration
- **Set In @ Playhead** / **Set Out @ Playhead** — snap the nearest marker to wherever the song is currently playing
- Cut readout shows In Marker, Out Marker, and Clip Length live as you drag

### Zoom

| Method | Behavior |
|---|---|
| **Mouse wheel** over the waveform | Continuous zoom centered on the cursor — the time under the pointer stays pinned as you zoom in or out |
| **Zoom select** (1x – 4x presets) | Jumps to a named zoom level |
| **Fit to Song** | Resets to 1x and fits the full song in the visible area |

### Waveform height

Drag the **resize handle** at the bottom edge of the waveform panel up or down to make the waveform taller or shorter (80 – 600 px). A taller waveform exposes more vertical amplitude detail.

### Clips & performance sequence

- **Add Clip** saves the current selection as a named clip (Clip 1, Clip 2, …)
- Each clip shows its source timestamps and duration
- **Load** — restore a clip's range back into the selection for fine-tuning
- **Preview** — seek to the clip's start and play just that segment
- **Up / Down** — reorder clips to build the performance sequence
- **Delete** — remove a clip

### Arrangement timeline

A visual strip below the clip list shows all saved clips laid out back-to-back in performance order. Clip widths are proportional to their duration.

### Arrangement preview

**Preview Arrangement** plays back every saved clip in sequence using the Web Audio API's `createBufferSource`, scheduling each segment with sample-accurate timing. A moving playhead animates across the arrangement strip, and the currently-playing clip is highlighted.

### Transport

| Control | Shortcut |
|---|---|
| Play / Pause | **Space bar** or sidebar buttons |
| Restart | Sidebar button |
| Seek scrubber | Sidebar range input |

### Export

**Copy Cut Plan** writes a plain-text performance plan to the clipboard:

```
Track: song.mp3
Performance cut plan:
1. Clip 1: 0:08.0 to 0:24.0 (16.00s)
2. Clip 2: 1:12.0 to 1:45.0 (33.00s)
Total arranged duration: 49.00s
```

### Project save / reload

- **Save Project** downloads a JSON snapshot of the current editor state
- **Load Project** restores saved clips, measure anchors, segment lengths, grid options, zoom, selection, and arrangement order
- Project files store editor settings, not audio bytes, so you may need to reopen the matching MP3 to fully restore a session
- If you load a project before loading audio, the app will keep it pending and apply it when the matching track is opened

---

## Architecture

The app is split into eight ES modules with an acyclic dependency graph — no bundler needed.

```
state.js        shared mutable state object
helpers.js      pure utilities (clamp, formatDetailedTime)
elements.js     all getElementById calls, resolved once at load
timeline.js     pixel↔time math, selection state, drag handlers, UI readouts
waveform.js     canvas draw, ruler building, zoom / width management
segments.js     clip CRUD, segment list render, arrangement render, export
audio.js        file load, transport, arrangement preview (BufferSource)
main.js         event wiring, entry point
```

Dependency order (each module only imports from modules above it):

```
state / helpers / elements
       ↓
   timeline
       ↓
   waveform
       ↓
   segments ← waveform
       ↓
    audio   ← waveform, segments
       ↓
    main    ← everything
```

---

## Tech stack

- **Web Audio API** — `decodeAudioData` for waveform rendering; `createMediaElementSource` for scrub-friendly playback; `createBufferSource` for sample-accurate arrangement preview
- **Canvas 2D API** — waveform drawn pixel-column by pixel-column (min/max per column from raw PCM)
- **Pointer Events API** — `setPointerCapture` for reliable drag tracking across the full window
- **ES Modules** — no build step, no framework, no dependencies

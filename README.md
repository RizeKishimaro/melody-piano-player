# Melody — Piano Studio

A local-first MIDI piano learning game with a falling-note piano roll, three practice modes, real-time scoring, and a full-range laptop keyboard layout.

## Features

- Load and play Standard MIDI Files (.mid / .midi) from your computer.
- **Tutorial Mode:** the MIDI performs automatically; hear the complete piece while falling notes and matching piano keys are highlighted.
- **Follow Along:** playback pauses at each note/chord until the correct keys are played.
- **Score Mode:** the song runs on its MIDI timeline while notes are judged for timing and pitch.
- **Free Play:** use the on-screen piano or laptop keyboard as an instrument without judgement.
- Full 88-key piano display (A0–C8) shown together; on narrow screens the complete keyboard scrolls horizontally.
- High-contrast laptop key indicators printed directly on white and black keys, with hover titles showing note and keyboard mapping.
- Keyboard mapping across a full 88-note range using two physical-keyboard layers (Shift for the upper layer).
- Salamander Grand Piano V3 concert-grand samples with 8 target velocity layers, progressive loading, and 128-voice polyphony.
- MIDI sustain-pedal (CC64) events are preserved during Tutorial and Score playback; seeking restores the pedal state, and a manual pedal control is available for live playing.
- Adjustable concert-room reverb and subtle echo, mixed on separate effect-return buses to keep the dry piano signal clear.
- MIDI audio events are scheduled on Tone.js/Web Audio's audio clock, independently of animation-frame rendering, so playback continues when the app is in a background tab (subject to browser/OS power and audio policies).
- Local MIDI playback; no account or application backend required (sample audio is fetched from the d-piano sample host).

## Stack

React, TypeScript, Vite, Tone.js, @tonejs/midi, and d-piano (multisampled Salamander Grand Piano).

## Development

```bash
pnpm install
pnpm dev
```

Or use npm:

```bash
npm install
npm run dev
```

## Build

```bash
npm run typecheck
npm run build
npm run preview
```

## MIDI behavior

MIDI tracks are merged into a single performance timeline while preserving note start/end times, velocity, tempo-derived duration, and track names. The first implementation uses a browser-local file workflow. A future server/multiplayer layer can provide MIDI assets and synchronized sessions without changing the song timeline model.

## Keyboard

The keyboard is split into two layers to cover all 88 piano notes on a standard laptop keyboard. Use the on-screen **Key Map** panel to view the exact note-to-key assignment. Hold Shift to access the upper layer. Browser shortcuts and modifier combinations are ignored unless mapped.

## Current scope

This release focuses on local MIDI playback and practice. Recording, server-hosted libraries, multiplayer synchronization, and account features are intentionally future work.


## Audio samples and attribution

The piano instrument uses [d-piano](https://github.com/d-buckner/d-piano), which progressively loads multisampled [Salamander Grand Piano V3](https://github.com/sfzinstruments/SalamanderGrandPiano) recordings by Alexander Holm. The samples are distributed under [Creative Commons Attribution 3.0 (CC BY 3.0)](https://creativecommons.org/licenses/by/3.0/). Attribution: **“Salamander Grand Piano V3” by Alexander Holm, licensed under CC BY 3.0.** The app falls back to a Tone.js synthesizer if the sample host is unavailable.


## Band backing + solo piano

Multi-instrument MIDI files are split into player and accompaniment roles using each track's General MIDI program, family, percussion flag, channel, and track name. Piano-program tracks (GM 0–7), named piano/keys tracks, and a melodic fallback when the file has no identifiable piano part are assigned to **You Play (Piano)**. Other tracks default to **Band Auto-Play**; percussion channel 10 is routed to lightweight drum voices.

Only player-role notes appear in the falling-note piano roll and are used for Follow Along / Score judging. Band tracks play through separate soft bass, harmonic-pad, and percussion voices. The Track / Instrument Mixer lets you override each track as **You Play (Piano)**, **Band Auto-Play**, or **Mute**, and adjust the backing-band level independently of the piano master volume.

In Tutorial and Score modes, backing events are scheduled against the MIDI audio clock. In Follow Along, accompaniment plays through the interval between piano note groups and pauses at the next player prompt; pausing, resuming, and seeking update the accompaniment timeline with the piano part.

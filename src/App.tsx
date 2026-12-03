import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Midi } from '@tonejs/midi';
import { Piano } from 'd-piano';
import * as Tone from 'tone';
import {
  AudioLines, ChevronDown, ChevronRight, CircleHelp, Clock3,
  FileMusic, Gauge, GraduationCap, Headphones, Keyboard, Music2, Pause, Play,
  Plus, RotateCcw, Settings2, SkipBack, SkipForward, Sparkles, Target,
  Volume2, VolumeX, X, Maximize2, Minimize2,
} from 'lucide-react';

type Mode = 'tutorial' | 'follow' | 'score' | 'free';
type TonePreset = 'warm-grand' | 'electro-swing';
type NoteEvent = { id: number; midi: number; name: string; time: number; duration: number; velocity: number; track: string; trackId: string };
type PedalEvent = { time: number; value: number };
type TrackRole = 'piano' | 'band' | 'mute';
type MidiTrackInfo = { id: string; name: string; instrumentName: string; soundfontInstrument: string; programNumber: number; family: string; percussion: boolean; channel: number; noteCount: number; defaultRole: TrackRole };
type Song = { name: string; duration: number; bpm: number; notes: NoteEvent[]; backingNotes: NoteEvent[]; allNotes: NoteEvent[]; tracks: MidiTrackInfo[]; pedalEvents: PedalEvent[] };
type HitState = 'hit' | 'miss' | 'pending';
type BackingLoadState = 'loading' | 'ready' | 'fallback';
type SampledVoice = {
  ready: Promise<void>;
  start: (options: { note: number | string; time?: number; duration?: number; velocity?: number } | string) => unknown;
  stop: (note?: number) => void;
};
type BackingTrackAudio = { sampler: SampledVoice; panner: Tone.Panner; instrumentKey: string; ready: boolean; percussion: boolean };

const LOW = 21;
const HIGH = 108;
// General MIDI program names (zero-based program numbers) as used by smplr Soundfont.
const GM_INSTRUMENTS = [
  'acoustic_grand_piano','bright_acoustic_piano','electric_grand_piano','honkytonk_piano',
  'electric_piano_1','electric_piano_2','harpsichord','clavinet','celesta','glockenspiel',
  'music_box','vibraphone','marimba','xylophone','tubular_bells','dulcimer','drawbar_organ',
  'percussive_organ','rock_organ','church_organ','reed_organ','accordion','harmonica','tango_accordion',
  'acoustic_guitar_nylon','acoustic_guitar_steel','electric_guitar_jazz','electric_guitar_clean',
  'electric_guitar_muted','overdriven_guitar','distortion_guitar','guitar_harmonics','acoustic_bass',
  'electric_bass_finger','electric_bass_pick','fretless_bass','slap_bass_1','slap_bass_2',
  'synth_bass_1','synth_bass_2','violin','viola','cello','contrabass','tremolo_strings',
  'pizzicato_strings','orchestral_harp','timpani','string_ensemble_1','string_ensemble_2',
  'synth_strings_1','synth_strings_2','choir_aahs','voice_oohs','synth_voice','orchestra_hit',
  'trumpet','trombone','tuba','muted_trumpet','french_horn','brass_section','synth_brass_1',
  'synth_brass_2','soprano_sax','alto_sax','tenor_sax','baritone_sax','oboe','english_horn',
  'bassoon','clarinet','piccolo','flute','recorder','pan_flute','blown_bottle','shakuhachi',
  'whistle','ocarina','lead_1_square','lead_2_sawtooth','lead_3_calliope','lead_4_chiff',
  'lead_5_charang','lead_6_voice','lead_7_fifths','lead_8_bass_lead','pad_1_new_age',
  'pad_2_warm','pad_3_polysynth','pad_4_choir','pad_5_bowed','pad_6_metallic','pad_7_halo',
  'pad_8_sweep','fx_1_rain','fx_2_soundtrack','fx_3_crystal','fx_4_atmosphere','fx_5_brightness',
  'fx_6_goblins','fx_7_echoes','fx_8_scifi','sitar','banjo','shamisen','koto','kalimba',
  'bag_pipe','fiddle','shanai','tinkle_bell','agogo','steel_drums','woodblock','taiko_drum',
  'melodic_tom','synth_drum','reverse_cymbal','guitar_fret_noise','breath_noise','seashore',
  'bird_tweet','telephone_ring','helicopter','applause','gunshot',
] as const;
const WHITE_PITCHES = new Set([0, 2, 4, 5, 7, 9, 11]);
const KEY_CODE_ROWS = [
{label:'NUMBER ROW',keys:['Digit1','Digit2','Digit3','Digit4','Digit5','Digit6','Digit7','Digit8','Digit9','Digit0']},
{label:'TOP LETTER ROW',keys:['KeyQ','KeyW','KeyE','KeyR','KeyT','KeyY','KeyU','KeyI','KeyO','KeyP']},
{label:'HOME LETTER ROW',keys:['KeyA','KeyS','KeyD','KeyF','KeyG','KeyH','KeyJ','KeyK','KeyL']},
{label:'BOTTOM LETTER ROW',keys:['KeyZ','KeyX','KeyC','KeyV','KeyB','KeyN','KeyM']},
{label:'PUNCTUATION ROW',keys:['Backquote','Minus','Equal','BracketLeft','BracketRight','Backslash','Semicolon','Quote','Comma','Period','Slash']},
{label:'FUNCTION / NAVIGATION / NUMPAD',keys:['F1','F2','F3','F4','F5','F6','F7','F8','F9','F10','F11','F12','Insert','Home','PageUp','Delete','End','PageDown','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Numpad0','Numpad1','Numpad2','Numpad3','Numpad4','Numpad5','Numpad6','Numpad7','Numpad8','Numpad9','NumpadAdd','NumpadSubtract','NumpadMultiply','NumpadDivide','NumpadDecimal','NumpadEnter','NumpadEqual','NumpadComma']}
] as const;
const ALL_KEY_CODES=KEY_CODE_ROWS.flatMap(row=>row.keys);
const keyboardMap=new Map<number,string>();
const mappedMidi=new Map<string,number>();
ALL_KEY_CODES.forEach((code,index)=>{keyboardMap.set(21+index,code);mappedMidi.set(code,21+index);});

type KeyboardLayout = 'full' | 'roblox';
type RobloxBinding = { midi: number; code: string; label: string; shifted: boolean };
const ROBLOX_KEY_CODES = [
  'Digit1','Digit1','Digit2','Digit2','Digit3','Digit4','Digit4','Digit5','Digit5','Digit6','Digit6','Digit7',
  'Digit8','Digit8','Digit9','Digit9','Digit0','KeyQ','KeyQ','KeyW','KeyW','KeyE','KeyE','KeyR',
  'KeyT','KeyT','KeyY','KeyY','KeyU','KeyI','KeyI','KeyO','KeyO','KeyP','KeyP','KeyA',
  'KeyS','KeyS','KeyD','KeyD','KeyF','KeyG','KeyG','KeyH','KeyH','KeyJ','KeyJ','KeyK','KeyL',
  'KeyL','KeyZ','KeyZ','KeyX','KeyC','KeyC','KeyV','KeyV','KeyB','KeyB','KeyN','KeyM',
] as const;
const ROBLOX_KEY_LABELS: Record<string, [string, string?]> = {
  Digit1: ['1', '!'], Digit2: ['2', '@'], Digit3: ['3'], Digit4: ['4', '$'],
  Digit5: ['5', '%'], Digit6: ['6', '^'], Digit7: ['7'], Digit8: ['8', '*'],
  Digit9: ['9', '('], Digit0: ['0'],
  KeyQ: ['q', 'Q'], KeyW: ['w', 'W'], KeyE: ['e', 'E'], KeyR: ['r'],
  KeyT: ['t', 'T'], KeyY: ['y', 'Y'], KeyU: ['u'], KeyI: ['i', 'I'],
  KeyO: ['o', 'O'], KeyP: ['p', 'P'], KeyA: ['a'], KeyS: ['s', 'S'],
  KeyD: ['d', 'D'], KeyF: ['f'], KeyG: ['g', 'G'], KeyH: ['h', 'H'],
  KeyJ: ['j', 'J'], KeyK: ['k'], KeyL: ['l', 'L'], KeyZ: ['z', 'Z'],
  KeyX: ['x'], KeyC: ['c', 'C'], KeyV: ['v', 'V'], KeyB: ['b', 'B'],
  KeyN: ['n'], KeyM: ['m'],
};
const toneNoteName = (midi: number) => {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return names[midi % 12] + (Math.floor(midi / 12) - 1);
};
const noteName = (midi: number) => {
  const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  return names[midi % 12] + (Math.floor(midi / 12) - 1);
};
const isBlack = (midi: number) => !WHITE_PITCHES.has(midi % 12);
const fmtTime = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const keyLabel=(code:string)=>({Backquote:'`',Minus:'-',Equal:'=',BracketLeft:'[',BracketRight:']',Backslash:'\\\\',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',NumpadAdd:'Num +',NumpadSubtract:'Num −',NumpadMultiply:'Num *',NumpadDivide:'Num /',NumpadDecimal:'Num .',NumpadEnter:'Num ↵',NumpadEqual:'Num =',NumpadComma:'Num ,',PageUp:'PgUp',PageDown:'PgDn'} as Record<string,string>)[code] ?? code.replace('Key','').replace('Digit','').replace('Numpad','Num ');

function lowerBound(notes: NoteEvent[], time: number): number {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (notes[middle].time < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

type Difficulty = 'easy' | 'normal' | 'hard';

function simplifyNoteSet(notes: NoteEvent[], tracks: MidiTrackInfo[], difficulty: Difficulty): NoteEvent[] {
  if (difficulty === 'hard') return notes;
  const limit = difficulty === 'easy' ? 3 : 5;
  const percussionTracks = new Set(tracks.filter(track => track.percussion).map(track => track.id));
  const byTrack = new Map<string, NoteEvent[]>();
  notes.forEach(note => { const group = byTrack.get(note.trackId) ?? []; group.push(note); byTrack.set(note.trackId, group); });
  const kept = new Set<number>();
  byTrack.forEach((trackNotes, trackId) => {
    if (percussionTracks.has(trackId)) { trackNotes.forEach(note => kept.add(note.id)); return; }
    trackNotes.sort((a, b) => a.time - b.time || a.midi - b.midi);
    let cluster: NoteEvent[] = [];
    const flush = () => {
      if (!cluster.length) return;
      if (cluster.length <= limit) cluster.forEach(note => kept.add(note.id));
      else {
        const ranked = [...cluster].sort((a, b) => (b.velocity * 0.55 + Math.min(b.duration, 2) * 0.12 + b.midi / 127 * 0.08) - (a.velocity * 0.55 + Math.min(a.duration, 2) * 0.12 + a.midi / 127 * 0.08));
        const chosen = new Set<number>([cluster[0].id, cluster[cluster.length - 1].id]);
        for (const note of ranked) { if (chosen.size >= limit) break; chosen.add(note.id); }
        chosen.forEach(id => kept.add(id));
      }
      cluster = [];
    };
    trackNotes.forEach(note => { if (cluster.length && note.time - cluster[0].time > 0.04) flush(); cluster.push(note); });
    flush();
  });
  return notes.filter(note => kept.has(note.id));
}

function visibleNotes(song: Song, position: number): NoteEvent[] {
  const start = lowerBound(song.notes, position - 0.4);
  let end = start;
  while (end < song.notes.length && song.notes[end].time <= position + 5.5) end += 1;
  return song.notes.slice(start, end);
}

const TRACK_DRUM_KEYWORDS = /\b(drum|drums|percussion|percs|kit|rhythm section)\b/i;
const TRACK_INSTRUMENT_KEYWORDS: Array<[RegExp, string]> = [
  [/\b(lute|ukulele|uke)\b/i, 'acoustic_guitar_nylon'],
  [/\bmandolin\b/i, 'banjo'],
  [/\bdulcimer\b/i, 'dulcimer'],
  [/\bsitar\b/i, 'sitar'],
  [/\bkoto\b/i, 'koto'],
  [/\bbanjo\b/i, 'banjo'],
  [/\bmetal guitar|distortion|heavy guitar\b/i, 'distortion_guitar'],
  [/\boverdriven guitar|lead guitar\b/i, 'overdriven_guitar'],
  [/\b(clean electric guitar|electric guitar|clean guitar)\b/i, 'electric_guitar_clean'],
  [/\b(jazz guitar)\b/i, 'electric_guitar_jazz'],
  [/\b(muted guitar|mute guitar)\b/i, 'electric_guitar_muted'],
  [/\b(acoustic guitar|steel guitar)\b/i, 'acoustic_guitar_steel'],
  [/\bguitar\b/i, 'acoustic_guitar_nylon'],
];
const resolveTrackSoundfont = (name: string, instrumentName: string, programNumber: number) => {
  const label = `${name} ${instrumentName}`;
  for (const [pattern, soundfontName] of TRACK_INSTRUMENT_KEYWORDS) {
    if (pattern.test(label)) return soundfontName;
  }
  return GM_INSTRUMENTS[programNumber >= 0 && programNumber < 128 ? programNumber : 0];
};

function parseMidi(buffer: ArrayBuffer, fileName: string): Song {
  const midi = new Midi(buffer);
  const allNotes: NoteEvent[] = [];
  const pedalEvents: PedalEvent[] = [];
  const tracks: MidiTrackInfo[] = [];
  const hasProgramMetadata = midi.tracks.some(item => Number(item.instrument?.number ?? 0) !== 0);
  let id = 0;
  midi.tracks.forEach((track, trackIndex) => {
    const trackId = `track-${trackIndex}`;
    const name = track.name?.trim() || `Track ${trackIndex + 1}`;
    const instrument = track.instrument;
    const programNumber = Number.isFinite(instrument?.number) ? instrument.number : -1;
    const family = String(instrument?.family || 'Other');
    const rawInstrumentName = String(instrument?.name || family);
    const percussion = Boolean(instrument?.percussion) || track.channel === 9 || TRACK_DRUM_KEYWORDS.test(name);
    const soundfontInstrument = resolveTrackSoundfont(name, rawInstrumentName, programNumber);
    const pianoKeyword = /\b(piano|keys?|keyboard|electric\s*piano|rhodes|clavinet)\b/i.test(name)
      || (hasProgramMetadata && /\b(piano|keys?|keyboard|electric\s*piano|rhodes|clavinet)\b/i.test(rawInstrumentName));
    const gmPiano = (programNumber >= 0 && programNumber <= 7 && (programNumber > 0 || hasProgramMetadata))
      || (hasProgramMetadata && family.trim().toLowerCase() === 'piano');
    const isPiano = !percussion && (gmPiano || pianoKeyword);
    const instrumentName = percussion ? 'Drum Kit'
      : !hasProgramMetadata && programNumber === 0 && !pianoKeyword
        ? soundfontInstrument.replace(/_/g, ' ')
        : rawInstrumentName || soundfontInstrument.replace(/_/g, ' ');
    tracks.push({
      id: trackId, name, instrumentName, soundfontInstrument,
      programNumber, family, percussion, channel: track.channel, noteCount: track.notes.length,
      defaultRole: isPiano ? 'piano' : 'band',
    });
    (track.controlChanges[64] ?? []).forEach(event => pedalEvents.push({ time: event.time, value: event.value }));
    track.notes.forEach(note => allNotes.push({
      id: id++, midi: note.midi, name: noteName(note.midi), time: note.time,
      duration: note.duration, velocity: note.velocity, track: name, trackId,
    }));
  });
  // Preserve every non-piano instrument as backing; never promote guitars or other GM voices to piano.
  const roleByTrack = new Map(tracks.map(track => [track.id, track.defaultRole]));
  const pianoNotes = allNotes.filter(note => roleByTrack.get(note.trackId) === 'piano');
  const backingNotes = allNotes.filter(note => roleByTrack.get(note.trackId) === 'band');
  pianoNotes.sort((a, b) => a.time - b.time || a.midi - b.midi);
  backingNotes.sort((a, b) => a.time - b.time || a.midi - b.midi);
  pedalEvents.sort((a, b) => a.time - b.time);
  const last = allNotes.reduce((finish, note) => Math.max(finish, note.time + note.duration), 0);
  return {
    name: fileName.replace(/\\.(mid|midi)$/i, ''),
    duration: Math.max(midi.duration, last),
    bpm: Math.round(midi.header.tempos[0]?.bpm ?? 120),
    notes: pianoNotes, backingNotes, allNotes, tracks, pedalEvents,
  };
}

function App() {
  const [song, setSong] = useState<Song | null>(null);
  const [mode, setMode] = useState<Mode>('follow');
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [guideIndex, setGuideIndex] = useState(0);
  const [hits, setHits] = useState<Record<number, HitState>>({});
  const [pressed, setPressed] = useState<Set<number>>(new Set());
  const [showMap, setShowMap] = useState(false);
  const [keyboardLayout, setKeyboardLayout] = useState<KeyboardLayout>('full');
  const [focusMode, setFocusMode] = useState(false);
  const appShellRef = useRef<HTMLElement>(null);
  const [muted, setMuted] = useState(false);
  const [echoEnabled, setEchoEnabled] = useState(true);
  const [sustainPedal, setSustainPedal] = useState(false);
  const [autoPedal, setAutoPedal] = useState(false);
  const [audioStatus, setAudioStatus] = useState('Preparing grand piano…');
  const [message, setMessage] = useState('Load a MIDI file to begin your session');
  const [speed, setSpeed] = useState(1);
  const [tonePreset, setTonePreset] = useState<TonePreset>('warm-grand');
  const [showTracks, setShowTracks] = useState(false);
  const [trackRoles, setTrackRoles] = useState<Record<string, TrackRole>>({});
  const [backingVolume, setBackingVolume] = useState(100);
  const [backingLoadStates, setBackingLoadStates] = useState<Record<string, BackingLoadState>>({});
  const [showSettings, setShowSettings] = useState(false);
  const [masterVolume, setMasterVolume] = useState(80);
  const [reverbAmount, setReverbAmount] = useState(32);
  const [toneLow, setToneLow] = useState(2);
  const [toneMid, setToneMid] = useState(1.5);
  const [toneHigh, setToneHigh] = useState(-2.5);
  const [soundfontUrl, setSoundfontUrl] = useState('https://d-buckner.github.io/salamander-piano/');
  const [customSoundfontUrl, setCustomSoundfontUrl] = useState('https://d-buckner.github.io/salamander-piano/');
  const fileInput = useRef<HTMLInputElement>(null);
  const synth = useRef<Tone.PolySynth | null>(null);
  const bandSynth = useRef<Tone.PolySynth | null>(null);
  const bassSynth = useRef<Tone.PolySynth | null>(null);
  const padSynth = useRef<Tone.PolySynth | null>(null);
  const bandGain = useRef<Tone.Gain | null>(null);
  const bandRoomSend = useRef<Tone.Gain | null>(null);
  const bandRoom = useRef<Tone.Reverb | null>(null);
  const sampledBacking = useRef<Map<string, BackingTrackAudio>>(new Map());
  const backingVelocity = useRef<Map<string, number>>(new Map());
  const drumKick = useRef<Tone.MembraneSynth | null>(null);
  const drumNoise = useRef<Tone.NoiseSynth | null>(null);
  const piano = useRef<Piano | null>(null);
  const reverb = useRef<Tone.Reverb | null>(null);
  const electroReverb = useRef<Tone.Reverb | null>(null);
  const warmRoomReturn = useRef<Tone.Gain | null>(null);
  const electroRoomReturn = useRef<Tone.Gain | null>(null);
  const echoDelay = useRef<Tone.FeedbackDelay | null>(null);
  const toneEq = useRef<Tone.EQ3 | null>(null);
  const glueCompressor = useRef<Tone.Compressor | null>(null);
  const reverbFilter = useRef<Tone.Filter | null>(null);
  const reverbReturn = useRef<Tone.Gain | null>(null);
  const delayReturn = useRef<Tone.Gain | null>(null);
  const startedAt = useRef(0);
  const offsetAtStart = useRef(0);
  const guideIndexRef = useRef(0);
  const hitsRef = useRef<Record<number, HitState>>({});
  const positionRef = useRef(0);
  const heldRef = useRef<Set<number>>(new Set());
  const pressedCodesRef = useRef<Map<string, number>>(new Map());
  const playedNotesRef = useRef<Set<number>>(new Set());
  const playbackIndexRef = useRef(0);
  const judgementIndexRef = useRef(0);
  const pedalIndexRef = useRef(0);
  const rafRef = useRef<number>(0);
  const practiceNotes = useMemo(() => song ? simplifyNoteSet(song.notes, song.tracks, difficulty) : [], [song, difficulty]);
  const practiceAllNotes = useMemo(() => song ? simplifyNoteSet(song.allNotes, song.tracks, difficulty) : [], [song, difficulty]);
  const noteGroup = useMemo(() => {
    if (!song) return [] as NoteEvent[][];
    const groups: NoteEvent[][] = [];
    practiceNotes.forEach(note => {
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && Math.abs(lastGroup[0].time - note.time) < 0.035) lastGroup.push(note);
      else groups.push([note]);
    });
    return groups;
  }, [practiceNotes]);
  const currentGroup = noteGroup[guideIndex] ?? [];
  const toggleFocusMode = useCallback(async () => {
    if (focusMode) {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
      setFocusMode(false);
      return;
    }
    try {
      await appShellRef.current?.requestFullscreen();
      setFocusMode(true);
    } catch {
      // Keep a CSS-only focus view available when browser fullscreen is denied.
      setFocusMode(true);
    }
  }, [focusMode]);

  useEffect(() => {
    const syncFullscreen = () => setFocusMode(Boolean(document.fullscreenElement));
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && focusMode && !document.fullscreenElement) setFocusMode(false);
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [focusMode]);

  const totalHits = Object.values(hits).filter(v => v === 'hit').length;
  const totalMisses = Object.values(hits).filter(v => v === 'miss').length;
  const judgedCount = totalHits + totalMisses;
  const accuracy = judgedCount ? Math.round(totalHits / judgedCount * 100) : 100;
  const currentNotes = useMemo(() => song ? visibleNotes({ ...song, notes: practiceNotes }, position) : [], [song, practiceNotes, position]);
  // Render the complete 88-key piano at once: MIDI note 21 (A0) through 108 (C8).
  const visibleKeys = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i);
  const keyCount = visibleKeys.filter(n => !isBlack(n)).length;
  const whiteKeyWidth = 100 / keyCount;
  const blackKeyWidth = whiteKeyWidth * 0.62;

  useEffect(() => {
    // Shared tone-shaping chain: gentle body/presence lift, softened top, then light glue.
    // EQ3's 200 Hz low shelf warms the soundboard; its mid band adds a singing, intimate voice.
    const eq = new Tone.EQ3({
      low: 2,
      mid: 1.5,
      high: -2.5,
      lowFrequency: 200,
      highFrequency: 6500,
    });
    // Slow, low-ratio compression rounds peaks without flattening the piano's dynamics.
    const compressor = new Tone.Compressor({
      threshold: -20,
      ratio: 2,
      attack: 0.035,
      release: 0.25,
      knee: 12,
    });
    const dry = new Tone.Gain(0.92).toDestination();
    const warmRoomBus = new Tone.Gain(0.1).toDestination();
    const electroRoomBus = new Tone.Gain(0).toDestination();
    const delayBus = new Tone.Gain(0.035).toDestination();
    const room = new Tone.Reverb({ decay: 3.4, preDelay: 0.03, wet: 1 });
    const electroRoom = new Tone.Reverb({ decay: 1.0, preDelay: 0.008, wet: 1 });
    const roomFilter = new Tone.Filter(3500, 'lowpass', -12);
    const electroRoomFilter = new Tone.Filter(10000, 'lowpass', -12);
    const delay = new Tone.FeedbackDelay({ delayTime: 0.28, feedback: 0.16, wet: 1 });
    room.connect(roomFilter);
    roomFilter.connect(warmRoomBus);
    electroRoom.connect(electroRoomFilter);
    electroRoomFilter.connect(electroRoomBus);
    delay.connect(delayBus);
    eq.connect(compressor);
    compressor.connect(dry);
    compressor.connect(room);
    compressor.connect(electroRoom);
    compressor.connect(delay);
    toneEq.current = eq;
    glueCompressor.current = compressor;
    reverbFilter.current = roomFilter;
    reverb.current = room;
    electroReverb.current = electroRoom;
    warmRoomReturn.current = warmRoomBus;
    electroRoomReturn.current = electroRoomBus;
    echoDelay.current = delay;
    delayReturn.current = delayBus;
    // Match the piano dry path level (0.92) so backing instruments are not quieter by default.
    const accompanimentGain = new Tone.Gain(0.92).toDestination();
    const roomSend = new Tone.Gain(0.16);
    const backingRoom = new Tone.Reverb({ decay: 1.8, preDelay: 0.025, wet: 1 });
    roomSend.connect(backingRoom);
    backingRoom.connect(accompanimentGain);
    bandRoomSend.current = roomSend;
    bandRoom.current = backingRoom;
    const accompaniment = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'triangle' }, envelope: { attack: 0.035, decay: 0.25, sustain: 0.48, release: 0.8 }, volume: 0 });
    accompaniment.connect(accompanimentGain);
    const bassVoice = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'sine' }, envelope: { attack: 0.012, decay: 0.18, sustain: 0.5, release: 0.22 }, volume: 0 }).connect(accompanimentGain);
    const padVoice = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'sine' }, envelope: { attack: 0.22, decay: 0.35, sustain: 0.52, release: 1.1 }, volume: 0 }).connect(accompanimentGain);
    bassSynth.current = bassVoice;
    padSynth.current = padVoice;
    const kick = new Tone.MembraneSynth({ pitchDecay: 0.025, octaves: 5, oscillator: { type: 'sine' }, envelope: { attack: 0.001, decay: 0.32, sustain: 0.01, release: 0.25 } }).connect(accompanimentGain);
    const noise = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.09, sustain: 0 } }).connect(accompanimentGain);
    bandSynth.current = accompaniment;
    bandGain.current = accompanimentGain;
    drumKick.current = kick;
    drumNoise.current = noise;
    const fallback = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.008, decay: 0.18, sustain: 0.24, release: 0.7 },
      volume: -8,
    });
    fallback.connect(eq);
    synth.current = fallback;
    const instrument = new Piano({
      url: soundfontUrl,
      velocities: 8,
      minNote: LOW,
      maxNote: HIGH,
      maxPolyphony: 128,
      onLoadProgress: progress => setAudioStatus(`SALAMANDER CONCERT · ${Math.round(progress * 100)}% LOADED`),
      onPlayable: () => setAudioStatus('SALAMANDER GRAND READY · QUALITY UPGRADING'),
    });
    instrument.connect(eq);
    piano.current = instrument;
    void instrument.load().catch(() => setAudioStatus('Synth fallback active · piano samples unavailable'));
    return () => {
      instrument.dispose();
      fallback.dispose();
      accompaniment.dispose();
      bassVoice.dispose();
      padVoice.dispose();
      accompanimentGain.dispose();
      roomSend.dispose();
      backingRoom.dispose();
      sampledBacking.current.forEach(({ sampler, panner }) => { sampler.stop(); panner.dispose(); });
      sampledBacking.current.clear();
      backingVelocity.current.clear();
      bandRoomSend.current = null;
      bandRoom.current = null;
      kick.dispose();
      noise.dispose();
      bandSynth.current = null;
      bassSynth.current = null;
      padSynth.current = null;
      bandGain.current = null;
      drumKick.current = null;
      drumNoise.current = null;
      room.dispose();
      electroRoom.dispose();
      roomFilter.dispose();
      electroRoomFilter.dispose();
      delay.dispose();
      compressor.dispose();
      eq.dispose();
      dry.dispose();
      warmRoomBus.dispose();
      electroRoomBus.dispose();
      delayBus.dispose();
      piano.current = null;
      synth.current = null;
      reverb.current = null;
      electroReverb.current = null;
      warmRoomReturn.current = null;
      electroRoomReturn.current = null;
      echoDelay.current = null;
      toneEq.current = null;
      glueCompressor.current = null;
      reverbFilter.current = null;
      reverbReturn.current = null;
      delayReturn.current = null;
      cancelAnimationFrame(rafRef.current);
    };
  }, [soundfontUrl]);

  useEffect(() => { Tone.Destination.volume.value = muted || masterVolume === 0 ? -Infinity : 20 * Math.log10(masterVolume / 100); }, [muted, masterVolume]);
  useEffect(() => { bandGain.current?.gain.rampTo(0.92 * backingVolume / 100, 0.08); }, [backingVolume]);

  // Load only the Soundfont programs present on active backing tracks. smplr uses the
  // same raw Web Audio context as Tone.Transport, so scheduled audioTime values stay aligned.
  useEffect(() => {
    if (!song) return;
    let cancelled = false;
    const tracks = song.tracks.filter(track => (trackRoles[track.id] ?? track.defaultRole) === 'band');
    const wanted = new Set(tracks.map(track => track.id));
    tracks.forEach(track => {
      const program = Math.max(0, Math.min(127, track.programNumber));
      const key = track.percussion ? 'gm-percussion-kit' : track.soundfontInstrument || GM_INSTRUMENTS[program] || 'acoustic_grand_piano';
      const existing = sampledBacking.current.get(track.id);
      if (existing && existing.instrumentKey !== key) {
        existing.sampler.stop(); existing.panner.dispose(); sampledBacking.current.delete(track.id);
      }
    });
    sampledBacking.current.forEach(({ sampler, panner }, id) => {
      if (!wanted.has(id)) { sampler.stop(); panner.dispose(); sampledBacking.current.delete(id); }
    });
    setBackingLoadStates(current => {
      const next = { ...current };
      song.tracks.forEach(track => {
        if ((trackRoles[track.id] ?? track.defaultRole) !== 'band') delete next[track.id];
        else if (!sampledBacking.current.has(track.id)) next[track.id] = 'loading';
      });
      return next;
    });
    if (!tracks.length) return;
    void (async () => {
      try {
        const { Soundfont, DrumMachine } = await import('smplr');
        const context = Tone.getContext().rawContext as unknown as AudioContext;
        await Promise.all(tracks.map(async (track, index) => {
          if (cancelled || sampledBacking.current.has(track.id)) return;
          const program = Math.max(0, Math.min(127, track.programNumber));
          const instrument = track.percussion ? 'gm-percussion-kit' : track.soundfontInstrument || GM_INSTRUMENTS[program] || 'acoustic_grand_piano';
          const label = `${track.family} ${track.instrumentName}`.toLowerCase();
          const pan = track.percussion || /bass/i.test(label) ? 0
            : /string|choir|ensemble|pad/i.test(label) ? (index % 2 ? 0.58 : -0.58)
            : /guitar|brass|sax/i.test(label) ? (index % 2 ? 0.28 : -0.28)
            : (index % 2 ? 0.14 : -0.14);
          const panner = new Tone.Panner(pan);
          panner.connect(bandGain.current!);
          panner.connect(bandRoomSend.current!);
          try {
            const sampler = (track.percussion
              ? DrumMachine(context, { instrument: 'TR-808', destination: panner.input })
              : Soundfont(context, {
                instrument,
                kit: 'FluidR3_GM',
                destination: panner.input,
                volume: 127,
                notesToLoad: { notes: Array.from(new Set(song.allNotes.filter(note => note.trackId === track.id).map(note => note.midi))), fallback: 'nearest' },
              })) as unknown as SampledVoice;
            sampledBacking.current.set(track.id, { sampler, panner, instrumentKey: instrument, ready: false, percussion: track.percussion });
            await sampler.ready;
            if (cancelled) { sampler.stop(); panner.dispose(); sampledBacking.current.delete(track.id); return; }
            const loaded = sampledBacking.current.get(track.id);
            if (loaded) loaded.ready = true;
            setBackingLoadStates(current => ({ ...current, [track.id]: 'ready' }));
          } catch {
            panner.dispose();
            sampledBacking.current.delete(track.id);
            if (!cancelled) setBackingLoadStates(current => ({ ...current, [track.id]: 'fallback' }));
          }
        }));
      } catch {
        if (!cancelled) setBackingLoadStates(current => {
          const next = { ...current };
          tracks.forEach(track => { next[track.id] = 'fallback'; });
          return next;
        });
      }
    })();
    return () => {
      cancelled = true;
      tracks.forEach(track => {
        const pending = sampledBacking.current.get(track.id);
        if (pending && !pending.ready) {
          pending.sampler.stop(); pending.panner.dispose(); sampledBacking.current.delete(track.id);
        }
      });
    };
  }, [song?.tracks, trackRoles]);

  useEffect(() => {
    const amount = echoEnabled ? reverbAmount / 100 : 0;
    const electro = tonePreset === 'electro-swing';
    warmRoomReturn.current?.gain.rampTo(electro ? 0 : amount * 0.28, 0.12);
    electroRoomReturn.current?.gain.rampTo(electro ? amount * 0.15 : 0, 0.12);
    if (delayReturn.current) delayReturn.current.gain.rampTo(electro ? amount * 0.025 : amount * 0.14, 0.12);
  }, [echoEnabled, reverbAmount, tonePreset]);

  useEffect(() => {
    const eq = toneEq.current;
    const compressor = glueCompressor.current;
    if (!eq || !compressor) return;
    if (tonePreset === 'electro-swing') {
      eq.low.value = toneLow;
      eq.lowFrequency.value = 250;
      eq.mid.value = toneMid;
      eq.high.value = toneHigh;
      eq.highFrequency.value = 10000;
      compressor.attack.value = 0.012;
      compressor.ratio.value = 3.5;
      compressor.release.value = 0.1;
      compressor.threshold.value = -18;
      compressor.knee.value = 8;
    } else {
      eq.low.value = toneLow;
      eq.lowFrequency.value = 200;
      eq.mid.value = toneMid;
      eq.high.value = toneHigh;
      eq.highFrequency.value = 6500;
      compressor.attack.value = 0.035;
      compressor.ratio.value = 2;
      compressor.release.value = 0.25;
      compressor.threshold.value = -20;
      compressor.knee.value = 12;
    }
  }, [tonePreset, toneLow, toneMid, toneHigh]);

  const stopClock = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    sampledBacking.current.forEach(({ sampler }) => sampler.stop());
    // The Web Audio clock continues when the browser throttles background-tab animation frames.
    Tone.Transport.stop();
    Tone.Transport.cancel(0);
    setPlaying(false);
  }, []);

  const resetSession = useCallback(() => {
    stopClock();
    setPosition(0);
    positionRef.current = 0;
    setGuideIndex(0);
    guideIndexRef.current = 0;
    setHits({});
    hitsRef.current = {};
    setPressed(new Set());
    heldRef.current.clear();
    pressedCodesRef.current.clear();
    playedNotesRef.current.clear();
    playbackIndexRef.current = 0;
    judgementIndexRef.current = 0;
    pedalIndexRef.current = 0;
    piano.current?.pedalUp();
    setSustainPedal(false);
  }, [stopClock]);

  const loadFile = useCallback(async (file?: File) => {
    if (!file) return;
    if (!/\.midi?$/i.test(file.name)) { setMessage('Please choose a .mid or .midi file'); return; }
    try {
      const parsed = parseMidi(await file.arrayBuffer(), file.name);
      if (!parsed.allNotes.length) { setMessage('This MIDI file contains no playable notes'); return; }
      setSong(parsed);
      setTrackRoles(Object.fromEntries(parsed.tracks.map(track => [track.id, track.defaultRole])));
      setMode('follow');
      setPosition(0);
      positionRef.current = 0;
      setGuideIndex(0);
      guideIndexRef.current = 0;
      setHits({});
      hitsRef.current = {};
      stopClock();
      playedNotesRef.current.clear();
      playbackIndexRef.current = 0;
      judgementIndexRef.current = 0;
      pedalIndexRef.current = 0;
      piano.current?.pedalUp();
      setSustainPedal(false);
      setMessage(`Loaded ${parsed.notes.length.toLocaleString()} notes across ${parsed.tracks.length || 1} track(s)`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to read this MIDI file');
    }
  }, [stopClock]);

  const shapeVelocity = useCallback((rawVelocity: number) => {
    const normalized = Math.max(0.02, Math.min(1, rawVelocity));
    if (tonePreset === 'electro-swing') return Math.max(0.35, Math.min(1, Math.pow(normalized, 0.75)));
    const microVariation = 1 + (Math.random() * 0.036 - 0.018);
    return Math.max(0.025, Math.min(1, Math.pow(normalized, 1.3) * microVariation));
  }, [tonePreset]);

  const playBackingNote = useCallback((note: NoteEvent, audioTime: number) => {
    const track = song?.tracks.find(item => item.id === (note as NoteEvent & { trackId?: string }).trackId);
    const role = track ? (trackRoles[track.id] ?? track.defaultRole) : 'band';
    if (role !== 'band') return;
    const previousVelocity = backingVelocity.current.get(note.trackId) ?? note.velocity;
    const smoothedVelocity = previousVelocity * 0.62 + note.velocity * 0.38;
    backingVelocity.current.set(note.trackId, smoothedVelocity);
    const velocity = Math.max(0.06, Math.min(1, smoothedVelocity));
    const sampled = sampledBacking.current.get(note.trackId);
    if (sampled?.ready) {
      try {
      if (sampled.percussion) {
        const drumKind = note.midi === 35 || note.midi === 36 ? 'kick'
          : note.midi === 37 || (note.midi >= 38 && note.midi <= 40) ? 'snare'
          : note.midi === 42 || note.midi === 44 || note.midi === 46 ? 'hat'
          : note.midi >= 41 && note.midi <= 50 ? 'tom'
          : note.midi === 49 || note.midi === 57 ? 'crash'
          : note.midi === 51 || note.midi === 59 ? 'ride'
          : 'snare';
        const groups = (sampled.sampler as unknown as { getGroupNames?: () => string[] }).getGroupNames?.() ?? [];
        const candidates: Record<string, RegExp> = {
          kick: /kick|bass.?drum/i, snare: /snare|rim/i, hat: /hi.?hat|hat/i,
          tom: /tom/i, crash: /crash|cymbal/i, ride: /ride|cymbal/i,
        };
        const group = groups.find(name => candidates[drumKind].test(name)) ?? groups.find(name => /snare|kick/i.test(name)) ?? groups[0] ?? 'snare';
        sampled.sampler.start({ note: group, time: audioTime, velocity: Math.round(velocity * 127) });
      } else {
        sampled.sampler.start({
          note: note.midi,
          time: audioTime,
          duration: Math.max(0.06, Math.min(note.duration, 8)),
          velocity: Math.round(velocity * 127),
        });
      }
        return;
      } catch {
        // A missing sample/group falls through to the guaranteed Tone.js voice.
        setBackingLoadStates(current => ({ ...current, [note.trackId]: 'fallback' }));
      }
    }
    if (track?.percussion) {
      // Offline fallback for General MIDI percussion note numbers: 35–36 kick, 37–40 snare/side-stick,
      // 42/44/46 closed/pedal/open hi-hat. Use short noise bursts for cymbals.
      if (note.midi === 35 || note.midi === 36) {
        drumKick.current?.triggerAttackRelease('C1', '8n', audioTime, velocity);
      } else {
        const duration = note.midi === 46 ? '8n' : note.midi === 42 || note.midi === 44 ? '32n' : '16n';
        drumNoise.current?.triggerAttackRelease(duration, audioTime, velocity * (note.midi === 42 || note.midi === 44 ? 0.48 : 0.72));
      }
      return;
    }
    const pitch = toneNoteName(note.midi);
    const instrumentLabel = `${track?.family || ''} ${track?.instrumentName || ''}`;
    const isBass = /bass/i.test(instrumentLabel) || note.midi < 48;
    const voice = isBass ? bassSynth.current : /string|pad|choir|ensemble/i.test(instrumentLabel) ? padSynth.current : bandSynth.current;
    voice?.triggerAttackRelease(pitch, Math.max(0.08, Math.min(note.duration, 2.5)), audioTime, velocity);
  }, [song, trackRoles]);

  const playSound = useCallback(async (midi: number, velocity = 0.8) => {
    await Tone.start();
    const shapedVelocity = shapeVelocity(velocity);
    if (piano.current?.loaded) {
      piano.current.keyDown({ note: toneNoteName(midi), velocity: shapedVelocity });
    } else {
      synth.current?.triggerAttackRelease(toneNoteName(midi), 0.42, Tone.now(), shapedVelocity);
    }
  }, [shapeVelocity]);

  const playFollowBridge = useCallback((from: number, to: number) => {
    if (to <= from) return;
    cancelAnimationFrame(rafRef.current);
    sampledBacking.current.forEach(({ sampler }) => sampler.stop());
    void Tone.start().then(() => {
      Tone.Transport.stop();
      Tone.Transport.cancel(0);
      Tone.Transport.seconds = from;
      practiceAllNotes.forEach(note => {
        const role = trackRoles[note.trackId] ?? song.tracks.find(track => track.id === note.trackId)?.defaultRole;
        if (role === 'band' && note.time >= from && note.time < to) {
          Tone.Transport.schedule(audioTime => playBackingNote(note, audioTime), note.time);
        }
      });
      Tone.Transport.scheduleOnce(() => {
        Tone.Transport.stop();
        Tone.Transport.cancel(0);
        positionRef.current = to;
        setPosition(to);
        if (to >= (song?.duration ?? 0)) {
          setMessage('Beautiful performance — piece completed!');
          setPlaying(false);
        } else {
          setMessage('Your turn — play the highlighted notes');
        }
      }, to);
      Tone.Transport.start();
    });
    const started = performance.now();
    const tick = () => {
      const next = Math.min(to, from + ((performance.now() - started) / 1000) * speed);
      positionRef.current = next;
      setPosition(next);
      if (next < to) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [song, practiceAllNotes, trackRoles, playBackingNote, speed]);

  const markHit = useCallback((noteId: number, state: HitState) => {
    const next = { ...hitsRef.current, [noteId]: state };
    hitsRef.current = next;
    setHits(next);
  }, []);

  const pressNote = useCallback(async (midi: number) => {
    if (midi < LOW || midi > HIGH || heldRef.current.has(midi)) return;
    heldRef.current.add(midi);
    setPressed(new Set(heldRef.current));
    await playSound(midi);
    if (!song || mode === 'free' || mode === 'tutorial') return;
    if (mode === 'follow') {
      const group = noteGroup[guideIndexRef.current] ?? [];
      const match = group.find(note => note.midi === midi && hitsRef.current[note.id] !== 'hit');
      if (match) {
        markHit(match.id, 'hit');
        const remaining = group.filter(note => note.id !== match.id && hitsRef.current[note.id] !== 'hit');
        if (!remaining.length) {
          const nextIndex = guideIndexRef.current + 1;
          guideIndexRef.current = nextIndex;
          setGuideIndex(nextIndex);
          const nextTime = noteGroup[nextIndex]?.[0]?.time ?? song.duration;
          if (nextIndex >= noteGroup.length) {
            positionRef.current = nextTime;
            setPosition(nextTime);
            setMessage('Beautiful performance — piece completed!');
            stopClock();
          } else {
            playFollowBridge(positionRef.current, nextTime);
          }
        }
      } else {
        setMessage('Try the highlighted note');
      }
    } else {
      const candidates = practiceNotes.filter(note => hitsRef.current[note.id] === undefined && Math.abs(note.time - positionRef.current) <= 0.24 && note.midi === midi);
      if (candidates.length) markHit(candidates[0].id, 'hit');
    }
  }, [song, practiceNotes, mode, noteGroup, playSound, markHit, stopClock, playFollowBridge]);

  const releaseNote = useCallback((midi: number) => {
    piano.current?.keyUp({ note: toneNoteName(midi) });
    heldRef.current.delete(midi);
    setPressed(new Set(heldRef.current));
  }, []);

  const startClock = useCallback(() => {
    if (!song) return;
    startedAt.current = performance.now();
    offsetAtStart.current = positionRef.current;
    setPlaying(true);
    void Tone.start().then(() => {
      // Schedule the complete performance against the audio clock, not requestAnimationFrame.
      // Browsers throttle RAF heavily in background tabs, but Web Audio scheduling keeps running.
      Tone.Transport.stop();
      Tone.Transport.cancel(0);
      sampledBacking.current.forEach(({ sampler }) => sampler.stop());
      Tone.Transport.bpm.value = 120 * speed;
      Tone.Transport.seconds = positionRef.current;
      if (mode === 'score' || mode === 'tutorial') {
        practiceAllNotes.forEach(note => {
          const trackRole = trackRoles[note.trackId] ?? song.tracks.find(track => track.id === note.trackId)?.defaultRole;
          if (trackRole === 'band' && note.time >= positionRef.current - 0.025) {
            Tone.Transport.schedule(audioTime => playBackingNote(note, audioTime), note.time);
          }
        });
        if (autoPedal) song.pedalEvents.forEach(event => {
          if (event.time >= positionRef.current - 0.025) {
            Tone.Transport.schedule(audioTime => {
              if (event.value >= 0.5) piano.current?.pedalDown({ time: audioTime });
              else piano.current?.pedalUp({ time: audioTime });
            }, event.time);
          }
        });
        practiceNotes.forEach(note => {
          if (note.time >= positionRef.current - 0.025 && !playedNotesRef.current.has(note.id)) {
            Tone.Transport.schedule(audioTime => {
              playedNotesRef.current.add(note.id);
              if (piano.current?.loaded) {
                const noteNameForAudio = toneNoteName(note.midi);
                piano.current.keyDown({ note: noteNameForAudio, time: audioTime, velocity: shapeVelocity(note.velocity) });
                piano.current.keyUp({ note: noteNameForAudio, time: audioTime + Math.max(0.08, note.duration) });
              } else {
                synth.current?.triggerAttackRelease(toneNoteName(note.midi), Math.max(0.08, note.duration), audioTime, shapeVelocity(note.velocity));
              }
            }, note.time);
          }
        });
      }
      Tone.Transport.start();
    });
    const tick = () => {
      const previous = positionRef.current;
      const next = offsetAtStart.current + ((performance.now() - startedAt.current) / 1000) * speed;
      const clamped = Math.min(song.duration, next);
      // Audio events are scheduled on Tone.Transport above; this loop only paints UI state.
      if (autoPedal && (mode === 'score' || mode === 'tutorial')) {
        while (pedalIndexRef.current < song.pedalEvents.length && song.pedalEvents[pedalIndexRef.current].time <= clamped) {
          const pedal = song.pedalEvents[pedalIndexRef.current++];
          if (pedal.time >= previous - 0.025) setSustainPedal(pedal.value >= 0.5);
        }
        while (playbackIndexRef.current < practiceNotes.length && practiceNotes[playbackIndexRef.current].time <= clamped) {
          const note = practiceNotes[playbackIndexRef.current++];
          if (note.time >= previous - 0.025) playedNotesRef.current.add(note.id);
        }
      }
      positionRef.current = clamped;
      setPosition(clamped);
      if (mode === 'score') {
        while (judgementIndexRef.current < practiceNotes.length && clamped > practiceNotes[judgementIndexRef.current].time + 0.25) {
          const note = practiceNotes[judgementIndexRef.current++];
          if (hitsRef.current[note.id] === undefined) markHit(note.id, 'miss');
        }
      }
      if (clamped >= song.duration) { piano.current?.pedalUp(); setSustainPedal(false); stopClock(); return; }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [song, practiceNotes, practiceAllNotes, mode, speed, markHit, stopClock, shapeVelocity, trackRoles, playBackingNote, autoPedal]);

  const togglePlayback = useCallback(() => {
    if (!song) return;
    if (playing) { stopClock(); return; }
    if (mode === 'follow') {
      const group = noteGroup[guideIndexRef.current];
      if (!group) { resetSession(); return; }
      setMessage('Your turn — play the highlighted notes');
      setPlaying(true);
      if (group[0].time > positionRef.current + 0.01) playFollowBridge(positionRef.current, group[0].time);
    } else {
      if (positionRef.current >= song.duration) resetSession();
      startClock();
    }
  }, [song, playing, mode, noteGroup, guideIndex, stopClock, resetSession, startClock, playFollowBridge]);

  useEffect(() => {
    if (!song || mode !== 'follow' || !playing) return;
    setMessage('Your turn — play the highlighted notes');
  }, [song, mode, playing, guideIndex]);

  useEffect(() => {
    const releaseHeld = (code: string) => {
      const midi = pressedCodesRef.current.get(code);
      if (midi !== undefined) { releaseNote(midi); pressedCodesRef.current.delete(code); }
    };
    const down = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof HTMLElement && ['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName)) return;
      if (event.code === 'Space') { event.preventDefault(); togglePlayback(); return; }
      if (event.code === 'Escape') { stopClock(); return; }
      if (keyboardLayout === 'roblox') {
        if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') return;
        const candidates = ROBLOX_BY_CODE.get(event.code);
        if (candidates?.length) {
          const binding = candidates.find(item => item.shifted === event.shiftKey) ?? candidates.find(item => !item.shifted);
          if (binding) { event.preventDefault(); pressedCodesRef.current.set(event.code, binding.midi); void pressNote(binding.midi); }
        }
        return;
      }
      if (event.shiftKey) return;
      const midi = mappedMidi.get(event.code);
      if (midi !== undefined) { event.preventDefault(); pressedCodesRef.current.set(event.code, midi); void pressNote(midi); }
    };
    const up = (event: KeyboardEvent) => {
      if (keyboardLayout === 'roblox' && (event.code === 'ShiftLeft' || event.code === 'ShiftRight')) {
        if (!event.getModifierState('Shift')) [...pressedCodesRef.current.keys()].forEach(releaseHeld);
        return;
      }
      releaseHeld(event.code);
    };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up);
    const blur = () => { heldRef.current.clear(); pressedCodesRef.current.clear(); setPressed(new Set()); };
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, [keyboardLayout, togglePlayback, stopClock, pressNote, releaseNote]);

  const seek = (next: number) => {
    const value = Math.max(0, Math.min(song?.duration ?? 0, next));
    positionRef.current = value;
    setPosition(value);
    playedNotesRef.current.clear();
    if (song) {
      playbackIndexRef.current = lowerBound(practiceNotes, value - 0.025);
      judgementIndexRef.current = lowerBound(practiceNotes, value - 0.25);
      pedalIndexRef.current = song.pedalEvents.findIndex(event => event.time >= value);
      if (pedalIndexRef.current < 0) pedalIndexRef.current = song.pedalEvents.length;
      if (autoPedal) {
        const pedalHeld = (song.pedalEvents.slice(0, pedalIndexRef.current).at(-1)?.value ?? 0) >= 0.5;
        if (pedalHeld) piano.current?.pedalDown(); else piano.current?.pedalUp();
        setSustainPedal(pedalHeld);
      }
    }
    if (mode === 'follow' && song) {
      const index = noteGroup.findIndex(group => group[0].time >= value);
      const nextIndex = index < 0 ? noteGroup.length : index;
      guideIndexRef.current = nextIndex;
      setGuideIndex(nextIndex);
      const targetTime = noteGroup[nextIndex]?.[0]?.time;
      if (playing && targetTime !== undefined && targetTime > value + 0.01) playFollowBridge(value, targetTime);
      else if (playing) { Tone.Transport.stop(); Tone.Transport.cancel(0); cancelAnimationFrame(rafRef.current); }
    } else if (playing) {
      stopClock();
      startClock();
    }
  };

  const changeMode = (next: Mode) => {
    resetSession();
    setMode(next);
    setHits({});
    hitsRef.current = {};
    playedNotesRef.current.clear();
    setMessage(next === 'tutorial' ? 'Watch and listen as the piano performs the complete MIDI piece' : next === 'follow' ? 'Play each highlighted note to continue' : next === 'score' ? 'Play along with the timeline and earn your score' : 'Free play — explore the keyboard');
    if (next === 'follow') { setGuideIndex(0); guideIndexRef.current = 0; seek(0); }
  };

  const keyMapRows = keyboardLayout === 'roblox'
    ? [{ label: 'ROBLOX VIRTUAL PIANO · C2 — C7', notes: ROBLOX_BINDINGS.map(item => ({ code: item.code, midi: item.midi, label: item.label, shifted: item.shifted })) }]
    : KEY_CODE_ROWS.map((row,rowIndex) => { const startMidi=21+KEY_CODE_ROWS.slice(0,rowIndex).reduce((n,item)=>n+item.keys.length,0); return {label:row.label,notes:row.keys.map((code,offset)=>({code,midi:startMidi+offset,label:keyLabel(code),shifted:false}))}; });

  const progress = song ? Math.min(100, (position / Math.max(song.duration, 1)) * 100) : 0;
  const activeGroupIds = new Set(currentGroup.map(note => note.id));
  const activeMidi = new Set(currentGroup.map(note => note.midi));
  const tutorialMidi = useMemo(() => mode === 'tutorial' ? new Set(currentNotes.filter(note => note.time <= position && note.time + note.duration > position).map(note => note.midi)) : new Set<number>(), [mode, currentNotes, position]);

  return (
    <main ref={appShellRef} className={`app-shell ${focusMode ? 'focus-mode' : ''}`}>
      <header className="topbar">
        <div className="brand"><div className="brand-mark"><AudioLines size={21} /></div><span>melody<span className="brand-dot">.</span></span><span className="brand-tag">PIANO STUDIO</span></div>
        <div className="topbar-right">
          <div className="local-pill"><span className="live-dot" /> LOCAL SESSION</div>
          <button className="icon-button" title="Key mapping" onClick={() => setShowMap(v => !v)}><Keyboard size={17} /></button>
          
        </div>
      </header>

      <div className="workspace">
        <aside className="sidebar">
          <div className="side-label">WORKSPACE</div>
          <button className="side-item active"><Music2 size={17} /> Piano Studio</button>
          <button className="side-item" onClick={() => fileInput.current?.click()}><FileMusic size={17} /> Import MIDI <span className="side-plus"><Plus size={15} /></span></button>
          <input ref={fileInput} type="file" accept=".mid,.midi,audio/midi,audio/x-midi" hidden onChange={e => void loadFile(e.target.files?.[0])} />
          <div className="side-divider" />
          <div className="side-label">PRACTICE MODES</div>
          <button className={`side-item ${mode === 'tutorial' ? 'selected' : ''}`} onClick={() => changeMode('tutorial')}><GraduationCap size={17} /> Tutorial Mode</button>
          <button className={`side-item ${mode === 'follow' ? 'selected' : ''}`} onClick={() => changeMode('follow')}><Headphones size={17} /> Follow Along</button>
          <button className={`side-item ${mode === 'score' ? 'selected' : ''}`} onClick={() => changeMode('score')}><Target size={17} /> Score Challenge</button>
          <button className={`side-item ${mode === 'free' ? 'selected' : ''}`} onClick={() => changeMode('free')}><Sparkles size={17} /> Free Play</button>
          <button className={`side-item ${showSettings ? 'selected' : ''}`} onClick={() => setShowSettings(v => !v)}><Settings2 size={17} /> Audio Settings</button>
          <div className="sidebar-bottom">
            <div className="upgrade-card"><div className="upgrade-icon"><Sparkles size={16} /></div><strong>Your music, your pace.</strong><p>Practice with any MIDI file from your collection.</p></div>
            <div className="profile-row"><div className="profile-avatar">M</div><div><strong>Local player</strong><span>Personal workspace</span></div><ChevronDown size={15} /></div>
          </div>
        </aside>

        <section className="main-content">
          <div className="page-heading">
            <div><div className="eyebrow">YOUR PRACTICE SPACE <span> / </span> SESSION 01</div><h1>Piano Studio</h1><p>Turn every note into progress.</p></div>
            <span className="subtle-label">88-KEY INSTRUMENT</span>
          </div>

          <div className="difficulty-control" role="group" aria-label="Arrangement difficulty"><span>NOTE DENSITY</span>{(['easy', 'normal', 'hard'] as Difficulty[]).map(level => <button key={level} className={difficulty === level ? 'difficulty-active' : ''} onClick={() => { if (difficulty === level) return; stopClock(); setDifficulty(level); resetSession(); setMessage(level.toUpperCase() + " arrangement · simplified notes, original timing"); }}>{level.toUpperCase()}</button>)}</div>
          <div className="section-title-row performance-heading"><div><div className="eyebrow">LIVE PERFORMANCE</div><h2>Falling notes</h2></div><div className="performance-tools"><span className="status-chip"><span className={playing ? 'live-dot' : 'idle-dot'} /> {playing ? 'PLAYING' : 'READY'}</span><button className="icon-button" onClick={() => setShowTracks(v => !v)} title="Open track / instrument mixer"><Settings2 size={16} /></button><button className="icon-button focus-toggle" onClick={() => void toggleFocusMode()} title={focusMode ? 'Exit piano focus mode' : 'Enter piano focus mode'} aria-label={focusMode ? 'Exit piano focus mode' : 'Enter piano focus mode'}>{focusMode ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button></div></div>

          <section className="piano-panel">
            <div className="panel-toolbar">
              <div className="track-title"><div className="track-dot" /><div><strong>{song?.name ?? 'Waiting for a MIDI file'}</strong><span>{song ? message : 'Load a MIDI file to see notes fall in real time'}</span></div></div>
              <div className="panel-controls"><label className="tone-preset-control" title="Choose piano tone"><span>TONE</span><select aria-label="Piano tone preset" value={tonePreset} onChange={e => setTonePreset(e.target.value as TonePreset)}><option value="warm-grand">Warm Grand</option><option value="electro-swing">Electro Swing</option></select></label><button className={`pedal-toggle ${sustainPedal ? 'pedal-on' : ''}`} onClick={() => { const next = !sustainPedal; setSustainPedal(next); if (next) piano.current?.pedalDown(); else piano.current?.pedalUp(); }} title="Toggle sustain pedal"><span>PEDAL</span></button><button className={`echo-toggle ${autoPedal ? 'echo-on' : ''}`} onClick={() => { const next = !autoPedal; setAutoPedal(next); if (next && song) { const index = song.pedalEvents.findIndex(event => event.time >= positionRef.current); const prior = index < 0 ? song.pedalEvents.at(-1) : song.pedalEvents[index - 1]; const held = (prior?.value ?? 0) >= 0.5; setSustainPedal(held); if (held) piano.current?.pedalDown(); else piano.current?.pedalUp(); } }} title={autoPedal ? "MIDI pedal automation is on; click for manual control" : "Manual pedal control; click to follow MIDI pedal events"}><span>{autoPedal ? "PEDAL AUTO" : "PEDAL MANUAL"}</span></button><button className={`echo-toggle ${echoEnabled ? 'echo-on' : ''}`} onClick={() => setEchoEnabled(v => !v)} title={echoEnabled ? 'Turn off sustain echo' : 'Turn on sustain echo'}><AudioLines size={13} /><span>ECHO</span></button><label className="echo-level" title="Echo amount"><input aria-label="Reverb amount" type="range" min="0" max="100" value={reverbAmount} onChange={e => setReverbAmount(Number(e.target.value))} /><span>{reverbAmount}%</span></label><span className="audio-status">{audioStatus}</span><span className="mono">{fmtTime(position)} <i>/</i> {fmtTime(song?.duration ?? 0)}</span><button className="icon-button small" onClick={() => setMuted(v => !v)}>{muted ? <VolumeX size={15} /> : <Volume2 size={15} />}</button></div>
            </div>
            <div className="roll-wrap">
              <div className="roll-grid">
                <div className="roll-ruler"><span>C8</span><span>C7</span><span>C6</span><span>C5</span><span>C4</span></div>
                <div className="roll-canvas">
                  {Array.from({ length: 9 }, (_, i) => <div className="octave-line" key={i} style={{ left: `${i * 12.5}%` }} />)}
                  <div className="roll-glow" />
                  {song && mode !== 'free' && currentNotes.map(note => {
                    // Use the exact same horizontal geometry as the rendered piano key below.
                    // White notes occupy one white-key slot; black notes are centered on the
                    // boundary between their neighboring white keys, just like the black keys.
                    const whiteIndex = visibleKeys.filter(key => !isBlack(key) && key < note.midi).length;
                    const black = isBlack(note.midi);
                    const x = black ? whiteIndex * whiteKeyWidth - blackKeyWidth / 2 : whiteIndex * whiteKeyWidth;
                    const width = black ? blackKeyWidth : whiteKeyWidth;
                    const y = 90 - ((note.time - position) / 5.5) * 90;
                    const height = Math.max(2, (note.duration / 5.5) * 90);
                    const hit = hits[note.id];
                    const isTarget = (mode === 'follow' && activeGroupIds.has(note.id)) || (mode === 'tutorial' && tutorialMidi.has(note.midi) && note.time <= position && note.time + note.duration > position);
                    return <div key={note.id} className={`fall-note ${black ? 'black-note' : ''} ${isTarget ? 'target-note' : ''} ${hit === 'hit' ? 'hit-note' : ''} ${hit === 'miss' ? 'miss-note' : ''}`} style={{ left: `${x}%`, top: `${y}%`, width: `${width}%`, height: `${Math.min(height, 100)}%` }} title={`${note.name} · ${note.track}`}><span>{note.name}</span></div>;
                  })}
                  {mode === 'follow' && currentGroup.length > 0 && <div className="wait-line"><span>PLAY THIS NOTE</span></div>}
                  {mode === 'tutorial' && <div className="wait-line"><span>WATCH & LISTEN · AUTO PLAY</span></div>}
                  {!song && <div className="empty-roll"><div className="empty-roll-icon"><FileMusic size={23} /></div><strong>Your piano roll is waiting</strong><span>Upload a MIDI file to see every note mapped to the keyboard.</span><button className="text-button" onClick={() => fileInput.current?.click()}>Choose a MIDI file <ChevronRight size={14} /></button></div>}
                  <div className="playhead" />
                </div>
              </div>
            </div>
            <div className="piano-keyboard">
              <div className="piano-range"><span>{keyboardLayout === 'roblox' ? 'ROBLOX INPUT · C2 — C7' : 'FULL 88-KEY INPUT · A0 — C8'}</span><span className="core-range-rail"><i /> {keyboardLayout === 'roblox' ? 'SHIFT FOR SHARPS · HOLD KEYS FOR CHORDS' : 'NO MODIFIERS · PRESS ANY MAPPED KEY'}</span></div>
              <div className="keys">
                {visibleKeys.filter(n => !isBlack(n)).map(midi => {
                  const active = pressed.has(midi) || tutorialMidi.has(midi);
                  const map = keyboardLayout === 'roblox' ? ROBLOX_BY_MIDI.get(midi)?.label : keyboardMap.get(midi) ? keyLabel(keyboardMap.get(midi)!) : undefined;
                  return <button key={midi} title={`${noteName(midi)} · ${map ?? 'No keyboard mapping'}`} className={`piano-key white-key ${midi >= 48 && midi <= 83 ? 'core-key' : 'outer-key'} ${midi === 60 ? 'middle-c-key' : ''} ${active ? 'key-pressed' : ''} ${activeMidi.has(midi) ? 'key-target' : ''}`} style={{ width: `${whiteKeyWidth}%` }} onPointerDown={e => { e.preventDefault(); void pressNote(midi); }} onPointerUp={() => releaseNote(midi)} onPointerLeave={() => releaseNote(midi)}><span className="key-note">{noteName(midi)}</span><span className="key-letter">{map ?? ''}</span></button>;
                })}
                {visibleKeys.filter(n => isBlack(n)).map(midi => {
                  const prevWhite = visibleKeys.filter(n => !isBlack(n) && n < midi).length;
                  const active = pressed.has(midi) || tutorialMidi.has(midi);
                  const map = keyboardLayout === 'roblox' ? ROBLOX_BY_MIDI.get(midi)?.label : keyboardMap.get(midi) ? keyLabel(keyboardMap.get(midi)!) : undefined;
                  return <button key={midi} title={`${noteName(midi)} · ${map ?? 'No keyboard mapping'}`} className={`piano-key black-key ${midi >= 48 && midi <= 83 ? 'core-key' : 'outer-key'} ${midi === 61 ? 'middle-c-sharp' : ''} ${active ? 'key-pressed' : ''} ${activeMidi.has(midi) ? 'key-target' : ''}`} style={{ left: `${prevWhite * whiteKeyWidth - blackKeyWidth / 2}%`, width: `${blackKeyWidth}%` }} onPointerDown={e => { e.preventDefault(); void pressNote(midi); }} onPointerUp={() => releaseNote(midi)} onPointerLeave={() => releaseNote(midi)}><span className="key-letter">{map ?? ''}</span></button>;
                })}
              </div>
            </div>
            <div className="player-controls">
              <div className="player-left"><button className="icon-button" onClick={() => { resetSession(); }} title="Restart"><RotateCcw size={16} /></button><button className="icon-button" onClick={() => seek(position - 5)} title="Back five seconds"><SkipBack size={16} /></button><button className="play-button" onClick={togglePlayback} disabled={!song}>{playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}</button><button className="icon-button" onClick={() => seek(position + 5)} title="Forward five seconds"><SkipForward size={16} /></button></div>
              <div className="timeline"><div className="timeline-track" onClick={e => { if (!song) return; const rect = e.currentTarget.getBoundingClientRect(); seek(((e.clientX - rect.left) / rect.width) * song.duration); }}><div className="timeline-fill" style={{ width: `${progress}%` }} /><div className="timeline-knob" style={{ left: `${progress}%` }} /></div><div className="timeline-labels"><span>{fmtTime(position)}</span><span>{fmtTime(song?.duration ?? 0)}</span></div></div>
              <div className="player-right"><label className="speed-control"><Gauge size={14} /><select value={speed} onChange={e => setSpeed(Number(e.target.value))}><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1">1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option></select></label><button className="icon-button" onClick={() => setMuted(v => !v)}>{muted ? <VolumeX size={16} /> : <Volume2 size={16} />}</button></div>
            </div>
          </section>

          <div className="stats-row">
            <div className="stat-card"><div className="stat-icon purple"><Target size={16} /></div><div><span>ACCURACY</span><strong>{mode === 'free' || mode === 'tutorial' ? '—' : `${accuracy}%`}</strong></div><small>{mode === 'tutorial' ? 'Auto playback' : mode === 'free' ? 'Free play' : `${totalHits} notes hit`}</small></div>
            <div className="stat-card"><div className="stat-icon green"><Sparkles size={16} /></div><div><span>NOTES HIT</span><strong>{mode === 'free' || mode === 'tutorial' ? '—' : totalHits}</strong></div><small>{mode === 'tutorial' ? 'Watch & listen' : mode === 'free' ? 'No judgement' : `${totalMisses} missed`}</small></div>
            <div className="stat-card"><div className="stat-icon orange"><Clock3 size={16} /></div><div><span>SESSION TIME</span><strong>{fmtTime(position)}</strong></div><small>{song ? `${Math.round(song.duration)} sec total` : 'Ready when you are'}</small></div>
          </div>

          {showSettings && <section className="settings-panel">
            <div className="settings-header"><div><div className="eyebrow">PERSONALIZE YOUR INSTRUMENT</div><h3>Audio settings</h3><p>Sound source and tone shaping, kept out of the playing area.</p></div><button className="icon-button" onClick={() => setShowSettings(false)} aria-label="Close settings"><X size={17} /></button></div>
            <div className="settings-grid">
              <div className="setting-field"><span>SOUNDFONT</span><strong className="setting-current">{soundfontUrl === "https://d-buckner.github.io/salamander-piano/" ? "Salamander Grand Piano" : "Custom d-piano sample folder"}</strong><small>Active source reloads when a new URL is applied.</small></div>
              <label className="setting-field"><span>CUSTOM SAMPLE URL</span><input value={customSoundfontUrl} onChange={e => setCustomSoundfontUrl(e.target.value)} placeholder="https://example.com/piano-samples/" /><button className="setting-apply" onClick={() => { const url = customSoundfontUrl.trim(); if (/^https?:\/\//i.test(url)) setSoundfontUrl(url); }}>Apply sample folder</button></label>
              <label className="setting-field"><span>MASTER VOLUME · {masterVolume}%</span><input type="range" min="0" max="100" value={masterVolume} onChange={e => setMasterVolume(Number(e.target.value))} /></label>
              <label className="setting-field"><span>REVERB / ROOM · {reverbAmount}%</span><input type="range" min="0" max="100" value={reverbAmount} onChange={e => setReverbAmount(Number(e.target.value))} /></label>
              <label className="setting-field"><span>LOW / BODY · {toneLow.toFixed(1)} dB</span><input type="range" min="-12" max="12" step="0.5" value={toneLow} onChange={e => setToneLow(Number(e.target.value))} /></label>
              <label className="setting-field"><span>MID / PRESENCE · {toneMid.toFixed(1)} dB</span><input type="range" min="-12" max="12" step="0.5" value={toneMid} onChange={e => setToneMid(Number(e.target.value))} /></label>
              <label className="setting-field"><span>HIGH / AIR · {toneHigh.toFixed(1)} dB</span><input type="range" min="-12" max="12" step="0.5" value={toneHigh} onChange={e => setToneHigh(Number(e.target.value))} /></label>
              <label className="setting-field"><span>CHARACTER</span><select value={tonePreset} onChange={e => setTonePreset(e.target.value as TonePreset)}><option value="warm-grand">Warm Grand</option><option value="electro-swing">Electro Swing</option></select></label>
            </div>
            <p className="settings-note">Changing the sample folder reloads the piano samples. Custom URLs must provide d-piano-compatible samples. Standard .sf2 files are not loaded directly by the current sampler.</p>
          </section>}
          {showTracks && <section className="track-popover track-mixer"><div><strong>Track / Instrument Mixer</strong><button onClick={() => setShowTracks(false)} aria-label="Close mixer"><X size={15} /></button></div>
            <label className="band-volume"><span>BACKING BAND VOLUME</span><input aria-label="Backing band volume" type="range" min="0" max="100" value={backingVolume} onChange={e => setBackingVolume(Number(e.target.value))} /><b>{backingVolume}%</b></label>
            {song?.tracks.length ? song.tracks.map(track => <div className="mixer-track" key={track.id}>
              <div className="mixer-track-name"><i className={track.percussion ? 'drum-dot' : ''} /><span><strong>{track.name}</strong><small>{track.instrumentName} · {track.percussion ? 'Drums' : track.family} · Ch {track.channel + 1}{track.programNumber >= 0 && !track.percussion ? ` · GM ${track.programNumber + 1}` : ''} · {track.noteCount} notes</small><em className={`sample-state sample-${backingLoadStates[track.id] ?? 'idle'}`}>{backingLoadStates[track.id] === 'loading' ? 'Loading samples…' : backingLoadStates[track.id] === 'ready' ? 'Sampled · ready' : backingLoadStates[track.id] === 'fallback' ? 'Synth fallback' : ''}</em></span></div>
              <select aria-label={`Role for ${track.name}`} value={trackRoles[track.id] ?? track.defaultRole} onChange={e => { const role = e.target.value as TrackRole; resetSession(); setTrackRoles(current => ({ ...current, [track.id]: role })); setSong(current => current ? { ...current, notes: current.allNotes.filter(note => { const selected = trackRoles[note.trackId] ?? current.tracks.find(item => item.id === note.trackId)?.defaultRole ?? 'band'; return note.trackId === track.id ? role === 'piano' : selected === 'piano'; }), backingNotes: current.allNotes.filter(note => { const selected = trackRoles[note.trackId] ?? current.tracks.find(item => item.id === note.trackId)?.defaultRole ?? 'band'; return note.trackId === track.id ? role === 'band' : selected === 'band'; }) } : current); }}>
                <option value="piano">You Play (Piano)</option><option value="band">Band Auto-Play</option><option value="mute">Mute</option>
              </select>
            </div>) : <p>No track data available</p>}
            <p className="mixer-note">Piano tracks alone appear in Follow Along and Score Mode. Override any track role here.</p></section>}
          {showMap && <section className="keymap-panel"><div className="keymap-header"><div><div className="eyebrow">KEYBOARD INPUT</div><h3>Keyboard layout</h3><p>{keyboardLayout === 'roblox' ? 'Roblox Virtual Piano layout · 61 notes from C2 to C7.' : 'Full 88-note layout · A0 to C8, without modifier keys.'}</p></div><button className="icon-button" onClick={() => setShowMap(false)}><X size={17} /></button></div><label className="setting-field keyboard-layout-select"><span>LAYOUT</span><select aria-label="Keyboard layout" value={keyboardLayout} onChange={e => { setKeyboardLayout(e.target.value as KeyboardLayout); pressedCodesRef.current.forEach((midi) => releaseNote(midi)); pressedCodesRef.current.clear(); }}><option value="full">Full keyboard · 88 keys · No modifiers</option><option value="roblox">Roblox Virtual Piano · 61 keys · Shift sharps</option></select></label>{keyMapRows.map((row, index) => <div className="keymap-row" key={index}><span className="layer-label">{row.label}</span><div className="keymap-keys">{row.notes.map(item => <div className="keymap-key" key={keyboardLayout === 'roblox' ? item.midi : item.code + item.midi}><kbd>{item.label ?? keyLabel(item.code)}</kbd><span>{noteName(item.midi)}</span></div>)}</div></div>)}<p className="keymap-hint">{keyboardLayout === 'roblox' ? 'White keys use the unshifted key. Black keys use Shift + that key (for example, 1 / Shift+1). Press Shift before the key; releasing Shift releases held Roblox notes. Chords are supported.' : 'Use the number row, QWERTY letter rows, punctuation, function keys, navigation keys, and numpad. Every note has its own physical key; no modifier keys are needed. Hold multiple keys together to play chords.'}</p></section>}
          <footer><span>MELODY PIANO STUDIO <i>·</i> LOCAL MIDI ENGINE</span><span><CircleHelp size={13} /> Press <kbd>SPACE</kbd> to play / pause</span></footer>
        </section>
      </div>
    </main>
  );
}

export default App;
],Digit5:['5','%'],
  Digit6:['6','^'],Digit7:['7'],Digit8:['8','*'],Digit9:['9','('],Digit0:['0'],
  KeyQ:['q','Q'],KeyW:['w','W'],KeyE:['e','E'],KeyR:['r'],KeyT:['t','T'],KeyY:['y','Y'],
  KeyU:['u'],KeyI:['i','I'],KeyO:['o','O'],KeyP:['p','P'],KeyA:['a'],KeyS:['s','S'],
  KeyD:['d','D'],KeyF:['f'],KeyG:['g','G'],KeyH:['h','H'],KeyJ:['j','J'],KeyK:['k'],
  KeyL:['l','L'],KeyZ:['z','Z'],KeyX:['x'],KeyC:['c','C'],KeyV:['v','V'],KeyB:['b','B'],
  KeyN:['n'],KeyM:['m'],
};
const ROBLOX_BINDINGS: RobloxBinding[] = ROBLOX_KEY_CODES.map((code,index) => {
  const labels = ROBLOX_KEY_LABELS[code];
  return { midi: 36 + index, code, label: labels[index > 0 && ROBLOX_KEY_CODES[index - 1] === code ? 1 : 0] ?? labels[0], shifted: index > 0 && ROBLOX_KEY_CODES[index - 1] === code };
});
const ROBLOX_BY_MIDI = new Map(ROBLOX_BINDINGS.map(binding => [binding.midi, binding]));
const ROBLOX_BY_CODE = new Map<string, RobloxBinding[]>();
ROBLOX_BINDINGS.forEach(binding => ROBLOX_BY_CODE.set(binding.code, [...(ROBLOX_BY_CODE.get(binding.code) ?? []), binding]));

const toneNoteName = (midi: number) => {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return names[midi % 12] + (Math.floor(midi / 12) - 1);
};
const noteName = (midi: number) => {
  const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  return names[midi % 12] + (Math.floor(midi / 12) - 1);
};
const isBlack = (midi: number) => !WHITE_PITCHES.has(midi % 12);
const fmtTime = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const keyLabel=(code:string)=>({Backquote:'`',Minus:'-',Equal:'=',BracketLeft:'[',BracketRight:']',Backslash:'\\\\',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',NumpadAdd:'Num +',NumpadSubtract:'Num −',NumpadMultiply:'Num *',NumpadDivide:'Num /',NumpadDecimal:'Num .',NumpadEnter:'Num ↵',NumpadEqual:'Num =',NumpadComma:'Num ,',PageUp:'PgUp',PageDown:'PgDn'} as Record<string,string>)[code] ?? code.replace('Key','').replace('Digit','').replace('Numpad','Num ');

function lowerBound(notes: NoteEvent[], time: number): number {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (notes[middle].time < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

type Difficulty = 'easy' | 'normal' | 'hard';

function simplifyNoteSet(notes: NoteEvent[], tracks: MidiTrackInfo[], difficulty: Difficulty): NoteEvent[] {
  if (difficulty === 'hard') return notes;
  const limit = difficulty === 'easy' ? 3 : 5;
  const percussionTracks = new Set(tracks.filter(track => track.percussion).map(track => track.id));
  const byTrack = new Map<string, NoteEvent[]>();
  notes.forEach(note => { const group = byTrack.get(note.trackId) ?? []; group.push(note); byTrack.set(note.trackId, group); });
  const kept = new Set<number>();
  byTrack.forEach((trackNotes, trackId) => {
    if (percussionTracks.has(trackId)) { trackNotes.forEach(note => kept.add(note.id)); return; }
    trackNotes.sort((a, b) => a.time - b.time || a.midi - b.midi);
    let cluster: NoteEvent[] = [];
    const flush = () => {
      if (!cluster.length) return;
      if (cluster.length <= limit) cluster.forEach(note => kept.add(note.id));
      else {
        const ranked = [...cluster].sort((a, b) => (b.velocity * 0.55 + Math.min(b.duration, 2) * 0.12 + b.midi / 127 * 0.08) - (a.velocity * 0.55 + Math.min(a.duration, 2) * 0.12 + a.midi / 127 * 0.08));
        const chosen = new Set<number>([cluster[0].id, cluster[cluster.length - 1].id]);
        for (const note of ranked) { if (chosen.size >= limit) break; chosen.add(note.id); }
        chosen.forEach(id => kept.add(id));
      }
      cluster = [];
    };
    trackNotes.forEach(note => { if (cluster.length && note.time - cluster[0].time > 0.04) flush(); cluster.push(note); });
    flush();
  });
  return notes.filter(note => kept.has(note.id));
}

function visibleNotes(song: Song, position: number): NoteEvent[] {
  const start = lowerBound(song.notes, position - 0.4);
  let end = start;
  while (end < song.notes.length && song.notes[end].time <= position + 5.5) end += 1;
  return song.notes.slice(start, end);
}

const TRACK_DRUM_KEYWORDS = /\b(drum|drums|percussion|percs|kit|rhythm section)\b/i;
const TRACK_INSTRUMENT_KEYWORDS: Array<[RegExp, string]> = [
  [/\b(lute|ukulele|uke)\b/i, 'acoustic_guitar_nylon'],
  [/\bmandolin\b/i, 'banjo'],
  [/\bdulcimer\b/i, 'dulcimer'],
  [/\bsitar\b/i, 'sitar'],
  [/\bkoto\b/i, 'koto'],
  [/\bbanjo\b/i, 'banjo'],
  [/\bmetal guitar|distortion|heavy guitar\b/i, 'distortion_guitar'],
  [/\boverdriven guitar|lead guitar\b/i, 'overdriven_guitar'],
  [/\b(clean electric guitar|electric guitar|clean guitar)\b/i, 'electric_guitar_clean'],
  [/\b(jazz guitar)\b/i, 'electric_guitar_jazz'],
  [/\b(muted guitar|mute guitar)\b/i, 'electric_guitar_muted'],
  [/\b(acoustic guitar|steel guitar)\b/i, 'acoustic_guitar_steel'],
  [/\bguitar\b/i, 'acoustic_guitar_nylon'],
];
const resolveTrackSoundfont = (name: string, instrumentName: string, programNumber: number) => {
  const label = `${name} ${instrumentName}`;
  for (const [pattern, soundfontName] of TRACK_INSTRUMENT_KEYWORDS) {
    if (pattern.test(label)) return soundfontName;
  }
  return GM_INSTRUMENTS[programNumber >= 0 && programNumber < 128 ? programNumber : 0];
};

function parseMidi(buffer: ArrayBuffer, fileName: string): Song {
  const midi = new Midi(buffer);
  const allNotes: NoteEvent[] = [];
  const pedalEvents: PedalEvent[] = [];
  const tracks: MidiTrackInfo[] = [];
  const hasProgramMetadata = midi.tracks.some(item => Number(item.instrument?.number ?? 0) !== 0);
  let id = 0;
  midi.tracks.forEach((track, trackIndex) => {
    const trackId = `track-${trackIndex}`;
    const name = track.name?.trim() || `Track ${trackIndex + 1}`;
    const instrument = track.instrument;
    const programNumber = Number.isFinite(instrument?.number) ? instrument.number : -1;
    const family = String(instrument?.family || 'Other');
    const rawInstrumentName = String(instrument?.name || family);
    const percussion = Boolean(instrument?.percussion) || track.channel === 9 || TRACK_DRUM_KEYWORDS.test(name);
    const soundfontInstrument = resolveTrackSoundfont(name, rawInstrumentName, programNumber);
    const pianoKeyword = /\b(piano|keys?|keyboard|electric\s*piano|rhodes|clavinet)\b/i.test(name)
      || (hasProgramMetadata && /\b(piano|keys?|keyboard|electric\s*piano|rhodes|clavinet)\b/i.test(rawInstrumentName));
    const gmPiano = (programNumber >= 0 && programNumber <= 7 && (programNumber > 0 || hasProgramMetadata))
      || (hasProgramMetadata && family.trim().toLowerCase() === 'piano');
    const isPiano = !percussion && (gmPiano || pianoKeyword);
    const instrumentName = percussion ? 'Drum Kit'
      : !hasProgramMetadata && programNumber === 0 && !pianoKeyword
        ? soundfontInstrument.replace(/_/g, ' ')
        : rawInstrumentName || soundfontInstrument.replace(/_/g, ' ');
    tracks.push({
      id: trackId, name, instrumentName, soundfontInstrument,
      programNumber, family, percussion, channel: track.channel, noteCount: track.notes.length,
      defaultRole: isPiano ? 'piano' : 'band',
    });
    (track.controlChanges[64] ?? []).forEach(event => pedalEvents.push({ time: event.time, value: event.value }));
    track.notes.forEach(note => allNotes.push({
      id: id++, midi: note.midi, name: noteName(note.midi), time: note.time,
      duration: note.duration, velocity: note.velocity, track: name, trackId,
    }));
  });
  // Preserve every non-piano instrument as backing; never promote guitars or other GM voices to piano.
  const roleByTrack = new Map(tracks.map(track => [track.id, track.defaultRole]));
  const pianoNotes = allNotes.filter(note => roleByTrack.get(note.trackId) === 'piano');
  const backingNotes = allNotes.filter(note => roleByTrack.get(note.trackId) === 'band');
  pianoNotes.sort((a, b) => a.time - b.time || a.midi - b.midi);
  backingNotes.sort((a, b) => a.time - b.time || a.midi - b.midi);
  pedalEvents.sort((a, b) => a.time - b.time);
  const last = allNotes.reduce((finish, note) => Math.max(finish, note.time + note.duration), 0);
  return {
    name: fileName.replace(/\\.(mid|midi)$/i, ''),
    duration: Math.max(midi.duration, last),
    bpm: Math.round(midi.header.tempos[0]?.bpm ?? 120),
    notes: pianoNotes, backingNotes, allNotes, tracks, pedalEvents,
  };
}

function App() {
  const [song, setSong] = useState<Song | null>(null);
  const [mode, setMode] = useState<Mode>('follow');
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [guideIndex, setGuideIndex] = useState(0);
  const [hits, setHits] = useState<Record<number, HitState>>({});
  const [pressed, setPressed] = useState<Set<number>>(new Set());
  const [showMap, setShowMap] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const appShellRef = useRef<HTMLElement>(null);
  const [muted, setMuted] = useState(false);
  const [echoEnabled, setEchoEnabled] = useState(true);
  const [sustainPedal, setSustainPedal] = useState(false);
  const [autoPedal, setAutoPedal] = useState(false);
  const [audioStatus, setAudioStatus] = useState('Preparing grand piano…');
  const [message, setMessage] = useState('Load a MIDI file to begin your session');
  const [speed, setSpeed] = useState(1);
  const [tonePreset, setTonePreset] = useState<TonePreset>('warm-grand');
  const [showTracks, setShowTracks] = useState(false);
  const [trackRoles, setTrackRoles] = useState<Record<string, TrackRole>>({});
  const [backingVolume, setBackingVolume] = useState(100);
  const [backingLoadStates, setBackingLoadStates] = useState<Record<string, BackingLoadState>>({});
  const [showSettings, setShowSettings] = useState(false);
  const [masterVolume, setMasterVolume] = useState(80);
  const [reverbAmount, setReverbAmount] = useState(32);
  const [toneLow, setToneLow] = useState(2);
  const [toneMid, setToneMid] = useState(1.5);
  const [toneHigh, setToneHigh] = useState(-2.5);
  const [soundfontUrl, setSoundfontUrl] = useState('https://d-buckner.github.io/salamander-piano/');
  const [customSoundfontUrl, setCustomSoundfontUrl] = useState('https://d-buckner.github.io/salamander-piano/');
  const fileInput = useRef<HTMLInputElement>(null);
  const synth = useRef<Tone.PolySynth | null>(null);
  const bandSynth = useRef<Tone.PolySynth | null>(null);
  const bassSynth = useRef<Tone.PolySynth | null>(null);
  const padSynth = useRef<Tone.PolySynth | null>(null);
  const bandGain = useRef<Tone.Gain | null>(null);
  const bandRoomSend = useRef<Tone.Gain | null>(null);
  const bandRoom = useRef<Tone.Reverb | null>(null);
  const sampledBacking = useRef<Map<string, BackingTrackAudio>>(new Map());
  const backingVelocity = useRef<Map<string, number>>(new Map());
  const drumKick = useRef<Tone.MembraneSynth | null>(null);
  const drumNoise = useRef<Tone.NoiseSynth | null>(null);
  const piano = useRef<Piano | null>(null);
  const reverb = useRef<Tone.Reverb | null>(null);
  const electroReverb = useRef<Tone.Reverb | null>(null);
  const warmRoomReturn = useRef<Tone.Gain | null>(null);
  const electroRoomReturn = useRef<Tone.Gain | null>(null);
  const echoDelay = useRef<Tone.FeedbackDelay | null>(null);
  const toneEq = useRef<Tone.EQ3 | null>(null);
  const glueCompressor = useRef<Tone.Compressor | null>(null);
  const reverbFilter = useRef<Tone.Filter | null>(null);
  const reverbReturn = useRef<Tone.Gain | null>(null);
  const delayReturn = useRef<Tone.Gain | null>(null);
  const startedAt = useRef(0);
  const offsetAtStart = useRef(0);
  const guideIndexRef = useRef(0);
  const hitsRef = useRef<Record<number, HitState>>({});
  const positionRef = useRef(0);
  const heldRef = useRef<Set<number>>(new Set());
  const pressedCodesRef = useRef<Map<string, number>>(new Map());
  const playedNotesRef = useRef<Set<number>>(new Set());
  const playbackIndexRef = useRef(0);
  const judgementIndexRef = useRef(0);
  const pedalIndexRef = useRef(0);
  const rafRef = useRef<number>(0);
  const practiceNotes = useMemo(() => song ? simplifyNoteSet(song.notes, song.tracks, difficulty) : [], [song, difficulty]);
  const practiceAllNotes = useMemo(() => song ? simplifyNoteSet(song.allNotes, song.tracks, difficulty) : [], [song, difficulty]);
  const noteGroup = useMemo(() => {
    if (!song) return [] as NoteEvent[][];
    const groups: NoteEvent[][] = [];
    practiceNotes.forEach(note => {
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && Math.abs(lastGroup[0].time - note.time) < 0.035) lastGroup.push(note);
      else groups.push([note]);
    });
    return groups;
  }, [practiceNotes]);
  const currentGroup = noteGroup[guideIndex] ?? [];
  const toggleFocusMode = useCallback(async () => {
    if (focusMode) {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
      setFocusMode(false);
      return;
    }
    try {
      await appShellRef.current?.requestFullscreen();
      setFocusMode(true);
    } catch {
      // Keep a CSS-only focus view available when browser fullscreen is denied.
      setFocusMode(true);
    }
  }, [focusMode]);

  useEffect(() => {
    const syncFullscreen = () => setFocusMode(Boolean(document.fullscreenElement));
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && focusMode && !document.fullscreenElement) setFocusMode(false);
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [focusMode]);

  const totalHits = Object.values(hits).filter(v => v === 'hit').length;
  const totalMisses = Object.values(hits).filter(v => v === 'miss').length;
  const judgedCount = totalHits + totalMisses;
  const accuracy = judgedCount ? Math.round(totalHits / judgedCount * 100) : 100;
  const currentNotes = useMemo(() => song ? visibleNotes({ ...song, notes: practiceNotes }, position) : [], [song, practiceNotes, position]);
  // Render the complete 88-key piano at once: MIDI note 21 (A0) through 108 (C8).
  const visibleKeys = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i);
  const keyCount = visibleKeys.filter(n => !isBlack(n)).length;
  const whiteKeyWidth = 100 / keyCount;
  const blackKeyWidth = whiteKeyWidth * 0.62;

  useEffect(() => {
    // Shared tone-shaping chain: gentle body/presence lift, softened top, then light glue.
    // EQ3's 200 Hz low shelf warms the soundboard; its mid band adds a singing, intimate voice.
    const eq = new Tone.EQ3({
      low: 2,
      mid: 1.5,
      high: -2.5,
      lowFrequency: 200,
      highFrequency: 6500,
    });
    // Slow, low-ratio compression rounds peaks without flattening the piano's dynamics.
    const compressor = new Tone.Compressor({
      threshold: -20,
      ratio: 2,
      attack: 0.035,
      release: 0.25,
      knee: 12,
    });
    const dry = new Tone.Gain(0.92).toDestination();
    const warmRoomBus = new Tone.Gain(0.1).toDestination();
    const electroRoomBus = new Tone.Gain(0).toDestination();
    const delayBus = new Tone.Gain(0.035).toDestination();
    const room = new Tone.Reverb({ decay: 3.4, preDelay: 0.03, wet: 1 });
    const electroRoom = new Tone.Reverb({ decay: 1.0, preDelay: 0.008, wet: 1 });
    const roomFilter = new Tone.Filter(3500, 'lowpass', -12);
    const electroRoomFilter = new Tone.Filter(10000, 'lowpass', -12);
    const delay = new Tone.FeedbackDelay({ delayTime: 0.28, feedback: 0.16, wet: 1 });
    room.connect(roomFilter);
    roomFilter.connect(warmRoomBus);
    electroRoom.connect(electroRoomFilter);
    electroRoomFilter.connect(electroRoomBus);
    delay.connect(delayBus);
    eq.connect(compressor);
    compressor.connect(dry);
    compressor.connect(room);
    compressor.connect(electroRoom);
    compressor.connect(delay);
    toneEq.current = eq;
    glueCompressor.current = compressor;
    reverbFilter.current = roomFilter;
    reverb.current = room;
    electroReverb.current = electroRoom;
    warmRoomReturn.current = warmRoomBus;
    electroRoomReturn.current = electroRoomBus;
    echoDelay.current = delay;
    delayReturn.current = delayBus;
    // Match the piano dry path level (0.92) so backing instruments are not quieter by default.
    const accompanimentGain = new Tone.Gain(0.92).toDestination();
    const roomSend = new Tone.Gain(0.16);
    const backingRoom = new Tone.Reverb({ decay: 1.8, preDelay: 0.025, wet: 1 });
    roomSend.connect(backingRoom);
    backingRoom.connect(accompanimentGain);
    bandRoomSend.current = roomSend;
    bandRoom.current = backingRoom;
    const accompaniment = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'triangle' }, envelope: { attack: 0.035, decay: 0.25, sustain: 0.48, release: 0.8 }, volume: 0 });
    accompaniment.connect(accompanimentGain);
    const bassVoice = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'sine' }, envelope: { attack: 0.012, decay: 0.18, sustain: 0.5, release: 0.22 }, volume: 0 }).connect(accompanimentGain);
    const padVoice = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'sine' }, envelope: { attack: 0.22, decay: 0.35, sustain: 0.52, release: 1.1 }, volume: 0 }).connect(accompanimentGain);
    bassSynth.current = bassVoice;
    padSynth.current = padVoice;
    const kick = new Tone.MembraneSynth({ pitchDecay: 0.025, octaves: 5, oscillator: { type: 'sine' }, envelope: { attack: 0.001, decay: 0.32, sustain: 0.01, release: 0.25 } }).connect(accompanimentGain);
    const noise = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.09, sustain: 0 } }).connect(accompanimentGain);
    bandSynth.current = accompaniment;
    bandGain.current = accompanimentGain;
    drumKick.current = kick;
    drumNoise.current = noise;
    const fallback = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.008, decay: 0.18, sustain: 0.24, release: 0.7 },
      volume: -8,
    });
    fallback.connect(eq);
    synth.current = fallback;
    const instrument = new Piano({
      url: soundfontUrl,
      velocities: 8,
      minNote: LOW,
      maxNote: HIGH,
      maxPolyphony: 128,
      onLoadProgress: progress => setAudioStatus(`SALAMANDER CONCERT · ${Math.round(progress * 100)}% LOADED`),
      onPlayable: () => setAudioStatus('SALAMANDER GRAND READY · QUALITY UPGRADING'),
    });
    instrument.connect(eq);
    piano.current = instrument;
    void instrument.load().catch(() => setAudioStatus('Synth fallback active · piano samples unavailable'));
    return () => {
      instrument.dispose();
      fallback.dispose();
      accompaniment.dispose();
      bassVoice.dispose();
      padVoice.dispose();
      accompanimentGain.dispose();
      roomSend.dispose();
      backingRoom.dispose();
      sampledBacking.current.forEach(({ sampler, panner }) => { sampler.stop(); panner.dispose(); });
      sampledBacking.current.clear();
      backingVelocity.current.clear();
      bandRoomSend.current = null;
      bandRoom.current = null;
      kick.dispose();
      noise.dispose();
      bandSynth.current = null;
      bassSynth.current = null;
      padSynth.current = null;
      bandGain.current = null;
      drumKick.current = null;
      drumNoise.current = null;
      room.dispose();
      electroRoom.dispose();
      roomFilter.dispose();
      electroRoomFilter.dispose();
      delay.dispose();
      compressor.dispose();
      eq.dispose();
      dry.dispose();
      warmRoomBus.dispose();
      electroRoomBus.dispose();
      delayBus.dispose();
      piano.current = null;
      synth.current = null;
      reverb.current = null;
      electroReverb.current = null;
      warmRoomReturn.current = null;
      electroRoomReturn.current = null;
      echoDelay.current = null;
      toneEq.current = null;
      glueCompressor.current = null;
      reverbFilter.current = null;
      reverbReturn.current = null;
      delayReturn.current = null;
      cancelAnimationFrame(rafRef.current);
    };
  }, [soundfontUrl]);

  useEffect(() => { Tone.Destination.volume.value = muted || masterVolume === 0 ? -Infinity : 20 * Math.log10(masterVolume / 100); }, [muted, masterVolume]);
  useEffect(() => { bandGain.current?.gain.rampTo(0.92 * backingVolume / 100, 0.08); }, [backingVolume]);

  // Load only the Soundfont programs present on active backing tracks. smplr uses the
  // same raw Web Audio context as Tone.Transport, so scheduled audioTime values stay aligned.
  useEffect(() => {
    if (!song) return;
    let cancelled = false;
    const tracks = song.tracks.filter(track => (trackRoles[track.id] ?? track.defaultRole) === 'band');
    const wanted = new Set(tracks.map(track => track.id));
    tracks.forEach(track => {
      const program = Math.max(0, Math.min(127, track.programNumber));
      const key = track.percussion ? 'gm-percussion-kit' : track.soundfontInstrument || GM_INSTRUMENTS[program] || 'acoustic_grand_piano';
      const existing = sampledBacking.current.get(track.id);
      if (existing && existing.instrumentKey !== key) {
        existing.sampler.stop(); existing.panner.dispose(); sampledBacking.current.delete(track.id);
      }
    });
    sampledBacking.current.forEach(({ sampler, panner }, id) => {
      if (!wanted.has(id)) { sampler.stop(); panner.dispose(); sampledBacking.current.delete(id); }
    });
    setBackingLoadStates(current => {
      const next = { ...current };
      song.tracks.forEach(track => {
        if ((trackRoles[track.id] ?? track.defaultRole) !== 'band') delete next[track.id];
        else if (!sampledBacking.current.has(track.id)) next[track.id] = 'loading';
      });
      return next;
    });
    if (!tracks.length) return;
    void (async () => {
      try {
        const { Soundfont, DrumMachine } = await import('smplr');
        const context = Tone.getContext().rawContext as unknown as AudioContext;
        await Promise.all(tracks.map(async (track, index) => {
          if (cancelled || sampledBacking.current.has(track.id)) return;
          const program = Math.max(0, Math.min(127, track.programNumber));
          const instrument = track.percussion ? 'gm-percussion-kit' : track.soundfontInstrument || GM_INSTRUMENTS[program] || 'acoustic_grand_piano';
          const label = `${track.family} ${track.instrumentName}`.toLowerCase();
          const pan = track.percussion || /bass/i.test(label) ? 0
            : /string|choir|ensemble|pad/i.test(label) ? (index % 2 ? 0.58 : -0.58)
            : /guitar|brass|sax/i.test(label) ? (index % 2 ? 0.28 : -0.28)
            : (index % 2 ? 0.14 : -0.14);
          const panner = new Tone.Panner(pan);
          panner.connect(bandGain.current!);
          panner.connect(bandRoomSend.current!);
          try {
            const sampler = (track.percussion
              ? DrumMachine(context, { instrument: 'TR-808', destination: panner.input })
              : Soundfont(context, {
                instrument,
                kit: 'FluidR3_GM',
                destination: panner.input,
                volume: 127,
                notesToLoad: { notes: Array.from(new Set(song.allNotes.filter(note => note.trackId === track.id).map(note => note.midi))), fallback: 'nearest' },
              })) as unknown as SampledVoice;
            sampledBacking.current.set(track.id, { sampler, panner, instrumentKey: instrument, ready: false, percussion: track.percussion });
            await sampler.ready;
            if (cancelled) { sampler.stop(); panner.dispose(); sampledBacking.current.delete(track.id); return; }
            const loaded = sampledBacking.current.get(track.id);
            if (loaded) loaded.ready = true;
            setBackingLoadStates(current => ({ ...current, [track.id]: 'ready' }));
          } catch {
            panner.dispose();
            sampledBacking.current.delete(track.id);
            if (!cancelled) setBackingLoadStates(current => ({ ...current, [track.id]: 'fallback' }));
          }
        }));
      } catch {
        if (!cancelled) setBackingLoadStates(current => {
          const next = { ...current };
          tracks.forEach(track => { next[track.id] = 'fallback'; });
          return next;
        });
      }
    })();
    return () => {
      cancelled = true;
      tracks.forEach(track => {
        const pending = sampledBacking.current.get(track.id);
        if (pending && !pending.ready) {
          pending.sampler.stop(); pending.panner.dispose(); sampledBacking.current.delete(track.id);
        }
      });
    };
  }, [song?.tracks, trackRoles]);

  useEffect(() => {
    const amount = echoEnabled ? reverbAmount / 100 : 0;
    const electro = tonePreset === 'electro-swing';
    warmRoomReturn.current?.gain.rampTo(electro ? 0 : amount * 0.28, 0.12);
    electroRoomReturn.current?.gain.rampTo(electro ? amount * 0.15 : 0, 0.12);
    if (delayReturn.current) delayReturn.current.gain.rampTo(electro ? amount * 0.025 : amount * 0.14, 0.12);
  }, [echoEnabled, reverbAmount, tonePreset]);

  useEffect(() => {
    const eq = toneEq.current;
    const compressor = glueCompressor.current;
    if (!eq || !compressor) return;
    if (tonePreset === 'electro-swing') {
      eq.low.value = toneLow;
      eq.lowFrequency.value = 250;
      eq.mid.value = toneMid;
      eq.high.value = toneHigh;
      eq.highFrequency.value = 10000;
      compressor.attack.value = 0.012;
      compressor.ratio.value = 3.5;
      compressor.release.value = 0.1;
      compressor.threshold.value = -18;
      compressor.knee.value = 8;
    } else {
      eq.low.value = toneLow;
      eq.lowFrequency.value = 200;
      eq.mid.value = toneMid;
      eq.high.value = toneHigh;
      eq.highFrequency.value = 6500;
      compressor.attack.value = 0.035;
      compressor.ratio.value = 2;
      compressor.release.value = 0.25;
      compressor.threshold.value = -20;
      compressor.knee.value = 12;
    }
  }, [tonePreset, toneLow, toneMid, toneHigh]);

  const stopClock = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    sampledBacking.current.forEach(({ sampler }) => sampler.stop());
    // The Web Audio clock continues when the browser throttles background-tab animation frames.
    Tone.Transport.stop();
    Tone.Transport.cancel(0);
    setPlaying(false);
  }, []);

  const resetSession = useCallback(() => {
    stopClock();
    setPosition(0);
    positionRef.current = 0;
    setGuideIndex(0);
    guideIndexRef.current = 0;
    setHits({});
    hitsRef.current = {};
    setPressed(new Set());
    heldRef.current.clear();
    pressedCodesRef.current.clear();
    playedNotesRef.current.clear();
    playbackIndexRef.current = 0;
    judgementIndexRef.current = 0;
    pedalIndexRef.current = 0;
    piano.current?.pedalUp();
    setSustainPedal(false);
  }, [stopClock]);

  const loadFile = useCallback(async (file?: File) => {
    if (!file) return;
    if (!/\.midi?$/i.test(file.name)) { setMessage('Please choose a .mid or .midi file'); return; }
    try {
      const parsed = parseMidi(await file.arrayBuffer(), file.name);
      if (!parsed.allNotes.length) { setMessage('This MIDI file contains no playable notes'); return; }
      setSong(parsed);
      setTrackRoles(Object.fromEntries(parsed.tracks.map(track => [track.id, track.defaultRole])));
      setMode('follow');
      setPosition(0);
      positionRef.current = 0;
      setGuideIndex(0);
      guideIndexRef.current = 0;
      setHits({});
      hitsRef.current = {};
      stopClock();
      playedNotesRef.current.clear();
      playbackIndexRef.current = 0;
      judgementIndexRef.current = 0;
      pedalIndexRef.current = 0;
      piano.current?.pedalUp();
      setSustainPedal(false);
      setMessage(`Loaded ${parsed.notes.length.toLocaleString()} notes across ${parsed.tracks.length || 1} track(s)`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to read this MIDI file');
    }
  }, [stopClock]);

  const shapeVelocity = useCallback((rawVelocity: number) => {
    const normalized = Math.max(0.02, Math.min(1, rawVelocity));
    if (tonePreset === 'electro-swing') return Math.max(0.35, Math.min(1, Math.pow(normalized, 0.75)));
    const microVariation = 1 + (Math.random() * 0.036 - 0.018);
    return Math.max(0.025, Math.min(1, Math.pow(normalized, 1.3) * microVariation));
  }, [tonePreset]);

  const playBackingNote = useCallback((note: NoteEvent, audioTime: number) => {
    const track = song?.tracks.find(item => item.id === (note as NoteEvent & { trackId?: string }).trackId);
    const role = track ? (trackRoles[track.id] ?? track.defaultRole) : 'band';
    if (role !== 'band') return;
    const previousVelocity = backingVelocity.current.get(note.trackId) ?? note.velocity;
    const smoothedVelocity = previousVelocity * 0.62 + note.velocity * 0.38;
    backingVelocity.current.set(note.trackId, smoothedVelocity);
    const velocity = Math.max(0.06, Math.min(1, smoothedVelocity));
    const sampled = sampledBacking.current.get(note.trackId);
    if (sampled?.ready) {
      try {
      if (sampled.percussion) {
        const drumKind = note.midi === 35 || note.midi === 36 ? 'kick'
          : note.midi === 37 || (note.midi >= 38 && note.midi <= 40) ? 'snare'
          : note.midi === 42 || note.midi === 44 || note.midi === 46 ? 'hat'
          : note.midi >= 41 && note.midi <= 50 ? 'tom'
          : note.midi === 49 || note.midi === 57 ? 'crash'
          : note.midi === 51 || note.midi === 59 ? 'ride'
          : 'snare';
        const groups = (sampled.sampler as unknown as { getGroupNames?: () => string[] }).getGroupNames?.() ?? [];
        const candidates: Record<string, RegExp> = {
          kick: /kick|bass.?drum/i, snare: /snare|rim/i, hat: /hi.?hat|hat/i,
          tom: /tom/i, crash: /crash|cymbal/i, ride: /ride|cymbal/i,
        };
        const group = groups.find(name => candidates[drumKind].test(name)) ?? groups.find(name => /snare|kick/i.test(name)) ?? groups[0] ?? 'snare';
        sampled.sampler.start({ note: group, time: audioTime, velocity: Math.round(velocity * 127) });
      } else {
        sampled.sampler.start({
          note: note.midi,
          time: audioTime,
          duration: Math.max(0.06, Math.min(note.duration, 8)),
          velocity: Math.round(velocity * 127),
        });
      }
        return;
      } catch {
        // A missing sample/group falls through to the guaranteed Tone.js voice.
        setBackingLoadStates(current => ({ ...current, [note.trackId]: 'fallback' }));
      }
    }
    if (track?.percussion) {
      // Offline fallback for General MIDI percussion note numbers: 35–36 kick, 37–40 snare/side-stick,
      // 42/44/46 closed/pedal/open hi-hat. Use short noise bursts for cymbals.
      if (note.midi === 35 || note.midi === 36) {
        drumKick.current?.triggerAttackRelease('C1', '8n', audioTime, velocity);
      } else {
        const duration = note.midi === 46 ? '8n' : note.midi === 42 || note.midi === 44 ? '32n' : '16n';
        drumNoise.current?.triggerAttackRelease(duration, audioTime, velocity * (note.midi === 42 || note.midi === 44 ? 0.48 : 0.72));
      }
      return;
    }
    const pitch = toneNoteName(note.midi);
    const instrumentLabel = `${track?.family || ''} ${track?.instrumentName || ''}`;
    const isBass = /bass/i.test(instrumentLabel) || note.midi < 48;
    const voice = isBass ? bassSynth.current : /string|pad|choir|ensemble/i.test(instrumentLabel) ? padSynth.current : bandSynth.current;
    voice?.triggerAttackRelease(pitch, Math.max(0.08, Math.min(note.duration, 2.5)), audioTime, velocity);
  }, [song, trackRoles]);

  const playSound = useCallback(async (midi: number, velocity = 0.8) => {
    await Tone.start();
    const shapedVelocity = shapeVelocity(velocity);
    if (piano.current?.loaded) {
      piano.current.keyDown({ note: toneNoteName(midi), velocity: shapedVelocity });
    } else {
      synth.current?.triggerAttackRelease(toneNoteName(midi), 0.42, Tone.now(), shapedVelocity);
    }
  }, [shapeVelocity]);

  const playFollowBridge = useCallback((from: number, to: number) => {
    if (to <= from) return;
    cancelAnimationFrame(rafRef.current);
    sampledBacking.current.forEach(({ sampler }) => sampler.stop());
    void Tone.start().then(() => {
      Tone.Transport.stop();
      Tone.Transport.cancel(0);
      Tone.Transport.seconds = from;
      practiceAllNotes.forEach(note => {
        const role = trackRoles[note.trackId] ?? song.tracks.find(track => track.id === note.trackId)?.defaultRole;
        if (role === 'band' && note.time >= from && note.time < to) {
          Tone.Transport.schedule(audioTime => playBackingNote(note, audioTime), note.time);
        }
      });
      Tone.Transport.scheduleOnce(() => {
        Tone.Transport.stop();
        Tone.Transport.cancel(0);
        positionRef.current = to;
        setPosition(to);
        if (to >= (song?.duration ?? 0)) {
          setMessage('Beautiful performance — piece completed!');
          setPlaying(false);
        } else {
          setMessage('Your turn — play the highlighted notes');
        }
      }, to);
      Tone.Transport.start();
    });
    const started = performance.now();
    const tick = () => {
      const next = Math.min(to, from + ((performance.now() - started) / 1000) * speed);
      positionRef.current = next;
      setPosition(next);
      if (next < to) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [song, practiceAllNotes, trackRoles, playBackingNote, speed]);

  const markHit = useCallback((noteId: number, state: HitState) => {
    const next = { ...hitsRef.current, [noteId]: state };
    hitsRef.current = next;
    setHits(next);
  }, []);

  const pressNote = useCallback(async (midi: number) => {
    if (midi < LOW || midi > HIGH || heldRef.current.has(midi)) return;
    heldRef.current.add(midi);
    setPressed(new Set(heldRef.current));
    await playSound(midi);
    if (!song || mode === 'free' || mode === 'tutorial') return;
    if (mode === 'follow') {
      const group = noteGroup[guideIndexRef.current] ?? [];
      const match = group.find(note => note.midi === midi && hitsRef.current[note.id] !== 'hit');
      if (match) {
        markHit(match.id, 'hit');
        const remaining = group.filter(note => note.id !== match.id && hitsRef.current[note.id] !== 'hit');
        if (!remaining.length) {
          const nextIndex = guideIndexRef.current + 1;
          guideIndexRef.current = nextIndex;
          setGuideIndex(nextIndex);
          const nextTime = noteGroup[nextIndex]?.[0]?.time ?? song.duration;
          if (nextIndex >= noteGroup.length) {
            positionRef.current = nextTime;
            setPosition(nextTime);
            setMessage('Beautiful performance — piece completed!');
            stopClock();
          } else {
            playFollowBridge(positionRef.current, nextTime);
          }
        }
      } else {
        setMessage('Try the highlighted note');
      }
    } else {
      const candidates = practiceNotes.filter(note => hitsRef.current[note.id] === undefined && Math.abs(note.time - positionRef.current) <= 0.24 && note.midi === midi);
      if (candidates.length) markHit(candidates[0].id, 'hit');
    }
  }, [song, practiceNotes, mode, noteGroup, playSound, markHit, stopClock, playFollowBridge]);

  const releaseNote = useCallback((midi: number) => {
    piano.current?.keyUp({ note: toneNoteName(midi) });
    heldRef.current.delete(midi);
    setPressed(new Set(heldRef.current));
  }, []);

  const startClock = useCallback(() => {
    if (!song) return;
    startedAt.current = performance.now();
    offsetAtStart.current = positionRef.current;
    setPlaying(true);
    void Tone.start().then(() => {
      // Schedule the complete performance against the audio clock, not requestAnimationFrame.
      // Browsers throttle RAF heavily in background tabs, but Web Audio scheduling keeps running.
      Tone.Transport.stop();
      Tone.Transport.cancel(0);
      sampledBacking.current.forEach(({ sampler }) => sampler.stop());
      Tone.Transport.bpm.value = 120 * speed;
      Tone.Transport.seconds = positionRef.current;
      if (mode === 'score' || mode === 'tutorial') {
        practiceAllNotes.forEach(note => {
          const trackRole = trackRoles[note.trackId] ?? song.tracks.find(track => track.id === note.trackId)?.defaultRole;
          if (trackRole === 'band' && note.time >= positionRef.current - 0.025) {
            Tone.Transport.schedule(audioTime => playBackingNote(note, audioTime), note.time);
          }
        });
        if (autoPedal) song.pedalEvents.forEach(event => {
          if (event.time >= positionRef.current - 0.025) {
            Tone.Transport.schedule(audioTime => {
              if (event.value >= 0.5) piano.current?.pedalDown({ time: audioTime });
              else piano.current?.pedalUp({ time: audioTime });
            }, event.time);
          }
        });
        practiceNotes.forEach(note => {
          if (note.time >= positionRef.current - 0.025 && !playedNotesRef.current.has(note.id)) {
            Tone.Transport.schedule(audioTime => {
              playedNotesRef.current.add(note.id);
              if (piano.current?.loaded) {
                const noteNameForAudio = toneNoteName(note.midi);
                piano.current.keyDown({ note: noteNameForAudio, time: audioTime, velocity: shapeVelocity(note.velocity) });
                piano.current.keyUp({ note: noteNameForAudio, time: audioTime + Math.max(0.08, note.duration) });
              } else {
                synth.current?.triggerAttackRelease(toneNoteName(note.midi), Math.max(0.08, note.duration), audioTime, shapeVelocity(note.velocity));
              }
            }, note.time);
          }
        });
      }
      Tone.Transport.start();
    });
    const tick = () => {
      const previous = positionRef.current;
      const next = offsetAtStart.current + ((performance.now() - startedAt.current) / 1000) * speed;
      const clamped = Math.min(song.duration, next);
      // Audio events are scheduled on Tone.Transport above; this loop only paints UI state.
      if (autoPedal && (mode === 'score' || mode === 'tutorial')) {
        while (pedalIndexRef.current < song.pedalEvents.length && song.pedalEvents[pedalIndexRef.current].time <= clamped) {
          const pedal = song.pedalEvents[pedalIndexRef.current++];
          if (pedal.time >= previous - 0.025) setSustainPedal(pedal.value >= 0.5);
        }
        while (playbackIndexRef.current < practiceNotes.length && practiceNotes[playbackIndexRef.current].time <= clamped) {
          const note = practiceNotes[playbackIndexRef.current++];
          if (note.time >= previous - 0.025) playedNotesRef.current.add(note.id);
        }
      }
      positionRef.current = clamped;
      setPosition(clamped);
      if (mode === 'score') {
        while (judgementIndexRef.current < practiceNotes.length && clamped > practiceNotes[judgementIndexRef.current].time + 0.25) {
          const note = practiceNotes[judgementIndexRef.current++];
          if (hitsRef.current[note.id] === undefined) markHit(note.id, 'miss');
        }
      }
      if (clamped >= song.duration) { piano.current?.pedalUp(); setSustainPedal(false); stopClock(); return; }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [song, practiceNotes, practiceAllNotes, mode, speed, markHit, stopClock, shapeVelocity, trackRoles, playBackingNote, autoPedal]);

  const togglePlayback = useCallback(() => {
    if (!song) return;
    if (playing) { stopClock(); return; }
    if (mode === 'follow') {
      const group = noteGroup[guideIndexRef.current];
      if (!group) { resetSession(); return; }
      setMessage('Your turn — play the highlighted notes');
      setPlaying(true);
      if (group[0].time > positionRef.current + 0.01) playFollowBridge(positionRef.current, group[0].time);
    } else {
      if (positionRef.current >= song.duration) resetSession();
      startClock();
    }
  }, [song, playing, mode, noteGroup, guideIndex, stopClock, resetSession, startClock, playFollowBridge]);

  useEffect(() => {
    if (!song || mode !== 'follow' || !playing) return;
    setMessage('Your turn — play the highlighted notes');
  }, [song, mode, playing, guideIndex]);

  useEffect(() => {
    const down=(event:KeyboardEvent)=>{
      if(event.repeat||event.ctrlKey||event.metaKey||event.altKey)return;
      if(event.target instanceof HTMLElement&&['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName))return;
      if(event.code==='Space'){event.preventDefault();togglePlayback();return;}
      if(event.code==='Escape'){stopClock();return;}
      const midi=mappedMidi.get(event.code);
      if(midi!==undefined){event.preventDefault();pressedCodesRef.current.set(event.code,midi);void pressNote(midi);}
    };
    const up=(event:KeyboardEvent)=>{const midi=pressedCodesRef.current.get(event.code);if(midi!==undefined){releaseNote(midi);pressedCodesRef.current.delete(event.code);}};
    window.addEventListener('keydown',down);window.addEventListener('keyup',up);
    const blur=()=>{heldRef.current.clear();pressedCodesRef.current.clear();setPressed(new Set());};
    window.addEventListener('blur',blur);
    return()=>{window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',blur);};
  },[togglePlayback,stopClock,pressNote,releaseNote]);

  const seek = (next: number) => {
    const value = Math.max(0, Math.min(song?.duration ?? 0, next));
    positionRef.current = value;
    setPosition(value);
    playedNotesRef.current.clear();
    if (song) {
      playbackIndexRef.current = lowerBound(practiceNotes, value - 0.025);
      judgementIndexRef.current = lowerBound(practiceNotes, value - 0.25);
      pedalIndexRef.current = song.pedalEvents.findIndex(event => event.time >= value);
      if (pedalIndexRef.current < 0) pedalIndexRef.current = song.pedalEvents.length;
      if (autoPedal) {
        const pedalHeld = (song.pedalEvents.slice(0, pedalIndexRef.current).at(-1)?.value ?? 0) >= 0.5;
        if (pedalHeld) piano.current?.pedalDown(); else piano.current?.pedalUp();
        setSustainPedal(pedalHeld);
      }
    }
    if (mode === 'follow' && song) {
      const index = noteGroup.findIndex(group => group[0].time >= value);
      const nextIndex = index < 0 ? noteGroup.length : index;
      guideIndexRef.current = nextIndex;
      setGuideIndex(nextIndex);
      const targetTime = noteGroup[nextIndex]?.[0]?.time;
      if (playing && targetTime !== undefined && targetTime > value + 0.01) playFollowBridge(value, targetTime);
      else if (playing) { Tone.Transport.stop(); Tone.Transport.cancel(0); cancelAnimationFrame(rafRef.current); }
    } else if (playing) {
      stopClock();
      startClock();
    }
  };

  const changeMode = (next: Mode) => {
    resetSession();
    setMode(next);
    setHits({});
    hitsRef.current = {};
    playedNotesRef.current.clear();
    setMessage(next === 'tutorial' ? 'Watch and listen as the piano performs the complete MIDI piece' : next === 'follow' ? 'Play each highlighted note to continue' : next === 'score' ? 'Play along with the timeline and earn your score' : 'Free play — explore the keyboard');
    if (next === 'follow') { setGuideIndex(0); guideIndexRef.current = 0; seek(0); }
  };

  const keyMapRows=KEY_CODE_ROWS.map((row,rowIndex)=>{const startMidi=21+KEY_CODE_ROWS.slice(0,rowIndex).reduce((n,item)=>n+item.keys.length,0);return {label:row.label,notes:row.keys.map((code,offset)=>({code,midi:startMidi+offset}))};});

  const progress = song ? Math.min(100, (position / Math.max(song.duration, 1)) * 100) : 0;
  const activeGroupIds = new Set(currentGroup.map(note => note.id));
  const activeMidi = new Set(currentGroup.map(note => note.midi));
  const tutorialMidi = useMemo(() => mode === 'tutorial' ? new Set(currentNotes.filter(note => note.time <= position && note.time + note.duration > position).map(note => note.midi)) : new Set<number>(), [mode, currentNotes, position]);

  return (
    <main ref={appShellRef} className={`app-shell ${focusMode ? 'focus-mode' : ''}`}>
      <header className="topbar">
        <div className="brand"><div className="brand-mark"><AudioLines size={21} /></div><span>melody<span className="brand-dot">.</span></span><span className="brand-tag">PIANO STUDIO</span></div>
        <div className="topbar-right">
          <div className="local-pill"><span className="live-dot" /> LOCAL SESSION</div>
          <button className="icon-button" title="Key mapping" onClick={() => setShowMap(v => !v)}><Keyboard size={17} /></button>
          
        </div>
      </header>

      <div className="workspace">
        <aside className="sidebar">
          <div className="side-label">WORKSPACE</div>
          <button className="side-item active"><Music2 size={17} /> Piano Studio</button>
          <button className="side-item" onClick={() => fileInput.current?.click()}><FileMusic size={17} /> Import MIDI <span className="side-plus"><Plus size={15} /></span></button>
          <input ref={fileInput} type="file" accept=".mid,.midi,audio/midi,audio/x-midi" hidden onChange={e => void loadFile(e.target.files?.[0])} />
          <div className="side-divider" />
          <div className="side-label">PRACTICE MODES</div>
          <button className={`side-item ${mode === 'tutorial' ? 'selected' : ''}`} onClick={() => changeMode('tutorial')}><GraduationCap size={17} /> Tutorial Mode</button>
          <button className={`side-item ${mode === 'follow' ? 'selected' : ''}`} onClick={() => changeMode('follow')}><Headphones size={17} /> Follow Along</button>
          <button className={`side-item ${mode === 'score' ? 'selected' : ''}`} onClick={() => changeMode('score')}><Target size={17} /> Score Challenge</button>
          <button className={`side-item ${mode === 'free' ? 'selected' : ''}`} onClick={() => changeMode('free')}><Sparkles size={17} /> Free Play</button>
          <button className={`side-item ${showSettings ? 'selected' : ''}`} onClick={() => setShowSettings(v => !v)}><Settings2 size={17} /> Audio Settings</button>
          <div className="sidebar-bottom">
            <div className="upgrade-card"><div className="upgrade-icon"><Sparkles size={16} /></div><strong>Your music, your pace.</strong><p>Practice with any MIDI file from your collection.</p></div>
            <div className="profile-row"><div className="profile-avatar">M</div><div><strong>Local player</strong><span>Personal workspace</span></div><ChevronDown size={15} /></div>
          </div>
        </aside>

        <section className="main-content">
          <div className="page-heading">
            <div><div className="eyebrow">YOUR PRACTICE SPACE <span> / </span> SESSION 01</div><h1>Piano Studio</h1><p>Turn every note into progress.</p></div>
            <span className="subtle-label">88-KEY INSTRUMENT</span>
          </div>

          <div className="difficulty-control" role="group" aria-label="Arrangement difficulty"><span>NOTE DENSITY</span>{(['easy', 'normal', 'hard'] as Difficulty[]).map(level => <button key={level} className={difficulty === level ? 'difficulty-active' : ''} onClick={() => { if (difficulty === level) return; stopClock(); setDifficulty(level); resetSession(); setMessage(level.toUpperCase() + " arrangement · simplified notes, original timing"); }}>{level.toUpperCase()}</button>)}</div>
          <div className="section-title-row performance-heading"><div><div className="eyebrow">LIVE PERFORMANCE</div><h2>Falling notes</h2></div><div className="performance-tools"><span className="status-chip"><span className={playing ? 'live-dot' : 'idle-dot'} /> {playing ? 'PLAYING' : 'READY'}</span><button className="icon-button" onClick={() => setShowTracks(v => !v)} title="Open track / instrument mixer"><Settings2 size={16} /></button><button className="icon-button focus-toggle" onClick={() => void toggleFocusMode()} title={focusMode ? 'Exit piano focus mode' : 'Enter piano focus mode'} aria-label={focusMode ? 'Exit piano focus mode' : 'Enter piano focus mode'}>{focusMode ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button></div></div>

          <section className="piano-panel">
            <div className="panel-toolbar">
              <div className="track-title"><div className="track-dot" /><div><strong>{song?.name ?? 'Waiting for a MIDI file'}</strong><span>{song ? message : 'Load a MIDI file to see notes fall in real time'}</span></div></div>
              <div className="panel-controls"><label className="tone-preset-control" title="Choose piano tone"><span>TONE</span><select aria-label="Piano tone preset" value={tonePreset} onChange={e => setTonePreset(e.target.value as TonePreset)}><option value="warm-grand">Warm Grand</option><option value="electro-swing">Electro Swing</option></select></label><button className={`pedal-toggle ${sustainPedal ? 'pedal-on' : ''}`} onClick={() => { const next = !sustainPedal; setSustainPedal(next); if (next) piano.current?.pedalDown(); else piano.current?.pedalUp(); }} title="Toggle sustain pedal"><span>PEDAL</span></button><button className={`echo-toggle ${autoPedal ? 'echo-on' : ''}`} onClick={() => { const next = !autoPedal; setAutoPedal(next); if (next && song) { const index = song.pedalEvents.findIndex(event => event.time >= positionRef.current); const prior = index < 0 ? song.pedalEvents.at(-1) : song.pedalEvents[index - 1]; const held = (prior?.value ?? 0) >= 0.5; setSustainPedal(held); if (held) piano.current?.pedalDown(); else piano.current?.pedalUp(); } }} title={autoPedal ? "MIDI pedal automation is on; click for manual control" : "Manual pedal control; click to follow MIDI pedal events"}><span>{autoPedal ? "PEDAL AUTO" : "PEDAL MANUAL"}</span></button><button className={`echo-toggle ${echoEnabled ? 'echo-on' : ''}`} onClick={() => setEchoEnabled(v => !v)} title={echoEnabled ? 'Turn off sustain echo' : 'Turn on sustain echo'}><AudioLines size={13} /><span>ECHO</span></button><label className="echo-level" title="Echo amount"><input aria-label="Reverb amount" type="range" min="0" max="100" value={reverbAmount} onChange={e => setReverbAmount(Number(e.target.value))} /><span>{reverbAmount}%</span></label><span className="audio-status">{audioStatus}</span><span className="mono">{fmtTime(position)} <i>/</i> {fmtTime(song?.duration ?? 0)}</span><button className="icon-button small" onClick={() => setMuted(v => !v)}>{muted ? <VolumeX size={15} /> : <Volume2 size={15} />}</button></div>
            </div>
            <div className="roll-wrap">
              <div className="roll-grid">
                <div className="roll-ruler"><span>C8</span><span>C7</span><span>C6</span><span>C5</span><span>C4</span></div>
                <div className="roll-canvas">
                  {Array.from({ length: 9 }, (_, i) => <div className="octave-line" key={i} style={{ left: `${i * 12.5}%` }} />)}
                  <div className="roll-glow" />
                  {song && mode !== 'free' && currentNotes.map(note => {
                    // Use the exact same horizontal geometry as the rendered piano key below.
                    // White notes occupy one white-key slot; black notes are centered on the
                    // boundary between their neighboring white keys, just like the black keys.
                    const whiteIndex = visibleKeys.filter(key => !isBlack(key) && key < note.midi).length;
                    const black = isBlack(note.midi);
                    const x = black ? whiteIndex * whiteKeyWidth - blackKeyWidth / 2 : whiteIndex * whiteKeyWidth;
                    const width = black ? blackKeyWidth : whiteKeyWidth;
                    const y = 90 - ((note.time - position) / 5.5) * 90;
                    const height = Math.max(2, (note.duration / 5.5) * 90);
                    const hit = hits[note.id];
                    const isTarget = (mode === 'follow' && activeGroupIds.has(note.id)) || (mode === 'tutorial' && tutorialMidi.has(note.midi) && note.time <= position && note.time + note.duration > position);
                    return <div key={note.id} className={`fall-note ${black ? 'black-note' : ''} ${isTarget ? 'target-note' : ''} ${hit === 'hit' ? 'hit-note' : ''} ${hit === 'miss' ? 'miss-note' : ''}`} style={{ left: `${x}%`, top: `${y}%`, width: `${width}%`, height: `${Math.min(height, 100)}%` }} title={`${note.name} · ${note.track}`}><span>{note.name}</span></div>;
                  })}
                  {mode === 'follow' && currentGroup.length > 0 && <div className="wait-line"><span>PLAY THIS NOTE</span></div>}
                  {mode === 'tutorial' && <div className="wait-line"><span>WATCH & LISTEN · AUTO PLAY</span></div>}
                  {!song && <div className="empty-roll"><div className="empty-roll-icon"><FileMusic size={23} /></div><strong>Your piano roll is waiting</strong><span>Upload a MIDI file to see every note mapped to the keyboard.</span><button className="text-button" onClick={() => fileInput.current?.click()}>Choose a MIDI file <ChevronRight size={14} /></button></div>}
                  <div className="playhead" />
                </div>
              </div>
            </div>
            <div className="piano-keyboard">
              <div className="piano-range"><span>FULL 88-KEY INPUT · A0 — C8</span><span className="core-range-rail"><i /> NO MODIFIERS · PRESS ANY MAPPED KEY</span></div>
              <div className="keys">
                {visibleKeys.filter(n => !isBlack(n)).map(midi => {
                  const active = pressed.has(midi) || tutorialMidi.has(midi);
                  const map = keyboardMap.get(midi);
                  return <button key={midi} title={`${noteName(midi)} · ${map ? keyLabel(map) : 'No keyboard mapping'}`} className={`piano-key white-key ${midi >= 48 && midi <= 83 ? 'core-key' : 'outer-key'} ${midi === 60 ? 'middle-c-key' : ''} ${active ? 'key-pressed' : ''} ${activeMidi.has(midi) ? 'key-target' : ''}`} style={{ width: `${whiteKeyWidth}%` }} onPointerDown={e => { e.preventDefault(); void pressNote(midi); }} onPointerUp={() => releaseNote(midi)} onPointerLeave={() => releaseNote(midi)}><span className="key-note">{noteName(midi)}</span><span className="key-letter">{map ? keyLabel(map) : ''}</span></button>;
                })}
                {visibleKeys.filter(n => isBlack(n)).map(midi => {
                  const prevWhite = visibleKeys.filter(n => !isBlack(n) && n < midi).length;
                  const active = pressed.has(midi) || tutorialMidi.has(midi);
                  const map = keyboardMap.get(midi);
                  return <button key={midi} title={`${noteName(midi)} · ${map ? keyLabel(map) : 'No keyboard mapping'}`} className={`piano-key black-key ${midi >= 48 && midi <= 83 ? 'core-key' : 'outer-key'} ${midi === 61 ? 'middle-c-sharp' : ''} ${active ? 'key-pressed' : ''} ${activeMidi.has(midi) ? 'key-target' : ''}`} style={{ left: `${prevWhite * whiteKeyWidth - blackKeyWidth / 2}%`, width: `${blackKeyWidth}%` }} onPointerDown={e => { e.preventDefault(); void pressNote(midi); }} onPointerUp={() => releaseNote(midi)} onPointerLeave={() => releaseNote(midi)}><span className="key-letter">{map ? keyLabel(map) : ''}</span></button>;
                })}
              </div>
            </div>
            <div className="player-controls">
              <div className="player-left"><button className="icon-button" onClick={() => { resetSession(); }} title="Restart"><RotateCcw size={16} /></button><button className="icon-button" onClick={() => seek(position - 5)} title="Back five seconds"><SkipBack size={16} /></button><button className="play-button" onClick={togglePlayback} disabled={!song}>{playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}</button><button className="icon-button" onClick={() => seek(position + 5)} title="Forward five seconds"><SkipForward size={16} /></button></div>
              <div className="timeline"><div className="timeline-track" onClick={e => { if (!song) return; const rect = e.currentTarget.getBoundingClientRect(); seek(((e.clientX - rect.left) / rect.width) * song.duration); }}><div className="timeline-fill" style={{ width: `${progress}%` }} /><div className="timeline-knob" style={{ left: `${progress}%` }} /></div><div className="timeline-labels"><span>{fmtTime(position)}</span><span>{fmtTime(song?.duration ?? 0)}</span></div></div>
              <div className="player-right"><label className="speed-control"><Gauge size={14} /><select value={speed} onChange={e => setSpeed(Number(e.target.value))}><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1">1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option></select></label><button className="icon-button" onClick={() => setMuted(v => !v)}>{muted ? <VolumeX size={16} /> : <Volume2 size={16} />}</button></div>
            </div>
          </section>

          <div className="stats-row">
            <div className="stat-card"><div className="stat-icon purple"><Target size={16} /></div><div><span>ACCURACY</span><strong>{mode === 'free' || mode === 'tutorial' ? '—' : `${accuracy}%`}</strong></div><small>{mode === 'tutorial' ? 'Auto playback' : mode === 'free' ? 'Free play' : `${totalHits} notes hit`}</small></div>
            <div className="stat-card"><div className="stat-icon green"><Sparkles size={16} /></div><div><span>NOTES HIT</span><strong>{mode === 'free' || mode === 'tutorial' ? '—' : totalHits}</strong></div><small>{mode === 'tutorial' ? 'Watch & listen' : mode === 'free' ? 'No judgement' : `${totalMisses} missed`}</small></div>
            <div className="stat-card"><div className="stat-icon orange"><Clock3 size={16} /></div><div><span>SESSION TIME</span><strong>{fmtTime(position)}</strong></div><small>{song ? `${Math.round(song.duration)} sec total` : 'Ready when you are'}</small></div>
          </div>

          {showSettings && <section className="settings-panel">
            <div className="settings-header"><div><div className="eyebrow">PERSONALIZE YOUR INSTRUMENT</div><h3>Audio settings</h3><p>Sound source and tone shaping, kept out of the playing area.</p></div><button className="icon-button" onClick={() => setShowSettings(false)} aria-label="Close settings"><X size={17} /></button></div>
            <div className="settings-grid">
              <div className="setting-field"><span>SOUNDFONT</span><strong className="setting-current">{soundfontUrl === "https://d-buckner.github.io/salamander-piano/" ? "Salamander Grand Piano" : "Custom d-piano sample folder"}</strong><small>Active source reloads when a new URL is applied.</small></div>
              <label className="setting-field"><span>CUSTOM SAMPLE URL</span><input value={customSoundfontUrl} onChange={e => setCustomSoundfontUrl(e.target.value)} placeholder="https://example.com/piano-samples/" /><button className="setting-apply" onClick={() => { const url = customSoundfontUrl.trim(); if (/^https?:\/\//i.test(url)) setSoundfontUrl(url); }}>Apply sample folder</button></label>
              <label className="setting-field"><span>MASTER VOLUME · {masterVolume}%</span><input type="range" min="0" max="100" value={masterVolume} onChange={e => setMasterVolume(Number(e.target.value))} /></label>
              <label className="setting-field"><span>REVERB / ROOM · {reverbAmount}%</span><input type="range" min="0" max="100" value={reverbAmount} onChange={e => setReverbAmount(Number(e.target.value))} /></label>
              <label className="setting-field"><span>LOW / BODY · {toneLow.toFixed(1)} dB</span><input type="range" min="-12" max="12" step="0.5" value={toneLow} onChange={e => setToneLow(Number(e.target.value))} /></label>
              <label className="setting-field"><span>MID / PRESENCE · {toneMid.toFixed(1)} dB</span><input type="range" min="-12" max="12" step="0.5" value={toneMid} onChange={e => setToneMid(Number(e.target.value))} /></label>
              <label className="setting-field"><span>HIGH / AIR · {toneHigh.toFixed(1)} dB</span><input type="range" min="-12" max="12" step="0.5" value={toneHigh} onChange={e => setToneHigh(Number(e.target.value))} /></label>
              <label className="setting-field"><span>CHARACTER</span><select value={tonePreset} onChange={e => setTonePreset(e.target.value as TonePreset)}><option value="warm-grand">Warm Grand</option><option value="electro-swing">Electro Swing</option></select></label>
            </div>
            <p className="settings-note">Changing the sample folder reloads the piano samples. Custom URLs must provide d-piano-compatible samples. Standard .sf2 files are not loaded directly by the current sampler.</p>
          </section>}
          {showTracks && <section className="track-popover track-mixer"><div><strong>Track / Instrument Mixer</strong><button onClick={() => setShowTracks(false)} aria-label="Close mixer"><X size={15} /></button></div>
            <label className="band-volume"><span>BACKING BAND VOLUME</span><input aria-label="Backing band volume" type="range" min="0" max="100" value={backingVolume} onChange={e => setBackingVolume(Number(e.target.value))} /><b>{backingVolume}%</b></label>
            {song?.tracks.length ? song.tracks.map(track => <div className="mixer-track" key={track.id}>
              <div className="mixer-track-name"><i className={track.percussion ? 'drum-dot' : ''} /><span><strong>{track.name}</strong><small>{track.instrumentName} · {track.percussion ? 'Drums' : track.family} · Ch {track.channel + 1}{track.programNumber >= 0 && !track.percussion ? ` · GM ${track.programNumber + 1}` : ''} · {track.noteCount} notes</small><em className={`sample-state sample-${backingLoadStates[track.id] ?? 'idle'}`}>{backingLoadStates[track.id] === 'loading' ? 'Loading samples…' : backingLoadStates[track.id] === 'ready' ? 'Sampled · ready' : backingLoadStates[track.id] === 'fallback' ? 'Synth fallback' : ''}</em></span></div>
              <select aria-label={`Role for ${track.name}`} value={trackRoles[track.id] ?? track.defaultRole} onChange={e => { const role = e.target.value as TrackRole; resetSession(); setTrackRoles(current => ({ ...current, [track.id]: role })); setSong(current => current ? { ...current, notes: current.allNotes.filter(note => { const selected = trackRoles[note.trackId] ?? current.tracks.find(item => item.id === note.trackId)?.defaultRole ?? 'band'; return note.trackId === track.id ? role === 'piano' : selected === 'piano'; }), backingNotes: current.allNotes.filter(note => { const selected = trackRoles[note.trackId] ?? current.tracks.find(item => item.id === note.trackId)?.defaultRole ?? 'band'; return note.trackId === track.id ? role === 'band' : selected === 'band'; }) } : current); }}>
                <option value="piano">You Play (Piano)</option><option value="band">Band Auto-Play</option><option value="mute">Mute</option>
              </select>
            </div>) : <p>No track data available</p>}
            <p className="mixer-note">Piano tracks alone appear in Follow Along and Score Mode. Override any track role here.</p></section>}
          {showMap && <section className="keymap-panel"><div className="keymap-header"><div><div className="eyebrow">FULL RANGE INPUT</div><h3>Laptop keyboard map</h3><p>All 88 notes use separate physical keys. No Shift or Alt layers.</p></div><button className="icon-button" onClick={() => setShowMap(false)}><X size={17} /></button></div>{keyMapRows.map((row, index) => <div className="keymap-row" key={index}><span className="layer-label">{row.label}</span><div className="keymap-keys">{row.notes.map(item => <div className="keymap-key" key={item.code}><kbd>{}{keyLabel(item.code)}</kbd><span>{noteName(item.midi)}</span></div>)}</div></div>)}<p className="keymap-hint">Use the number row, QWERTY letter rows, punctuation, function keys, navigation keys, and numpad. Every note has its own physical key; no modifier keys are needed. Hold multiple keys together to play chords.</p></section>}
          <footer><span>MELODY PIANO STUDIO <i>·</i> LOCAL MIDI ENGINE</span><span><CircleHelp size={13} /> Press <kbd>SPACE</kbd> to play / pause</span></footer>
        </section>
      </div>
    </main>
  );
}

export default App;

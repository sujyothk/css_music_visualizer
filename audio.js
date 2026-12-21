// Sound in, numbers out: songs, live input, frequency bands, beats and the demo track.

const BANDS = 96;
const MIN_HZ = 40;
const MAX_HZ = 14000;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const audio = document.getElementById('audio');
const bands = new Float32Array(BANDS); // bass to treble, 0 to 1
const wave = new Float32Array(2048); // the raw waveform, -1 to 1
const sound = { bass: 0, mid: 0, treble: 0, level: 0, beat: 0, beats: 0, tempo: 0 };

let context;
let analyser;
let fader; // fades songs in and out
let leveller; // makes quiet music fill the screen, without changing what you hear
let volume;
let levels;
let live; // { stream, node } while listening to a microphone or tab

// An audio element can only be connected once, so every song shares this setup.
function setUpAudio() {
  if (!context) {
    context = new AudioContext();
    analyser = context.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0.55;
    analyser.minDecibels = -85;
    analyser.maxDecibels = -18;
    levels = new Uint8Array(analyser.frequencyBinCount);
    volume = context.createGain();
    volume.connect(context.destination);

    fader = context.createGain();
    leveller = context.createGain();
    leveller.connect(analyser);
    quick = context.createAnalyser();
    quick.fftSize = 1024;
    quick.smoothingTimeConstant = 0;
    quick.minDecibels = -85;
    quick.maxDecibels = -18;
    quickLevels = new Uint8Array(quick.frequencyBinCount);
    leveller.connect(quick);
    fader.connect(leveller);
    fader.connect(volume);

    // Volume comes after the analyser's branch, so turning it down keeps the visuals.
    // Live input only reaches the analyser, so a microphone can't feed back.
    context.createMediaElementSource(audio).connect(fader);
  }
  context.resume();
}

// Resolves when the fade is done
function fadeSong(to, seconds) {
  const now = context.currentTime;
  const { gain } = fader;
  const from = gain.value;
  gain.cancelScheduledValues(now);
  gain.setValueAtTime(from, now);
  gain.linearRampToValueAtTime(to, now + seconds);
  return new Promise((done) => { setTimeout(done, seconds * 1000); });
}

function startLive(stream) {
  setUpAudio();
  stopLive();
  const node = context.createMediaStreamSource(stream);
  node.connect(leveller);
  live = { stream, node };
}

function stopLive() {
  if (!live) return;
  live.node.disconnect();
  live.stream.getTracks().forEach((track) => track.stop());
  live = null;
}

/* Analysis */

const hzAt = (t) => MIN_HZ * (MAX_HZ / MIN_HZ) ** t;

// Loudest level (0 to 1) between two frequencies, so narrow peaks are never skipped
function levelBetween(fromHz, toHz) {
  const from = (fromHz * analyser.fftSize) / context.sampleRate;
  const to = (toHz * analyser.fftSize) / context.sampleRate;
  // Bass bands are narrower than one reading, so blend between the nearest two
  const i = Math.floor(from);
  const low = levels[i] || 0;
  let peak = low + ((levels[i + 1] || 0) - low) * (from - i);
  for (let n = Math.ceil(from); n < to; n++) peak = Math.max(peak, levels[n] || 0);
  return peak / 255;
}

const average = (from, to) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += bands[i];
  return sum / (to - from);
};

let bassTrend = 0;
let biggestJump = 0;
let sinceBeat = 0;
let pretending = 0; // how much of the start screen's made-up wave is left

function findBeat(dt) {
  let bass = 0;
  for (let hz = 45; hz < 150; hz += 15) bass += levelBetween(hz, hz + 15) / 7;
  sinceBeat += dt;
  // A beat is a jump above the recent bass level, and close to the biggest recent jump,
  // so bass notes between the drums don't count. The gap caps it at about three a second.
  const jump = bass - bassTrend;
  biggestJump = Math.max(jump, biggestJump * Math.exp(-dt * 0.25));
  if (bass > 0.3 && jump > Math.max(0.07, biggestJump * 0.65) && sinceBeat > 0.3) {
    sound.beat = 1;
    sound.beats++;
    sinceBeat = 0;
  }
  bassTrend += (bass - bassTrend) * Math.min(1, dt * 6);
}

// Aims for the loudest frequency to sit near the top of the scale. Turns down quickly and
// up slowly, so a quiet verse still looks quieter than the chorus.
let loudest = 0;
let boost = 0; // decibels
function levelOut(dt) {
  let peak = 0;
  for (const level of levels) if (level > peak) peak = level;
  peak /= 255;
  if (peak < 0.12) return; // silence, not quiet music
  loudest = Math.max(peak, loudest - dt * 0.12);
  const off = (0.93 - loudest) * (analyser.maxDecibels - analyser.minDecibels);
  if (Math.abs(off) < 2) return;
  boost = Math.max(-12, Math.min(30, boost + off * Math.min(1, dt * (off < 0 ? 3 : 0.6))));
  leveller.gain.setTargetAtTime(10 ** (boost / 20), context.currentTime, 0.05);
}

// Tempo: note how strongly new sounds start, 50 times a second, over the last 8 seconds.
// The right tempo is the one where that pattern best lines up with itself a few beats later.
const SLOTS = 400;
const SLOT = 0.02;
const starts = new Float32Array(SLOTS);
const lastLevels = new Float32Array(48);
let slot = 0;
let slotTime = 0;
let slotPeak = 0;
let heard = 0;

function findTempo(dt) {
  let fresh = 0;
  for (let i = 0; i < 48; i++) {
    const level = levelBetween(hzAt(i / 48), hzAt((i + 1) / 48));
    fresh += Math.max(0, level - lastLevels[i]) * (i < 12 ? 3 : 1); // drums and bass count most
    lastLevels[i] = level;
  }
  slotPeak = Math.max(slotPeak, fresh);
  slotTime += dt;
  while (slotTime >= SLOT) {
    slotTime -= SLOT;
    starts[slot++ % SLOTS] = slotPeak;
    if (slotTime < SLOT) slotPeak = 0;
    heard++;
    if (heard > 150 && heard % 25 === 0) measureTempo();
  }
}

function measureTempo() {
  const count = Math.min(heard, SLOTS);
  const line = Array.from({ length: count }, (_, i) => starts[(slot - count + i + SLOTS * 2) % SLOTS]);
  const mean = line.reduce((a, b) => a + b, 0) / count;
  for (let i = 0; i < count; i++) line[i] -= mean;
  const match = (lag) => {
    let sum = 0;
    for (let i = lag; i < count; i++) sum += line[i] * line[i - lag];
    return sum / (count - lag);
  };
  const energy = match(0);
  if (energy < 1e-4) return;
  const matches = Array.from({ length: Math.min(count - 30, 180) }, (_, lag) => match(lag) / energy);
  let best = 0;
  let found = 0;
  for (let tempo = 70; tempo <= 180; tempo += 0.5) {
    let score = 0;
    let used = 0;
    for (let beats = 1; beats <= 4; beats++) {
      const lag = (beats * 60) / tempo / SLOT;
      const i = Math.floor(lag);
      if (i + 1 >= matches.length) break;
      score += matches[i] + (matches[i + 1] - matches[i]) * (lag - i);
      used++;
    }
    // Half and double speed also line up, so lean gently towards everyday tempos
    score = (score / used) * Math.exp(-0.5 * (Math.log2(tempo / 118) / 0.75) ** 2);
    if (score > best) [best, found] = [score, tempo];
  }
  if (best < 0.12) return; // no steady beat, so keep the last answer
  const close = Math.abs(found - sound.tempo) < 6;
  sound.tempo = sound.tempo && close ? sound.tempo + (found - sound.tempo) * 0.3 : found;
}

function forgetTempo() {
  sound.tempo = heard = slotPeak = 0;
  starts.fill(0);
  forgetParts();
}

function updateSound(dt) {
  analyser.getByteFrequencyData(levels);
  levelOut(dt);
  analyser.getFloatTimeDomainData(wave);
  if (pretending > 0) {
    pretending = Math.max(0, pretending - dt * 1.5);
    for (let i = 0; i < wave.length; i++) wave[i] += (pretendWave(i, time) - wave[i]) * pretending;
  }
  for (let i = 0; i < BANDS; i++) {
    const t = i / BANDS;
    // Treble is naturally quieter, so lift it a little
    const target = Math.min(1, levelBetween(hzAt(t), hzAt(t + 1 / BANDS)) * (0.88 + 0.3 * t)) ** 1.6;
    bands[i] += (target - bands[i]) * Math.min(1, dt * (target > bands[i] ? 32 : 9));
  }
  sound.beat *= Math.exp(-dt * 5);
  findBeat(dt);
  findTempo(dt);
  findParts(dt);
  summarise();
}

const pretendWave = (i, t) => 0.16 * Math.sin(i * 0.012 + t) * Math.sin(i * 0.0031 - t * 0.7);

// Gentle made-up movement for the start screen
function pretendSound(t) {
  for (let i = 0; i < BANDS; i++) {
    const target = 0.2 + 0.13 * Math.sin(i * 0.17 + t * 1.3) + 0.09 * Math.sin(i * 0.41 - t * 0.9);
    bands[i] += (target - bands[i]) * 0.08;
  }
  for (let i = 0; i < wave.length; i++) wave[i] += (pretendWave(i, t) - wave[i]) * 0.08;
  pretending = 1;
  summarise();
}

function summarise() {
  sound.bass = average(0, 24);
  sound.mid = average(24, 62);
  sound.treble = average(62, BANDS);
  sound.level = average(0, BANDS);
  if (calm.matches) sound.beat = 0; // no pulsing for people who ask for less motion
}

/* Demo track: 32 seconds of synth at 120 beats a minute, made in the browser */

async function makeDemo() {
  const rate = 44100;
  const beat = 0.5;
  const bar = beat * 4;
  const length = bar * 16;
  const ctx = new OfflineAudioContext(2, rate * length, rate);
  const out = ctx.createDynamicsCompressor();
  out.connect(ctx.destination);
  const ducked = ctx.createGain(); // dips on every kick
  ducked.connect(out);

  const noise = ctx.createBuffer(1, rate, rate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < rate; i++) samples[i] = Math.random() * 2 - 1;

  const pitch = (note) => 440 * 2 ** ((note - 69) / 12);
  const fade = (time, peak, seconds, to) => {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(peak, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + seconds);
    gain.connect(to);
    return gain;
  };
  const filter = (type, hz, to) => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    node.connect(to);
    return node;
  };
  const tone = (type, hz, time, seconds, to, detune = 0) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, time);
    osc.detune.value = detune;
    osc.connect(to);
    osc.start(time);
    osc.stop(time + seconds);
    return osc;
  };
  const hiss = (time, peak, seconds, type, hz) => {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.connect(filter(type, hz, fade(time, peak, seconds, out)));
    source.start(time, Math.random() * 0.5, seconds);
  };

  const chords = [[45, 60, 64, 69], [41, 60, 65, 69], [48, 60, 64, 67], [43, 59, 62, 67]];
  for (let b = 0; b < 16; b++) {
    const start = b * bar;
    const [root, ...notes] = chords[b % 4];

    const pad = ctx.createGain();
    pad.gain.value = 0.035;
    pad.connect(ducked);
    const padFilter = filter('lowpass', 500 + b * 170, pad);
    for (const note of notes) for (const detune of [-9, 9]) tone('sawtooth', pitch(note), start, bar, padFilter, detune);

    for (let i = 0; i < 4; i++) {
      const time = start + i * beat;
      tone('sine', 150, time, 0.35, fade(time, 0.95, 0.32, out)).frequency.exponentialRampToValueAtTime(44, time + 0.12);
      ducked.gain.setValueAtTime(0.25, time);
      ducked.gain.linearRampToValueAtTime(1, time + 0.32);
      if (b >= 4) hiss(time + beat / 2, 0.3, 0.09, 'highpass', 7500);
      if (b >= 4 && i % 2) hiss(time, 0.5, 0.2, 'bandpass', 1900);
    }
    for (let i = 0; i < 8; i++) {
      const time = start + (i * beat) / 2;
      if (b >= 2 && i % 2) tone('sawtooth', pitch(root), time, 0.24, filter('lowpass', 520, fade(time, 0.35, 0.23, ducked)));
    }
    for (let i = 0; i < 16; i++) {
      const time = start + (i * beat) / 4;
      const note = notes[i % 3] + 12 * (1 + (Math.floor(i / 3) % 2));
      if (b >= 6) tone('triangle', pitch(note), time, 0.2, fade(time, 0.17, 0.19, ducked));
    }
  }
  return toWav(await ctx.startRendering());
}

function toWav(buffer) {
  const channels = [buffer.getChannelData(0), buffer.getChannelData(1)];
  const bytes = buffer.length * 4;
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const text = (at, value) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, bytes, true);
  let at = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (const channel of channels) {
      view.setInt16(at, Math.max(-1, Math.min(1, channel[i])) * 32767, true);
      at += 2;
    }
  }
  return new Blob([view], { type: 'audio/wav' });
}

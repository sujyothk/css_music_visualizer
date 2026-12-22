// Guesses which instruments are playing. There is no real separation here: it goes by where
// the energy is, and by how each note behaves once it has started.

const DRUMS = ['kick', 'snare', 'hats'];
const PARTS = ['bass', 'guitar', 'voice', 'keys', 'sax'];

// hit: 1 at the moment something is struck, then fading. level: how present it is.
// pitch: 0 (low) to 1 (high) within the instrument's own range.
const drums = Object.fromEntries(DRUMS.map((name) => [name, { hit: 0, hits: 0, level: 0, usual: 0, biggest: 0, wait: 0 }]));
const parts = Object.fromEntries(PARTS.map((name) => [name, { hit: 0, hits: 0, level: 0, pitch: 0.5 }]));
const pluck = { hit: 0, hits: 0, level: 0, usual: 0, biggest: 0, wait: 0 };

let quick; // a second analyser with a short memory, for the timing of hits
let quickLevels;
let notes = []; // { hz, loud, age, drift, fall, seen, from, since, checks }

function forgetParts() {
  notes = [];
  for (const part of [...Object.values(drums), ...Object.values(parts), pluck]) {
    for (const key of ['hit', 'level', 'usual', 'biggest', 'wait']) if (key in part) part[key] = 0;
  }
}

function findParts(dt) {
  quick.getByteFrequencyData(quickLevels);
  const step = context.sampleRate / quick.fftSize;
  const loudness = (from, to) => {
    let sum = 0;
    const first = Math.max(1, Math.round(from / step));
    const last = Math.max(first, Math.round(to / step));
    for (let i = first; i <= last; i++) sum += quickLevels[i];
    return sum / (last - first + 1) / 255;
  };

  /* Drums: sudden jumps in the right places */
  const high = Math.max(loudness(5000, 8000), loudness(8000, 14000));
  const low = loudness(43, 110);
  const body = loudness(180, 500);
  const crack = loudness(2300, 4200);
  // Cymbals spill a little into every range, so the others only count when they hold their own
  strike(drums.kick, low, dt, 0.18, 0.16, low > high - 0.05 && low > body - 0.1);
  // A snare is a crack across the middle and the top at the same moment
  const snare = Math.min(crack, loudness(3500, 9000) * 1.1, body * 1.15);
  strike(drums.snare, snare, dt, 0.2, 0.2, crack > high - 0.045 && body > high - 0.15, 0.7);
  strike(drums.hats, high, dt, 0.14, 0.09);

  /* Notes: follow every clear peak in the spectrum from one frame to the next */
  const width = context.sampleRate / analyser.fftSize;
  const found = [];
  for (let i = Math.round(50 / width); i < 3600 / width; i++) {
    const here = levels[i];
    if (here < 70 || here < levels[i - 1] || here <= levels[i + 1]) continue;
    const around = (levels[i - 5] + levels[i - 4] + levels[i + 4] + levels[i + 5]) / 4;
    if (here - around < 26) continue;
    // The true peak sits between readings, so fit a curve through three of them
    const bend = levels[i - 1] - 2 * here + levels[i + 1];
    found.push({ hz: (i + (bend ? (0.5 * (levels[i - 1] - levels[i + 1])) / bend : 0)) * width, loud: here / 255 });
  }
  for (const note of notes) note.seen += dt;
  for (const peak of found) {
    let match = null;
    let closest = 90; // cents
    for (const note of notes) {
      const apart = Math.abs(1200 * Math.log2(peak.hz / note.hz));
      if (apart < closest) [closest, match] = [apart, note];
    }
    if (!match) {
      notes.push({ ...peak, age: 0, drift: 0, bend: 0, fall: 0, seen: 0, from: peak, since: 0, checks: 0 });
      continue;
    }
    match.age += match.seen;
    match.since += match.seen;
    if (peak.loud > match.loud + 0.12) {
      Object.assign(match, { age: 0, since: 0, checks: 0, from: peak }); // struck again
    } else if (peak.loud > match.from.loud + 0.04) {
      Object.assign(match, { since: 0, from: peak }); // still swelling
    } else if (match.since > 0.08) {
      // Compare across a longer stretch than one frame, where a reading is mostly jitter
      match.bend = (1200 * Math.log2(peak.hz / match.from.hz)) / match.since; // which way, just now
      const drift = Math.abs(match.bend);
      const fall = (match.from.loud - peak.loud) / match.since;
      const ease = match.checks > 1 ? 0.4 : 1;
      match.drift += (drift - match.drift) * ease;
      match.fall += (fall - match.fall) * ease;
      Object.assign(match, { from: peak, since: 0, checks: match.checks + 1 });
    }
    Object.assign(match, peak, { seen: 0 });
  }
  notes = notes.filter((note) => note.seen < 0.09);

  const held = notes.filter((note) => note.checks > 1);
  const strongest = (list) => list.reduce((best, note) => (note.loud > (best?.loud || 0) ? note : best), null);
  const total = (list, enough) => Math.min(1, list.reduce((sum, note) => sum + note.loud, 0) / enough);

  // Bass notes can be short, so one check is enough. A kick dies away faster, and drops in pitch.
  const deep = notes.filter((note) => note.checks > 0 && note.hz < 180 && note.fall < 1.5 && note.drift < 400);
  const middle = held.filter((note) => note.hz >= 180);
  // Sung notes never sit still. But a chord from several instruments also seems to wobble, as
  // they beat against each other, so a voice also needs an overtone that bends the same way at
  // the same moment: one source moves all its overtones together, a crowd moves them at random.
  const together = (note) => notes.some((other) => {
    const apart = Math.log2(other.hz / note.hz);
    const overtone = [1, Math.log2(3), -1].some((step) => Math.abs(apart - step) * 1200 < 45);
    return overtone && other.drift > 150 && Math.sign(other.bend) === Math.sign(note.bend) && Math.abs(other.bend) > 80;
  });
  const wobbly = middle.filter((note) => note.drift > 200 && note.drift < 2000 && Math.abs(note.bend) > 80 && together(note));
  const still = middle.filter((note) => note.drift <= 200);
  const falling = still.filter((note) => note.fall > 0.14); // plucked strings fade from the start
  const steady = still.filter((note) => note.fall <= 0.14);
  const chord = steady.filter((note) => note.hz < 760);
  const lead = strongest(steady.filter((note) => note.hz > 480 && note.hz < 1500));
  const top = strongest(middle);

  if (strike(pluck, loudness(200, 1300) - high * 0.5, dt, 0.09, 0.07)) parts.guitar.hits++;
  const heard = {
    bass: [total(deep, 0.6), strongest(deep), 45, 180],
    guitar: [total(falling, 1.6), strongest(falling), 170, 1000],
    voice: [total(wobbly, 1.3), strongest(wobbly), 170, 1000],
    // Three or more tones held together make a chord; one that stands clear on top is a solo
    keys: [chord.length >= 3 ? total(chord, 2) : 0, strongest(chord), 170, 760],
    sax: [lead && lead.loud > (top?.loud || 0) - 0.03 && chord.length < 3 ? Math.min(1, lead.loud * 1.3) : 0, lead, 480, 1500],
  };
  for (const [name, [level, note, from, to]] of Object.entries(heard)) {
    const part = parts[name];
    if (level > part.level + 0.25 && part.hit < 0.3) {
      part.hit = 1;
      if (name !== 'guitar') part.hits++;
    }
    if (name === 'guitar') part.hit = Math.max(part.hit, pluck.hit * Math.min(1, part.level * 2));
    part.level += (level - part.level) * (1 - Math.exp(-dt * (level > part.level ? 5 : 1.6)));
    part.hit *= Math.exp(-dt * 7);
    if (note) {
      const pitch = Math.max(0, Math.min(1, Math.log(note.hz / from) / Math.log(to / from)));
      part.pitch += (pitch - part.pitch) * (1 - Math.exp(-dt * 12));
    }
  }
}

// Notices when a level jumps well above where it has been. Returns true on a hit.
function strike(drum, now, dt, gap, least, fits = true, share = 0.5) {
  const jump = now - drum.usual;
  drum.biggest = Math.max(jump, drum.biggest * Math.exp(-dt * 0.3));
  drum.usual += jump * (1 - Math.exp(-dt * (jump > 0 ? 14 : 22)));
  drum.wait += dt;
  drum.hit *= Math.exp(-dt * 9);
  drum.level *= Math.exp(-dt * 0.45);
  if (jump < Math.max(least, drum.biggest * share) || drum.wait < gap || !fits) return false;
  drum.wait = 0;
  drum.hit = 1;
  drum.hits++;
  drum.level = Math.min(1, drum.level + 0.4);
  return true;
}

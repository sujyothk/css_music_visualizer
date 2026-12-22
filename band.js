// Band: four players in silhouette against a setting sun. The drummer follows the drums.
// The three in front share out bass, guitar, voice, keys and sax, and swap when the music does.

// Everything is measured in metres from a point on the floor between the feet, y going down.
const newBand = () => ({
  phase: 0, // beats, so whole numbers land on the beat
  beats: 0,
  rate: 50,
  pull: 0, // how far off the beat the dancing is, put right a little at a time
  move: 0.3, // how much everyone is moving
  sinceSwap: 0,
  heard: Object.fromEntries(PARTS.map((name) => [name, 0])),
  usual: Object.fromEntries(PARTS.map((name) => [name, 0])), // over the last 20 seconds or so
  players: [
    { x: -0.212, hair: 'round', wide: 1, plays: 'bass' },
    { x: -0.078, hair: 'short', wide: 1.08, plays: 'voice' },
    { x: 0.243, hair: 'long', wide: 0.95, plays: 'guitar' },
  ].map((player) => ({ ...player, trick: null, flair: 0, next: null, up: 1, held: 0, stroke: 1, accent: 0, pitch: 0.5, busy: 0 })),
  drummer: { trick: null, shaker: 0, sinceDrum: 0, hits: 0, side: 1, stroke: 1, kick: 0, snare: 0, hats: 0, crash: 0, reach: 0, count: 0, fills: false, fill: 0, tom: 0, tomHit: 0, lastSnare: 0, rolls: 0 },
  dt: 0,
  trickIn: 12 + Math.random() * 15, // seconds until someone shows off
  elbows: {}, // which way each elbow bends, so it never flips over from one frame to the next
});
let band = newBand();

const between = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const glide = (from, to, dt, rate) => from + (to - from) * (1 - Math.exp(-dt * rate));

/* Who plays what */

function rehearse(dt) {
  band.dt = dt;
  const calmly = calm.matches ? 0.3 : 1;
  // Fast songs are danced at half speed, which also stops the dancing lurching when the tempo
  // reading flips between a speed and its double
  const tempo = sound.tempo > 135 ? sound.tempo / 2 : sound.tempo || 110;
  band.rate = glide(band.rate, isPlaying() ? tempo : 50, dt, 1.5);
  band.phase += (dt * band.rate) / 60;
  if (band.beats !== sound.beats) {
    band.beats = sound.beats;
    band.pull = (Math.round(band.phase) - band.phase) * 0.35;
  }
  const pulled = band.pull * Math.min(1, dt * 5);
  band.phase += pulled;
  band.pull -= pulled;
  band.move = glide(band.move, (isPlaying() ? 0.45 + Math.min(0.75, sound.level * 1.4) : 0.22) * calmly, dt, 2);
  band.sinceSwap += dt;
  for (const name of PARTS) {
    band.heard[name] = glide(band.heard[name], parts[name].level, dt, 1.1);
    band.usual[name] = glide(band.usual[name], band.heard[name], dt, 0.05);
  }
  // In a full mix most parts read as loud, so a part that has just come in counts for more:
  // that is what a listener notices, like a sax solo starting
  const weight = (name) => band.heard[name] + Math.max(0, band.heard[name] - band.usual[name]) * 1.2;

  // One swap at a time: the player whose part matters least takes up the loudest part nobody
  // has. It has to be clearly louder, and players keep an instrument for a few seconds.
  const taken = band.players.map((player) => player.next || player.plays);
  const [wanted] = PARTS.filter((name) => !taken.includes(name)).sort((a, b) => weight(b) - weight(a));
  const [spare] = band.players.filter((player) => !player.next && player.up === 1).sort((a, b) => weight(a.plays) - weight(b.plays));
  const onBeat = sound.beat > 0.8 || band.sinceSwap > 5;
  if (isPlaying() && spare && spare.held > 5 && band.sinceSwap > 1.5 && onBeat && weight(wanted) > Math.max(0.3, weight(spare.plays) + 0.2)) {
    spare.next = wanted;
    band.sinceSwap = 0;
  }

  // Now and then, on a beat, somebody does a trick
  band.trickIn -= isPlaying() ? dt : 0;
  const ready = band.players.filter((player) => player.busy > 0.3 && player.up === 1 && !player.next);
  if (band.trickIn <= 0 && sound.beat > 0.8 && !calm.matches && !band.players.some((player) => player.next)) {
    const who = [...ready, ...(drums.snare.level > 0.2 && band.drummer.shaker === 0 ? [band.drummer] : [])];
    const performer = who[Math.floor(Math.random() * who.length)];
    if (performer) {
      const name = performer === band.drummer ? 'twirl' : ['jump', 'spin', 'rock'][Math.floor(Math.random() * 3)];
      performer.trick = { name, at: band.phase, beats: { jump: 1, spin: 2, rock: 3, twirl: 2 }[name] };
    }
    band.trickIn = 15 + Math.random() * 20;
  }
  for (const performer of [...band.players, band.drummer]) {
    if (performer.trick && band.phase - performer.trick.at >= performer.trick.beats) performer.trick = null;
  }

  for (const player of band.players) {
    player.held += dt;
    if (player.next) {
      player.up = Math.max(0, player.up - dt / 0.38);
      if (player.up === 0) {
        Object.assign(player, { plays: player.next, next: null, held: 0 });
        band.drummer.crash = 1; // the drummer marks the change
      }
    } else player.up = Math.min(1, player.up + dt / 0.48);
    const part = parts[player.plays];
    // Smoothed, so a player does not keep stopping and starting
    // A voice reading has to be higher, as a busy mix of instruments can pass for a quiet singer
    const playing = isPlaying() ? Math.min(1, Math.max(0, band.heard[player.plays] - (player.plays === 'voice' ? 0.38 : 0.12)) * 4) : 0;
    player.busy = glide(player.busy, playing, dt, 3);
    // Strums and presses keep time with the beat, and land harder when a note is heard
    player.accent = glide(player.accent, part.hit, dt, part.hit > player.accent ? 30 : 6);
    player.stroke = Math.cos(band.phase * TAU) * (0.7 + player.accent * 0.5);
    player.pitch = glide(player.pitch, part.pitch, dt, 3);
  }

  // With only shakers and cymbals left, the drummer picks up a tambourine
  const { drummer } = band;
  drummer.sinceDrum = drums.kick.hit > 0.6 || drums.snare.hit > 0.6 ? 0 : drummer.sinceDrum + dt;
  const shaking = isPlaying() && drummer.sinceDrum > 4 && drums.hats.level > 0.35;
  drummer.shaker = Math.max(0, Math.min(1, drummer.shaker + (shaking ? dt : -dt) / 0.6));
  if (drums.hats.hits !== drummer.hits) {
    drummer.hits = drums.hats.hits;
    drummer.side *= -1;
  }
  drummer.stroke = glide(drummer.stroke, drummer.side, dt, 25);
  drummer.crash *= Math.exp(-dt * 3);

  // Fills: on the last beat of some eight-beat phrases the right hand runs down the toms,
  // then hits the crash on the next one. Quick runs of snare hits count as a fill too.
  const count = Math.floor(band.phase);
  const playingDrums = isPlaying() && (drums.kick.level > 0.15 || drums.snare.level > 0.15) && drummer.shaker === 0;
  if (count !== drummer.count) {
    drummer.count = count;
    if (count % 8 === 0) {
      if (drummer.fills && playingDrums) drummer.crash = 1;
      drummer.fills = Math.random() < 0.5;
    }
  }
  if (drums.snare.hit === 1) {
    drummer.rolls = time - drummer.lastSnare < 0.22 ? drummer.rolls + 1 : 0;
    drummer.lastSnare = time;
  }
  const rolling = drummer.rolls >= 2 && time - drummer.lastSnare < 0.3;
  const fillBeat = drummer.fills && count % 8 === 7;
  drummer.fill = glide(drummer.fill, playingDrums && (fillBeat || rolling) ? 1 : 0, dt, 14);
  // Four strokes in the beat: rack tom, rack tom, floor tom, floor tom
  const quarter = (band.phase % 1) * 4;
  drummer.tom = glide(drummer.tom, quarter >= 2 ? 1 : 0, dt, 18);
  drummer.tomHit = Math.max(1 - (quarter % 1) * 2.5, 0);
  // Raises a stick ahead of a crash: while someone swaps, or at the end of a fill
  const crashNext = band.players.some((player) => player.next) || drummer.crash > 0.5 || (fillBeat && quarter > 3.2);
  drummer.reach = glide(drummer.reach, crashNext ? 1 : 0, dt, 10);
  // Sticks come down fast but not in a single frame, and go back up slowly
  for (const name of DRUMS) drummer[name] = glide(drummer[name], drums[name].hit, dt, drums[name].hit > drummer[name] ? 45 : 14);
}

/* Drawing with one flat colour */

const shape = (...points) => {
  g.beginPath();
  for (const [x, y] of points) g.lineTo(x, y);
  g.closePath();
  g.fill();
};
const dot = (x, y, wide, tall = wide, turn = 0) => {
  g.beginPath();
  g.ellipse(x, y, wide, tall, turn, 0, TAU);
  g.fill();
};
const line = (thick, ...points) => {
  g.lineWidth = thick;
  g.beginPath();
  for (const [x, y] of points) g.lineTo(x, y);
  g.stroke();
};

// A limb that is thicker at one end
function limb([ax, ay], [bx, by], from, to) {
  const angle = Math.atan2(by - ay, bx - ax);
  g.beginPath();
  g.arc(ax, ay, from, angle + Math.PI / 2, angle - Math.PI / 2);
  g.arc(bx, by, to, angle - Math.PI / 2, angle + Math.PI / 2);
  g.closePath();
  g.fill();
}

// Two bones of known length reaching from a to b. Returns the joint and where the end got to.
function reach(a, b, upper, lower, side) {
  let dx = b[0] - a[0];
  let dy = b[1] - a[1];
  let far = Math.hypot(dx, dy) || 0.001;
  const most = (upper + lower) * 0.998;
  if (far > most) {
    dx *= most / far;
    dy *= most / far;
    far = most;
  }
  const along = Math.max(-upper, Math.min(upper, (upper * upper - lower * lower + far * far) / (2 * far)));
  const out = Math.sqrt(upper * upper - along * along) * side;
  return [[a[0] + (dx * along - dy * out) / far, a[1] + (dy * along + dx * out) / far], [a[0] + dx, a[1] + dy]];
}

function arm(shoulder, hand, side, name, long = 1) {
  // An elbow can bend two ways. It always heads for the one that hangs down and away from the
  // body, and slides there over a moment rather than flipping in a single frame.
  const relaxed = ([[x, y]]) => y + x * side * 0.6;
  const [one, other] = [reach(shoulder, hand, 0.3 * long, 0.29 * long, 1), reach(shoulder, hand, 0.3 * long, 0.29 * long, -1)];
  const lean = relaxed(one) > relaxed(other) + 0.02 ? 1 : relaxed(other) > relaxed(one) + 0.02 ? 0 : band.elbows[name] ?? 1;
  const weight = (band.elbows[name] = name in band.elbows ? glide(band.elbows[name], lean, band.dt, 9) : lean);
  const elbow = between(other[0], one[0], weight);
  const wrist = one[1];
  limb(shoulder, elbow, 0.075, 0.055);
  limb(elbow, wrist, 0.055, 0.034);
  dot(wrist[0], wrist[1], 0.042);
}

function leg(hip, foot, side) {
  const [knee, ankle] = reach(hip, [foot[0], foot[1] - 0.07], 0.43, 0.43, side);
  limb(hip, knee, 0.098, 0.058);
  limb(knee, ankle, 0.058, 0.04);
  const toe = foot[0] + (foot[0] > hip[0] ? 0.14 : -0.14);
  shape([ankle[0] - 0.045, ankle[1]], [ankle[0] + 0.045, ankle[1]], [Math.max(foot[0] + 0.05, toe), foot[1] - 0.03], [Math.max(foot[0] + 0.05, toe), foot[1]], [Math.min(foot[0] - 0.05, toe), foot[1]], [Math.min(foot[0] - 0.05, toe), foot[1] - 0.03]);
}

// A square-shouldered jacket, from the collar to the hem
function jacket(x, top, hips, hem, wide) {
  const half = 0.235 * wide;
  g.beginPath();
  g.moveTo(x - 0.06, top - 0.05);
  g.lineTo(x + 0.06, top - 0.05);
  g.lineTo(x + half - 0.03, top);
  g.quadraticCurveTo(x + half, top + 0.01, x + half, top + 0.06);
  g.quadraticCurveTo(x + half - 0.02, top + 0.2, (x + hips) / 2 + 0.155 * wide, (top + hem) / 2 + 0.04);
  g.lineTo(hips + 0.218 * wide, hem);
  g.lineTo(hips - 0.218 * wide, hem);
  g.lineTo((x + hips) / 2 - 0.155 * wide, (top + hem) / 2 + 0.04);
  g.quadraticCurveTo(x - half + 0.02, top + 0.2, x - half, top + 0.06);
  g.quadraticCurveTo(x - half, top + 0.01, x - half + 0.03, top);
  g.fill();
}

function head(x, y, tilt, hair, swing) {
  g.save();
  g.translate(x, y + 0.12); // tilts from the neck
  g.rotate(tilt);
  limb([0, 0.07], [0, -0.05], 0.062, 0.055);
  dot(0, -0.13, 0.092, 0.125);
  if (hair === 'round') {
    // Curls, so the edge is not a perfect ball
    for (let i = 0; i < 9; i++) dot(Math.cos(i * 0.52 - 3.66) * 0.092, -0.165 + Math.sin(i * 0.52 - 3.66) * 0.075, 0.056);
    dot(0, -0.17, 0.12, 0.1);
  } else if (hair === 'short') {
    shape([-0.092, -0.12], [-0.098, -0.2], [-0.07, -0.262], [0.01, -0.275], [0.075, -0.258], [0.1, -0.2], [0.092, -0.12]);
  } else if (hair === 'long') {
    dot(0, -0.165, 0.112, 0.108);
    g.beginPath();
    g.moveTo(-0.11, -0.18);
    g.bezierCurveTo(-0.14, -0.05, -0.15 + swing, 0.02, -0.17 + swing, 0.19);
    g.lineTo(-0.09 + swing, 0.16);
    g.lineTo(0.09 + swing, 0.17);
    g.lineTo(0.165 + swing, 0.2);
    g.bezierCurveTo(0.145 + swing, 0.02, 0.14, -0.05, 0.11, -0.18);
    g.fill();
  } else {
    dot(0, -0.15, 0.12, 0.125);
    shape([-0.12, -0.15], [-0.125, -0.03], [-0.06, -0.01], [0.06, -0.01], [0.125, -0.03], [0.12, -0.15]);
  }
  g.restore();
}

/* Instruments. Each draws itself and returns where its player's two hands go. */

const instruments = {
  guitar: (player, body) => strings(player, body, false),
  bass: (player, body) => strings(player, body, true),

  voice(player, { mouth, phase, move }) {
    const top = [mouth[0] + 0.12, mouth[1] + 0.05];
    line(0.022, [0.36, 0], [0.28, -1.32], top);
    dot(0.36, -0.012, 0.15, 0.022);
    limb(top, [mouth[0] + 0.07, mouth[1] + 0.02], 0.022, 0.036);
    // One hand on the stand. The other rises with the voice.
    const lift = Math.max(player.flair, player.busy * (0.35 + player.pitch * 0.65));
    return [[-0.3 - lift * 0.45, -0.86 - lift * 0.72 - Math.sin(phase * Math.PI) * 0.05 * move], [0.297, -1.08]];
  },

  keys(player, { phase, move }) {
    const y = -0.98 + Math.sin(phase * TAU) * 0.006 * move;
    line(0.03, [-0.3, 0], [0.3, y]);
    line(0.03, [0.3, 0], [-0.3, y]);
    line(0.03, [-0.36, -0.012], [-0.22, -0.012]);
    line(0.03, [0.22, -0.012], [0.36, -0.012]);
    shape([-0.45, y - 0.045], [0.45, y - 0.045], [0.45, y + 0.045], [-0.45, y + 0.045]);
    const press = (side) => y - 0.075 - Math.max(0, player.stroke * side) * 0.09 * player.busy;
    const shift = (player.pitch - 0.5) * 0.16 * player.busy;
    return [[-0.24 + shift, press(1)], between([0.24 + shift, press(-1)], [0.5, -1.9], player.flair)];
  },

  sax(player, { mouth, move, phase }) {
    const [x, y] = [mouth[0] + 0.07, mouth[1] + 0.02];
    g.save();
    g.translate(x, y);
    g.rotate(-0.1 - player.busy * (0.02 + player.pitch * 0.12) - player.flair * 0.35 + Math.sin(phase * Math.PI) * 0.03 * move);
    line(0.028, [-0.03, 0.005], [0.06, -0.035], [0.12, 0]);
    limb([0.12, 0], [0.2, 0.52], 0.022, 0.052);
    g.lineWidth = 0.105;
    g.beginPath();
    g.arc(0.275, 0.53, 0.075, Math.PI, 0, true);
    g.stroke();
    shape([0.3, 0.55], [0.4, 0.55], [0.5, 0.2], [0.29, 0.24]); // bell
    dot(0.395, 0.22, 0.108, 0.026, -0.19);
    for (const t of [0.22, 0.4, 0.58, 0.76]) dot(0.143 + t * 0.11, t * 0.52, 0.024);
    const spot = (px, py) => g.getTransform().transformPoint({ x: px, y: py });
    const hands = [spot(0.17, 0.42 + player.stroke * 0.012 * player.busy), spot(0.13, 0.17 - player.stroke * 0.012 * player.busy)];
    g.restore();
    const back = g.getTransform().inverse();
    return hands.map((hand) => {
      const { x: hx, y: hy } = back.transformPoint(hand);
      return [hx, hy];
    });
  },
};

function strings(player, { hips, phase, move }, isBass) {
  const long = isBass ? 0.92 : 0.74;
  const size = isBass ? 1.12 : 1;
  const angle = -0.5 - Math.sin(phase * Math.PI) * 0.05 * move - player.busy * player.pitch * 0.08 - player.flair * 0.6;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const x = hips - 0.06;
  const y = -1.02;
  const at = (along, across) => [x + along * cos - across * sin, y + along * sin + across * cos];
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.beginPath(); // the body, with two horns beside the neck
  g.moveTo(0.2 * size, -0.03);
  g.bezierCurveTo(0.24 * size, -0.2 * size, 0.12 * size, -0.17 * size, 0.04 * size, -0.12 * size);
  g.bezierCurveTo(-0.06 * size, -0.2 * size, -0.27 * size, -0.2 * size, -0.27 * size, 0);
  g.bezierCurveTo(-0.27 * size, 0.2 * size, -0.05 * size, 0.2 * size, 0.04 * size, 0.13 * size);
  g.bezierCurveTo(0.1 * size, 0.16 * size, 0.2 * size, 0.18 * size, 0.18 * size, 0.03);
  g.fill();
  shape([0, -0.026], [long, -0.018], [long, 0.018], [0, 0.026]);
  // The head of the neck, with tuning pegs
  shape([long - 0.01, -0.02], [long + 0.05, -0.05], [long + (isBass ? 0.2 : 0.16), -0.035], [long + (isBass ? 0.21 : 0.17), 0.012], [long + 0.04, 0.03], [long - 0.01, 0.02]);
  for (let i = 0; i < (isBass ? 4 : 6); i++) dot(long + 0.055 + i * (isBass ? 0.042 : 0.022), isBass ? -0.066 : -0.056, isBass ? 0.017 : 0.011);
  g.restore();
  // One hand strums across the strings, the other climbs the neck as the notes get higher
  const strum = player.stroke * (isBass ? 0.03 : 0.085) * player.busy;
  return [at(-0.06, strum), at(long - 0.1 - player.pitch * 0.3, 0.02)];
}

/* Players */

// How far through a trick, 0 to 1, or 0 when there is none
const trickAt = (performer, name) => (performer.trick?.name === name ? Math.min(1, (band.phase - performer.trick.at) / performer.trick.beats) : 0);

function drawPlayer(player, i) {
  const { move } = band;
  // Tricks: a jump, a spin on the spot, or a lean back with the instrument held up high
  const jump = Math.sin(trickAt(player, 'jump') * Math.PI);
  const spin = trickAt(player, 'spin');
  player.flair = Math.sin(trickAt(player, 'rock') * Math.PI) ** 0.7;
  g.translate(0, -jump * 0.3);
  g.rotate(-player.flair * 0.12);
  if (spin) {
    const turn = Math.cos(spin * TAU);
    g.scale(Math.abs(turn) < 0.05 ? Math.sign(turn || 1) * 0.05 : turn, 1);
  }
  const phase = band.phase + i * 0.06; // nobody is in perfect step
  const sway = Math.sin(phase * Math.PI + i * 0.9) * 0.045 * move;
  const dip = (0.5 + 0.5 * Math.cos(phase * TAU)) * 0.034 * move;
  const hips = sway;
  const chest = sway * 0.35 + (player.plays === 'sax' ? -0.03 * player.busy * player.up : 0);
  const crouch = 1 - ease(player.up); // bends down to swap instruments
  const hipY = -0.915 + dip + crouch * 0.24;
  const top = -1.46 + dip * 1.1 + crouch * 0.3;
  const tilt = Math.sin(phase * Math.PI + i) * 0.09 * move + (player.plays === 'voice' ? 0.06 : 0);
  const nod = Math.max(0, Math.cos(phase * TAU)) * 0.025 * move;

  leg([hips - 0.085, hipY], [-0.23 + jump * 0.08, -jump * 0.2], 1);
  leg([hips + 0.085, hipY], [0.23 - jump * 0.08, -jump * 0.2], -1);
  jacket(chest, top, hips, hipY + 0.13, player.wide);
  head(chest, top - 0.12 + nod, tilt, player.hair, -sway * 1.2);

  // Swapping: the old instrument is put down behind the edge of the stage, a new one comes up
  const up = ease(player.up);
  const drop = (1 - up) * 1.3;
  g.save();
  g.translate(0, drop);
  const mouth = [chest + tilt * 0.2, top - 0.1 + nod];
  const hands = instruments[player.plays](player, { hips, phase, move, mouth });
  g.restore();
  const grip = Math.max(0, Math.min(1, 1.25 - drop * 1.3)); // lets go once it is out of reach
  hands.forEach(([x, y], n) => {
    const side = n ? 1 : -1;
    const hand = between([side * 0.27 + hips, -0.86 + dip + crouch * 0.28], [x, y + drop], grip);
    arm([chest + side * 0.185 * player.wide, top + 0.07], hand, side, `${i}${n}`);
  });
}

function drawDrummer(ink, light) {
  const { drummer, move, phase } = band;
  const bob = (0.5 + 0.5 * Math.cos(phase * TAU)) * 0.03 * move;
  const sway = Math.sin(phase * Math.PI) * 0.02 * move;
  const { kick, snare, hats } = drummer;
  const shaker = ease(drummer.shaker);
  const top = -1.2 + bob;

  // Drum shells let some of the sun through
  const drum = (x, y, wide, tall) => {
    g.save();
    g.fillStyle = light;
    g.fillRect(x - wide, y, wide * 2, tall);
    g.restore();
    line(0.026, [x - wide, y], [x + wide, y], [x + wide, y + tall], [x - wide, y + tall], [x - wide, y - 0.012]);
  };
  const cymbal = (x, y, wide, tilt, floor) => {
    line(0.016, [x, y], [x, floor - 0.2]);
    line(0.016, [x - 0.1, 0], [x, floor - 0.24], [x + 0.1, 0]);
    dot(x, y, wide, 0.014, tilt);
    dot(x, y - 0.012, 0.035, 0.02, tilt);
  };
  const shake = (hit, speed) => hit * Math.sin(time * speed) * 0.12;
  const gap = 0.028 * (1 - hats);
  cymbal(-0.6, -0.86, 0.19, shake(hats, 50) * 0.3, 0);
  dot(-0.6, -0.86 - gap, 0.19, 0.014);
  cymbal(0.64, -1.16, 0.22, -0.16 + shake(Math.min(1.6, snare * 0.6 + kick * 0.3 + drummer.crash * 1.4), 34), 0);
  drum(0.6, -0.6, 0.17, 0.38);
  line(0.016, [0.46, 0], [0.46, -0.5]);
  line(0.016, [0.74, 0], [0.74, -0.5]);

  // Seated, one leg behind the bass drum and one out to the side
  line(0.03, [0, -0.5], [0, 0]);
  leg([sway + 0.06, -0.56], [0.34, 0], -1);
  leg([sway - 0.06, -0.56], [-0.3, -kick * 0.02], 1);
  jacket(sway, top, 0, -0.52, 0.86);
  head(sway, top - 0.12 + bob * 0.6, sway * 2, 'bob', 0);

  // Each hand keeps to its own side: hi-hat on the left, snare and toms on the right
  drum(0.27, -0.68 + snare * 0.012, 0.15, 0.12);
  line(0.016, [0.27, -0.56], [0.27, -0.2]);
  line(0.016, [0.15, 0], [0.27, -0.22], [0.39, 0]);
  drum(0.1, -0.9, 0.12, 0.14);
  // The bass drum jumps outwards on every kick
  const round = 0.27 * (1 + kick * 0.07);
  g.fillStyle = light;
  dot(0, -0.27, round);
  g.fillStyle = ink;
  g.lineWidth = 0.034;
  g.beginPath();
  g.arc(0, -0.27, round, 0, TAU);
  g.stroke();

  // Sticks rest in the air and snap down as each drum is hit
  const stick = (hand, tip) => line(0.017, between(hand, tip, -0.12), tip);
  const hatHand = [-0.42, -1.0 - (1 - hats) * 0.1 - Math.sin(trickAt(drummer, 'twirl') * Math.PI) * 0.25];
  const hatTip = [-0.58, -0.88 - (1 - hats) * 0.2];
  const snareHand = [0.27, -0.82 - (1 - snare) * 0.12];
  const snareTip = [0.36, -0.69 - (1 - snare) * 0.28];
  const shakeHand = [-0.36 + drummer.stroke * 0.05, -1.52 - drummer.stroke * 0.02];
  const left = between(hatHand, shakeHand, shaker);
  const crashHand = [0.46, -1.3 + drummer.crash * 0.14];
  // In a fill, the right hand crosses to the toms on its side of the kit
  const tomHit = drummer.tomHit;
  const tomHand = between([0.2, -1.0 - (1 - tomHit) * 0.1], [0.45, -0.8 - (1 - tomHit) * 0.14], drummer.tom);
  const tomTip = between([0.1, -0.92 - (1 - tomHit) * 0.26], [0.6, -0.62 - (1 - tomHit) * 0.3], drummer.tom);
  const hand = between(snareHand, tomHand, drummer.fill);
  const right = between(between(hand, [0.24, -0.72], shaker), crashHand, drummer.reach * (1 - shaker));
  const crashTip = [0.64, -1.2 + drummer.crash * 0.1];
  if (shaker < 0.5) {
    // A twirl spins the stick a full turn around the hand
    const twirl = trickAt(drummer, 'twirl') * TAU * 2;
    const [dx, dy] = [hatTip[0] - left[0], hatTip[1] - left[1]];
    stick(left, [left[0] + dx * Math.cos(twirl) - dy * Math.sin(twirl), left[1] + dx * Math.sin(twirl) + dy * Math.cos(twirl)]);
    stick(right, between(between(snareTip, tomTip, drummer.fill), crashTip, drummer.reach));
  } else {
    g.lineWidth = 0.028;
    g.beginPath();
    g.arc(left[0] - 0.05, left[1] - 0.12, 0.12, 0, TAU);
    g.stroke();
    for (let i = 0; i < 6; i++) dot(left[0] - 0.05 + Math.cos(i * 1.05) * 0.125, left[1] - 0.12 + Math.sin(i * 1.05) * 0.125, 0.026);
  }
  arm([sway - 0.16, top + 0.07], left, -1, 'drums0', 0.86);
  arm([sway + 0.16, top + 0.07], right, 1, 'drums1', 0.86);
}

/* The scene */

// Film grain, made once
const grains = Array.from({ length: 3 }, () => {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 160;
  const pen = tile.getContext('2d');
  const dots = pen.createImageData(160, 160);
  for (let i = 0; i < dots.data.length; i += 4) {
    dots.data.fill(Math.random() < 0.5 ? 0 : 255, i, i + 3);
    dots.data[i + 3] = Math.random() ** 2 * 15;
  }
  pen.putImageData(dots, 0, 0);
  return tile;
});

function drawBand(dt) {
  rehearse(dt);
  const size = Math.min(height * 0.86, width * 1.04);
  const cx = width / 2;
  const cy = height * 0.5;
  const floor = cy + size * 0.27;
  const riser = cy + size * 0.222;
  const metre = size * 0.1556;
  const warm = 0.86 + sound.level * 0.12 + sound.beat * 0.025;
  const tone = (t, amount) => `rgb(${mix(t).map((c) => Math.round(Math.min(255, c * amount))).join(' ')})`;
  const ink = tone(0, 0.045);

  const sky = g.createRadialGradient(cx, cy, size * 0.4, cx, cy, Math.max(size * 0.62, Math.hypot(width, height) * 0.56));
  sky.addColorStop(0, tone(0.12, 0.5 * warm));
  sky.addColorStop(0.35, tone(0.08, 0.36 * warm));
  sky.addColorStop(1, tone(0, 0.13));
  g.fillStyle = sky;
  g.fillRect(0, 0, width, height);

  // The sun's edge is torn like old print, and the sound ripples along it
  const disc = (radius, rough) => {
    g.beginPath();
    for (let i = 0; i < 220; i++) {
      const angle = (i / 220) * TAU;
      const torn = Math.sin(i * 1.7) * Math.sin(i * 0.61 + 2) + Math.sin(i * 0.23) * 0.7;
      // Slow swells that grow with the music, rather than the raw wave, which flickers
      const ripple = calm.matches ? 0 : (sound.bass * Math.sin(angle * 5 + time * 1.3) + sound.mid * Math.sin(angle * 9 - time * 1.9)) * 0.006;
      const r = radius * (1 + torn * rough + ripple);
      g.lineTo(cx + Math.sin(angle) * r, cy - Math.cos(angle) * r);
    }
    g.closePath();
    g.fill();
  };
  const radius = size * (0.415 + (calm.matches ? 0 : sound.bass * 0.008));
  g.fillStyle = tone(0.14, 0.86 * warm);
  disc(radius * 1.006, 0.004);
  const sun = g.createLinearGradient(0, cy - radius, 0, cy + radius * 0.75);
  sun.addColorStop(0, tone(0.72, 0.92 * warm));
  sun.addColorStop(0.45, tone(0.58, 0.95 * warm));
  sun.addColorStop(1, tone(0.2, 0.97 * warm));
  g.fillStyle = sun;
  disc(radius, 0.004);

  // Hills far behind the stage
  g.fillStyle = tone(0, 0.075);
  g.beginPath();
  g.moveTo(0, height);
  for (let x = 0; x <= width + 6; x += 6) {
    const at = (x - cx) / size;
    const rough = Math.sin(at * 19 + 1) * 0.006 + Math.sin(at * 47) * 0.004 + Math.sin(at * 131) * 0.0018;
    g.lineTo(x, cy + size * (0.282 - Math.min(0.02, Math.max(0, Math.abs(at) - 0.3) * 0.12) + rough));
  }
  g.lineTo(width, height);
  g.fill();

  g.lineCap = g.lineJoin = 'round';
  const stand = (x, y, paint) => {
    g.save();
    g.translate(cx + x * size, y);
    g.scale(metre, metre);
    g.fillStyle = g.strokeStyle = ink;
    paint();
    g.restore();
  };
  stand(0.052, riser, () => drawDrummer(ink, tone(0.24, 0.8)));
  g.fillStyle = ink;
  g.fillRect(cx - size * 0.078, riser, size * 0.26, size * 0.06);
  band.players.forEach((player, i) => stand(player.x, floor, () => drawPlayer(player, i)));
  g.fillStyle = ink;
  g.fillRect(cx - size * 0.29, floor, size * 0.58, height);
  g.fillRect(0, cy + size * 0.297, width, height);

  // Grain moves at the speed of old film
  const frame = calm.matches ? 0 : Math.floor(time * 8);
  g.save();
  g.translate(-((frame * 67) % 160), -((frame * 41) % 160));
  g.fillStyle = g.createPattern(grains[frame % 3], 'repeat');
  g.fillRect(0, 0, width + 160, height + 160);
  g.restore();
}

visuals.Band = { draw: drawBand, glow: 0, still: true }; // the stage does not pulse with the beat

// Numbers in, pictures out. Each visual draws one frame from `bands`, `wave` and `sound`.

const canvas = document.getElementById('canvas');
const screen2d = canvas.getContext('2d');
// Each visual draws on its own layer, which keeps its trails. While one visual fades into
// another, both layers stay alive and are added together. `g` is the layer being drawn.
const layers = new Map(); // name: { g, weight }
let g;
// The glow is the picture halved in size again and again, then doubled back up. Each step
// blends neighbouring pixels, which adds up to a wide, soft and very cheap blur.
const glows = [4, 8, 16, 32].map((shrink) => ({ shrink, pen: document.createElement('canvas').getContext('2d') }));
const glow = glows[0].pen.canvas;
const glow2d = glows[0].pen;

let width = 0;
let height = 0;
let time = 0;
let travel = 0; // moves faster when the music is louder

const TAU = Math.PI * 2;

/* Colour */

const themes = {
  Ember: [[255, 30, 62], [255, 104, 38], [255, 208, 74]],
  Neon: [[255, 42, 168], [138, 84, 255], [38, 222, 255]],
  Ocean: [[34, 92, 255], [0, 196, 222], [186, 255, 222]],
  Aurora: [[36, 255, 148], [52, 156, 255], [196, 92, 255]],
  Mono: [[255, 255, 255], [176, 188, 214], [112, 124, 156]],
};
let theme = 'Ember';
const palette = themes.Ember.map((stop) => [...stop]); // moves towards the chosen theme

function mix(t) {
  const at = Math.max(0, Math.min(1, t)) * (palette.length - 1);
  const i = Math.min(palette.length - 2, Math.floor(at));
  return palette[i].map((from, c) => Math.round(from + (palette[i + 1][c] - from) * (at - i)));
}
const color = (t, alpha = 1) => `rgb(${mix(t).join(' ')} / ${alpha})`;

/* Helpers */

function fadeScene(amount) {
  g.fillStyle = `rgb(0 0 0 / ${amount})`;
  g.fillRect(0, 0, width, height);
}

// Loudest band in one of `count` equal groups
function group(i, count) {
  let peak = 0;
  const end = Math.max(Math.floor((i * BANDS) / count) + 1, Math.floor(((i + 1) * BANDS) / count));
  for (let n = Math.floor((i * BANDS) / count); n < end; n++) peak = Math.max(peak, bands[n]);
  return peak;
}

/* Bars */

// Where the bars grow from: 0 is left or top, 0.5 the middle, 1 right or bottom
const PLACES = { left: 0, top: 0, middle: 0.5, right: 1, bottom: 1 };
const align = { x: 'middle', y: 'middle' };
const origin = { x: 0.5, y: 0.5 }; // moves towards `align`
const originSpeed = { x: 0, y: 0 };
const caps = new Float32Array(BANDS);

function drawBars(dt) {
  fadeScene(0.45);
  const count = Math.max(24, Math.min(BANDS, Math.floor(width / 16)));
  const tallest = height * (0.8 - 0.2 * Math.abs(origin.y - 0.5));
  // One set of bars runs right from the origin and one runs left. Each fills the space on
  // its side, so sliding the origin to an edge squeezes one set away.
  const sides = [[1, (1 - origin.x) * width], [-1, origin.x * width]];

  for (let i = 0; i < count; i++) {
    const level = group(i, count);
    caps[i] = Math.max(level, caps[i] - dt * 0.45);
    const tall = level * tallest;
    const cap = caps[i] * tallest;
    const capTop = (height - cap) * origin.y;

    for (const [direction, span] of sides) {
      const step = span / count;
      if (step < 0.4) continue;
      const bar = step - Math.min(2, step * 0.3);
      const from = origin.x * width + direction * i * step;
      const x = direction > 0 ? from : from - bar;
      g.fillStyle = color(i / count, 0.35 + level * 0.65);
      g.fillRect(x, (height - tall) * origin.y, bar, tall);
      if (cap < 2) continue;
      g.fillStyle = color(i / count + 0.25, 0.9 * Math.min(1, origin.y * 2));
      g.fillRect(x, capTop - 5, bar, 2);
      g.fillStyle = color(i / count + 0.25, 0.9 * Math.min(1, (1 - origin.y) * 2));
      g.fillRect(x, capTop + cap + 3, bar, 2);
    }
  }
}

/* Ring */

function drawRing() {
  fadeScene(0.22);
  const size = Math.min(width, height);
  const radius = size * (0.17 + sound.bass * 0.05 + sound.beat * 0.025);
  g.save();
  g.translate(width / 2, height / 2);
  g.rotate(travel * 0.12);
  g.lineCap = 'round';
  g.lineWidth = Math.max(1.5, size * 0.0045);
  for (let i = 0; i < BANDS; i++) {
    const reach = radius + 4 + bands[i] * size * 0.29;
    g.strokeStyle = color(i / BANDS, 0.4 + bands[i] * 0.6);
    g.beginPath();
    for (const side of [1, -1]) {
      const angle = side * ((i + 0.5) / BANDS) * Math.PI;
      g.moveTo(Math.sin(angle) * radius, -Math.cos(angle) * radius);
      g.lineTo(Math.sin(angle) * reach, -Math.cos(angle) * reach);
    }
    g.stroke();
  }
  // The waveform, folded so both ends meet
  g.beginPath();
  for (let i = 0; i <= 240; i++) {
    const angle = (i / 240) * TAU;
    const r = radius * 0.78 * (1 + wave[Math.min(i, 240 - i) * 6] * 0.35);
    g.lineTo(Math.sin(angle) * r, -Math.cos(angle) * r);
  }
  g.closePath();
  g.fillStyle = '#000'; // clears old trails, which would otherwise build up to solid colour
  g.fill();
  g.fillStyle = color(0.1, 0.16 + sound.beat * 0.3);
  g.fill();
  g.strokeStyle = color(0.6);
  g.stroke();
  g.restore();
}

/* Wave */

function drawWave() {
  fadeScene(0.13);
  // Start where the wave crosses zero, so it holds still instead of jittering
  let start = 0;
  while (start < 900 && !(wave[start] < 0 && wave[start + 1] >= 0)) start++;
  if (start === 900) start = 0;
  g.lineJoin = 'round';
  g.globalCompositeOperation = 'lighter';
  for (let line = 0; line < 3; line++) {
    const points = 240;
    g.beginPath();
    for (let i = 0; i <= points; i++) {
      const t = i / points;
      const pinch = Math.sin(t * Math.PI); // ends stay tied to the middle
      const lift = wave[start + Math.floor(t * 1050)] * height * (0.42 - line * 0.1);
      const drift = Math.sin(t * 7 + travel + line * 2.1) * height * 0.07 * (0.3 + sound.level);
      g.lineTo(t * width, height / 2 + (line === 1 ? -1 : 1) * lift * pinch + drift * pinch);
    }
    g.strokeStyle = color(line / 2, 0.8);
    g.lineWidth = 3 - line * 0.7 + sound.beat * 3;
    g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
}

/* Terrain */

const ROWS = 34;
const terrain = Array.from({ length: ROWS }, () => new Float32Array(BANDS));
let sinceRow = 0;

function drawTerrain(dt) {
  fadeScene(1);
  const rowTime = 0.1; // any faster and the lines seem to flicker
  sinceRow += dt;
  if (sinceRow >= rowTime) {
    sinceRow %= rowTime;
    const row = terrain.pop();
    row.set(bands);
    terrain.unshift(row);
  }
  const horizon = height * 0.44;

  const sun = Math.min(width, height) * (0.19 + sound.bass * 0.06 + sound.beat * 0.015);
  const fill = g.createLinearGradient(0, horizon - sun, 0, horizon + sun * 0.4);
  fill.addColorStop(0, color(1));
  fill.addColorStop(1, color(0));
  g.fillStyle = fill;
  g.beginPath();
  g.arc(width / 2, horizon - sun * 0.25, sun, 0, TAU);
  g.fill();
  g.fillStyle = '#000';
  for (let i = 0; i < 6; i++) g.fillRect(width / 2 - sun, horizon - sun * (0.1 + i * 0.16), sun * 2, sun * (0.07 - i * 0.009));

  for (let r = ROWS - 1; r >= 0; r--) {
    const depth = (r + sinceRow / rowTime) / ROWS; // 0 is closest
    const near = (1 - depth) ** 2.2;
    const y = horizon + (height * 1.04 - horizon) * near;
    const half = width * (0.42 + near * 0.62);
    // New rows start flat below the screen and rise as they move away, so none pop into view
    const grown = ease(Math.min(1, (r + sinceRow / rowTime) / 5));
    g.beginPath();
    g.moveTo(width / 2 - half, height + 9);
    for (let i = -BANDS + 1; i < BANDS; i += 2) {
      const band = Math.abs(i);
      // Bass in the middle, kept low there so the sun stays visible
      const rise = terrain[r][band] * height * (0.05 + near * 0.24) * (0.45 + (band / BANDS) * 0.9) * grown;
      g.lineTo(width / 2 + (i / (BANDS - 1)) * half, y - rise);
    }
    g.lineTo(width / 2 + half, height + 9);
    g.fillStyle = '#000';
    g.fill();
    g.strokeStyle = color(depth, 0.25 + near * 0.75);
    g.lineWidth = 0.8 + near * 1.6;
    g.stroke();
  }
}

/* Warp */

const stars = Array.from({ length: 620 }, () => ({ angle: Math.random() * TAU, off: Math.random(), z: Math.random(), band: Math.floor(Math.random() * BANDS) }));

function drawWarp(dt) {
  fadeScene(0.2);
  const reach = Math.hypot(width, height) * 0.5;
  const speed = calm.matches ? 0.08 : 0.08 + sound.level * 0.9 + sound.beat * 0.5;
  g.save();
  g.translate(width / 2, height / 2);
  g.rotate(travel * 0.05);
  g.lineCap = 'round';
  for (const star of stars) {
    const before = star.z;
    star.z -= dt * speed * (0.4 + star.off);
    if (star.z <= 0.03) {
      star.z = 1;
      star.angle = Math.random() * TAU;
      continue;
    }
    const spread = (0.04 + star.off * 0.12) * reach;
    const from = spread / before;
    const to = spread / star.z + 1;
    if (from > reach * 1.1) { star.z = 0; continue; }
    const level = bands[star.band];
    g.strokeStyle = color(star.band / BANDS, Math.min(1, (1 - star.z) * (0.35 + level * 1.4)));
    g.lineWidth = (1 - star.z) * (1 + level * 5);
    g.beginPath();
    g.moveTo(Math.cos(star.angle) * from, Math.sin(star.angle) * from);
    g.lineTo(Math.cos(star.angle) * to, Math.sin(star.angle) * to);
    g.stroke();
  }
  const core = Math.min(width, height) * (0.05 + sound.bass * 0.13 + sound.beat * 0.03);
  const light = g.createRadialGradient(0, 0, 0, 0, 0, core);
  light.addColorStop(0, color(0.8, 0.5));
  light.addColorStop(1, color(0, 0));
  g.fillStyle = light;
  g.fillRect(-core, -core, core * 2, core * 2);
  g.restore();
}

/* Kaleidoscope: a WebGL shader, copied onto its layer so it can be recorded too */

const FRAGMENT = `
precision highp float;
uniform vec2 size;
uniform float travel, bass, mid, treble;
uniform vec3 colors[3];

vec3 tint(float t) {
  t = abs(fract(t) * 2.0 - 1.0) * 2.0;
  return t < 1.0 ? mix(colors[0], colors[1], t) : mix(colors[1], colors[2], t - 1.0);
}

void main() {
  vec2 p = (gl_FragCoord.xy * 2.0 - size) / min(size.x, size.y);
  float r = length(p);
  float slice = 6.2831853 / 10.0;
  float angle = atan(p.y, p.x) + travel * 0.06;
  angle = abs(mod(angle, slice) - slice * 0.5);
  p = r * vec2(cos(angle), sin(angle)) * (1.25 - bass * 0.3);

  vec3 light = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    float n = float(i);
    float turn = travel * 0.11 + n * 0.55;
    p = abs(p) - vec2(0.42 + 0.12 * bass, 0.22 + 0.1 * mid);
    p = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p * 1.22;
    float edge = abs(length(p) - 0.3 - 0.3 * bass);
    light += tint(n * 0.13 + r * 0.35 - travel * 0.05) * (0.006 + 0.022 * treble + 0.012 * mid) / (edge + 0.012);
  }
  light *= 1.15 - 0.35 * r;
  gl_FragColor = vec4(1.0 - exp(-max(light, 0.0) * 0.95), 1.0);
}`;

function makeKaleidoscope() {
  const surface = document.createElement('canvas');
  const gl = surface.getContext('webgl', { preserveDrawingBuffer: true });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, 'attribute vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }'],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'at'), 2, gl.FLOAT, false, 0, 0);
  const at = (name) => gl.getUniformLocation(program, name);
  const uniforms = { size: at('size'), travel: at('travel'), bass: at('bass'), mid: at('mid'), treble: at('treble'), colors: at('colors') };

  return () => {
    // Soft shapes don't need every pixel, which keeps slower graphics chips smooth
    const scale = Math.min(1, 1100 / Math.max(width, height));
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    if (surface.width !== w || surface.height !== h) {
      surface.width = w;
      surface.height = h;
      gl.viewport(0, 0, w, h);
    }
    gl.uniform2f(uniforms.size, w, h);
    gl.uniform1f(uniforms.travel, travel);
    gl.uniform1f(uniforms.bass, sound.bass + sound.beat * 0.12);
    gl.uniform1f(uniforms.mid, sound.mid);
    gl.uniform1f(uniforms.treble, sound.treble);
    gl.uniform3fv(uniforms.colors, palette.flat().map((c) => c / 255));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    g.drawImage(surface, 0, 0, width, height);
  };
}
const drawKaleidoscope = makeKaleidoscope();

/* Blocks: no canvas here, just HTML elements and CSS 3D transforms */

const GRID = 9;
const stage = document.getElementById('stage');
const city = document.getElementById('blocks');
const blocks = [];
for (let y = 0; y < GRID; y++) {
  for (let x = 0; x < GRID; x++) {
    const element = document.createElement('div');
    element.className = 'block';
    element.innerHTML = '<i></i><i></i><i></i>';
    city.append(element);
    const far = Math.hypot(x - (GRID - 1) / 2, y - (GRID - 1) / 2) / Math.hypot((GRID - 1) / 2, (GRID - 1) / 2);
    blocks.push({ element, far, band: Math.min(BANDS - 1, Math.floor(far * BANDS * 0.92 + Math.random() * 6)) });
  }
}

function paintBlocks() {
  for (const { element, far } of blocks) element.style.setProperty('--c', color(far));
}

function drawBlocks() {
  fadeScene(1);
  const size = Math.max(width, height) * (0.45 + sound.bass * 0.2);
  const light = g.createRadialGradient(width / 2, height * 0.55, 0, width / 2, height * 0.55, size);
  light.addColorStop(0, color(0.1, 0.22 + sound.beat * 0.1));
  light.addColorStop(1, color(0.1, 0));
  g.fillStyle = light;
  g.fillRect(0, 0, width, height);
  for (const { element, band } of blocks) element.style.setProperty('--v', (0.03 + bands[band]).toFixed(3));
  city.style.setProperty('--sway', `${(Math.sin(travel * 0.25) * 14).toFixed(2)}deg`);
}

/* Putting a frame together */

const visuals = {
  Bars: { draw: drawBars, glow: 0.55 },
  Ring: { draw: drawRing, glow: 0.7 },
  Wave: { draw: drawWave, glow: 0.8 },
  Terrain: { draw: drawTerrain, glow: 0.6 },
  Warp: { draw: drawWarp, glow: 0.7 },
  ...(drawKaleidoscope && { Kaleido: { draw: drawKaleidoscope, glow: 0 } }),
  Blocks: { draw: drawBlocks, glow: 0 },
};
let visual = 'Bars';
let fadeTime = 0.9; // seconds to change visual
let brightness = 0.5; // the start screen is dimmed behind its text

const ease = (t) => t * t * (3 - 2 * t);
const near = (from, to, amount, close) => (Math.abs(to - from) < close ? to : from + (to - from) * amount);

function sizeLayer(layer) {
  layer.canvas.width = canvas.width;
  layer.canvas.height = canvas.height;
  layer.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
}

function showVisual(name, seconds = 0.9) {
  fadeTime = seconds;
  visual = name;
  if (layers.has(name)) return; // still fading out, so just bring it back
  const layer = document.createElement('canvas').getContext('2d');
  sizeLayer(layer);
  layers.set(name, { g: layer, weight: layers.size ? 0 : 1 });
}

// Moves everything that is mid-change one step closer. Returns true once nothing is left.
let settled = false;
function settle(dt, dimmed) {
  settled = true;
  for (const [name, layer] of layers) {
    const goal = name === visual ? 1 : 0;
    const change = dt / fadeTime;
    layer.weight = goal ? Math.min(1, layer.weight + change) : Math.max(0, layer.weight - change);
    if (layer.weight !== goal) settled = false;
    else if (!goal) layers.delete(name);
  }

  let recolored = false;
  palette.forEach((stop, i) => stop.forEach((from, c) => {
    const to = themes[theme][i][c];
    if (from === to) return;
    stop[c] = near(from, to, 1 - Math.exp(-dt * 5), 0.5);
    recolored = true;
  }));
  if (recolored) {
    settled = false;
    paintBlocks();
    document.body.style.setProperty('--accent', color(0));
  }

  for (const axis of ['x', 'y']) {
    const to = PLACES[align[axis]];
    if (origin[axis] === to) continue;
    // A soft spring: speeds up, slows down, and copes with a change of direction
    originSpeed[axis] += ((to - origin[axis]) * 45 - originSpeed[axis] * 13.4) * dt;
    origin[axis] += originSpeed[axis] * dt;
    settled = false;
    if (Math.abs(to - origin[axis]) < 0.0005 && Math.abs(originSpeed[axis]) < 0.01) {
      origin[axis] = to;
      originSpeed[axis] = 0;
    }
  }

  const bright = dimmed ? 0.5 : 1;
  if (brightness !== bright) {
    brightness = near(brightness, bright, 1 - Math.exp(-dt * 4), 0.005);
    settled = false;
  }
  canvas.style.opacity = brightness;
}

function drawFrame(dt) {
  time += dt;
  travel += dt * (calm.matches ? 0.25 : 0.4 + sound.level * 2.2 + sound.beat * 0.8);
  const w = canvas.width;
  const h = canvas.height;
  const zoomTo = (zoom) => screen2d.setTransform(zoom, 0, 0, zoom, (w * (1 - zoom)) / 2, (h * (1 - zoom)) / 2);

  screen2d.setTransform(1, 0, 0, 1, 0, 0);
  screen2d.globalCompositeOperation = 'source-over';
  screen2d.globalAlpha = 1;
  screen2d.fillStyle = '#000';
  screen2d.fillRect(0, 0, w, h);
  glow2d.globalCompositeOperation = 'source-over';
  glow2d.globalAlpha = 1;
  glow2d.fillRect(0, 0, glow.width, glow.height);

  // Adding layers whose weights total 1 keeps the brightness steady through a change
  screen2d.globalCompositeOperation = glow2d.globalCompositeOperation = 'lighter';
  for (const [name, layer] of layers) {
    g = layer.g;
    visuals[name].draw(dt);
    const shown = ease(layer.weight);
    zoomTo(1 + (visuals[name].still ? 0 : sound.beat * 0.018) + (calm.matches ? 0 : (1 - shown) * 0.08));
    screen2d.globalAlpha = shown;
    screen2d.drawImage(g.canvas, 0, 0);
    if (visuals[name].glow) {
      glow2d.globalAlpha = shown * visuals[name].glow;
      glow2d.drawImage(g.canvas, 0, 0, glow.width, glow.height);
    }
  }
  const copy = (from, to) => {
    to.pen.globalCompositeOperation = 'copy';
    to.pen.drawImage(from.pen.canvas, 0, 0, to.pen.canvas.width, to.pen.canvas.height);
  };
  for (let i = 1; i < glows.length; i++) copy(glows[i - 1], glows[i]);
  for (let i = glows.length - 1; i > 0; i--) copy(glows[i], glows[i - 1]);

  zoomTo(1 + sound.beat * 0.018);
  screen2d.globalAlpha = 0.7 + sound.beat * 0.3;
  screen2d.drawImage(glow, 0, 0, w, h);

  const blocksShown = ease(layers.get('Blocks')?.weight || 0);
  stage.style.display = blocksShown ? 'grid' : 'none';
  stage.style.opacity = blocksShown * brightness;
}

/* Previews for the picker: a few frames of each visual with made-up music */

function drawPreview(name, target) {
  const kept = { width, height, g, time, travel, sinceRow, drive, steer, band, sound: { ...sound }, bands: bands.slice(), wave: wave.slice(), caps: caps.slice(), stars: stars.map((star) => ({ ...star })), terrain: terrain.map((row) => row.slice()) };
  width = 480;
  height = 360;
  g = target.getContext('2d');
  g.setTransform(target.width / width, 0, 0, target.height / height, 0, 0);
  time = 3;
  travel = 2;
  drive = 40;
  steer = 0;
  band = newBand();
  for (let i = 0; i < BANDS; i++) bands[i] = 0.34 + 0.24 * Math.sin(i * 0.33) + 0.16 * Math.sin(i * 1.1 + 1);
  for (let i = 0; i < wave.length; i++) wave[i] = 0.6 * Math.sin(i * 0.017) * Math.sin(i * 0.004);
  summarise();
  sound.beat = 0;
  if (name === 'Blocks') previewBlocks();
  else for (let i = 0; i < 40; i++) visuals[name].draw(name === 'Terrain' ? 0.05 : 0.02);

  ({ width, height, g, time, travel, sinceRow, drive, steer, band } = kept);
  Object.assign(sound, kept.sound);
  bands.set(kept.bands);
  wave.set(kept.wave);
  caps.set(kept.caps);
  stars.forEach((star, i) => Object.assign(star, kept.stars[i]));
  terrain.forEach((row, i) => row.set(kept.terrain[i]));
}

function previewBlocks() {
  fadeScene(1);
  const face = (points, fill) => {
    g.fillStyle = fill;
    g.beginPath();
    points.forEach(([x, y]) => g.lineTo(x, y));
    g.fill();
  };
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      const far = Math.hypot(row - 2, col - 2) / 2.9;
      const x = 240 + (col - row) * 42;
      const y = 175 + (col + row - 4) * 24 + 40;
      const up = 26 + bands[Math.floor(far * 60 + row * 5)] * 130 * (1.2 - far);
      const color3 = (dim) => `rgb(${mix(far).map((c) => Math.round(c * dim)).join(' ')})`;
      face([[x - 38, y - up], [x, y + 22 - up], [x, y + 22], [x - 38, y]], color3(0.55));
      face([[x + 38, y - up], [x, y + 22 - up], [x, y + 22], [x + 38, y]], color3(0.32));
      face([[x - 38, y - up], [x, y - 22 - up], [x + 38, y - up], [x, y + 22 - up]], color3(1));
    }
  }
}

function resizeCanvas() {
  width = window.innerWidth;
  height = window.innerHeight;
  // Sharp on dense screens, but never more pixels than a laptop can fill smoothly
  const scale = Math.min(window.devicePixelRatio || 1, Math.max(1, Math.sqrt(3.2e6 / (width * height))));
  // Video encoders need even sizes
  canvas.width = Math.round((width * scale) / 2) * 2;
  canvas.height = Math.round((height * scale) / 2) * 2;
  for (const { shrink, pen } of glows) {
    pen.canvas.width = Math.ceil(canvas.width / shrink);
    pen.canvas.height = Math.ceil(canvas.height / shrink);
  }
  for (const layer of layers.values()) {
    // Resizing wipes a canvas, so carry the picture over
    const old = layer.g.canvas;
    layer.g = document.createElement('canvas').getContext('2d');
    sizeLayer(layer.g);
    layer.g.drawImage(old, 0, 0, width, height);
  }
}

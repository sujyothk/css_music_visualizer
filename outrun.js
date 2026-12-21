// Outrun: an 80s supercar on a causeway at sunset. The sea is the music, and so is the skyline.

let drive = 0; // distance travelled
let steer = 0;
const SHORE = 1.28; // the road is 1 wide each side of the middle, then sand, then sea
const FAR = 30;
const sky = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random() ** 1.5, band: 60 + Math.floor(Math.random() * 36) }));

function drawOutrun(dt) {
  const speed = calm.matches ? 3 : 6 + sound.level * 20 + sound.beat * 4;
  drive += dt * speed;
  const horizon = height * 0.47;
  const road = Math.max(width * 0.5, height * 0.52); // half its width at the front of the screen
  const turn = Math.sin(drive * 0.021) * 0.75 + Math.sin(drive * 0.0083) * 0.45;
  steer += (turn - steer) * Math.min(1, dt * 1.6);

  // z is distance: 1 is the front of the screen, and things shrink as 1 / z
  const across = (x, z) => width / 2 + turn * width * 0.3 * Math.max(0, 1 - 1 / z) ** 3 + (x * road) / z;
  const down = (z) => horizon + (height - horizon) / z;

  drawSky(horizon, across(0, 1000));
  drawSea(across, down, horizon, road);
  drawRoad(across, down);

  const gap = 4.5;
  const palms = [];
  for (let k = Math.ceil((drive + 0.45) / gap); k * gap - drive < FAR; k++) palms.push([k, k * gap - drive]);
  palms.reverse();
  const palm = ([k, z]) => {
    for (const side of [-1, 1]) drawPalm(across(side * 1.17, z), down(z), (height * 0.62) / z, side, k, Math.min(1, (FAR - z) / 8));
  };
  const upright = width < height; // on phones, keep the car clear of the player
  const carAt = upright ? 1.95 : 1.32;
  palms.filter(([, z]) => z >= carAt).forEach(palm);
  const size = Math.min(width * (upright ? 0.29 : 0.25), height * 0.3);
  drawCar(across(0, carAt) - steer * size * 0.35, down(carAt) + (upright ? 0 : (height - down(carAt)) * 0.35), size);
  palms.filter(([, z]) => z < carAt).forEach(palm);
}

function drawSky(horizon, middle) {
  const fill = g.createLinearGradient(0, 0, 0, horizon);
  fill.addColorStop(0, '#05030f');
  fill.addColorStop(0.55, shade(0.35, 0.16));
  fill.addColorStop(1, shade(0.15, 0.5));
  g.fillStyle = fill;
  g.fillRect(0, 0, width, horizon + 1);
  g.fillStyle = '#03040a';
  g.fillRect(0, horizon, width, height - horizon);

  for (const star of sky) {
    g.fillStyle = `rgb(255 255 255 / ${0.15 + bands[star.band] * 0.85})`;
    const dot = 1 + bands[star.band] * 1.6;
    g.fillRect(star.x * width, star.y * horizon * 0.75, dot, dot);
  }

  // A setting sun, sliced by bands that slowly slide down it
  const sun = Math.min(width * 0.3, height * 0.27) * (1 + sound.bass * 0.12 + sound.beat * 0.03);
  const y = horizon - sun * 0.5;
  const light = g.createLinearGradient(0, y - sun, 0, horizon);
  light.addColorStop(0, color(1));
  light.addColorStop(0.55, color(0.5));
  light.addColorStop(1, color(0));
  g.save();
  g.beginPath();
  g.arc(middle, y, sun, 0, TAU);
  g.clip();
  g.fillStyle = light;
  const slices = 7;
  let top = y - sun;
  for (let i = 0; i < slices; i++) {
    const t = (i + ((travel * 0.12) % 1)) / slices;
    const cut = y - sun * 0.2 + t * sun * 0.8;
    g.fillRect(middle - sun, top, sun * 2, cut - top);
    top = cut + t * sun * 0.075;
  }
  g.fillRect(middle - sun, top, sun * 2, Math.max(0, horizon - top));
  g.restore();

  // The skyline: each tower is a frequency band
  const towers = Math.max(14, Math.min(34, Math.floor(width / 38)));
  const step = (width * 0.62) / towers;
  for (let i = 0; i < towers; i++) {
    const level = group(i, towers);
    const tall = horizon * (0.025 + (0.035 + 0.045 * ((i * 7) % 5) / 4) + level * 0.3);
    for (const side of [-1, 1]) {
      const x = middle + side * (sun * 0.62 + (i + 0.5) * step) - step / 2;
      g.fillStyle = '#070512';
      g.fillRect(x, horizon - tall, step - 1.5, tall);
      g.fillStyle = color(i / towers, 0.35 + level * 0.65);
      g.fillRect(x, horizon - tall, step - 1.5, 1.5);
      g.fillStyle = color(1 - i / towers, 0.2 + level * 0.6);
      for (let row = 6, n = 0; row < tall - 3; row += 7, n++) {
        for (let col = 0; col < 3; col++) if ((i * 5 + n * 3 + col * 7) % 4) g.fillRect(x + step * (0.16 + col * 0.27), horizon - tall + row, step * 0.12, 2.5);
      }
    }
  }
}

const shade = (t, amount) => `rgb(${mix(t).map((c) => Math.round(c * amount)).join(' ')})`;

function drawSea(across, down, horizon, road) {
  const gap = 0.55;
  const points = 30;
  for (let k = Math.floor((drive + FAR) / gap); k * gap - drive > 0.62; k--) {
    const z = k * gap - drive;
    const y = down(z);
    const clear = Math.min(1, (FAR - z) / 10);
    const swell = (height * 0.52) / z ** 0.9;
    const span = ((width * 0.5 + Math.abs(across(0, z) - width / 2)) * z) / road;
    for (const side of [-1, 1]) {
      const edge = across(side * SHORE, z);
      g.beginPath();
      g.moveTo(edge, y);
      let highest = 0;
      for (let j = 1; j <= points; j++) {
        const t = j / points;
        const level = group(Math.floor(t ** 0.8 * 47), 48);
        // Waves roll in on their own, and the music decides how high they reach
        const roll = 0.55 + 0.45 * Math.sin(k * 1.15 + t * 9 * side - time * 2.2);
        const lift = (0.04 + level ** 1.2 * 0.95 + sound.beat * 0.05) * roll * Math.min(1, t * 5);
        highest = Math.max(highest, lift);
        g.lineTo(edge + (side * t * Math.max(0, span - SHORE + 0.3) * road) / z, y - lift * swell);
      }
      g.lineTo(side < 0 ? Math.min(0, edge) : Math.max(width, edge), height + 40);
      g.lineTo(edge, height + 40);
      g.closePath();
      const water = g.createLinearGradient(0, y - highest * swell, 0, y + swell * 0.3);
      water.addColorStop(0, shade(0.55, 0.12 + highest * 0.4)); // lit crests, dark troughs
      water.addColorStop(1, shade(0.75, 0.05));
      g.fillStyle = water;
      g.fill();
      g.strokeStyle = color(Math.min(1, 0.25 + z / 16), clear * Math.min(1, 0.35 + highest * 0.8));
      g.lineWidth = Math.max(0.7, 2.6 / z);
      g.stroke();
    }
  }
  // Haze where the sea meets the sky
  const haze = g.createLinearGradient(0, horizon - 3, 0, horizon + height * 0.06);
  haze.addColorStop(0, color(0.3, 0.55));
  haze.addColorStop(1, color(0.3, 0));
  g.fillStyle = haze;
  g.fillRect(0, horizon - 3, width, height * 0.06 + 3);
}

function drawRoad(across, down) {
  const length = 1;
  const strip = (from, to, left, right, fill) => {
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(across(left, from), down(from));
    g.lineTo(across(right, from), down(from));
    g.lineTo(across(right, to), down(to) + 0.7);
    g.lineTo(across(left, to), down(to) + 0.7);
    g.fill();
  };
  for (let k = Math.floor((drive + 60) / length); (k + 1) * length - drive > 0.7; k--) {
    const near = Math.max(0.7, k * length - drive);
    const far = (k + 1) * length - drive;
    const odd = k % 2;
    const clear = Math.min(1, 14 / near);
    strip(far, near, -SHORE, SHORE, shade(0.2, odd ? 0.13 : 0.1)); // sand
    strip(far, near, -1, 1, odd ? '#12101c' : '#0e0c17');
    for (const side of [-1, 1]) {
      strip(far, near, side * 1.0, side * 1.05, odd ? color(0, clear) : `rgb(255 255 255 / ${0.85 * clear})`);
      if (odd) strip(far, near, side * 0.33 - 0.012, side * 0.33 + 0.012, `rgb(255 255 255 / ${0.75 * clear})`);
    }
  }
}

function drawPalm(x, y, size, side, k, clear) {
  if (x < -size || x > width + size) return;
  const tall = size * (0.85 + ((k * 13) % 7) * 0.045);
  const sway = Math.sin(time * 1.3 + k) * size * 0.015 * (1 + sound.mid * 4);
  const topX = x - side * size * 0.12 + sway;
  const topY = y - tall;
  g.save();
  g.globalAlpha = clear;
  g.lineCap = 'round';
  const trunk = () => {
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + side * size * 0.07, y - tall * 0.55, topX, topY);
    g.stroke();
  };
  g.strokeStyle = color(0.1, 0.9);
  g.lineWidth = size * 0.034;
  trunk();
  g.strokeStyle = '#07050e';
  g.lineWidth = size * 0.024;
  trunk();
  for (let i = 0; i < 9; i++) {
    const angle = -Math.PI * 1.08 + (i / 8) * Math.PI * 1.16;
    const reach = size * (0.27 + (i % 3) * 0.035);
    const tipX = topX + Math.cos(angle) * reach + sway * 2;
    const tipY = topY + Math.sin(angle) * reach * 0.55 + reach * 0.42;
    const bendX = topX + Math.cos(angle) * reach * 0.6;
    const bendY = topY + Math.sin(angle) * reach * 0.75 - reach * 0.1;
    // A leaf is two curves: a fat dark one with a lit upper edge
    g.beginPath();
    g.moveTo(topX, topY);
    g.quadraticCurveTo(bendX, bendY, tipX, tipY);
    g.quadraticCurveTo(bendX, bendY + reach * 0.26, topX, topY);
    g.fillStyle = '#07050e';
    g.fill();
    g.beginPath();
    g.moveTo(topX, topY);
    g.quadraticCurveTo(bendX, bendY, tipX, tipY);
    g.strokeStyle = color(0.55, 0.45 + sound.treble * 0.55);
    g.lineWidth = Math.max(0.6, size * 0.006);
    g.stroke();
  }
  g.restore();
}

// Drawn in car units: 1 is half the car's width, and y goes up from the road
function drawCar(x, y, size) {
  const shape = (points, fill) => {
    g.beginPath();
    points.forEach(([px, py]) => g.lineTo(px, -py));
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  const both = (points) => [...points, ...points.map(([px, py]) => [-px, py]).reverse()];
  const box = (left, bottom, w, h, fill) => {
    g.fillStyle = fill;
    g.fillRect(left, -bottom - h, w, h);
  };
  const tall = (from, to, ...stops) => {
    const fill = g.createLinearGradient(0, -from, 0, -to);
    stops.forEach((stop, i) => fill.addColorStop(i / (stops.length - 1), stop));
    return fill;
  };
  const shake = calm.matches ? 0 : Math.sin(time * 41) * 0.004 * (1 + sound.level * 2) + sound.beat * 0.018;

  g.save();
  g.translate(x, y);
  g.scale(size, size);

  // Shadow, then light from the tail lamps on the road
  g.save();
  g.scale(1, 0.16);
  const shadow = g.createRadialGradient(0, 0, 0.5, 0, 0, 1.25);
  shadow.addColorStop(0, 'rgb(0 0 0 / 0.95)');
  shadow.addColorStop(1, 'rgb(0 0 0 / 0)');
  g.fillStyle = shadow;
  g.fillRect(-1.3, -1.3, 2.6, 2.6);
  g.restore();
  const lamp = 0.55 + sound.bass * 0.25 + sound.beat * 0.3;
  for (const side of [-1, 1]) {
    g.save();
    g.translate(side * 0.62, 0.06);
    g.scale(1, 0.5);
    const spill = g.createRadialGradient(0, 0, 0, 0, 0, 0.6);
    spill.addColorStop(0, `rgb(255 24 40 / ${0.55 * lamp})`);
    spill.addColorStop(1, 'rgb(255 24 40 / 0)');
    g.fillStyle = spill;
    g.fillRect(-0.6, -0.6, 1.2, 1.2);
    g.restore();
  }

  // Tyres stay on the road while the body moves
  for (const side of [-1, 1]) {
    g.fillStyle = '#08080b';
    g.beginPath();
    g.roundRect(side > 0 ? 0.6 : -0.95, -0.36, 0.35, 0.37, 0.05);
    g.fill();
  }
  g.translate(0, -shake);
  g.rotate(-steer * 0.022);

  // Cabin
  shape(both([[-0.73, 0.74], [-0.47, 0.985], [-0.36, 1.03], [-0.15, 1.042]]), tall(0.74, 1.04, '#8e0713', '#e3142a', '#ff5a5a'));
  shape(both([[-0.6, 0.76], [-0.41, 0.965], [-0.15, 0.982]]), tall(0.76, 0.98, '#050508', '#14101f', shade(0.8, 0.55)));
  for (let i = 0; i < 5; i++) box(-0.575 + i * 0.034, 0.785 + i * 0.036, 1.15 - i * 0.068, 0.013, '#000');

  // Body: widest at the hips
  box(-0.9, 0.14, 1.8, 0.2, '#09090d');
  shape(both([[-0.93, 0.25], [-0.985, 0.36], [-1.0, 0.5], [-0.985, 0.62], [-0.93, 0.72], [-0.8, 0.775], [-0.4, 0.79]]),
    tall(0.25, 0.79, '#5d030b', '#b30a1b', '#e8132b', '#ff3b45', '#ff9a8a'));
  // The famous wide hips catch the light
  for (const side of [-1, 1]) {
    shape([[side * 0.99, 0.5], [side * 0.965, 0.66], [side * 0.88, 0.735], [side * 0.86, 0.71], [side * 0.93, 0.63]], color(0.9, 0.5));
    // One mirror each side, on thin stalks
    shape([[side * 0.64, 0.835], [side * 0.86, 0.862], [side * 0.97, 0.858], [side * 0.965, 0.922], [side * 0.86, 0.925], [side * 0.84, 0.878]], '#a80c1d');
  }

  // Tail lamps hidden behind a full-width black grille
  box(-0.88, 0.47, 1.76, 0.2, '#060608');
  for (const side of [-1, 1]) {
    const left = side > 0 ? 0.4 : -0.84;
    box(left, 0.49, 0.44, 0.16, `rgb(255 ${Math.round(8 + lamp * 26)} 34 / ${Math.min(1, lamp)})`);
    box(side > 0 ? 0.4 : -0.5, 0.49, 0.1, 0.16, `rgb(255 120 40 / ${Math.min(1, lamp * 0.7)})`);
  }
  for (let i = 0; i < 6; i++) box(-0.88, 0.475 + i * 0.034, 1.76, 0.015, '#09090c');

  // Bumper, plate and exhausts
  box(-0.96, 0.43, 1.92, 0.012, 'rgb(0 0 0 / 0.55)');
  box(-0.2, 0.3, 0.4, 0.11, '#e9e6da');
  g.fillStyle = '#14141c';
  g.textAlign = 'center';
  g.save();
  g.translate(0, -0.33);
  g.scale(0.01, 0.01); // tiny font sizes get rounded, so draw it big and shrink it
  g.font = '700 7px system-ui, sans-serif';
  g.fillText('LOUD 86', 0, 0);
  g.restore();
  for (const px of [-0.5, -0.38, 0.38, 0.5]) {
    g.fillStyle = '#8b8b96';
    g.beginPath();
    g.arc(px, -0.2, 0.045, 0, TAU);
    g.fill();
    g.fillStyle = '#000';
    g.beginPath();
    g.arc(px, -0.2, 0.031, 0, TAU);
    g.fill();
    if (sound.beat > 0.25) { // flames on the beat
      const flame = g.createRadialGradient(px, -0.2, 0, px, -0.2, 0.1 * sound.beat);
      flame.addColorStop(0, `rgb(190 225 255 / ${sound.beat})`);
      flame.addColorStop(0.5, `rgb(255 150 40 / ${sound.beat * 0.8})`);
      flame.addColorStop(1, 'rgb(255 60 0 / 0)');
      g.fillStyle = flame;
      g.fillRect(px - 0.1, -0.3, 0.2, 0.2);
    }
  }
  g.restore();
}

visuals.Outrun = { draw: drawOutrun, glow: 0.5 };

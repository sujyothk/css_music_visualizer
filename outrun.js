// Outrun: an 80s supercar on a causeway at sunset, in real 3D (WebGL 2, no libraries).
// The sea is the music. Distances are in metres; the car faces -z and y is up.

let drive = 0; // distance travelled
let steer = 0;

const MARKING = 12; // metres from one lane marking to the next

const makeOutrun = () => {
  const surface = document.createElement('canvas');
  const gl = surface.getContext('webgl2', { antialias: true, alpha: false });
  if (!gl) return null;

  /* Shaders */

  const SHARED = `#version 300 es
  precision highp float;
  uniform mat4 camera;
  uniform vec3 eye, low, middle, high; // the colour theme
  uniform float clock, drive, curve, swell[16];
  const vec3 SUN = vec3(0.0, 0.1, -0.995);

  float bend(float z) { float d = max(0.0, -z); return curve * d * d / (1.0 + d * 0.004); }
  float random(float n) { return fract(sin(n * 91.345) * 47453.5453); }

  `;

  const SKY = `
  // Haze at the horizon. Sky, city, sea and road all fade to this, so they always meet.
  vec3 haze(vec3 dir) {
    float ahead = 0.5 - 0.5 * dir.z / max(0.001, length(dir.xz));
    return mix(low * 0.1, mix(low, middle, 0.4) * 0.62, ahead * ahead * ahead);
  }

  vec3 sky(vec3 dir, bool sharp) {
    vec3 mist = haze(dir);
    vec3 col = mix(mist, low * 0.1 + vec3(0.015, 0.01, 0.05), smoothstep(0.0, 0.22, dir.y));
    col = mix(col, vec3(0.012, 0.01, 0.035), smoothstep(0.12, 0.5, dir.y));
    vec2 q = vec2(atan(dir.x, -dir.z), dir.y - SUN.y) / 0.155;
    float r = length(q);
    float soft = sharp ? fwidth(r) : 0.12;
    float disc = 1.0 - smoothstep(1.0 - soft, 1.0 + soft, r);
    if (sharp) {
      // Four slices, wider towards the bottom
      float s = (0.28 - q.y) * 3.4;
      float edge = fwidth(s);
      float cut = 0.1 + 0.07 * floor(s);
      float f = fract(s);
      if (s > 0.0) disc *= 1.0 - smoothstep(0.0, edge, f) * (1.0 - smoothstep(cut - edge, cut + edge, f));
    }
    col += mix(low, middle, 0.5) * exp(-max(r - 0.9, 0.0) * 2.4) * 0.32;
    col = mix(col, mix(low, high, smoothstep(-0.7, 0.8, q.y)) * 1.05, clamp(disc, 0.0, 1.0));
    return dir.y > 0.0 ? col : mist + mix(low, middle, 0.5) * exp(-max(length(vec2(q.x, SUN.y / 0.155)) - 0.9, 0.0) * 2.4) * 0.32;
  }

  vec3 fog(vec3 col, vec3 at) {
    vec3 ray = at - eye;
    float far = length(ray);
    return mix(col, sky(normalize(vec3(ray.x, -0.0001, ray.z)), false), 1.0 - exp(-pow(far * 0.0036, 1.6)));
  }
  `;

  const programs = {};
  const program = (name, vertex, fragment) => {
    const id = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, SHARED + (type === gl.FRAGMENT_SHADER ? SKY : '') + source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.error(name, gl.getShaderInfoLog(shader));
      gl.attachShader(id, shader);
    }
    gl.bindAttribLocation(id, 0, 'at');
    gl.linkProgram(id);
    const places = {};
    programs[name] = { id, at: (uniform) => (places[uniform] ??= gl.getUniformLocation(id, uniform)) };
    return gl.getProgramParameter(id, gl.LINK_STATUS);
  };

  const ready = [
    program('sky', `
    in vec2 at;
    uniform mat4 unproject;
    out vec3 ray;
    void main() {
      vec4 p = unproject * vec4(at, 1.0, 1.0);
      ray = p.xyz / p.w - eye;
      gl_Position = vec4(at, 1.0, 1.0);
    }`, `
    in vec3 ray;
    out vec4 color;
    void main() {
      vec3 dir = normalize(ray);
      vec3 col = sky(dir, true);
      // Stars twinkle with the treble
      vec2 cell = vec2(atan(dir.x, -dir.z), asin(dir.y)) * 26.0;
      vec2 id = floor(cell);
      float seed = random(id.x * 1.7 + id.y * 57.3);
      if (seed > 0.86 && dir.y > 0.14) {
        vec2 spot = vec2(0.2) + 0.6 * vec2(random(seed * 91.0), random(seed * 37.0));
        float size = max(fwidth(cell.y) * 1.3, 0.022 + 0.03 * random(seed * 13.0));
        float treble = swell[10 + int(random(seed * 71.0) * 5.9)];
        float twinkle = 0.25 + 0.2 * sin(clock * (1.0 + 2.0 * random(seed * 5.0)) + seed * 400.0) + 1.4 * treble;
        col += vec3(0.9, 0.92, 1.0) * twinkle * (1.0 - smoothstep(size * 0.3, size, length(cell - id - spot))) * smoothstep(0.14, 0.35, dir.y);
      }
      // A quiet city on the horizon, rising a little with the music and dissolving into the haze
      float along = atan(dir.x, -dir.z) * 64.0 + 200.0;
      float block = floor(along);
      float wide = fwidth(along);
      float tall = 0.012 + 0.03 * random(block) * random(block + 7.0) + 0.028 * swell[int(random(block + 3.0) * 15.0)];
      tall *= smoothstep(2.0, 13.0, abs(block + 0.5 - 200.0));
      float edge = fwidth(dir.y);
      float inside = (1.0 - smoothstep(tall - edge, tall + edge, dir.y)) * step(0.0, dir.y);
      vec3 stone = mix(haze(dir), vec3(0.03, 0.015, 0.06), 0.25 + 0.6 * smoothstep(0.0, 0.03, dir.y));
      col = mix(col, stone, inside * (1.0 - smoothstep(0.5, 2.0, wide)));
      float roof = (1.0 - smoothstep(edge, edge * 2.5, abs(dir.y - tall))) * step(0.004, tall);
      color = vec4(col + mix(low, high, random(block + 11.0)) * roof * 0.55, 1.0);
    }`),

    program('sea', `
    in vec2 at; // metres from the shore, and z
    uniform float side;
    out vec3 place, normal;
    out float crest;
    float level(float u) {
      u = clamp(u, 0.0, 0.999) * 15.0;
      int i = int(u);
      return mix(swell[i], swell[min(15, i + 1)], smoothstep(0.0, 1.0, fract(u)));
    }
    float wave(vec2 p) {
      float s = max(0.0, p.x);
      float z = p.y - drive;
      // Bass moves the water by the road, treble moves it further out
      float music = level(log(1.0 + s * 0.3) / 3.6);
      float lift = (0.14 + music * mix(3.0, 10.0, smoothstep(0.0, 60.0, s))) * smoothstep(0.0, 5.0, s);
      float roll = 0.5 * sin(z * 0.16 + s * 0.09 + clock * 0.8) + 0.3 * sin(z * 0.27 - s * 0.19 + clock * 1.1 + side) + 0.3 * sin(z * 0.07 + s * 0.23 - clock * 0.6);
      return lift * pow(0.5 + 0.45 * roll, 1.7) * (1.0 - smoothstep(180.0, 520.0, -p.y));
    }
    void main() {
      float h = wave(at);
      float e = 0.35;
      normal = normalize(vec3((h - wave(at + vec2(e, 0.0))) * side, e, h - wave(at + vec2(0.0, e))));
      crest = h;
      place = vec3(side * (6.6 + at.x) + bend(at.y), h - 0.4, at.y);
      gl_Position = camera * vec4(place, 1.0);
    }`, `
    in vec3 place, normal;
    in float crest;
    out vec4 color;
    void main() {
      vec3 view = normalize(eye - place);
      float far = length(eye - place);
      vec2 p = vec2(place.x, place.z - drive);
      // Small ripples, faded out before they get too fine to draw cleanly
      vec2 ripple = vec2(sin(p.x * 2.3 + p.y * 0.9 + clock * 2.0) + sin(p.x * 1.1 - p.y * 2.1 - clock * 1.6), sin(p.y * 2.7 - p.x * 0.7 + clock * 1.7) + sin(p.y * 1.3 + p.x * 1.9 + clock));
      vec3 n = normalize(normal + vec3(ripple.x, 0.0, ripple.y) * 0.045 * exp(-far * 0.035));
      float facing = max(0.0, dot(n, view));
      vec3 bounce = reflect(-view, n);
      bounce.y = abs(bounce.y) + 0.01;
      vec3 water = low * 0.05 + vec3(0.008, 0.01, 0.03) + middle * 0.16 * smoothstep(0.3, 4.5, crest);
      vec3 col = mix(water, sky(normalize(bounce), false), 0.04 + 0.62 * pow(1.0 - facing, 4.0));
      // Neon lines ride the waves. They melt away before they get too thin to draw steadily.
      float row = p.y / 3.0;
      float fine = fwidth(row);
      float neon = 1.0 - smoothstep(fine * 0.6, fine * 2.0, abs(fract(row) - 0.5));
      neon *= 1.0 - smoothstep(0.08, 0.3, fine);
      vec3 tone = mix(middle, high, smoothstep(0.0, 60.0, far));
      col += tone * neon * (0.2 + 0.8 * smoothstep(0.2, 3.0, crest));
      color = vec4(fog(col, place), 1.0);
    }`),

    program('road', `
    in vec2 at;
    out vec3 place;
    out float across;
    void main() {
      across = at.x;
      place = vec3(at.x + bend(at.y), 0.0, at.y);
      gl_Position = camera * vec4(place, 1.0);
    }`, `
    in vec3 place;
    in float across;
    uniform float lamps;
    out vec4 color;
    float line(float d, float half_) { float e = fwidth(d) + 0.004; return (1.0 - smoothstep(half_ - e, half_ + e, abs(d))) * min(1.0, half_ * 2.0 / e); }
    void main() {
      vec3 view = normalize(eye - place);
      float z = place.z - drive;
      float side = abs(across);
      vec3 col = vec3(0.028, 0.026, 0.042);
      col = mix(col, low * 0.07 + vec3(0.02), smoothstep(5.1, 5.2, side));
      // Wet tarmac: it mirrors the sky at shallow angles
      vec3 bounce = reflect(-view, vec3(0.0, 1.0, 0.0));
      float shine = pow(1.0 - max(0.0, view.y), 5.0);
      col += sky(bounce, false) * (0.02 + 0.42 * shine) * (side < 5.15 ? 1.0 : 0.35);
      float dash = abs(fract(z / 12.0) - 0.5) * 12.0;
      float gap = fwidth(z) + 0.01;
      float paint = line(side - 4.7, 0.08) + line(side - 1.6, 0.07) * mix(1.0 - smoothstep(2.0 - gap, 2.0 + gap, dash), 0.33, smoothstep(2.0, 6.0, gap));
      col += vec3(0.75, 0.72, 0.8) * paint;
      // The car's shadow, and its tail lamps on the road behind it
      vec2 car = vec2(across / 1.05, place.z / 2.35);
      float under = 1.0 - smoothstep(0.65, 1.2, length(pow(abs(car), vec2(2.5))));
      col *= 1.0 - 0.92 * under;
      vec2 behind = vec2(abs(across) - 0.55, (place.z - 2.9) * 0.55);
      col += vec3(1.0, 0.05, 0.07) * lamps * 0.4 * exp(-dot(behind, behind) * 1.7) * smoothstep(1.9, 3.1, place.z);
      color = vec4(fog(col, place), mix(0.82, 1.0, max(under, smoothstep(5.1, 5.2, side))));
    }`),

    program('solid', `
    in vec3 at;
    in vec3 facing;
    in vec4 extra; // material, then the middle of the wheel this belongs to
    uniform vec4 stand; // where it stands, and its size
    uniform vec2 pose; // lean, and bounce
    uniform float flip, turned, isCar, flame;
    out vec3 place, normal, local;
    out vec2 spot;
    flat out int material;
    void main() {
      vec3 p = at, n = facing;
      if (extra.w > 0.5) { // wheels spin
        float c = cos(turned), s = sin(turned);
        mat2 spin = mat2(c, s, -s, c);
        p.yz = spin * (p.yz - extra.yz) + extra.yz;
        n.yz = spin * n.yz;
      } else if (isCar > 0.5) {
        p.y += pose.y;
        p.xy += vec2(-p.y, p.x) * pose.x;
      }
      spot = at.xy;
      local = vec3(extra.yz, at.z);
      material = int(extra.x + 0.5);
      if (material == 9) p.z = 2.33 + (p.z - 2.33) * flame;
      p = p * stand.w + stand.xyz;
      p.y *= flip;
      n.y *= flip;
      p.x += bend(p.z);
      place = p;
      normal = n;
      gl_Position = camera * vec4(p, 1.0);
    }`, `
    in vec3 place, normal, local;
    in vec2 spot;
    flat in int material;
    uniform sampler2D plate;
    uniform float lamps;
    out vec4 color;
    void main() {
      if (material == 9) { // exhaust flames: blue at the pipe, orange at the tip
        float along = local.z - 2.33;
        color = vec4(mix(vec3(0.35, 0.6, 1.0), vec3(1.0, 0.38, 0.05), smoothstep(0.0, 0.5, along)) * pow(1.0 - along, 1.5) * 0.55 * lamps, 1.0);
        return;
      }
      vec3 view = normalize(eye - place);
      vec3 n = normalize(normal);
      if (dot(n, view) < 0.0) n = -n;
      vec3 key = normalize(vec3(-0.5, 0.8, 0.75));
      float fill = max(0.0, dot(n, key));
      float sun = max(0.0, dot(n, SUN));
      float rim = pow(1.0 - max(0.0, dot(n, view)), 5.0);
      vec3 mirror = sky(normalize(reflect(-view, n) + vec3(0.0, 0.02, 0.0)), false);
      vec3 base = vec3(0.012, 0.012, 0.016);
      float gloss = 0.12;
      float glint = 0.0;
      vec3 light = vec3(0.0);
      if (material == 0) { base = vec3(0.78, 0.018, 0.035); gloss = 0.85; glint = 0.55; }        // paint
      else if (material == 2) { base = vec3(0.01, 0.012, 0.02); gloss = 1.0; glint = 0.4; }     // glass
      else if (material == 3) { base = vec3(0.3, 0.0, 0.01); light = vec3(1.0, 0.07, 0.08) * lamps; } // tail lamps
      else if (material == 4) { base = vec3(0.42, 0.42, 0.46); gloss = 0.7; glint = 0.5; }       // metal
      else if (material == 5) { base = vec3(0.022); gloss = 0.05; }                              // tyres
      else if (material == 6) { base = texture(plate, vec2((spot.x + 0.19) / 0.38, (0.455 - spot.y) / 0.1)).rgb; }
      else if (material == 7) { base = vec3(0.3, 0.1, 0.0); light = vec3(1.0, 0.38, 0.08) * lamps * 0.6; }
      else if (material == 8) { base = vec3(0.02, 0.016, 0.03); gloss = 0.0; 
        // Palms: dark, with neon along the leaf edges and the sides of the trunk
        float fine = fwidth(local.x) + 0.0001;
        float edge = local.y > 0.5 ? smoothstep(1.0 - fine * 1.6, 1.0 - fine * 0.5, abs(local.x)) : pow(1.0 - max(0.0, dot(n, view)), 2.5);
        light = mix(low, middle, 0.5) * edge * mix(1.5, 0.6, smoothstep(0.2, 1.2, fine));
      }
      vec3 around = vec3(0.11, 0.1, 0.17) + low * 0.07 + n.y * 0.1;
      vec3 col = base * (around + fill * vec3(0.78, 0.74, 0.82) + sun * middle * 0.8);
      col += mirror * gloss * (0.1 + 0.85 * rim);
      col += pow(max(0.0, dot(reflect(-view, n), key)), 50.0) * glint;
      color = vec4(fog(col + light, place), 1.0);
    }`),
  ].every(Boolean);
  if (!ready) return null;

  /* Models */

  // Collects triangles, then smooths the shading except across sharp edges
  const model = () => {
    const triangles = [];
    const add = (material, a, b, c, hub) => triangles.push({ points: [a, b, c], material, hub });
    const quad = (material, a, b, c, d, hub) => { add(material, a, b, c, hub); add(material, a, c, d, hub); };
    const box = (material, [x0, y0, z0], [x1, y1, z1]) => {
      const p = (i) => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0];
      for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) quad(material, p(a), p(b), p(c), p(d));
    };
    // Joins rows of points into a skin. `paint` picks the material of each piece.
    const skin = (rows, paint) => {
      for (let i = 0; i + 1 < rows.length; i++) {
        for (let j = 0; j + 1 < rows[i].length; j++) quad(paint(i, j), rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]);
      }
    };
    const build = (crease = 0.72) => {
      const shared = new Map();
      for (const t of triangles) {
        const [a, b, c] = t.points;
        const u = b.map((v, i) => v - a[i]);
        const w = c.map((v, i) => v - a[i]);
        t.area = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const size = Math.hypot(...t.area);
        if (size < 1e-9) continue;
        t.normal = t.area.map((v) => v / size);
        for (const p of t.points) {
          const key = p.map((v) => v.toFixed(3)).join();
          if (!shared.has(key)) shared.set(key, []);
          shared.get(key).push(t);
        }
      }
      const data = [];
      for (const t of triangles) {
        if (!t.normal) continue;
        for (const p of t.points) {
          const sum = [0, 0, 0];
          for (const other of shared.get(p.map((v) => v.toFixed(3)).join())) {
            const alike = other.normal.reduce((s, v, i) => s + v * t.normal[i], 0);
            if (alike > crease) other.area.forEach((v, i) => { sum[i] += v; });
          }
          data.push(...p, ...sum, t.material, ...(t.hub || [p.edge || 0, p.edge === undefined ? 0 : 1]), t.hub ? 1 : 0);
        }
      }
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      for (const [name, size, from] of [['at', 3, 0], ['facing', 3, 12], ['extra', 4, 24]]) {
        const spot = gl.getAttribLocation(programs.solid.id, name);
        gl.enableVertexAttribArray(spot);
        gl.vertexAttribPointer(spot, size, gl.FLOAT, false, 40, from);
      }
      return { array, count: data.length / 10 };
    };
    return { add, quad, box, skin, build };
  };

  // A smooth line through [position, value] pairs
  const through = (t, points) => {
    let i = 0;
    while (i < points.length - 2 && t > points[i + 1][0]) i++;
    const [[a, from], [b, to]] = [points[i], points[i + 1]];
    return from + (to - from) * ease(Math.max(0, Math.min(1, (t - a) / (b - a))));
  };
  const span = (from, to, steps) => Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);

  const makeCar = () => {
    const car = model();
    const [PAINT, BLACK, GLASS, LAMP, METAL, TYRE, PLATE, AMBER] = [0, 1, 2, 3, 4, 5, 6, 7];
    const wheels = [[-1.3, 0.315, 0.35], [1.25, 0.33, 0.37]]; // z, radius, arch
    const widest = (z) => through(z, [[-2.24, 0.78], [-1.9, 0.87], [-1.2, 0.92], [0, 0.925], [0.9, 0.985], [1.6, 0.985], [2.24, 0.93]]);
    const shoulder = (z) => through(z, [[-2.24, 0.43], [-1.9, 0.53], [-1.15, 0.7], [-0.4, 0.71], [0.6, 0.79], [1.3, 0.83], [2.0, 0.82], [2.24, 0.79]]);
    const deck = (z) => through(z, [[-2.24, 0.45], [-1.9, 0.555], [-1.1, 0.67], [-0.7, 0.72], [0.8, 0.83], [2.0, 0.835], [2.24, 0.8]]);
    const arch = (z) => Math.max(...wheels.map(([at, radius, r]) => (Math.abs(z - at) < r ? radius + Math.sqrt(r * r - (z - at) ** 2) : 0)));

    // The body is one skin over 90 cross-sections. Its lower edge follows the wheel arches.
    const section = (z, side) => {
      const w = widest(z);
      const y = shoulder(z);
      const cut = arch(z);
      const sill = through(z, [[-2.24, 0.2], [-1.8, 0.16], [1.8, 0.17], [2.24, 0.27]]);
      return [[w - 0.07, sill], [w - 0.02, sill + 0.09], [w, 0.44 + (y - 0.44) * 0.12], [w - 0.012, y - 0.12], [w - 0.045, y - 0.045], [w - 0.11, y - 0.008], [w - 0.2, y], [w * 0.45, deck(z)], [0, deck(z) + 0.004]]
        .map(([px, py], i) => [side * px, i < 5 ? Math.max(py, Math.min(cut, y - 0.03)) : py, z]);
    };
    for (const side of [-1, 1]) {
      car.skin(span(-2.24, 2.24, 90).map((z) => section(z, side)), () => PAINT);
      for (const end of [-2.24, 2.24]) {
        const edge = section(end, side);
        for (let i = 0; i + 1 < edge.length; i++) car.add(PAINT, [0, 0.4, end], edge[i], edge[i + 1]);
      }

      // Door strakes, following the curve of the body into the air intake
      for (let i = 0; i < 5; i++) {
        const y = 0.33 + i * 0.062;
        const strip = (z, dy, out) => [side * (widest(z) + out), y + dy, z];
        const zs = span(-0.42 + i * 0.05, 0.82, 14);
        car.skin(zs.map((z) => [strip(z, 0, 0.001), strip(z, 0.004, 0.012), strip(z, 0.024, 0.012), strip(z, 0.028, 0.001)]), () => BLACK);
      }
      car.box(BLACK, [side * 0.7, 0.9, -0.42], [side * 0.9, 0.915, -0.38]);
      car.box(PAINT, [side * 0.84, 0.88, -0.44], [side * 1.0, 0.985, -0.34]);
      car.box(GLASS, [side * 0.85, 0.89, -0.345], [side * 0.99, 0.975, -0.335]);
    }
    car.box(BLACK, [-0.74, 0.2, -1.95], [0.74, 0.42, 2.1]); // hides the road under the arches

    // Cabin: glass, a painted roof, then flying buttresses either side of the engine cover
    const height = (z) => through(z, [[-0.92, 0.7], [-0.12, 1.085], [0.3, 1.13], [0.62, 1.1], [1.75, 0.835]]);
    const roof = (z) => through(z, [[-0.92, 0.66], [-0.12, 0.53], [0.62, 0.5], [1.75, 0.6]]);
    const zs = span(-0.92, 1.75, 40);
    for (const side of [-1, 1]) {
      car.skin(zs.map((z) => [[side * 0.79, shoulder(z) - 0.02, z], [side * (roof(z) + 0.02), height(z) - 0.045, z], [side * (roof(z) - 0.03), height(z) - 0.008, z], [side * (roof(z) - 0.1), height(z), z], [0, height(z) + 0.006, z]]),
        (i, j) => {
          const z = zs[i];
          if (j === 0) return z > -0.7 && z < 0.55 && !(z > 0.0 && z < 0.06) ? GLASS : PAINT;
          if (j < 3) return PAINT;
          return z < -0.14 ? GLASS : z < 0.62 ? PAINT : BLACK;
        });
    }
    for (const z of span(0.72, 1.66, 8)) car.box(BLACK, [-(roof(z) - 0.12), height(z) - 0.02, z], [roof(z) - 0.12, height(z) + 0.02, z + 0.035]);

    // Tail: full-width lamps behind black slats
    car.box(BLACK, [-0.86, 0.5, 2.2], [0.86, 0.72, 2.25]);
    for (const side of [-1, 1]) {
      car.box(LAMP, [side * 0.42, 0.52, 2.2], [side * 0.83, 0.7, 2.262]);
      car.box(AMBER, [side * 0.31, 0.52, 2.2], [side * 0.41, 0.7, 2.262]);
    }
    for (const y of span(0.505, 0.7, 6)) car.box(BLACK, [-0.87, y, 2.2], [0.87, y + 0.013, 2.285]);
    car.box(PAINT, [-0.9, 0.33, 2.1], [0.9, 0.485, 2.3]);
    car.box(BLACK, [-0.84, 0.19, 2.0], [0.84, 0.33, 2.26]);
    car.box(PLATE, [-0.19, 0.355, 2.29], [0.19, 0.455, 2.306]);

    const around = (n, r, hub) => Array.from({ length: n + 1 }, (_, i) => [hub[0] + Math.sin((i / n) * TAU) * r, hub[1] + Math.cos((i / n) * TAU) * r]);
    for (const x of [-0.56, -0.45, 0.45, 0.56]) {
      const rim = around(12, 0.045, [0.24, 0]).map(([y, dx]) => [x + dx, y]);
      car.skin([rim.map(([px, py]) => [px, py, 2.2]), rim.map(([px, py]) => [px, py, 2.33])], () => METAL);
    }
    for (const [z, radius] of wheels) {
      const hub = [radius, z];
      for (const side of [-1, 1]) {
        const ring = (r, x) => around(28, r, hub).map(([y, pz]) => [side * x, y, pz]);
        const rows = [ring(radius * 0.66, 0.86), ring(radius * 0.7, 0.925), ring(radius * 0.93, 0.925), ring(radius, 0.89), ring(radius, 0.68), ring(0.02, 0.66)];
        for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < 28; j++) car.quad(i === 0 ? METAL : TYRE, rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1], hub);
        const face = ring(radius * 0.67, 0.85);
        for (let j = 0; j < 28; j++) car.add(BLACK, [side * 0.85, ...hub], face[j], face[j + 1], hub);
        for (let k = 0; k < 5; k++) { // five-spoke star
          const spoke = (angle, r) => [side * 0.905, hub[0] + Math.sin(angle) * r, hub[1] + Math.cos(angle) * r];
          const a = (k / 5) * TAU;
          car.quad(METAL, spoke(a - 0.75, 0.05), spoke(a - 0.2, radius * 0.68), spoke(a + 0.2, radius * 0.68), spoke(a + 0.75, 0.05), hub);
          car.add(METAL, [side * 0.915, ...hub], spoke(a - 0.75, 0.05), spoke(a + 0.75, 0.05), hub);
        }
      }
    }
    return car.build();
  };

  const makePalm = () => {
    const palm = model();
    const middle = (t) => [0.9 * t * t, 7 * t, 0];
    palm.skin(span(0, 1, 12).map((t) => Array.from({ length: 8 }, (_, i) => {
      const [x, y] = middle(t);
      const r = 0.17 - 0.08 * t;
      return [x + Math.cos((i / 7) * TAU) * r, y, Math.sin((i / 7) * TAU) * r];
    })), () => 8);
    for (let k = 0; k < 11; k++) {
      const angle = (k / 11) * TAU + (k % 2) * 0.2;
      const reach = 2.7 + (k % 3) * 0.35;
      const lift = 0.8 + (k % 2) * 0.55;
      // Each leaf arches up, then droops, with a fold down its middle
      palm.skin(span(0, 1, 9).map((t) => {
        const out = t * reach;
        const y = 7 + lift * Math.sin(t * 2.2) - 2.3 * t * t;
        const wide = 0.4 * Math.sin(Math.min(1, t * 1.15 + 0.08) * Math.PI) ** 0.7;
        const spot = (offset, drop) => [0.9 + Math.cos(angle) * out - Math.sin(angle) * offset, y - drop, Math.sin(angle) * out + Math.cos(angle) * offset];
        const across = [spot(-wide, wide * 0.55), spot(0, 0), spot(wide, wide * 0.55)];
        across.forEach((point, i) => { point.edge = i - 1; }); // where to draw the neon
        return across;
      }), () => 8);
    }
    return palm.build(0.5);
  };

  const makeFlames = () => {
    const flames = model();
    for (const x of [-0.56, -0.45, 0.45, 0.56]) {
      for (let i = 0; i < 10; i++) {
        const spot = (k) => [x + Math.sin((k / 10) * TAU) * 0.05, 0.24 + Math.cos((k / 10) * TAU) * 0.05, 2.33];
        flames.add(9, spot(i), spot(i + 1), [x, 0.25, 3.33]);
      }
    }
    return flames.build();
  };

  // A flat grid, finer close to the camera
  const makeGrid = (xs, zs) => {
    const points = xs.flatMap((x) => zs.map((z) => [x, z])).flat();
    const order = [];
    for (let i = 0; i + 1 < xs.length; i++) {
      for (let j = 0; j + 1 < zs.length; j++) {
        const a = i * zs.length + j;
        order.push(a, a + 1, a + zs.length, a + 1, a + zs.length + 1, a + zs.length);
      }
    }
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(order), gl.STATIC_DRAW);
    return { array, count: order.length };
  };

  const away = span(0, 1, 230).map((t) => 14 - 14 * t - 1000 * t ** 3.2);
  const models = {
    screen: makeGrid([-1, 1], [-1, 1]),
    sea: makeGrid(span(0, 1, 120).map((t) => 45 * t + 1100 * t ** 5), away),
    road: makeGrid(span(-7.4, 7.4, 4), away),
    car: makeCar(),
    palm: makePalm(),
    flames: makeFlames(),
  };
  gl.bindVertexArray(null);

  const plate = document.createElement('canvas');
  plate.width = 256;
  plate.height = 64;
  const pen = plate.getContext('2d');
  pen.fillStyle = '#e6e2d6';
  pen.fillRect(0, 0, 256, 64);
  pen.fillStyle = '#15151d';
  pen.font = '700 46px system-ui, sans-serif';
  pen.textAlign = 'center';
  pen.fillText('LOUD 86', 128, 48);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, plate);
  gl.generateMipmap(gl.TEXTURE_2D);

  /* Camera maths: 4 by 4 matrices, stored column by column */

  const times = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + (i % 4)] * b[(i >> 2) * 4 + k], 0));
  const minus = (a, b) => a.map((v, i) => v - b[i]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => a.map((v) => v / Math.hypot(...a));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  function look(eye, target, view, aspect, shift) {
    const near = 0.2;
    const far = 2500;
    const f = 1 / Math.tan(view / 2);
    const z = unit(minus(eye, target));
    const x = unit(cross([0, 1, 0], z));
    const y = cross(z, x);
    const lens = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, -shift, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
    const place = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
    // Turns a spot on the screen back into a spot in the world, for the sky
    const [a, b, c] = [f / aspect, f, shift];
    const back = (sx, sy) => {
      const d = [sx / a, (sy - c) / b, -1].map((v) => v * 1000);
      return [0, 1, 2].map((i) => eye[i] + x[i] * d[0] + y[i] * d[1] + z[i] * d[2]);
    };
    const [o, right, up] = [back(0, 0), back(1, 0), back(0, 1)];
    const unproject = [...minus(right, o), 0, ...minus(up, o), 0, 0, 0, 0, 0, ...o, 1];
    return { camera: times(lens, place), unproject };
  }

  /* One frame */

  const sea = new Float32Array(16);
  let speed = 16;
  let beats = 0;
  let nudge = 0;
  let lastBeat = 0;
  let lamps = 0.6;
  let bounce = 0;

  return (dt) => {
    // Everything follows the music through a soft lag, so nothing twitches
    const follow = (from, to, rate) => from + (to - from) * (1 - Math.exp(-dt * rate));
    for (let i = 0; i < 16; i++) sea[i] = follow(sea[i], group(i, 16), 5);
    // The car drives to the tempo: one lane marking goes by on every beat
    const cruise = sound.tempo && isPlaying() ? (sound.tempo / 60) * MARKING : isPlaying() ? 20 : 7;
    speed = follow(speed, calm.matches ? cruise / 3 : cruise, 1.8);
    if (sound.beats !== beats) {
      // On a beat, see how far off the nearest marking is and ease towards it. Only trust
      // beats that arrive a whole number of beats after the last one.
      beats = sound.beats;
      const gap = ((time - lastBeat) * sound.tempo) / 60;
      lastBeat = time;
      const off = drive / MARKING - Math.round(drive / MARKING);
      nudge = sound.tempo && gap > 0.5 && Math.abs(gap - Math.round(gap)) < 0.15 ? -off * MARKING * 0.5 : 0;
    }
    const eased = nudge * (1 - Math.exp(-dt * 4));
    nudge -= eased;
    drive += eased;
    lamps = follow(lamps, 0.6 + sound.bass * 0.45 + sound.beat * 0.25, 12);
    bounce = follow(bounce, calm.matches ? 0 : sound.bass * 0.022, 10);
    drive += speed * dt;
    const curve = Math.sin(drive * 0.0035) * 0.0011;
    steer = follow(steer, curve * 18, 2);

    const scale = Math.min(1, 1920 / Math.max(g.canvas.width, g.canvas.height));
    const w = Math.round(g.canvas.width * scale);
    const h = Math.round(g.canvas.height * scale);
    if (surface.width !== w || surface.height !== h) {
      surface.width = w;
      surface.height = h;
    }
    gl.viewport(0, 0, w, h);

    // The camera drifts slowly round the car
    const upright = width < height;
    const swing = (upright ? 0.2 : 0.42) * Math.sin(time * 0.13 + 0.9) * (calm.matches ? 0.4 : 1);
    const back = upright ? 9.6 : 6;
    const eye = [Math.sin(swing) * back, 1.55 + 0.25 * Math.sin(time * 0.09), Math.cos(swing) * back];
    const { camera, unproject } = look(eye, [0, 1, upright ? 0.4 : -1.2], upright ? 0.95 : 0.8, w / h, upright ? 0.04 : 0.08);

    const use = (name) => {
      const p = programs[name];
      gl.useProgram(p.id);
      gl.uniformMatrix4fv(p.at('camera'), false, camera);
      gl.uniform3fv(p.at('eye'), eye);
      ['low', 'middle', 'high'].forEach((tone, i) => gl.uniform3fv(p.at(tone), palette[i].map((c) => c / 255)));
      gl.uniform1f(p.at('clock'), time);
      gl.uniform1f(p.at('drive'), drive % 5000);
      gl.uniform1f(p.at('curve'), curve);
      gl.uniform1fv(p.at('swell'), sea);
      gl.uniform1f(p.at('lamps'), lamps);
      return p;
    };
    const drawGrid = ({ array, count }) => {
      gl.bindVertexArray(array);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    };
    const drawSolid = ({ array, count }) => {
      gl.bindVertexArray(array);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    };
    const drawCar = (flip) => {
      const p = use('solid');
      gl.uniform4f(p.at('stand'), 0, 0, 0, 1);
      gl.uniform2f(p.at('pose'), steer, bounce);
      gl.uniform1f(p.at('flip'), flip);
      gl.uniform1f(p.at('turned'), (drive / 0.32) % TAU);
      gl.uniform1f(p.at('isCar'), 1);
      drawSolid(models.car);
    };

    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(use('sky').at('unproject'), false, unproject);
    drawGrid(models.screen);

    // The car's reflection is an upside-down car, seen through the wet road
    gl.enable(gl.DEPTH_TEST);
    drawCar(-1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    use('road');
    drawGrid(models.road);
    gl.disable(gl.BLEND);

    const water = use('sea');
    for (const side of [-1, 1]) {
      gl.uniform1f(water.at('side'), side);
      drawGrid(models.sea);
    }

    const tree = use('solid');
    gl.uniform1f(tree.at('flip'), 1);
    gl.uniform1f(tree.at('isCar'), 0);
    const apart = MARKING * 3;
    for (let k = Math.ceil((drive - 14) / apart); k * apart - drive < 420; k++) {
      const side = k % 2 ? 1 : -1;
      gl.uniform4f(tree.at('stand'), side * 6.2, -0.05, drive - k * apart, 0.85 + ((k * 7) % 5) * 0.05);
      drawSolid(models.palm);
    }
    drawCar(1);

    const fire = sound.beat * (0.7 + sound.bass * 0.9);
    if (fire > 0.06) {
      const p = use('solid');
      gl.uniform1f(p.at('flame'), fire);
      gl.uniform1f(p.at('lamps'), Math.min(1, fire * 3));
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      drawSolid(models.flames);
      gl.depthMask(true);
    }
    gl.bindVertexArray(null);
    g.drawImage(surface, 0, 0, width, height);
  };
};

const drawOutrun = makeOutrun();
if (drawOutrun) visuals.Outrun = { draw: drawOutrun, glow: 0.4 };

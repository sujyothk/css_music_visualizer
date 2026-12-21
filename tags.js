// Reads the title, artist and cover picture stored inside MP3, M4A and FLAC files.

const text = (bytes, encoding = 'utf-8') => new TextDecoder(encoding === 'utf-16' && bytes[0] === 0xfe ? 'utf-16be' : encoding).decode(bytes).replace(/\0+$/, '').split('\0')[0].trim();
const read = async (file, from, to) => new Uint8Array(await file.slice(from, to).arrayBuffer());
const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const MOST = 24e6; // ignore anything claiming to be bigger than this

function picture(bytes) {
  // Trust the first bytes, not the label
  const start = String.fromCharCode(...bytes.subarray(0, 12));
  const type = start.startsWith('\xff\xd8') ? 'jpeg' : start.startsWith('\x89PNG') ? 'png' : start.startsWith('RIFF') ? 'webp' : start.startsWith('GIF8') ? 'gif' : '';
  return type && new Blob([bytes], { type: `image/${type}` });
}

async function readTags(file) {
  try {
    const head = await read(file, 0, 12);
    if (text(head.subarray(0, 3)) === 'ID3') return await readMp3(file, head);
    if (text(head.subarray(0, 4)) === 'fLaC') return await readFlac(file);
    if (text(head.subarray(4, 8)) === 'ftyp') return await readM4a(file);
  } catch {} // a damaged tag just means no extra details
  return {};
}

async function readMp3(file, head) {
  const tags = {};
  const version = head[3];
  const seven = (b, i) => (b[i] << 21) | (b[i + 1] << 14) | (b[i + 2] << 7) | b[i + 3];
  let bytes = await read(file, 10, 10 + Math.min(MOST, seven(head, 6)));
  const unsync = (b) => b.filter((value, i) => !(value === 0 && b[i - 1] === 0xff));
  if (head[5] & 0x80 && version < 4) bytes = unsync(bytes);
  const old = version === 2;
  const names = old ? { TT2: 'title', TP1: 'artist', PIC: 'cover' } : { TIT2: 'title', TPE1: 'artist', APIC: 'cover' };
  const encodings = ['windows-1252', 'utf-16', 'utf-16be', 'utf-8'];

  let at = head[5] & 0x40 && !old ? (version === 4 ? seven(bytes, 0) : view(bytes).getUint32(0) + 4) : 0;
  const header = old ? 6 : 10;
  while (at + header < bytes.length && bytes[at]) {
    const id = text(bytes.subarray(at, at + (old ? 3 : 4)));
    const size = old ? (bytes[at + 3] << 16) | (bytes[at + 4] << 8) | bytes[at + 5] : version === 4 ? seven(bytes, at + 4) : view(bytes).getUint32(at + 4);
    let body = bytes.subarray(at + header, at + header + size);
    if (version === 4) {
      if (bytes[at + 9] & 2) body = unsync(body);
      if (bytes[at + 9] & 1) body = body.subarray(4);
    }
    const name = names[id];
    if (name === 'cover' && !tags.cover) {
      // encoding, type of image, kind of picture, description, then the picture
      let from = old ? 5 : body.indexOf(0, 1) + 2;
      if (body[0] === 1 || body[0] === 2) {
        while (from < body.length && (body[from] || body[from + 1])) from += 2;
        from += 2;
      } else from = body.indexOf(0, from) + 1;
      tags.cover = picture(body.subarray(from));
    } else if (name && name !== 'cover') tags[name] = text(body.subarray(1), encodings[body[0]] || 'utf-8');
    at += header + size;
  }
  return tags;
}

async function readFlac(file) {
  const tags = {};
  for (let at = 4, last = false; !last && at < file.size; ) {
    const head = await read(file, at, at + 4);
    last = Boolean(head[0] & 0x80);
    const kind = head[0] & 0x7f;
    const size = (head[1] << 16) | (head[2] << 8) | head[3];
    if (kind === 4 || (kind === 6 && !tags.cover)) {
      const body = await read(file, at + 4, at + 4 + size);
      const data = view(body);
      if (kind === 4) {
        let from = 4 + data.getUint32(0, true);
        const count = data.getUint32(from, true);
        from += 4;
        for (let i = 0; i < count; i++) {
          const length = data.getUint32(from, true);
          const [, key, value] = text(body.subarray(from + 4, from + 4 + length)).match(/^(title|artist)=(.*)/is) || [];
          if (key) tags[key.toLowerCase()] ??= value;
          from += 4 + length;
        }
      } else {
        let from = 8 + data.getUint32(4);
        from += 4 + data.getUint32(from) + 16;
        tags.cover = picture(body.subarray(from + 4, from + 4 + data.getUint32(from)));
      }
    }
    at += 4 + size;
  }
  return tags;
}

async function readM4a(file) {
  const tags = {};
  let moov;
  for (let at = 0; at + 8 <= file.size && !moov; ) {
    const head = view(await read(file, at, at + 16));
    let size = head.getUint32(0);
    if (size === 1) size = Number(head.getBigUint64(8));
    if (size === 0) size = file.size - at;
    if (size < 8) return tags;
    if (head.getUint32(4) === 0x6d6f6f76 && size < MOST) moov = await read(file, at + 8, at + size);
    at += size;
  }
  if (!moov) return tags;
  const inside = (bytes, name) => {
    for (let at = 0; at + 8 <= bytes.length; ) {
      const size = view(bytes).getUint32(at);
      if (size < 8) return null;
      if (text(bytes.subarray(at + 4, at + 8), 'windows-1252') === name) return bytes.subarray(at + 8, at + size);
      at += size;
    }
    return null;
  };
  const meta = inside(inside(moov, 'udta') || moov, 'meta');
  const list = meta && inside(meta.subarray(4), 'ilst');
  if (!list) return tags;
  const value = (name) => {
    const item = inside(list, name);
    return item && inside(item, 'data')?.subarray(8);
  };
  const [title, artist, cover] = [value('©nam'), value('©ART'), value('covr')];
  if (title) tags.title = text(title);
  if (artist) tags.artist = text(artist);
  if (cover) tags.cover = picture(cover);
  return tags;
}

/* A colour theme from a cover: its three strongest hues, brightened for a black screen */

async function coverColors(blob) {
  const image = await createImageBitmap(blob);
  const small = document.createElement('canvas');
  small.width = small.height = 40;
  const pen = small.getContext('2d', { willReadFrequently: true });
  pen.drawImage(image, 0, 0, 40, 40);
  image.close();
  const pixels = pen.getImageData(0, 0, 40, 40).data;
  const hues = new Array(24).fill(0);
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, green, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const most = Math.max(r, green, b);
    const spread = most - Math.min(r, green, b);
    if (spread < 24) continue;
    const hue = most === r ? (green - b) / spread : most === green ? 2 + (b - r) / spread : 4 + (r - green) / spread;
    hues[Math.floor(((hue + 6) % 6) * 4) % 24] += (spread / most) * spread;
  }
  const total = hues.reduce((a, b) => a + b);
  if (total < 1500) return themes.Mono; // a black and white cover

  const picks = [];
  while (picks.length < 3) {
    const best = hues.indexOf(Math.max(...hues));
    if (hues[best] < total * 0.03) break;
    picks.push(best);
    for (let i = -2; i <= 2; i++) hues[(best + i + 24) % 24] = 0; // the next one must look different
  }
  while (picks.length < 3) picks.push((picks[0] + picks.length * 2) % 24);
  return picks.map((pick, i) => {
    const light = [0.58, 0.6, 0.72][i];
    const chroma = (1 - Math.abs(2 * light - 1)) * 0.95;
    return [0, 8, 4].map((n) => {
      const k = (n + (pick + 0.5) / 2) % 12;
      return Math.round(255 * (light - (chroma / 2) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    });
  });
}

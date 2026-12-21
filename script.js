// The page itself: controls, song queue, recording and the animation loop.

const $ = (id) => document.getElementById(id);
const page = document.body;
const HIDE_AFTER = 2500; // ms without input before the controls fade

let songs = []; // { file, title, artist, cover, colors, demo }
let now = null; // the song that is loaded
let songUrl;
let messageTimer;
let recorder;
let request = 0; // counts song changes, so a newer one can cancel an older one
let switching = false;
let pausing = false;
let auto = false;
let lastSwitch = 0; // the beat and time of the last automatic switch
let lastSwitchTime = 0;

const isPlaying = () => !audio.paused || Boolean(live);

function say(text, seconds = 5) {
  $('message').textContent = text;
  $('message').classList.add('shown');
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => $('message').classList.remove('shown'), seconds * 1000);
}

const icon = (name) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.innerHTML = `<use href="#i-${name}"/>`;
  return svg;
};

/* Remembered settings. Storage can be blocked, which is fine. */

const settings = { visual: 'Bars', theme: 'Ember', x: 'middle', y: 'middle', volume: 1 };
try { Object.assign(settings, JSON.parse(localStorage.getItem('visualizer'))); } catch {}
function save(changes) {
  Object.assign(settings, changes);
  try { localStorage.setItem('visualizer', JSON.stringify(settings)); } catch {}
}

/* Songs */

// Updates everything that names what is playing
function describe(title, artist = '', cover) {
  document.body.classList.remove('start');
  if ($('title').textContent !== title) $('now').animate({ opacity: [0, 1] }, 450);
  $('title').textContent = title;
  $('artist').textContent = artist;
  $('artist').hidden = !artist;
  showArt($('art'), cover);
  document.title = `${title} · Music Visualizer`;
}

function showArt(box, cover) {
  box.style.backgroundImage = cover ? `url("${cover}")` : '';
  box.replaceChildren(...(cover ? [] : [icon('note')]));
}

function describeSong() {
  describe(now.title, now.artist, now.cover);
  if (now.colors) {
    themes.Cover = now.colors;
    buildThemes();
    if (settings.theme === 'Cover') setTheme('Cover');
  } else if (themes.Cover && theme !== 'Cover') {
    delete themes.Cover;
    buildThemes();
  }
  showQueue();
}

async function addSongs(files) {
  const added = [...files].map((file) => ({ file, title: file.name.replace(/\.[^.]+$/, ''), artist: '' }));
  if (!added.length) return;
  songs.push(...added);
  playSong(added[0]);
  for (const song of added) {
    const { title, artist, cover } = await readTags(song.file);
    if (!songs.includes(song)) continue; // removed while its details were being read
    if (title) song.title = title;
    if (artist) song.artist = artist;
    if (cover) {
      song.cover = URL.createObjectURL(cover);
      song.colors = await coverColors(cover).catch(() => null);
      if (!song.colors) song.cover = null; // not a picture this browser can open
    }
    if (song === now && !live) describeSong();
    else showQueue();
  }
}

async function playSong(song) {
  if (!song) return;
  setUpAudio();
  endLive();
  now = song;
  describeSong();
  const mine = ++request;
  switching = true;
  pausing = false;
  if (!audio.paused) await fadeSong(0, 0.25);
  if (mine !== request) return; // another song was chosen during the fade
  if (songUrl) URL.revokeObjectURL(songUrl);
  songUrl = URL.createObjectURL(song.file);
  audio.src = songUrl;
  forgetTempo();
  switching = false;
  fadeSong(1, 0.25);
  try {
    await audio.play();
  } catch (error) {
    if (mine !== request) return;
    if (error.name === 'NotAllowedError') say('Ready. Press play.');
    if (error.name === 'NotSupportedError') {
      say(`Your browser can’t play ${song.file.name || song.title}.`);
      removeSong(song);
    }
  }
}

function step(by) {
  if (by < 0 && audio.currentTime > 3) audio.currentTime = 0;
  else if (songs.length) playSong(songs[(songs.indexOf(now) + by + songs.length) % songs.length]);
}

/* Queue */

function moveSong(song, by) {
  const from = songs.indexOf(song);
  songs.splice(from, 1);
  songs.splice(from + by, 0, song);
  showQueue();
}

function removeSong(song) {
  const at = songs.indexOf(song);
  songs.splice(at, 1);
  if (song.cover) URL.revokeObjectURL(song.cover);
  if (song === now) {
    if (songs[at]) playSong(songs[at]);
    else if (songs.length) playSong(songs[0]);
    else backToStart();
  }
  showQueue();
}

async function backToStart() {
  const mine = ++request;
  switching = pausing = false;
  now = null;
  if (!audio.paused) await fadeSong(0, 0.25);
  if (mine !== request) return;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  document.body.classList.add('start');
  document.title = 'Music Visualizer';
  wake();
}

function showQueue() {
  // The list is rebuilt, so remember which button had the focus
  const focused = document.activeElement?.closest('#songs li button');
  const spot = focused && [[...$('songs').children].indexOf(focused.parentElement), [...focused.parentElement.children].indexOf(focused)];
  $('songs').replaceChildren(...songs.map((song, i) => {
    const row = document.createElement('li');
    if (song === now) row.setAttribute('aria-current', 'true');
    const play = document.createElement('button');
    play.className = 'song';
    const art = document.createElement('span');
    art.className = 'art';
    showArt(art, song.cover);
    const names = document.createElement('span');
    const title = document.createElement('b');
    title.textContent = song.title;
    const artist = document.createElement('small');
    artist.textContent = song.artist;
    names.append(title, artist);
    play.append(art, names);
    play.addEventListener('click', () => playSong(song));
    const small = (name, label, act, off) => {
      const button = document.createElement('button');
      button.ariaLabel = `${label} ${song.title}`;
      button.disabled = off;
      button.append(icon(name));
      button.addEventListener('click', act);
      return button;
    };
    row.append(play, small('up', 'Move up', () => moveSong(song, -1), i === 0), small('down', 'Move down', () => moveSong(song, 1), i === songs.length - 1), small('remove', 'Remove', () => removeSong(song), false));
    row.querySelectorAll('button').forEach((button) => { button.type = 'button'; });
    return row;
  }));
  if (spot) ($('songs').children[Math.min(spot[0], songs.length - 1)]?.children[spot[1]] ?? $('queue').querySelector('.menuItem')).focus();
  updatePlayer();
}

async function togglePlay() {
  if (live || switching || !audio.src) return;
  setUpAudio();
  if (audio.paused || pausing) {
    pausing = false;
    fadeSong(1, 0.2);
    audio.play().catch(() => {});
    return;
  }
  pausing = true;
  await fadeSong(0, 0.2);
  if (pausing) audio.pause(); // unless play was pressed during the fade
  pausing = false;
}

async function playDemo() {
  const existing = songs.find((song) => song.demo);
  if (existing) return playSong(existing);
  setUpAudio(); // must happen during the click
  const button = document.querySelector('[data-do="demo"]');
  button.disabled = true;
  try {
    const demo = { title: 'Demo', artist: 'Made in your browser', file: await makeDemo(), demo: true };
    songs.push(demo);
    playSong(demo);
  } finally {
    button.disabled = false;
  }
}

/* Microphone and tab audio */

function endLive() {
  stopLive();
  for (const id of ['mic', 'tab']) $(id).setAttribute('aria-pressed', 'false');
  updatePlayer();
}

async function listen(kind) {
  if ($(kind).getAttribute('aria-pressed') === 'true') {
    endLive();
    if (now) describeSong();
    else backToStart();
    return;
  }
  let stream;
  try {
    stream = kind === 'mic'
      ? await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  } catch {
    say(kind === 'mic' ? 'Allow the microphone in your browser to use it.' : 'No tab was shared.');
    return;
  }
  if (!stream.getAudioTracks().length) {
    stream.getTracks().forEach((track) => track.stop());
    say('That share had no sound. Pick a tab and turn on "Share tab audio".', 8);
    return;
  }
  request++; // cancels a song that is still fading in
  switching = pausing = false;
  setUpAudio();
  if (!audio.paused) await fadeSong(0, 0.2);
  audio.pause();
  endLive();
  startLive(stream);
  forgetTempo();
  $(kind).setAttribute('aria-pressed', 'true');
  describe(kind === 'mic' ? 'Microphone' : 'Tab audio', 'Listening');
  openSheet(null);
  stream.getTracks().forEach((track) => track.addEventListener('ended', () => { if (live?.stream === stream) listen(kind); }));
  updatePlayer();
}

/* Visuals and colours */

function press(group, chosen) {
  for (const button of $(group).children) button.setAttribute('aria-pressed', String(button.dataset.name === chosen));
}

function setVisual(name, seconds) {
  if (!visuals[name] || (recorder && name === 'Blocks')) return;
  showVisual(name, seconds);
  press('visuals', name);
  $('alignment').classList.toggle('away', name !== 'Bars');
  $('record').disabled = !canRecord || name === 'Blocks';
  $('record').title = name === 'Blocks' ? 'Blocks is made of page elements, so it can’t be recorded' : '';
  lastSwitch = sound.beats;
  lastSwitchTime = time;
  save({ visual: name });
  wake();
}

function setTheme(name, remember = true) {
  if (!themes[name]) return;
  theme = name;
  press('themes', name);
  if (remember) save({ theme: name });
  drawPreviews();
  wake();
}

const following = (list, name) => list[(list.indexOf(name) + 1) % list.length];

function nextVisual(seconds) {
  let name = following(Object.keys(visuals), visual);
  if (recorder && name === 'Blocks') name = following(Object.keys(visuals), name);
  setVisual(name, seconds);
}

function setAuto(on) {
  auto = on;
  $('auto').setAttribute('aria-checked', String(on));
  lastSwitch = sound.beats;
  lastSwitchTime = time;
}

/* Recording */

const videoType = window.MediaRecorder && ['video/mp4', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
const canRecord = Boolean(videoType && canvas.captureStream);

function toggleRecording() {
  if (recorder) return recorder.stop();
  if (!canRecord || visual === 'Blocks') return;
  setUpAudio();
  const sink = context.createMediaStreamDestination();
  const source = live ? live.node : fader; // before the leveller, so the volume is true
  source.connect(sink);
  const stream = new MediaStream([...canvas.captureStream(60).getTracks(), ...sink.stream.getTracks()]);
  const parts = [];
  recorder = new MediaRecorder(stream, { mimeType: videoType, videoBitsPerSecond: 12e6 });
  recorder.ondataavailable = (event) => parts.push(event.data);
  recorder.onerror = () => say('Recording stopped because of a browser error.');
  recorder.onstop = () => {
    source.disconnect(sink);
    stream.getTracks().forEach((track) => track.stop());
    recorder = null;
    showRecording();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(parts, { type: videoType }));
    link.download = `visualizer.${videoType.split('/')[1]}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    say('Video saved to your downloads.');
  };
  recorder.start(1000);
  showRecording();
  wake();
}

function showRecording() {
  $('record').setAttribute('aria-pressed', String(Boolean(recorder)));
  $('record').lastElementChild.textContent = recorder ? 'Stop recording' : 'Record video';
  $('visuals').querySelector('[data-name="Blocks"]').disabled = Boolean(recorder);
}

/* Animation loop */

let frame = 0;
let previous = 0;
let quiet = 0;

function animate(now) {
  const dt = Math.min(0.05, (now - previous) / 1000);
  previous = now;
  const waiting = page.classList.contains('start');
  if (waiting) pretendSound(time);
  else if (analyser) updateSound(dt);
  settle(dt, waiting);
  drawFrame(dt);

  if (auto && isPlaying() && (sound.beats - lastSwitch >= 32 || time - lastSwitchTime > 20)) nextVisual(2);

  // Rest once the picture has settled, and until something changes
  quiet = isPlaying() || recorder || sound.level > 0.004 ? 0 : quiet + dt;
  const rest = settled && (waiting ? calm.matches : quiet > 1.2);
  frame = rest ? 0 : requestAnimationFrame(animate);
}

function wake() {
  quiet = 0;
  if (frame) return;
  previous = performance.now();
  frame = requestAnimationFrame(animate);
}

/* Player bar */

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

const fillSlider = (slider) => slider.style.setProperty('--fill', `${(slider.value / slider.max) * 100}%`);

function updatePlayer() {
  const length = Number.isFinite(audio.duration) ? audio.duration : 0;
  page.classList.toggle('playing', !audio.paused);
  $('play').setAttribute('aria-label', audio.paused ? 'Play' : 'Pause');
  for (const button of $('transport').querySelectorAll('button')) button.disabled = Boolean(live) || !songs.length;
  $('seek').disabled = Boolean(live) || !length;
  $('seek').max = length || 1;
  $('seek').value = audio.currentTime;
  fillSlider($('seek'));
  $('seek').setAttribute('aria-valuetext', `${clock(audio.currentTime)} of ${clock(length)}`);
  $('clock').textContent = live ? 'Live' : clock(audio.currentTime);
  $('left').textContent = live ? '' : `-${clock(Math.max(0, Math.ceil(length) - Math.floor(audio.currentTime)))}`;
}

let hideTimer;
function showControls() {
  page.classList.remove('idle');
  clearTimeout(hideTimer);
  if (isPlaying() && !document.querySelector('.sheet.open')) hideTimer = setTimeout(() => page.classList.add('idle'), HIDE_AFTER);
}

for (const type of ['timeupdate', 'durationchange', 'emptied']) audio.addEventListener(type, updatePlayer);
for (const type of ['play', 'pause']) {
  audio.addEventListener(type, () => {
    updatePlayer();
    showControls();
    wake();
  });
}
audio.addEventListener('ended', () => {
  if (!switching) playSong(songs[(songs.indexOf(now) + 1) % songs.length]);
});

/* Input */

const actions = {
  choose: () => $('files').click(),
  demo: playDemo,
  mic: () => listen('mic'),
  tab: () => listen('tab'),
  play: togglePlay,
  previous: () => step(-1),
  next: () => step(1),
  auto: () => setAuto(!auto),
  record: toggleRecording,
  fullscreen: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()),
};

/* Sheets: one open at a time, closed by Escape or a click elsewhere */

function openSheet(name) {
  for (const button of document.querySelectorAll('[data-sheet]')) {
    const open = button.dataset.sheet === name;
    button.setAttribute('aria-expanded', String(open));
    $(button.dataset.sheet).classList.toggle('open', open);
  }
  if (name === 'look') drawPreviews();
  showControls();
}

document.addEventListener('click', (event) => {
  const toggle = event.target.closest('[data-sheet]');
  if (toggle) openSheet(toggle.getAttribute('aria-expanded') === 'true' ? null : toggle.dataset.sheet);
  // composedPath still works for queue rows that have just been rebuilt
  else if (!event.composedPath().some((node) => node.classList?.contains('sheet') || node.id === 'dock')) openSheet(null);
  const button = event.target.closest('[data-do]');
  if (button) Promise.resolve(actions[button.dataset.do]()).then(() => { showControls(); wake(); });
});

$('files').addEventListener('change', (event) => {
  addSongs(event.target.files);
  event.target.value = ''; // so the same song can be chosen again
});
$('seek').addEventListener('input', (event) => {
  audio.currentTime = event.target.value;
  fillSlider(event.target);
});
$('volume').addEventListener('input', (event) => {
  save({ volume: Number(event.target.value) });
  fillSlider(event.target);
  applyVolume();
});
function applyVolume() {
  // Squared, which is closer to how loudness is heard
  volume?.gain.setTargetAtTime(settings.volume ** 2, context.currentTime, 0.03);
}
audio.addEventListener('play', applyVolume);

function setAlign(axis, place) {
  align[axis] = place;
  const group = document.querySelector(`[data-axis="${axis}"]`);
  [...group.children].forEach((button, i) => {
    button.setAttribute('aria-pressed', String(button.value === place));
    if (button.value === place) group.style.setProperty('--at', i);
  });
  save({ [axis]: place });
  wake();
}
for (const group of document.querySelectorAll('[data-axis]')) {
  const { axis } = group.dataset;
  group.addEventListener('click', (event) => { if (event.target.value) setAlign(axis, event.target.value); });
  setAlign(axis, settings[axis] in PLACES ? settings[axis] : 'middle');
  origin[axis] = PLACES[align[axis]];
}

const keys = {
  ' ': togglePlay,
  n: () => step(1),
  p: () => step(-1),
  v: () => nextVisual(),
  c: () => setTheme(following(Object.keys(themes), theme)),
  Escape: () => openSheet(null),
  a: actions.auto,
  r: toggleRecording,
  f: () => document.fullscreenEnabled && actions.fullscreen(),
  ArrowLeft: () => { audio.currentTime -= 5; },
  ArrowRight: () => { audio.currentTime += 5; },
};
window.addEventListener('keydown', (event) => {
  showControls();
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
  if (event.target.closest?.('input') && event.key !== 'Escape') return;
  if (event.key === ' ' && event.target.closest?.('button')) return; // space presses the button
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const numbered = Object.keys(visuals)[Number(key) - 1];
  if (key !== ' ' && numbered) setVisual(numbered);
  else if (keys[key]) {
    event.preventDefault();
    keys[key]();
  }
});

window.addEventListener('dragover', (event) => {
  event.preventDefault();
  page.classList.add('dropping');
});
window.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) page.classList.remove('dropping');
});
window.addEventListener('drop', (event) => {
  event.preventDefault();
  page.classList.remove('dropping');
  addSongs(event.dataTransfer.files);
});
for (const type of ['pointermove', 'pointerdown', 'focusin']) window.addEventListener(type, showControls);
window.addEventListener('resize', () => {
  resizeCanvas();
  wake();
});

/* Build the page */

Object.keys(visuals).forEach((name, i) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.name = name;
  button.title = `Press ${i + 1}`;
  const picture = document.createElement('canvas');
  picture.width = 200;
  picture.height = 150;
  button.append(picture, name);
  button.addEventListener('click', () => setVisual(name));
  $('visuals').append(button);
});

function buildThemes() {
  $('themes').replaceChildren(...Object.entries(themes).map(([name, colors]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.name = name;
    button.ariaLabel = button.title = name === 'Cover' ? 'From the album cover' : name;
    button.style.backgroundImage = `linear-gradient(135deg, ${colors.map((c) => `rgb(${c})`).join(', ')})`;
    button.addEventListener('click', () => setTheme(name));
    return button;
  }));
  press('themes', theme);
}

// Redraws the picker's pictures in the current colours, one per frame to avoid a stutter
let previewed = '';
function drawPreviews() {
  const wanted = themes[theme].join();
  if (previewed === wanted || !$('look').classList.contains('open')) return;
  previewed = wanted;
  const waiting = [...$('visuals').children];
  const next = () => {
    const button = waiting.shift();
    if (!button || previewed !== wanted) return;
    const moving = palette.map((stop) => [...stop]);
    themes[theme].forEach((stop, i) => { palette[i] = stop; });
    drawPreview(button.dataset.name, button.firstElementChild);
    moving.forEach((stop, i) => { palette[i] = stop; });
    requestAnimationFrame(next);
  };
  requestAnimationFrame(next);
}

$('volume').value = settings.volume;
fillSlider($('volume'));
$('fullscreen').hidden = !document.fullscreenEnabled;
$('record').hidden = !canRecord;
$('tab').hidden = !navigator.mediaDevices?.getDisplayMedia;
for (const button of document.querySelectorAll('[data-do="mic"]')) button.hidden = !navigator.mediaDevices?.getUserMedia;

resizeCanvas();
buildThemes();
if (themes[settings.theme]) setTheme(settings.theme);
else setTheme('Ember', false); // a cover theme waits for its cover
themes[theme].forEach((stop, i) => { palette[i] = [...stop]; }); // no blending on the first load
page.style.setProperty('--accent', color(0));
paintBlocks();
setVisual(visuals[settings.visual] ? settings.visual : 'Bars');
updatePlayer();

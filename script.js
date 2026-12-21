// The page itself: controls, song queue, recording and the animation loop.

const $ = (id) => document.getElementById(id);
const page = document.body;
const HIDE_AFTER = 2500; // ms without input before the controls fade

let songs = []; // { name, file }
let current = -1;
let songUrl;
let message;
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
  clearTimeout(message);
  message = setTimeout(() => { $('message').textContent = ''; }, seconds * 1000);
}

/* Remembered settings. Storage can be blocked, which is fine. */

const settings = { visual: 'Bars', theme: 'Ember', x: 'middle', y: 'middle', volume: 1 };
try { Object.assign(settings, JSON.parse(localStorage.getItem('visualizer'))); } catch {}
function save(changes) {
  Object.assign(settings, changes);
  try { localStorage.setItem('visualizer', JSON.stringify(settings)); } catch {}
}

/* Songs */

function begin(title) {
  page.classList.remove('start');
  if ($('title').textContent !== title) $('title').animate({ opacity: [0, 1] }, 400);
  $('title').textContent = title;
  $('title').title = title;
  document.title = `${title} · Music Visualizer`;
}

function addSongs(files) {
  const added = [...files].map((file) => ({ name: file.name.replace(/\.[^.]+$/, ''), file }));
  if (!added.length) return;
  songs.push(...added);
  playSong(songs.length - added.length);
}

async function playSong(index) {
  const song = songs[index];
  if (!song) return;
  setUpAudio();
  endLive();
  current = index;
  begin(songs.length > 1 ? `${index + 1}/${songs.length} ${song.name}` : song.name);
  const mine = ++request;
  switching = true;
  pausing = false;
  if (!audio.paused) await fadeSong(0, 0.25);
  if (mine !== request) return; // another song was chosen during the fade
  if (songUrl) URL.revokeObjectURL(songUrl);
  songUrl = URL.createObjectURL(song.file);
  audio.src = songUrl;
  switching = false;
  fadeSong(1, 0.25);
  try {
    await audio.play();
  } catch (error) {
    if (mine !== request) return;
    if (error.name === 'NotAllowedError') say('Ready. Press play.');
    if (error.name === 'NotSupportedError') {
      say(`Your browser can't play ${song.file.name || song.name}.`);
      songs.splice(index, 1);
      if (songs[index]) playSong(index);
    }
  }
}

function step(by) {
  if (by < 0 && audio.currentTime > 3) audio.currentTime = 0;
  else if (songs.length) playSong((current + by + songs.length) % songs.length);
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
  const existing = songs.findIndex((song) => song.demo);
  if (existing >= 0) return playSong(existing);
  setUpAudio(); // must happen during the click
  const buttons = document.querySelectorAll('[data-do="demo"]');
  buttons.forEach((button) => { button.disabled = true; });
  try {
    songs.push({ name: 'Demo track', file: await makeDemo(), demo: true });
    playSong(songs.length - 1);
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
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
    begin(songs[current]?.name || 'Stopped listening');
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
  $(kind).setAttribute('aria-pressed', 'true');
  begin(kind === 'mic' ? 'Listening to your microphone' : 'Listening to a tab');
  stream.getTracks().forEach((track) => track.addEventListener('ended', () => { if (live?.stream === stream) endLive(); }));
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
  $('record').title = name === 'Blocks' ? 'Blocks is made of page elements, so it can\'t be recorded' : '';
  lastSwitch = sound.beats;
  lastSwitchTime = time;
  save({ visual: name });
  wake();
}

function setTheme(name) {
  if (!themes[name]) return;
  theme = name;
  press('themes', name);
  save({ theme: name });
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
  $('auto').setAttribute('aria-pressed', String(on));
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
  analyser.connect(sink);
  const stream = new MediaStream([...canvas.captureStream(60).getTracks(), ...sink.stream.getTracks()]);
  const parts = [];
  recorder = new MediaRecorder(stream, { mimeType: videoType, videoBitsPerSecond: 12e6 });
  recorder.ondataavailable = (event) => parts.push(event.data);
  recorder.onerror = () => say('Recording stopped because of a browser error.');
  recorder.onstop = () => {
    analyser.disconnect(sink);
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
  $('record').textContent = recorder ? 'Stop recording' : 'Record';
  document.querySelector('[data-name="Blocks"]').disabled = Boolean(recorder);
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

function updatePlayer() {
  const length = Number.isFinite(audio.duration) ? audio.duration : 0;
  page.classList.toggle('playing', !audio.paused);
  $('play').setAttribute('aria-label', audio.paused ? 'Play' : 'Pause');
  for (const button of $('player').querySelectorAll('button')) button.disabled = Boolean(live) || !songs.length;
  $('seek').disabled = Boolean(live) || !length;
  $('seek').max = length || 1;
  $('seek').value = audio.currentTime;
  $('seek').setAttribute('aria-valuetext', `${clock(audio.currentTime)} of ${clock(length)}`);
  $('clock').textContent = live ? 'Live' : `${clock(audio.currentTime)} / ${clock(length)}`;
}

let hideTimer;
function showControls() {
  page.classList.remove('idle');
  clearTimeout(hideTimer);
  if (isPlaying()) hideTimer = setTimeout(() => page.classList.add('idle'), HIDE_AFTER);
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
  if (songs.length && !switching) playSong((current + 1) % songs.length);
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

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-do]');
  if (button) Promise.resolve(actions[button.dataset.do]()).then(() => { showControls(); wake(); });
});

$('files').addEventListener('change', (event) => {
  addSongs(event.target.files);
  event.target.value = ''; // so the same song can be chosen again
});
$('seek').addEventListener('input', (event) => { audio.currentTime = event.target.value; });
$('volume').addEventListener('input', (event) => {
  save({ volume: Number(event.target.value) });
  applyVolume();
});
function applyVolume() {
  // Squared, which is closer to how loudness is heard
  volume?.gain.setTargetAtTime(settings.volume ** 2, context.currentTime, 0.03);
}
audio.addEventListener('play', applyVolume);

for (const [id, axis] of [['alignX', 'x'], ['alignY', 'y']]) {
  $(id).value = align[axis] = settings[axis] in PLACES ? settings[axis] : 'middle';
  origin[axis] = PLACES[align[axis]];
  $(id).addEventListener('change', (event) => {
    align[axis] = event.target.value;
    save({ [axis]: event.target.value });
    wake();
  });
}

const keys = {
  ' ': togglePlay,
  n: () => step(1),
  p: () => step(-1),
  v: () => nextVisual(),
  c: () => setTheme(following(Object.keys(themes), settings.theme)),
  a: actions.auto,
  r: toggleRecording,
  f: () => document.fullscreenEnabled && actions.fullscreen(),
  ArrowLeft: () => { audio.currentTime -= 5; },
  ArrowRight: () => { audio.currentTime += 5; },
};
window.addEventListener('keydown', (event) => {
  showControls();
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
  if (event.target.closest?.('input, select')) return;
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
  button.textContent = name;
  button.dataset.name = name;
  button.title = `Press ${i + 1}`;
  button.addEventListener('click', () => setVisual(name));
  $('visuals').append(button);
});
for (const [name, colors] of Object.entries(themes)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.name = name;
  button.ariaLabel = button.title = name;
  button.style.backgroundImage = `linear-gradient(135deg, ${colors.map((c) => `rgb(${c})`).join(', ')})`;
  button.addEventListener('click', () => setTheme(name));
  $('themes').append(button);
}
$('volume').value = settings.volume;
$('fullscreen').hidden = !document.fullscreenEnabled;
$('record').hidden = !canRecord;
$('tab').hidden = !navigator.mediaDevices?.getDisplayMedia;
for (const button of document.querySelectorAll('[data-do="mic"]')) button.hidden = !navigator.mediaDevices?.getUserMedia;

resizeCanvas();
setTheme(themes[settings.theme] ? settings.theme : 'Ember');
themes[theme].forEach((stop, i) => { palette[i] = [...stop]; }); // no blending on the first load
page.style.setProperty('--accent', color(0));
paintBlocks();
setVisual(visuals[settings.visual] ? settings.visual : 'Bars');
updatePlayer();

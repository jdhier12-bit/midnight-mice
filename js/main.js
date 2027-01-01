
import * as THREE from 'three';
import { CoastalTrack, HALF_ROAD } from './track.js?v=10';
import { LakeComoTrack, loadComoProps } from './como_track.js?v=10';
import { loadPaintedBackdrop, updatePaintedBackdrop, blendWaterWithBackdrop, backdropDirection } from './backdrop.js?v=10';
import { loadHdriEnv } from './pbr.js?v=10';
import { RACER_SPECS, loadCarAssets, MouseRacer } from './car.js?v=10';
import { SoundEngine } from './audio.js?v=10';

const TOTAL_LAPS = 3;
const LANE_LIMIT = HALF_ROAD - 1.35;
const TRACK_META = {
  coast: {
    id: 'coast',
    pill: 'COASTAL CIRCUIT • 3 LAPS • 6 RACERS',
    kicker: 'RAINY NIGHT GRAND PRIX',
    subtitle: 'Vintage roadsters. Wet coastal asphalt. Six mice on the midnight run.',
    finishSub: 'Midnight Coastal Champion',
    bestKey: 'midnight_mice_best_race_v1',
    isDay: false,
  },
  como: {
    id: 'como',
    pill: 'LAKE COMO • 3 LAPS • 6 RACERS',
    kicker: 'SUNNY ITALIAN GRAND PRIX',
    subtitle: 'Sunlit lakeside road. Pastel Italian villas & cypresses on Lake Como.',
    finishSub: 'Lake Como Grand Prix Champion',
    bestKey: 'midnight_mice_best_como_v1',
    isDay: true,
  },
};
const TRACK_ORDER = ['coast', 'como'];
let activeTrackId = 'como';
let tracks = {};
let nightEnvTex = null;
let dayEnvTex = null;
let nightSkyTex = null;
let daySkyTex = null;
const paintedBackdrops = {};
let wideScenicMode = false;
let closeCarMode = false;
let lowFpsStreak = 0;
let qualityDegraded = false;


// ===== DOM REFS =====
const canvas = document.getElementById('game-canvas');
const titleScreen = document.getElementById('title-screen');
const hudEl = document.getElementById('hud');
const countdownOverlay = document.getElementById('countdown-overlay');
const countdownText = document.getElementById('countdown-text');
const pauseOverlay = document.getElementById('pause-overlay');
const finishOverlay = document.getElementById('finish-overlay');
const rotateOverlay = document.getElementById('rotate-overlay');

const hudPos = document.getElementById('hud-pos');
const hudPosSuf = document.getElementById('hud-pos-suf');
const hudLap = document.getElementById('hud-lap');
const hudTimer = document.getElementById('hud-timer');
const hudSpeed = document.getElementById('hud-speed');
const hudCallout = document.getElementById('hud-callout');
const boostBarFill = document.getElementById('boost-bar-fill');

const steerPad = document.getElementById('steer-pad');
const steerLeftZone = document.getElementById('steer-left-zone');
const steerRightZone = document.getElementById('steer-right-zone');
const steerIndicator = document.getElementById('steer-indicator');
const titleTiltDot = document.getElementById('title-tilt-dot');
const btnBoost = document.getElementById('btn-boost');
const btnDrift = document.getElementById('btn-drift');

const btnStart = document.getElementById('btn-start');
const btnTitleTilt = document.getElementById('btn-title-tilt');
const btnTitleMute = document.getElementById('btn-title-mute');
const btnHudMute = document.getElementById('btn-hud-mute');
const btnHudPause = document.getElementById('btn-hud-pause');
const btnPauseTilt = document.getElementById('btn-pause-tilt');
const btnPauseMute = document.getElementById('btn-pause-mute');
const btnResume = document.getElementById('btn-resume');
const btnRestartPause = document.getElementById('btn-restart-pause');
const btnQuit = document.getElementById('btn-quit');
const btnRaceAgain = document.getElementById('btn-race-again');
const btnFinishTitle = document.getElementById('btn-finish-title');
const btnDismissRotate = document.getElementById('btn-dismiss-rotate');

const circuitPillEl = document.getElementById('circuit-pill');
const titleKickerEl = document.getElementById('title-kicker');
const titleSubtitleEl = document.getElementById('title-subtitle');
const btnTrackPrev = document.getElementById('btn-track-prev');
const btnTrackNext = document.getElementById('btn-track-next');
const trackCards = Array.from(document.querySelectorAll('.track-card'));
const trackDots = Array.from(document.querySelectorAll('.track-dot'));
const titleBestWrap = document.getElementById('title-best-wrap');
const titleBestTime = document.getElementById('title-best-time');
const finishTrophy = document.getElementById('finish-trophy');
const finishPlace = document.getElementById('finish-place');
const finishSub = document.getElementById('finish-sub');
const statTotalTime = document.getElementById('stat-total-time');
const statBestLap = document.getElementById('stat-best-lap');
const statRecord = document.getElementById('stat-record');
const finishStandings = document.getElementById('finish-standings');

// ===== HELPERS =====
function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '--:--.--';
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  const whole = Math.floor(rem);
  const cs = Math.floor((rem - whole) * 100);
  return `${mins}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function ordinalSuffix(n) {
  if (n === 1) return 'st';
  if (n === 2) return 'nd';
  if (n === 3) return 'rd';
  return 'th';
}

function createNightEnvTexture(renderer) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const ctx = c.getContext('2d');

  const skyGrad = ctx.createLinearGradient(0, 0, 0, 256);
  skyGrad.addColorStop(0.00, '#071124');
  skyGrad.addColorStop(0.42, '#132645');
  skyGrad.addColorStop(0.50, '#2a3e5e');
  skyGrad.addColorStop(0.58, '#111a2c');
  skyGrad.addColorStop(1.00, '#050811');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, 512, 256);

  // Warm amber streetlamp reflection bands so car paint gleams gold & blue!
  for (let i = 0; i < 6; i++) {
    const x = 60 + i * 78;
    const g = ctx.createRadialGradient(x, 118, 4, x, 118, 42);
    g.addColorStop(0, 'rgba(255, 210, 128, 0.95)');
    g.addColorStop(0.4, 'rgba(255, 158, 66, 0.35)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 45, 73, 90, 90);
  }

  // Cool moonlight reflection band on ocean horizon
  const moonG = ctx.createRadialGradient(120, 92, 6, 120, 92, 95);
  moonG.addColorStop(0, 'rgba(175, 215, 255, 0.72)');
  moonG.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = moonG;
  ctx.fillRect(20, 0, 200, 180);

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromEquirectangular(tex);
  tex.dispose();
  pmrem.dispose();
  return envRT.texture;
}

// ===== GAME STATE =====
const sound = new SoundEngine();
sound.preload();
let gameState = 'TITLE'; // TITLE | COUNTDOWN | RACING | PAUSED | FINISHED
let racers = [];
let player = null;
let track = null;
let rainSystem = null;
let rainPositions = null;

let raceTime = 0;
let countdownTimer = 0;
let lastCountdownInt = 4;
let calloutTimer = 0;
let screenShake = 0;
let rotateDismissed = false;
let lastPlayerRank = 6;

// Input state
const keys = { left: false, right: false, boost: false, drift: false };
let touchSteer = 0;        // -1..+1
let touchSteerActive = false;
let touchBoost = false;
let touchDrift = false;
// Tilt steering is ON by default on touch devices (Joseph's request); remembered if toggled.
const TILT_PREF_KEY = 'midnight_mice_tilt_v2';
const isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0 ||
  (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
let tiltEnabled = (() => {
  try {
    const saved = localStorage.getItem(TILT_PREF_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {}
  return !!isTouchDevice;
})();
let tiltRaw = null;        // signed tilt angle in degrees (+ = steer right)
let tiltBase = null;       // neutral calibration point
let tiltSteer = 0;
let tiltAngleSeen = null;
let tiltRecenterPending = false;
const TILT_DEADZONE_DEG = 3.5;
const TILT_FULL_LOCK_DEG = 40;
const TILT_CURVE_EXP = 1.35;
const TILT_SMOOTH_RATE = 11; // low-pass toward target (~11/s)
let tiltTarget = 0;
let sparks = null;

// Telemetry for FPS / testing
let frameCount = 0;
let fpsAcc = 0;
let currentFps = 60;

// ===== THREE.JS SETUP =====
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.24;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;


function createDayEnvTexture(renderer) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0.00, '#2a7ce0');
  g.addColorStop(0.35, '#7cc6fc');
  g.addColorStop(0.50, '#eef7ff');
  g.addColorStop(0.56, '#c7dfed');
  g.addColorStop(0.70, '#3a84a8');
  g.addColorStop(1.00, '#2b4d38');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);

  // Warm Italian sun highlight for crisp specular car reflections
  const sg = ctx.createRadialGradient(140, 62, 6, 140, 62, 85);
  sg.addColorStop(0, 'rgba(255, 252, 224, 1.0)');
  sg.addColorStop(0.4, 'rgba(255, 240, 185, 0.55)');
  sg.addColorStop(1, 'rgba(255, 240, 185, 0.0)');
  ctx.fillStyle = sg;
  ctx.fillRect(40, 0, 200, 160);

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromEquirectangular(tex);
  tex.dispose();
  pmrem.dispose();
  return envRT.texture;
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x071021);
scene.fog = new THREE.FogExp2(0x091529, 0.0046);
nightEnvTex = createNightEnvTexture(renderer);
dayEnvTex = createDayEnvTexture(renderer);
scene.environment = nightEnvTex;

const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.3, 1400);

// Lights
const hemiLight = new THREE.HemisphereLight(0x6b95dc, 0x161c2a, 1.35);
scene.add(hemiLight);

const moonLight = new THREE.DirectionalLight(0x9bc4ff, 1.35);
moonLight.position.set(-140, 110, -80);
moonLight.castShadow = true;
moonLight.shadow.mapSize.set(1024, 1024);
moonLight.shadow.camera.near = 10;
moonLight.shadow.camera.far = 260;
moonLight.shadow.camera.left = -42;
moonLight.shadow.camera.right = 42;
moonLight.shadow.camera.top = 42;
moonLight.shadow.camera.bottom = -42;
moonLight.shadow.bias = -0.0006;
scene.add(moonLight);
scene.add(moonLight.target);

// Bright high midday sun for Lake Como; moon aligned with the painted night sky.
const daySunDirection = new THREE.Vector3(-0.45, 0.82, -0.35).normalize();
const nightMoonDirection = backdropDirection('coast', (0.755 * 1280) / 980, 0.226);
nightMoonDirection.y = Math.max(nightMoonDirection.y, 0.55);
nightMoonDirection.normalize();

// Dynamic warm streetlight that tracks the closest lamp to the player
const dynamicLampLight = new THREE.PointLight(0xffb85c, 26, 42, 1.4);
scene.add(dynamicLampLight);

// Gentle chase fill light so the mouse driver & brass roadster details always pop cleanly
const chaseFillLight = new THREE.PointLight(0xffe6bd, 9.5, 22, 1.5);
scene.add(chaseFillLight);

function buildRain() {
  const count = 340;
  rainPositions = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const rx = (Math.random() - 0.5) * 42;
    const ry = Math.random() * 18;
    const rz = (Math.random() - 0.5) * 48;
    rainPositions[i * 6 + 0] = rx;
    rainPositions[i * 6 + 1] = ry;
    rainPositions[i * 6 + 2] = rz;
    rainPositions[i * 6 + 3] = rx - 0.14;
    rainPositions[i * 6 + 4] = ry - 0.85;
    rainPositions[i * 6 + 5] = rz + 0.18;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const mat = new THREE.LineBasicMaterial({
    color: 0xaad0ff,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  rainSystem = new THREE.LineSegments(geo, mat);
  scene.add(rainSystem);
}

function updateRain(dt, anchorPos) {
  if (!rainSystem || !rainSystem.visible) return;
  rainSystem.position.set(anchorPos.x, anchorPos.y, anchorPos.z);
  const count = rainPositions.length / 6;
  const fall = 36 * dt;
  for (let i = 0; i < count; i++) {
    let y = rainPositions[i * 6 + 1] - fall;
    if (y < -1) {
      y = 16 + Math.random() * 4;
      const rx = (Math.random() - 0.5) * 42;
      const rz = (Math.random() - 0.5) * 48;
      rainPositions[i * 6 + 0] = rx;
      rainPositions[i * 6 + 2] = rz;
    }
    rainPositions[i * 6 + 1] = y;
    rainPositions[i * 6 + 3] = rainPositions[i * 6 + 0] - 0.16;
    rainPositions[i * 6 + 4] = y - 0.92;
    rainPositions[i * 6 + 5] = rainPositions[i * 6 + 2] + 0.22;
  }
  rainSystem.geometry.attributes.position.needsUpdate = true;
}

// ===== GRID & RACE LIFECYCLE =====
function resetGrid() {
  // Staggered coastal starting grid: player starts 6th in the back center so all 5 rival mice
  // are visibly arrayed ahead down the wet highway!
  const gridSlots = [
    { s: 0,  lane:  0.0 },   // Player (Midnight Blue)
    { s: 10, lane: -3.2 },   // Scarlet (Crimson)
    { s: 14, lane:  3.0 },   // Bramble (Racing Green)
    { s: 22, lane: -1.6 },   // Ivory (Cream)
    { s: 25, lane:  2.2 },   // Rusty (Copper)
    { s: 33, lane: -3.8 },   // Velvet (Burgundy)
  ];

  racers.forEach((r, idx) => {
    const slot = gridSlots[idx];
    r.s = slot.s;
    r.totalS = slot.s;
    r.lane = slot.lane;
    r.latVel = 0;
    r.speed = 0;
    r.steer = 0;
    r.visualRoll = 0;
    r.visualYaw = 0;
    r.boost = 0.65;
    r.isBoosting = false;
    r.isDrifting = false;
    r.lap = 1;
    r.finished = false;
    r.finishTime = 0;
    r.lapStartTime = 0;
    r.bestLap = Infinity;
    r.bumpCooldown = 0;
    r.overtakeCooldown = 0;
    r.aiLaneTarget = r.spec.preferredLane;
    r.wreck = null;
    r.root.rotation.set(0, 0, 0);
    if (r.isPlayer) placePlayerOnTrack();
    r.updateVisuals(0.016, 0, track);
  });

  raceTime = 0;
  lastPlayerRank = 6;
  hudCallout.classList.add('hidden');
}

function showCallout(text) {
  hudCallout.textContent = text;
  hudCallout.classList.remove('hidden');
  calloutTimer = 1.65;
}

function loadBestTimeUI() {
  const saved = Number(localStorage.getItem(TRACK_META[activeTrackId].bestKey));
  if (Number.isFinite(saved) && saved > 0) {
    titleBestTime.textContent = formatTime(saved);
    titleBestWrap.classList.remove('hidden');
  } else {
    titleBestWrap.classList.add('hidden');
  }
}

function startRace() {
  sound.setMusicTrack(activeTrackId);
  sound.init();
  resetGrid();
  gameState = 'COUNTDOWN';
  countdownTimer = 3.2;
  lastCountdownInt = 4;

  titleScreen.classList.add('hidden');
  pauseOverlay.classList.add('hidden');
  finishOverlay.classList.add('hidden');
  hudEl.classList.remove('hidden');
  countdownOverlay.classList.remove('hidden');
  countdownText.textContent = '3';
}


// Full-screen title carousel: the artwork follows the finger and snaps to a page.
const titleArt = document.getElementById('title-art');
const titlePages = Object.fromEntries(
  Array.from(titleArt.querySelectorAll('.title-page')).map((p) => [p.dataset.page, p])
);
const titleReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let renderedTitleTrack = activeTrackId;
let requestedTitleDirection = 0;
let titlePageTimer = null;
let titleGesture = null;
let titleDragging = false;
let titleDragDirection = 0;
let suppressTitleClick = false;

function titleNeighbor(id, delta) {
  const idx = TRACK_ORDER.indexOf(id);
  return TRACK_ORDER[(idx + delta + TRACK_ORDER.length) % TRACK_ORDER.length];
}

function placeTitlePage(id, pct, animate = false) {
  const page = titlePages[id];
  if (!page) return;
  page.style.transition = animate && !titleReducedMotion.matches
    ? 'transform 480ms cubic-bezier(.22,.75,.22,1)' : 'none';
  page.style.transform = 'translate3d(' + pct + '%, 0, 0)';
  page.style.visibility = 'visible';
}

function titlePagePosition(id) {
  const transform = getComputedStyle(titlePages[id]).transform;
  if (!transform || transform === 'none') return 0;
  return new DOMMatrixReadOnly(transform).m41 / (titleScreen.clientWidth || 1) * 100;
}

function settleTitlePages() {
  clearTimeout(titlePageTimer);
  titlePageTimer = null;
  for (const id of Object.keys(titlePages)) {
    placeTitlePage(id, id === renderedTitleTrack ? 0 : (TRACK_ORDER.indexOf(id) > TRACK_ORDER.indexOf(renderedTitleTrack) ? 100 : -100));
    titlePages[id].style.visibility = id === renderedTitleTrack ? 'visible' : 'hidden';
    titlePages[id].classList.toggle('active', id === renderedTitleTrack);
  }
}

function freezeTitlePages() {
  clearTimeout(titlePageTimer);
  titlePageTimer = null;
  for (const id of Object.keys(titlePages)) {
    const visible = getComputedStyle(titlePages[id]).visibility !== 'hidden';
    if (visible) placeTitlePage(id, titlePagePosition(id), false);
    else titlePages[id].style.visibility = 'hidden';
  }
}

function finishTitleMotion(animate) {
  clearTimeout(titlePageTimer);
  if (!animate || titleReducedMotion.matches) settleTitlePages();
  else titlePageTimer = setTimeout(settleTitlePages, 500);
}

function snapTitleBack(animate = true) {
  const current = renderedTitleTrack;
  const pos = titlePagePosition(current);
  const direction = titleDragDirection;
  if (!animate || titleReducedMotion.matches || direction === 0) {
    settleTitlePages();
    return;
  }
  const other = titleNeighbor(current, direction);
  placeTitlePage(current, pos);
  placeTitlePage(other, pos + direction * 100);
  void titleArt.offsetWidth;
  placeTitlePage(current, 0, true);
  placeTitlePage(other, direction * 100, true);
  finishTitleMotion(true);
}

function showTitlePage(id) {
  const previous = renderedTitleTrack;
  const explicitDirection = requestedTitleDirection;
  requestedTitleDirection = 0;
  if (previous === id) return;

  const direction = explicitDirection ||
    (TRACK_ORDER.indexOf(id) > TRACK_ORDER.indexOf(previous) ? 1 : -1);
  const animate = gameState === 'TITLE' && !titleReducedMotion.matches;
  const dragged = titleDragging && titleDragDirection === direction;

  let outgoingStart = 0;
  let incomingStart = direction * 100;
  if (dragged) {
    outgoingStart = Math.max(-100, Math.min(100, titlePagePosition(previous)));
    incomingStart = outgoingStart + direction * 100;
  } else if (titlePageTimer || titleDragging) {
    const incomingVisible = getComputedStyle(titlePages[id]).visibility !== 'hidden';
    const incomingPos = titlePagePosition(id);
    const outgoingPos = titlePagePosition(previous);
    if (incomingVisible && Math.abs(incomingPos) < 99 && Math.abs(outgoingPos) < 99) {
      incomingStart = incomingPos;
      outgoingStart = outgoingPos;
    }
  }

  clearTimeout(titlePageTimer);
  renderedTitleTrack = id;
  if (!animate) {
    settleTitlePages();
    return;
  }

  const outDir = Math.sign(incomingStart - outgoingStart) || direction;
  placeTitlePage(previous, outgoingStart);
  placeTitlePage(id, incomingStart);
  for (const key of Object.keys(titlePages)) {
    titlePages[key].classList.toggle('active', key === id);
    if (key !== id && key !== previous) titlePages[key].style.visibility = 'hidden';
  }
  void titleArt.offsetWidth;
  placeTitlePage(previous, -outDir * 100, true);
  placeTitlePage(id, 0, true);
  finishTitleMotion(true);

  for (const el of [titleKickerEl, titleSubtitleEl, circuitPillEl]) {
    if (!el) continue;
    el.getAnimations().forEach((a) => a.cancel());
    el.animate(
      [
        { translate: (direction * 34) + 'px 0', opacity: 0.15 },
        { translate: '0 0', opacity: 1 }
      ],
      { duration: 480, easing: 'cubic-bezier(.22,.75,.22,1)' }
    );
  }
}

function applyTrackTheme(id) {
  const meta = TRACK_META[id] || TRACK_META.como;
  activeTrackId = meta.id;
  sound.setMusicTrack(activeTrackId);
  if (tracks.coast) tracks.coast.group.visible = (activeTrackId === 'coast');
  if (tracks.como)  tracks.como.group.visible  = (activeTrackId === 'como');
  track = tracks[activeTrackId];
  for (const key of Object.keys(paintedBackdrops)) {
    if (paintedBackdrops[key]) paintedBackdrops[key].mesh.visible = (key === activeTrackId);
  }

  if (meta.isDay) {
    scene.background = paintedBackdrops.como ? new THREE.Color(0x9fc8e8) : (daySkyTex || new THREE.Color(0x6bb8f5));
    scene.fog = new THREE.FogExp2(0x9ebfdc, 0.00065);
    scene.environment = dayEnvTex;
    scene.backgroundIntensity = 1.08;
    scene.environmentIntensity = 1.0;
    renderer.toneMappingExposure = 1.04;
    hemiLight.color.setHex(0x86c5ff);
    hemiLight.groundColor.setHex(0x596e43);
    hemiLight.intensity = 1.25;
    moonLight.color.setHex(0xfff6e8);
    moonLight.intensity = 2.65;
    moonLight.castShadow = !qualityDegraded;
    dynamicLampLight.intensity = 0;
    chaseFillLight.color.setHex(0xfff5e0);
    chaseFillLight.intensity = 2.2;
    if (rainSystem) rainSystem.visible = false;
  } else {
    scene.background = paintedBackdrops.coast ? new THREE.Color(0x30385f) : (nightSkyTex || new THREE.Color(0x071021));
    scene.fog = new THREE.FogExp2(0x242b50, 0.0018);
    scene.environment = nightEnvTex;
    scene.backgroundIntensity = 0.14;
    scene.environmentIntensity = 0.42;
    renderer.toneMappingExposure = 1.15;
    hemiLight.color.setHex(0x8586e0);
    hemiLight.groundColor.setHex(0x201a35);
    hemiLight.intensity = 1.30;
    moonLight.color.setHex(0xb7b5ff);
    moonLight.intensity = 1.55;
    moonLight.castShadow = false;
    dynamicLampLight.intensity = 26;
    chaseFillLight.color.setHex(0xffe6bd);
    chaseFillLight.intensity = 9.0;
    if (rainSystem) rainSystem.visible = true;
  }
  for (const r of racers) {
    if (r.setDayMode) r.setDayMode(meta.isDay);
  }

  // Update title UI
  if (circuitPillEl) circuitPillEl.textContent = meta.pill;
  if (titleKickerEl) titleKickerEl.textContent = meta.kicker;
  if (titleSubtitleEl) titleSubtitleEl.textContent = meta.subtitle;
  titleScreen.classList.toggle('theme-day', meta.isDay);
  showTitlePage(activeTrackId);
  document.querySelectorAll('.track-card').forEach((c) => c.classList.toggle('active', c.dataset.track === activeTrackId));
  document.querySelectorAll('.track-dot').forEach((d) => d.classList.toggle('active', d.dataset.track === activeTrackId));

  // Refresh per-track best time display
  try {
    const best = parseFloat(localStorage.getItem(meta.bestKey));
    if (Number.isFinite(best) && best > 0) {
      titleBestTime.textContent = formatTime(best);
      titleBestWrap.classList.remove('hidden');
    } else {
      titleBestWrap.classList.add('hidden');
    }
  } catch {}

  if (racers.length > 0 && track) {
    resetGrid();
    camInitialized = false;
  }
}

function cycleTrack(delta) {
  const idx = TRACK_ORDER.indexOf(activeTrackId);
  const next = TRACK_ORDER[(idx + delta + TRACK_ORDER.length) % TRACK_ORDER.length];
  applyDirectionalTrack(next, delta < 0 ? -1 : 1);
}

// Click & swipe handlers for track select on the title screen
function applyDirectionalTrack(id, direction) {
  requestedTitleDirection = direction;
  applyTrackTheme(id);
  requestedTitleDirection = 0;
}
if (btnTrackPrev) btnTrackPrev.addEventListener('click', (e) => { e.stopPropagation(); cycleTrack(-1); sound.unlockAndStartMusic(); });
if (btnTrackNext) btnTrackNext.addEventListener('click', (e) => { e.stopPropagation(); cycleTrack(1); sound.unlockAndStartMusic(); });
trackCards.forEach((card) => {
  card.addEventListener('click', (e) => {
    e.stopPropagation();
    if (card.dataset.track) {
      applyTrackTheme(card.dataset.track);
      sound.unlockAndStartMusic();
    }
  });
});
trackDots.forEach((dot) => {
  dot.addEventListener('click', () => applyTrackTheme(dot.dataset.track));
});

titleScreen.addEventListener('pointerdown', (e) => {
  suppressTitleClick = false;
  if (gameState !== 'TITLE') return;
  if (e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0)) {
    if (titleGesture) cancelTitleGesture();
    return;
  }
  suppressTitleClick = false;
  titleGesture = { id: e.pointerId, x: e.clientX, y: e.clientY, vertical: false };
});

window.addEventListener('pointermove', (e) => {
  if (!titleGesture || e.pointerId !== titleGesture.id) return;
  const dx = e.clientX - titleGesture.x;
  const dy = e.clientY - titleGesture.y;
  if (!titleDragging) {
    if (Math.hypot(dx, dy) < 10) return;
    if (Math.abs(dy) >= Math.abs(dx)) {
      titleGesture.vertical = true;
      return;
    }
    titleGesture.vertical = false;
    titleDragging = true;
  }
  if (e.cancelable) e.preventDefault();
  const direction = dx < 0 ? 1 : -1;
  titleDragDirection = direction;
  const other = titleNeighbor(renderedTitleTrack, direction);
  const pct = Math.max(-100, Math.min(100, dx / (titleScreen.clientWidth || 1) * 100));
  clearTimeout(titlePageTimer);
  titlePageTimer = null;
  for (const id of Object.keys(titlePages)) {
    if (id !== renderedTitleTrack && id !== other) titlePages[id].style.visibility = 'hidden';
  }
  placeTitlePage(renderedTitleTrack, pct);
  placeTitlePage(other, pct + direction * 100);
});

function cancelTitleGesture() {
  if (titleDragging) snapTitleBack(true);
  titleGesture = null;
  titleDragging = false;
  titleDragDirection = 0;
}

window.addEventListener('pointerup', (e) => {
  if (!titleGesture || e.pointerId !== titleGesture.id) return;
  const dx = e.clientX - titleGesture.x;
  const dy = e.clientY - titleGesture.y;
  const isSwipe = gameState === 'TITLE' && Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy);
  if (isSwipe) {
    suppressTitleClick = true;
    const direction = dx < 0 ? 1 : -1;
    if (!titleDragging || titleDragDirection !== direction) {
      titleDragging = true;
      titleDragDirection = direction;
      const pct = Math.max(-100, Math.min(100, dx / (titleScreen.clientWidth || 1) * 100));
      placeTitlePage(renderedTitleTrack, pct);
      placeTitlePage(titleNeighbor(renderedTitleTrack, direction), pct + direction * 100);
    }
    applyDirectionalTrack(titleNeighbor(activeTrackId, direction), direction);
    sound.unlockAndStartMusic();
    titleGesture = null;
    titleDragging = false;
    titleDragDirection = 0;
  } else {
    // A drag that began on a control must not activate that control.
    if (titleDragging) suppressTitleClick = true;
    cancelTitleGesture();
  }
});
window.addEventListener('pointercancel', (e) => {
  if (titleGesture && e.pointerId === titleGesture.id) {
    if (titleDragging) suppressTitleClick = true;
    cancelTitleGesture();
  }
});
window.addEventListener('click', (e) => {
  if (suppressTitleClick && e.detail !== 0 && e.target instanceof Node && titleScreen.contains(e.target)) {
    e.preventDefault();
    e.stopImmediatePropagation();
    suppressTitleClick = false;
  }
}, true);
titleScreen.addEventListener('dragstart', (e) => e.preventDefault());

function returnToTitle() {
  gameState = 'TITLE';
  resetGrid();
  // Give everyone cruising speed for the live title attract mode
  racers.forEach((r) => { r.speed = 32; });
  titleScreen.classList.remove('hidden');
  hudEl.classList.add('hidden');
  pauseOverlay.classList.add('hidden');
  finishOverlay.classList.add('hidden');
  countdownOverlay.classList.add('hidden');
  loadBestTimeUI();
}

function pauseRace() {
  if (gameState !== 'RACING') return;
  gameState = 'PAUSED';
  sound.setDrifting(false);
  pauseOverlay.classList.remove('hidden');
  sound.updateEngine(0, false, false);
}

function resumeRace() {
  if (gameState !== 'PAUSED') return;
  gameState = 'RACING';
  pauseOverlay.classList.add('hidden');
}

function finishRace() {
  if (gameState === 'FINISHED') return;
  gameState = 'FINISHED';
  player.finished = true;
  if (!player.finishTime) player.finishTime = raceTime;

  const standings = getStandings();
  const rank = standings.findIndex((r) => r.isPlayer) + 1;

  // Save best time
  const prevBest = Number(localStorage.getItem(TRACK_META[activeTrackId].bestKey));
  let bestRec = player.finishTime;
  if (Number.isFinite(prevBest) && prevBest > 0 && prevBest < bestRec) {
    bestRec = prevBest;
  } else {
    localStorage.setItem(TRACK_META[activeTrackId].bestKey, String(player.finishTime));
  }

  finishTrophy.textContent = rank === 1 ? '🏆' : rank <= 3 ? '🥈' : '🏁';
  finishPlace.textContent = `${rank}${ordinalSuffix(rank)} PLACE!`;
  finishSub.textContent = rank === 1
    ? 'Midnight Coastal Champion!'
    : rank <= 3
    ? 'Podium finish on the wet coast!'
    : 'Solid midnight run — chase the podium!';

  statTotalTime.textContent = formatTime(player.finishTime);
  statBestLap.textContent = formatTime(Number.isFinite(player.bestLap) ? player.bestLap : player.finishTime / TOTAL_LAPS);
  statRecord.textContent = formatTime(bestRec);

  finishStandings.innerHTML = standings.map((r, i) => {
    const gap = r.isPlayer
      ? formatTime(player.finishTime)
      : r.finished
      ? formatTime(r.finishTime)
      : (() => {
          if (r.finished) {
            const d = r.finishTime - player.finishTime;
            return (d >= 0 ? '+' : '-') + Math.abs(d).toFixed(1) + 's';
          }
          const behind = Math.max(0, player.totalS - r.totalS);
          const spd = Math.max(30, r.speed || 45);
          return '+' + Math.max(0.1, behind / spd).toFixed(1) + 's';
        })();
    return `<div class="standing-row ${r.isPlayer ? 'is-player' : ''}">
      <span>${i + 1}. ${r.spec.name}</span>
      <span>${gap}</span>
    </div>`;
  }).join('');

  hudEl.classList.add('hidden');
  finishOverlay.classList.remove('hidden');
  sound.updateEngine(0.15, false, false);
  sound.setDrifting(false);
  sound.playFinishFanfare(rank <= 3);
}

function getStandings() {
  return [...racers].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalS - a.totalS;
  });
}


// ===== World-space helpers for the player car =====
let playerInputSteer = 0;
let testAnalogSteer = null;
let testBoostHold = false; // test-only // test-only analog input (never set by the game)

function placePlayerOnTrack() {
  player.worldDriven = true;
  const f = track.sampleAtS(player.s);
  player.x = f.pos.x + f.right.x * player.lane;
  player.z = f.pos.z + f.right.z * player.lane;
  player.y = f.pos.y;
  player.yaw = Math.atan2(-f.tangent.x, -f.tangent.z);
  player.vx = f.tangent.x * player.speed;
  player.vz = f.tangent.z * player.speed;
  player.slipAngle = 0;
  player.scrapeTimer = 0;
  player.yawRate = 0;
}

function rivalWorldPos(r) {
  const f = track.sampleAtS(r.s);
  return { x: f.pos.x + f.right.x * r.lane, z: f.pos.z + f.right.z * r.lane, right: f.right };
}

// ===== Guardrail sparks =====
const sparkPool = [];
function buildSparks() {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(60 * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({ color: 0xffc25a, size: 0.22, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  sparks = new THREE.Points(geo, mat);
  sparks.frustumCulled = false;
  scene.add(sparks);
  for (let i = 0; i < 60; i++) sparkPool.push({ life: 0, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0 });
}
function spawnSparks(x, y, z) {
  let n = 0;
  for (const sp of sparkPool) {
    if (sp.life > 0) continue;
    sp.life = 0.35 + Math.random() * 0.25;
    sp.x = x; sp.y = y; sp.z = z;
    sp.vx = (Math.random() - 0.5) * 7;
    sp.vy = 2 + Math.random() * 4;
    sp.vz = (Math.random() - 0.5) * 7;
    if (++n >= 14) break;
  }
}
function updateSparks(dt) {
  if (!sparks) return;
  const arr = sparks.geometry.attributes.position.array;
  sparkPool.forEach((sp, i) => {
    if (sp.life > 0) {
      sp.life -= dt;
      sp.vy -= 14 * dt;
      sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.z += sp.vz * dt;
    }
    arr[i * 3] = sp.x; arr[i * 3 + 1] = sp.life > 0 ? sp.y : -100; arr[i * 3 + 2] = sp.z;
  });
  sparks.geometry.attributes.position.needsUpdate = true;
}


// ===== Boost Takedowns =====
let takedownCount = 0;
let takedownToastUntil = -10;
function launchRival(r, ow) {
  const f = track.sampleAtS(r.s);
  // Throw outward toward the nearest road edge (or the side the hit came from)
  let side = Math.sign(r.lane);
  if (side === 0) side = Math.sign((ow.x - player.x) * f.right.x + (ow.z - player.z) * f.right.z) || 1;
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  r.wreck = {
    t: 0,
    x: ow.x, y: f.pos.y, z: ow.z,
    vx: f.right.x * side * 11 + fx * player.speed * 0.92,
    vz: f.right.z * side * 11 + fz * player.speed * 0.92,
    vy: 12.5,
    yaw: Math.atan2(-f.tangent.x, -f.tangent.z),
    pitch: 0, roll: 0,
    spinYaw: side * 5.5, spinPitch: 3.2, spinRoll: -side * 6.0,
    respawn: null,
  };
  r.isBoosting = false;
  takedownCount++;
  takedownToastUntil = raceTime + 1.3;
  // Player keeps momentum: no bounce-back, only a tiny scrub
  player.vx *= 0.98; player.vz *= 0.98;
  player.speed = Math.hypot(player.vx, player.vz);
  const before = player.boost;
  player.boost = Math.min(1, player.boost + 0.38);
  screenShake = 0.32;
  spawnSparks(ow.x, f.pos.y + 0.6, ow.z);
  spawnSparks(ow.x, f.pos.y + 1.0, ow.z);
  sound.playTakedown();
  showCallout('TAKEDOWN! +BOOST');
  calloutTimer = 1.2;
  lastTakedown = { rival: r.spec.name, boostBefore: +before.toFixed(3), boostAfter: +player.boost.toFixed(3) };
}
let lastTakedown = null;

function updateWreck(r, dt) {
  const w = r.wreck;
  w.t += dt;
  if (w.t < 1.9) {
    // ballistic flight + tumble
    w.vy -= 16 * dt;
    w.x += w.vx * dt; w.y += w.vy * dt; w.z += w.vz * dt;
    w.vx *= Math.exp(-0.25 * dt); w.vz *= Math.exp(-0.25 * dt);
    w.yaw += w.spinYaw * dt;
    w.pitch += w.spinPitch * dt;
    w.roll += w.spinRoll * dt;
    if (w.y < -3.5) { w.y = -3.5; w.vy = 0; }
    if (Math.random() < 0.35) spawnSparks(w.x, w.y + 0.4, w.z);
  } else {
    // Respawn behind the action: drop smoothly back onto the road behind the player
    if (!w.respawn) {
      let backS = player.s - 26;
      const f = track.sampleAtS(backS);
      const lane = r.spec.preferredLane * 0.6;
      w.respawn = { x: f.pos.x + f.right.x * lane, y: f.pos.y, z: f.pos.z + f.right.z * lane, s: ((backS % track.length) + track.length) % track.length, lane,
        yaw: Math.atan2(-f.tangent.x, -f.tangent.z) };
      w.dropFrom = w.y;
    }
    const k = Math.min(1, (w.t - 1.9) / 0.6);
    const e = 1 - Math.pow(1 - k, 3);
    w.x = w.respawn.x; w.z = w.respawn.z;
    w.y = w.respawn.y + (1 - e) * 6.0;
    // unwind tumble back to upright
    w.pitch *= Math.exp(-8 * dt); w.roll *= Math.exp(-8 * dt);
    w.yaw = w.respawn.yaw;
    if (k >= 1) {
      r.s = w.respawn.s;
      r.lane = w.respawn.lane;
      r.totalS = player.totalS - 26;
      r.speed = Math.max(20, player.speed * 0.9);
      r.finished = false;
      r.wreck = null;
      r.root.rotation.set(0, 0, 0);
    }
  }
}

// ===== PHYSICS & AI STEP =====
function updatePhysics(dt) {
  smoothTilt(dt);
  if (gameState === 'TITLE') {
    // Live attract mode: all 6 mice cruise smoothly together down the rainy highway
    for (const r of racers) {
      const targetSpd = 24.6;
      r.speed += (targetSpd - r.speed) * Math.min(1, dt * 3);
      r.s = (r.s + r.speed * dt) % track.length;
      r.totalS += r.speed * dt;
      const sway = Math.sin(performance.now() * 0.0007 + r.aiPhase) * 0.7;
      const targetLane = r.spec.preferredLane + sway;
      r.steer = Math.max(-0.5, Math.min(0.5, (targetLane - r.lane) * 0.45));
      r.lane += (targetLane - r.lane) * Math.min(1, dt * 2.2);
    }
    placePlayerOnTrack();
    return;
  }

  if (gameState === 'COUNTDOWN') {
    countdownTimer -= dt;
    const secLeft = Math.ceil(countdownTimer);
    if (secLeft < lastCountdownInt && secLeft >= 1) {
      lastCountdownInt = secLeft;
      countdownText.textContent = String(secLeft);
      countdownText.style.animation = 'none';
      void countdownText.offsetWidth;
      countdownText.style.animation = '';
      sound.playCountdown(false);
    }
    if (countdownTimer <= 0) {
      countdownText.textContent = 'GO!';
      sound.playCountdown(true);
      gameState = 'RACING';
      racers.forEach((r) => { r.lapStartTime = 0; });
      recenterTilt(); // neutral tilt = however the phone is held at GO
      window.setTimeout(() => {
        countdownOverlay.classList.add('hidden');
      }, 650);
    }
    sound.updateEngine(0.22, false, true);
    return;
  }

  if (gameState !== 'RACING') return;

  raceTime += dt;

  // ===== Player input =====
  // Keyboard wins when pressed; otherwise tilt (when ON) or the touch steer pad (when tilt OFF).
  let rawSteer = 0;
  if (keys.left || keys.right) {
    rawSteer = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  } else if (testAnalogSteer !== null) {
    rawSteer = testAnalogSteer;
  } else if (tiltEnabled) {
    rawSteer = tiltSteer;
  } else if (touchSteerActive) {
    rawSteer = touchSteer;
  }
  rawSteer = Math.max(-1, Math.min(1, rawSteer));
  playerInputSteer = rawSteer;

  const wantDrift = keys.drift || touchDrift;
  const wantBoost = keys.boost || touchBoost || testBoostHold;

  // ===== Real world-space car physics (NO rails, NO auto-steer, NO auto-centering) =====
  // Heading yaw is ONLY changed by the player's steering (or by sliding while drifting).
  player.isDrifting = wantDrift && player.speed > 14;
  const wasBoosting = player.isBoosting;
  if (wantBoost && player.boost > (wasBoosting ? 0.02 : 0.14)) {
    player.isBoosting = true;
    player.boost = Math.max(0, player.boost - dt * 0.40);
    if (!wasBoosting) sound.playBoostStart();
  } else {
    player.isBoosting = false;
    const recharge = 0.05 + (player.isDrifting && Math.abs(rawSteer) > 0.15 ? 0.20 : 0);
    player.boost = Math.min(1, player.boost + dt * recharge);
  }
  sound.setDrifting(player.isDrifting && Math.abs(player.slipAngle) > 0.05);

  // Smooth steering-wheel response
  player.steer += (rawSteer - player.steer) * Math.min(1, dt * 9);

  // Car axes from the ACTUAL heading. Front faces (-sin yaw, -cos yaw); +yaw turns left.
  let fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  let rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
  let vF = player.vx * fx + player.vz * fz;   // forward speed
  let vL = player.vx * rx + player.vz * rz;   // lateral (slip) speed, + = sliding right

  // Auto-accelerate along the car's own heading
  const topSpeed = player.isBoosting ? 57.4 : (player.isDrifting ? 40.2 : 43.5); // v3: ~18% slower
  const accel = player.isBoosting ? 40.0 : 20.0;
  if (vF < topSpeed) vF = Math.min(topSpeed, vF + accel * dt);
  else vF = Math.max(topSpeed, vF - 20.0 * dt);
  if (player.scrapeTimer > 0) {
    player.scrapeTimer -= dt;
    vF = Math.max(18, vF - 16 * dt);
  }

  // Bicycle model: yaw rate = v / wheelbase * tan(steer angle). Zero steer => zero yaw change.
  const wheelbase = 2.6;
  // Full lock gives a max yaw rate of ~1.0 rad/s (drift ~1.25), so corners are steered, not spun.
  const maxYaw = player.isDrifting ? 1.03 : 0.82; // v3: ~18% gentler turn rate
  const maxSteerAngle = Math.min(0.52, Math.atan((wheelbase * maxYaw) / Math.max(8, Math.abs(vF))));
  const steerAngle = player.steer * maxSteerAngle;
  let yawRate = -(Math.max(0, vF) / wheelbase) * Math.tan(steerAngle);
  if (player.isDrifting) yawRate *= 1.22;
  // While drifting, the slide itself rotates the car a little into the slide (arcade drift feel)
  if (player.isDrifting && Math.abs(vF) > 5) {
    const slip = Math.atan2(vL, Math.max(1, vF));
    yawRate += slip * 1.4;
  }
  player.yaw += yawRate * dt;
  player.yawRate = yawRate;

  // Lateral grip: strong normally (velocity follows heading), loose while drifting (rear kicks out)
  const grip = player.isDrifting ? 2.1 : 11.0;
  vL *= Math.exp(-grip * dt);

  // Rebuild world velocity using the NEW heading
  fx = -Math.sin(player.yaw); fz = -Math.cos(player.yaw);
  rx = Math.cos(player.yaw); rz = -Math.sin(player.yaw);
  player.vx = fx * vF + rx * vL;
  player.vz = fz * vF + rz * vL;
  player.x += player.vx * dt;
  player.z += player.vz * dt;
  player.speed = Math.hypot(player.vx, player.vz);
  player.slipAngle = Math.atan2(vL, Math.max(1, vF));

  // ===== Track projection: ONLY for progress, laps, position & guardrail limits =====
  const prevTotalS = player.totalS;
  let proj = track.project(player.x, player.z, player.s);

  // Guardrails: push back inside, remove outward velocity, keep heading untouched (no auto-steer!)
  if (Math.abs(proj.lane) > LANE_LIMIT) {
    const sign = Math.sign(proj.lane);
    const overflow = Math.abs(proj.lane) - LANE_LIMIT;
    player.x -= proj.right.x * sign * overflow;
    player.z -= proj.right.z * sign * overflow;
    const ox = proj.right.x * sign, oz = proj.right.z * sign;
    const vOut = player.vx * ox + player.vz * oz;
    if (vOut > 0) {
      // cancel outward motion + a little bounce; tangential motion along the rail remains
      player.vx -= ox * vOut * 1.15;
      player.vz -= oz * vOut * 1.15;
      const impact = vOut;
      player.speed = Math.hypot(player.vx, player.vz);
      player.scrapeTimer = 0.25;
      if (player.bumpCooldown <= 0 && impact > 2.0) {
        sound.playBump(Math.min(1, 0.45 + impact / 18));
        screenShake = Math.min(0.4, 0.15 + impact / 60);
        spawnSparks(player.x + ox * 1.0, player.y + 0.4, player.z + oz * 1.0);
        player.bumpCooldown = 0.35;
      }
    }
    proj = track.project(player.x, player.z, player.s);
  }
  if (player.bumpCooldown > 0) player.bumpCooldown -= dt;
  if (player.overtakeCooldown > 0) player.overtakeCooldown -= dt;

  let ds = proj.s - player.s;
  if (ds > track.length * 0.5) ds -= track.length;
  if (ds < -track.length * 0.5) ds += track.length;
  player.s = proj.s;
  player.lane = proj.lane;
  player.totalS += ds;
  player.y = proj.y;

  // Check lap completion
  const prevLapNum = Math.floor(prevTotalS / track.length) + 1;
  const newLapNum = Math.floor(player.totalS / track.length) + 1;
  if (newLapNum > prevLapNum && ds > 0) {
    const lapDur = raceTime - player.lapStartTime;
    if (lapDur > 5 && lapDur < player.bestLap) player.bestLap = lapDur;
    player.lapStartTime = raceTime;
    if (newLapNum > TOTAL_LAPS) {
      finishRace();
      return;
    } else {
      player.lap = newLapNum;
      sound.playLapChime();
      showCallout(newLapNum === TOTAL_LAPS ? 'FINAL LAP!' : ('LAP ' + newLapNum + ' / ' + TOTAL_LAPS));
    }
  }

  // Rival AI mice
  for (const r of racers) {
    if (r.isPlayer) continue;
    if (r.wreck) { updateWreck(r, dt); continue; }
    if (r.bumpCooldown > 0) r.bumpCooldown -= dt;

    // Gentle rubber-banding keeps the pack thrilling & competitive without feeling fake
    const gap = player.totalS - r.totalS;
    const rubber = Math.max(-4.5, Math.min(6.5, gap * 0.085));
    const wave = Math.sin(raceTime * 0.65 + r.aiPhase) * 2.2;
    const targetSpeed = ((49.5 * r.spec.skill) + rubber + wave) * 0.82; // v3: same ~18% trim as player

    r.speed += (targetSpeed - r.speed) * Math.min(1, dt * 2.6);
    r.isBoosting = rubber > 3.5 && Math.sin(raceTime * 1.1 + r.aiPhase) > 0.35;

    r.aiLaneTimer -= dt;
    if (r.aiLaneTimer <= 0) {
      r.aiLaneTimer = 1.6 + Math.random() * 2.4;
      r.aiLaneTarget = Math.max(-LANE_LIMIT + 1.1, Math.min(LANE_LIMIT - 1.1, (Math.random() - 0.5) * (LANE_LIMIT * 1.65)));
    }
    const laneDiff = r.aiLaneTarget - r.lane;
    r.steer = Math.max(-0.8, Math.min(0.8, laneDiff * 0.35));
    r.lane += Math.max(-5.5, Math.min(5.5, laneDiff * 1.8)) * dt;
    r.lane = Math.max(-LANE_LIMIT + 0.3, Math.min(LANE_LIMIT - 0.3, r.lane));

    r.s = (r.s + r.speed * dt) % track.length;
    r.totalS += r.speed * dt;

    if (!r.finished && r.totalS >= track.length * TOTAL_LAPS) {
      r.finished = true;
      r.finishTime = raceTime;
    }
  }

  // Car-to-car collisions (world-space for the player; fair glancing bumps, never stuck)
  const pw = { x: player.x, z: player.z };
  for (let i = 0; i < racers.length; i++) {
    for (let j = i + 1; j < racers.length; j++) {
      const a = racers[i];
      const b = racers[j];
      if (!a.isPlayer && !b.isPlayer) {
        let ds = a.s - b.s;
        if (ds > track.length * 0.5) ds -= track.length;
        if (ds < -track.length * 0.5) ds += track.length;
        const dl = a.lane - b.lane;
        if (Math.abs(ds) < 3.1 && Math.abs(dl) < 1.85) {
          const pushDir = dl === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dl);
          const overlap = (1.85 - Math.abs(dl)) * 0.5;
          a.lane = Math.max(-LANE_LIMIT, Math.min(LANE_LIMIT, a.lane + pushDir * overlap));
          b.lane = Math.max(-LANE_LIMIT, Math.min(LANE_LIMIT, b.lane - pushDir * overlap));
        }
        continue;
      }
      const other = a.isPlayer ? b : a;
      const ow = rivalWorldPos(other);
      const dx = player.x - ow.x, dz = player.z - ow.z;
      const dist = Math.hypot(dx, dz);
      const minDist = 2.15;
      if (other.wreck) continue;
      if (dist < minDist && dist > 0.0001) {
        const nx = dx / dist, nz = dz / dist;
        // BOOST TAKEDOWN: boosting and hitting the rival from behind/directly launches them off the road
        const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
        const aheadDot = ((-dx) * fx + (-dz) * fz) / dist; // 1 = rival straight ahead of player
        if (player.isBoosting && aheadDot > 0.25) {
          launchRival(other, ow);
          continue;
        }
        const push = (minDist - dist);
        player.x += nx * push * 0.7;
        player.z += nz * push * 0.7;
        // push rival sideways along its track right
        const side = (nx * ow.right.x + nz * ow.right.z);
        other.lane = Math.max(-LANE_LIMIT, Math.min(LANE_LIMIT, other.lane - Math.sign(side || 1) * push * 0.3));
        // glancing bump: damp the velocity component into the other car, keep heading
        const vIn = player.vx * nx + player.vz * nz;
        if (vIn < 0) {
          player.vx -= nx * vIn * 0.6;
          player.vz -= nz * vIn * 0.6;
        }
        player.speed = Math.hypot(player.vx, player.vz);
        if (player.bumpCooldown <= 0) {
          sound.playBump(0.85);
          screenShake = 0.3;
          player.bumpCooldown = 0.38;
          player.vx *= 0.95; player.vz *= 0.95;
        }
      }
    }
  }
  // keep player projection fresh after bumps
  {
    const pr = track.project(player.x, player.z, player.s);
    player.lane = pr.lane;
  }

  // Overtake detection & boost reward
  const standings = getStandings();
  const curRank = standings.findIndex((r) => r.isPlayer) + 1;
  if (curRank < lastPlayerRank && raceTime > 2.0 && player.overtakeCooldown <= 0) {
    player.boost = Math.min(1, player.boost + 0.18);
    player.overtakeCooldown = 1.1;
    sound.playOvertake();
    if (raceTime >= takedownToastUntil) showCallout('OVERTAKE! +BOOST');
  }
  lastPlayerRank = curRank;

  sound.updateEngine(player.speed / 55, player.isBoosting, true);
}

// ===== CAMERA & HUD UPDATE =====
const camPosSmooth = new THREE.Vector3();
const camLookSmooth = new THREE.Vector3();
let camInitialized = false;

let camYaw = 0;
function angleLerp(a, b, k) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

function updateCamera(dt, time) {
  const carPos = new THREE.Vector3(player.x, player.y, player.z);

  let desiredPos, desiredLook;
  if (closeCarMode) {
    const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    const right = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
    desiredPos = carPos.clone()
      .addScaledVector(fwd, -3.15)
      .addScaledVector(right, 0.85)
      .add(new THREE.Vector3(0, 1.32, 0));
    desiredLook = carPos.clone()
      .addScaledVector(fwd, 0.35)
      .add(new THREE.Vector3(0, 0.68, 0));
    camYaw = player.yaw;
  } else if (wideScenicMode) {
    const f = track.sampleAtS(player.s + 30);
    desiredPos = f.pos.clone()
      .addScaledVector(f.tangent, -32)
      .addScaledVector(f.right, -28)
      .add(new THREE.Vector3(0, 15.0, 0));
    desiredLook = f.pos.clone()
      .addScaledVector(f.tangent, 48)
      .addScaledVector(f.right, 8)
      .add(new THREE.Vector3(0, 6.5, 0));
    camYaw = player.yaw;
  } else if (gameState === 'TITLE') {
    const f = track.sampleAtS(player.s);
    // Cinematic low 3/4 rear chase sweep matching the reference shot!
    const sway = Math.sin(time * 0.45) * 1.45;
    desiredPos = carPos.clone()
      .addScaledVector(f.tangent, -5.8)
      .addScaledVector(f.right, sway - 0.6)
      .add(new THREE.Vector3(0, 2.35, 0));
    desiredLook = carPos.clone()
      .addScaledVector(f.tangent, 12.0)
      .add(new THREE.Vector3(0, 1.05, 0));
    camYaw = player.yaw;
  } else {
    // Chase camera follows the car's ACTUAL heading with spring lag,
    // so you feel the car rotate into and out of corners.
    if (!camInitialized) camYaw = player.yaw;
    camYaw = angleLerp(camYaw, player.yaw, 1 - Math.exp(-dt * 4.2));
    const fwd = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    const right = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
    // v3 framing: closer and slightly lower so the mouse and roadster read big, front and center
    const backDist = player.isBoosting ? 4.9 : 4.15;
    desiredPos = carPos.clone()
      .addScaledVector(fwd, -backDist)
      .addScaledVector(right, -player.steer * 0.35)
      .add(new THREE.Vector3(0, 1.95, 0));
    const lookYaw = angleLerp(camYaw, player.yaw, 0.6);
    const lookFwd = new THREE.Vector3(-Math.sin(lookYaw), 0, -Math.cos(lookYaw));
    desiredLook = carPos.clone()
      .addScaledVector(lookFwd, 13.0)
      .add(new THREE.Vector3(0, 1.55, 0));
  }

  if (!camInitialized) {
    camPosSmooth.copy(desiredPos);
    camLookSmooth.copy(desiredLook);
    camInitialized = true;
  } else {
    const k = 1 - Math.exp(-dt * (gameState === 'TITLE' ? 8.5 : 9.0));
    camPosSmooth.lerp(desiredPos, k);
    camLookSmooth.lerp(desiredLook, k);
  }

  camera.position.copy(camPosSmooth);
  if (screenShake > 0.005) {
    camera.position.x += (Math.random() - 0.5) * screenShake;
    camera.position.y += (Math.random() - 0.5) * screenShake * 0.7;
    screenShake *= Math.pow(0.02, dt);
  }
  camera.lookAt(camLookSmooth);

  const targetFov = player.isBoosting ? 66 : (gameState === 'TITLE' ? 52 : 57);
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
    camera.updateProjectionMatrix();
  }

  // Keep directional sun shadow camera tracking player for crisp car & balustrade shadows
  {
    const lightDir = TRACK_META[activeTrackId].isDay ? daySunDirection : nightMoonDirection;
    moonLight.position.copy(carPos).addScaledVector(lightDir, 160);
    moonLight.target.position.copy(carPos);
    moonLight.target.updateMatrixWorld();
  }
  // Move chase fill light & dynamic streetlamp light near the player
  chaseFillLight.position.set(carPos.x + Math.sin(player.yaw) * 3.2, carPos.y + 3.6, carPos.z + Math.cos(player.yaw) * 3.2); //.add(new THREE.Vector3(0, 3.6, 0));

  if (track.lampPositions && track.lampPositions.length > 0) {
    let bestLamp = track.lampPositions[0];
    let bestDistSq = Infinity;
    for (const lp of track.lampPositions) {
      const d = lp.distanceToSquared(carPos);
      if (d < bestDistSq) {
        bestDistSq = d;
        bestLamp = lp;
      }
    }
    dynamicLampLight.position.copy(bestLamp).add(new THREE.Vector3(0, -0.4, 0));
  }
}

function updateHUD(dt) {
  if (titleTiltDot) titleTiltDot.style.left = `${50 + tiltSteer * 40}%`;
  if (gameState !== 'RACING' && gameState !== 'COUNTDOWN') return;

  const standings = getStandings();
  const rank = standings.findIndex((r) => r.isPlayer) + 1;
  hudPos.textContent = String(rank);
  hudPosSuf.textContent = ordinalSuffix(rank);
  hudLap.textContent = String(Math.min(TOTAL_LAPS, player.lap));
  hudTimer.textContent = formatTime(raceTime);
  hudSpeed.textContent = String(Math.round(player.speed * 2.237));

  const boostPct = Math.round(player.boost * 100);
  boostBarFill.style.width = `${boostPct}%`;
  btnBoost.classList.toggle('boosting', player.isBoosting);
  btnBoost.classList.toggle('depleted', player.boost < 0.14 && !player.isBoosting);

  // Steering indicator dot
  steerIndicator.style.left = `${50 + player.steer * 36}%`;

  if (calloutTimer > 0) {
    calloutTimer -= dt;
    if (calloutTimer <= 0) hudCallout.classList.add('hidden');
  }
}

// ===== CONTROLS & UI EVENTS =====
function syncMuteButtons() {
  const txt = sound.muted ? '🔇 Muted' : '🔊 Sound';
  btnTitleMute.textContent = txt;
  btnPauseMute.textContent = txt;
  btnHudMute.textContent = sound.muted ? '🔇' : '🔊';
  btnTitleMute.classList.toggle('active', !sound.muted);
  btnPauseMute.classList.toggle('active', !sound.muted);
}

function syncTiltButtons() {
  const txt = tiltEnabled ? 'Tilt: ON' : 'Tilt: OFF';
  btnTitleTilt.textContent = txt;
  btnPauseTilt.textContent = txt;
  btnTitleTilt.classList.toggle('active', tiltEnabled);
  btnPauseTilt.classList.toggle('active', tiltEnabled);
}

let tiltListening = false;
function listenTilt() {
  if (tiltListening) return;
  tiltListening = true;
  window.addEventListener('deviceorientation', onDeviceOrientation);
}

// Must be called synchronously from a user gesture (START RACE tap) for iOS Safari.
function requestTiltPermissionFromGesture() {
  const DOE = window.DeviceOrientationEvent;
  if (!DOE) return;
  if (typeof DOE.requestPermission === 'function') {
    try {
      const p = DOE.requestPermission();
      if (p && typeof p.then === 'function') {
        p.then((res) => { if (res === 'granted') listenTilt(); }).catch(() => {});
      } else {
        listenTilt();
      }
    } catch { /* ignore */ }
  } else {
    listenTilt();
  }
}

function saveTiltPref() {
  try { localStorage.setItem(TILT_PREF_KEY, tiltEnabled ? '1' : '0'); } catch {}
}

function recenterTilt() {
  tiltBase = tiltRaw;
  tiltSteer = 0;
  tiltTarget = 0;
}


function toggleTilt() {
  sound.unlockAndStartMusic();
  if (!tiltEnabled) {
    requestTiltPermissionFromGesture();
    tiltEnabled = true;
    tiltRecenterPending = true;
  } else {
    tiltEnabled = false;
    tiltSteer = 0;
    tiltTarget = 0;
  }
  saveTiltPref();
  syncTiltButtons();
  syncSteerPadMode();
}

function currentScreenAngle() {
  if (screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
  if (typeof window.orientation === 'number') return window.orientation;
  return 90;
}

function onDeviceOrientation(e) {
  if (e.beta == null && e.gamma == null) return;
  const ang = currentScreenAngle();
  // Project beta through asin(sin(beta)) so tilting right keeps the same sign even if
  // the phone is held slightly past vertical (|beta| > 90 deg, e.g. reclined).
  const betaDeg = Math.asin(Math.sin((e.beta || 0) * Math.PI / 180)) * (180 / Math.PI);
  const gammaDeg = e.gamma || 0;
  let v;
  // Landscape steering-wheel tilt uses beta (W3C & modern iOS Safari):
  //  angle 90  (CCW, portrait top -> screen left):  right edge down => top (+Y) up   => +beta => steer RIGHT (+1)
  //  angle 270 / -90 (CW, portrait top -> screen right): right edge down => top (+Y) down => -beta => steer RIGHT (+1)
  if (ang === 90) v = betaDeg;
  else if (ang === -90 || ang === 270) v = -betaDeg;
  else if (ang === 180) v = -gammaDeg;
  else v = gammaDeg;
  if (tiltAngleSeen !== null && ang !== tiltAngleSeen) tiltRecenterPending = true;
  tiltAngleSeen = ang;
  tiltRaw = v;
  if (tiltBase === null || tiltRecenterPending) {
    tiltBase = v;
    tiltRecenterPending = false;
  }
  let d = v - tiltBase;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  const mag = Math.abs(d);
  if (mag <= TILT_DEADZONE_DEG) { tiltTarget = 0; return; }
  let t = Math.min(1, (mag - TILT_DEADZONE_DEG) / (TILT_FULL_LOCK_DEG - TILT_DEADZONE_DEG));
  t = Math.pow(t, TILT_CURVE_EXP);
  tiltTarget = Math.sign(d) * t;
}

function smoothTilt(dt) {
  tiltSteer += (tiltTarget - tiltSteer) * (1 - Math.exp(-TILT_SMOOTH_RATE * dt));
  if (Math.abs(tiltSteer) < 0.002 && tiltTarget === 0) tiltSteer = 0;
}

function syncSteerPadMode() {
  steerPad.classList.toggle('tilt-mode', tiltEnabled);
  steerPad.setAttribute('aria-label', tiltEnabled ? 'Tilt steering indicator (tap to recenter)' : 'Steering controls');
}

// Touch steering pad (supports both tap/hold left/right AND smooth thumb drag!)
let steerPointerId = null;
function updateSteerFromPointer(clientX) {
  const rect = steerPad.getBoundingClientRect();
  const norm = ((clientX - rect.left) / rect.width) * 2 - 1; // -1..+1
  touchSteer = Math.max(-1, Math.min(1, norm * 1.25));
  steerLeftZone.classList.toggle('pressed', touchSteer < -0.15);
  steerRightZone.classList.toggle('pressed', touchSteer > 0.15);
}

steerPad.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  sound.unlockAndStartMusic();
  if (tiltEnabled) { recenterTilt(); return; }
  steerPointerId = e.pointerId;
  steerPad.setPointerCapture(e.pointerId);
  touchSteerActive = true;
  updateSteerFromPointer(e.clientX);
});
steerPad.addEventListener('pointermove', (e) => {
  if (e.pointerId !== steerPointerId) return;
  e.preventDefault();
  updateSteerFromPointer(e.clientX);
});
function releaseSteer(e) {
  if (e.pointerId !== steerPointerId) return;
  steerPointerId = null;
  touchSteerActive = false;
  touchSteer = 0;
  steerLeftZone.classList.remove('pressed');
  steerRightZone.classList.remove('pressed');
}
steerPad.addEventListener('pointerup', releaseSteer);
steerPad.addEventListener('pointercancel', releaseSteer);

// Boost & Drift touch buttons
function bindHoldButton(el, onChange) {
  let pid = null;
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sound.unlockAndStartMusic();
    pid = e.pointerId;
    el.setPointerCapture(e.pointerId);
    el.classList.add('pressed');
    onChange(true);
  });
  const end = (e) => {
    if (e.pointerId !== pid) return;
    pid = null;
    el.classList.remove('pressed');
    onChange(false);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
bindHoldButton(btnBoost, (v) => { touchBoost = v; });
bindHoldButton(btnDrift, (v) => { touchDrift = v; });

// Keyboard controls
window.addEventListener('keydown', (e) => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = true;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = true;
  if (e.code === 'Space') { e.preventDefault(); keys.boost = true; }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.drift = true;
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (gameState === 'RACING') pauseRace();
    else if (gameState === 'PAUSED') resumeRace();
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
  if (e.code === 'Space') keys.boost = false;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.drift = false;
});

// UI Buttons
function startRaceFromGesture() {
  // iOS Safari: unlock audio synchronously BEFORE any permission request.
  sound.setMusicTrack(activeTrackId);
  sound.unlockAndStartMusic();
  if (tiltEnabled) requestTiltPermissionFromGesture();
  startRace();
}

// First user gesture unlocks audio on iOS (touch and click), synchronously.
function unlockAudioFromGesture() { sound.unlockAndStartMusic(); }
window.addEventListener('touchstart', unlockAudioFromGesture, { passive: true });
window.addEventListener('touchend', unlockAudioFromGesture, { passive: true });
window.addEventListener('pointerdown', unlockAudioFromGesture, { passive: true });
window.addEventListener('pointerup', unlockAudioFromGesture, { passive: true });
window.addEventListener('click', unlockAudioFromGesture);

btnStart.addEventListener('click', startRaceFromGesture);
btnRaceAgain.addEventListener('click', startRaceFromGesture);
btnRestartPause.addEventListener('click', startRaceFromGesture);
btnResume.addEventListener('click', () => { sound.unlockAndStartMusic(); resumeRace(); });
btnQuit.addEventListener('click', returnToTitle);
btnFinishTitle.addEventListener('click', returnToTitle);
btnHudPause.addEventListener('click', pauseRace);

const handleMute = () => { sound.unlockAndStartMusic(); sound.toggleMute(); syncMuteButtons(); };
btnTitleMute.addEventListener('click', handleMute);
btnPauseMute.addEventListener('click', handleMute);
btnHudMute.addEventListener('click', handleMute);

btnTitleTilt.addEventListener('click', toggleTilt);
btnPauseTilt.addEventListener('click', toggleTilt);

btnDismissRotate.addEventListener('click', () => {
  rotateDismissed = true;
  rotateOverlay.classList.add('hidden');
});

function checkOrientation() {
  const isNarrowPortrait = window.innerHeight > window.innerWidth && window.innerWidth < 700;
  if (isNarrowPortrait && !rotateDismissed) {
    rotateOverlay.classList.remove('hidden');
  } else {
    rotateOverlay.classList.add('hidden');
  }
}

function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  checkOrientation();
}
window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', handleResize);

// ===== BOOTSTRAP & MAIN LOOP =====
async function init() {
  const [, comoProps, dayHdri, nightHdri, comoBackdrop, coastBackdrop] = await Promise.all([
    loadCarAssets(),
    loadComoProps(),
    loadHdriEnv(renderer, './assets/hdri/como_day.hdr?v=10').catch(() => null),
    loadHdriEnv(renderer, './assets/hdri/coast_night.hdr?v=10').catch(() => null),
    loadPaintedBackdrop('como').catch((err) => { console.error(err); return null; }),
    loadPaintedBackdrop('coast').catch((err) => { console.error(err); return null; }),
  ]);
  if (dayHdri) { dayEnvTex = dayHdri.envMap; daySkyTex = dayHdri.skyTex; }
  if (nightHdri) { nightEnvTex = nightHdri.envMap; nightSkyTex = nightHdri.skyTex; }
  tracks.coast = new CoastalTrack(scene);
  tracks.como = new LakeComoTrack(comoProps);
  paintedBackdrops.como = comoBackdrop;
  paintedBackdrops.coast = coastBackdrop;
  for (const id of ['como', 'coast']) {
    const t = tracks[id];
    const b = paintedBackdrops[id];
    const water = t.water || t.ocean;
    water.material.uniforms.sunDirection.value.copy(id === 'como' ? daySunDirection : nightMoonDirection);
    if (id === 'como') {
      water.material.uniforms.waterColor.value.setHex(0x07558f);
      water.material.uniforms.sunColor.value.setHex(0xfff8ec);
    } else {
      water.material.uniforms.waterColor.value.setHex(0x0b1438);
      water.material.uniforms.sunColor.value.setHex(0xb0adff);
    }
    if (b) {
      scene.add(b.mesh);
      for (const m of t.farMountains) m.visible = false;
      blendWaterWithBackdrop(water, b);
    }
  }
  scene.add(tracks.como.group);
  track = tracks.como;
  buildRain();
  buildSparks();

  racers = RACER_SPECS.map((spec) => {
    const r = new MouseRacer(spec, 0, spec.preferredLane);
    scene.add(r.root);
    return r;
  });
  player = racers[0];

  applyTrackTheme('como');
  returnToTitle();
  syncMuteButtons();
  syncTiltButtons();
  syncSteerPadMode();
  handleResize();

  // Expose lightweight debug/test handle
  window.__MIDNIGHT_MICE__ = {
    getTiltState: () => ({ tiltEnabled, tiltSteer, tiltTarget, tiltRaw, tiltBase, angle: currentScreenAngle(), playerSteer: player.steer, playerYaw: player.yaw, playerX: player.x, playerZ: player.z }),
    recenterTilt: () => recenterTilt(),
    selectTrack: (id) => applyTrackTheme(id),
    setWideScenic: (on) => { wideScenicMode = !!on; camInitialized = false; },
    setCloseCarShot: (on) => { closeCarMode = !!on; camInitialized = false; },
    getTrackId: () => activeTrackId,
    stepPhysics: (dt = 0.05, n = 1) => { for (let i = 0; i < n; i++) { updatePhysics(dt); track.update(raceTime); for (const r of racers) r.updateVisuals(dt, raceTime, track); updateCamera(dt, raceTime); updateHUD(dt); } },
    getState: () => ({
      gameState,
      fps: Math.round(currentFps),
      raceTime,
      lap: player.lap,
      s: player.s,
      totalS: player.totalS,
      lane: player.lane,
      speed: player.speed,
      boost: player.boost,
      isBoosting: player.isBoosting,
      rank: getStandings().findIndex((r) => r.isPlayer) + 1,
      trackLength: track.length,
      yaw: player.yaw,
      camYaw,
      x: player.x,
      z: player.z,
      lane: player.lane,
      slipAngle: player.slipAngle,
      isDrifting: player.isDrifting,
      steer: player.steer,
      inputSteer: playerInputSteer,
      tiltEnabled,
      tiltSteer,
      tiltTarget,
      tiltRaw,
      tiltBase,
      audio: sound.debugInfo(),
    }),
    startRace,
    recenterTilt,
    setTestSteer: (v) => { testAnalogSteer = v; },
    rivalSpeeds: () => racers.filter((r) => !r.isPlayer).map((r) => ({ name: r.spec.name, speed: +r.speed.toFixed(1), wrecked: !!r.wreck })),
    takedownInfo: () => ({ count: takedownCount, last: lastTakedown, boost: player.boost, callout: hudCallout.classList.contains('hidden') ? null : hudCallout.textContent,
      wrecks: racers.filter((r) => r.wreck).map((r) => ({ name: r.spec.name, t: +r.wreck.t.toFixed(2), x: +r.wreck.x.toFixed(1), y: +r.wreck.y.toFixed(2), z: +r.wreck.z.toFixed(1), roll: +r.wreck.roll.toFixed(2) })) }),
    setupTakedownTest: (boosting = true) => {
      // Test-only: put the nearest rival straight ahead of the player, optionally boosting
      const r = racers.find((q) => !q.isPlayer);
      const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
      const tx = player.x + fx * 4.2, tz = player.z + fz * 4.2;
      const pr = track.project(tx, tz, player.s);
      r.s = pr.s;
      const f = track.sampleAtS(pr.s);
      r.lane = (tx - f.pos.x) * f.right.x + (tz - f.pos.z) * f.right.z;
      r.aiLaneTarget = r.lane; // test-only: hold the line so the boost hit is direct
      r.aiLaneTimer = 6;
      r.totalS = player.totalS + 6;
      r.wreck = null;
      player.boost = 0.5;
      player.isBoosting = boosting;
      if (boosting) testBoostHold = true;
      return { rival: r.spec.name, lane: r.lane };
    },
    clearTestBoost: () => { testBoostHold = false; },
    bendAhead: (dist = 70) => {
      const a = track.sampleAtS(player.s).tangent;
      const b = track.sampleAtS(player.s + dist).tangent;
      const ha = Math.atan2(-a.x, -a.z), hb = Math.atan2(-b.x, -b.z);
      let d = hb - ha;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return d; // negative = track bends right
    },
    autopilotSteer: () => {
      const look = 14 + player.speed * 0.45;
      const tgt = track.sampleAtS(player.s + look);
      const dx = tgt.pos.x - player.x, dz = tgt.pos.z - player.z;
      const desired = Math.atan2(-dx, -dz);
      let d = desired - player.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return Math.max(-1, Math.min(1, -d * 2.2));
    },
    skipCountdown: () => {
      if (gameState === 'COUNTDOWN') countdownTimer = 0.01;
    },
    triggerFinishForTest: () => {
      if (gameState === 'RACING') {
        player.totalS = track.length * TOTAL_LAPS + 1;
        player.bestLap = Math.min(player.bestLap, 25.42);
        raceTime = Math.max(raceTime, 78.34);
        finishRace();
      }
    },
  };

  let lastTime = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    const t = now / 1000;

    frameCount++;
    fpsAcc += dt;
    if (fpsAcc >= 0.5) {
      currentFps = frameCount / fpsAcc;
      frameCount = 0;
      fpsAcc = 0;
      if (!qualityDegraded && gameState === 'RACING' && currentFps > 12 && currentFps < 45) {
        lowFpsStreak += 0.5;
        if (lowFpsStreak >= 2.5) {
          qualityDegraded = true;
          renderer.setPixelRatio(1);
          moonLight.castShadow = false;
        }
      } else {
        lowFpsStreak = 0;
      }
    }

    if (gameState !== 'PAUSED') {
      updatePhysics(dt);
      track.update(t);
      for (const r of racers) {
        r.updateVisuals(dt, t, track);
      }
      updateCamera(dt, t);
      updateRain(dt, player.root.position);
      updateSparks(dt);
      updateHUD(dt);
    }

    camera.updateMatrixWorld();
    updatePaintedBackdrop(paintedBackdrops[activeTrackId], camera);
    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);
}

init().catch((err) => {
  console.error('Failed to initialize Squeaky Roadster:', err);
});

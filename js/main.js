
import * as THREE from 'three';
import { CoastalTrack, HALF_ROAD } from './track.js';
import { RACER_SPECS, loadCarAssets, MouseRacer } from './car.js';
import { SoundEngine } from './audio.js';

const TOTAL_LAPS = 3;
const LANE_LIMIT = HALF_ROAD - 1.35;
const BEST_TIME_KEY = 'midnight_mice_best_race_v1';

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
let tiltEnabled = false;
let tiltSteer = 0;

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

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x071021);
scene.fog = new THREE.FogExp2(0x091529, 0.0046);
scene.environment = createNightEnvTexture(renderer);

const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.3, 1400);

// Lights
const hemiLight = new THREE.HemisphereLight(0x6b95dc, 0x161c2a, 1.35);
scene.add(hemiLight);

const moonLight = new THREE.DirectionalLight(0x9bc4ff, 1.35);
moonLight.position.set(-140, 110, -80);
scene.add(moonLight);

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
  if (!rainSystem) return;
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
  const saved = Number(localStorage.getItem(BEST_TIME_KEY));
  if (Number.isFinite(saved) && saved > 0) {
    titleBestTime.textContent = formatTime(saved);
    titleBestWrap.classList.remove('hidden');
  } else {
    titleBestWrap.classList.add('hidden');
  }
}

function startRace() {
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
  const prevBest = Number(localStorage.getItem(BEST_TIME_KEY));
  let bestRec = player.finishTime;
  if (Number.isFinite(prevBest) && prevBest > 0 && prevBest < bestRec) {
    bestRec = prevBest;
  } else {
    localStorage.setItem(BEST_TIME_KEY, String(player.finishTime));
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
      : `+${Math.max(0.1, (player.totalS - r.totalS) / 48).toFixed(1)}s`;
    return `<div class="standing-row ${r.isPlayer ? 'is-player' : ''}">
      <span>${i + 1}. ${r.spec.name}</span>
      <span>${gap}</span>
    </div>`;
  }).join('');

  hudEl.classList.add('hidden');
  finishOverlay.classList.remove('hidden');
  sound.updateEngine(0.15, false, false);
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

// ===== PHYSICS & AI STEP =====
function updatePhysics(dt) {
  if (gameState === 'TITLE') {
    // Live attract mode: all 6 mice cruise smoothly together down the rainy highway
    for (const r of racers) {
      const targetSpd = 30;
      r.speed += (targetSpd - r.speed) * Math.min(1, dt * 3);
      r.s = (r.s + r.speed * dt) % track.length;
      r.totalS += r.speed * dt;
      const sway = Math.sin(performance.now() * 0.0007 + r.aiPhase) * 0.7;
      const targetLane = r.spec.preferredLane + sway;
      r.steer = Math.max(-0.5, Math.min(0.5, (targetLane - r.lane) * 0.45));
      r.lane += (targetLane - r.lane) * Math.min(1, dt * 2.2);
    }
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
      window.setTimeout(() => {
        countdownOverlay.classList.add('hidden');
      }, 650);
    }
    sound.updateEngine(0.22, false, true);
    return;
  }

  if (gameState !== 'RACING') return;

  raceTime += dt;

  // Compute player input
  let rawSteer = 0;
  if (keys.left) rawSteer -= 1;
  if (keys.right) rawSteer += 1;
  if (touchSteerActive) rawSteer = touchSteer;
  if (tiltEnabled && !touchSteerActive && !keys.left && !keys.right) {
    rawSteer = tiltSteer;
  }
  rawSteer = Math.max(-1, Math.min(1, rawSteer));

  const wantDrift = keys.drift || touchDrift;
  const wantBoost = keys.boost || touchBoost;

  // Player kinematics
  player.isDrifting = wantDrift && player.speed > 20;
  const wasBoosting = player.isBoosting;
  if (wantBoost && player.boost > (wasBoosting ? 0.02 : 0.14)) {
    player.isBoosting = true;
    player.boost = Math.max(0, player.boost - dt * 0.42);
    if (!wasBoosting) sound.playBoostStart();
  } else {
    player.isBoosting = false;
    // Steady clean-driving recharge + faster charge while drifting!
    const recharge = 0.055 + (player.isDrifting && Math.abs(rawSteer) > 0.2 ? 0.16 : 0);
    player.boost = Math.min(1, player.boost + dt * recharge);
  }

  // Smooth steering response
  player.steer += (rawSteer - player.steer) * Math.min(1, dt * 13);
  const lateralPower = player.isDrifting ? 15.8 : 11.4;
  const targetLatVel = player.steer * lateralPower * Math.min(1, player.speed / 22);
  player.latVel += (targetLatVel - player.latVel) * Math.min(1, dt * 9.5);
  player.lane += player.latVel * dt;

  // Top speed & auto-acceleration
  const baseTop = player.isBoosting ? 71.0 : (player.isDrifting ? 48.0 : 53.5);
  const accel = player.isBoosting ? 42.0 : 21.5;
  if (player.speed < baseTop) {
    player.speed = Math.min(baseTop, player.speed + accel * dt);
  } else {
    player.speed = Math.max(baseTop, player.speed - 22.0 * dt);
  }

  // Guardrail clamp with clean bounce
  if (Math.abs(player.lane) > LANE_LIMIT) {
    player.lane = Math.sign(player.lane) * LANE_LIMIT;
    player.latVel = -Math.sign(player.lane) * 3.5;
    player.speed = Math.max(22, player.speed * 0.90);
    if (player.bumpCooldown <= 0) {
      sound.playBump(0.65);
      screenShake = 0.28;
      player.bumpCooldown = 0.35;
    }
  }
  if (player.bumpCooldown > 0) player.bumpCooldown -= dt;
  if (player.overtakeCooldown > 0) player.overtakeCooldown -= dt;

  // Advance player along track
  const prevTotalS = player.totalS;
  player.s = (player.s + player.speed * dt) % track.length;
  player.totalS += player.speed * dt;

  // Check lap completion
  const prevLapNum = Math.floor(prevTotalS / track.length) + 1;
  const newLapNum = Math.floor(player.totalS / track.length) + 1;
  if (newLapNum > prevLapNum) {
    const lapDur = raceTime - player.lapStartTime;
    if (lapDur > 5 && lapDur < player.bestLap) player.bestLap = lapDur;
    player.lapStartTime = raceTime;
    if (newLapNum > TOTAL_LAPS) {
      finishRace();
      return;
    } else {
      player.lap = newLapNum;
      sound.playLapChime();
      showCallout(newLapNum === TOTAL_LAPS ? 'FINAL LAP!' : `LAP ${newLapNum} / ${TOTAL_LAPS}`);
    }
  }

  // Rival AI mice
  for (const r of racers) {
    if (r.isPlayer) continue;
    if (r.bumpCooldown > 0) r.bumpCooldown -= dt;

    // Gentle rubber-banding keeps the pack thrilling & competitive without feeling fake
    const gap = player.totalS - r.totalS;
    const rubber = Math.max(-4.5, Math.min(6.5, gap * 0.085));
    const wave = Math.sin(raceTime * 0.65 + r.aiPhase) * 2.2;
    const targetSpeed = (49.5 * r.spec.skill) + rubber + wave;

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

  // Car-to-car collisions (fair glancing bumps)
  for (let i = 0; i < racers.length; i++) {
    for (let j = i + 1; j < racers.length; j++) {
      const a = racers[i];
      const b = racers[j];
      let ds = a.s - b.s;
      if (ds > track.length * 0.5) ds -= track.length;
      if (ds < -track.length * 0.5) ds += track.length;
      const dl = a.lane - b.lane;

      if (Math.abs(ds) < 3.1 && Math.abs(dl) < 1.85) {
        const pushDir = dl === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dl);
        const overlap = (1.85 - Math.abs(dl)) * 0.55;
        a.lane = Math.max(-LANE_LIMIT, Math.min(LANE_LIMIT, a.lane + pushDir * overlap));
        b.lane = Math.max(-LANE_LIMIT, Math.min(LANE_LIMIT, b.lane - pushDir * overlap));

        if (a.isPlayer || b.isPlayer) {
          if (player.bumpCooldown <= 0) {
            sound.playBump(0.85);
            screenShake = 0.35;
            player.bumpCooldown = 0.38;
            player.speed = Math.max(24, player.speed * 0.93);
          }
        }
      }
    }
  }

  // Overtake detection & boost reward
  const standings = getStandings();
  const curRank = standings.findIndex((r) => r.isPlayer) + 1;
  if (curRank < lastPlayerRank && raceTime > 2.0 && player.overtakeCooldown <= 0) {
    player.boost = Math.min(1, player.boost + 0.18);
    player.overtakeCooldown = 1.1;
    sound.playOvertake();
    showCallout('OVERTAKE! +BOOST');
  }
  lastPlayerRank = curRank;

  sound.updateEngine(player.speed / 55, player.isBoosting, true);
}

// ===== CAMERA & HUD UPDATE =====
const camPosSmooth = new THREE.Vector3();
const camLookSmooth = new THREE.Vector3();
let camInitialized = false;

function updateCamera(dt, time) {
  const f = track.sampleAtS(player.s);
  const carPos = f.pos.clone().addScaledVector(f.right, player.lane);

  let desiredPos, desiredLook;
  if (gameState === 'TITLE') {
    // Cinematic low 3/4 rear chase sweep matching the reference shot!
    const sway = Math.sin(time * 0.45) * 1.45;
    desiredPos = carPos.clone()
      .addScaledVector(f.tangent, -5.8)
      .addScaledVector(f.right, sway - 0.6)
      .add(new THREE.Vector3(0, 2.35, 0));
    desiredLook = carPos.clone()
      .addScaledVector(f.tangent, 12.0)
      .add(new THREE.Vector3(0, 1.05, 0));
  } else {
    // Crisp playable 3/4 chase camera with dynamic FOV & boost pullback
    const backDist = player.isBoosting ? 6.6 : 5.7;
    const height = 2.45;
    desiredPos = carPos.clone()
      .addScaledVector(f.tangent, -backDist)
      .addScaledVector(f.right, -player.steer * 0.65)
      .add(new THREE.Vector3(0, height, 0));
    desiredLook = carPos.clone()
      .addScaledVector(f.tangent, 15.5)
      .addScaledVector(f.right, player.steer * 0.8)
      .add(new THREE.Vector3(0, 1.15, 0));
  }

  if (!camInitialized) {
    camPosSmooth.copy(desiredPos);
    camLookSmooth.copy(desiredLook);
    camInitialized = true;
  } else {
    const k = Math.min(1, dt * 8.5);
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

  // Move chase fill light & dynamic streetlamp light near the player
  chaseFillLight.position.copy(carPos).addScaledVector(f.tangent, -3.2).add(new THREE.Vector3(0, 3.6, 0));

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

async function toggleTilt() {
  sound.init();
  if (!tiltEnabled) {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const perm = await DeviceOrientationEvent.requestPermission();
        if (perm !== 'granted') return;
      } catch {
        return;
      }
    }
    tiltEnabled = true;
  } else {
    tiltEnabled = false;
    tiltSteer = 0;
  }
  syncTiltButtons();
}

window.addEventListener('deviceorientation', (e) => {
  if (!tiltEnabled) return;
  const orient = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  let val = 0;
  if (orient === 90) val = (e.beta || 0) / 26;
  else if (orient === -90 || orient === 270) val = -(e.beta || 0) / 26;
  else val = (e.gamma || 0) / 26;
  tiltSteer = Math.max(-1, Math.min(1, val));
});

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
  sound.init();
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
    sound.init();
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
btnStart.addEventListener('click', startRace);
btnRaceAgain.addEventListener('click', startRace);
btnRestartPause.addEventListener('click', startRace);
btnResume.addEventListener('click', resumeRace);
btnQuit.addEventListener('click', returnToTitle);
btnFinishTitle.addEventListener('click', returnToTitle);
btnHudPause.addEventListener('click', pauseRace);

const handleMute = () => { sound.init(); sound.toggleMute(); syncMuteButtons(); };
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
  await loadCarAssets();
  track = new CoastalTrack(scene);
  buildRain();

  racers = RACER_SPECS.map((spec) => {
    const r = new MouseRacer(spec, 0, spec.preferredLane);
    scene.add(r.root);
    return r;
  });
  player = racers[0];

  returnToTitle();
  syncMuteButtons();
  syncTiltButtons();
  handleResize();

  // Expose lightweight debug/test handle
  window.__MIDNIGHT_MICE__ = {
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
    }),
    startRace,
    skipCountdown: () => {
      if (gameState === 'COUNTDOWN') {
        countdownTimer = 0.01;
      }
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
    }

    if (gameState !== 'PAUSED') {
      updatePhysics(dt);
      track.update(t);
      for (const r of racers) {
        r.updateVisuals(dt, t, track);
      }
      updateCamera(dt, t);
      updateRain(dt, player.root.position);
      updateHUD(dt);
    }

    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);
}

init().catch((err) => {
  console.error('Failed to initialize Midnight Mice:', err);
});

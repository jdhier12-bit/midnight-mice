
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const RACER_SPECS = [
  {
    id: 'player',
    name: 'You (Red)',
    isPlayer: true,
    paint: 0xc41018,
    trim: 0xe6c36a,
    scarf: 0xd91c18,
    fur: 0x6b4426,
    skill: 1.0,
    preferredLane: 0.0,
  },
  {
    id: 'azure',
    name: 'Azure',
    isPlayer: false,
    paint: 0x0d275c,
    trim: 0xdcb04a,
    scarf: 0xeec038,
    fur: 0x734a2b,
    skill: 1.02,
    preferredLane: -3.2,
  },
  {
    id: 'bramble',
    name: 'Bramble',
    isPlayer: false,
    paint: 0x0e4427,
    trim: 0xdcb04a,
    scarf: 0xf0e4c8,
    fur: 0x633e22,
    skill: 0.99,
    preferredLane: 3.1,
  },
  {
    id: 'ivory',
    name: 'Ivory',
    isPlayer: false,
    paint: 0xe2d8c2,
    trim: 0xd4dbe6,
    scarf: 0x1b376e,
    fur: 0x7a5132,
    skill: 0.97,
    preferredLane: -1.4,
  },
  {
    id: 'rusty',
    name: 'Rusty',
    isPlayer: false,
    paint: 0x9a4414,
    trim: 0xdcb04a,
    scarf: 0xc41e18,
    fur: 0x5c3920,
    skill: 0.95,
    preferredLane: 1.8,
  },
  {
    id: 'velvet',
    name: 'Velvet',
    isPlayer: false,
    paint: 0x5c112b,
    trim: 0xdcb04a,
    scarf: 0xcda472,
    fur: 0x6d472c,
    skill: 0.93,
    preferredLane: -4.4,
  },
];

function createRadialGlow(inner, mid) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, inner);
  g.addColorStop(0.35, mid);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const redGlowTex = createRadialGlow('rgba(255,70,40,0.95)', 'rgba(255,20,10,0.38)');
const warmHeadTex = createRadialGlow('rgba(255,236,185,0.55)', 'rgba(255,200,120,0.16)');
const sprayTex = createRadialGlow('rgba(195,220,248,0.58)', 'rgba(130,165,205,0.18)');

let cachedRoadster = null;
let cachedMouse = null;

export async function loadCarAssets() {
  if (cachedRoadster && cachedMouse) return;
  const loader = new GLTFLoader();
  const [roadsterGltf, mouseGltf] = await Promise.all([
    loader.loadAsync('./assets/roadster.glb?v=6'),
    loader.loadAsync('./assets/mouse_driver.glb?v=6'),
  ]);
  cachedRoadster = roadsterGltf.scene;
  cachedMouse = mouseGltf.scene;
}

export class MouseRacer {
  constructor(spec, startS, startLane) {
    this.spec = spec;
    this.isPlayer = spec.isPlayer;

    // Track-space kinematics
    this.worldDriven = false;
    this.wreck = null; // boost takedown flight state (rivals)
    this.x = 0; this.y = 0; this.z = 0; this.yaw = 0;
    this.vx = 0; this.vz = 0;
    this.slipAngle = 0;
    this.s = startS;
    this.totalS = startS;
    this.lane = startLane;        // lateral offset in meters (-left ocean, +right cliff)
    this.latVel = 0;
    this.speed = 0;
    this.steer = 0;
    this.visualRoll = 0;
    this.visualYaw = 0;
    this.wheelSpin = 0;

    // Boost & race state
    this.boost = 0.65;
    this.isBoosting = false;
    this.isDrifting = false;
    this.lap = 1;
    this.finished = false;
    this.finishTime = 0;
    this.lapStartTime = 0;
    this.bestLap = Infinity;
    this.bumpCooldown = 0;
    this.overtakeCooldown = 0;

    // AI personality
    this.aiLaneTarget = spec.preferredLane;
    this.aiLaneTimer = 1.5 + Math.random() * 2.5;
    this.aiPhase = Math.random() * Math.PI * 2;

    this.root = new THREE.Group();
    this.bodyPivot = new THREE.Group();
    this.root.add(this.bodyPivot);

    this.wheels = { fl: null, fr: null, rl: null, rr: null };
    this.scarfData = [];
    this.boostFlames = [];
    this.spraySprites = [];

    this._assembleMeshes();
  }

  _assembleMeshes() {
    const roadster = cachedRoadster.clone(true);
    const mouse = cachedMouse.clone(true);

    // Clone & customize materials per car
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: this.spec.paint,
      metalness: 0.42,
      roughness: 0.13,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.35,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: this.spec.trim,
      metalness: 0.90,
      roughness: 0.20,
    });
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0xff1e10,
      emissive: 0xff220c,
      emissiveIntensity: 2.6,
      roughness: 0.15,
    });
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xfff5d6,
      emissive: 0xffe4a0,
      emissiveIntensity: 2.2,
      roughness: 0.12,
    });
    const scarfMat = new THREE.MeshStandardMaterial({
      color: this.spec.scarf,
      roughness: 0.65,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const furMat = new THREE.MeshPhysicalMaterial({
      color: this.spec.fur,
      roughness: 0.88,
      metalness: 0.0,
      sheen: 0.72,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color(0xc49468),
    });

    roadster.traverse((child) => {
      if (child.name === 'Wheel_FL') this.wheels.fl = child;
      if (child.name === 'Wheel_FR') this.wheels.fr = child;
      if (child.name === 'Wheel_RL') this.wheels.rl = child;
      if (child.name === 'Wheel_RR') this.wheels.rr = child;

      if (child.isMesh && child.material) {
        child.castShadow = true;
        child.receiveShadow = true;
        const mName = child.material.name || '';
        if (mName.startsWith('CarPaint')) child.material = paintMat;
        else if (mName.startsWith('BrassTrim')) child.material = trimMat;
        else if (mName.startsWith('TaillightRed')) child.material = tailMat;
        else if (mName.startsWith('HeadlightWarm')) child.material = headMat;
      }
    });

    mouse.traverse((child) => {
      if (child.isMesh && child.material) {
        const mName = child.material.name || '';
        if (mName.startsWith('ScarfMat')) {
          child.material = scarfMat;
        } else if (mName.startsWith('MouseFur')) {
          child.material = furMat;
        }

        // Capture scarf ribbon vertices for real-time wind flutter animation!
        if (child.name.startsWith('Scarf_Tail')) {
          child.geometry = child.geometry.clone();
          const posAttr = child.geometry.attributes.position;
          const rest = new Float32Array(posAttr.array);
          // Find min/max Z (in glTF Y-up, Blender -Y became +Z, so tail extends along +Z)
          let minZ = Infinity, maxZ = -Infinity;
          for (let i = 0; i < posAttr.count; i++) {
            const z = rest[i * 3 + 2];
            if (z < minZ) minZ = z;
            if (z > maxZ) maxZ = z;
          }
          this.scarfData.push({
            mesh: child,
            rest,
            minZ,
            spanZ: Math.max(0.01, maxZ - minZ),
            phase: child.name.endsWith('A') ? 0 : 1.7,
          });
        }
      }
    });

    this.bodyPivot.add(roadster);
    this.bodyPivot.add(mouse);

    // === GLOWING TAILLIGHT HALOS & WET-ASPHALT RED REFLECTION STREAKS ===
    const tailHaloMat = new THREE.SpriteMaterial({
      map: redGlowTex,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.85,
    });
    [-0.57, 0.57].forEach((x) => {
      const sp = new THREE.Sprite(tailHaloMat);
      sp.position.set(x, 0.55, 1.62);
      sp.scale.set(0.85, 0.85, 1);
      this.bodyPivot.add(sp);
    });

    // Red taillight wet-road reflection pool right behind each car!
    const redPoolGeo = new THREE.PlaneGeometry(2.3, 4.6);
    redPoolGeo.rotateX(-Math.PI / 2);
    const redPoolMat = new THREE.MeshBasicMaterial({
      map: redGlowTex,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.58,
    });
    const redPool = new THREE.Mesh(redPoolGeo, redPoolMat);
    redPool.position.set(0, 0.04, 3.2);
    this.redPool = redPool;
    this.root.add(redPool);

    // Warm headlight wet-road beam pool ahead of each car!
    const headPoolGeo = new THREE.PlaneGeometry(4.2, 11.5);
    headPoolGeo.rotateX(-Math.PI / 2);
    const headPoolMat = new THREE.MeshBasicMaterial({
      map: warmHeadTex,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: this.isPlayer ? 0.65 : 0.42,
    });
    const headPool = new THREE.Mesh(headPoolGeo, headPoolMat);
    headPool.position.set(0, 0.04, -6.8);
    this.headPool = headPool;
    this.root.add(headPool);

    // === TWIN BOOST EXHAUST FLAMES ===
    const flameGeo = new THREE.ConeGeometry(0.11, 1.25, 10);
    flameGeo.rotateX(Math.PI / 2);
    flameGeo.translate(0, 0, 0.62);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0x5be2ff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreGeo = new THREE.ConeGeometry(0.06, 0.85, 8);
    coreGeo.rotateX(Math.PI / 2);
    coreGeo.translate(0, 0, 0.42);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffe89e,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    [-0.44, 0.44].forEach((x) => {
      const fg = new THREE.Group();
      fg.position.set(x, 0.25, 1.66);
      fg.add(new THREE.Mesh(flameGeo, flameMat));
      fg.add(new THREE.Mesh(coreGeo, coreMat));
      fg.visible = false;
      this.bodyPivot.add(fg);
      this.boostFlames.push(fg);
    });

    // === MISTY TIRE WATER SPRAY SPRITES ===
    const sprayMat = new THREE.SpriteMaterial({
      map: sprayTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Sprite(sprayMat.clone());
      const side = i % 2 === 0 ? -0.84 : 0.84;
      sp.userData = { side, phase: (i / 6) * Math.PI * 2 };
      sp.position.set(side, 0.24, 1.35 + (i % 3) * 0.45);
      sp.scale.set(0.65, 0.55, 1);
      this.root.add(sp);
      this.spraySprites.push(sp);
    }
  }

  setDayMode(isDay) {
    if (this.redPool) this.redPool.visible = !isDay;
    if (this.headPool) this.headPool.visible = !isDay;
    for (const sp of this.spraySprites) sp.visible = !isDay;
  }

  updateVisuals(dt, time, track) {
    // Remember: in glTF Y-up, our roadster front faces -Z!
    if (this.worldDriven) {
      // Player: real world-space position + real heading (never snapped to the track spline)
      this.root.position.set(this.x, this.y, this.z);
      this.root.rotation.set(0, this.yaw, 0);
    } else if (this.wreck) {
      // Boost takedown: rival is flying / tumbling off the road (or dropping back in on respawn)
      const w = this.wreck;
      this.root.position.set(w.x, w.y, w.z);
      this.root.rotation.set(w.pitch, w.yaw, w.roll, 'YXZ');
    } else {
      const f = track.sampleAtS(this.s);
      const worldPos = f.pos.clone().addScaledVector(f.right, this.lane);
      this.root.position.copy(worldPos);

      // Rivals follow their racing line along the track tangent (+ slight steering slip yaw)
      const baseYaw = Math.atan2(-f.tangent.x, -f.tangent.z);
      const targetSlip = -this.steer * (this.isDrifting ? 0.24 : 0.10);
      this.visualYaw += (targetSlip - this.visualYaw) * Math.min(1, dt * 10);
      this.root.rotation.set(0, baseYaw + this.visualYaw, 0);
    }

    // Body roll on turns + squat on boost
    const targetRoll = this.steer * (this.isDrifting ? 0.12 : 0.065);
    this.visualRoll += (targetRoll - this.visualRoll) * Math.min(1, dt * 9);
    this.bodyPivot.rotation.z = this.visualRoll;
    const targetPitch = this.isBoosting ? 0.032 : 0.0;
    this.bodyPivot.rotation.x += (targetPitch - this.bodyPivot.rotation.x) * Math.min(1, dt * 8);
    // Subtle alive road suspension bounce
    this.bodyPivot.position.y = Math.sin(time * 18 + this.aiPhase) * 0.012 * Math.min(1, this.speed / 25);

    // Spin all 4 wheels & turn front wheels
    this.wheelSpin -= (this.speed * dt) / 0.335;
    if (this.wheels.fl) {
      this.wheels.fl.rotation.x = this.wheelSpin;
      this.wheels.fl.rotation.y = -this.steer * 0.38;
    }
    if (this.wheels.fr) {
      this.wheels.fr.rotation.x = this.wheelSpin;
      this.wheels.fr.rotation.y = -this.steer * 0.38;
    }
    if (this.wheels.rl) this.wheels.rl.rotation.x = this.wheelSpin;
    if (this.wheels.rr) this.wheels.rr.rotation.x = this.wheelSpin;

    // Animate fluttering scarf ribbons in the slipstream!
    const windSpeed = 8 + this.speed * 0.38 + (this.isBoosting ? 12 : 0);
    const flutterAmp = 0.035 + Math.min(1, this.speed / 55) * 0.095;
    for (const sd of this.scarfData) {
      const posAttr = sd.mesh.geometry.attributes.position;
      const arr = posAttr.array;
      const rest = sd.rest;
      for (let i = 0; i < posAttr.count; i++) {
        const rx = rest[i * 3 + 0];
        const ry = rest[i * 3 + 1];
        const rz = rest[i * 3 + 2];
        const t = Math.max(0, (rz - sd.minZ) / sd.spanZ);
        const w = t * t;
        const wave1 = Math.sin(time * windSpeed - t * 6.5 + sd.phase) * flutterAmp * w;
        const wave2 = Math.cos(time * (windSpeed * 0.65) - t * 4.2 + sd.phase) * (flutterAmp * 0.55) * w;
        // Scarf whips slightly opposite to steering direction
        arr[i * 3 + 0] = rx + wave1 - this.steer * 0.28 * w;
        arr[i * 3 + 1] = ry + wave2;
        arr[i * 3 + 2] = rz;
      }
      posAttr.needsUpdate = true;
    }

    // Boost exhaust flames
    for (const fg of this.boostFlames) {
      fg.visible = this.isBoosting;
      if (this.isBoosting) {
        const flicker = 0.85 + Math.sin(time * 55 + this.aiPhase) * 0.25;
        fg.scale.set(1, 1, flicker);
      }
    }

    // Tire water spray particles
    const sprayAlpha = Math.min(0.85, Math.max(0, Math.min(0.55, (this.speed - 8) / 55)) + (this.isDrifting ? 0.3 : 0));
    for (let i = 0; i < this.spraySprites.length; i++) {
      const sp = this.spraySprites[i];
      const cyc = ((time * (2.6 + this.speed * 0.05) + sp.userData.phase) % 1);
      sp.position.set(
        sp.userData.side + (sp.userData.side > 0 ? 1 : -1) * cyc * 0.35,
        0.18 + cyc * 0.55,
        1.15 + cyc * 1.65
      );
      const sc = 0.45 + cyc * 0.85;
      sp.scale.set(sc, sc * 0.8, 1);
      sp.material.opacity = sprayAlpha * (1 - cyc);
    }
  }
}


import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { loadPbrSet, loadWaterNormals, loadFoliageCard, createRoadDiffuseWithLines, createVolumetricCardGeometry, fbmRidge } from './pbr.js?v=10';

export const ROAD_WIDTH = 16.5;
export const HALF_ROAD = ROAD_WIDTH * 0.5;
export const RAIL_OFFSET = HALF_ROAD + 0.35;

function createAsphaltTextures() {
  const w = 512, h = 512;

  // Diffuse wet dark asphalt
  const cDiff = document.createElement('canvas');
  cDiff.width = w; cDiff.height = h;
  const ctx = cDiff.getContext('2d');

  ctx.fillStyle = '#0b0f18';
  ctx.fillRect(0, 0, w, h);

  // Subtle wet tire track bands
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.00, '#090d15');
  grad.addColorStop(0.18, '#111622');
  grad.addColorStop(0.32, '#0b1019');
  grad.addColorStop(0.50, '#101520');
  grad.addColorStop(0.68, '#0b1019');
  grad.addColorStop(0.82, '#111622');
  grad.addColorStop(1.00, '#090d15');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine asphalt aggregate speckle
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const v = 16 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgba(${v},${v + 3},${v + 9},0.35)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Clean white edge shoulder lines
  ctx.fillStyle = 'rgba(230, 236, 245, 0.55)';
  ctx.fillRect(18, 0, 7, h);
  ctx.fillRect(w - 25, 0, 7, h);

  // Subtle dashed center divider
  ctx.fillStyle = 'rgba(235, 198, 120, 0.42)';
  ctx.fillRect(w * 0.5 - 3, 40, 6, 175);
  ctx.fillRect(w * 0.5 - 3, 295, 6, 175);

  const map = new THREE.CanvasTexture(cDiff);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 95);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  // Roughness map (darker = wetter/shinier)
  const cRough = document.createElement('canvas');
  cRough.width = 256; cRough.height = 256;
  const rctx = cRough.getContext('2d');
  rctx.fillStyle = '#4a4a4a';
  rctx.fillRect(0, 0, 256, 256);

  // Shiny wet puddle streaks running along road
  for (let i = 0; i < 38; i++) {
    const px = Math.random() * 256;
    const py = Math.random() * 256;
    const rx = 8 + Math.random() * 26;
    const ry = 30 + Math.random() * 85;
    const rg = rctx.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
    rg.addColorStop(0, 'rgba(18,18,18,0.85)');
    rg.addColorStop(1, 'rgba(74,74,74,0)');
    rctx.fillStyle = rg;
    rctx.save();
    rctx.translate(px, py);
    rctx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
    rctx.beginPath();
    rctx.arc(0, 0, Math.max(rx, ry), 0, Math.PI * 2);
    rctx.fill();
    rctx.restore();
  }

  const roughnessMap = new THREE.CanvasTexture(cRough);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 95);

  return { map, roughnessMap };
}

function createGlowTexture(innerColor, midColor, outerColor = 'rgba(0,0,0,0)') {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, innerColor);
  g.addColorStop(0.35, midColor);
  g.addColorStop(1, outerColor);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCheckerTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  const sq = 16;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 16; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#f6f2e8' : '#11151f';
      ctx.fillRect(x * sq, y * sq, sq, sq);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class CoastalTrack {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);

    // Clockwise coastal island loop so LEFT (-right) is ALWAYS the open midnight ocean
    // and RIGHT (+right) is ALWAYS the coastal cliffs + amber streetlamps!
    const rawPts = [
      new THREE.Vector3(-195, 0.0,  110),  // Start/Finish oceanfront straight
      new THREE.Vector3(-200, 0.0,  -45),
      new THREE.Vector3(-188, 0.8, -170),  // Sweeping North-West cape
      new THREE.Vector3(-105, 1.8, -238),
      new THREE.Vector3(  25, 2.2, -230),  // High coastal ridge S-bend
      new THREE.Vector3( 115, 1.4, -182),
      new THREE.Vector3( 198, 0.6, -125),  // East bay sweep
      new THREE.Vector3( 218, 0.0,   10),
      new THREE.Vector3( 182, 0.4,  135),  // South-East cliff bend
      new THREE.Vector3(  90, 1.2,  218),
      new THREE.Vector3( -30, 0.8,  232),  // South harbor curve
      new THREE.Vector3(-148, 0.2,  204),  // Entry onto main straight
    ];

    this.curve = new THREE.CatmullRomCurve3(rawPts, true, 'centripetal', 0.5);
    this.length = this.curve.getLength();

    // Pre-sample frames for ultra-fast lookup during physics & AI
    this.frameCount = 720;
    this.frames = [];
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < this.frameCount; i++) {
      const u = i / this.frameCount;
      const pos = this.curve.getPointAt(u);
      const tangent = this.curve.getTangentAt(u).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
      const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();
      this.frames.push({ u, pos, tangent, right, normal });
    }

    this._buildRoad();
    this._buildGuardrails();
    this._buildStreetlamps();
    this._buildCliffsAndTrees();
    this._buildOceanAndBayLights();
    this._buildStartGantry();
  }

  sampleAtS(s) {
    let wrapped = s % this.length;
    if (wrapped < 0) wrapped += this.length;
    const u = wrapped / this.length;
    const fIdx = u * this.frameCount;
    const i0 = Math.floor(fIdx) % this.frameCount;
    const i1 = (i0 + 1) % this.frameCount;
    const alpha = fIdx - Math.floor(fIdx);

    const a = this.frames[i0];
    const b = this.frames[i1];

    const pos = new THREE.Vector3().lerpVectors(a.pos, b.pos, alpha);
    const tangent = new THREE.Vector3().lerpVectors(a.tangent, b.tangent, alpha).normalize();
    const right = new THREE.Vector3().lerpVectors(a.right, b.right, alpha).normalize();
    const normal = new THREE.Vector3().lerpVectors(a.normal, b.normal, alpha).normalize();
    return { u, s: wrapped, pos, tangent, right, normal };
  }

  // Project a world (x, z) onto the track centerline. Used ONLY for lap progress,
  // race position and guardrail limits — never to steer or move the player.
  project(x, z, hintS = null) {
    const n = this.frameCount;
    let best = 0;
    let bestD = Infinity;
    const scan = (i) => {
      const p = this.frames[i].pos;
      const dx = x - p.x, dz = z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    };
    if (hintS != null) {
      const hint = Math.round((hintS / this.length) * n);
      for (let k = -45; k <= 45; k++) scan(((hint + k) % n + n) % n);
      if (bestD > 60 * 60) { bestD = Infinity; for (let i = 0; i < n; i++) scan(i); }
    } else {
      for (let i = 0; i < n; i++) scan(i);
    }
    // Refine against the two segments adjacent to the closest sample
    let bestRes = null;
    for (const off of [-1, 0]) {
      const i0 = ((best + off) % n + n) % n;
      const i1 = (i0 + 1) % n;
      const a = this.frames[i0], b = this.frames[i1];
      const sx = b.pos.x - a.pos.x, sz = b.pos.z - a.pos.z;
      const len2 = sx * sx + sz * sz || 1;
      let t = ((x - a.pos.x) * sx + (z - a.pos.z) * sz) / len2;
      t = Math.max(0, Math.min(1, t));
      const px = a.pos.x + sx * t, pz = a.pos.z + sz * t;
      const d = (x - px) ** 2 + (z - pz) ** 2;
      if (!bestRes || d < bestRes.d) bestRes = { d, i0, i1, t };
    }
    const a = this.frames[bestRes.i0], b = this.frames[bestRes.i1];
    const t = bestRes.t;
    const pos = new THREE.Vector3().lerpVectors(a.pos, b.pos, t);
    const tangent = new THREE.Vector3().lerpVectors(a.tangent, b.tangent, t).normalize();
    const right = new THREE.Vector3().lerpVectors(a.right, b.right, t).normalize();
    const segLen = this.length / n;
    let s = (bestRes.i0 + t) * segLen;
    s = ((s % this.length) + this.length) % this.length;
    const lane = (x - pos.x) * right.x + (z - pos.z) * right.z;
    return { s, lane, pos, tangent, right, y: pos.y };
  }

  _buildRoad() {
    const segs = 360;
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= segs; i++) {
      const u = (i % segs) / segs;
      const f = this.sampleAtS(u * this.length);
      const leftPt = f.pos.clone().addScaledVector(f.right, -HALF_ROAD);
      const rightPt = f.pos.clone().addScaledVector(f.right, HALF_ROAD);

      positions.push(leftPt.x, leftPt.y, leftPt.z);
      positions.push(rightPt.x, rightPt.y, rightPt.z);

      normals.push(f.normal.x, f.normal.y, f.normal.z);
      normals.push(f.normal.x, f.normal.y, f.normal.z);

      const v = i / segs;
      uvs.push(0, v);
      uvs.push(1, v);

      if (i < segs) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const { map, roughnessMap } = createAsphaltTextures();
    const mat = new THREE.MeshPhysicalMaterial({
      map,
      roughnessMap,
      roughness: 0.36,
      metalness: 0.12,
      clearcoat: 0.52,
      clearcoatRoughness: 0.20,
    });

    const roadMesh = new THREE.Mesh(geo, mat);
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    // Coastal shoulder curb / roadbed lip underneath so road never looks paper-thin
    const bedGeo = geo.clone();
    bedGeo.translate(0, -0.35, 0);
    const bedMat = new THREE.MeshStandardMaterial({ color: 0x0b1019, roughness: 0.9 });
    this.group.add(new THREE.Mesh(bedGeo, bedMat));
  }

  _buildGuardrails() {
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x7b8799,
      metalness: 0.72,
      roughness: 0.34,
    });
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x3b4454,
      metalness: 0.55,
      roughness: 0.5,
    });

    const segs = 260;
    const railH = 0.78;
    const railThick = 0.24;

    [-1, 1].forEach((side) => {
      const positions = [];
      const indices = [];
      const offset = side * RAIL_OFFSET;

      for (let i = 0; i <= segs; i++) {
        const u = (i % segs) / segs;
        const f = this.sampleAtS(u * this.length);
        const p = f.pos.clone().addScaledVector(f.right, offset);
        positions.push(p.x, p.y + railH - railThick * 0.5, p.z);
        positions.push(p.x, p.y + railH + railThick * 0.5, p.z);

        if (i < segs) {
          const b = i * 2;
          if (side === -1) {
            indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
          } else {
            indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
          }
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, railMat);
      mesh.material.side = THREE.DoubleSide;
      this.group.add(mesh);
    });

    // Instanced guardrail posts on both sides
    const postCount = 180;
    const postGeo = new THREE.BoxGeometry(0.14, 0.92, 0.14);
    const posts = new THREE.InstancedMesh(postGeo, postMat, postCount * 2);
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let i = 0; i < postCount; i++) {
      const f = this.sampleAtS((i / postCount) * this.length);
      for (const side of [-1, 1]) {
        const p = f.pos.clone().addScaledVector(f.right, side * (RAIL_OFFSET + 0.08));
        dummy.position.set(p.x, p.y + 0.44, p.z);
        dummy.rotation.y = Math.atan2(f.tangent.x, f.tangent.z);
        dummy.updateMatrix();
        posts.setMatrixAt(idx++, dummy.matrix);
      }
    }
    posts.instanceMatrix.needsUpdate = true;
    this.group.add(posts);
  }

  _buildStreetlamps() {
    // Curved warm amber coastal highway streetlamps along the RIGHT (cliff) side!
    const lampCount = 44;
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x262e3c,
      metalness: 0.7,
      roughness: 0.35,
    });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd28a });

    const poleGeo = new THREE.CylinderGeometry(0.09, 0.14, 7.6, 8);
    const armGeo = new THREE.CylinderGeometry(0.06, 0.08, 2.9, 8);
    armGeo.rotateZ(Math.PI * 0.42);
    const headGeo = new THREE.BoxGeometry(0.68, 0.18, 0.34);

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampCount);
    const arms = new THREE.InstancedMesh(armGeo, poleMat, lampCount);
    const heads = new THREE.InstancedMesh(headGeo, bulbMat, lampCount);

    const haloTex = createGlowTexture('rgba(255,218,145,0.95)', 'rgba(255,155,55,0.38)');
    const haloMat = new THREE.SpriteMaterial({
      map: haloTex,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });

    // Warm wet-asphalt reflection pools beneath each lamp
    const poolTex = createGlowTexture('rgba(255,185,95,0.52)', 'rgba(255,130,45,0.18)');
    const poolGeo = new THREE.PlaneGeometry(7.2, 13.5);
    poolGeo.rotateX(-Math.PI / 2);
    const poolMat = new THREE.MeshBasicMaterial({
      map: poolTex,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.72,
    });

    const dummy = new THREE.Object3D();
    this.lampPositions = [];

    for (let i = 0; i < lampCount; i++) {
      const s = ((i + 0.5) / lampCount) * this.length;
      const f = this.sampleAtS(s);
      const base = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + 0.65);
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);

      // Pole
      dummy.position.set(base.x, base.y + 3.8, base.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      // Overhanging arm leaning over right lane
      const armPos = base.clone().addScaledVector(f.right, -1.25);
      dummy.position.set(armPos.x, base.y + 7.5, armPos.z);
      dummy.rotation.set(0, yaw + Math.PI * 0.5, 0);
      dummy.updateMatrix();
      arms.setMatrixAt(i, dummy.matrix);

      // Glowing lamp head
      const headPos = base.clone().addScaledVector(f.right, -2.55);
      headPos.y = base.y + 7.72;
      dummy.position.copy(headPos);
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);

      this.lampPositions.push(headPos.clone());

      // Halo sprite
      const sprite = new THREE.Sprite(haloMat);
      sprite.position.copy(headPos).add(new THREE.Vector3(0, -0.15, 0));
      sprite.scale.set(4.8, 4.8, 1);
      this.group.add(sprite);

      // Warm wet reflection pool on the asphalt
      const poolPos = f.pos.clone().addScaledVector(f.right, HALF_ROAD * 0.42);
      const pool = new THREE.Mesh(poolGeo, poolMat);
      pool.position.set(poolPos.x, poolPos.y + 0.03, poolPos.z);
      pool.rotation.y = yaw;
      this.group.add(pool);
    }

    poles.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    this.group.add(poles, arms, heads);
  }

  _buildCliffsAndTrees() {
    // Rugged dark coastal mountain/cliff skirt rising on the RIGHT (inland) side
    const segs = 140;
    const positions = [];
    const indices = [];

    for (let i = 0; i <= segs; i++) {
      const u = (i % segs) / segs;
      const f = this.sampleAtS(u * this.length);
      const p0 = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + 0.4);
      const p1 = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + 22);
      const p2 = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + 68);

      const ridgeH = 14 + Math.sin(u * Math.PI * 10) * 6 + Math.cos(u * Math.PI * 22) * 3.5;
      const peakH = 38 + Math.sin(u * Math.PI * 6 + 1.1) * 14 + Math.cos(u * Math.PI * 14) * 7;

      positions.push(p0.x, p0.y - 6.0, p0.z);
      positions.push(p1.x, p1.y + ridgeH, p1.z);
      positions.push(p2.x, p2.y + peakH, p2.z);

      if (i < segs) {
        const b = i * 3;
        indices.push(b, b + 3, b + 1, b + 1, b + 3, b + 4);
        indices.push(b + 1, b + 4, b + 2, b + 2, b + 4, b + 5);
      }
    }

    // Add UVs so Poly Haven cliff_rock PBR maps cleanly with zero stretching
    const cliffUvs = [];
    for (let i = 0; i <= segs; i++) {
      const v = (i / segs) * 42;
      cliffUvs.push(0, v, 2.2, v, 5.5, v);
    }
    const cliffGeo = new THREE.BufferGeometry();
    cliffGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    cliffGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cliffUvs, 2));
    cliffGeo.setIndex(indices);
    cliffGeo.computeVertexNormals();

    const rockPbr = loadPbrSet('cliff_rock', [2, 2]);
    const cliffMat = new THREE.MeshStandardMaterial({
      map: rockPbr.map,
      normalMap: rockPbr.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: rockPbr.roughnessMap,
      color: 0x263244,
      roughness: 0.92,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    this.group.add(new THREE.Mesh(cliffGeo, cliffMat));

    // Central island mountain ridge with textured rock
    const domeGeo = new THREE.ConeGeometry(165, 62, 24);
    const domeMat = new THREE.MeshStandardMaterial({
      map: rockPbr.map,
      normalMap: rockPbr.normalMap,
      color: 0x263244,
      roughness: 0.95,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.set(5, 24, 0);
    this.group.add(dome);

    // Realistic non-blobby coastal pine trees using crossed alpha-cutout botanical foliage cards + bark trunks
    const treeCount = 135;
    const barkPbr = loadPbrSet('bark', [1, 2]);
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 3.6, 8);
    trunkGeo.translate(0, 1.8, 0);
    const trunkMat = new THREE.MeshStandardMaterial({
      map: barkPbr.map,
      normalMap: barkPbr.normalMap,
      color: 0x504038,
      roughness: 0.92,
    });
    const cardTex = loadFoliageCard('coast_pine_card');
    const cardGeo = createVolumetricCardGeometry(5.8, 6.6, 1.8, 5, true);
    const cardMat = new THREE.MeshStandardMaterial({
      map: cardTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.88,
      color: 0x8aa89c,
    });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const canopies = new THREE.InstancedMesh(cardGeo, cardMat, treeCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < treeCount; i++) {
      const u = (i / treeCount) + (Math.sin(i * 19.3) * 0.004);
      const f = this.sampleAtS(((u % 1) + 1) % 1 * this.length);
      const dist = RAIL_OFFSET + 8.5 + ((i * 37) % 22);
      const p = f.pos.clone().addScaledVector(f.right, dist);
      const sc = 0.85 + ((i * 17) % 10) * 0.085;
      const baseY = p.y + (dist - RAIL_OFFSET) * 0.34 - 1.6;
      dummy.position.set(p.x, baseY, p.z);
      dummy.scale.set(sc, sc, sc);
      dummy.rotation.set(0, i * 1.37, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      canopies.setMatrixAt(i, dummy.matrix);
    }
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    this.group.add(trunks, canopies);
  }

  _buildOceanAndBayLights() {
    // Realistic Three.js Water for moonlit midnight ocean
    const waterGeo = new THREE.PlaneGeometry(2400, 2400);
    this.ocean = new Water(waterGeo, {
      textureWidth: 256,
      textureHeight: 256,
      waterNormals: loadWaterNormals(),
      sunDirection: new THREE.Vector3(-0.5, 0.35, -0.75).normalize(),
      sunColor: 0x99bbff,
      waterColor: 0x051428,
      distortionScale: 2.2,
      fog: true,
    });
    this.ocean.rotation.x = -Math.PI / 2;
    this.ocean.position.y = -4.2;
    this.group.add(this.ocean);

    // Layered displaced dark coastal mountain range across the bay with atmospheric night haze
    const mSegsA = 120, mSegsR = 5;
    const mPos = [], mCol = [], mIdx = [];
    const cLow = new THREE.Color(0x070f1d), cHigh = new THREE.Color(0x132238);
    const tmpC = new THREE.Color();
    for (let i = 0; i <= mSegsA; i++) {
      const a = (i / mSegsA) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      for (let j = 0; j <= mSegsR; j++) {
        const rf = j / mSegsR;
        const r = 640 + rf * 340;
        const wx = ca * r, wz = sa * r;
        const prof = Math.sin(Math.pow(rf, 0.85) * Math.PI);
        const h = prof * 125 * (0.25 + fbmRidge(wx * 0.0028 + 3.1, wz * 0.0028 - 1.7, 4) * 0.9);
        const y = rf === 0 || rf === 1 ? -12 : Math.max(-8, h - 6);
        mPos.push(wx, y, wz);
        tmpC.copy(cLow).lerp(cHigh, Math.max(0, Math.min(1, y / 110)));
        mCol.push(tmpC.r, tmpC.g, tmpC.b);
      }
      if (i < mSegsA) {
        const row = mSegsR + 1, b = i * row;
        for (let j = 0; j < mSegsR; j++) {
          mIdx.push(b + j, b + j + row, b + j + 1, b + j + 1, b + j + row, b + j + row + 1);
        }
      }
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.Float32BufferAttribute(mPos, 3));
    mGeo.setAttribute('color', new THREE.Float32BufferAttribute(mCol, 3));
    mGeo.setIndex(mIdx);
    mGeo.computeVertexNormals();
    this.farMountains = [new THREE.Mesh(mGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))];
    this.group.add(this.farMountains[0]);

    // Twinkling coastal bay town lights across the dark water!
    const lightCount = 460;
    const pts = new Float32Array(lightCount * 3);
    const cols = new Float32Array(lightCount * 3);
    const palette = [
      new THREE.Color(0xffc96b),
      new THREE.Color(0xffa64d),
      new THREE.Color(0xfff1cf),
      new THREE.Color(0xffdf99),
    ];

    for (let i = 0; i < lightCount; i++) {
      const ang = (i / lightCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.08;
      // Cluster tightly along the shoreline + gently climb distant hillside
      const tier = Math.random();
      const rad = 520 + tier * 240;
      const elev = tier < 0.55 ? (1.0 + Math.random() * 6.5) : (8.0 + Math.random() * 36.0);
      pts[i * 3 + 0] = Math.cos(ang) * rad;
      pts[i * 3 + 1] = elev;
      pts[i * 3 + 2] = Math.sin(ang) * rad;

      const c = palette[i % palette.length];
      cols[i * 3 + 0] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }

    const ptGeo = new THREE.BufferGeometry();
    ptGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    ptGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));

    const dotTex = createGlowTexture('rgba(255,245,215,1)', 'rgba(255,180,85,0.5)');
    const ptMat = new THREE.PointsMaterial({
      size: 7.5,
      map: dotTex,
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.bayLights = new THREE.Points(ptGeo, ptMat);
    this.group.add(this.bayLights);
    this.farMountains.push(this.bayLights);
  }

  _buildStartGantry() {
    const f = this.sampleAtS(0);
    const yaw = Math.atan2(f.tangent.x, f.tangent.z);
    const gantry = new THREE.Group();
    gantry.position.copy(f.pos);
    gantry.rotation.y = yaw;

    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x222a38, metalness: 0.7, roughness: 0.35 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd9a74a, metalness: 0.88, roughness: 0.25 });

    [-1, 1].forEach((side) => {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 8.5, 12), pillarMat);
      pillar.position.set(side * (HALF_ROAD + 1.0), 4.25, 0);
      gantry.add(pillar);

      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 10), brassMat);
      cap.position.set(side * (HALF_ROAD + 1.0), 8.6, 0);
      gantry.add(cap);
    });

    // Overhead checkered banner
    const checkerTex = createCheckerTexture();
    const bannerMat = new THREE.MeshStandardMaterial({
      map: checkerTex,
      emissive: 0xfff0cc,
      emissiveMap: checkerTex,
      emissiveIntensity: 0.45,
      roughness: 0.4,
    });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(ROAD_WIDTH + 2.4, 1.35, 0.55), bannerMat);
    beam.position.set(0, 7.6, 0);
    gantry.add(beam);

    // Brass trim rails on beam
    [-0.72, 0.72].forEach((dy) => {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(ROAD_WIDTH + 2.6, 0.14, 0.65), brassMat);
      trim.position.set(0, 7.6 + dy, 0);
      gantry.add(trim);
    });

    // Subtle checkered start/finish strip on asphalt
    const stripGeo = new THREE.PlaneGeometry(ROAD_WIDTH - 0.6, 2.2);
    stripGeo.rotateX(-Math.PI / 2);
    const stripMat = new THREE.MeshStandardMaterial({
      map: checkerTex,
      roughness: 0.35,
      transparent: true,
      opacity: 0.85,
    });
    const strip = new THREE.Mesh(stripGeo, stripMat);
    strip.position.set(0, 0.04, 0);
    gantry.add(strip);

    this.group.add(gantry);
  }

  update(time) {
    if (this.ocean && this.ocean.material.uniforms && this.ocean.material.uniforms.time) {
      this.ocean.material.uniforms.time.value = time * 0.38;
    }
  }
}

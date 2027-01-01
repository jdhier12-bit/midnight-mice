
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Water } from 'three/addons/objects/Water.js';
import { ROAD_WIDTH, HALF_ROAD, RAIL_OFFSET } from './track.js?v=10';
import { loadPbrSet, loadWaterNormals, loadFoliageCard, createRoadDiffuseWithLines, createVolumetricCardGeometry, fbmRidge, noise2D } from './pbr.js?v=10';

function buildInstancedFromNode(templateNode, matrices, castShadow = false, receiveShadow = false) {
  const group = new THREE.Group();
  if (!templateNode || matrices.length === 0) return group;

  templateNode.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(templateNode.matrixWorld).invert();
  const meshEntries = [];

  templateNode.traverse((child) => {
    if (child.isMesh && child.geometry) {
      const localMat = new THREE.Matrix4().multiplyMatrices(rootInv, child.matrixWorld);
      meshEntries.push({ geometry: child.geometry, material: child.material, localMat });
    }
  });

  const tmp = new THREE.Matrix4();
  for (const entry of meshEntries) {
    const inst = new THREE.InstancedMesh(entry.geometry, entry.material, matrices.length);
    for (let i = 0; i < matrices.length; i++) {
      tmp.multiplyMatrices(matrices[i], entry.localMat);
      inst.setMatrixAt(i, tmp);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;
    inst.frustumCulled = false;
    group.add(inst);
  }
  return group;
}

let cachedComoProps = null;
export async function loadComoProps() {
  if (cachedComoProps) return cachedComoProps;
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync('./assets/como_props.glb?v=10');

  const plasterPbr = loadPbrSet('plaster', [1.5, 1.5]);
  const roofPbr    = loadPbrSet('roof_tiles', [1.8, 1.8]);
  const stonePbr   = loadPbrSet('stone_wall', [1.4, 1.4]);

  gltf.scene.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      const n = m.name || '';
      if (n.startsWith('Villa')) {
        m.normalMap = plasterPbr.normalMap;
        m.normalScale = new THREE.Vector2(0.55, 0.55);
        m.roughnessMap = plasterPbr.roughnessMap;
        m.roughness = 0.85;
      } else if (n.startsWith('Terracotta')) {
        m.map = roofPbr.map;
        m.normalMap = roofPbr.normalMap;
        m.normalScale = new THREE.Vector2(0.95, 0.95);
        m.roughnessMap = roofPbr.roughnessMap;
        m.color.setHex(0xd67452);
        m.roughness = 0.78;
      } else if (n.startsWith('WarmStone') || n.startsWith('StoneTrim')) {
        m.map = stonePbr.map;
        m.normalMap = stonePbr.normalMap;
        m.normalScale = new THREE.Vector2(0.65, 0.65);
        m.roughnessMap = stonePbr.roughnessMap;
        m.color.setHex(n.startsWith('WarmStone') ? 0xe8e0d0 : 0xc7bea8);
        m.roughness = 0.86;
      }
      m.needsUpdate = true;
    }
  });

  const map = {};
  gltf.scene.traverse((obj) => {
    if (obj.name && ['VillaOchre', 'VillaPeach', 'VillaBlush', 'BellTower', 'RivaBoat', 'StoneBalustrade', 'ComoLamp'].includes(obj.name)) {
      map[obj.name] = obj;
    }
  });
  cachedComoProps = map;
  return map;
}

export class LakeComoTrack {
  constructor(props = {}) {
    this.id = 'como';
    this.props = props;
    this.group = new THREE.Group();
    this.lampPositions = [];
    this.boats = [];
    this.water = null;
    this.farMountains = [];

    const rawPts = [
      new THREE.Vector3(-215, 1.5,  145),
      new THREE.Vector3(-228, 1.8,   10),
      new THREE.Vector3(-212, 2.8, -115),
      new THREE.Vector3(-135, 5.2, -210),
      new THREE.Vector3( -20, 6.2, -242),
      new THREE.Vector3( 105, 4.4, -214),
      new THREE.Vector3( 192, 2.2, -135),
      new THREE.Vector3( 224, 1.6,  -15),
      new THREE.Vector3( 196, 2.4,  112),
      new THREE.Vector3( 112, 3.2,  198),
      new THREE.Vector3( -12, 2.2,  228),
      new THREE.Vector3(-138, 1.6,  208),
    ];

    this.curve = new THREE.CatmullRomCurve3(rawPts, true, 'centripetal', 0.5);
    this.length = this.curve.getLength();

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

    this._buildRoadAndPromenade();
    this._buildWallsAndBalustrade();
    this._buildHillsAndMountains();
    this._buildLakeAndBoats();
    this._buildVillagesAndTrees();
    this._buildStartArch();
  }

  sampleAtS(s) {
    let wrapped = s % this.length;
    if (wrapped < 0) wrapped += this.length;
    const u = wrapped / this.length;
    const fIdx = u * this.frameCount;
    const i0 = Math.floor(fIdx) % this.frameCount;
    const i1 = (i0 + 1) % this.frameCount;
    const alpha = fIdx - Math.floor(fIdx);
    const a = this.frames[i0], b = this.frames[i1];
    const pos = new THREE.Vector3().lerpVectors(a.pos, b.pos, alpha);
    const tangent = new THREE.Vector3().lerpVectors(a.tangent, b.tangent, alpha).normalize();
    const right = new THREE.Vector3().lerpVectors(a.right, b.right, alpha).normalize();
    const normal = new THREE.Vector3().lerpVectors(a.normal, b.normal, alpha).normalize();
    return { u, s: wrapped, pos, tangent, right, normal };
  }

  project(x, z, hintS = null) {
    const n = this.frameCount;
    let best = 0, bestD = Infinity;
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
    const normal = new THREE.Vector3().lerpVectors(a.normal, b.normal, t).normalize();
    const s = ((bestRes.i0 + t) / n) * this.length;
    const lane = (x - pos.x) * right.x + (z - pos.z) * right.z;
    return { s, lane, y: pos.y, pos, tangent, right, normal };
  }

  // Exact analytical hillside height at (u, distFromRoadEdge) so villas, terraces, and trees NEVER float!
  _hillElevationAt(u, distFromRail) {
    const f = this.sampleAtS(u * this.length);
    const p = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + distFromRail);
    const t = Math.max(0, distFromRail);
    const baseSlope = 1.35 + t * 0.30 + Math.pow(t / 55, 1.55) * 14.0;
    const n1 = (fbmRidge(p.x * 0.014, p.z * 0.014, 3) - 0.35) * Math.min(1.0, t / 18) * 10.5;
    const n2 = (noise2D(p.x * 0.045, p.z * 0.045) - 0.5) * Math.min(1.0, t / 10) * 2.4;
    return f.pos.y + baseSlope + n1 + n2;
  }

  _buildRoadAndPromenade() {
    const segs = 420;
    const positions = [], uvs = [], indices = [];
    for (let i = 0; i <= segs; i++) {
      const u = (i % segs) / segs;
      const f = this.sampleAtS(u * this.length);
      const leftPt = f.pos.clone().addScaledVector(f.right, -HALF_ROAD);
      const rightPt = f.pos.clone().addScaledVector(f.right, HALF_ROAD);
      positions.push(leftPt.x, leftPt.y, leftPt.z, rightPt.x, rightPt.y, rightPt.z);
      uvs.push(0, i / segs, 1, i / segs);
      if (i < segs) {
        const b = i * 2;
        indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const asphaltPbr = loadPbrSet('asphalt', [1, 90]);
    const roadDiff = createRoadDiffuseWithLines(false);
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadDiff,
      normalMap: asphaltPbr.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: asphaltPbr.roughnessMap,
      roughness: 0.78,
      metalness: 0.04,
    });
    const roadMesh = new THREE.Mesh(geo, roadMat);
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    const pPos = [], pUv = [], pIdx = [];
    for (let i = 0; i <= segs; i++) {
      const u = (i % segs) / segs;
      const f = this.sampleAtS(u * this.length);
      const inner = f.pos.clone().addScaledVector(f.right, -HALF_ROAD);
      const outer = f.pos.clone().addScaledVector(f.right, -(HALF_ROAD + 2.8));
      const base  = f.pos.clone().addScaledVector(f.right, -(HALF_ROAD + 3.4));
      pPos.push(
        inner.x, inner.y + 0.08, inner.z,
        outer.x, outer.y + 0.12, outer.z,
        base.x,  -7.5,           base.z
      );
      const v = (i / segs) * 140;
      pUv.push(0, v, 0.6, v, 2.2, v);
      if (i < segs) {
        const b = i * 3;
        pIdx.push(b, b + 3, b + 1, b + 1, b + 3, b + 4);
        pIdx.push(b + 1, b + 4, b + 2, b + 2, b + 4, b + 5);
      }
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
    pGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pUv, 2));
    pGeo.setIndex(pIdx);
    pGeo.computeVertexNormals();
    const stonePbr = loadPbrSet('stone_wall', [1, 1]);
    const promMat = new THREE.MeshStandardMaterial({
      map: stonePbr.map,
      normalMap: stonePbr.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: stonePbr.roughnessMap,
      color: 0xe8dfd0,
      roughness: 0.86,
    });
    const promMesh = new THREE.Mesh(pGeo, promMat);
    promMesh.receiveShadow = true;
    this.group.add(promMesh);
  }

  _buildWallsAndBalustrade() {
    const balNode = this.props.StoneBalustrade;
    const lampNode = this.props.ComoLamp;
    const balStep = 4.45;
    const balCount = Math.floor(this.length / balStep);
    const balMatrices = [];
    const lampMatrices = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < balCount; i++) {
      const s = (i + 0.5) * (this.length / balCount);
      const f = this.sampleAtS(s);
      const pos = f.pos.clone().addScaledVector(f.right, -(RAIL_OFFSET + 0.3));
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);
      dummy.position.set(pos.x, pos.y + 0.08, pos.z);
      dummy.rotation.set(0, yaw - Math.PI * 0.5, 0);
      dummy.scale.set(1.02, 1.0, 1.0);
      dummy.updateMatrix();
      balMatrices.push(dummy.matrix.clone());

      if (i % 7 === 0) {
        const lPos = f.pos.clone().addScaledVector(f.right, -(RAIL_OFFSET + 1.15));
        dummy.position.set(lPos.x, lPos.y + 0.08, lPos.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        lampMatrices.push(dummy.matrix.clone());
      }
    }

    if (balNode) this.group.add(buildInstancedFromNode(balNode, balMatrices, true, true));
    if (lampNode) this.group.add(buildInstancedFromNode(lampNode, lampMatrices, true, false));

    // RIGHT side: Poly Haven sandstone retaining wall
    const segs = 360;
    const wPos = [], wUv = [], wIdx = [];
    for (let i = 0; i <= segs; i++) {
      const u = (i % segs) / segs;
      const f = this.sampleAtS(u * this.length);
      const bPt  = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + 0.1);
      const tPt  = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + 0.45);
      const back = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + 1.3);
      wPos.push(
        bPt.x,  bPt.y - 0.15, bPt.z,
        tPt.x,  tPt.y + 1.55, tPt.z,
        back.x, back.y + 1.55, back.z
      );
      const v = (i / segs) * 160;
      wUv.push(v, 0, v, 0.55, v, 0.9);
      if (i < segs) {
        const b = i * 3;
        wIdx.push(b, b + 1, b + 3, b + 1, b + 4, b + 3);
        wIdx.push(b + 1, b + 2, b + 4, b + 2, b + 5, b + 4);
      }
    }
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
    wGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wUv, 2));
    wGeo.setIndex(wIdx);
    wGeo.computeVertexNormals();
    const stonePbr = loadPbrSet('stone_wall', [1, 1]);
    const wallMat = new THREE.MeshStandardMaterial({
      map: stonePbr.map,
      normalMap: stonePbr.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: stonePbr.roughnessMap,
      color: 0xdccfb8,
      roughness: 0.88,
    });
    const wallMesh = new THREE.Mesh(wGeo, wallMat);
    wallMesh.receiveShadow = true;
    this.group.add(wallMesh);
  }

  _buildHillsAndMountains() {
    // 1. Richly varied Mediterranean terraced hillside on RIGHT side (rock outcrops, dirt paths, deep forest, sunlit meadow)
    const segs = 200;
    const dists = [0.35, 0.8, 10, 22, 42, 72, 118];
    const cols = dists.length;
    const positions = [], uvs = [], colors = [], indices = [];

    const cDirt   = new THREE.Color(0x9a8c6c);
    const cRock   = new THREE.Color(0x7d7a72);
    const cMeadow = new THREE.Color(0x7e9962);
    const cForest = new THREE.Color(0x466640);

    for (let i = 0; i <= segs; i++) {
      const u = (i % segs) / segs;
      const f = this.sampleAtS(u * this.length);
      for (let j = 0; j < cols; j++) {
        const d = dists[j];
        const pt = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + d);
        const y = j === 0 ? -8.5 : this._hillElevationAt(u, d);
        positions.push(pt.x, y, pt.z);
        // World-space UVs prevent any texture stretching!
        uvs.push(pt.x / 18, pt.z / 18);

        // Organic biome color blending: warm dirt/stone path band near terrace, meadow mid, rocky outcrops & deep forest higher
        const patch = noise2D(pt.x * 0.032, pt.z * 0.032);
        const rockPatch = fbmRidge(pt.x * 0.025 + 4.1, pt.z * 0.025 - 2.3, 3);
        const col = new THREE.Color().copy(cMeadow);
        if (j === 2 && patch > 0.48) {
          col.lerp(cDirt, 0.55); // Sun-baked Italian hillside footpath / terrace dirt
        } else if (rockPatch > 0.58 && j >= 3) {
          col.lerp(cRock, (rockPatch - 0.58) * 1.9); // Exposed limestone outcrops on steeper slopes
        } else if (j >= 4) {
          col.lerp(cForest, Math.min(1, (j - 3) * 0.34 + patch * 0.25));
        }
        colors.push(col.r, col.g, col.b);
      }
      if (i < segs) {
        const b = i * cols;
        for (let k = 0; k < cols - 1; k++) {
          indices.push(b + k, b + k + 1, b + k + cols, b + k + 1, b + k + cols + 1, b + k + cols);
        }
      }
    }
    const hillGeo = new THREE.BufferGeometry();
    hillGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    hillGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    hillGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    hillGeo.setIndex(indices);
    hillGeo.computeVertexNormals();

    const grassPbr = loadPbrSet('hill_grass', [1, 1]);
    const hillMat = new THREE.MeshStandardMaterial({
      map: grassPbr.map,
      normalMap: grassPbr.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: grassPbr.roughnessMap,
      vertexColors: true,
      roughness: 0.92,
      side: THREE.DoubleSide,
    });
    const hillMesh = new THREE.Mesh(hillGeo, hillMat);
    hillMesh.receiveShadow = true;
    this.group.add(hillMesh);

    // Interior wooded peninsula hill
    const centerGeo = new THREE.PlaneGeometry(360, 360, 32, 32);
    centerGeo.rotateX(-Math.PI * 0.5);
    const cPos = centerGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const x = cPos.getX(i), z = cPos.getZ(i);
      const r = Math.hypot(x, z) / 180;
      const elev = Math.max(0, 1 - r * r) * 58 + fbmRidge(x * 0.015, z * 0.015, 3) * 18;
      cPos.setY(i, elev - 8.5);
    }
    centerGeo.computeVertexNormals();
    const centerPbr = loadPbrSet('hill_grass', [12, 12]);
    this.group.add(new THREE.Mesh(centerGeo, new THREE.MeshStandardMaterial({
      map: centerPbr.map, normalMap: centerPbr.normalMap, color: 0x6c885c, roughness: 0.94,
    })));

    // 2. LAYERED REALISTIC ALPINE MOUNTAIN RIDGELINES (3 concentric ranges fading into atmospheric Italian blue!)
    const rockPbr = loadPbrSet('cliff_rock', [1, 1]);
    const buildRidgeLayer = ({ rInner, rOuter, maxH, seed, segsA, segsR, cLow, cMid, cRockCol, cPeakCol, hazeHex, hazeMix }) => {
      const pos = [], uv = [], col = [], idx = [];
      const hazeCol = new THREE.Color(hazeHex);
      const tmp = new THREE.Color();

      for (let i = 0; i <= segsA; i++) {
        const a = (i / segsA) * Math.PI * 2;
        const cosA = Math.cos(a), sinA = Math.sin(a);
        for (let j = 0; j <= segsR; j++) {
          const rf = j / segsR;
          const r = rInner + (rOuter - rInner) * rf;
          const wx = cosA * r, wz = sinA * r;

          // Smooth profile rising from lake shore (rf=0) to jagged Alpine crest (rf=0.68) and dropping behind (rf=1)
          const profile = Math.sin(Math.pow(rf, 0.85) * Math.PI);
          // Multi-octave ridged fBM + erosion gullies
          const nMain  = fbmRidge(wx * 0.0026 + seed, wz * 0.0026 - seed, 4);
          const nGully = fbmRidge(wx * 0.0075 - seed, wz * 0.0075 + seed, 3);
          const ridgeH = profile * maxH * (0.28 + nMain * 0.95) - (1 - nGully) * profile * maxH * 0.16;
          const y = rf === 0 || rf === 1 ? -14 : Math.max(-10, ridgeH - 8);

          pos.push(wx, y, wz);
          // World-space non-stretched UVs!
          uv.push(wx / 70, wz / 70);

          // Elevation + steepness coloring: dark forest low -> lighter meadow/rock mid -> pale limestone/snow crest -> atmospheric blue haze
          const hNorm = Math.max(0, Math.min(1, y / (maxH * 0.88)));
          if (hNorm < 0.35) {
            tmp.copy(cLow).lerp(cMid, hNorm / 0.35);
          } else if (hNorm < 0.72) {
            tmp.copy(cMid).lerp(cRockCol, (hNorm - 0.35) / 0.37);
          } else {
            tmp.copy(cRockCol).lerp(cPeakCol, (hNorm - 0.72) / 0.28);
          }
          // Erosion gully rock streaks
          if (nGully < 0.36 && hNorm > 0.22) tmp.lerp(cRockCol, 0.48);
          // Atmospheric aerial perspective haze
          tmp.lerp(hazeCol, hazeMix);
          col.push(tmp.r, tmp.g, tmp.b);
        }
        if (i < segsA) {
          const row = segsR + 1;
          const b = i * row;
          for (let j = 0; j < segsR; j++) {
            idx.push(b + j, b + j + row, b + j + 1, b + j + 1, b + j + row, b + j + row + 1);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({
        map: hazeMix < 0.55 ? rockPbr.map : null,
        normalMap: hazeMix < 0.4 ? rockPbr.normalMap : null,
        normalScale: new THREE.Vector2(0.85, 0.85),
        vertexColors: true,
        roughness: 0.95,
        side: THREE.DoubleSide,
      });
      const ridge = new THREE.Mesh(g, mat);
      ridge.name = 'distant-procedural-ridge';
      this.group.add(ridge);
      this.farMountains.push(ridge);
    };

    // Layer 1: Near forested Alpine prealps rising directly from Lake Como's far shore
    buildRidgeLayer({
      rInner: 600, rOuter: 860, maxH: 132, seed: 1.4, segsA: 180, segsR: 9,
      cLow: new THREE.Color(0x1f3f26), cMid: new THREE.Color(0x3e5c3a),
      cRockCol: new THREE.Color(0x666c68), cPeakCol: new THREE.Color(0x8f9aa0),
      hazeHex: 0x8eaec9, hazeMix: 0.22,
    });
    // Layer 2: Mid Alpine massif fading cooler atmospheric blue-grey
    buildRidgeLayer({
      rInner: 830, rOuter: 1090, maxH: 195, seed: 7.9, segsA: 180, segsR: 8,
      cLow: new THREE.Color(0x345258), cMid: new THREE.Color(0x52707a),
      cRockCol: new THREE.Color(0x758b9c), cPeakCol: new THREE.Color(0x9fb4c4),
      hazeHex: 0x8faac2, hazeMix: 0.54,
    });
    // Layer 3: High distant Alpine horizon melting smoothly into sky haze
    buildRidgeLayer({
      rInner: 1050, rOuter: 1280, maxH: 245, seed: 15.2, segsA: 200, segsR: 7,
      cLow: new THREE.Color(0x5a7994), cMid: new THREE.Color(0x7390a8),
      cRockCol: new THREE.Color(0x8ba5ba), cPeakCol: new THREE.Color(0xa6bdd0),
      hazeHex: 0x99b3c9, hazeMix: 0.74,
    });
  }

  _buildLakeAndBoats() {
    const waterGeo = new THREE.PlaneGeometry(2600, 2600);
    this.water = new Water(waterGeo, {
      textureWidth: 512,
      textureHeight: 512,
      waterNormals: loadWaterNormals(),
      sunDirection: new THREE.Vector3(0.55, 0.72, 0.35).normalize(),
      sunColor: 0xfff5dc,
      waterColor: 0x0a6cb8,
      distortionScale: 1.9,
      fog: true,
    });
    this.water.rotation.x = -Math.PI * 0.5;
    this.water.position.y = -3.6;
    this.group.add(this.water);

    const boatNode = this.props.RivaBoat;
    if (boatNode) {
      const boatUs = [0.04, 0.14, 0.26, 0.39, 0.52, 0.65, 0.78, 0.91];
      boatUs.forEach((u, idx) => {
        const f = this.sampleAtS(u * this.length);
        const offset = 28 + (idx % 3) * 18;
        const pos = f.pos.clone().addScaledVector(f.right, -(HALF_ROAD + offset));
        const boat = boatNode.clone(true);
        boat.position.set(pos.x, -3.45, pos.z);
        boat.rotation.y = Math.atan2(f.tangent.x, f.tangent.z) + (idx % 2 === 0 ? 0.35 : -0.5);
        boat.scale.setScalar(1.35);
        this.group.add(boat);
        this.boats.push({ mesh: boat, baseY: -3.45, phase: idx * 1.3 });
      });
    }
  }

  _buildVillagesAndTrees() {
    const dummy = new THREE.Object3D();
    const villaOchreMats = [], villaPeachMats = [], villaBlushMats = [], bellMats = [], terraceMats = [];
    const villaSpots = [];

    // 1. CLUSTERED BELIEVABLE LAKESIDE VILLAGES (4 tight Italian villages along the promenade, EVERY building grounded!)
    const villages = [
      { uCenter: 0.10, count: 9, bellOffset:  0.005 },
      { uCenter: 0.37, count: 8, bellOffset: -0.004 },
      { uCenter: 0.63, count: 8, bellOffset:  0.004 },
      { uCenter: 0.85, count: 9, bellOffset: -0.005 },
    ];

    let vIdx = 0;
    for (const v of villages) {
      // Bell tower anchoring the village center on a grounded stone terrace
      const ub = (v.uCenter + v.bellOffset + 1) % 1;
      const fb = this.sampleAtS(ub * this.length);
      const bDist = 11.5;
      const bPos = fb.pos.clone().addScaledVector(fb.right, RAIL_OFFSET + bDist);
      const bY = this._hillElevationAt(ub, bDist) - 0.8; // sunk cleanly into terrain!
      dummy.position.set(bPos.x, bY, bPos.z);
      dummy.rotation.set(0, Math.atan2(-fb.right.x, -fb.right.z), 0);
      dummy.scale.setScalar(1.08);
      dummy.updateMatrix();
      bellMats.push(dummy.matrix.clone());
      villaSpots.push({ x: bPos.x, z: bPos.z });

      // Tightly clustered lakeside village townhouses & villas (row 1 along promenade + row 2 stepped right behind)
      for (let k = 0; k < v.count; k++) {
        const uOff = (k - (v.count - 1) * 0.5) * 0.0115;
        const u = (v.uCenter + uOff + 1) % 1;
        const f = this.sampleAtS(u * this.length);
        const row = k % 2; // 0 = lakeside promenade row, 1 = stepped terrace row directly behind
        const dist = row === 0 ? 7.2 : 15.8;
        const pos = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + dist);
        const groundY = this._hillElevationAt(u, dist);
        const faceYaw = Math.atan2(-f.right.x, -f.right.z) + Math.sin(vIdx * 2.7) * 0.09;
        const sc = 0.88 + (vIdx % 4) * 0.06;

        // Sink base 0.9m below groundY; with 9m stone plinth foundation, ZERO floating is possible!
        dummy.position.set(pos.x, groundY - 0.9, pos.z);
        dummy.rotation.set(0, faceYaw, 0);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();

        villaSpots.push({ x: pos.x, z: pos.z });
        if (vIdx % 3 === 0) villaOchreMats.push(dummy.matrix.clone());
        else if (vIdx % 3 === 1) villaPeachMats.push(dummy.matrix.clone());
        else villaBlushMats.push(dummy.matrix.clone());
        vIdx++;
      }

      // Dry-stone hillside terrace walls stepping up behind each village
      for (let t = -3; t <= 3; t++) {
        const ut = (v.uCenter + t * 0.016 + 1) % 1;
        const ft = this.sampleAtS(ut * this.length);
        const td = 24 + Math.abs(t) * 2.5;
        const tp = ft.pos.clone().addScaledVector(ft.right, RAIL_OFFSET + td);
        const ty = this._hillElevationAt(ut, td) - 0.6;
        dummy.position.set(tp.x, ty, tp.z);
        dummy.rotation.set(0, Math.atan2(ft.tangent.x, ft.tangent.z), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        terraceMats.push(dummy.matrix.clone());
      }
    }

    if (this.props.VillaOchre) this.group.add(buildInstancedFromNode(this.props.VillaOchre, villaOchreMats, true, true));
    if (this.props.VillaPeach) this.group.add(buildInstancedFromNode(this.props.VillaPeach, villaPeachMats, true, true));
    if (this.props.VillaBlush) this.group.add(buildInstancedFromNode(this.props.VillaBlush, villaBlushMats, true, true));
    if (this.props.BellTower)  this.group.add(buildInstancedFromNode(this.props.BellTower, bellMats, true, true));

    // Instanced dry-stone hillside terrace walls
    if (terraceMats.length > 0) {
      const stonePbr = loadPbrSet('stone_wall', [3, 1]);
      const tGeo = new THREE.BoxGeometry(1.4, 3.2, 16.0);
      const tMat = new THREE.MeshStandardMaterial({
        map: stonePbr.map, normalMap: stonePbr.normalMap, color: 0xcabfa8, roughness: 0.90,
      });
      const tInst = new THREE.InstancedMesh(tGeo, tMat, terraceMats.length);
      terraceMats.forEach((m, i) => tInst.setMatrixAt(i, m));
      tInst.instanceMatrix.needsUpdate = true;
      tInst.receiveShadow = true;
      this.group.add(tInst);
    }

    // 2. VOLUMETRIC 5-PLANE + 2-CROWN ITALIAN CYPRESSES (thick 3D botanical silhouette, grounded via _hillElevationAt)
    const barkPbr = loadPbrSet('bark', [1, 2]);
    const barkMat = new THREE.MeshStandardMaterial({
      map: barkPbr.map, normalMap: barkPbr.normalMap, roughnessMap: barkPbr.roughnessMap,
      color: 0x6e523c, roughness: 0.92,
    });

    const cypressCount = 155;
    const cypTrunkGeo = new THREE.CylinderGeometry(0.18, 0.30, 5.2, 7);
    cypTrunkGeo.translate(0, 2.2, 0);
    const cypCardGeo = createVolumetricCardGeometry(4.5, 12.6, 1.0, 5, true);
    const cypCardMat = new THREE.MeshStandardMaterial({
      map: loadFoliageCard('cypress_card'), alphaTest: 0.40, side: THREE.DoubleSide, roughness: 0.84,
    });
    const cypTrunks = new THREE.InstancedMesh(cypTrunkGeo, barkMat, cypressCount);
    const cypCards  = new THREE.InstancedMesh(cypCardGeo, cypCardMat, cypressCount);
    cypCards.castShadow = true;

    const hitsVilla = (x, z) => {
      for (const vs of villaSpots) {
        const dx = x - vs.x, dz = z - vs.z;
        if (dx * dx + dz * dz < 68) return true; // ~8.2m radius clearance
      }
      return false;
    };

    for (let i = 0; i < cypressCount; i++) {
      const u = ((i / cypressCount) + Math.sin(i * 11.7) * 0.004 + 1) % 1;
      const f = this.sampleAtS(u * this.length);
      const band = i % 3;
      let dist = (band === 0 ? 3.8 : band === 1 ? 18.5 : 34.0) + Math.sin(i * 7.3) * 2.5;
      const testPos = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + dist);
      if (hitsVilla(testPos.x, testPos.z)) dist += 13.5;
      const pos = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + dist);
      const y = this._hillElevationAt(u, dist) - 0.5;
      const sc = 0.82 + (Math.sin(i * 5.9) * 0.5 + 0.5) * 0.48;
      dummy.position.set(pos.x, y, pos.z);
      dummy.rotation.set(0, i * 1.73, 0);
      dummy.scale.set(sc * 0.92, sc, sc * 0.92);
      dummy.updateMatrix();
      cypTrunks.setMatrixAt(i, dummy.matrix);
      cypCards.setMatrixAt(i, dummy.matrix);
    }
    cypTrunks.instanceMatrix.needsUpdate = true;
    cypCards.instanceMatrix.needsUpdate = true;
    this.group.add(cypTrunks, cypCards);

    // 3. VOLUMETRIC MEDITERRANEAN UMBRELLA PINES
    const pineCount = 65;
    const pineTrunkGeo = new THREE.CylinderGeometry(0.24, 0.38, 6.0, 8);
    pineTrunkGeo.translate(0, 2.8, 0);
    const pineCardGeo = createVolumetricCardGeometry(8.2, 6.4, 3.6, 5, true);
    const pineCardMat = new THREE.MeshStandardMaterial({
      map: loadFoliageCard('pine_card'), alphaTest: 0.40, side: THREE.DoubleSide, roughness: 0.85,
    });
    const pineTrunks = new THREE.InstancedMesh(pineTrunkGeo, barkMat, pineCount);
    const pineCards  = new THREE.InstancedMesh(pineCardGeo, pineCardMat, pineCount);
    pineCards.castShadow = true;

    for (let i = 0; i < pineCount; i++) {
      const u = ((i + 0.5) / pineCount) % 1;
      const f = this.sampleAtS(u * this.length);
      const dist = 10.5 + (i % 4) * 10.5 + Math.sin(i * 4.1) * 2.5;
      const pos = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + dist);
      const y = this._hillElevationAt(u, dist) - 0.5;
      const sc = 0.85 + (i % 3) * 0.20;
      dummy.position.set(pos.x, y, pos.z);
      dummy.rotation.set(0, i * 2.4, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      pineTrunks.setMatrixAt(i, dummy.matrix);
      pineCards.setMatrixAt(i, dummy.matrix);
    }
    pineTrunks.instanceMatrix.needsUpdate = true;
    pineCards.instanceMatrix.needsUpdate = true;
    this.group.add(pineTrunks, pineCards);

    // 4. MEDITERRANEAN OLIVE TREES & LOW MAQUIS SHRUBS carpeting the hillside!
    const oliveCount = 175;
    const oliveTrunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 2.2, 6);
    oliveTrunkGeo.translate(0, 0.9, 0);
    const oliveCardGeo = createVolumetricCardGeometry(4.6, 3.8, 0.6, 5, true);
    const oliveCardMat = new THREE.MeshStandardMaterial({
      map: loadFoliageCard('olive_card'), alphaTest: 0.40, side: THREE.DoubleSide, roughness: 0.88,
    });
    const oliveTrunks = new THREE.InstancedMesh(oliveTrunkGeo, barkMat, oliveCount);
    const oliveCards  = new THREE.InstancedMesh(oliveCardGeo, oliveCardMat, oliveCount);

    for (let i = 0; i < oliveCount; i++) {
      const u = ((i * 0.6180339) % 1);
      const f = this.sampleAtS(u * this.length);
      const dist = 3.5 + ((i * 29) % 52);
      const pos = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + dist);
      const y = this._hillElevationAt(u, dist) - 0.55;
      const isShrub = i % 2 === 0;
      const sc = isShrub ? (0.55 + (i % 4) * 0.14) : (0.95 + (i % 3) * 0.22);
      dummy.position.set(pos.x, y, pos.z);
      dummy.rotation.set(0, i * 1.9, 0);
      dummy.scale.set(sc * 1.1, sc, sc * 1.1);
      dummy.updateMatrix();
      oliveTrunks.setMatrixAt(i, dummy.matrix);
      oliveCards.setMatrixAt(i, dummy.matrix);
    }
    oliveTrunks.instanceMatrix.needsUpdate = true;
    oliveCards.instanceMatrix.needsUpdate = true;
    this.group.add(oliveTrunks, oliveCards);
  }

  _buildStartArch() {
    const f = this.sampleAtS(4);
    const archGroup = new THREE.Group();
    archGroup.position.copy(f.pos);
    archGroup.rotation.y = Math.atan2(f.tangent.x, f.tangent.z);

    const stonePbr = loadPbrSet('stone_wall', [1, 3]);
    const stoneMat = new THREE.MeshStandardMaterial({
      map: stonePbr.map, normalMap: stonePbr.normalMap, color: 0xede4d3, roughness: 0.82,
    });
    const terraMat = new THREE.MeshStandardMaterial({ color: 0xb84828, roughness: 0.65 });
    const goldMat  = new THREE.MeshStandardMaterial({ color: 0xe6b64c, roughness: 0.35, metalness: 0.7 });

    const pillarGeo = new THREE.BoxGeometry(1.1, 8.6, 1.1);
    const pL = new THREE.Mesh(pillarGeo, stoneMat); pL.position.set(-HALF_ROAD - 1.1, 4.3, 0); pL.castShadow = true;
    const pR = new THREE.Mesh(pillarGeo, stoneMat); pR.position.set( HALF_ROAD + 1.1, 4.3, 0); pR.castShadow = true;
    const capGeo = new THREE.BoxGeometry(1.5, 0.55, 1.5);
    const cL = new THREE.Mesh(capGeo, terraMat); cL.position.set(-HALF_ROAD - 1.1, 8.8, 0);
    const cR = new THREE.Mesh(capGeo, terraMat); cR.position.set( HALF_ROAD + 1.1, 8.8, 0);

    const bc = document.createElement('canvas');
    bc.width = 512; bc.height = 96;
    const ctx = bc.getContext('2d');
    ctx.fillStyle = '#fbf6ec'; ctx.fillRect(0, 0, 512, 96);
    ctx.fillStyle = '#1e7a48'; ctx.fillRect(0, 0, 512, 10);
    ctx.fillStyle = '#c44228'; ctx.fillRect(0, 86, 512, 10);
    ctx.fillStyle = '#193b5c';
    ctx.font = '800 36px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('LAKE COMO GRAND PRIX', 256, 49);

    const bTex = new THREE.CanvasTexture(bc);
    bTex.colorSpace = THREE.SRGBColorSpace;
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(ROAD_WIDTH + 2.6, 1.85, 0.45),
      [goldMat, goldMat, goldMat, goldMat, new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.5 }), new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.5 })]
    );
    banner.position.set(0, 7.6, 0);
    banner.castShadow = true;

    const cc = document.createElement('canvas');
    cc.width = 256; cc.height = 64;
    const cctx = cc.getContext('2d');
    for (let x = 0; x < 16; x++) {
      for (let y = 0; y < 4; y++) {
        cctx.fillStyle = (x + y) % 2 === 0 ? '#faf6ec' : '#242a32';
        cctx.fillRect(x * 16, y * 16, 16, 16);
      }
    }
    const cTex = new THREE.CanvasTexture(cc);
    cTex.colorSpace = THREE.SRGBColorSpace;
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(ROAD_WIDTH - 1.2, 2.2),
      new THREE.MeshStandardMaterial({ map: cTex, roughness: 0.72 })
    );
    line.rotation.x = -Math.PI * 0.5;
    line.position.set(0, 0.04, 0);

    archGroup.add(pL, pR, cL, cR, banner, line);
    this.group.add(archGroup);
  }

  update(t) {
    if (this.water && this.water.material.uniforms && this.water.material.uniforms.time) {
      this.water.material.uniforms.time.value = t * 0.55;
    }
    for (const b of this.boats) {
      b.mesh.position.y = b.baseY + Math.sin(t * 1.6 + b.phase) * 0.12;
      b.mesh.rotation.z = Math.sin(t * 1.2 + b.phase) * 0.035;
      b.mesh.rotation.x = Math.cos(t * 1.4 + b.phase) * 0.025;
    }
  }
}

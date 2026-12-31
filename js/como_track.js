
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Water } from 'three/addons/objects/Water.js';
import { ROAD_WIDTH, HALF_ROAD, RAIL_OFFSET } from './track.js?v=6';
import { loadPbrSet, loadWaterNormals, loadFoliageCard, createRoadDiffuseWithLines, createCrossedCardGeometry } from './pbr.js?v=6';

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
  const gltf = await loader.loadAsync('./assets/como_props.glb?v=6');

  // Inject real Poly Haven CC0 PBR normal & roughness detail onto villa plaster, terracotta roofs, and warm stone!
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

    // Winding Lake Como circuit: clockwise loop so LEFT is sparkling Lake Como
    // and RIGHT is the lush green terraced hillside with pastel Italian villas & cypresses!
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
    this._buildVillasAndTrees();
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

    // Textured stone lakeside promenade & seawall skirt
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
    // 1. Realistic PBR-textured, organically displaced lush green Italian hillside on RIGHT side
    const segs = 180;
    const positions = [], uvs = [], indices = [];

    for (let i = 0; i <= segs; i++) {
      const u = (i % segs) / segs;
      const f = this.sampleAtS(u * this.length);
      const pSkirt = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + 0.35);
      const p0 = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + 0.8);
      const p1 = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + 18);
      const p2 = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + 52);
      const p3 = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + 112);

      // Multi-octave natural alpine terrain undulation (NOT smooth lumps)
      const h1 = 6.2 + Math.sin(u * Math.PI * 8) * 2.4 + Math.cos(u * Math.PI * 18) * 1.3 + Math.sin(u * Math.PI * 34) * 0.6;
      const h2 = 22  + Math.sin(u * Math.PI * 6 + 0.8) * 8.5 + Math.cos(u * Math.PI * 14) * 4.0 + Math.sin(u * Math.PI * 28) * 1.8;
      const h3 = 54  + Math.sin(u * Math.PI * 4 + 1.5) * 16 + Math.cos(u * Math.PI * 10) * 7.5 + Math.sin(u * Math.PI * 22) * 3.5;

      positions.push(
        pSkirt.x, -8.5,       pSkirt.z,
        p0.x,     p0.y + 1.4, p0.z,
        p1.x,     p1.y + h1,  p1.z,
        p2.x,     p2.y + h2,  p2.z,
        p3.x,     p3.y + h3,  p3.z
      );
      const v = (i / segs) * 44;
      uvs.push(0, v, 0.8, v, 3.0, v, 7.5, v, 14.0, v);
      if (i < segs) {
        const b = i * 5;
        for (let k = 0; k < 4; k++) {
          indices.push(b + k, b + k + 1, b + k + 5, b + k + 1, b + k + 6, b + k + 5);
        }
      }
    }
    const hillGeo = new THREE.BufferGeometry();
    hillGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    hillGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    hillGeo.setIndex(indices);
    hillGeo.computeVertexNormals();

    const grassPbr = loadPbrSet('hill_grass', [1, 1]);
    const hillMat = new THREE.MeshStandardMaterial({
      map: grassPbr.map,
      normalMap: grassPbr.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: grassPbr.roughnessMap,
      color: 0xa0b88a,
      roughness: 0.92,
      side: THREE.DoubleSide,
    });
    const hillMesh = new THREE.Mesh(hillGeo, hillMat);
    hillMesh.receiveShadow = true;
    this.group.add(hillMesh);

    // Interior wooded peninsula hill (displaced textured geometry)
    const centerGeo = new THREE.PlaneGeometry(360, 360, 28, 28);
    centerGeo.rotateX(-Math.PI * 0.5);
    const cPos = centerGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const x = cPos.getX(i), z = cPos.getZ(i);
      const r = Math.hypot(x, z) / 180;
      const elev = Math.max(0, 1 - r * r) * 56 + Math.sin(x * 0.04) * Math.cos(z * 0.04) * 7 + Math.sin(x * 0.11 + z * 0.09) * 3;
      cPos.setY(i, elev - 8.5);
    }
    centerGeo.computeVertexNormals();
    const centerPbr = loadPbrSet('hill_grass', [10, 10]);
    const centerMat = new THREE.MeshStandardMaterial({
      map: centerPbr.map,
      normalMap: centerPbr.normalMap,
      color: 0x8ea87c,
      roughness: 0.94,
    });
    this.group.add(new THREE.Mesh(centerGeo, centerMat));

    // 2. Dramatic sculpted PBR-textured Lake Como Alpine mountain range across the far shore!
    const mSegs = 120;
    const mPos = [], mUv = [], mCol = [], mIdx = [];
    const cShore = new THREE.Color(0x3a6b44);
    const cSlope = new THREE.Color(0x4b775c);
    const cPeak  = new THREE.Color(0x88a4b8);
    const cSnow  = new THREE.Color(0xe6eff6);

    for (let i = 0; i <= mSegs; i++) {
      const a = (i / mSegs) * Math.PI * 2;
      const cosA = Math.cos(a), sinA = Math.sin(a);
      const ridge =
        Math.abs(Math.sin(a * 5 + 0.4)) * 66 +
        Math.abs(Math.sin(a * 11 + 1.7)) * 38 +
        Math.abs(Math.cos(a * 23 + 0.9)) * 20 +
        Math.abs(Math.sin(a * 37 + 0.2)) * 9 +
        42;
      const rShore = 650 + Math.sin(a * 6) * 35;
      const rMid   = 760 + Math.cos(a * 5) * 40;
      const rPeak  = 870 + Math.sin(a * 4) * 35;
      const rBack  = 980;

      mPos.push(
        cosA * rShore, -10,          sinA * rShore,
        cosA * rMid,   ridge * 0.54, sinA * rMid,
        cosA * rPeak,  ridge,        sinA * rPeak,
        cosA * rBack,  -12,          sinA * rBack
      );
      const v = (i / mSegs) * 28;
      mUv.push(0, v, 2.5, v, 5.5, v, 8.0, v);
      const pCol = ridge > 125 ? cSnow : cPeak;
      mCol.push(
        cShore.r, cShore.g, cShore.b,
        cSlope.r, cSlope.g, cSlope.b,
        pCol.r,   pCol.g,   pCol.b,
        cShore.r, cShore.g, cShore.b
      );
      if (i < mSegs) {
        const b = i * 4;
        for (let k = 0; k < 3; k++) {
          mIdx.push(b + k, b + k + 4, b + k + 1, b + k + 1, b + k + 4, b + k + 5);
        }
      }
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.Float32BufferAttribute(mPos, 3));
    mGeo.setAttribute('uv', new THREE.Float32BufferAttribute(mUv, 2));
    mGeo.setAttribute('color', new THREE.Float32BufferAttribute(mCol, 3));
    mGeo.setIndex(mIdx);
    mGeo.computeVertexNormals();

    const rockPbr = loadPbrSet('cliff_rock', [2, 2]);
    const mMat = new THREE.MeshStandardMaterial({
      map: rockPbr.map,
      normalMap: rockPbr.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      vertexColors: true,
      roughness: 0.94,
      side: THREE.DoubleSide,
    });
    this.group.add(new THREE.Mesh(mGeo, mMat));
  }

  _buildLakeAndBoats() {
    // Realistic reflective Three.js Water for Lake Como!
    const waterGeo = new THREE.PlaneGeometry(2400, 2400);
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

    // Classic Riva wooden boats gently bobbing offshore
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

  _buildVillasAndTrees() {
    const dummy = new THREE.Object3D();
    const villaOchreMats = [], villaPeachMats = [], villaBlushMats = [], bellMats = [];

    // 1. Textured pastel Italian villas terraced along the hillside
    const villaCount = 34;
    for (let i = 0; i < villaCount; i++) {
      const u = ((i + 0.35) / villaCount) % 1;
      const f = this.sampleAtS(u * this.length);
      const tier = i % 3;
      const dist = RAIL_OFFSET + (tier === 0 ? 11.5 : tier === 1 ? 23.0 : 35.0);
      const elev = tier === 0 ? 2.4 : tier === 1 ? 8.2 : 14.5;
      const pos = f.pos.clone().addScaledVector(f.right, dist);
      const faceYaw = Math.atan2(-f.right.x, -f.right.z) + Math.sin(i * 3.1) * 0.14;
      const sc = 0.92 + (i % 4) * 0.08;
      dummy.position.set(pos.x, pos.y + elev, pos.z);
      dummy.rotation.set(0, faceYaw, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      if (i % 3 === 0) villaOchreMats.push(dummy.matrix.clone());
      else if (i % 3 === 1) villaPeachMats.push(dummy.matrix.clone());
      else villaBlushMats.push(dummy.matrix.clone());
    }

    // 2. Iconic Campanile Bell Towers
    for (const u of [0.11, 0.48, 0.84]) {
      const f = this.sampleAtS(u * this.length);
      const pos = f.pos.clone().addScaledVector(f.right, RAIL_OFFSET + 16.5);
      const faceYaw = Math.atan2(-f.right.x, -f.right.z);
      dummy.position.set(pos.x, pos.y + 3.2, pos.z);
      dummy.rotation.set(0, faceYaw, 0);
      dummy.scale.setScalar(1.1);
      dummy.updateMatrix();
      bellMats.push(dummy.matrix.clone());
    }

    if (this.props.VillaOchre) this.group.add(buildInstancedFromNode(this.props.VillaOchre, villaOchreMats, true, true));
    if (this.props.VillaPeach) this.group.add(buildInstancedFromNode(this.props.VillaPeach, villaPeachMats, true, true));
    if (this.props.VillaBlush) this.group.add(buildInstancedFromNode(this.props.VillaBlush, villaBlushMats, true, true));
    if (this.props.BellTower)  this.group.add(buildInstancedFromNode(this.props.BellTower, bellMats, true, true));

    // 3. REALISTIC NON-BLOBBY ITALIAN CYPRESS TREES (crossed alpha-cutout botanical cards + bark trunks!)
    const barkPbr = loadPbrSet('bark', [1, 2]);
    const barkMat = new THREE.MeshStandardMaterial({
      map: barkPbr.map,
      normalMap: barkPbr.normalMap,
      roughnessMap: barkPbr.roughnessMap,
      color: 0x7a5c44,
      roughness: 0.92,
    });

    const cypressCount = 135;
    const cypTrunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 2.6, 7);
    cypTrunkGeo.translate(0, 1.3, 0);
    const cypCardGeo = createCrossedCardGeometry(4.4, 12.2, 1.0, 3);
    const cypCardMat = new THREE.MeshStandardMaterial({
      map: loadFoliageCard('cypress_card'),
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.84,
    });
    const cypTrunks = new THREE.InstancedMesh(cypTrunkGeo, barkMat, cypressCount);
    const cypCards  = new THREE.InstancedMesh(cypCardGeo, cypCardMat, cypressCount);
    cypCards.castShadow = true;

    for (let i = 0; i < cypressCount; i++) {
      const u = ((i / cypressCount) + Math.sin(i * 11.7) * 0.004 + 1) % 1;
      const f = this.sampleAtS(u * this.length);
      const band = i % 3;
      const dist = RAIL_OFFSET + (band === 0 ? 4.2 : band === 1 ? 15.5 : 29.0) + (Math.sin(i * 7.3) * 1.8);
      const elev = band === 0 ? 1.2 : band === 1 ? 5.0 : 10.8;
      const pos = f.pos.clone().addScaledVector(f.right, dist);
      const sc = 0.85 + (Math.sin(i * 5.9) * 0.5 + 0.5) * 0.48;
      dummy.position.set(pos.x, pos.y + elev, pos.z);
      dummy.rotation.set(0, i * 1.73, 0);
      dummy.scale.set(sc * 0.92, sc, sc * 0.92);
      dummy.updateMatrix();
      cypTrunks.setMatrixAt(i, dummy.matrix);
      cypCards.setMatrixAt(i, dummy.matrix);
    }
    cypTrunks.instanceMatrix.needsUpdate = true;
    cypCards.instanceMatrix.needsUpdate = true;
    this.group.add(cypTrunks, cypCards);

    // 4. REALISTIC MEDITERRANEAN UMBRELLA PINES (bark trunk + crossed botanical pine-needle cards!)
    const pineCount = 54;
    const pineTrunkGeo = new THREE.CylinderGeometry(0.22, 0.36, 5.6, 8);
    pineTrunkGeo.translate(0, 2.8, 0);
    const pineCardGeo = createCrossedCardGeometry(7.8, 6.2, 3.6, 3);
    const pineCardMat = new THREE.MeshStandardMaterial({
      map: loadFoliageCard('pine_card'),
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.85,
    });
    const pineTrunks = new THREE.InstancedMesh(pineTrunkGeo, barkMat, pineCount);
    const pineCards  = new THREE.InstancedMesh(pineCardGeo, pineCardMat, pineCount);
    pineCards.castShadow = true;

    for (let i = 0; i < pineCount; i++) {
      const u = ((i + 0.5) / pineCount) % 1;
      const f = this.sampleAtS(u * this.length);
      const dist = RAIL_OFFSET + 7.5 + (i % 3) * 11.5;
      const elev = 1.8 + (i % 3) * 4.2;
      const pos = f.pos.clone().addScaledVector(f.right, dist);
      const sc = 0.88 + (i % 3) * 0.18;
      dummy.position.set(pos.x, pos.y + elev, pos.z);
      dummy.rotation.set(0, i * 2.4, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      pineTrunks.setMatrixAt(i, dummy.matrix);
      pineCards.setMatrixAt(i, dummy.matrix);
    }
    pineTrunks.instanceMatrix.needsUpdate = true;
    pineCards.instanceMatrix.needsUpdate = true;
    this.group.add(pineTrunks, pineCards);
  }

  _buildStartArch() {
    const f = this.sampleAtS(4);
    const archGroup = new THREE.Group();
    archGroup.position.copy(f.pos);
    archGroup.rotation.y = Math.atan2(f.tangent.x, f.tangent.z);

    const stonePbr = loadPbrSet('stone_wall', [1, 3]);
    const stoneMat = new THREE.MeshStandardMaterial({
      map: stonePbr.map,
      normalMap: stonePbr.normalMap,
      color: 0xede4d3,
      roughness: 0.82,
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
    ctx.fillStyle = '#fbf6ec';
    ctx.fillRect(0, 0, 512, 96);
    ctx.fillStyle = '#1e7a48'; ctx.fillRect(0, 0, 512, 10);
    ctx.fillStyle = '#c44228'; ctx.fillRect(0, 86, 512, 10);
    ctx.fillStyle = '#193b5c';
    ctx.font = '800 36px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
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

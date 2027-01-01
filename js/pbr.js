
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const texLoader = new THREE.TextureLoader();

function loadTex(url, { srgb = false, repeat = [1, 1], anisotropy = 8 } = {}) {
  const t = texLoader.load(url);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = anisotropy;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function loadPbrSet(prefix, repeat = [1, 1]) {
  return {
    map: loadTex(`./assets/pbr/${prefix}_diff.jpg?v=10`, { srgb: true, repeat }),
    normalMap: loadTex(`./assets/pbr/${prefix}_nor.jpg?v=10`, { srgb: false, repeat }),
    roughnessMap: loadTex(`./assets/pbr/${prefix}_rough.jpg?v=10`, { srgb: false, repeat }),
  };
}

export function loadWaterNormals() {
  return loadTex('./assets/pbr/waternormals.jpg?v=10', { srgb: false, repeat: [1, 1], anisotropy: 4 });
}

export function loadFoliageCard(name) {
  const t = texLoader.load(`./assets/pbr/${name}.png?v=10`);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Deterministic 2D value noise & ridged fBM for realistic eroded Alpine & coastal mountains
function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}
export function noise2D(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
export function fbmRidge(x, z, octaves = 4) {
  let sum = 0, amp = 0.55, freq = 1.0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1.0 - Math.abs(noise2D(x * freq, z * freq) * 2.0 - 1.0);
    sum += (n * n) * amp;
    norm += amp;
    freq *= 2.08;
    amp *= 0.48;
  }
  return sum / norm;
}

// Composite crisp road shoulder & subtle dashed center line onto Poly Haven CC0 asphalt_diff.jpg
export function createRoadDiffuseWithLines(isNight = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = isNight ? '#151922' : '#40444a';
  ctx.fillRect(0, 0, 1024, 1024);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 90);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  const drawLines = () => {
    ctx.fillStyle = isNight ? 'rgba(220, 228, 238, 0.56)' : 'rgba(244, 240, 232, 0.84)';
    ctx.fillRect(34, 0, 14, 1024);
    ctx.fillRect(1024 - 48, 0, 14, 1024);
    ctx.fillStyle = isNight ? 'rgba(232, 194, 114, 0.42)' : 'rgba(242, 238, 228, 0.40)';
    ctx.fillRect(507, 70, 10, 320);
    ctx.fillRect(507, 582, 10, 320);
    tex.needsUpdate = true;
  };
  drawLines();

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    ctx.drawImage(img, 0, 0, 1024, 1024);
    ctx.fillStyle = isNight ? 'rgba(5, 9, 18, 0.80)' : 'rgba(32, 34, 38, 0.14)';
    ctx.fillRect(0, 0, 1024, 1024);
    drawLines();
  };
  img.src = './assets/pbr/asphalt_diff.jpg?v=10';
  return tex;
}

// Volumetric crossed alpha-card foliage geometry: 5 vertical intersecting planes + 2 horizontal/tilted crown cards
// Eliminates flat "paper cutout" look from both low driving angles AND high scenic overlook angles!
export function createVolumetricCardGeometry(width, height, yOffset = 0, planes = 5, addCrowns = true) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let vBase = 0;

  for (let p = 0; p < planes; p++) {
    const ang = (p / planes) * Math.PI;
    const c = Math.cos(ang) * (width * 0.5);
    const s = Math.sin(ang) * (width * 0.5);
    const nx = -Math.sin(ang), nz = Math.cos(ang);

    positions.push(
      -c, yOffset,          -s,
       c, yOffset,           s,
       c, yOffset + height,  s,
      -c, yOffset + height, -s
    );
    for (let k = 0; k < 4; k++) normals.push(nx, 0.3, nz);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
    vBase += 4;
  }

  // Add 2 horizontal/slightly tilted crown layers so trees look thick & leafy from above too
  if (addCrowns) {
    for (const [fracY, scaleW, tilt] of [[0.42, 0.78, 0.14], [0.68, 0.62, -0.14]]) {
      const cy = yOffset + height * fracY;
      const hw = width * 0.5 * scaleW;
      positions.push(
        -hw, cy - tilt * hw, -hw,
         hw, cy + tilt * hw, -hw,
         hw, cy + tilt * hw,  hw,
        -hw, cy - tilt * hw,  hw
      );
      for (let k = 0; k < 4; k++) normals.push(0, 1, 0);
      uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
      indices.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
      vBase += 4;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export async function loadHdriEnv(renderer, url) {
  const loader = new RGBELoader();
  const hdrTex = await loader.loadAsync(url);
  hdrTex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(hdrTex);
  pmrem.dispose();
  return { envMap: envRT.texture, skyTex: hdrTex };
}

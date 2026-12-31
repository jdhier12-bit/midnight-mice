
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
    map: loadTex(`./assets/pbr/${prefix}_diff.jpg?v=6`, { srgb: true, repeat }),
    normalMap: loadTex(`./assets/pbr/${prefix}_nor.jpg?v=6`, { srgb: false, repeat }),
    roughnessMap: loadTex(`./assets/pbr/${prefix}_rough.jpg?v=6`, { srgb: false, repeat }),
  };
}

export function loadWaterNormals() {
  return loadTex('./assets/pbr/waternormals.jpg?v=6', { srgb: false, repeat: [1, 1], anisotropy: 4 });
}

export function loadFoliageCard(name) {
  const t = texLoader.load(`./assets/pbr/${name}.png?v=6`);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Composite crisp road shoulder & subtle dashed center line onto real Poly Haven CC0 asphalt_diff.jpg!
export function createRoadDiffuseWithLines(isNight = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  // Immediate fallback fill while image decodes
  ctx.fillStyle = isNight ? '#151922' : '#40444a';
  ctx.fillRect(0, 0, 1024, 1024);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 90);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  const drawLines = () => {
    // Clean crisp white shoulder edges (uncluttered, realistic)
    ctx.fillStyle = isNight ? 'rgba(220, 228, 238, 0.58)' : 'rgba(244, 240, 232, 0.84)';
    ctx.fillRect(34, 0, 14, 1024);
    ctx.fillRect(1024 - 48, 0, 14, 1024);

    // Subtle center divider dashes
    ctx.fillStyle = isNight ? 'rgba(232, 194, 114, 0.44)' : 'rgba(242, 238, 228, 0.42)';
    ctx.fillRect(507, 70, 10, 320);
    ctx.fillRect(507, 582, 10, 320);
    tex.needsUpdate = true;
  };
  drawLines();

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    ctx.drawImage(img, 0, 0, 1024, 1024);
    if (isNight) {
      // Deepen for wet midnight asphalt
      ctx.fillStyle = 'rgba(5, 9, 18, 0.80)';
      ctx.fillRect(0, 0, 1024, 1024);
    } else {
      // Slightly lighten/warm for sunlit Italian asphalt
      ctx.fillStyle = 'rgba(32, 34, 38, 0.14)';
      ctx.fillRect(0, 0, 1024, 1024);
    }
    drawLines();
  };
  img.src = './assets/pbr/asphalt_diff.jpg?v=6';

  return tex;
}

// Build a non-blobby crossed alpha-card foliage geometry (3 intersecting planes at 0°, 60°, 120°)
export function createCrossedCardGeometry(width, height, yOffset = 0, planes = 3) {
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
    for (let k = 0; k < 4; k++) normals.push(nx, 0.25, nz);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
    vBase += 4;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// Load a 1K Poly Haven CC0 HDRI for both equirectangular sky & PMREM PBR reflections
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

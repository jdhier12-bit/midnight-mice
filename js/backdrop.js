import * as THREE from 'three';

const TILES = 5;
const TILE_LENGTH = 980;
// The seamless tile overlaps 300 of the original 1280 columns; proportions are preserved.
const IMAGE_HEIGHT = (Math.PI * 2 / TILES) * (720 / TILE_LENGTH);

const CONFIG = {
  como: {
    url: './assets/backdrops/como_day.jpg?v=10',
    horizon: 509.5 / 720,
    waterY: -3.6,
    top: 0x0168c5,
    bottom: 0x064f93,
    startAzimuth: -0.62,
    startImageX: 640 / TILE_LENGTH,
    fade: [150, 800],
  },
  coast: {
    url: './assets/backdrops/coast_night.jpg?v=10',
    horizon: 489.5 / 720,
    waterY: -4.2,
    top: 0x0c122a,
    bottom: 0x071024,
    startAzimuth: -1.20,
    startImageX: (0.755 * 1280) / TILE_LENGTH,
    fade: [220, 850],
  },
};

function offsetFor(c) {
  // Each 4096-wide texture stores two tiles; the night texture's alternate tile has no moon.
  return c.startImageX / 2 - (c.startAzimuth / (Math.PI * 2)) * (TILES / 2);
}

export function backdropDirection(id, imageX, imageY) {
  const c = CONFIG[id];
  const a = c.startAzimuth + ((imageX - c.startImageX) * Math.PI * 2 / TILES);
  return new THREE.Vector3(
    Math.sin(a),
    (c.horizon - imageY) * IMAGE_HEIGHT,
    -Math.cos(a)
  ).normalize();
}

const SAMPLE = [
  'uniform sampler2D paintedMap;',
  'uniform float paintedSingleMoon;',
  'uniform float paintedHorizon;',
  'uniform float paintedOffset;',
  'uniform float paintedDip;',
  'uniform vec3 paintedTop;',
  'uniform vec3 paintedBottom;',
  'vec3 samplePainted(vec3 dir) {',
  '  vec2 st;',
  '  st.x = atan(dir.x, -dir.z) / 6.28318530718 * ' + (TILES / 2).toFixed(1) + ' + paintedOffset;',
  '  float slope = dir.y / max(length(dir.xz), 0.00001);',
  '  st.y = 1.0 - (paintedHorizon - (slope - paintedDip) / ' + IMAGE_HEIGHT.toFixed(8) + ');',
  '  vec2 dx = dFdx(st);',
  '  vec2 dy = dFdy(st);',
  '  dx.x -= floor(dx.x / 2.5 + 0.5) * 2.5;',
  '  dy.x -= floor(dy.x / 2.5 + 0.5) * 2.5;',
  '  float texX = fract(st.x);',
  '  if (paintedSingleMoon > 0.5) {',
  '    float w = st.x * 2.0 - 0.5;',
  `    float idx = mod(floor(w), ${TILES.toFixed(1)});`,
  '    float variant = (idx > 0.5 && idx < 1.5) ? 0.0 : 1.0;',
  '    texX = (variant + fract(w)) * 0.5;',
  '  }',
  '  vec3 c = textureGrad(paintedMap, vec2(texX, clamp(st.y, 0.001, 0.999)), dx, dy).rgb;',
  '  c = mix(c, paintedTop, smoothstep(0.86, 1.0, st.y));',
  '  c = mix(c, paintedBottom, 1.0 - smoothstep(0.0, 0.16, st.y));',
  '  return c;',
  '}',
].join('\n');

export async function loadPaintedBackdrop(id) {
  const c = CONFIG[id];
  const texture = await new THREE.TextureLoader().loadAsync(c.url);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 4;

  const uniforms = {
    paintedMap: { value: texture },
    paintedSingleMoon: { value: id === 'coast' ? 1 : 0 },
    paintedHorizon: { value: c.horizon },
    paintedOffset: { value: offsetFor(c) },
    paintedDip: { value: 0 },
    paintedTop: { value: new THREE.Color(c.top) },
    paintedBottom: { value: new THREE.Color(c.bottom) },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    fog: false,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    vertexShader: [
      'varying vec3 vPaintedDir;',
      'void main() {',
      '  vPaintedDir = position;',
      '  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '  gl_Position = vec4(p.x, p.y, p.w * 0.9999, p.w);',
      '}',
    ].join('\n'),
    fragmentShader: [
      'varying vec3 vPaintedDir;',
      SAMPLE,
      'void main() {',
      '  gl_FragColor = vec4(samplePainted(vPaintedDir), 1.0);',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
  });

  const geo = new THREE.SphereGeometry(1000, 96, 48);
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'painted-backdrop-' + id;
  mesh.frustumCulled = false;
  mesh.renderOrder = -10000;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.visible = false;

  return { id, config: c, texture, uniforms, mesh };
}

export function updatePaintedBackdrop(b, camera) {
  if (!b) return;
  b.mesh.position.copy(camera.position);
  // The distant water meets the painted shoreline just below eye level.
  const h = Math.max(0, camera.position.y - b.config.waterY);
  b.uniforms.paintedDip.value = -h / 1000.0;
  b.mesh.updateMatrixWorld(true);
}

export function blendWaterWithBackdrop(water, b) {
  if (!water || !b) return;
  const mat = water.material;
  Object.assign(mat.uniforms, b.uniforms);
  mat.uniforms.paintedCenter = { value: b.mesh.position };
  const f0 = b.config.fade[0].toFixed(1);
  const f1 = b.config.fade[1].toFixed(1);

  mat.fragmentShader = mat.fragmentShader
    .replace('uniform sampler2D mirrorSampler;', 'uniform vec3 paintedCenter;\n' + SAMPLE + '\nuniform sampler2D mirrorSampler;')
    .replace('#include <fog_fragment>', [
      '#include <fog_fragment>',
      'vec3 paintedDir = worldPosition.xyz - paintedCenter;',
      'float paintedDist = length(paintedDir.xz);',
      'float paintedFade = smoothstep(' + f0 + ', ' + f1 + ', paintedDist);',
      'vec4 paintedOut = linearToOutputTexel(vec4(samplePainted(paintedDir), 1.0));',
      'gl_FragColor.rgb = mix(gl_FragColor.rgb, paintedOut.rgb, paintedFade);',
    ].join('\n'));
  // Deeper blue water with softer reflections to match the painted scenery.
  mat.fragmentShader = mat.fragmentShader
    .replace('float rf0 = 0.3;', 'float rf0 = 0.12;')
    .replace('float reflectance = rf0 + ( 1.0 - rf0 ) * pow( ( 1.0 - theta ), 5.0 );',
             'float reflectance = rf0 + 0.43 * pow( ( 1.0 - theta ), 3.0 );')
    .replace('vec3 scatter = max( 0.0, dot( eyeDirection, surfaceNormal ) ) * waterColor;',
             'float waterRipple = 0.90 + 0.10 * surfaceNormal.x + 0.08 * surfaceNormal.z;\nvec3 scatter = waterColor * (2.2 * waterRipple + 0.5 * theta);')
    .replace('( vec3( 0.1 ) + reflectionSample * 0.9 + reflectionSample * specularLight )',
             '( waterColor * 0.25 + reflectionSample * 0.72 + reflectionSample * specularLight * 0.35 )')
    .replace('( sunColor * diffuseLight * 0.3 + scatter )', '( sunColor * diffuseLight * 0.08 + scatter )');
  mat.needsUpdate = true;

  // Keep water beneath every distant view, regardless of the player's position.
  water.scale.set(3, 3, 1);
}

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

export type ModelFinishId = 'chalk' | 'graphite' | 'sage';

export interface Racket3DController {
  setFinish: (finish: ModelFinishId) => void;
  setUvMode: (enabled: boolean) => void;
  setExploded: (enabled: boolean) => void;
  setTheme: (theme: 'light' | 'dark') => void;
  resetCamera: () => void;
  dispose: () => void;
}

interface FinishMaterialSpec {
  bodyColor: number;
  bodyRoughness: number;
  bodyMetalness: number;
  bodyClearcoat: number;
  gripColor: number;
  dockColor: number;
  cableColor: number;
}

const FINISH_SPECS: Record<ModelFinishId, FinishMaterialSpec> = {
  chalk: {
    bodyColor: 0xeaecef,
    bodyRoughness: 0.44,
    bodyMetalness: 0.05,
    bodyClearcoat: 0.16,
    gripColor: 0x89909b,
    dockColor: 0xe4e7ec,
    cableColor: 0xdbe0e8,
  },
  graphite: {
    bodyColor: 0x262b36,
    bodyRoughness: 0.35,
    bodyMetalness: 0.3,
    bodyClearcoat: 0.25,
    gripColor: 0x13161c,
    dockColor: 0x1f242e,
    cableColor: 0x222630,
  },
  sage: {
    bodyColor: 0x67816b,
    bodyRoughness: 0.34,
    bodyMetalness: 0.34,
    bodyClearcoat: 0.22,
    gripColor: 0x525a63,
    dockColor: 0x5d7661,
    cableColor: 0xcfd6d0,
  },
};

const _targetBodyColor = new THREE.Color();
const _targetGripColor = new THREE.Color();
const _targetDockColor = new THREE.Color();
const _targetCableColor = new THREE.Color();
const _targetBgColor = new THREE.Color();
const _targetPlinthColor = new THREE.Color();
const _dummy = new THREE.Object3D();
const _upVec = new THREE.Vector3(0, 1, 0);
const _dirVec = new THREE.Vector3();
const _midVec = new THREE.Vector3();
const _quat = new THREE.Quaternion();

function createSuperellipsePoints(
  rx: number,
  ry: number,
  n: number,
  segments: number,
  centerY: number
): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const x = Math.sign(c) * Math.pow(Math.abs(c), 2 / n) * rx;
    const y = centerY + Math.sign(s) * Math.pow(Math.abs(s), 2 / n) * ry;
    pts.push(new THREE.Vector2(x, y));
  }
  return pts;
}

function isInsideSuperellipse(
  x: number,
  y: number,
  rx: number,
  ry: number,
  n: number,
  centerY: number
): boolean {
  const nx = Math.abs(x / rx);
  const ny = Math.abs((y - centerY) / ry);
  return Math.pow(nx, n) + Math.pow(ny, n) <= 1.0;
}

function createDiamondGridInstancedMesh(
  rx: number,
  ry: number,
  centerY: number,
  pitch: number,
  wireRadius: number,
  material: THREE.Material
): THREE.InstancedMesh {
  interface Segment {
    p1: THREE.Vector3;
    p2: THREE.Vector3;
  }
  const segments: Segment[] = [];
  const step = 0.03;

  for (const slope of [1.18, -1.18]) {
    for (let offset = -1.2; offset <= 1.2; offset += pitch) {
      let startPt: THREE.Vector3 | null = null;
      let endPt: THREE.Vector3 | null = null;
      for (let x = -rx; x <= rx; x += step) {
        const y = centerY + x * slope + offset;
        if (isInsideSuperellipse(x, y, rx, ry, 2.8, centerY)) {
          const pt = new THREE.Vector3(x, y, 0);
          if (!startPt) startPt = pt;
          endPt = pt;
        }
      }
      if (startPt && endPt && startPt.distanceTo(endPt) > 0.06) {
        segments.push({ p1: startPt, p2: endPt });
      }
    }
  }

  const wireGeo = new THREE.CylinderGeometry(wireRadius, wireRadius, 1, 6, 1);
  const mesh = new THREE.InstancedMesh(
    wireGeo,
    material,
    Math.max(segments.length, 1)
  );
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  segments.forEach((seg, idx) => {
    _dirVec.subVectors(seg.p2, seg.p1);
    const len = _dirVec.length();
    _midVec.addVectors(seg.p1, seg.p2).multiplyScalar(0.5);
    _dirVec.normalize();
    _quat.setFromUnitVectors(_upVec, _dirVec);

    _dummy.position.copy(_midVec);
    _dummy.quaternion.copy(_quat);
    _dummy.scale.set(1, len, 1);
    _dummy.updateMatrix();
    mesh.setMatrixAt(idx, _dummy.matrix);
  });

  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.05,
      size / 2,
      size / 2,
      size * 0.5
    );
    grad.addColorStop(0, 'rgba(6, 10, 22, 0.56)');
    grad.addColorStop(0.52, 'rgba(10, 14, 28, 0.22)');
    grad.addColorStop(1, 'rgba(10, 14, 28, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBlueAuraTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.05,
      size / 2,
      size / 2,
      size * 0.48
    );
    grad.addColorStop(0, 'rgba(59, 130, 246, 0.52)');
    grad.addColorStop(0.45, 'rgba(37, 99, 235, 0.26)');
    grad.addColorStop(0.8, 'rgba(79, 70, 229, 0.08)');
    grad.addColorStop(1, 'rgba(37, 99, 235, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function configureRepeatedTexture(
  tex: THREE.CanvasTexture,
  repX: number,
  repY: number,
  anisotropy: number,
  isSrgb = false
): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repX, repY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return tex;
}

function createMicroBeadTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const imgData = ctx.createImageData(size, size);
    const data = imgData.data;
    let seed = 1337;
    for (let i = 0; i < size * size; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const noise = (seed >>> 24) & 0xff;
      const v = Math.round(118 + (noise - 128) * 0.24);
      const p = i * 4;
      data[p] = v;
      data[p + 1] = v;
      data[p + 2] = v;
      data[p + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  return configureRepeatedTexture(tex, 4, 4, anisotropy, false);
}

function createKnurledGripTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#505050';
    ctx.fillRect(0, 0, size, size);
    const step = 16;
    for (let y = -size; y < size * 2; y += step) {
      for (let x = -size; x < size * 2; x += step) {
        const grad = ctx.createRadialGradient(
          x + step * 0.5,
          y + step * 0.5,
          1,
          x + step * 0.5,
          y + step * 0.5,
          step * 0.52
        );
        grad.addColorStop(0, '#f0f0f0');
        grad.addColorStop(0.65, '#8c8c8c');
        grad.addColorStop(1, '#363636');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(x + step * 0.5, y);
        ctx.lineTo(x + step, y + step * 0.5);
        ctx.lineTo(x + step * 0.5, y + step);
        ctx.lineTo(x, y + step * 0.5);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  return configureRepeatedTexture(tex, 3, 6, anisotropy, false);
}

function createBrushedMetalTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#888888';
    ctx.fillRect(0, 0, size, size);
    let seed = 4242;
    for (let y = 0; y < size; y++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const lum = 105 + ((seed >>> 24) % 58);
      ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
      ctx.fillRect(0, y, size, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  return configureRepeatedTexture(tex, 4, 2, anisotropy, false);
}

function createFrostedDiffuserTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#909090';
    ctx.fillRect(0, 0, size, size);
    for (let x = 0; x < size; x += 4) {
      ctx.fillStyle = x % 8 === 0 ? '#d8d8d8' : '#727272';
      ctx.fillRect(x, 0, 2, size);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  return configureRepeatedTexture(tex, 2, 16, anisotropy, false);
}

function createPlinthSlateTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#cfd4de';
    ctx.fillRect(0, 0, size, size);
    let seed = 9001;
    for (let i = 0; i < 6500; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const px = (seed >>> 16) % size;
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const py = (seed >>> 16) % size;
      const shade = (seed & 1) === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.09)';
      ctx.fillStyle = shade;
      ctx.fillRect(px, py, 2, 2);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.5;
    for (let r = 36; r < size * 0.48; r += 28) {
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = anisotropy;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBatteryLabelTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const bg = ctx.createLinearGradient(0, 0, w, 0);
    bg.addColorStop(0, '#1e3a8a');
    bg.addColorStop(0.5, '#2563eb');
    bg.addColorStop(1, '#1e3a8a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Metallic accent stripe
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(0, 20, w, 8);
    ctx.fillRect(0, h - 28, w, 8);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 28px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('VOLTA SHIELD · 18650', w / 2, 108);

    ctx.fillStyle = '#93c5fd';
    ctx.font = 'bold 34px monospace';
    ctx.fillText('1200 mAh  3.7V Li-Ion', w / 2, 158);

    ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
    ctx.font = 'bold 22px monospace';
    ctx.fillText('+ POSITIVE                    - NEGATIVE', w / 2, 208);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = anisotropy;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPcbTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 256;
  const h = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cCtx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d');

  if (cCtx && bCtx) {
    cCtx.fillStyle = '#0f3d26';
    cCtx.fillRect(0, 0, w, h);
    bCtx.fillStyle = '#303030';
    bCtx.fillRect(0, 0, w, h);

    // Copper PCB traces
    const drawTrace = (pts: [number, number][]) => {
      cCtx.strokeStyle = '#1f7a4c';
      cCtx.lineWidth = 6;
      cCtx.beginPath();
      pts.forEach(([x, y], idx) => (idx === 0 ? cCtx.moveTo(x, y) : cCtx.lineTo(x, y)));
      cCtx.stroke();

      bCtx.strokeStyle = '#d4d4d4';
      bCtx.lineWidth = 6;
      bCtx.beginPath();
      pts.forEach(([x, y], idx) => (idx === 0 ? bCtx.moveTo(x, y) : bCtx.lineTo(x, y)));
      bCtx.stroke();
    };

    drawTrace([[48, 40], [48, 175], [88, 215], [88, 420]]);
    drawTrace([[208, 40], [208, 175], [168, 215], [168, 420]]);
    drawTrace([[128, 60], [128, 460]]);
    drawTrace([[48, 300], [128, 300], [208, 300]]);

    // Gold vias & solder pads
    const pads: [number, number][] = [
      [48, 40],
      [208, 40],
      [88, 420],
      [168, 420],
      [48, 300],
      [208, 300],
      [128, 140],
      [128, 360],
    ];
    pads.forEach(([px, py]) => {
      cCtx.fillStyle = '#eab308';
      cCtx.beginPath();
      cCtx.arc(px, py, 10, 0, Math.PI * 2);
      cCtx.fill();

      bCtx.fillStyle = '#ffffff';
      bCtx.beginPath();
      bCtx.arc(px, py, 10, 0, Math.PI * 2);
      bCtx.fill();
    });

    // Silkscreen marking
    cCtx.fillStyle = 'rgba(241, 245, 249, 0.86)';
    cCtx.font = 'bold 22px monospace';
    cCtx.textAlign = 'center';
    cCtx.fillText('HV-3000V', w / 2, 265);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.anisotropy = anisotropy;
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = anisotropy;
  bumpMap.colorSpace = THREE.NoColorSpace;

  return { map, bumpMap };
}

export function initRacket3DModel(
  container: HTMLElement | null,
  initialOpts: {
    finish: ModelFinishId;
    uvMode: boolean;
    exploded: boolean;
    theme: 'light' | 'dark';
  }
): Racket3DController {
  const noop: Racket3DController = {
    setFinish: () => {},
    setUvMode: () => {},
    setExploded: () => {},
    setTheme: () => {},
    resetCamera: () => {},
    dispose: () => {},
  };

  if (!container) return noop;

  const isSoftwareGl = (() => {
    try {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return true;
    }
  })();

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
    });
  } catch {
    return noop;
  }

  const prefersReduced = window.matchMedia(
    '(prefers-reduced-motion: reduce)'
  ).matches;

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.setPixelRatio(
    isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
  );
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const width = Math.max(container.clientWidth, 300);
  const height = Math.max(container.clientHeight, 300);
  renderer.setSize(width, height);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.touchAction = 'none';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  let targetTheme: 'light' | 'dark' = initialOpts.theme;
  let targetUvMode = initialOpts.uvMode;
  let targetExploded = initialOpts.exploded;

  const lightBg = 0xe8ecf3;
  const darkBg = 0x101521;
  const uvStudioBg = 0x0e1422;

  const resolveDesiredBgHex = () => {
    if (targetUvMode) return uvStudioBg;
    return targetTheme === 'dark' ? darkBg : lightBg;
  };

  scene.background = new THREE.Color(resolveDesiredBgHex());
  scene.fog = new THREE.FogExp2(resolveDesiredBgHex(), 0.038);

  // Studio IBL environment reflection (kept subtle so light materials keep detail)
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.72;
  pmremGenerator.dispose();

  const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 40);
  const defaultCamPos = new THREE.Vector3(0.62, 1.56, 4.78);
  const defaultTarget = new THREE.Vector3(0, 1.18, 0);
  camera.position.copy(defaultCamPos);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(defaultTarget);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.minDistance = 2.3;
  controls.maxDistance = 6.8;
  controls.minPolarAngle = Math.PI * 0.18;
  controls.maxPolarAngle = Math.PI * 0.54;
  controls.autoRotate = !prefersReduced && !isSoftwareGl;
  controls.autoRotateSpeed = 1.05;
  controls.update();

  let userInteracting = false;
  const onControlStart = () => {
    userInteracting = true;
    controls.autoRotate = false;
  };
  const onControlEnd = () => {
    userInteracting = false;
  };
  controls.addEventListener('start', onControlStart);
  controls.addEventListener('end', onControlEnd);

  // Balanced 3-Point Studio Lighting (never over-exposing white/chalk shells)
  const hemiLight = new THREE.HemisphereLight(0xdce6ff, 0x7c746e, 0.58);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff5e6, 1.72);
  keyLight.position.set(2.4, 4.2, 2.8);
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 12;
  keyLight.shadow.camera.left = -2.0;
  keyLight.shadow.camera.right = 2.0;
  keyLight.shadow.camera.top = 2.8;
  keyLight.shadow.camera.bottom = -0.5;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x93c5fd, 1.15);
  rimLight.position.set(-2.6, 2.6, -2.2);
  scene.add(rimLight);

  if (!isSoftwareGl) {
    RectAreaLightUniformsLib.init();
    const softboxLeft = new THREE.RectAreaLight(0xffffff, 1.65, 1.8, 3.2);
    softboxLeft.position.set(-2.4, 1.6, 1.2);
    softboxLeft.lookAt(0, 1.2, 0);
    scene.add(softboxLeft);
  }

  // Refined Cobalt-Blue UV Point Lights inside head (controlled intensity so mesh & frame remain sharp)
  const blueUvFrontLight = new THREE.PointLight(0x3b82f6, 0, 3.6, 2.0);
  blueUvFrontLight.position.set(0, 1.66, 0.28);
  scene.add(blueUvFrontLight);

  const blueUvBackLight = new THREE.PointLight(0x6366f1, 0, 3.6, 2.0);
  blueUvBackLight.position.set(0, 1.66, -0.28);
  scene.add(blueUvBackLight);

  // Procedural PBR Surface Textures (Micro-bead matte shell, knurled grip, brushed steel, slate plinth, battery & PCB details)
  const maxAniso = isSoftwareGl
    ? 1
    : Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const microBeadTex = createMicroBeadTexture(maxAniso);
  const knurlGripTex = createKnurledGripTexture(maxAniso);
  const brushedMetalTex = createBrushedMetalTexture(maxAniso);
  const frostedUvTex = createFrostedDiffuserTexture(maxAniso);
  const plinthSlateTex = createPlinthSlateTexture(maxAniso);
  const batteryLabelTex = createBatteryLabelTexture(maxAniso);
  const pcbTextures = createPcbTextures(maxAniso);

  // Materials
  const initSpec = FINISH_SPECS[initialOpts.finish];
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: initSpec.bodyColor,
    roughness: initSpec.bodyRoughness,
    metalness: initSpec.bodyMetalness,
    clearcoat: initSpec.bodyClearcoat,
    clearcoatRoughness: 0.28,
    bumpMap: microBeadTex,
    bumpScale: 0.0026,
    roughnessMap: microBeadTex,
  });

  const gripMat = new THREE.MeshStandardMaterial({
    color: initSpec.gripColor,
    roughness: 0.88,
    metalness: 0.04,
    bumpMap: knurlGripTex,
    bumpScale: 0.01,
    roughnessMap: knurlGripTex,
  });

  const dockMat = new THREE.MeshPhysicalMaterial({
    color: initSpec.dockColor,
    roughness: 0.4,
    metalness: initSpec.bodyMetalness * 0.8,
    clearcoat: 0.18,
    clearcoatRoughness: 0.3,
    bumpMap: microBeadTex,
    bumpScale: 0.0024,
    roughnessMap: microBeadTex,
  });

  const cableMat = new THREE.MeshStandardMaterial({
    color: initSpec.cableColor,
    roughness: 0.65,
    metalness: 0.04,
    bumpMap: microBeadTex,
    bumpScale: 0.0018,
  });

  const outerSteelMat = new THREE.MeshStandardMaterial({
    color: 0xcbd2dc,
    roughness: 0.28,
    metalness: 0.9,
    bumpMap: brushedMetalTex,
    bumpScale: 0.0016,
    roughnessMap: brushedMetalTex,
  });

  const coreSteelMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.2,
    metalness: 0.94,
    emissive: 0x2563eb,
    emissiveIntensity: 0,
    bumpMap: brushedMetalTex,
    bumpScale: 0.0014,
  });

  // Balanced Cobalt-Blue UV Emitter Ring & Frosted Polycarbonate Light Guides
  const uvRingMat = new THREE.MeshStandardMaterial({
    color: 0x93c5fd,
    roughness: 0.26,
    metalness: 0.05,
    emissive: 0x2563eb,
    emissiveIntensity: initialOpts.uvMode ? 1.15 : 0.06,
    bumpMap: frostedUvTex,
    bumpScale: 0.002,
  });

  const uvTubeMat = new THREE.MeshStandardMaterial({
    color: 0xdbeafe,
    roughness: 0.24,
    metalness: 0.05,
    emissive: 0x3b82f6,
    emissiveIntensity: initialOpts.uvMode ? 1.45 : 0.04,
    bumpMap: frostedUvTex,
    bumpScale: 0.0025,
    roughnessMap: frostedUvTex,
  });

  const ledDotMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x22c55e,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  const switchMat = new THREE.MeshStandardMaterial({
    color: 0x4b5563,
    roughness: 0.55,
    metalness: 0.2,
    bumpMap: knurlGripTex,
    bumpScale: 0.004,
  });

  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0x93c5fd,
    transparent: true,
    opacity: 0,
  });

  // Internal Exploded Hardware Materials (Printed 18650 Cell, Trace PCB, Wound Copper Coil, Gold Pins)
  const batteryWrapMat = new THREE.MeshPhysicalMaterial({
    map: batteryLabelTex,
    roughness: 0.28,
    metalness: 0.35,
    clearcoat: 0.4,
  });

  const pcbBoardMat = new THREE.MeshStandardMaterial({
    map: pcbTextures.map,
    bumpMap: pcbTextures.bumpMap,
    bumpScale: 0.0035,
    roughness: 0.42,
    metalness: 0.22,
  });

  const copperMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    roughness: 0.26,
    metalness: 0.88,
    bumpMap: frostedUvTex,
    bumpScale: 0.0045,
  });

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.2,
    metalness: 0.94,
    bumpMap: brushedMetalTex,
    bumpScale: 0.001,
  });

  const capacitorMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.32,
    metalness: 0.25,
    bumpMap: microBeadTex,
    bumpScale: 0.002,
  });

  const guideRailMat = new THREE.MeshBasicMaterial({
    color: 0x60a5fa,
    transparent: true,
    opacity: 0,
  });

  const disposables: { dispose: () => void }[] = [
    microBeadTex,
    knurlGripTex,
    brushedMetalTex,
    frostedUvTex,
    plinthSlateTex,
    batteryLabelTex,
    pcbTextures.map,
    pcbTextures.bumpMap,
    bodyMat,
    gripMat,
    dockMat,
    cableMat,
    outerSteelMat,
    coreSteelMat,
    uvRingMat,
    uvTubeMat,
    ledDotMat,
    switchMat,
    sparkMat,
    batteryWrapMat,
    pcbBoardMat,
    copperMat,
    goldMat,
    capacitorMat,
    guideRailMat,
    envTex,
  ];

  // Ground studio pedestal & contact shadow
  const shadowTex = createContactShadowTexture();
  const blueAuraTex = createBlueAuraTexture();
  disposables.push(shadowTex, blueAuraTex);

  const shadowPlaneGeo = new THREE.PlaneGeometry(1.55, 1.55);
  const shadowPlaneMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.7,
  });
  const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.002;
  scene.add(shadowPlane);

  const plinthGeo = new THREE.CylinderGeometry(0.95, 0.99, 0.04, 64);
  const plinthMat = new THREE.MeshStandardMaterial({
    color: targetUvMode
      ? 0x131a2c
      : targetTheme === 'dark'
        ? 0x191f2d
        : 0xdbe1eb,
    map: plinthSlateTex,
    bumpMap: microBeadTex,
    bumpScale: 0.002,
    roughness: 0.62,
    metalness: 0.14,
  });
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  plinth.position.y = -0.022;
  plinth.receiveShadow = true;
  scene.add(plinth);
  disposables.push(shadowPlaneGeo, shadowPlaneMat, plinthGeo, plinthMat);

  // Root group: splits cleanly into Dock (flush at y=0) + Upper Racket Assembly (lifts out of dock when exploded)
  const productRoot = new THREE.Group();
  scene.add(productRoot);

  const upperAssembly = new THREE.Group();
  productRoot.add(upperAssembly);

  const headCenterY = 1.66;
  const rxOuter = 0.51;
  const ryOuter = 0.65;
  const rxInner = 0.42;
  const ryInner = 0.555;

  // 1. Primary Beveled Outer Stadium Rim
  const outerPts = createSuperellipsePoints(rxOuter, ryOuter, 2.8, 72, headCenterY);
  const innerPts = createSuperellipsePoints(rxInner, ryInner, 2.8, 64, headCenterY);
  const frameShape = new THREE.Shape(outerPts);
  frameShape.holes.push(new THREE.Path(innerPts.reverse()));

  const rimGeo = new THREE.ExtrudeGeometry(frameShape, {
    depth: 0.048,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.013,
    bevelSegments: 4,
    curveSegments: 24,
  });
  rimGeo.translate(0, 0, -0.024);
  const rimMesh = new THREE.Mesh(rimGeo, bodyMat);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  upperAssembly.add(rimMesh);
  disposables.push(rimGeo);

  // 2. Internal Curved UV Optical Diffuser Tubes + Perimeter LED Ring
  const leftRibCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.27, headCenterY - 0.45, 0),
    new THREE.Vector3(-0.145, headCenterY, 0),
    new THREE.Vector3(-0.27, headCenterY + 0.45, 0),
  ]);
  const rightRibCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.27, headCenterY - 0.45, 0),
    new THREE.Vector3(0.145, headCenterY, 0),
    new THREE.Vector3(0.27, headCenterY + 0.45, 0),
  ]);
  const centerBridgeTop = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.34, headCenterY + 0.22, 0),
    new THREE.Vector3(0, headCenterY + 0.14, 0),
    new THREE.Vector3(0.34, headCenterY + 0.22, 0),
  ]);
  const centerBridgeBot = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.34, headCenterY - 0.22, 0),
    new THREE.Vector3(0, headCenterY - 0.14, 0),
    new THREE.Vector3(0.34, headCenterY - 0.22, 0),
  ]);

  const leftRibGeo = new THREE.TubeGeometry(leftRibCurve, 32, 0.0095, 8, false);
  const rightRibGeo = new THREE.TubeGeometry(rightRibCurve, 32, 0.0095, 8, false);
  const bridgeTopGeo = new THREE.TubeGeometry(centerBridgeTop, 24, 0.007, 8, false);
  const bridgeBotGeo = new THREE.TubeGeometry(centerBridgeBot, 24, 0.007, 8, false);

  const uvOpticalGroup = new THREE.Group();
  const leftRib = new THREE.Mesh(leftRibGeo, uvTubeMat);
  const rightRib = new THREE.Mesh(rightRibGeo, uvTubeMat);
  const bridgeTop = new THREE.Mesh(bridgeTopGeo, uvTubeMat);
  const bridgeBot = new THREE.Mesh(bridgeBotGeo, uvTubeMat);
  uvOpticalGroup.add(leftRib, rightRib, bridgeTop, bridgeBot);

  const uvOuterPts = createSuperellipsePoints(
    rxInner + 0.004,
    ryInner + 0.004,
    2.8,
    56,
    headCenterY
  );
  const uvInnerPts = createSuperellipsePoints(
    rxInner - 0.013,
    ryInner - 0.013,
    2.8,
    56,
    headCenterY
  );
  const uvShape = new THREE.Shape(uvOuterPts);
  uvShape.holes.push(new THREE.Path(uvInnerPts.reverse()));
  const uvRingGeo = new THREE.ExtrudeGeometry(uvShape, {
    depth: 0.02,
    bevelEnabled: false,
  });
  uvRingGeo.translate(0, 0, -0.01);
  const uvRingMesh = new THREE.Mesh(uvRingGeo, uvRingMat);
  uvOpticalGroup.add(uvRingMesh);

  // Subtle Soft Blue Volumetric Glow Plane inside head
  const auraGeo = new THREE.PlaneGeometry(0.84, 1.08);
  const auraMat = new THREE.MeshBasicMaterial({
    map: blueAuraTex,
    transparent: true,
    opacity: initialOpts.uvMode ? 0.22 : 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const auraMesh = new THREE.Mesh(auraGeo, auraMat);
  auraMesh.position.set(0, headCenterY, 0);
  uvOpticalGroup.add(auraMesh);

  upperAssembly.add(uvOpticalGroup);
  disposables.push(
    leftRibGeo,
    rightRibGeo,
    bridgeTopGeo,
    bridgeBotGeo,
    uvRingGeo,
    auraGeo,
    auraMat
  );

  // 3. Three-Layer Diamond Metallic Safety Meshes (front guard, 3000V core, rear guard)
  const frontMesh = createDiamondGridInstancedMesh(
    rxInner - 0.008,
    ryInner - 0.008,
    headCenterY,
    0.095,
    0.0032,
    outerSteelMat
  );
  frontMesh.position.z = 0.023;
  upperAssembly.add(frontMesh);

  const coreMesh = createDiamondGridInstancedMesh(
    rxInner - 0.012,
    ryInner - 0.012,
    headCenterY,
    0.068,
    0.0024,
    coreSteelMat
  );
  coreMesh.position.z = 0;
  upperAssembly.add(coreMesh);

  const rearMesh = createDiamondGridInstancedMesh(
    rxInner - 0.008,
    ryInner - 0.008,
    headCenterY,
    0.095,
    0.0032,
    outerSteelMat
  );
  rearMesh.position.z = -0.023;
  upperAssembly.add(rearMesh);

  disposables.push(frontMesh.geometry, coreMesh.geometry, rearMesh.geometry);

  // 4. CAD Alignment Guide Rails (only visible when exploded into parts!)
  const guideRailsGroup = new THREE.Group();
  const railGeo = new THREE.CylinderGeometry(0.0022, 0.0022, 0.72, 6);
  railGeo.rotateX(Math.PI / 2);
  const railCorners: [number, number][] = [
    [-0.27, headCenterY + 0.34],
    [0.27, headCenterY + 0.34],
    [-0.27, headCenterY - 0.34],
    [0.27, headCenterY - 0.34],
  ];
  railCorners.forEach(([rx, ry]) => {
    const rail = new THREE.Mesh(railGeo, guideRailMat);
    rail.position.set(rx, ry, 0);
    guideRailsGroup.add(rail);
  });
  guideRailsGroup.visible = initialOpts.exploded;
  upperAssembly.add(guideRailsGroup);
  disposables.push(railGeo);

  // 5. Dynamic Blue Electrostatic Micro-Arc Filament (moves with coreMesh)
  const arcCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.14, headCenterY - 0.04, 0.004),
    new THREE.Vector3(-0.04, headCenterY + 0.03, 0.005),
    new THREE.Vector3(0.05, headCenterY - 0.02, 0.005),
    new THREE.Vector3(0.15, headCenterY + 0.05, 0.004),
  ]);
  const arcGeo = new THREE.TubeGeometry(arcCurve, 24, 0.0045, 6, false);
  const arcMesh = new THREE.Mesh(arcGeo, sparkMat);
  upperAssembly.add(arcMesh);
  disposables.push(arcGeo);

  // 6. Sculpted Neck Collar & Ergonomic Cylindrical Handle
  const handleProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.16),
    new THREE.Vector2(0.068, 0.16),
    new THREE.Vector2(0.072, 0.22),
    new THREE.Vector2(0.071, 0.72),
    new THREE.Vector2(0.088, 0.88),
    new THREE.Vector2(0.138, 1.01),
    new THREE.Vector2(0.095, 1.04),
    new THREE.Vector2(0.001, 1.04),
  ];
  const handleGeo = new THREE.LatheGeometry(handleProfile, 40);
  const handleMesh = new THREE.Mesh(handleGeo, bodyMat);
  handleMesh.castShadow = true;
  handleMesh.receiveShadow = true;
  upperAssembly.add(handleMesh);
  disposables.push(handleGeo);

  // 7. Front & Rear Soft-Touch Rubber Grip Strips (separate forward & backward independently!)
  const gripGeo = new THREE.CapsuleGeometry(0.042, 0.34, 8, 16);
  const frontGrip = new THREE.Mesh(gripGeo, gripMat);
  frontGrip.position.set(0, 0.44, 0.038);
  frontGrip.scale.set(0.95, 1, 0.32);

  const backGrip = new THREE.Mesh(gripGeo, gripMat);
  backGrip.position.set(0, 0.44, -0.038);
  backGrip.scale.set(0.95, 1, 0.32);

  upperAssembly.add(frontGrip, backGrip);
  disposables.push(gripGeo);

  // 8. Internal Hardware Revealed in Exploded View: 1200mAh 18650 Lithium Battery + 3000V Step-Up PCB
  const batteryGroup = new THREE.Group();
  const cellBodyGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.27, 24);
  const cellBody = new THREE.Mesh(cellBodyGeo, batteryWrapMat);
  const cellCapGeo = new THREE.CylinderGeometry(0.037, 0.037, 0.022, 24);
  const cellTopCap = new THREE.Mesh(cellCapGeo, outerSteelMat);
  cellTopCap.position.y = 0.138;
  const cellBotCap = new THREE.Mesh(cellCapGeo, outerSteelMat);
  cellBotCap.position.y = -0.138;
  const cellPinGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.012, 16);
  const cellPin = new THREE.Mesh(cellPinGeo, goldMat);
  cellPin.position.y = 0.152;
  batteryGroup.add(cellBody, cellTopCap, cellBotCap, cellPin);
  batteryGroup.position.set(0, 0.46, 0);
  batteryGroup.scale.setScalar(0.001);
  batteryGroup.visible = initialOpts.exploded;
  upperAssembly.add(batteryGroup);
  disposables.push(cellBodyGeo, cellCapGeo, cellPinGeo);

  const pcbGroup = new THREE.Group();
  const boardGeo = new THREE.BoxGeometry(0.072, 0.2, 0.014);
  const boardMesh = new THREE.Mesh(boardGeo, pcbBoardMat);
  const coilGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.056, 18);
  const coilMesh = new THREE.Mesh(coilGeo, copperMat);
  coilMesh.position.set(0, 0.038, 0.02);
  const capGeo = new THREE.CapsuleGeometry(0.013, 0.034, 6, 12);
  const cap1 = new THREE.Mesh(capGeo, capacitorMat);
  cap1.position.set(-0.018, -0.045, 0.018);
  const cap2 = new THREE.Mesh(capGeo, capacitorMat);
  cap2.position.set(0.018, -0.045, 0.018);
  const padGeo = new THREE.BoxGeometry(0.016, 0.024, 0.018);
  const goldPadL = new THREE.Mesh(padGeo, goldMat);
  goldPadL.position.set(-0.018, -0.095, 0);
  const goldPadR = new THREE.Mesh(padGeo, goldMat);
  goldPadR.position.set(0.018, -0.095, 0);
  pcbGroup.add(boardMesh, coilMesh, cap1, cap2, goldPadL, goldPadR);
  pcbGroup.position.set(0, 0.72, 0);
  pcbGroup.scale.setScalar(0.001);
  pcbGroup.visible = initialOpts.exploded;
  upperAssembly.add(pcbGroup);
  disposables.push(boardGeo, coilGeo, capGeo, padGeo);

  // 9. 4 Emerald Battery Indicator LEDs
  const ledGeo = new THREE.SphereGeometry(0.007, 10, 10);
  const ledsInstanced = new THREE.InstancedMesh(ledGeo, ledDotMat, 4);
  for (let i = 0; i < 4; i++) {
    _dummy.position.set(0, 0.72 + i * 0.032, 0.071);
    _dummy.quaternion.identity();
    _dummy.scale.set(1, 1, 0.55);
    _dummy.updateMatrix();
    ledsInstanced.setMatrixAt(i, _dummy.matrix);
  }
  ledsInstanced.instanceMatrix.needsUpdate = true;
  upperAssembly.add(ledsInstanced);
  disposables.push(ledGeo);

  // 10. Side Safety Slide Switch
  const switchGeo = new THREE.BoxGeometry(0.022, 0.088, 0.034);
  const sideSwitch = new THREE.Mesh(switchGeo, switchMat);
  sideSwitch.position.set(0.076, 0.62, 0);
  upperAssembly.add(sideSwitch);
  disposables.push(switchGeo);

  // 11. Weighted Cylindrical USB Charging Dock + Gold Pogo Contacts (flush on plinth at y = 0)
  const dockGroup = new THREE.Group();
  const dockProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.165, 0.0),
    new THREE.Vector2(0.175, 0.014),
    new THREE.Vector2(0.168, 0.21),
    new THREE.Vector2(0.158, 0.228),
    new THREE.Vector2(0.084, 0.228),
    new THREE.Vector2(0.08, 0.14),
    new THREE.Vector2(0.001, 0.14),
  ];
  const dockGeo = new THREE.LatheGeometry(dockProfile, 48);
  const dockMesh = new THREE.Mesh(dockGeo, dockMat);
  dockMesh.castShadow = true;
  dockMesh.receiveShadow = true;
  dockGroup.add(dockMesh);

  // Gold spring pogo pins inside dock socket (revealed as upperAssembly lifts up in exploded view!)
  const pogoGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.036, 10);
  const pogoL = new THREE.Mesh(pogoGeo, goldMat);
  pogoL.position.set(-0.022, 0.152, 0);
  const pogoR = new THREE.Mesh(pogoGeo, goldMat);
  pogoR.position.set(0.022, 0.152, 0);
  dockGroup.add(pogoL, pogoR);

  const dockPinGeo = new THREE.SphereGeometry(0.006, 8, 8);
  const dockPin = new THREE.Mesh(dockPinGeo, uvTubeMat);
  dockPin.position.set(0, 0.085, 0.168);
  dockGroup.add(dockPin);

  const cableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.035, -0.165),
    new THREE.Vector3(0.08, 0.018, -0.34),
    new THREE.Vector3(0.28, 0.012, -0.46),
    new THREE.Vector3(0.46, 0.012, -0.32),
  ]);
  const cableGeo = new THREE.TubeGeometry(cableCurve, 28, 0.011, 8, false);
  const cableMesh = new THREE.Mesh(cableGeo, cableMat);
  dockGroup.add(cableMesh);

  productRoot.add(dockGroup);
  disposables.push(dockGeo, pogoGeo, dockPinGeo, cableGeo);

  // Subtle GPU Bloom Post-Processing (high threshold 1.05 so ONLY glowing UV filaments get delicate bloom)
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  if (!isSoftwareGl) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      initialOpts.uvMode ? 0.22 : 0.06,
      0.34,
      1.05
    );
    composer.addPass(bloomPass);
  }

  let targetFinish: ModelFinishId = initialOpts.finish;
  let curExploded = targetExploded ? 1 : 0;
  let curUv = targetUvMode ? 1 : 0;
  let resettingCamera = false;
  let rafId = 0;
  let disposed = false;
  let contextLost = false;
  let isVisible = true;
  let loopActive = false;
  const clock = new THREE.Clock();

  const onContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
  };
  const onContextRestored = () => {
    contextLost = false;
  };
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);
  renderer.domElement.addEventListener(
    'webglcontextrestored',
    onContextRestored
  );

  const resize = () => {
    if (disposed || !container) return;
    const w = Math.max(container.clientWidth, 240);
    const h = Math.max(container.clientHeight, 240);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    if (composer) {
      composer.setSize(w, h);
    }
    if (bloomPass) {
      bloomPass.resolution.set(w, h);
    }
  };

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          rafId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          rafId = window.setTimeout(cb, 80);
        }
      };
      rafId = window.setTimeout(poll, 5);
    } else {
      rafId = window.setTimeout(cb, 80);
    }
  }

  const tick = () => {
    if (disposed) return;
    if (!isVisible || document.hidden) {
      loopActive = false;
      return;
    }
    if (contextLost) {
      rafId = requestAnimationFrame(tick);
      return;
    }

    const dt = Math.min(clock.getDelta(), 0.08);
    const elapsed = clock.getElapsedTime();

    curExploded = THREE.MathUtils.damp(
      curExploded,
      targetExploded ? 1 : 0,
      7.2,
      dt
    );
    curUv = THREE.MathUtils.damp(curUv, targetUvMode ? 1 : 0, 7.2, dt);

    // 1. Lift racket cleanly out of the grounded charging dock (revealing gold pogo socket pins!)
    upperAssembly.position.y = curExploded * 0.24;

    // 2. 5-Layer Z-Axis Head Architectural Separation
    frontMesh.position.z = 0.023 + curExploded * 0.36;
    uvOpticalGroup.position.z = curExploded * 0.19;
    rimMesh.position.z = 0;
    coreMesh.position.z = -curExploded * 0.17;
    arcMesh.position.z = coreMesh.position.z;
    rearMesh.position.z = -0.023 - curExploded * 0.34;

    // Subtle CAD alignment guide rails fade in only during exploded inspection
    guideRailsGroup.visible = curExploded > 0.03;
    guideRailMat.opacity = curExploded * 0.42;

    // 3. Handle & Internal Hardware Separation (Grip shells split F/B, Battery & HV PCB slide out L/R)
    frontGrip.position.z = 0.038 + curExploded * 0.22;
    backGrip.position.z = -0.038 - curExploded * 0.22;
    ledsInstanced.position.z = curExploded * 0.28;
    sideSwitch.position.x = 0.076 + curExploded * 0.16;

    const showInternals = curExploded > 0.03;
    batteryGroup.visible = showInternals;
    pcbGroup.visible = showInternals;
    const internalScale = Math.max(0.001, Math.min(1, curExploded * 1.15));
    batteryGroup.scale.setScalar(internalScale);
    pcbGroup.scale.setScalar(internalScale);
    batteryGroup.position.set(
      curExploded * 0.24,
      0.46,
      curExploded * 0.16
    );
    batteryGroup.rotation.y = curExploded * 0.35;
    pcbGroup.position.set(
      -curExploded * 0.24,
      0.72,
      curExploded * 0.16
    );
    pcbGroup.rotation.y = -curExploded * 0.28;

    // Gently elevate camera target vertically when exploded so tall stack stays centered
    if (!userInteracting && !resettingCamera) {
      controls.target.y = THREE.MathUtils.lerp(
        defaultTarget.y,
        defaultTarget.y + 0.12,
        curExploded
      );
    }

    // Smoothly interpolate PBR finish materials
    const spec = FINISH_SPECS[targetFinish];
    _targetBodyColor.setHex(spec.bodyColor);
    _targetGripColor.setHex(spec.gripColor);
    _targetDockColor.setHex(spec.dockColor);
    _targetCableColor.setHex(spec.cableColor);

    bodyMat.color.lerp(_targetBodyColor, 1 - Math.exp(-9 * dt));
    bodyMat.roughness = THREE.MathUtils.damp(
      bodyMat.roughness,
      spec.bodyRoughness,
      9,
      dt
    );
    bodyMat.metalness = THREE.MathUtils.damp(
      bodyMat.metalness,
      spec.bodyMetalness,
      9,
      dt
    );
    bodyMat.clearcoat = THREE.MathUtils.damp(
      bodyMat.clearcoat,
      spec.bodyClearcoat,
      9,
      dt
    );
    gripMat.color.lerp(_targetGripColor, 1 - Math.exp(-9 * dt));
    dockMat.color.lerp(_targetDockColor, 1 - Math.exp(-9 * dt));
    cableMat.color.lerp(_targetCableColor, 1 - Math.exp(-9 * dt));

    // Smoothly shift studio ambiance when Blue UV Light is active
    _targetBgColor.setHex(resolveDesiredBgHex());
    if (scene.background instanceof THREE.Color) {
      scene.background.lerp(_targetBgColor, 1 - Math.exp(-7 * dt));
    }
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.lerp(_targetBgColor, 1 - Math.exp(-7 * dt));
    }
    const desiredPlinthHex = targetUvMode
      ? 0x131a2c
      : targetTheme === 'dark'
        ? 0x191f2d
        : 0xdbe1eb;
    _targetPlinthColor.setHex(desiredPlinthHex);
    plinthMat.color.lerp(_targetPlinthColor, 1 - Math.exp(-7 * dt));

    // Refined Blue UV Light Emission (clearly illuminates blue tubes without blinding the frame)
    const pulse = 0.94 + 0.06 * Math.sin(elapsed * 2.8);
    uvRingMat.emissiveIntensity = 0.06 + curUv * 1.15 * pulse;
    uvTubeMat.emissiveIntensity = 0.04 + curUv * 1.45 * pulse;
    coreSteelMat.emissiveIntensity = curUv * 0.2;
    auraMat.opacity = curUv * (0.2 + 0.04 * Math.sin(elapsed * 2.4));
    blueUvFrontLight.intensity = curUv * 1.45 * pulse;
    blueUvBackLight.intensity = curUv * 1.25 * pulse;

    keyLight.intensity = THREE.MathUtils.lerp(1.85, 1.48, curUv);
    hemiLight.intensity = THREE.MathUtils.lerp(0.62, 0.48, curUv);

    if (bloomPass) {
      bloomPass.strength = 0.06 + curUv * 0.16;
    }

    const sparkPulse =
      curUv > 0.25
        ? Math.max(0, Math.sin(elapsed * 14) * Math.sin(elapsed * 5.8))
        : 0;
    sparkMat.opacity = curUv * (0.14 + sparkPulse * 0.5);

    if (!prefersReduced) {
      if (!userInteracting && !controls.autoRotate && !isSoftwareGl) {
        controls.autoRotate = true;
      }
    }

    if (resettingCamera) {
      camera.position.lerp(defaultCamPos, 1 - Math.exp(-7 * dt));
      controls.target.lerp(defaultTarget, 1 - Math.exp(-7 * dt));
      if (camera.position.distanceTo(defaultCamPos) < 0.02) {
        camera.position.copy(defaultCamPos);
        controls.target.copy(defaultTarget);
        resettingCamera = false;
      }
    }

    controls.update();
    if (composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      rafId = requestAnimationFrame(tick);
    }
  };

  const startLoop = () => {
    if (disposed || loopActive || !isVisible || document.hidden) return;
    loopActive = true;
    clock.getDelta();
    rafId = requestAnimationFrame(tick);
  };

  const onVisibilityChange = () => {
    if (!document.hidden) startLoop();
  };

  const intersectionObserver =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entries) => {
            const entry = entries[0];
            if (!entry) return;
            isVisible = entry.isIntersecting;
            if (isVisible) startLoop();
          },
          { threshold: 0.01 }
        )
      : null;
  intersectionObserver?.observe(container);
  document.addEventListener('visibilitychange', onVisibilityChange);

  startLoop();

  return {
    setFinish: (finish) => {
      targetFinish = finish;
    },
    setUvMode: (enabled) => {
      targetUvMode = enabled;
    },
    setExploded: (enabled) => {
      targetExploded = enabled;
    },
    setTheme: (theme) => {
      targetTheme = theme;
    },
    resetCamera: () => {
      resettingCamera = true;
      startLoop();
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(rafId);
      intersectionObserver?.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('end', onControlEnd);
      controls.dispose();
      composer?.dispose();
      renderer.domElement.removeEventListener(
        'webglcontextlost',
        onContextLost
      );
      renderer.domElement.removeEventListener(
        'webglcontextrestored',
        onContextRestored
      );
      disposables.forEach((item) => item.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}

import * as THREE from 'three';

export type BallVariant =
  | 'MIRROR_TROPHY_BALL'
  | 'SILVER_SPURS'
  | 'BLACK_SPURS'
  | 'FIESTA_CLASSIC'
  | 'PRO_ORANGE';

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();

export function detectSoftwareGl(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

// =========================================================================
// PROCEDURAL STUDIO HDRI ENVIRONMENT MAP (SPURS SILVER, BLACK & FIESTA)
// =========================================================================
function createStudioEnvMap(
  renderer: THREE.WebGLRenderer,
  disposables: Array<{ dispose: () => void }>,
  isSoftwareGl = false
): THREE.Texture {
  const W = isSoftwareGl ? 256 : 512;
  const H = isSoftwareGl ? 128 : 256;
  const sx = W / 1024;
  const sy = H / 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Sleek Obsidian-Black & Gunmetal-Silver Studio Walls
  const wallGrad = ctx.createLinearGradient(0, 0, 0, H);
  wallGrad.addColorStop(0, '#040507');
  wallGrad.addColorStop(0.5, '#121720');
  wallGrad.addColorStop(1, '#020304');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, W, H);

  const addSoftbox = (
    x: number,
    y: number,
    w: number,
    h: number,
    color: string
  ) => {
    const px = x * sx;
    const py = y * sy;
    const pw = w * sx;
    const ph = h * sy;
    const grad = ctx.createLinearGradient(px, py, px + pw, py + ph);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(px, py, pw, ph);
  };

  // Overhead Crisp White Key Softbox
  addSoftbox(95, 16, 834, 82, 'rgba(255, 255, 255, 0.96)');
  // Front-Hemisphere Diagonal Studio Light Bands (dark gaps create liquid-silver chrome contrast)
  addSoftbox(140, 130, 175, 95, 'rgba(241, 245, 249, 0.85)');
  addSoftbox(430, 115, 125, 115, 'rgba(203, 213, 225, 0.64)');
  addSoftbox(665, 135, 185, 95, 'rgba(248, 250, 252, 0.82)');
  // Upper-Left Platinum Specular Flare Softbox
  addSoftbox(28, 72, 130, 265, 'rgba(241, 245, 249, 0.95)');
  // Right Brushed Chrome-Silver Rim Strip
  addSoftbox(852, 88, 128, 295, 'rgba(203, 213, 225, 0.92)');
  // Secondary Cool Platinum Catchlight Ribbons
  addSoftbox(290, 175, 95, 180, 'rgba(226, 232, 240, 0.62)');
  addSoftbox(640, 175, 95, 180, 'rgba(226, 232, 240, 0.56)');
  // Subtle Spurs Fiesta Side Rim Reflections (Teal & Pink)
  addSoftbox(190, 290, 110, 140, 'rgba(0, 178, 169, 0.34)');
  addSoftbox(720, 290, 110, 140, 'rgba(239, 66, 111, 0.34)');
  // Chrome Silver Floor Bounce Strip
  addSoftbox(130, 405, 764, 56, 'rgba(196, 206, 212, 0.62)');

  const eqTex = new THREE.CanvasTexture(canvas);
  eqTex.mapping = THREE.EquirectangularReflectionMapping;
  eqTex.colorSpace = THREE.SRGBColorSpace;

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();
  const envTarget = pmremGenerator.fromEquirectangular(eqTex);
  eqTex.dispose();
  pmremGenerator.dispose();
  disposables.push(envTarget);

  return envTarget.texture;
}

// =========================================================================
// PROCEDURAL 3D BASKETBALL & SPURS UNIFORM TEXTURE GENERATOR
// =========================================================================
export function build3DBasketballTextures(
  variant: BallVariant,
  maxAnisotropy = 4
): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const W = 512;
  const H = 256;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = W;
  colorCanvas.height = H;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = W;
  bumpCanvas.height = H;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = W;
  roughCanvas.height = H;
  const rCtx = roughCanvas.getContext('2d')!;

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, W, H);
  rCtx.fillStyle = variant === 'PRO_ORANGE' ? '#929292' : '#404040';
  rCtx.fillRect(0, 0, W, H);

  if (variant === 'MIRROR_TROPHY_BALL') {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#FFFBEB');
    grad.addColorStop(0.32, '#FDE047');
    grad.addColorStop(0.68, '#D97706');
    grad.addColorStop(1, '#92400E');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    rCtx.fillStyle = '#242424';
    rCtx.fillRect(0, 0, W, H);
  } else if (variant === 'SILVER_SPURS') {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.32, '#DCE3E8');
    grad.addColorStop(0.68, '#9AA6B2');
    grad.addColorStop(1, '#CBD5E1');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  } else if (variant === 'BLACK_SPURS') {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#3F3F46');
    grad.addColorStop(0.45, '#09090B');
    grad.addColorStop(1, '#18181B');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  } else if (variant === 'FIESTA_CLASSIC') {
    const gTeal = ctx.createLinearGradient(0, 0, W / 3, H);
    gTeal.addColorStop(0, '#2DD4BF');
    gTeal.addColorStop(0.5, '#00B2A9');
    gTeal.addColorStop(1, '#0F766E');
    ctx.fillStyle = gTeal;
    ctx.fillRect(0, 0, W / 3, H);

    const gPink = ctx.createLinearGradient(W / 3, 0, (W * 2) / 3, H);
    gPink.addColorStop(0, '#FB7185');
    gPink.addColorStop(0.5, '#EF426F');
    gPink.addColorStop(1, '#BE185D');
    ctx.fillStyle = gPink;
    ctx.fillRect(W / 3, 0, W / 3, H);

    const gGold = ctx.createLinearGradient((W * 2) / 3, 0, W, H);
    gGold.addColorStop(0, '#FEF08A');
    gGold.addColorStop(0.5, '#FFCD00');
    gGold.addColorStop(1, '#CA8A04');
    ctx.fillStyle = gGold;
    ctx.fillRect((W * 2) / 3, 0, W / 3 + 2, H);
  } else {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#F97316');
    grad.addColorStop(0.45, '#C2410C');
    grad.addColorStop(1, '#7C2D12');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  // Subtle micro-pebble grain on basketball panels
  for (let i = 0; i < 1100; i++) {
    const px = (i * 73) % W;
    const py = (i * 137) % H;
    const pr = 1.1 + (i % 3) * 0.45;
    bCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(20,20,20,0.18)';
    bCtx.beginPath();
    bCtx.arc(px, py, pr, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Crisp Deep Recessed Basketball Seams
  const drawSeams = (
    c: CanvasRenderingContext2D,
    strokeColor: string,
    lineWidth: number
  ) => {
    c.save();
    c.strokeStyle = strokeColor;
    c.lineWidth = lineWidth;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(0, H * 0.5);
    c.lineTo(W, H * 0.5);
    c.moveTo(W * 0.25, 0);
    c.lineTo(W * 0.25, H);
    c.moveTo(W * 0.75, 0);
    c.lineTo(W * 0.75, H);
    c.stroke();

    c.beginPath();
    c.ellipse(W * 0.25, H * 0.5, 86, 118, 0, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.ellipse(W * 0.75, H * 0.5, 86, 118, 0, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  };

  if (variant === 'MIRROR_TROPHY_BALL') {
    drawSeams(ctx, '#FFFBEB', 8);
    drawSeams(bCtx, '#FFFFFF', 12);
    drawSeams(rCtx, '#121212', 10);
  } else {
    const seamColor = variant === 'BLACK_SPURS' ? '#DCE3EA' : '#050507';
    drawSeams(ctx, seamColor, 13);
    drawSeams(bCtx, '#000000', 16);
    drawSeams(rCtx, '#F0F0F0', 13);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  return { map, bumpMap, roughnessMap };
}

function createBrushedPebbleReliefTextures(
  maxAnisotropy = 4
): {
  colorMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = S;
  colorCanvas.height = S;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = S;
  bumpCanvas.height = S;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = S;
  roughCanvas.height = S;
  const rCtx = roughCanvas.getContext('2d')!;

  // Diagonal Brushed Metallic Silver-Slate Base Tone (Rich 3D Contrast, Never Flat White)
  const metalGrad = cCtx.createLinearGradient(0, 0, S, S);
  metalGrad.addColorStop(0, '#D8E0EA');
  metalGrad.addColorStop(0.28, '#93A0AF');
  metalGrad.addColorStop(0.56, '#E2E8F0');
  metalGrad.addColorStop(0.82, '#7D8A99');
  metalGrad.addColorStop(1, '#CBD5E1');
  cCtx.fillStyle = metalGrad;
  cCtx.fillRect(0, 0, S, S);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, S, S);
  rCtx.fillStyle = '#474747';
  rCtx.fillRect(0, 0, S, S);

  // Fine horizontal brushed-metal micro-grain across all 3 maps
  for (let y = 0; y < S; y += 2) {
    const shade = 104 + ((y * 23) % 44);
    bCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
    bCtx.fillRect(0, y, S, 1);
    const rShade = 56 + ((y * 17) % 34);
    rCtx.fillStyle = `rgb(${rShade},${rShade},${rShade})`;
    rCtx.fillRect(0, y, S, 1);
    cCtx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.09)';
    cCtx.fillRect(0, y, S, 1);
  }

  // Subtle micro-pebble relief dots
  for (let i = 0; i < 1100; i++) {
    const x = (i * 53) % S;
    const y = (i * 97) % S;
    const rad = 0.9 + (i % 3) * 0.45;
    bCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.32)' : 'rgba(16,16,16,0.3)';
    bCtx.beginPath();
    bCtx.arc(x, y, rad, 0, Math.PI * 2);
    bCtx.fill();

    cCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
    cCtx.beginPath();
    cCtx.arc(x, y, rad, 0, Math.PI * 2);
    cCtx.fill();
  }

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.wrapT = THREE.RepeatWrapping;
  colorMap.repeat.set(0.55, 0.55);
  colorMap.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1.6, 1.6);
  bumpMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1.6, 1.6);
  roughnessMap.anisotropy = maxAnisotropy;

  return { colorMap, bumpMap, roughnessMap };
}

function createSoftRadialTexture(
  stops: Array<[number, string]>,
  size = 128
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  stops.forEach(([offset, color]) => grad.addColorStop(offset, color));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface SharedTrophyAssets {
  step1Geo: THREE.CylinderGeometry;
  ringBandGeo: THREE.CylinderGeometry;
  step2Geo: THREE.CylinderGeometry;
  step3Geo: THREE.CylinderGeometry;
  colGeo: THREE.CylinderGeometry;
  topRimGeo: THREE.TorusGeometry;
  botRimGeo: THREE.TorusGeometry;
  strutGeos: THREE.TubeGeometry[];
  crownGeo: THREE.SphereGeometry;
  crownBallTex: {
    map: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
  };
}

function createSharedTrophyAssets(
  maxAniso: number,
  disposables: Array<{ dispose: () => void }>,
  isSoftwareGl = false
): SharedTrophyAssets {
  const radialSegs = isSoftwareGl ? 24 : 36;
  const step1Geo = new THREE.CylinderGeometry(1.18, 1.26, 0.22, radialSegs);
  const ringBandGeo = new THREE.CylinderGeometry(1.2, 1.2, 0.08, radialSegs);
  const step2Geo = new THREE.CylinderGeometry(0.94, 1.02, 0.2, radialSegs);
  const step3Geo = new THREE.CylinderGeometry(0.72, 0.8, 0.18, radialSegs);
  const colGeo = new THREE.CylinderGeometry(0.48, 0.23, 2.55, isSoftwareGl ? 20 : 28);
  const topRimGeo = new THREE.TorusGeometry(0.62, 0.036, 10, radialSegs);
  const botRimGeo = new THREE.TorusGeometry(0.29, 0.03, 10, radialSegs);

  const strutGeos: THREE.TubeGeometry[] = [];
  const strutCount = isSoftwareGl ? 7 : 9;
  for (let i = 0; i < strutCount; i++) {
    const baseAngle = (i / strutCount) * Math.PI * 2;
    [-1, 1].forEach(dir => {
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= 10; s++) {
        const frac = s / 10;
        const y = -1.35 + frac * 2.7;
        const r = 0.29 + frac * 0.33;
        const ang = baseAngle + dir * frac * 1.15;
        pts.push(new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, isSoftwareGl ? 10 : 14, 0.022, 6, false);
      strutGeos.push(tubeGeo);
    });
  }

  const crownGeo = new THREE.SphereGeometry(0.88, radialSegs, isSoftwareGl ? 20 : 28);
  const crownBallTex = build3DBasketballTextures('MIRROR_TROPHY_BALL', maxAniso);

  disposables.push(
    step1Geo,
    ringBandGeo,
    step2Geo,
    step3Geo,
    colGeo,
    topRimGeo,
    botRimGeo,
    ...strutGeos,
    crownGeo,
    crownBallTex.map,
    crownBallTex.bumpMap,
    crownBallTex.roughnessMap
  );

  return {
    step1Geo,
    ringBandGeo,
    step2Geo,
    step3Geo,
    colGeo,
    topRimGeo,
    botRimGeo,
    strutGeos,
    crownGeo,
    crownBallTex,
  };
}

function createChampionshipRingTexture(
  year: string,
  maxAnisotropy = 4
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#09090B');
  grad.addColorStop(0.5, '#1E232B');
  grad.addColorStop(1, '#09090B');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 64);

  ctx.strokeStyle = '#C4CED4';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(0, 2, 512, 60);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 22px Impact, "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${year} NBA CHAMPIONS  •  SPURS`, 128, 33);
  ctx.fillText(`${year} NBA CHAMPIONS  •  SPURS`, 384, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createEtchedBackboardTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 320);

  // Ice-Silver Tempered Arena Glass Sheen
  const glassGrad = ctx.createLinearGradient(0, 0, 512, 320);
  glassGrad.addColorStop(0, 'rgba(241, 245, 249, 0.24)');
  glassGrad.addColorStop(0.5, 'rgba(196, 206, 212, 0.14)');
  glassGrad.addColorStop(1, 'rgba(15, 23, 42, 0.18)');
  ctx.fillStyle = glassGrad;
  ctx.fillRect(0, 0, 512, 320);

  // Outer Chrome-Silver Frame Border
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(12, 12, 488, 296);

  // Etched White & Silver Spurs Texas + U-Spur Crest Watermark
  ctx.save();
  ctx.translate(226, 22);
  ctx.scale(0.48, 0.48);
  ctx.fillStyle = 'rgba(248, 250, 252, 0.34)';
  ctx.strokeStyle = 'rgba(196, 206, 212, 0.65)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(44, 10);
  ctx.lineTo(68, 10);
  ctx.lineTo(68, 38);
  ctx.lineTo(104, 42);
  ctx.lineTo(112, 58);
  ctx.lineTo(105, 76);
  ctx.lineTo(82, 92);
  ctx.lineTo(68, 112);
  ctx.lineTo(54, 114);
  ctx.lineTo(44, 92);
  ctx.lineTo(26, 84);
  ctx.lineTo(12, 92);
  ctx.lineTo(4, 72);
  ctx.lineTo(24, 56);
  ctx.lineTo(44, 56);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(9, 11, 15, 0.72)';
  ctx.beginPath();
  ctx.moveTo(52, 24);
  ctx.lineTo(62, 24);
  ctx.lineTo(59, 50);
  ctx.lineTo(74, 50);
  ctx.lineTo(79, 24);
  ctx.lineTo(89, 24);
  ctx.lineTo(82, 62);
  ctx.lineTo(61, 62);
  ctx.lineTo(52, 86);
  ctx.lineTo(43, 86);
  ctx.lineTo(51, 62);
  ctx.lineTo(41, 62);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.font = '900 15px Impact, "Arial Black", sans-serif';
  ctx.fillStyle = 'rgba(226, 232, 240, 0.52)';
  ctx.textAlign = 'center';
  ctx.fillText('FROST BANK CENTER · TASK HUD', 256, 98);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createLarryOBrienTrophy(
  scale: number,
  isCenterHero: boolean,
  year: string,
  maxAniso: number,
  assets: SharedTrophyAssets,
  disposables: Array<{ dispose: () => void }>
): { group: THREE.Group; crownBall: THREE.Mesh } {
  const group = new THREE.Group();
  group.scale.setScalar(scale);

  // Sleek Mirror Championship Gold PBR Material (Clean Studio Finish)
  const mirrorGoldMat = new THREE.MeshStandardMaterial({
    color: isCenterHero ? 0xffe484 : 0xd9b343,
    metalness: 0.96,
    roughness: 0.09,
    envMapIntensity: 1.9,
    emissive: isCenterHero ? 0x422d04 : 0x221602,
    emissiveIntensity: isCenterHero ? 0.22 : 0.1,
  });

  const ringTex = createChampionshipRingTexture(year, maxAniso);
  const obsidianSilverBandMat = new THREE.MeshStandardMaterial({
    map: ringTex,
    metalness: 0.85,
    roughness: 0.18,
    envMapIntensity: 1.4,
  });
  disposables.push(ringTex);

  // 1. Stepped Circular Championship Pedestal Base
  const step1 = new THREE.Mesh(assets.step1Geo, mirrorGoldMat);
  step1.position.y = 0.11;
  const ringBand1 = new THREE.Mesh(assets.ringBandGeo, obsidianSilverBandMat);
  ringBand1.position.y = 0.11;
  const step2 = new THREE.Mesh(assets.step2Geo, mirrorGoldMat);
  step2.position.y = 0.32;
  const step3 = new THREE.Mesh(assets.step3Geo, mirrorGoldMat);
  step3.position.y = 0.51;
  group.add(step1, ringBand1, step2, step3);

  // 2. Sculpted Sleek Conical Backboard Column
  const solidColumn = new THREE.Mesh(assets.colGeo, mirrorGoldMat);
  solidColumn.position.set(-0.22, 1.85, 0);
  solidColumn.rotation.z = 0.09;
  group.add(solidColumn);

  // 3. Solid 3D Tubular Diamond-Lattice Net Basket
  const netGroup = new THREE.Group();
  netGroup.position.set(0.24, 2.0, 0.04);
  netGroup.rotation.z = -0.08;

  const topRimRing = new THREE.Mesh(assets.topRimGeo, mirrorGoldMat);
  topRimRing.rotation.x = Math.PI / 2;
  topRimRing.position.y = 1.35;

  const botRimRing = new THREE.Mesh(assets.botRimGeo, mirrorGoldMat);
  botRimRing.rotation.x = Math.PI / 2;
  botRimRing.position.y = -1.35;
  netGroup.add(topRimRing, botRimRing);

  assets.strutGeos.forEach(tubeGeo => {
    const tubeMesh = new THREE.Mesh(tubeGeo, mirrorGoldMat);
    netGroup.add(tubeMesh);
  });
  group.add(netGroup);

  // 4. Mirror Championship Gold Crown Basketball with Crisp Seams
  const crownMat = new THREE.MeshStandardMaterial({
    map: assets.crownBallTex.map,
    bumpMap: assets.crownBallTex.bumpMap,
    bumpScale: 0.075,
    roughnessMap: assets.crownBallTex.roughnessMap,
    color: 0xffe484,
    metalness: 0.96,
    roughness: 0.1,
    envMapIntensity: 1.9,
    emissive: 0x3b2602,
    emissiveIntensity: 0.16,
  });
  const crownBall = new THREE.Mesh(assets.crownGeo, crownMat);
  crownBall.position.set(0.28, 3.88, 0.05);
  group.add(crownBall);

  disposables.push(mirrorGoldMat, obsidianSilverBandMat, crownMat);

  return { group, crownBall };
}

// =========================================================================
// TRUE 3D EXTRUDED TEXAS + U-SPUR MONUMENT (STUDIO PBR BRUSHED SILVER & CHROME)
// =========================================================================
function create3DTexasSpursMonument(
  disposables: Array<{ dispose: () => void }>,
  maxAniso = 4
): THREE.Group {
  const group = new THREE.Group();

  const txShape = new THREE.Shape();
  txShape.moveTo(-0.5, 2.2);
  txShape.lineTo(0.45, 2.2);
  txShape.lineTo(0.45, 1.05);
  txShape.lineTo(1.75, 0.95);
  txShape.lineTo(2.05, 0.35);
  txShape.lineTo(1.85, -0.35);
  txShape.lineTo(0.95, -0.95);
  txShape.lineTo(0.45, -1.95);
  txShape.lineTo(-0.05, -2.05);
  txShape.lineTo(-0.45, -1.15);
  txShape.lineTo(-1.15, -0.85);
  txShape.lineTo(-1.75, -1.25);
  txShape.lineTo(-2.35, -0.45);
  txShape.lineTo(-1.45, 0.25);
  txShape.lineTo(-0.5, 0.25);
  txShape.closePath();

  const relief = createBrushedPebbleReliefTextures(maxAniso);
  disposables.push(relief.colorMap, relief.bumpMap, relief.roughnessMap);

  // 0. Dark Obsidian Drop Shadow Silhouette Behind Texas for Studio Separation
  const dropShadowGeo = new THREE.ExtrudeGeometry(txShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.22,
    bevelSegments: 3,
  });
  const dropShadowMat = new THREE.MeshBasicMaterial({
    color: 0x030407,
    transparent: true,
    opacity: 0.85,
  });
  const dropShadowMesh = new THREE.Mesh(dropShadowGeo, dropShadowMat);
  dropShadowMesh.position.set(0.18, -0.2, -0.42);
  group.add(dropShadowMesh);

  // 1. Gloss Obsidian Black Sculpted Outer Texas Bevel Frame
  const blackBevelGeo = new THREE.ExtrudeGeometry(txShape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.18,
    bevelSegments: 5,
  });
  const blackBevelMat = new THREE.MeshStandardMaterial({
    color: 0x07080b,
    metalness: 0.86,
    roughness: 0.18,
    envMapIntensity: 1.5,
  });
  const blackBevelMesh = new THREE.Mesh(blackBevelGeo, blackBevelMat);
  blackBevelMesh.position.z = -0.22;
  group.add(blackBevelMesh);

  // 2. Brushed Metallic Silver-White Texas Body with Subtle Micro-Pebble Relief & Crisp Bevel
  const whiteFaceGeo = new THREE.ExtrudeGeometry(txShape, {
    depth: 0.4,
    bevelEnabled: true,
    bevelThickness: 0.075,
    bevelSize: 0.048,
    bevelSegments: 4,
  });
  const whiteFaceMat = new THREE.MeshStandardMaterial({
    map: relief.colorMap,
    color: 0xc2ccd6,
    metalness: 0.55,
    roughness: 0.28,
    bumpMap: relief.bumpMap,
    bumpScale: 0.085,
    roughnessMap: relief.roughnessMap,
    envMapIntensity: 1.55,
  });
  const whiteFaceMesh = new THREE.Mesh(whiteFaceGeo, whiteFaceMat);
  whiteFaceMesh.position.z = -0.15;
  group.add(whiteFaceMesh);

  // 3. Raised 3D Dark Metallic Bevel + High-Polish Chrome Silver U-Spur Crest
  const spurShape = new THREE.Shape();
  spurShape.moveTo(-0.35, 1.35);
  spurShape.lineTo(0.05, 1.35);
  spurShape.lineTo(-0.08, 0.45);
  spurShape.lineTo(0.45, 0.45);
  spurShape.lineTo(0.62, 1.35);
  spurShape.lineTo(1.02, 1.35);
  spurShape.lineTo(0.78, 0.05);
  spurShape.lineTo(0.05, 0.05);
  spurShape.lineTo(-0.25, -0.75);
  spurShape.lineTo(-0.55, -0.75);
  spurShape.lineTo(-0.28, 0.05);
  spurShape.lineTo(-0.62, 0.05);
  spurShape.closePath();

  const spurShadowBevelGeo = new THREE.ExtrudeGeometry(spurShape, {
    depth: 0.3,
    bevelEnabled: true,
    bevelThickness: 0.068,
    bevelSize: 0.11,
    bevelSegments: 4,
  });
  const spurShadowMat = new THREE.MeshStandardMaterial({
    color: 0x050608,
    metalness: 0.9,
    roughness: 0.14,
    envMapIntensity: 1.7,
  });
  const spurShadowBevel = new THREE.Mesh(spurShadowBevelGeo, spurShadowMat);
  spurShadowBevel.position.set(0.25, -0.1, 0.2);
  group.add(spurShadowBevel);

  const spurSilverTopGeo = new THREE.ExtrudeGeometry(spurShape, {
    depth: 0.36,
    bevelEnabled: true,
    bevelThickness: 0.072,
    bevelSize: 0.042,
    bevelSegments: 4,
  });
  const spurSilverMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    metalness: 0.92,
    roughness: 0.09,
    envMapIntensity: 2.35,
    emissive: 0x1e293b,
    emissiveIntensity: 0.08,
  });
  const spurSilverTop = new THREE.Mesh(spurSilverTopGeo, spurSilverMat);
  spurSilverTop.position.set(0.25, -0.1, 0.24);
  group.add(spurSilverTop);

  // 4. Faceted 3D Chrome Silver Star Rowel Wheel at Base of Spur + Obsidian Hub
  const starShape = new THREE.Shape();
  for (let i = 0; i < 12; i++) {
    const r = i % 2 === 0 ? 0.48 : 0.19;
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) starShape.moveTo(x, y);
    else starShape.lineTo(x, y);
  }
  starShape.closePath();

  const rowelGeo = new THREE.ExtrudeGeometry(starShape, {
    depth: 0.26,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.032,
    bevelSegments: 3,
  });
  const rowelMesh = new THREE.Mesh(rowelGeo, spurSilverMat);
  rowelMesh.position.set(-0.22, -0.95, 0.27);
  group.add(rowelMesh);

  const rowelHubGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.32, 24);
  const rowelHub = new THREE.Mesh(rowelHubGeo, spurShadowMat);
  rowelHub.rotation.x = Math.PI / 2;
  rowelHub.position.set(-0.22, -0.95, 0.37);
  group.add(rowelHub);

  disposables.push(
    dropShadowGeo,
    dropShadowMat,
    blackBevelGeo,
    blackBevelMat,
    whiteFaceGeo,
    whiteFaceMat,
    spurShadowBevelGeo,
    spurShadowMat,
    spurSilverTopGeo,
    spurSilverMat,
    rowelGeo,
    rowelHubGeo
  );

  return group;
}

// =========================================================================
// STAGE 1A: FREESTANDING CHROME SILVER, BLACK & WHITE TEXAS SPURS CREST
// Pulled-back camera (middle ~55% frame), PBR studio rim light & orbiting 3D basketballs
// =========================================================================
export function mountVaultTriggerScene(
  container: HTMLDivElement
): { cleanup: () => void } {
  const isSoftwareGl = detectSoftwareGl();
  const width = container.clientWidth || window.innerWidth;
  const height = container.clientHeight || window.innerHeight;

  const scene = new THREE.Scene();

  const aspect = width / height;
  const portraitScale = aspect < 0.72 ? 0.72 / Math.max(0.42, aspect) : 1;
  const camera = new THREE.PerspectiveCamera(36, aspect, 0.1, 100);
  camera.position.set(0, 0.55 * (0.85 + 0.15 * portraitScale), 9.4 * portraitScale);
  camera.lookAt(0, 0.05, 0);

  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.24;
  renderer.setSize(width, height);
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));

  while (container.firstChild) container.removeChild(container.firstChild);
  container.appendChild(renderer.domElement);

  const disposables: Array<{ dispose: () => void }> = [];
  scene.environment = createStudioEnvMap(renderer, disposables, isSoftwareGl);

  // Top-Left Studio Rim Light + Key Light for Real 3D PBR Bevel Relief
  const topLeftRim = new THREE.DirectionalLight(0xf8fafc, 1.65);
  topLeftRim.position.set(-6.0, 6.8, 3.4);
  scene.add(topLeftRim);

  const keySpot = new THREE.SpotLight(0xffffff, 150, 40, Math.PI / 4.2, 0.65, 1.15);
  keySpot.position.set(-4.2, 7.6, 6.8);
  scene.add(keySpot);

  const sweepSpot = new THREE.SpotLight(0xffffff, 145, 28, Math.PI / 7, 0.75, 1.2);
  sweepSpot.position.set(-4.5, -3.5, 6.5);
  scene.add(sweepSpot);

  const rimLight = new THREE.PointLight(0xe2e8f0, 44, 26, 1.25);
  rimLight.position.set(4.8, 4.2, -3.4);
  scene.add(rimLight);

  const fiestaTealBounce = new THREE.PointLight(0x00b2a9, 18, 22, 1.35);
  fiestaTealBounce.position.set(-3.4, -1.2, 3.6);
  scene.add(fiestaTealBounce);

  const fiestaPinkRim = new THREE.PointLight(0xef426f, 16, 22, 1.35);
  fiestaPinkRim.position.set(3.4, -0.8, -2.8);
  scene.add(fiestaPinkRim);

  // Soft Chrome-Silver & Fiesta Radial Halo Behind Freestanding Spurs Crest
  const auraTex = createSoftRadialTexture([
    [0, 'rgba(226, 232, 240, 0.24)'],
    [0.34, 'rgba(148, 163, 184, 0.14)'],
    [0.64, 'rgba(0, 178, 169, 0.08)'],
    [1, 'rgba(0, 0, 0, 0)'],
  ], 256);
  const auraGeo = new THREE.PlaneGeometry(10.0, 10.0);
  const auraMat = new THREE.MeshBasicMaterial({
    map: auraTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.85,
  });
  const auraMesh = new THREE.Mesh(auraGeo, auraMat);
  auraMesh.position.set(0, 0.15, -2.4);
  scene.add(auraMesh);

  // Subtle Silver Mirror Floor Pool Directly Beneath Crest Reflection
  const poolTex = createSoftRadialTexture([
    [0, 'rgba(203, 213, 225, 0.34)'],
    [0.34, 'rgba(148, 163, 184, 0.16)'],
    [0.7, 'rgba(15, 23, 42, 0.08)'],
    [1, 'rgba(0, 0, 0, 0)'],
  ]);
  const poolGeo = new THREE.PlaneGeometry(5.6, 5.6);
  const poolMat = new THREE.MeshBasicMaterial({
    map: poolTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
  });
  const poolMesh = new THREE.Mesh(poolGeo, poolMat);
  poolMesh.rotation.x = -Math.PI / 2;
  poolMesh.position.set(0, -1.78, 0);
  scene.add(poolMesh);

  // Freestanding Spurs Crest Centered & Scaled Comfortably Inside Middle ~55% of Frame
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const crestShowcaseGroup = new THREE.Group();
  crestShowcaseGroup.position.y = 0.2;

  const crestEmblem = create3DTexasSpursMonument(disposables, maxAniso);
  crestEmblem.scale.setScalar(0.68);
  crestEmblem.position.set(0.05, 0.04, 0.0);
  crestShowcaseGroup.add(crestEmblem);

  // 5 Championship Platinum-Silver Diamonds Arcing Beneath the Spur Crest
  const diamondGeo = new THREE.OctahedronGeometry(0.062, 0);
  const diamondSilverMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    metalness: 0.96,
    roughness: 0.08,
    envMapIntensity: 2.0,
    emissive: 0x64748b,
    emissiveIntensity: 0.25,
  });
  const diamondCoords: Array<[number, number]> = [
    [-0.78, -1.26],
    [-0.39, -1.38],
    [0, -1.43],
    [0.39, -1.38],
    [0.78, -1.26],
  ];
  diamondCoords.forEach(([dx, dy]) => {
    const d = new THREE.Mesh(diamondGeo, diamondSilverMat);
    d.position.set(dx, dy, 0.12);
    crestShowcaseGroup.add(d);
  });

  scene.add(crestShowcaseGroup);

  // Subtle Inverted Ghost Floor Reflection Underneath Crest
  const reflectionGroup = crestShowcaseGroup.clone();
  reflectionGroup.scale.y = -0.44;
  reflectionGroup.position.y = -2.42;
  reflectionGroup.traverse((child: THREE.Object3D) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && mesh.material) {
      const clonedMat = (mesh.material as THREE.Material).clone();
      clonedMat.transparent = true;
      clonedMat.opacity = 0.12;
      mesh.material = clonedMat;
      disposables.push(clonedMat);
    }
  });
  scene.add(reflectionGroup);

  // 4 Crisp Studio-Lit 3D Orbiting Basketballs (Deep Seams + Studio Specular)
  const orbitBallGeo = new THREE.SphereGeometry(0.32, isSoftwareGl ? 24 : 36, isSoftwareGl ? 18 : 28);
  const texOrange = build3DBasketballTextures('PRO_ORANGE', maxAniso);
  const texSilver = build3DBasketballTextures('SILVER_SPURS', maxAniso);
  const texBlack = build3DBasketballTextures('BLACK_SPURS', maxAniso);
  [texOrange, texSilver, texBlack].forEach(t => {
    disposables.push(t.map, t.bumpMap, t.roughnessMap);
  });

  const orbitMatOrange = new THREE.MeshStandardMaterial({
    map: texOrange.map,
    bumpMap: texOrange.bumpMap,
    bumpScale: 0.095,
    roughnessMap: texOrange.roughnessMap,
    metalness: 0.14,
    roughness: 0.34,
    envMapIntensity: 1.45,
  });
  const orbitMatSilver = new THREE.MeshStandardMaterial({
    map: texSilver.map,
    bumpMap: texSilver.bumpMap,
    bumpScale: 0.09,
    roughnessMap: texSilver.roughnessMap,
    metalness: 0.88,
    roughness: 0.2,
    envMapIntensity: 1.85,
  });
  const orbitMatBlack = new THREE.MeshStandardMaterial({
    map: texBlack.map,
    bumpMap: texBlack.bumpMap,
    bumpScale: 0.09,
    roughnessMap: texBlack.roughnessMap,
    metalness: 0.56,
    roughness: 0.26,
    envMapIntensity: 1.65,
  });

  const orbitSpecs = [
    { mat: orbitMatOrange, baseAngle: 0.45, radiusX: 2.38, radiusZ: 1.15, baseY: 1.12, scale: 1.0, speed: 0.34 },
    { mat: orbitMatSilver, baseAngle: 2.35, radiusX: 2.52, radiusZ: 1.22, baseY: -0.92, scale: 0.94, speed: 0.34 },
    { mat: orbitMatBlack, baseAngle: 3.68, radiusX: 2.45, radiusZ: 1.18, baseY: 0.98, scale: 0.92, speed: 0.34 },
    { mat: orbitMatSilver, baseAngle: 5.38, radiusX: 2.32, radiusZ: 1.12, baseY: -1.02, scale: 0.88, speed: 0.34 },
  ];

  const orbitBalls = orbitSpecs.map((spec, idx) => {
    const mesh = new THREE.Mesh(orbitBallGeo, spec.mat);
    mesh.scale.setScalar(spec.scale);
    mesh.rotation.set(0.35 + idx * 0.4, idx * 1.1, 0.2);
    scene.add(mesh);
    return { mesh, spec };
  });

  disposables.push(
    auraTex,
    auraGeo,
    auraMat,
    poolTex,
    poolGeo,
    poolMat,
    diamondGeo,
    diamondSilverMat,
    orbitBallGeo,
    orbitMatOrange,
    orbitMatSilver,
    orbitMatBlack
  );

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  let isCancelled = false;
  let frameId = 0;
  let lastTs = performance.now();
  let lastDrawTs = 0;
  let elapsed = 0;

  const tick = (now: number) => {
    if (isCancelled) return;
    frameId = requestAnimationFrame(tick);
    if (isSoftwareGl && now - lastDrawTs < 48) return;
    lastDrawTs = now;

    const dt = Math.min((now - lastTs) / 1000, 0.05);
    lastTs = now;
    elapsed += dt;

    const rotY = Math.sin(elapsed * 0.65) * 0.24;
    const floatY = Math.sin(elapsed * 1.4) * 0.06;

    crestShowcaseGroup.rotation.y = rotY;
    crestShowcaseGroup.position.y = 0.2 + floatY;
    reflectionGroup.rotation.y = rotY;
    reflectionGroup.position.y = -2.42 - floatY * 0.44;
    poolMesh.scale.setScalar(1 - floatY * 0.35);

    orbitBalls.forEach(({ mesh, spec }, idx) => {
      const ang = spec.baseAngle + elapsed * spec.speed;
      mesh.position.set(
        Math.cos(ang) * spec.radiusX,
        spec.baseY + Math.sin(elapsed * 1.25 + idx * 1.5) * 0.14,
        Math.sin(ang) * spec.radiusZ - 0.15
      );
      mesh.rotation.y += dt * (0.85 + idx * 0.12);
      mesh.rotation.x += dt * 0.42;
    });

    // Synchronized 3.8s Studio Specular Light Sweep Across the 3D Crest Relief
    const sweepPhase = (elapsed % 3.8) / 3.8;
    if (sweepPhase < 0.55) {
      const p = sweepPhase / 0.55;
      sweepSpot.position.set(-4.5 + p * 9.0, -3.2 + p * 6.8, 6.2);
      sweepSpot.intensity = Math.sin(p * Math.PI) * 165;
    } else {
      sweepSpot.intensity = 0;
    }

    renderer.render(scene, camera);
  };

  frameId = requestAnimationFrame(tick);

  const onResize = () => {
    if (!container) return;
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    const nextAspect = w / h;
    const nextPortraitScale = nextAspect < 0.72 ? 0.72 / Math.max(0.42, nextAspect) : 1;
    camera.aspect = nextAspect;
    camera.position.set(0, 0.55 * (0.85 + 0.15 * nextPortraitScale), 9.4 * nextPortraitScale);
    camera.lookAt(0, 0.05, 0);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', onResize);

  const onContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(frameId);
  };
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);

  return {
    cleanup: () => {
      isCancelled = true;
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      disposables.forEach(d => d.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

// =========================================================================
// STAGE 1B: SPURS SILVER/BLACK/WHITE MONUMENT + 5 LARRY O'BRIEN TROPHIES
// + CRISP SPURS SILVER, BLACK & FIESTA BASKETBALL SWARM
// =========================================================================
export function mountTrophyRevealScene(
  container: HTMLDivElement,
  onBounceThump: () => void
): { cleanup: () => void } {
  const isSoftwareGl = detectSoftwareGl();
  const width = container.clientWidth || window.innerWidth;
  const height = container.clientHeight || window.innerHeight;

  const scene = new THREE.Scene();

  const aspect = width / height;
  const portraitScale = aspect < 0.78 ? 0.78 / Math.max(0.43, aspect) : 1;
  const cameraZ = 23.6 * portraitScale;
  const camera = new THREE.PerspectiveCamera(44, aspect, 0.1, 200);
  camera.position.set(0, 5.6, cameraZ);
  camera.lookAt(0, 2.35, 0);

  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.24;
  renderer.setSize(width, height);
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));

  while (container.firstChild) container.removeChild(container.firstChild);
  container.appendChild(renderer.domElement);

  const disposables: Array<{ dispose: () => void }> = [];
  scene.environment = createStudioEnvMap(renderer, disposables, isSoftwareGl);

  // Spurs Arena Studio Spotlights + Top-Left Studio Rim + Fiesta Rim Accents
  const topLeftRimDir = new THREE.DirectionalLight(0xf8fafc, 1.65);
  topLeftRimDir.position.set(-12, 16, 10);
  scene.add(topLeftRimDir);

  const topLeftKey = new THREE.SpotLight(0xffffff, 155, 85, Math.PI / 4, 0.55, 1.12);
  topLeftKey.position.set(-12, 28, 20);
  scene.add(topLeftKey);

  const goldTrophySpot = new THREE.SpotLight(0xffe066, 125, 75, Math.PI / 4.2, 0.52, 1.12);
  goldTrophySpot.position.set(4, 24, 15);
  scene.add(goldTrophySpot);

  const sweepLight = new THREE.SpotLight(0xffffff, 155, 48, Math.PI / 6, 0.7, 1.15);
  sweepLight.position.set(-8, -2, 14);
  scene.add(sweepLight);

  const fiestaTealAccent = new THREE.PointLight(0x00b2a9, 24, 52, 1.4);
  fiestaTealAccent.position.set(-14, 6, -5);
  const fiestaPinkAccent = new THREE.PointLight(0xef426f, 22, 52, 1.35);
  fiestaPinkAccent.position.set(14, 6, -4);
  scene.add(fiestaTealAccent, fiestaPinkAccent);

  // Subtle Silver-White Floor Pool beneath the 5 Trophies
  const reflectionTex = createSoftRadialTexture([
    [0, 'rgba(226, 232, 240, 0.36)'],
    [0.38, 'rgba(148, 163, 184, 0.18)'],
    [0.72, 'rgba(15, 23, 42, 0.12)'],
    [1, 'rgba(0, 0, 0, 0)'],
  ]);
  const dynastyFloorDiscGeo = new THREE.PlaneGeometry(15.5, 10.5);
  const dynastyFloorDiscMat = new THREE.MeshBasicMaterial({
    map: reflectionTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
  });
  const dynastyFloorDisc = new THREE.Mesh(dynastyFloorDiscGeo, dynastyFloorDiscMat);
  dynastyFloorDisc.rotation.x = -Math.PI / 2;
  dynastyFloorDisc.position.set(0, -3.77, 5.2);
  scene.add(dynastyFloorDisc);

  disposables.push(reflectionTex, dynastyFloorDiscGeo, dynastyFloorDiscMat);

  // 1. Extruded Brushed Metallic Silver-White Texas + Chrome U-Spur Monument
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const texasMonument = create3DTexasSpursMonument(disposables, maxAniso);
  texasMonument.position.set(0, 4.45, 1.2);
  texasMonument.scale.setScalar(1.06);
  scene.add(texasMonument);

  // 2. 5 Sculpted Sleek Mirror Gold Larry O'Brien Trophies (1999, 2003, 2005, 2007, 2014)
  const sharedTrophyAssets = createSharedTrophyAssets(maxAniso, disposables, isSoftwareGl);

  const dynastyGroup = new THREE.Group();
  dynastyGroup.position.set(0, -1.6, 5.2);

  const trophySpecs = [
    { x: -3.9, z: -1.6, scale: 0.68, hero: false, year: '1999' },
    { x: -2.05, z: -0.7, scale: 0.82, hero: false, year: '2003' },
    { x: 0.0, z: 0.5, scale: 1.08, hero: true, year: '2005' },
    { x: 2.05, z: -0.7, scale: 0.82, hero: false, year: '2007' },
    { x: 3.9, z: -1.6, scale: 0.68, hero: false, year: '2014' },
  ];

  const trophyInstances = trophySpecs.map(spec => {
    const tObj = createLarryOBrienTrophy(
      spec.scale,
      spec.hero,
      spec.year,
      maxAniso,
      sharedTrophyAssets,
      disposables
    );
    tObj.group.position.set(spec.x, 0, spec.z);
    dynastyGroup.add(tObj.group);
    return tObj;
  });

  scene.add(dynastyGroup);

  // Inverted Floor Reflection beneath the 5 Trophies
  const dynastyRefl = dynastyGroup.clone();
  dynastyRefl.scale.y = -0.58;
  dynastyRefl.position.set(0, -4.38, 5.2);
  dynastyRefl.traverse((child: THREE.Object3D) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && mesh.material) {
      const m = (mesh.material as THREE.Material).clone();
      m.transparent = true;
      m.opacity = 0.16;
      mesh.material = m;
      disposables.push(m);
    }
  });
  scene.add(dynastyRefl);

  // 3. Crisp 3D Spurs Silver, Black & Fiesta Basketball Swarm
  const texSilver = build3DBasketballTextures('SILVER_SPURS', maxAniso);
  const texBlack = build3DBasketballTextures('BLACK_SPURS', maxAniso);
  const texFiesta = build3DBasketballTextures('FIESTA_CLASSIC', maxAniso);
  [texSilver, texBlack, texFiesta].forEach(t => {
    disposables.push(t.map, t.bumpMap, t.roughnessMap);
  });

  const matSilver = new THREE.MeshStandardMaterial({
    map: texSilver.map,
    bumpMap: texSilver.bumpMap,
    bumpScale: 0.09,
    roughnessMap: texSilver.roughnessMap,
    metalness: 0.88,
    roughness: 0.2,
    envMapIntensity: 1.8,
  });
  const matBlack = new THREE.MeshStandardMaterial({
    map: texBlack.map,
    bumpMap: texBlack.bumpMap,
    bumpScale: 0.09,
    roughnessMap: texBlack.roughnessMap,
    metalness: 0.56,
    roughness: 0.26,
    envMapIntensity: 1.6,
  });
  const matFiesta = new THREE.MeshStandardMaterial({
    map: texFiesta.map,
    bumpMap: texFiesta.bumpMap,
    bumpScale: 0.09,
    roughnessMap: texFiesta.roughnessMap,
    metalness: 0.35,
    roughness: 0.28,
    envMapIntensity: 1.5,
  });

  const ballGeo = new THREE.SphereGeometry(0.9, isSoftwareGl ? 22 : 32, isSoftwareGl ? 16 : 24);
  const ballReflectionGeo = new THREE.PlaneGeometry(2.7, 2.7);
  const ballShadowTex = createSoftRadialTexture([
    [0, 'rgba(196, 206, 212, 0.32)'],
    [0.35, 'rgba(15, 23, 42, 0.34)'],
    [1, 'rgba(0, 0, 0, 0)'],
  ]);
  const ballReflMat = new THREE.MeshBasicMaterial({
    map: ballShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.6,
  });
  disposables.push(
    matSilver,
    matBlack,
    matFiesta,
    ballGeo,
    ballReflectionGeo,
    ballShadowTex,
    ballReflMat
  );

  const BALL_COUNT = isSoftwareGl ? 20 : 32;
  const ballMats = [matSilver, matBlack, matFiesta];
  const swarm: Array<{
    mesh: THREE.Mesh;
    refl: THREE.Mesh;
    vy: number;
    vx: number;
    vz: number;
    spinX: number;
    spinY: number;
    scale: number;
    floorY: number;
  }> = [];

  for (let i = 0; i < BALL_COUNT; i++) {
    const mesh = new THREE.Mesh(ballGeo, ballMats[i % ballMats.length]);
    const scale = 0.6 + Math.random() * 0.45;
    mesh.scale.setScalar(scale);
    const side = i % 2 === 0 ? 1 : -1;
    const px = side * (5.6 + Math.random() * 11);
    const py = 9 + Math.random() * 34;
    const pz = (Math.random() - 0.5) * 20;
    mesh.position.set(px, py, pz);
    scene.add(mesh);

    const refl = new THREE.Mesh(ballReflectionGeo, ballReflMat);
    refl.rotation.x = -Math.PI / 2;
    refl.position.set(px, -3.77, pz);
    scene.add(refl);

    swarm.push({
      mesh,
      refl,
      vy: -Math.random() * 4,
      vx: (Math.random() - 0.5) * 3.5,
      vz: (Math.random() - 0.5) * 3.5,
      spinX: (Math.random() - 0.5) * 3.0,
      spinY: (Math.random() - 0.5) * 3.6,
      scale,
      floorY: -3.8 + 0.9 * scale,
    });
  }

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  let isCancelled = false;
  let frameId = 0;
  let lastTs = performance.now();
  let lastDrawTs = 0;
  let elapsed = 0;

  const tick = (now: number) => {
    if (isCancelled) return;
    frameId = requestAnimationFrame(tick);
    if (isSoftwareGl && now - lastDrawTs < 48) return;
    lastDrawTs = now;

    const dt = Math.min((now - lastTs) / 1000, 0.05);
    lastTs = now;
    elapsed += dt;

    texasMonument.rotation.y = Math.sin(elapsed * 0.7) * 0.22;
    const trophyBob = Math.sin(elapsed * 1.2) * 0.14;
    dynastyGroup.position.y = -1.6 + trophyBob;
    dynastyRefl.position.y = -4.38 - trophyBob * 0.45;

    trophyInstances.forEach((tObj, idx) => {
      tObj.crownBall.rotation.y += dt * (0.85 + idx * 0.1);
    });

    // Synchronized 3.8s Studio Specular Light Sweep Across the 5 Trophies + Monument
    const sweepPhase = (elapsed % 3.8) / 3.8;
    if (sweepPhase < 0.55) {
      const p = sweepPhase / 0.55;
      sweepLight.position.set(-10 + p * 20, -3 + p * 14, 15);
      sweepLight.intensity = Math.sin(p * Math.PI) * 185;
    } else {
      sweepLight.intensity = 0;
    }

    camera.position.x = Math.sin(elapsed * 0.25) * 2.0;
    camera.lookAt(0, 2.35, 0);

    for (let i = 0; i < swarm.length; i++) {
      const b = swarm[i];
      b.vy -= 26 * dt;
      b.mesh.position.y += b.vy * dt;
      b.mesh.position.x += b.vx * dt;
      b.mesh.position.z += b.vz * dt;
      b.mesh.rotation.x += b.spinX * dt;
      b.mesh.rotation.y += b.spinY * dt;

      if (b.mesh.position.y <= b.floorY) {
        b.mesh.position.y = b.floorY;
        b.vy = -b.vy * 0.74;
        if (i < 3 && Math.abs(b.vy) > 7.5) {
          onBounceThump();
        }
      }

      if (Math.abs(b.mesh.position.x) > 18.5) b.vx = -b.vx * 0.85;
      if (Math.abs(b.mesh.position.z) > 14) b.vz = -b.vz * 0.85;

      if (b.mesh.position.y <= b.floorY + 0.1 && Math.abs(b.vy) < 1.8) {
        const side = i % 2 === 0 ? 1 : -1;
        b.mesh.position.y = 28 + Math.random() * 15;
        b.mesh.position.x = side * (5.6 + Math.random() * 11);
        b.mesh.position.z = (Math.random() - 0.5) * 19;
        b.vy = -1.5;
      }

      const hAboveFloor = Math.max(0, b.mesh.position.y - b.floorY);
      const reflFade = Math.max(0, 1 - hAboveFloor / 14);
      b.refl.position.x = b.mesh.position.x;
      b.refl.position.z = b.mesh.position.z;
      b.refl.visible = reflFade > 0.04;
      b.refl.scale.setScalar(b.scale * (0.65 + reflFade * 0.55));
    }

    renderer.render(scene, camera);
  };

  frameId = requestAnimationFrame(tick);

  const onResize = () => {
    if (!container) return;
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    const nextAspect = w / h;
    const nextPortraitScale = nextAspect < 0.78 ? 0.78 / Math.max(0.43, nextAspect) : 1;
    camera.aspect = nextAspect;
    camera.position.z = 23.6 * nextPortraitScale;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', onResize);

  const onContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(frameId);
  };
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);

  return {
    cleanup: () => {
      isCancelled = true;
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      disposables.forEach(d => d.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

// =========================================================================
// STAGE 3: REAL-TIME 3D WEBGL BASKETBALL HOOP & SHOT ARC IN TASK HUD
// =========================================================================
export function mountStrikeHoopScene(container: HTMLDivElement): {
  triggerShot: (type: 'swish' | 'brick') => void;
  cleanup: () => void;
} {
  const isSoftwareGl = detectSoftwareGl();
  const width = container.clientWidth || 180;
  const height = container.clientHeight || 112;

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 60);
  camera.position.set(0, 0.35, 6.4);
  camera.lookAt(0, 0.1, 0);

  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.32;
  renderer.setSize(width, height);
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));

  while (container.firstChild) container.removeChild(container.firstChild);
  container.appendChild(renderer.domElement);

  const disposables: Array<{ dispose: () => void }> = [];
  scene.environment = createStudioEnvMap(renderer, disposables, isSoftwareGl);

  const topLeftRim = new THREE.SpotLight(0xffffff, 78, 30, Math.PI / 3, 0.45, 1.2);
  topLeftRim.position.set(-4.5, 6.5, 5.5);
  scene.add(topLeftRim);

  const silverRim = new THREE.PointLight(0xc4ced4, 30, 25, 1.4);
  silverRim.position.set(3.5, 3.8, 3.5);
  scene.add(silverRim);

  const hoopGroup = new THREE.Group();
  hoopGroup.position.set(0, 0.18, 0);
  scene.add(hoopGroup);

  // 1. Beveled Tempered Glass Backboard with Etched Frost Bank Center Frame
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const glassTex = createEtchedBackboardTexture(maxAniso);
  disposables.push(glassTex);

  const boardGeo = new THREE.BoxGeometry(3.85, 2.35, 0.12);
  const glassMat = new THREE.MeshStandardMaterial({
    map: glassTex,
    color: 0xe2e8f0,
    metalness: 0.18,
    roughness: 0.08,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const glassBoard = new THREE.Mesh(boardGeo, glassMat);
  glassBoard.position.set(0, 0.65, -0.55);
  glassBoard.renderOrder = 2;
  hoopGroup.add(glassBoard);

  // 2. Brushed Chrome Steel Outer Frame
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.94,
    roughness: 0.15,
  });
  const topBarGeo = new THREE.BoxGeometry(3.96, 0.08, 0.16);
  const sideBarGeo = new THREE.BoxGeometry(0.08, 2.35, 0.16);
  const topRail = new THREE.Mesh(topBarGeo, frameMat);
  topRail.position.set(0, 0.65 + 1.18, -0.55);
  const botRail = new THREE.Mesh(topBarGeo, frameMat);
  botRail.position.set(0, 0.65 - 1.18, -0.55);
  const leftRail = new THREE.Mesh(sideBarGeo, frameMat);
  leftRail.position.set(-1.94, 0.65, -0.55);
  const rightRail = new THREE.Mesh(sideBarGeo, frameMat);
  rightRail.position.set(1.94, 0.65, -0.55);
  hoopGroup.add(topRail, botRail, leftRail, rightRail);

  // 3. Crisp Spurs Chrome-White Shooter's Square
  const targetSilverMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xc4ced4,
    emissiveIntensity: 0.55,
    metalness: 0.9,
    roughness: 0.14,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const sqHorizGeo = new THREE.BoxGeometry(1.18, 0.065, 0.04);
  const sqVertGeo = new THREE.BoxGeometry(0.065, 0.88, 0.04);
  const sqTop = new THREE.Mesh(sqHorizGeo, targetSilverMat);
  sqTop.position.set(0, 0.88, -0.47);
  const sqBot = new THREE.Mesh(sqHorizGeo, targetSilverMat);
  sqBot.position.set(0, 0.06, -0.47);
  const sqLeft = new THREE.Mesh(sqVertGeo, targetSilverMat);
  sqLeft.position.set(-0.56, 0.47, -0.47);
  const sqRight = new THREE.Mesh(sqVertGeo, targetSilverMat);
  sqRight.position.set(0.56, 0.47, -0.47);
  hoopGroup.add(sqTop, sqBot, sqLeft, sqRight);

  // 4. Extruded Pro-Court Rim
  const rimPivot = new THREE.Group();
  rimPivot.position.set(0, -0.15, -0.46);
  hoopGroup.add(rimPivot);

  const bracketGeo = new THREE.BoxGeometry(0.52, 0.24, 0.18);
  const bracketMat = new THREE.MeshStandardMaterial({
    color: 0xc4ced4,
    metalness: 0.92,
    roughness: 0.2,
  });
  const bracket = new THREE.Mesh(bracketGeo, bracketMat);
  bracket.position.set(0, 0, 0.08);
  rimPivot.add(bracket);

  const rimGeo = new THREE.TorusGeometry(0.76, 0.068, 16, 36);
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0x9a3412,
    emissiveIntensity: 0.28,
    metalness: 0.88,
    roughness: 0.16,
  });
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.rotation.x = Math.PI / 2;
  rimMesh.position.set(0, 0, 0.94);
  rimPivot.add(rimMesh);

  // 5. Reactive Physics Net
  const NET_RINGS = 5;
  const NET_RADIAL = 12;
  const netLines: number[] = [];
  const netRest: number[] = [];

  const getNetNode = (ringIdx: number, segIdx: number) => {
    const t = ringIdx / (NET_RINGS - 1);
    const radius = 0.72 * (1 - t * 0.42) + Math.sin(t * Math.PI) * 0.03;
    const angle = (segIdx / NET_RADIAL) * Math.PI * 2 + ringIdx * (Math.PI / NET_RADIAL);
    const y = -t * 0.92;
    return [Math.cos(angle) * radius, y, 0.94 + Math.sin(angle) * radius];
  };

  for (let r = 0; r < NET_RINGS - 1; r++) {
    for (let s = 0; s < NET_RADIAL; s++) {
      const p0 = getNetNode(r, s);
      const pLeft = getNetNode(r + 1, s);
      const pRight = getNetNode(r + 1, (s + 1) % NET_RADIAL);
      const pRingNext = getNetNode(r, (s + 1) % NET_RADIAL);

      netLines.push(...p0, ...pLeft);
      netLines.push(...p0, ...pRight);
      if (r > 0) netLines.push(...p0, ...pRingNext);
    }
  }
  netRest.push(...netLines);

  const netPosArr = new Float32Array(netLines);
  const netGeo = new THREE.BufferGeometry();
  netGeo.setAttribute('position', new THREE.BufferAttribute(netPosArr, 3));
  const netMat = new THREE.LineBasicMaterial({
    color: 0xf8fafc,
    transparent: true,
    opacity: 0.88,
  });
  const netMesh = new THREE.LineSegments(netGeo, netMat);
  rimPivot.add(netMesh);

  // 6. Sculpted 3D Spurs Silver & Black Basketball
  const ballTex = build3DBasketballTextures('SILVER_SPURS', maxAniso);
  const ballGeo = new THREE.SphereGeometry(0.45, 24, 18);
  const ballMat = new THREE.MeshStandardMaterial({
    map: ballTex.map,
    bumpMap: ballTex.bumpMap,
    bumpScale: 0.08,
    roughnessMap: ballTex.roughnessMap,
    metalness: 0.88,
    roughness: 0.18,
  });
  const ballMesh = new THREE.Mesh(ballGeo, ballMat);
  const IDLE_POS = new THREE.Vector3(-1.85, -0.78, 1.35);
  ballMesh.position.copy(IDLE_POS);
  scene.add(ballMesh);

  // 7. 3D Burst Sparks + Spurs Fiesta/Silver Smoke Sprite Flash
  const BURST_COUNT = 44;
  const burstPositions = new Float32Array(BURST_COUNT * 3);
  const burstVelocities: Array<{ vx: number; vy: number; vz: number }> = Array.from(
    { length: BURST_COUNT },
    () => ({ vx: 0, vy: 0, vz: 0 })
  );
  const burstGeo = new THREE.BufferGeometry();
  burstGeo.setAttribute('position', new THREE.BufferAttribute(burstPositions, 3));
  const emberTex = createSoftRadialTexture([
    [0, 'rgba(255, 255, 255, 1)'],
    [0.3, 'rgba(196, 206, 212, 0.9)'],
    [0.7, 'rgba(0, 178, 169, 0.3)'],
    [1, 'rgba(0, 0, 0, 0)'],
  ]);
  const burstMat = new THREE.PointsMaterial({
    size: 0.28,
    color: 0x00b2a9,
    map: emberTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0,
  });
  const burstPoints = new THREE.Points(burstGeo, burstMat);
  scene.add(burstPoints);

  const swishSmokeMat = new THREE.SpriteMaterial({
    map: emberTex,
    color: 0xc4ced4,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0,
  });
  const swishSmokeSprite = new THREE.Sprite(swishSmokeMat);
  swishSmokeSprite.position.set(0, -0.1, 0.48);
  scene.add(swishSmokeSprite);

  disposables.push(
    boardGeo,
    glassMat,
    frameMat,
    topBarGeo,
    sideBarGeo,
    targetSilverMat,
    sqHorizGeo,
    sqVertGeo,
    bracketGeo,
    bracketMat,
    rimGeo,
    rimMat,
    netGeo,
    netMat,
    ballTex.map,
    ballTex.bumpMap,
    ballTex.roughnessMap,
    ballGeo,
    ballMat,
    burstGeo,
    emberTex,
    burstMat,
    swishSmokeMat
  );

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  let shotMode: 'idle' | 'swish' | 'brick' = 'idle';
  let shotTime = 0;
  let burstActive = false;
  let burstOpacity = 0;
  let smokeOpacity = 0;
  let netWave = 0;
  let rimRecoil = 0;

  const spawnBurst = (
    type: 'swish' | 'brick',
    originX: number,
    originY: number,
    originZ: number
  ) => {
    burstActive = true;
    burstOpacity = 1.0;
    smokeOpacity = type === 'swish' ? 0.55 : 0.22;
    swishSmokeSprite.position.set(originX, originY, originZ);
    swishSmokeSprite.scale.setScalar(1.2);
    swishSmokeMat.color.setHex(type === 'swish' ? 0xc4ced4 : 0xef426f);
    burstMat.color.setHex(type === 'swish' ? 0x00b2a9 : 0xef426f);
    const pos = burstGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < BURST_COUNT; i++) {
      pos.setXYZ(i, originX, originY, originZ);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI;
      const spd = 1.8 + Math.random() * 4.2;
      burstVelocities[i].vx = Math.cos(theta) * Math.sin(phi) * spd;
      burstVelocities[i].vy = Math.abs(Math.cos(phi)) * spd + (type === 'swish' ? 1.2 : 0.6);
      burstVelocities[i].vz = Math.sin(theta) * Math.sin(phi) * spd;
    }
    pos.needsUpdate = true;
  };

  const triggerShot = (type: 'swish' | 'brick') => {
    shotMode = type;
    shotTime = 0;
    burstActive = false;
    burstOpacity = 0;
    smokeOpacity = 0;
  };

  let isCancelled = false;
  let frameId = 0;
  let lastTs = performance.now();
  let lastDrawTs = 0;
  let elapsed = 0;

  const tick = (now: number) => {
    if (isCancelled) return;
    frameId = requestAnimationFrame(tick);
    if (isSoftwareGl && now - lastDrawTs < 48) return;
    lastDrawTs = now;
    const dt = Math.min((now - lastTs) / 1000, 0.05);
    lastTs = now;
    elapsed += dt;

    if (shotMode === 'idle') {
      _vec3A.set(IDLE_POS.x, IDLE_POS.y + Math.sin(elapsed * 2.4) * 0.08, IDLE_POS.z);
      ballMesh.position.lerp(_vec3A, 1 - Math.exp(-8 * dt));
      ballMesh.scale.setScalar(1);
      ballMesh.rotation.y += dt * 1.4;
      ballMesh.rotation.x += dt * 0.5;
    } else if (shotMode === 'swish') {
      shotTime += dt;
      const dur = 0.85;
      const p = Math.min(1, shotTime / dur);

      if (p < 0.62) {
        const a = p / 0.62;
        _vec3A.set(-1.85, -0.78, 2.25);
        _vec3B.set(0, 0.25, 0.48);
        ballMesh.position.lerpVectors(_vec3A, _vec3B, a);
        ballMesh.position.y += Math.sin(a * Math.PI) * 1.65;
        ballMesh.rotation.x -= dt * 11;
        ballMesh.rotation.z += dt * 3;
      } else {
        const d = (p - 0.62) / 0.38;
        ballMesh.position.set(0, 0.25 - d * 1.65, 0.48);
        ballMesh.rotation.y += dt * 8;
        if (!burstActive) {
          netWave = 1.0;
          spawnBurst('swish', 0, -0.15, 0.48);
        }
      }

      if (p >= 1) shotMode = 'idle';
    } else if (shotMode === 'brick') {
      shotTime += dt;
      const dur = 0.82;
      const p = Math.min(1, shotTime / dur);

      if (p < 0.52) {
        const a = p / 0.52;
        _vec3A.set(-1.85, -0.78, 2.25);
        _vec3B.set(0.62, 0.14, 1.02);
        ballMesh.position.lerpVectors(_vec3A, _vec3B, a);
        ballMesh.position.y += Math.sin(a * Math.PI) * 1.2;
        ballMesh.rotation.x -= dt * 10;
      } else {
        const b = (p - 0.52) / 0.48;
        if (!burstActive) {
          rimRecoil = 1.0;
          netWave = 0.35;
          spawnBurst('brick', 0.62, 0.12, 1.02);
        }
        ballMesh.position.set(
          0.62 + b * 2.35,
          0.14 + Math.sin(b * Math.PI) * 0.85 - b * 1.65,
          1.02 + b * 1.6
        );
        ballMesh.rotation.z -= dt * 18;
        ballMesh.rotation.y += dt * 12;
      }

      if (p >= 1) shotMode = 'idle';
    }

    if (netWave > 0.002) {
      netWave *= Math.exp(-3.6 * dt);
      const pos = netGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const rx = netRest[i * 3];
        const ry = netRest[i * 3 + 1];
        const rz = netRest[i * 3 + 2];
        const depthNorm = Math.min(1, Math.abs(ry) / 0.92);
        const ripple = Math.sin(elapsed * 22 + depthNorm * 4) * netWave * depthNorm * 0.22;
        const flare = 1 + netWave * Math.sin(depthNorm * Math.PI) * 0.38;
        pos.setXYZ(
          i,
          rx * flare + ripple * 0.4,
          ry - netWave * depthNorm * 0.22,
          0.94 + (rz - 0.94) * flare + ripple * 0.4
        );
      }
      pos.needsUpdate = true;
    }

    if (rimRecoil > 0.002) {
      rimRecoil *= Math.exp(-7 * dt);
      rimPivot.rotation.x = Math.sin(elapsed * 42) * rimRecoil * 0.16;
      rimPivot.rotation.z = Math.cos(elapsed * 34) * rimRecoil * 0.08;
    } else {
      rimPivot.rotation.x = 0;
      rimPivot.rotation.z = 0;
    }

    if (burstOpacity > 0.01) {
      burstOpacity = Math.max(0, burstOpacity - dt * 1.35);
      burstMat.opacity = burstOpacity;
      const pos = burstGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < BURST_COUNT; i++) {
        burstVelocities[i].vy -= 6.5 * dt;
        pos.setXYZ(
          i,
          pos.getX(i) + burstVelocities[i].vx * dt,
          pos.getY(i) + burstVelocities[i].vy * dt,
          pos.getZ(i) + burstVelocities[i].vz * dt
        );
      }
      pos.needsUpdate = true;
    }

    if (smokeOpacity > 0.01) {
      smokeOpacity = Math.max(0, smokeOpacity - dt * 0.9);
      swishSmokeMat.opacity = smokeOpacity;
      swishSmokeSprite.position.y += dt * 0.9;
      swishSmokeSprite.scale.addScalar(dt * 2.1);
    }

    renderer.render(scene, camera);
  };

  frameId = requestAnimationFrame(tick);

  const onResize = () => {
    if (!container) return;
    const w = container.clientWidth || 180;
    const h = container.clientHeight || 112;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', onResize);

  const onContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(frameId);
  };
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);

  return {
    triggerShot,
    cleanup: () => {
      isCancelled = true;
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      disposables.forEach(d => d.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

import * as THREE from 'three';
import type { UiTheme } from '../types/quiz';
import type { WrongReactionStyle } from '../types/companion';

export type ResolvedWrongStyle = Exclude<WrongReactionStyle, 'auto'>;

export interface PetAnimationInput {
  dt: number;
  elapsed: number;
  proportion: 'normal' | 'chibi';
  reaction: 'correct' | 'wrong' | null;
  reactionElapsed: number;
  wrongStyle: ResolvedWrongStyle;
  isFever: boolean;
  isDragging: boolean;
  dragVx: number;
  dragVy: number;
  dropElapsed: number;
  gazeX: number; // -1..1
  gazeY: number; // -1..1
  theme: UiTheme;
}

export interface ProceduralPetRig {
  root: THREE.Group;
  characterGroup: THREE.Group;
  isFrog: boolean;
  update: (input: PetAnimationInput) => void;
  setTheme: (theme: UiTheme) => void;
  dispose: () => void;
}

const THEME_ACCENT_HEX: Record<UiTheme, number> = {
  academic: 0x0d9488,
  sakura: 0xec4899,
  kuromi: 0x9333ea,
  midnight: 0x38bdf8,
  butter: 0xf59e0b,
};

function createVinylMaterial(
  color: number,
  opts?: {
    map?: THREE.Texture;
    roughness?: number;
    metalness?: number;
    emissive?: number;
    emissiveIntensity?: number;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
    depthWrite?: boolean;
  }
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    map: opts?.map ?? null,
    roughness: opts?.roughness ?? 0.52,
    metalness: opts?.metalness ?? 0.03,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 0,
    transparent: opts?.transparent ?? false,
    opacity: opts?.opacity ?? 1,
    side: opts?.side ?? THREE.FrontSide,
    depthWrite: opts?.depthWrite ?? true,
  });
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.06,
      size * 0.5,
      size * 0.5,
      size * 0.48
    );
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.42)');
    grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.16)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGlowRingTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const cy = size * 0.5;
    const grad = ctx.createRadialGradient(cx, cy, size * 0.26, cx, cy, size * 0.49);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.22)');
    grad.addColorStop(0.58, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.76, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle segmented energy ticks around the ring
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 12; i++) {
      ctx.rotate((Math.PI * 2) / 12);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillRect(size * 0.34, -2.5, size * 0.06, 5);
    }
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Seamless 512x512 Milk Frog body texture mapped onto LatheGeometry (phiStart = Math.PI).
 * Because LatheGeometry maps phi = Math.PI -> u = 0 (back -Z) and phi = 2*PI -> u = 0.5 (exact front +Z),
 * the cream oval belly centered at u = 0.5 sits dead-center on the front abdomen with zero seam or z-fighting.
 */
function createMilkFrogBodyTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm egg-yolk yellow base with gentle top-to-bottom vinyl warmth
    // Note: in Three.js CanvasTexture (flipY=true), canvas y=0 is top of lathe (v=1), y=h is bottom (v=0)
    const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
    baseGrad.addColorStop(0, '#F9D656');
    baseGrad.addColorStop(0.32, '#F6C942');
    baseGrad.addColorStop(0.76, '#F2BE36');
    baseGrad.addColorStop(1, '#E3A426');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, w, h);

    // Soft feathered cream belly oval centered at u = 0.5 (front +Z), lower-mid abdomen
    const bx = w * 0.5;
    const by = h * 0.67;
    const rx = w * 0.165;
    const ry = h * 0.255;

    ctx.save();
    ctx.translate(bx, by);
    ctx.scale(1, ry / rx);
    const bellyGrad = ctx.createRadialGradient(0, -rx * 0.06, rx * 0.15, 0, 0, rx);
    bellyGrad.addColorStop(0, '#F5EAC0');
    bellyGrad.addColorStop(0.68, '#F0E1AC');
    bellyGrad.addColorStop(0.86, 'rgba(240, 225, 172, 0.85)');
    bellyGrad.addColorStop(0.95, 'rgba(246, 201, 66, 0.18)');
    bellyGrad.addColorStop(1, 'rgba(246, 201, 66, 0)');
    ctx.fillStyle = bellyGrad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Subtle soft cheek warmth right beneath eye positions
    for (const dir of [-1, 1]) {
      const cx = w * (0.5 + dir * 0.092);
      const cy = h * 0.34;
      const cheekGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 22);
      cheekGrad.addColorStop(0, 'rgba(240, 148, 86, 0.22)');
      cheekGrad.addColorStop(1, 'rgba(240, 148, 86, 0)');
      ctx.fillStyle = cheekGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, 22, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Smooth vertical gradient texture transitioning Milk Frog's yellow arms/legs into olive-brown (#4D4822) wrists/ankles.
 */
function createLimbGradientTexture(
  topHex: string,
  bottomHex: string,
  splitStart: number,
  splitEnd: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = 64;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, topHex);
    grad.addColorStop(splitStart, topHex);
    grad.addColorStop(splitEnd, bottomHex);
    grad.addColorStop(1, bottomHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createStarMesh(material: THREE.Material, radius = 0.085): THREE.Mesh {
  const shape = new THREE.Shape();
  const spikes = 5;
  const outer = radius;
  const inner = radius * 0.44;
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const angle = (i * Math.PI) / spikes - Math.PI * 0.5;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: radius * 0.34,
    bevelEnabled: true,
    bevelThickness: radius * 0.12,
    bevelSize: radius * 0.1,
    bevelSegments: 2,
  });
  geo.center();
  return new THREE.Mesh(geo, material);
}

function buildSharedEffects(theme: UiTheme) {
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), shadowMat);
  contactShadow.rotation.x = -Math.PI * 0.5;
  contactShadow.position.y = 0.008;

  const ringTex = createGlowRingTexture();
  const feverRingMat = new THREE.MeshBasicMaterial({
    map: ringTex,
    color: THEME_ACCENT_HEX[theme],
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const feverRing = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.75), feverRingMat);
  feverRing.rotation.x = -Math.PI * 0.5;
  feverRing.position.y = 0.016;
  feverRing.visible = false;

  const auraRingMat = new THREE.MeshBasicMaterial({
    map: ringTex,
    color: 0xffb6c1,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const auraRing = new THREE.Mesh(new THREE.PlaneGeometry(1.68, 1.68), auraRingMat);
  auraRing.rotation.x = -Math.PI * 0.5;
  auraRing.position.y = 0.022;
  auraRing.visible = false;

  const starGroup = new THREE.Group();
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.55,
    roughness: 0.25,
    metalness: 0.35,
  });
  const stars: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const s = createStarMesh(starMat, i % 2 === 0 ? 0.088 : 0.065);
    starGroup.add(s);
    stars.push(s);
  }
  starGroup.visible = false;

  return {
    contactShadow,
    feverRing,
    feverRingMat,
    auraRing,
    auraRingMat,
    starGroup,
    stars,
  };
}

function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      geometries.add(mesh.geometry);
    }
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => materials.add(m));
    } else if (mat) {
      materials.add(mat);
    }
  });

  materials.forEach((m) => {
    const record = m as unknown as Record<string, unknown>;
    for (const key of ['map', 'emissiveMap', 'roughnessMap', 'normalMap', 'alphaMap']) {
      const val = record[key];
      if (val instanceof THREE.Texture) {
        textures.add(val);
      }
    }
    m.dispose();
  });
  textures.forEach((t) => t.dispose());
  geometries.forEach((g) => g.dispose());
}

/**
 * ============================================================================
 *  1) MILK FROG HIGH-FIDELITY PROCEDURAL 3D RIG (builtin-milkfrog)
 * ============================================================================
 */
function buildMilkFrogRig(theme: UiTheme, maxAnisotropy: number): ProceduralPetRig {
  const root = new THREE.Group();
  const characterGroup = new THREE.Group();
  root.add(characterGroup);

  const fx = buildSharedEffects(theme);
  root.add(fx.contactShadow);
  root.add(fx.feverRing);
  root.add(fx.auraRing);
  characterGroup.add(fx.starGroup);

  const bodyPivot = new THREE.Group();
  bodyPivot.position.y = 0.24;
  characterGroup.add(bodyPivot);

  // Seamless pear-shaped single-piece torso via smooth Bezier Spline + LatheGeometry
  // Coordinates are relative to bodyPivot (y = 0 at base of pear belly, y = 1.48 at rounded head crown)
  const profileCurve = new THREE.SplineCurve([
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.24, 0.02),
    new THREE.Vector2(0.49, 0.14),
    new THREE.Vector2(0.61, 0.36),
    new THREE.Vector2(0.60, 0.60),
    new THREE.Vector2(0.51, 0.86),
    new THREE.Vector2(0.42, 1.09),
    new THREE.Vector2(0.36, 1.28),
    new THREE.Vector2(0.26, 1.42),
    new THREE.Vector2(0.12, 1.48),
    new THREE.Vector2(0.0, 1.50),
  ]);
  const lathePoints = profileCurve.getPoints(42);
  // phiStart = Math.PI places UV seam at -Z (back) and u = 0.5 at +Z (exact front belly)
  const torsoGeo = new THREE.LatheGeometry(lathePoints, 48, Math.PI, Math.PI * 2);
  torsoGeo.computeVertexNormals();

  const bodyTex = createMilkFrogBodyTexture(maxAnisotropy);
  const bodyMat = createVinylMaterial(0xffffff, {
    map: bodyTex,
    roughness: 0.52,
    metalness: 0.03,
  });
  const torsoMesh = new THREE.Mesh(torsoGeo, bodyMat);
  // Subtle organic front-to-back fullness for pear silhouette
  torsoMesh.scale.set(1.02, 1.0, 0.96);
  bodyPivot.add(torsoMesh);

  // Face group attached to upper pear head (moves smoothly with chibi proportion & subtle gaze)
  const faceGroup = new THREE.Group();
  faceGroup.position.set(0, 1.15, 0);
  bodyPivot.add(faceGroup);

  const yellowMat = createVinylMaterial(0xf6c942, { roughness: 0.52, metalness: 0.03 });
  const greenEyeMat = createVinylMaterial(0x62a370, { roughness: 0.44, metalness: 0.03 });
  const pupilMat = createVinylMaterial(0x141618, { roughness: 0.09, metalness: 0.06 });
  const whiteGlossMat = createVinylMaterial(0xffffff, { roughness: 0.12, metalness: 0.02 });
  const oliveMat = createVinylMaterial(0x4d4822, { roughness: 0.56, metalness: 0.04 });
  const mouthDarkMat = createVinylMaterial(0x281416, { roughness: 0.65, metalness: 0.02 });
  const tongueMat = createVinylMaterial(0xe06a7c, { roughness: 0.5, metalness: 0.02 });
  const starPupilMat = new THREE.MeshStandardMaterial({
    color: 0xfff59d,
    emissive: 0xfacc15,
    emissiveIntensity: 0.8,
    roughness: 0.18,
    metalness: 0.2,
  });

  // Left & Right protruding sage-green eye domes
  const buildFrogEye = (side: -1 | 1) => {
    const eyeRoot = new THREE.Group();
    eyeRoot.position.set(side * 0.21, 0.22, 0.16);
    eyeRoot.rotation.z = -side * 0.16;
    eyeRoot.rotation.y = side * 0.14;

    // Yellow base collar smoothly blending green bulb into pear head
    const collar = new THREE.Mesh(
      new THREE.SphereGeometry(0.145, 24, 18),
      yellowMat
    );
    collar.scale.set(1.04, 0.86, 0.98);
    collar.position.set(0, -0.04, -0.02);
    eyeRoot.add(collar);

    // Protruding sage-green eye socket bulb (#62A370)
    const greenBulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.148, 28, 22),
      greenEyeMat
    );
    greenBulb.scale.set(1.0, 1.02, 0.95);
    eyeRoot.add(greenBulb);

    // Pupil rig (tracks pointer gaze)
    const pupilPivot = new THREE.Group();
    pupilPivot.position.set(0, 0.0, 0.118);
    eyeRoot.add(pupilPivot);

    const pupil = new THREE.Mesh(
      new THREE.SphereGeometry(0.068, 20, 16),
      pupilMat
    );
    pupil.scale.set(1.0, 1.0, 0.56);
    pupilPivot.add(pupil);

    // Crisp catchlight dot
    const catchLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 12, 10),
      whiteGlossMat
    );
    catchLight.position.set(0.024, 0.028, 0.032);
    pupilPivot.add(catchLight);

    const catchLightMini = new THREE.Mesh(
      new THREE.SphereGeometry(0.011, 10, 8),
      whiteGlossMat
    );
    catchLightMini.position.set(-0.022, -0.018, 0.032);
    pupilPivot.add(catchLightMini);

    // Starry catchlight shown during 'correct' cheer
    const starCatch = createStarMesh(starPupilMat, 0.045);
    starCatch.position.set(0, 0.005, 0.038);
    starCatch.visible = false;
    pupilPivot.add(starCatch);

    // Upper eyelid hemisphere for natural blinking
    const lidPivot = new THREE.Group();
    const lidMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.155, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.54),
      yellowMat
    );
    lidPivot.add(lidMesh);
    lidPivot.rotation.x = -Math.PI * 0.58; // open resting angle
    eyeRoot.add(lidPivot);

    // Squinting happy / belly-laugh crescent arc (hidden by default)
    const squintArc = new THREE.Mesh(
      new THREE.TorusGeometry(0.072, 0.017, 10, 20, Math.PI * 0.92),
      pupilMat
    );
    squintArc.position.set(0, -0.015, 0.145);
    squintArc.rotation.z = Math.PI * 0.04;
    squintArc.visible = false;
    eyeRoot.add(squintArc);

    faceGroup.add(eyeRoot);
    return { eyeRoot, pupilPivot, lidPivot, squintArc, starCatch };
  };

  const eyeL = buildFrogEye(-1);
  const eyeR = buildFrogEye(1);

  // Deadpan straight horizontal mouth slit ('一字嘴')
  const mouthNeutral = new THREE.Group();
  mouthNeutral.position.set(0, -0.02, 0.375);
  const mouthCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.115, 0.003, -0.024),
    new THREE.Vector3(-0.055, -0.001, -0.003),
    new THREE.Vector3(0, -0.002, 0.004),
    new THREE.Vector3(0.055, -0.001, -0.003),
    new THREE.Vector3(0.115, 0.003, -0.024),
  ]);
  const mouthSlit = new THREE.Mesh(
    new THREE.TubeGeometry(mouthCurve, 16, 0.011, 8, false),
    pupilMat
  );
  mouthNeutral.add(mouthSlit);
  faceGroup.add(mouthNeutral);

  // Wide-open laughing mouth with upper & lower white teeth arcs (toggled during 'wrong/laugh')
  const mouthLaugh = new THREE.Group();
  mouthLaugh.position.set(0, -0.035, 0.362);

  // Dark mouth cavity oval conforming to front curve
  const cavity = new THREE.Mesh(
    new THREE.SphereGeometry(0.135, 22, 18),
    mouthDarkMat
  );
  cavity.scale.set(1.22, 0.78, 0.42);
  mouthLaugh.add(cavity);

  // Pink tongue at bottom of cavity
  const tongue = new THREE.Mesh(
    new THREE.SphereGeometry(0.072, 16, 12),
    tongueMat
  );
  tongue.scale.set(1.18, 0.55, 0.52);
  tongue.position.set(0, -0.052, 0.022);
  mouthLaugh.add(tongue);

  // Curved upper white teeth row
  const upperTeethCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.11, 0.048, 0.022),
    new THREE.Vector3(-0.05, 0.062, 0.048),
    new THREE.Vector3(0, 0.066, 0.056),
    new THREE.Vector3(0.05, 0.062, 0.048),
    new THREE.Vector3(0.11, 0.048, 0.022),
  ]);
  const upperTeeth = new THREE.Mesh(
    new THREE.TubeGeometry(upperTeethCurve, 16, 0.019, 8, false),
    whiteGlossMat
  );
  mouthLaugh.add(upperTeeth);

  // Curved lower white teeth row
  const lowerTeethCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.092, -0.055, 0.024),
    new THREE.Vector3(0, -0.072, 0.052),
    new THREE.Vector3(0.092, -0.055, 0.024),
  ]);
  const lowerTeeth = new THREE.Mesh(
    new THREE.TubeGeometry(lowerTeethCurve, 14, 0.016, 8, false),
    whiteGlossMat
  );
  mouthLaugh.add(lowerTeeth);

  mouthLaugh.visible = false;
  faceGroup.add(mouthLaugh);

  // Smooth yellow -> olive-brown limb gradient textures
  const armGradTex = createLimbGradientTexture('#F6C942', '#4D4822', 0.52, 0.86, maxAnisotropy);
  const armMat = createVinylMaterial(0xffffff, {
    map: armGradTex,
    roughness: 0.52,
    metalness: 0.03,
  });

  // Curved plump short arms wrapping onto belly sides with 4 rounded olive-brown fingers
  const buildFrogArm = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.44, 0.88, 0.08);

    // Tapered curved arm built as segmented lofted cylinder rotated along forward curve
    const upperArm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.102, 0.088, 0.34, 18),
      armMat
    );
    upperArm.position.set(side * 0.05, -0.14, 0.09);
    upperArm.rotation.z = side * 0.32;
    upperArm.rotation.x = -0.58;
    pivot.add(upperArm);

    // Soft shoulder cap
    const shoulderCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.105, 16, 14),
      yellowMat
    );
    shoulderCap.position.set(side * 0.01, -0.01, 0.0);
    pivot.add(shoulderCap);

    // Olive-brown rounded hand palm + 4 chubby rounded fingers hugging belly
    const handGroup = new THREE.Group();
    handGroup.position.set(side * 0.09, -0.28, 0.20);
    handGroup.rotation.y = -side * 0.48;
    handGroup.rotation.x = 0.25;

    const palm = new THREE.Mesh(
      new THREE.SphereGeometry(0.076, 16, 14),
      oliveMat
    );
    palm.scale.set(1.05, 0.72, 1.1);
    handGroup.add(palm);

    // 4 rounded fingers fanned organically
    const fingerSpecs = [
      { x: -0.052, z: 0.068, ry: -0.34, len: 0.055 },
      { x: -0.018, z: 0.084, ry: -0.1, len: 0.064 },
      { x: 0.018, z: 0.084, ry: 0.1, len: 0.064 },
      { x: 0.052, z: 0.066, ry: 0.34, len: 0.052 },
    ];
    for (const f of fingerSpecs) {
      const finger = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.019, f.len, 6, 10),
        oliveMat
      );
      finger.rotation.x = Math.PI * 0.5;
      finger.rotation.z = -f.ry;
      finger.position.set(f.x, -0.005, f.z);
      handGroup.add(finger);
    }

    pivot.add(handGroup);
    bodyPivot.add(pivot);
    return pivot;
  };

  const armL = buildFrogArm(-1);
  const armR = buildFrogArm(1);

  // Short slightly tapered yellow legs -> flat splayed 3-toed olive-brown webbed duck feet
  const legGradTex = createLimbGradientTexture('#F6C942', '#4D4822', 0.42, 0.85, maxAnisotropy);
  const legMat = createVinylMaterial(0xffffff, {
    map: legGradTex,
    roughness: 0.52,
    metalness: 0.03,
  });

  const buildFrogLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.24, 0.30, 0.02);

    const thigh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.088, 0.25, 18),
      legMat
    );
    thigh.position.set(0, -0.12, 0);
    hip.add(thigh);

    // Flat splayed 3-toed webbed duck foot
    const footGroup = new THREE.Group();
    footGroup.position.set(0, -0.255, 0.075);
    footGroup.rotation.y = side * 0.28;

    // Heel / ankle pad
    const heel = new THREE.Mesh(
      new THREE.SphereGeometry(0.088, 16, 12),
      oliveMat
    );
    heel.scale.set(1.05, 0.44, 1.15);
    heel.position.set(0, 0.01, -0.03);
    footGroup.add(heel);

    // Broad triangular webbed forefoot pad
    const webShape = new THREE.Shape();
    webShape.moveTo(-0.065, -0.04);
    webShape.quadraticCurveTo(-0.155, 0.06, -0.145, 0.145);
    webShape.quadraticCurveTo(-0.07, 0.12, 0, 0.175);
    webShape.quadraticCurveTo(0.07, 0.12, 0.145, 0.145);
    webShape.quadraticCurveTo(0.155, 0.06, 0.065, -0.04);
    webShape.closePath();

    const webGeo = new THREE.ExtrudeGeometry(webShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.01,
      bevelSegments: 2,
    });
    webGeo.rotateX(Math.PI * 0.5);
    const webMesh = new THREE.Mesh(webGeo, oliveMat);
    webMesh.position.set(0, 0.026, -0.01);
    footGroup.add(webMesh);

    // 3 plump splayed webbed toes
    const toeAngles = [-0.46, 0, 0.46];
    for (const a of toeAngles) {
      const toe = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.028, 0.11, 6, 10),
        oliveMat
      );
      toe.scale.set(1.0, 1.0, 0.65);
      toe.rotation.x = Math.PI * 0.5;
      toe.rotation.z = -a;
      toe.position.set(Math.sin(a) * 0.105, 0.015, Math.cos(a) * 0.105);
      footGroup.add(toe);
    }

    hip.add(footGroup);
    characterGroup.add(hip);
    return hip;
  };

  const legL = buildFrogLeg(-1);
  const legR = buildFrogLeg(1);

  // Blink state + damped animation variables (zero GC allocations)
  let chibiBlend = 0;
  let nextBlinkAt = 2.6;
  let blinkElapsed = 99;
  let smoothGazeX = 0;
  let smoothGazeY = 0;
  let smoothLeanZ = 0;
  let smoothLeanX = 0;

  const update = (inp: PetAnimationInput) => {
    const {
      dt,
      elapsed,
      proportion,
      reaction,
      reactionElapsed,
      wrongStyle,
      isFever,
      isDragging,
      dragVx,
      dragVy,
      dropElapsed,
      gazeX,
      gazeY,
    } = inp;

    const targetChibi = proportion === 'chibi' ? 1 : 0;
    chibiBlend = THREE.MathUtils.damp(chibiBlend, targetChibi, 7.5, dt);

    // Blink scheduler (3-5 seconds)
    if (elapsed >= nextBlinkAt) {
      blinkElapsed = 0;
      nextBlinkAt = elapsed + 3.0 + Math.random() * 2.2;
    }
    blinkElapsed += dt;
    const blinkPhase =
      blinkElapsed < 0.16 ? Math.sin((blinkElapsed / 0.16) * Math.PI) : 0;

    // Gaze smoothing
    smoothGazeX = THREE.MathUtils.damp(smoothGazeX, gazeX, 7, dt);
    smoothGazeY = THREE.MathUtils.damp(smoothGazeY, gazeY, 7, dt);

    // Base proportion morphing (Normal upright pear <-> Chibi seated chubby frog with 1.35x eyes)
    const baseScaleX = THREE.MathUtils.lerp(1.02, 1.22, chibiBlend);
    const baseScaleY = THREE.MathUtils.lerp(1.0, 0.78, chibiBlend);
    const baseScaleZ = THREE.MathUtils.lerp(0.96, 1.15, chibiBlend);

    // Idle breathing + fever bounce tempo
    const idleFreq = isFever ? 4.4 : 2.2;
    const breathe = Math.sin(elapsed * idleFreq);
    let bodyY = THREE.MathUtils.lerp(0.24, 0.13, chibiBlend) + breathe * (isFever ? 0.025 : 0.012);
    let squashX = 1 - breathe * 0.016;
    let squashY = 1 + breathe * 0.018;
    let bodyRotX = 0;
    let bodyRotY = smoothGazeX * 0.24;
    let bodyRotZ = 0;

    // Default arm & leg resting targets
    let armLRotX = 0.04 + Math.sin(elapsed * idleFreq + 0.5) * 0.05;
    let armRRotX = 0.04 + Math.sin(elapsed * idleFreq + 0.5) * 0.05;
    let armLRotZ = THREE.MathUtils.lerp(0.06, -0.08, chibiBlend);
    let armRRotZ = THREE.MathUtils.lerp(-0.06, 0.08, chibiBlend);
    let armLRotY = 0;
    let armRRotY = 0;

    // Chibi swings both legs forward into seated frog pose
    let legLRotX = THREE.MathUtils.lerp(0, -1.22, chibiBlend);
    let legRRotX = THREE.MathUtils.lerp(0, -1.22, chibiBlend);
    let legLRotZ = THREE.MathUtils.lerp(0, -0.22, chibiBlend);
    let legRRotZ = THREE.MathUtils.lerp(0, 0.22, chibiBlend);
    let legY = THREE.MathUtils.lerp(0.30, 0.22, chibiBlend);
    let legZ = THREE.MathUtils.lerp(0.02, 0.30, chibiBlend);

    // Facial state flags
    let showLaughMouth = false;
    let showSquintEyes = false;
    let showStarEyes = false;
    let showStarsFX = false;
    let auraMode: 'none' | 'comfort' | 'strict' = 'none';

    // Landing jelly spring after drag release
    if (!isDragging && dropElapsed < 0.55) {
      const p = dropElapsed / 0.55;
      const spring = Math.exp(-p * 5.2) * Math.sin(p * Math.PI * 3.5);
      squashX += -spring * 0.2;
      squashY += spring * 0.24;
    }

    // Drag state: inertial lean, dangling swaying feet, spread arms
    if (isDragging) {
      const targetLeanZ = THREE.MathUtils.clamp(-dragVx * 0.024, -0.36, 0.36);
      const targetLeanX = THREE.MathUtils.clamp(dragVy * 0.016, -0.22, 0.22);
      smoothLeanZ = THREE.MathUtils.damp(smoothLeanZ, targetLeanZ, 12, dt);
      smoothLeanX = THREE.MathUtils.damp(smoothLeanX, targetLeanX, 12, dt);

      bodyRotZ = smoothLeanZ;
      bodyRotX = smoothLeanX + 0.08;
      bodyY += 0.12;
      squashX = 0.94;
      squashY = 1.08;

      armLRotZ = -0.68 + Math.sin(elapsed * 10) * 0.12;
      armRRotZ = 0.68 - Math.sin(elapsed * 10) * 0.12;
      armLRotX = -0.25;
      armRRotX = -0.25;

      legLRotX = 0.24 + Math.sin(elapsed * 12) * 0.28;
      legRRotX = 0.24 - Math.sin(elapsed * 12) * 0.28;
      legLRotZ = 0.08;
      legRRotZ = -0.08;
      legY = 0.32;
      legZ = 0.02;
    } else {
      smoothLeanZ = THREE.MathUtils.damp(smoothLeanZ, 0, 10, dt);
      smoothLeanX = THREE.MathUtils.damp(smoothLeanX, 0, 10, dt);

      if (reaction === 'correct') {
        // Joyful double-hop, raised waving arms, starry eyes + golden 3D stars!
        const hopWave = Math.abs(Math.sin(reactionElapsed * 7.2));
        const jumpHeight = hopWave * 0.34;
        bodyY += jumpHeight;
        legY += jumpHeight;
        squashY = 1 + (hopWave - 0.35) * 0.16;
        squashX = 1 - (hopWave - 0.35) * 0.12;

        armLRotZ = -1.95 + Math.sin(reactionElapsed * 15) * 0.28;
        armRRotZ = 1.95 - Math.sin(reactionElapsed * 15) * 0.28;
        armLRotX = -0.35;
        armRRotX = -0.35;
        bodyRotZ = Math.sin(reactionElapsed * 7.2) * 0.11;

        showStarEyes = true;
        showStarsFX = true;
      } else if (reaction === 'wrong') {
        if (wrongStyle === 'laugh') {
          // Signature Milk Frog belly laugh! Wide open teeth mouth, squinted eyes, hands clutching belly, rocking violently
          showLaughMouth = true;
          showSquintEyes = true;
          const rock = Math.sin(reactionElapsed * 16.5);
          bodyRotX = -0.18 + rock * 0.22;
          bodyRotZ = Math.sin(reactionElapsed * 8.25) * 0.14;
          bodyY += Math.abs(rock) * 0.055;
          squashX = 1 + rock * 0.07;
          squashY = 1 - rock * 0.06;

          // Hands press tightly onto belly while trembling
          armLRotZ = 0.36;
          armRRotZ = -0.36;
          armLRotX = -0.45 + rock * 0.12;
          armRRotX = -0.45 - rock * 0.12;
          armLRotY = 0.35;
          armRRotY = -0.35;
        } else if (wrongStyle === 'comfort') {
          bodyRotZ = 0.18;
          armRRotZ = 1.15;
          armRRotX = -0.65 + Math.sin(reactionElapsed * 7.5) * 0.25;
          auraMode = 'comfort';
        } else if (wrongStyle === 'tsundere') {
          bodyRotY = -0.48;
          bodyRotZ = -0.08;
          armLRotZ = -0.42;
          armRRotZ = 0.42;
          // Little foot stomp
          const stomp = Math.max(0, Math.sin(reactionElapsed * 12));
          legRRotX -= stomp * 0.35;
          bodyY += stomp * 0.03;
        } else {
          // strict
          bodyRotY = Math.sin(reactionElapsed * 5.2) * 0.26;
          armLRotZ = 0.45;
          armRRotZ = -0.45;
          armLRotX = -0.5;
          armRRotX = -0.5;
          auraMode = 'strict';
        }
      }
    }

    // Apply transforms
    bodyPivot.position.y = bodyY;
    bodyPivot.rotation.set(bodyRotX, bodyRotY, bodyRotZ);
    torsoMesh.scale.set(baseScaleX * squashX, baseScaleY * squashY, baseScaleZ * squashX);

    // Keep face perched accurately on pear crown as torso morphs height
    faceGroup.position.y = 1.15 * baseScaleY * squashY;
    faceGroup.position.z = THREE.MathUtils.lerp(0.0, 0.06, chibiBlend);

    // Eye scale enlarges 1.35x in chibi mode
    const eyeScale = THREE.MathUtils.lerp(1.0, 1.35, chibiBlend);
    const eyeSpread = THREE.MathUtils.lerp(0.21, 0.245, chibiBlend);
    eyeL.eyeRoot.position.x = -eyeSpread;
    eyeR.eyeRoot.position.x = eyeSpread;
    eyeL.eyeRoot.scale.setScalar(eyeScale);
    eyeR.eyeRoot.scale.setScalar(eyeScale);

    // Pupil gaze offset + blink eyelid + squint/star toggles
    const px = smoothGazeX * 0.032;
    const py = smoothGazeY * 0.025;
    eyeL.pupilPivot.position.set(px, py, 0.118);
    eyeR.pupilPivot.position.set(px, py, 0.118);

    const lidClosed = showSquintEyes ? 0.0 : blinkPhase;
    const lidRot = THREE.MathUtils.lerp(-Math.PI * 0.58, -0.08, lidClosed);
    eyeL.lidPivot.rotation.x = lidRot;
    eyeR.lidPivot.rotation.x = lidRot;
    eyeL.lidPivot.visible = !showSquintEyes;
    eyeR.lidPivot.visible = !showSquintEyes;

    eyeL.pupilPivot.visible = !showSquintEyes;
    eyeR.pupilPivot.visible = !showSquintEyes;
    eyeL.squintArc.visible = showSquintEyes;
    eyeR.squintArc.visible = showSquintEyes;
    eyeL.starCatch.visible = showStarEyes;
    eyeR.starCatch.visible = showStarEyes;
    if (showStarEyes) {
      eyeL.starCatch.rotation.z = elapsed * 4.5;
      eyeR.starCatch.rotation.z = -elapsed * 4.5;
    }

    mouthNeutral.visible = !showLaughMouth;
    mouthLaugh.visible = showLaughMouth;
    if (showLaughMouth) {
      const jawBounce = 1 + Math.sin(reactionElapsed * 24) * 0.12;
      mouthLaugh.scale.set(1.0, jawBounce, 1.0);
    }

    // Arms follow torso shoulder width/height smoothly
    const shoulderX = 0.44 * baseScaleX;
    const shoulderY = 0.88 * baseScaleY * squashY;
    armL.position.set(-shoulderX, shoulderY, 0.08 * baseScaleZ);
    armR.position.set(shoulderX, shoulderY, 0.08 * baseScaleZ);
    armL.rotation.set(armLRotX, armLRotY, armLRotZ);
    armR.rotation.set(armRRotX, armRRotY, armRRotZ);

    // Legs
    legL.position.set(-0.24 * baseScaleX, legY, legZ);
    legR.position.set(0.24 * baseScaleX, legY, legZ);
    legL.rotation.set(legLRotX, 0, legLRotZ);
    legR.rotation.set(legRRotX, 0, legRRotZ);

    // Contact shadow softens when airborne
    const lift = Math.max(0, bodyY - THREE.MathUtils.lerp(0.24, 0.13, chibiBlend));
    const shadowScale = THREE.MathUtils.clamp(1.06 - lift * 0.7, 0.62, 1.15);
    fx.contactShadow.scale.setScalar(shadowScale * THREE.MathUtils.lerp(1.0, 1.12, chibiBlend));
    (fx.contactShadow.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(
      0.86 - lift * 1.1,
      0.28,
      0.86
    );

    // Correct golden stars FX
    fx.starGroup.visible = showStarsFX;
    if (showStarsFX) {
      const topY = bodyY + 1.62 * baseScaleY + 0.16;
      fx.starGroup.position.y = topY;
      fx.stars.forEach((s, i) => {
        const angle = reactionElapsed * 3.4 + (i * Math.PI * 2) / fx.stars.length;
        const rad = 0.42 + Math.sin(reactionElapsed * 5 + i) * 0.07;
        s.position.set(
          Math.cos(angle) * rad,
          Math.sin(reactionElapsed * 6 + i * 1.3) * 0.11,
          Math.sin(angle) * rad * 0.55
        );
        s.rotation.y = reactionElapsed * 5 + i;
        s.rotation.z = Math.sin(reactionElapsed * 4 + i) * 0.4;
      });
    }

    // Aura Ring FX (comfort / strict)
    if (auraMode !== 'none') {
      fx.auraRing.visible = true;
      fx.auraRingMat.color.setHex(auraMode === 'strict' ? 0x38bdf8 : 0xfda4af);
      const pulse = 0.92 + Math.sin(reactionElapsed * 6.5) * 0.16;
      fx.auraRing.scale.setScalar(pulse);
      fx.auraRing.rotation.z = reactionElapsed * (auraMode === 'strict' ? -2.2 : 1.1);
      fx.auraRingMat.opacity = 0.65 + Math.sin(reactionElapsed * 6.5) * 0.2;
    } else {
      fx.auraRing.visible = false;
    }

    // Fever floor glow ring
    fx.feverRing.visible = isFever;
    if (isFever) {
      fx.feverRing.rotation.z = elapsed * 1.5;
      const feverPulse = 0.96 + Math.sin(elapsed * 5.2) * 0.08;
      fx.feverRing.scale.setScalar(feverPulse);
      fx.feverRingMat.opacity = 0.68 + Math.sin(elapsed * 5.2) * 0.18;
    }
  };

  return {
    root,
    characterGroup,
    isFrog: true,
    update,
    setTheme: (nextTheme) => {
      fx.feverRingMat.color.setHex(THEME_ACCENT_HEX[nextTheme]);
    },
    dispose: () => disposeObjectTree(root),
  };
}

export function createProceduralPetRig(
  _characterId: string,
  _characterName: string,
  theme: UiTheme,
  maxAnisotropy: number
): ProceduralPetRig {
  return buildMilkFrogRig(theme, maxAnisotropy);
}

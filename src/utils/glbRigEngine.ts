import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMUtils, type VRM } from '@pixiv/three-vrm';
import type { GlbClipMap, GlbDiagnosticReport } from '../types/companion';
import type { UiTheme } from '../types/quiz';
import type { PetAnimationInput } from './proceduralPetRig';

const THEME_ACCENT_HEX: Record<UiTheme, number> = {
  academic: 0x0d9488,
  sakura: 0xec4899,
  kuromi: 0x9333ea,
  midnight: 0x38bdf8,
  butter: 0xf59e0b,
};

interface MatchedHumanoidBones {
  spine?: THREE.Bone;
  chest?: THREE.Bone;
  neck?: THREE.Bone;
  head?: THREE.Bone;
  leftUpperArm?: THREE.Bone;
  rightUpperArm?: THREE.Bone;
  leftForeArm?: THREE.Bone;
  rightForeArm?: THREE.Bone;
  leftUpLeg?: THREE.Bone;
  rightUpLeg?: THREE.Bone;
}

interface BoneRestPose {
  bone: THREE.Bone;
  restRot: THREE.Euler;
  /** Which local axis ('x' | 'y' | 'z') drops an arm downward in this rig's convention */
  dropAxis: 'x' | 'y' | 'z';
  dropSign: number;
  /** Which local axis swings arm forward */
  forwardAxis: 'x' | 'y' | 'z';
  forwardSign: number;
}

export interface GlbRigController {
  root: THREE.Group;
  report: GlbDiagnosticReport;
  update: (input: PetAnimationInput) => void;
  setTheme: (theme: UiTheme) => void;
  setClipMap: (clipMap?: GlbClipMap) => void;
  dispose: () => void;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
    g.addColorStop(0, 'rgba(15,23,42,0.42)');
    g.addColorStop(0.55, 'rgba(15,23,42,0.16)');
    g.addColorStop(1, 'rgba(15,23,42,0)');
    ctx.fillStyle = g;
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
    const cx = 128;
    const cy = 128;
    const grad = ctx.createRadialGradient(cx, cy, 66, cx, cy, 124);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.4, 'rgba(255,255,255,0.22)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0.92)');
    grad.addColorStop(0.8, 'rgba(255,255,255,0.3)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStarMesh(material: THREE.Material, radius = 0.08): THREE.Mesh {
  const shape = new THREE.Shape();
  const spikes = 5;
  const inner = radius * 0.44;
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? radius : inner;
    const angle = (i * Math.PI) / spikes - Math.PI * 0.5;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: radius * 0.3,
    bevelEnabled: true,
    bevelThickness: radius * 0.1,
    bevelSize: radius * 0.08,
    bevelSegments: 2,
  });
  geo.center();
  return new THREE.Mesh(geo, material);
}

/**
 * Fuzzy-matches humanoid skeleton bones across Mixamo, VRoid/VRM, Blender, and Unity naming conventions.
 */
function matchHumanoidBones(bones: THREE.Bone[]): MatchedHumanoidBones {
  const matched: MatchedHumanoidBones = {};
  const norm = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

  const isLeft = (raw: string) =>
    /(^|[^a-z])(left|l)($|[^a-z])|left|bipl|arml|_l$|\.l$/i.test(raw);
  const isRight = (raw: string) =>
    /(^|[^a-z])(right|r)($|[^a-z])|right|bipr|armr|_r$|\.r$/i.test(raw);

  for (const bone of bones) {
    const raw = bone.name;
    const n = norm(raw);

    if (!matched.head && /head/.test(n) && !/end|top|tip|hair|eye/.test(n)) {
      matched.head = bone;
      continue;
    }
    if (!matched.neck && /neck/.test(n)) {
      matched.neck = bone;
      continue;
    }
    if (!matched.chest && /chest|spine2|upperchest|torso/.test(n)) {
      matched.chest = bone;
      continue;
    }
    if (!matched.spine && /spine1|spine/.test(n) && !/spine2/.test(n)) {
      matched.spine = bone;
      continue;
    }

    // Upper arms (avoid forearm/hand/shoulder/clavicle)
    const isArmCandidate =
      (/upperarm|arm|humerus/.test(n) &&
        !/forearm|lowerarm|hand|wrist|finger|shoulder|clavicle|collar|twist|roll/.test(n));
    if (isArmCandidate) {
      if (!matched.leftUpperArm && isLeft(raw)) {
        matched.leftUpperArm = bone;
        continue;
      }
      if (!matched.rightUpperArm && isRight(raw)) {
        matched.rightUpperArm = bone;
        continue;
      }
    }

    // Forearms
    const isForearmCandidate =
      /forearm|lowerarm|elbow/.test(n) && !/twist|roll|hand|wrist/.test(n);
    if (isForearmCandidate) {
      if (!matched.leftForeArm && isLeft(raw)) {
        matched.leftForeArm = bone;
        continue;
      }
      if (!matched.rightForeArm && isRight(raw)) {
        matched.rightForeArm = bone;
        continue;
      }
    }

    // Upper legs / thighs
    const isLegCandidate =
      /upleg|upperleg|thigh/.test(n) && !/twist|roll|lower|shin|calf|foot/.test(n);
    if (isLegCandidate) {
      if (!matched.leftUpLeg && isLeft(raw)) {
        matched.leftUpLeg = bone;
        continue;
      }
      if (!matched.rightUpLeg && isRight(raw)) {
        matched.rightUpLeg = bone;
        continue;
      }
    }
  }

  return matched;
}

/**
 * Inspects a bone's actual local orientation relative to world space so T-Pose arm drop
 * works accurately regardless of whether the rig comes from Mixamo, VRoid/VRM, or Blender.
 */
function calibrateArmRestPose(
  bone: THREE.Bone,
  side: 'left' | 'right',
  childHint?: THREE.Bone
): BoneRestPose {
  const restRot = bone.rotation.clone();
  const worldPos = new THREE.Vector3();
  const childWorldPos = new THREE.Vector3();
  bone.getWorldPosition(worldPos);

  const targetChild = childHint ?? bone.children.find((c) => (c as THREE.Bone).isBone);
  if (!targetChild) {
    return {
      bone,
      restRot,
      dropAxis: 'z',
      dropSign: side === 'left' ? -1 : 1,
      forwardAxis: 'x',
      forwardSign: 1,
    };
  }

  targetChild.getWorldPosition(childWorldPos);
  const baseDir = childWorldPos.clone().sub(worldPos).normalize();

  // Probe small +0.35 rad rotations on each local axis to discover which axis lowers world Y most cleanly
  let bestDropAxis: 'x' | 'y' | 'z' = 'z';
  let bestDropSign = side === 'left' ? -1 : 1;
  let bestDropScore = -Infinity;

  let bestFwdAxis: 'x' | 'y' | 'z' = 'x';
  let bestFwdSign = 1;
  let bestFwdScore = -Infinity;

  const axes: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z'];
  for (const axis of axes) {
    for (const sign of [-1, 1]) {
      bone.rotation.copy(restRot);
      bone.rotation[axis] += sign * 0.45;
      bone.updateMatrixWorld(true);
      targetChild.getWorldPosition(childWorldPos);
      const testDir = childWorldPos.clone().sub(worldPos).normalize();
      const deltaY = baseDir.y - testDir.y; // positive means arm moved DOWN
      const deltaZ = testDir.z - baseDir.z; // positive means arm moved FORWARD (+Z)

      // Prefer pure downward drop without excessive Z twist
      const dropScore = deltaY - Math.abs(deltaZ) * 0.35;
      if (dropScore > bestDropScore) {
        bestDropScore = dropScore;
        bestDropAxis = axis;
        bestDropSign = sign;
      }

      const fwdScore = deltaZ - Math.abs(deltaY) * 0.25;
      if (fwdScore > bestFwdScore) {
        bestFwdScore = fwdScore;
        bestFwdAxis = axis;
        bestFwdSign = sign;
      }
    }
  }

  bone.rotation.copy(restRot);
  bone.updateMatrixWorld(true);

  return {
    bone,
    restRot,
    dropAxis: bestDropAxis,
    dropSign: bestDropSign,
    forwardAxis: bestFwdAxis,
    forwardSign: bestFwdSign,
  };
}

function findBestClip(
  clips: THREE.AnimationClip[],
  preferredName: string | undefined,
  regex: RegExp,
  fallbackIndex?: number
): THREE.AnimationClip | null {
  if (clips.length === 0) return null;
  if (preferredName) {
    const exact = clips.find((c) => c.name === preferredName);
    if (exact) return exact;
  }
  const matched = clips.find((c) => regex.test(c.name));
  if (matched) return matched;
  if (fallbackIndex !== undefined && clips[fallbackIndex]) {
    return clips[fallbackIndex];
  }
  return null;
}

/**
 * Normalizes a loaded GLTF scene, diagnoses its animations & bone hierarchy,
 * applies automatic T-Pose breaking for rigged models without animations,
 * and returns a frame-by-frame real 3D joint/mixer animation controller.
 */
export function createGlbRigController(
  gltf: GLTF,
  theme: UiTheme,
  initialClipMap?: GlbClipMap
): GlbRigController {
  const root = new THREE.Group();
  const wrapper = new THREE.Group();
  const model = gltf.scene;

  // Normalize height & ground feet neatly onto y = 0.03
  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.setFromObject(model);
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const targetHeight = 1.66;
  model.scale.setScalar(targetHeight / maxDim);
  model.updateMatrixWorld(true);

  box.setFromObject(model);
  box.getCenter(center);
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= box.min.y - 0.03;
  model.updateMatrixWorld(true);

  wrapper.add(model);
  root.add(wrapper);

  // Shared grounded contact shadow, Fever ring, Aura ring & Overhead Golden Stars
  const shadowTex = createContactShadowTexture();
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.48, 1.48),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    })
  );
  contactShadow.rotation.x = -Math.PI * 0.5;
  contactShadow.position.y = 0.008;
  root.add(contactShadow);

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
  feverRing.position.y = 0.015;
  feverRing.visible = false;
  root.add(feverRing);

  const auraRingMat = new THREE.MeshBasicMaterial({
    map: ringTex,
    color: 0x38bdf8,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const auraRing = new THREE.Mesh(new THREE.PlaneGeometry(1.66, 1.66), auraRingMat);
  auraRing.rotation.x = -Math.PI * 0.5;
  auraRing.position.y = 0.02;
  auraRing.visible = false;
  root.add(auraRing);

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
    const s = createStarMesh(starMat, i % 2 === 0 ? 0.085 : 0.062);
    starGroup.add(s);
    stars.push(s);
  }
  starGroup.visible = false;
  root.add(starGroup);

  // Scan bones and built-in animations
  const allBones: THREE.Bone[] = [];
  model.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      allBones.push(obj as THREE.Bone);
    }
  });
  const clips = gltf.animations ?? [];
  const animationNames = clips.map((c, idx) => c.name || `Clip_${idx + 1}`);
  const matched = matchHumanoidBones(allBones);
  const matchedBoneNames = Object.entries(matched)
    .filter(([, b]) => Boolean(b))
    .map(([k]) => k);

  // Strategy Selection
  const strategy: GlbDiagnosticReport['strategy'] =
    clips.length > 0
      ? 'glb_mixer'
      : allBones.length > 0
      ? 'glb_bones'
      : 'glb_static';

  const summaryText =
    strategy === 'glb_mixer'
      ? `已加载 .glb：检测到 ${allBones.length} 根骨骼 · ${clips.length} 个内置动作（已启用 AnimationMixer 真实驱动）`
      : strategy === 'glb_bones'
      ? `已加载 .glb：检测到 ${allBones.length} 根骨骼 · 0 个内置动作（已启用程序化骨骼破除 T-Pose）`
      : `已加载 .glb：0 根骨骼 · 0 个内置动作（已启用 3D 物理形变降级）`;

  const warningText =
    strategy === 'glb_static'
      ? '该 .glb 为无骨骼静态模型，建议先用 Mixamo 自动绑骨以获得真实关节动作。'
      : undefined;

  const report: GlbDiagnosticReport = {
    source: 'glb',
    boneCount: allBones.length,
    animationCount: clips.length,
    animationNames,
    strategy,
    matchedBones: matchedBoneNames,
    summaryText,
    warningText,
  };

  // ---- CASE A: THREE.AnimationMixer ----
  let mixer: THREE.AnimationMixer | null = null;
  let idleAction: THREE.AnimationAction | null = null;
  let correctAction: THREE.AnimationAction | null = null;
  let wrongAction: THREE.AnimationAction | null = null;
  let currentAction: THREE.AnimationAction | null = null;
  let currentReactionState: 'idle' | 'correct' | 'wrong' = 'idle';

  const bindMixerClips = (clipMap?: GlbClipMap) => {
    if (strategy !== 'glb_mixer') return;
    if (!mixer) {
      mixer = new THREE.AnimationMixer(model);
    }
    mixer.stopAllAction();

    const idleClip = findBestClip(
      clips,
      clipMap?.idle,
      /idle|stand|breath|wait|default/i,
      0
    );
    const correctClip = findBestClip(
      clips,
      clipMap?.correct,
      /happy|cheer|jump|win|victory|wave|clap|dance|joy/i
    );
    const wrongClip = findBestClip(
      clips,
      clipMap?.wrong,
      /laugh|sad|angry|no|shake|cry|defeat|hit|fail|hurt/i
    );

    idleAction = idleClip ? mixer.clipAction(idleClip) : null;
    correctAction = correctClip ? mixer.clipAction(correctClip) : null;
    wrongAction = wrongClip ? mixer.clipAction(wrongClip) : null;

    if (idleAction) {
      idleAction.reset().setLoop(THREE.LoopRepeat, Infinity).play();
      currentAction = idleAction;
      currentReactionState = 'idle';
    }
  };

  if (strategy === 'glb_mixer') {
    bindMixerClips(initialClipMap);
  }

  // ---- CASE B: Calibrated Rest Poses & T-Pose Auto-Fix ----
  const headRest = matched.head ? matched.head.rotation.clone() : null;
  const spineRest = matched.spine ? matched.spine.rotation.clone() : null;
  const chestRest = matched.chest ? matched.chest.rotation.clone() : null;
  const leftLegRest = matched.leftUpLeg ? matched.leftUpLeg.rotation.clone() : null;
  const rightLegRest = matched.rightUpLeg ? matched.rightUpLeg.rotation.clone() : null;
  const leftForeRest = matched.leftForeArm ? matched.leftForeArm.rotation.clone() : null;
  const rightForeRest = matched.rightForeArm ? matched.rightForeArm.rotation.clone() : null;

  const leftArmPose =
    strategy === 'glb_bones' && matched.leftUpperArm
      ? calibrateArmRestPose(matched.leftUpperArm, 'left', matched.leftForeArm)
      : null;
  const rightArmPose =
    strategy === 'glb_bones' && matched.rightUpperArm
      ? calibrateArmRestPose(matched.rightUpperArm, 'right', matched.rightForeArm)
      : null;

  // T-Pose break angle: ~68 degrees downward relaxed stance
  const TPOSE_DROP_RAD = THREE.MathUtils.degToRad(68);

  let chibiBlend = 0;
  let smoothGazeX = 0;
  let smoothGazeY = 0;
  let smoothLeanZ = 0;
  let smoothLeanX = 0;

  const crossFadeTo = (next: THREE.AnimationAction | null) => {
    if (!next || next === currentAction) return;
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.22).play();
    if (currentAction) {
      currentAction.fadeOut(0.22);
    }
    currentAction = next;
  };

  const applyArmPose = (
    pose: BoneRestPose | null,
    dropRad: number,
    forwardRad: number
  ) => {
    if (!pose) return;
    pose.bone.rotation.copy(pose.restRot);
    pose.bone.rotation[pose.dropAxis] += pose.dropSign * dropRad;
    if (pose.forwardAxis !== pose.dropAxis) {
      pose.bone.rotation[pose.forwardAxis] += pose.forwardSign * forwardRad;
    }
  };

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

    smoothGazeX = THREE.MathUtils.damp(smoothGazeX, gazeX, 7, dt);
    smoothGazeY = THREE.MathUtils.damp(smoothGazeY, gazeY, 7, dt);

    // Chibi proportion morphing for .glb (enlarge head bone when rigged, plump silhouette)
    if (matched.head) {
      const hScale = THREE.MathUtils.lerp(1.0, 1.32, chibiBlend);
      matched.head.scale.setScalar(hScale);
    }
    const baseSX = THREE.MathUtils.lerp(1.0, matched.head ? 1.06 : 1.15, chibiBlend);
    const baseSY = THREE.MathUtils.lerp(1.0, matched.head ? 0.88 : 0.82, chibiBlend);

    let yOff = 0;
    let rotX = 0;
    let rotY = 0;
    let rotZ = 0;
    let squashX = 1;
    let squashY = 1;
    let showStarsFX = false;
    let auraMode: 'none' | 'comfort' | 'strict' = 'none';

    // Springy landing jelly bounce after drag release
    if (!isDragging && dropElapsed < 0.55) {
      const p = dropElapsed / 0.55;
      const spring = Math.exp(-p * 5.2) * Math.sin(p * Math.PI * 3.5);
      squashX = 1 - spring * 0.14;
      squashY = 1 + spring * 0.18;
    }

    // ---- CASE A: Drive built-in AnimationMixer ----
    if (strategy === 'glb_mixer' && mixer) {
      const desiredState: 'idle' | 'correct' | 'wrong' =
        reaction === 'correct'
          ? 'correct'
          : reaction === 'wrong'
          ? 'wrong'
          : 'idle';

      if (desiredState !== currentReactionState) {
        currentReactionState = desiredState;
        if (desiredState === 'correct' && correctAction) {
          crossFadeTo(correctAction);
        } else if (desiredState === 'wrong' && wrongAction) {
          crossFadeTo(wrongAction);
        } else {
          crossFadeTo(idleAction);
        }
      }

      mixer.update(dt);

      // Additive subtle gaze on Head bone + reaction FX when model lacks dedicated correct/wrong clip
      if (matched.head && headRest) {
        matched.head.rotation.y += smoothGazeX * 0.25;
        matched.head.rotation.x += -smoothGazeY * 0.14;
      }
      if (isDragging) {
        smoothLeanZ = THREE.MathUtils.damp(
          smoothLeanZ,
          THREE.MathUtils.clamp(-dragVx * 0.022, -0.34, 0.34),
          12,
          dt
        );
        rotZ = smoothLeanZ;
        yOff = 0.09;
      } else {
        smoothLeanZ = THREE.MathUtils.damp(smoothLeanZ, 0, 10, dt);
        rotZ = smoothLeanZ;
        if (reaction === 'correct') {
          showStarsFX = true;
          if (!correctAction) {
            yOff = Math.abs(Math.sin(reactionElapsed * 7.2)) * 0.26;
          }
        } else if (reaction === 'wrong') {
          if (wrongStyle === 'comfort') auraMode = 'comfort';
          if (wrongStyle === 'strict') auraMode = 'strict';
          if (!wrongAction) {
            if (wrongStyle === 'laugh') {
              rotX = -0.14 + Math.sin(reactionElapsed * 15) * 0.18;
            } else if (wrongStyle === 'tsundere') {
              rotY = -0.4;
            } else if (wrongStyle === 'strict') {
              rotY = Math.sin(reactionElapsed * 5) * 0.25;
            } else {
              rotZ = 0.15;
            }
          }
        }
      }
    }

    // ---- CASE B: Real Procedural Bone Rig (T-Pose Fixed!) ----
    else if (strategy === 'glb_bones') {
      const idleFreq = isFever ? 4.2 : 2.1;
      const breathe = Math.sin(elapsed * idleFreq);

      // Default relaxed pose: arms lowered ~68° from T-Pose, gentle breathing, head gaze tracking
      let leftDrop = TPOSE_DROP_RAD + Math.sin(elapsed * idleFreq) * 0.04;
      let rightDrop = TPOSE_DROP_RAD + Math.sin(elapsed * idleFreq + 0.5) * 0.04;
      let leftFwd = 0.08 + Math.sin(elapsed * idleFreq) * 0.05;
      let rightFwd = 0.08 - Math.sin(elapsed * idleFreq) * 0.05;
      let foreBendL = 0.18;
      let foreBendR = 0.18;

      let headYaw = smoothGazeX * 0.36;
      let headPitch = -smoothGazeY * 0.18;
      let headRoll = Math.sin(elapsed * idleFreq * 0.5) * 0.03;
      let spinePitch = breathe * 0.035;
      let spineRoll = 0;
      let legSwingL = 0;
      let legSwingR = 0;

      if (isDragging) {
        smoothLeanZ = THREE.MathUtils.damp(
          smoothLeanZ,
          THREE.MathUtils.clamp(-dragVx * 0.024, -0.35, 0.35),
          12,
          dt
        );
        smoothLeanX = THREE.MathUtils.damp(
          smoothLeanX,
          THREE.MathUtils.clamp(dragVy * 0.015, -0.2, 0.2),
          12,
          dt
        );
        rotZ = smoothLeanZ;
        rotX = smoothLeanX + 0.06;
        yOff = 0.1;

        // Arms flare slightly & legs dangle playfully
        leftDrop = TPOSE_DROP_RAD * 0.45;
        rightDrop = TPOSE_DROP_RAD * 0.45;
        legSwingL = 0.22 + Math.sin(elapsed * 11) * 0.26;
        legSwingR = 0.22 - Math.sin(elapsed * 11) * 0.26;
      } else {
        smoothLeanZ = THREE.MathUtils.damp(smoothLeanZ, 0, 10, dt);
        smoothLeanX = THREE.MathUtils.damp(smoothLeanX, 0, 10, dt);

        if (reaction === 'correct') {
          // Joyful hop + BOTH arm bones raised overhead waving + happy head nod + golden stars
          const hop = Math.abs(Math.sin(reactionElapsed * 7.2));
          yOff = hop * 0.28;
          leftDrop = -0.88 + Math.sin(reactionElapsed * 14) * 0.22;
          rightDrop = -0.88 - Math.sin(reactionElapsed * 14) * 0.22;
          leftFwd = 0.25;
          rightFwd = 0.25;
          headPitch = -0.1 + Math.sin(reactionElapsed * 10) * 0.1;
          spineRoll = Math.sin(reactionElapsed * 7.2) * 0.08;
          showStarsFX = true;
        } else if (reaction === 'wrong') {
          if (wrongStyle === 'laugh') {
            const rock = Math.sin(reactionElapsed * 15.5);
            spinePitch = 0.22 + rock * 0.22;
            headPitch = -0.12 + rock * 0.16;
            leftDrop = TPOSE_DROP_RAD * 0.88;
            rightDrop = TPOSE_DROP_RAD * 0.88;
            leftFwd = 0.65;
            rightFwd = 0.65;
            foreBendL = 0.85;
            foreBendR = 0.85;
          } else if (wrongStyle === 'comfort') {
            headRoll = 0.22;
            rightDrop = -0.15;
            rightFwd = 0.72 + Math.sin(reactionElapsed * 7.5) * 0.22;
            foreBendR = 0.45;
            auraMode = 'comfort';
          } else if (wrongStyle === 'tsundere') {
            headYaw = -0.52;
            headRoll = -0.1;
            leftDrop = TPOSE_DROP_RAD * 0.52;
            rightDrop = TPOSE_DROP_RAD * 0.52;
            foreBendL = 0.95;
            foreBendR = 0.95;
            const stomp = Math.max(0, Math.sin(reactionElapsed * 11));
            legSwingR = -stomp * 0.38;
            yOff = stomp * 0.025;
          } else {
            // strict: arms folded across chest, slow cool head shake, ice-blue floor ring
            leftDrop = TPOSE_DROP_RAD * 0.78;
            rightDrop = TPOSE_DROP_RAD * 0.78;
            leftFwd = 0.68;
            rightFwd = 0.68;
            foreBendL = 1.1;
            foreBendR = 1.1;
            headYaw = Math.sin(reactionElapsed * 4.8) * 0.34;
            auraMode = 'strict';
          }
        }
      }

      // Apply real bone transforms
      applyArmPose(leftArmPose, leftDrop, leftFwd);
      applyArmPose(rightArmPose, rightDrop, rightFwd);

      if (matched.leftForeArm && leftForeRest) {
        matched.leftForeArm.rotation.copy(leftForeRest);
        matched.leftForeArm.rotation.y += foreBendL;
      }
      if (matched.rightForeArm && rightForeRest) {
        matched.rightForeArm.rotation.copy(rightForeRest);
        matched.rightForeArm.rotation.y -= foreBendR;
      }
      if (matched.spine && spineRest) {
        matched.spine.rotation.copy(spineRest);
        matched.spine.rotation.x += spinePitch;
        matched.spine.rotation.z += spineRoll;
      } else if (matched.chest && chestRest) {
        matched.chest.rotation.copy(chestRest);
        matched.chest.rotation.x += spinePitch;
        matched.chest.rotation.z += spineRoll;
      }
      if (matched.head && headRest) {
        matched.head.rotation.copy(headRest);
        matched.head.rotation.y += headYaw;
        matched.head.rotation.x += headPitch;
        matched.head.rotation.z += headRoll;
      }
      if (matched.leftUpLeg && leftLegRest) {
        matched.leftUpLeg.rotation.copy(leftLegRest);
        matched.leftUpLeg.rotation.x += legSwingL;
      }
      if (matched.rightUpLeg && rightLegRest) {
        matched.rightUpLeg.rotation.copy(rightLegRest);
        matched.rightUpLeg.rotation.x += legSwingR;
      }
    }

    // ---- CASE C: Static 0-bone Sculpture -> 3D Physical Squash/Stretch & Tilt ----
    else {
      const idleFreq = isFever ? 4.2 : 2.2;
      const breathe = Math.sin(elapsed * idleFreq);
      squashX = 1 - breathe * 0.025;
      squashY = 1 + breathe * 0.03;
      rotY = smoothGazeX * 0.35;
      rotX = -smoothGazeY * 0.14;

      if (isDragging) {
        rotZ = THREE.MathUtils.clamp(-dragVx * 0.024, -0.36, 0.36);
        yOff = 0.09;
        squashX = 0.94;
        squashY = 1.08;
      } else if (reaction === 'correct') {
        const hop = Math.abs(Math.sin(reactionElapsed * 7.2));
        yOff = hop * 0.32;
        squashY = 1 + (hop - 0.35) * 0.18;
        squashX = 1 - (hop - 0.35) * 0.14;
        rotY += Math.sin(reactionElapsed * 8) * 0.4;
        showStarsFX = true;
      } else if (reaction === 'wrong') {
        if (wrongStyle === 'laugh') {
          const rock = Math.sin(reactionElapsed * 15.5);
          rotX = -0.16 + rock * 0.22;
          rotZ = Math.sin(reactionElapsed * 8) * 0.14;
          squashX = 1 + rock * 0.08;
          squashY = 1 - rock * 0.07;
        } else if (wrongStyle === 'comfort') {
          rotZ = 0.2 + Math.sin(reactionElapsed * 5) * 0.06;
          auraMode = 'comfort';
        } else if (wrongStyle === 'tsundere') {
          rotY = -0.5;
          rotZ = Math.sin(reactionElapsed * 14) * 0.1;
          yOff = Math.max(0, Math.sin(reactionElapsed * 12)) * 0.05;
        } else {
          rotY = Math.sin(reactionElapsed * 5.2) * 0.32;
          auraMode = 'strict';
        }
      }
    }

    // Apply wrapper root transforms
    wrapper.position.y = yOff;
    wrapper.rotation.set(rotX, rotY, rotZ);
    wrapper.scale.set(baseSX * squashX, baseSY * squashY, baseSX * squashX);

    // Contact shadow softens when airborne
    const lift = Math.max(0, yOff);
    contactShadow.scale.setScalar(THREE.MathUtils.clamp(1.0 - lift * 0.6, 0.6, 1.05));
    (contactShadow.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(
      0.85 - lift * 1.1,
      0.26,
      0.85
    );

    // Golden 3D stars above head on 'correct'
    starGroup.visible = showStarsFX;
    if (showStarsFX) {
      starGroup.position.y = 1.72 * baseSY + yOff + 0.08;
      stars.forEach((s, i) => {
        const angle = reactionElapsed * 3.4 + (i * Math.PI * 2) / stars.length;
        const rad = 0.42 + Math.sin(reactionElapsed * 5 + i) * 0.06;
        s.position.set(
          Math.cos(angle) * rad,
          Math.sin(reactionElapsed * 6 + i * 1.3) * 0.1,
          Math.sin(angle) * rad * 0.55
        );
        s.rotation.y = reactionElapsed * 5 + i;
      });
    }

    // Aura ring (comfort / strict)
    if (auraMode !== 'none') {
      auraRing.visible = true;
      auraRingMat.color.setHex(auraMode === 'strict' ? 0x38bdf8 : 0xfda4af);
      const pulse = 0.92 + Math.sin(reactionElapsed * 6.5) * 0.16;
      auraRing.scale.setScalar(pulse);
      auraRing.rotation.z = reactionElapsed * (auraMode === 'strict' ? -2.2 : 1.1);
      auraRingMat.opacity = 0.66 + Math.sin(reactionElapsed * 6.5) * 0.2;
    } else {
      auraRing.visible = false;
    }

    // Fever floor glow ring
    feverRing.visible = isFever;
    if (isFever) {
      feverRing.rotation.z = elapsed * 1.5;
      feverRing.scale.setScalar(0.96 + Math.sin(elapsed * 5.2) * 0.08);
      feverRingMat.opacity = 0.68 + Math.sin(elapsed * 5.2) * 0.18;
    }
  };

  const dispose = () => {
    if (mixer) {
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
      mixer = null;
    }
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    const texs = new Set<THREE.Texture>();
    root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) geos.add(m.geometry);
      if (Array.isArray(m.material)) m.material.forEach((x) => mats.add(x));
      else if (m.material) mats.add(m.material);
    });
    mats.forEach((m) => {
      const rec = m as unknown as Record<string, unknown>;
      for (const k of ['map', 'emissiveMap', 'roughnessMap', 'normalMap', 'metalnessMap', 'aoMap']) {
        if (rec[k] instanceof THREE.Texture) texs.add(rec[k] as THREE.Texture);
      }
      m.dispose();
    });
    texs.forEach((t) => t.dispose());
    geos.forEach((g) => g.dispose());
  };

  return {
    root,
    report,
    update,
    setTheme: (nextTheme) => {
      feverRingMat.color.setHex(THEME_ACCENT_HEX[nextTheme]);
    },
    setClipMap: (nextMap) => {
      if (strategy === 'glb_mixer') {
        bindMixerClips(nextMap);
      }
    },
    dispose,
  };
}

/**
 * Native @pixiv/three-vrm controller:
 * - Fixes VRM0 orientation via VRMUtils.rotateVRM0
 * - Breaks T-Pose via calibrated normalized upper/lower arm rotations
 * - Drives SpringBone hair/cloth physics every frame via vrm.update(dt)
 * - Drives natural blink, head gaze tracking, and quiz-linked expressionManager states
 */
export function createVrmRigController(
  _gltf: GLTF,
  vrm: VRM,
  theme: UiTheme
): GlbRigController {
  // Ensure VRM 0.x models face +Z toward camera consistently
  try {
    VRMUtils.rotateVRM0(vrm);
  } catch {
    // Ignore if already VRM 1.0
  }

  const root = new THREE.Group();
  const wrapper = new THREE.Group();
  const model = vrm.scene;

  // Normalize height & ground feet neatly onto y = 0.03
  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  model.updateMatrixWorld(true);
  box.setFromObject(model);
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const targetHeight = 1.66;
  model.scale.setScalar(targetHeight / maxDim);
  model.updateMatrixWorld(true);

  box.setFromObject(model);
  box.getCenter(center);
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= box.min.y - 0.03;
  model.updateMatrixWorld(true);

  wrapper.add(model);
  root.add(wrapper);

  // Grounded contact shadow, Fever ring, Aura ring & Overhead Golden Stars
  const shadowTex = createContactShadowTexture();
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.48, 1.48),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
    })
  );
  contactShadow.rotation.x = -Math.PI * 0.5;
  contactShadow.position.y = 0.008;
  root.add(contactShadow);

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
  feverRing.position.y = 0.015;
  feverRing.visible = false;
  root.add(feverRing);

  const auraRingMat = new THREE.MeshBasicMaterial({
    map: ringTex,
    color: 0x38bdf8,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const auraRing = new THREE.Mesh(new THREE.PlaneGeometry(1.66, 1.66), auraRingMat);
  auraRing.rotation.x = -Math.PI * 0.5;
  auraRing.position.y = 0.02;
  auraRing.visible = false;
  root.add(auraRing);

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
    const s = createStarMesh(starMat, i % 2 === 0 ? 0.085 : 0.062);
    starGroup.add(s);
    stars.push(s);
  }
  starGroup.visible = false;
  root.add(starGroup);

  // Extract VRM normalized humanoid bone nodes
  const humanoid = vrm.humanoid;
  const leftUpperArm = humanoid?.getNormalizedBoneNode('leftUpperArm') ?? null;
  const rightUpperArm = humanoid?.getNormalizedBoneNode('rightUpperArm') ?? null;
  const leftLowerArm = humanoid?.getNormalizedBoneNode('leftLowerArm') ?? null;
  const rightLowerArm = humanoid?.getNormalizedBoneNode('rightLowerArm') ?? null;
  const spine = humanoid?.getNormalizedBoneNode('spine') ?? null;
  const chest = humanoid?.getNormalizedBoneNode('chest') ?? null;
  const head = humanoid?.getNormalizedBoneNode('head') ?? null;
  const leftUpperLeg = humanoid?.getNormalizedBoneNode('leftUpperLeg') ?? null;
  const rightUpperLeg = humanoid?.getNormalizedBoneNode('rightUpperLeg') ?? null;

  // Probe exact Z-sign that drops arms downward in world Y (handles VRM 0.x & 1.0 seamlessly)
  const probeDropZSign = (
    upper: THREE.Object3D | null,
    lower: THREE.Object3D | null,
    fallbackSign: number
  ): number => {
    if (!upper || !lower) return fallbackSign;
    const pUp = new THREE.Vector3();
    const pLo = new THREE.Vector3();
    vrm.update(0);
    upper.updateMatrixWorld(true);
    upper.getWorldPosition(pUp);
    lower.getWorldPosition(pLo);
    const baseY = pLo.y - pUp.y;

    upper.rotation.z = 0.35;
    vrm.update(0);
    upper.updateMatrixWorld(true);
    lower.getWorldPosition(pLo);
    const plusY = pLo.y - pUp.y;

    upper.rotation.z = -0.35;
    vrm.update(0);
    upper.updateMatrixWorld(true);
    lower.getWorldPosition(pLo);
    const minusY = pLo.y - pUp.y;

    upper.rotation.z = 0;
    vrm.update(0);

    // Whichever decreased Y more from baseY is downward drop
    if (plusY < baseY && plusY <= minusY) return 1;
    if (minusY < baseY && minusY < plusY) return -1;
    return fallbackSign;
  };

  const leftDropSign = probeDropZSign(leftUpperArm, leftLowerArm, -1);
  const rightDropSign = probeDropZSign(rightUpperArm, rightLowerArm, 1);

  // Diagnostic scan of bones and expressions
  let totalBones = 0;
  model.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) totalBones += 1;
  });

  const exprManager = vrm.expressionManager;
  const expressionNames: string[] = [];
  if (exprManager) {
    try {
      const exprs = exprManager.expressions;
      if (Array.isArray(exprs)) {
        for (const ex of exprs) {
          if (ex && typeof ex.expressionName === 'string') {
            expressionNames.push(ex.expressionName);
          }
        }
      }
    } catch {
      // Fallback safely
    }
  }

  const matchedBones: string[] = [];
  if (spine) matchedBones.push('spine');
  if (chest) matchedBones.push('chest');
  if (head) matchedBones.push('head');
  if (leftUpperArm) matchedBones.push('leftUpperArm');
  if (rightUpperArm) matchedBones.push('rightUpperArm');
  if (leftLowerArm) matchedBones.push('leftLowerArm');
  if (rightLowerArm) matchedBones.push('rightLowerArm');

  const report: GlbDiagnosticReport = {
    source: 'vrm',
    boneCount: totalBones,
    animationCount: 0,
    animationNames: [],
    expressionCount: expressionNames.length,
    expressionNames,
    strategy: 'vrm_humanoid',
    matchedBones,
    summaryText: `已加载 .vrm 虚拟人偶：检测到 ${totalBones} 根骨骼 · ${expressionNames.length} 种面部表情（已破除 T-Pose · 启用 SpringBone 物理与眨眼注视）`,
  };

  const TPOSE_DROP_RAD = THREE.MathUtils.degToRad(68);
  let chibiBlend = 0;
  let smoothGazeX = 0;
  let smoothGazeY = 0;
  let smoothLeanZ = 0;
  let smoothLeanX = 0;
  let nextBlinkAt = 2.6;
  let blinkPhase = -1;

  const setExprSafe = (name: string, val: number) => {
    if (!exprManager) return;
    try {
      exprManager.setValue(name, val);
    } catch {
      // Ignore missing preset name on specific VRM
    }
  };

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

    smoothGazeX = THREE.MathUtils.damp(smoothGazeX, gazeX, 7.5, dt);
    smoothGazeY = THREE.MathUtils.damp(smoothGazeY, gazeY, 7.5, dt);

    // Chibi proportion morphing
    const rawHead = humanoid?.getRawBoneNode('head') ?? head;
    if (rawHead) {
      rawHead.scale.setScalar(THREE.MathUtils.lerp(1.0, 1.28, chibiBlend));
    }
    const baseSX = THREE.MathUtils.lerp(1.0, 1.05, chibiBlend);
    const baseSY = THREE.MathUtils.lerp(1.0, 0.88, chibiBlend);

    // Natural blink timer
    if (elapsed >= nextBlinkAt && blinkPhase < 0) {
      blinkPhase = 0;
      nextBlinkAt = elapsed + 3.0 + Math.random() * 2.2;
    }
    let blinkVal = 0;
    if (blinkPhase >= 0) {
      blinkPhase += dt * 7.8;
      blinkVal = Math.sin(Math.min(1, blinkPhase) * Math.PI);
      if (blinkPhase >= 1) blinkPhase = -1;
    }

    const idleFreq = isFever ? 4.2 : 2.1;
    const breathe = Math.sin(elapsed * idleFreq);

    // Relaxed standing base pose (arms naturally lowered ~68° out of T-Pose)
    let leftDrop = TPOSE_DROP_RAD + Math.sin(elapsed * idleFreq) * 0.035;
    let rightDrop = TPOSE_DROP_RAD + Math.sin(elapsed * idleFreq + 0.4) * 0.035;
    let leftArmX = 0.06 + Math.sin(elapsed * idleFreq) * 0.03;
    let rightArmX = 0.06 - Math.sin(elapsed * idleFreq) * 0.03;
    let leftForeY = 0.24;
    let rightForeY = -0.24;

    let headYaw = smoothGazeX * 0.34;
    let headPitch = -smoothGazeY * 0.16;
    let headRoll = Math.sin(elapsed * idleFreq * 0.5) * 0.025;
    let spinePitch = breathe * 0.032;
    let spineRoll = 0;
    let legL = 0;
    let legR = 0;

    let yOff = 0;
    let rotX = 0;
    let rotZ = 0;
    let squashX = 1;
    let squashY = 1;
    let showStarsFX = false;
    let auraMode: 'none' | 'comfort' | 'strict' = 'none';

    // Reset expression weights each frame
    let happyW = 0;
    let angryW = 0;
    let sadW = 0;
    let relaxedW = 0;

    // Springy landing bounce
    if (!isDragging && dropElapsed < 0.55) {
      const p = dropElapsed / 0.55;
      const spring = Math.exp(-p * 5.2) * Math.sin(p * Math.PI * 3.5);
      squashX = 1 - spring * 0.13;
      squashY = 1 + spring * 0.16;
    }

    if (isDragging) {
      smoothLeanZ = THREE.MathUtils.damp(
        smoothLeanZ,
        THREE.MathUtils.clamp(-dragVx * 0.024, -0.34, 0.34),
        12,
        dt
      );
      smoothLeanX = THREE.MathUtils.damp(
        smoothLeanX,
        THREE.MathUtils.clamp(dragVy * 0.014, -0.18, 0.18),
        12,
        dt
      );
      rotZ = smoothLeanZ;
      rotX = smoothLeanX + 0.05;
      yOff = 0.09;
      leftDrop = TPOSE_DROP_RAD * 0.5;
      rightDrop = TPOSE_DROP_RAD * 0.5;
      legL = 0.2 + Math.sin(elapsed * 11) * 0.24;
      legR = 0.2 - Math.sin(elapsed * 11) * 0.24;
    } else {
      smoothLeanZ = THREE.MathUtils.damp(smoothLeanZ, 0, 10, dt);
      smoothLeanX = THREE.MathUtils.damp(smoothLeanX, 0, 10, dt);
      rotZ = smoothLeanZ;
      rotX = smoothLeanX;

      if (reaction === 'correct') {
        const hop = Math.abs(Math.sin(reactionElapsed * 7.2));
        yOff = hop * 0.22;
        happyW = 0.92;
        blinkVal = 0;
        leftDrop = -0.68 + Math.sin(reactionElapsed * 13) * 0.2;
        rightDrop = -0.68 - Math.sin(reactionElapsed * 13) * 0.2;
        leftForeY = 0.38;
        rightForeY = -0.38;
        headPitch = -0.08 + Math.sin(reactionElapsed * 9.5) * 0.12;
        spineRoll = Math.sin(reactionElapsed * 7.2) * 0.06;
        showStarsFX = true;
      } else if (reaction === 'wrong') {
        if (wrongStyle === 'laugh') {
          happyW = 0.85;
          blinkVal = 0.72;
          const rock = Math.sin(reactionElapsed * 15);
          spinePitch = 0.18 + rock * 0.18;
          headPitch = -0.08 + rock * 0.14;
          leftArmX = 0.55;
          rightArmX = 0.55;
          leftForeY = 0.9;
          rightForeY = -0.9;
        } else if (wrongStyle === 'comfort') {
          sadW = 0.35;
          relaxedW = 0.65;
          headRoll = 0.2;
          rightDrop = 0.08;
          rightArmX = 0.62 + Math.sin(reactionElapsed * 7.2) * 0.2;
          rightForeY = -0.5;
          auraMode = 'comfort';
        } else if (wrongStyle === 'tsundere') {
          angryW = 0.82;
          headYaw = -0.46;
          headRoll = -0.1;
          leftDrop = TPOSE_DROP_RAD * 0.55;
          rightDrop = TPOSE_DROP_RAD * 0.55;
          leftForeY = 1.05;
          rightForeY = -1.05;
        } else {
          // strict: composed cool face + subtle disapproving head shake + crossed arms
          angryW = 0.32;
          sadW = 0.22;
          headYaw = Math.sin(reactionElapsed * 5.2) * 0.32;
          leftDrop = TPOSE_DROP_RAD * 0.82;
          rightDrop = TPOSE_DROP_RAD * 0.82;
          leftArmX = 0.52;
          rightArmX = 0.52;
          leftForeY = 1.15;
          rightForeY = -1.15;
          auraMode = 'strict';
        }
      }
    }

    // Apply normalized humanoid bone rotations
    if (leftUpperArm) {
      leftUpperArm.rotation.set(leftArmX, 0, leftDropSign * leftDrop);
    }
    if (rightUpperArm) {
      rightUpperArm.rotation.set(rightArmX, 0, rightDropSign * rightDrop);
    }
    if (leftLowerArm) {
      leftLowerArm.rotation.set(0, leftForeY, 0);
    }
    if (rightLowerArm) {
      rightLowerArm.rotation.set(0, rightForeY, 0);
    }
    if (spine) {
      spine.rotation.set(spinePitch, 0, spineRoll);
    } else if (chest) {
      chest.rotation.set(spinePitch, 0, spineRoll);
    }
    if (head) {
      head.rotation.set(headPitch, headYaw, headRoll);
    }
    if (leftUpperLeg) {
      leftUpperLeg.rotation.set(legL, 0, 0);
    }
    if (rightUpperLeg) {
      rightUpperLeg.rotation.set(legR, 0, 0);
    }

    // Apply VRM facial expressions (both VRM 1.0 & 0.x aliases handled by three-vrm)
    setExprSafe('happy', happyW);
    setExprSafe('angry', angryW);
    setExprSafe('sad', sadW);
    setExprSafe('relaxed', relaxedW);
    setExprSafe('blink', blinkVal);

    // Crucial: updates SpringBone hair/clothing physics, normalized->raw bones, and expressions!
    vrm.update(dt);

    // Wrapper transform
    wrapper.position.y = yOff;
    wrapper.rotation.set(rotX, 0, rotZ);
    wrapper.scale.set(baseSX * squashX, baseSY * squashY, baseSX * squashX);

    // Grounded contact shadow
    const lift = Math.max(0, yOff);
    contactShadow.scale.setScalar(THREE.MathUtils.clamp(1.0 - lift * 0.6, 0.6, 1.05));
    (contactShadow.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(
      0.84 - lift * 1.1,
      0.26,
      0.84
    );

    // Overhead stars FX
    starGroup.visible = showStarsFX;
    if (showStarsFX) {
      starGroup.position.y = 1.72 * baseSY + yOff + 0.08;
      stars.forEach((s, i) => {
        const angle = reactionElapsed * 3.4 + (i * Math.PI * 2) / stars.length;
        const rad = 0.42 + Math.sin(reactionElapsed * 5 + i) * 0.06;
        s.position.set(
          Math.cos(angle) * rad,
          Math.sin(reactionElapsed * 6 + i * 1.3) * 0.1,
          Math.sin(angle) * rad * 0.55
        );
        s.rotation.y = reactionElapsed * 5 + i;
      });
    }

    // Aura ring FX
    if (auraMode !== 'none') {
      auraRing.visible = true;
      auraRingMat.color.setHex(auraMode === 'strict' ? 0x38bdf8 : 0xfda4af);
      const pulse = 0.92 + Math.sin(reactionElapsed * 6.5) * 0.16;
      auraRing.scale.setScalar(pulse);
      auraRing.rotation.z = reactionElapsed * (auraMode === 'strict' ? -2.2 : 1.1);
      auraRingMat.opacity = 0.66 + Math.sin(reactionElapsed * 6.5) * 0.2;
    } else {
      auraRing.visible = false;
    }

    // Fever floor glow ring
    feverRing.visible = isFever;
    if (isFever) {
      feverRing.rotation.z = elapsed * 1.5;
      feverRing.scale.setScalar(0.96 + Math.sin(elapsed * 5.2) * 0.08);
      feverRingMat.opacity = 0.68 + Math.sin(elapsed * 5.2) * 0.18;
    }
  };

  const dispose = () => {
    try {
      VRMUtils.deepDispose(vrm.scene);
    } catch {
      // Fallback manual disposal
    }
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    const texs = new Set<THREE.Texture>();
    root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) geos.add(m.geometry);
      if (Array.isArray(m.material)) m.material.forEach((x) => mats.add(x));
      else if (m.material) mats.add(m.material);
    });
    mats.forEach((m) => {
      const rec = m as unknown as Record<string, unknown>;
      for (const k of ['map', 'emissiveMap', 'roughnessMap', 'normalMap', 'metalnessMap', 'aoMap']) {
        if (rec[k] instanceof THREE.Texture) texs.add(rec[k] as THREE.Texture);
      }
      m.dispose();
    });
    texs.forEach((t) => t.dispose());
    geos.forEach((g) => g.dispose());
  };

  return {
    root,
    report,
    update,
    setTheme: (nextTheme) => {
      feverRingMat.color.setHex(THEME_ACCENT_HEX[nextTheme]);
    },
    setClipMap: () => {
      // VRM uses normalized humanoid bones + expressionManager natively
    },
    dispose,
  };
}

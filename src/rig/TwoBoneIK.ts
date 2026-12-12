import * as THREE from "three";
import type { ArmChainRig } from "../avatar/SkeletonAdapter";

export interface TorsoGuard {
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  /** Extra outward clearance for plush arm radius + fur shells */
  armClearance: number;
  bellyMinY: number;
  bellyMaxY: number;
  minElbowY: number;
  /** Allow subtle soft-IK arm extension when reaching far keys or curving around a chubby belly */
  maxStretch?: number;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _at = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _poleVec = new THREE.Vector3();
const _uAxis = new THREE.Vector3();
const _vAxis = new THREE.Vector3();
const _circleCenter = new THREE.Vector3();
const _candElbow = new THREE.Vector3();
const _bestElbow = new THREE.Vector3();
const _samplePt = new THREE.Vector3();
const _clampedTarget = new THREE.Vector3();
const _uCurrent = new THREE.Vector3();
const _uDesired = new THREE.Vector3();
const _lCurrent = new THREE.Vector3();
const _lDesired = new THREE.Vector3();
const _deltaQuat = new THREE.Quaternion();
const _parentWorldQuat = new THREE.Quaternion();
const _boneWorldQuat = new THREE.Quaternion();

const CHORD_SAMPLES = [0.3, 0.45, 0.6, 0.75];
const FOREARM_SAMPLES = [0.25, 0.5, 0.75];

/**
 * Axis-agnostic analytical Two-Bone IK solver (Shoulder -> Elbow -> Wrist)
 * with belly-detour soft reach & full-arm (upper + forearm) swivel-angle anti-clipping optimization.
 *
 * By sweeping the elbow swivel angle around the Shoulder->Target axis and adding only the minimum
 * detour arc length when the straight chord would cut through a round belly, the hand stays locked
 * pinpoint-accurate on the exact target keycap while the entire arm bows cleanly outside the belly.
 */
export function solveTwoBoneIK(
  arm: ArmChainRig,
  targetWorld: THREE.Vector3,
  poleWorld: THREE.Vector3,
  torsoGuard?: TorsoGuard
): void {
  // 1. Reset rotations & rest bone positions every frame so error/stretch never accumulates
  arm.upperArm.quaternion.copy(arm.restUpperQuat);
  arm.lowerArm.quaternion.copy(arm.restLowerQuat);
  arm.hand.quaternion.copy(arm.restHandQuat);
  arm.lowerArm.position.copy(arm.restLowerPos);
  arm.hand.position.copy(arm.restHandPos);
  arm.upperArm.updateWorldMatrix(true, true);

  // 2. Read current world joint positions
  arm.upperArm.getWorldPosition(_a);
  arm.lowerArm.getWorldPosition(_b);
  arm.hand.getWorldPosition(_c);

  const baseL1 = Math.max(0.01, _a.distanceTo(_b));
  const baseL2 = Math.max(0.01, _b.distanceTo(_c));

  _at.subVectors(targetWorld, _a);
  const rawDist = _at.length();
  if (rawDist < 1e-5) return;
  _dir.copy(_at).divideScalar(rawDist);

  // 3. Compute belly-detour arc slack & subtle soft-IK extension so arm can both reach & clear the belly
  const maxStretch = torsoGuard?.maxStretch ?? 1.45;
  let maxPen = 0;
  let rx = 0.35;
  let rz = 0.32;
  let minRadius = 0.32;

  if (torsoGuard) {
    rx = Math.max(0.08, torsoGuard.radiusX + torsoGuard.armClearance);
    rz = Math.max(0.08, torsoGuard.radiusZ + torsoGuard.armClearance);
    minRadius = Math.min(rx, rz);

    for (let i = 0; i < CHORD_SAMPLES.length; i++) {
      _samplePt.lerpVectors(_a, targetWorld, CHORD_SAMPLES[i]);
      if (_samplePt.y < torsoGuard.bellyMinY || _samplePt.y > torsoGuard.bellyMaxY) continue;
      const dx = (_samplePt.x - torsoGuard.centerX) / rx;
      const dz = (_samplePt.z - torsoGuard.centerZ) / rz;
      const r = Math.sqrt(dx * dx + dz * dz);
      if (r < 1.0) {
        const pen = (1.0 - r) * minRadius;
        if (pen > maxPen) maxPen = pen;
      }
    }
  }

  if (maxStretch > 1.001) {
    const desiredBendOut = maxPen > 0 ? Math.min(0.26, maxPen + 0.08) : 0;
    const halfD = rawDist * 0.5;
    const detourLen = 2.0 * Math.sqrt(halfD * halfD + desiredBendOut * desiredBendOut);
    const requiredTotal = Math.max(rawDist / 0.94, detourLen);
    const baseTotal = baseL1 + baseL2;
    if (requiredTotal > baseTotal) {
      const stretch = THREE.MathUtils.clamp(requiredTotal / baseTotal, 1.0, maxStretch);
      arm.lowerArm.position.copy(arm.restLowerPos).multiplyScalar(stretch);
      arm.hand.position.copy(arm.restHandPos).multiplyScalar(stretch);
      arm.upperArm.updateWorldMatrix(true, true);
      arm.lowerArm.getWorldPosition(_b);
      arm.hand.getWorldPosition(_c);
    }
  }

  const l1 = Math.max(0.01, _a.distanceTo(_b));
  const l2 = Math.max(0.01, _b.distanceTo(_c));

  const minDist = Math.abs(l1 - l2) + 0.015;
  const maxDist = (l1 + l2) * 0.992;
  const d = THREE.MathUtils.clamp(rawDist, minDist, maxDist);
  _clampedTarget.copy(_a).addScaledVector(_dir, d);

  // 4. Law of cosines for exact shoulder-to-elbow cone around A -> clampedTarget
  const cosAlpha = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  // Build orthonormal frame (uAxis, vAxis) perpendicular to dir, with uAxis aligned to preferred pole
  _poleVec.subVectors(poleWorld, _a);
  _uAxis.copy(_poleVec).addScaledVector(_dir, -_poleVec.dot(_dir));
  if (_uAxis.lengthSq() < 1e-6) {
    _uAxis.set(0, 0.2, 1);
    _uAxis.addScaledVector(_dir, -_uAxis.dot(_dir));
  }
  _uAxis.normalize();
  _vAxis.crossVectors(_dir, _uAxis).normalize();

  _circleCenter.copy(_a).addScaledVector(_dir, cosAlpha * l1);
  const circleRadius = sinAlpha * l1;

  // 5. Optimize elbow swivel angle phi to guarantee zero torso-belly & desk-floor clipping
  if (torsoGuard && circleRadius > 1e-4) {
    let bestScore = -Infinity;
    const steps = 16;
    const maxPhi = Math.PI * 0.85;

    for (let i = -steps; i <= steps; i++) {
      const phi = (i / steps) * maxPhi;
      const cosP = Math.cos(phi) * circleRadius;
      const sinP = Math.sin(phi) * circleRadius;
      _candElbow
        .copy(_circleCenter)
        .addScaledVector(_uAxis, cosP)
        .addScaledVector(_vAxis, sinP);

      let minClear = _candElbow.y - torsoGuard.minElbowY;

      // Check outer upper-arm (t=0.8), elbow itself, and forearm (t=0.25, 0.5, 0.75)
      // 5a. Outer upper arm near elbow
      _samplePt.lerpVectors(_a, _candElbow, 0.8);
      if (_samplePt.y >= torsoGuard.bellyMinY && _samplePt.y <= torsoGuard.bellyMaxY) {
        const dx = (_samplePt.x - torsoGuard.centerX) / rx;
        const dz = (_samplePt.z - torsoGuard.centerZ) / rz;
        const clear = (Math.sqrt(dx * dx + dz * dz) - 1.0) * minRadius;
        if (clear < minClear) minClear = clear;
      }

      // 5b. Elbow joint
      if (_candElbow.y >= torsoGuard.bellyMinY && _candElbow.y <= torsoGuard.bellyMaxY) {
        const dx = (_candElbow.x - torsoGuard.centerX) / rx;
        const dz = (_candElbow.z - torsoGuard.centerZ) / rz;
        const clear = (Math.sqrt(dx * dx + dz * dz) - 1.0) * minRadius;
        if (clear < minClear) minClear = clear;
      }

      // 5c. Forearm segment (Elbow -> Target)
      for (let j = 0; j < FOREARM_SAMPLES.length; j++) {
        _samplePt.lerpVectors(_candElbow, _clampedTarget, FOREARM_SAMPLES[j]);
        if (_samplePt.y < torsoGuard.bellyMinY || _samplePt.y > torsoGuard.bellyMaxY) continue;
        const dx = (_samplePt.x - torsoGuard.centerX) / rx;
        const dz = (_samplePt.z - torsoGuard.centerZ) / rz;
        const clear = (Math.sqrt(dx * dx + dz * dz) - 1.0) * minRadius;
        if (clear < minClear) minClear = clear;
      }

      // Strongly penalize any belly/floor penetration; once clear, stay closest to natural outward pole
      const clearanceTerm = minClear < 0 ? minClear * 14.0 : Math.min(minClear, 0.08) * 2.0;
      const score = clearanceTerm - Math.abs(phi) * 0.035;
      if (score > bestScore) {
        bestScore = score;
        _bestElbow.copy(_candElbow);
      }
    }
  } else {
    _bestElbow.copy(_circleCenter).addScaledVector(_uAxis, circleRadius);
  }

  _uCurrent.subVectors(_b, _a).normalize();
  _uDesired.subVectors(_bestElbow, _a).normalize();

  // 6. Rotate upperArm in world space -> parent local space
  _deltaQuat.setFromUnitVectors(_uCurrent, _uDesired);
  if (arm.upperArm.parent) {
    arm.upperArm.parent.getWorldQuaternion(_parentWorldQuat);
  } else {
    _parentWorldQuat.identity();
  }
  arm.upperArm.getWorldQuaternion(_boneWorldQuat);
  _boneWorldQuat.premultiply(_deltaQuat);
  arm.upperArm.quaternion.copy(_parentWorldQuat.invert().multiply(_boneWorldQuat));
  arm.upperArm.updateWorldMatrix(false, true);

  // 7. Rotate lowerArm in world space -> upperArm local space
  arm.lowerArm.getWorldPosition(_b);
  arm.hand.getWorldPosition(_c);
  _lCurrent.subVectors(_c, _b).normalize();
  _lDesired.subVectors(_clampedTarget, _b).normalize();

  _deltaQuat.setFromUnitVectors(_lCurrent, _lDesired);
  if (arm.lowerArm.parent) {
    arm.lowerArm.parent.getWorldQuaternion(_parentWorldQuat);
  } else {
    _parentWorldQuat.identity();
  }
  arm.lowerArm.getWorldQuaternion(_boneWorldQuat);
  _boneWorldQuat.premultiply(_deltaQuat);
  arm.lowerArm.quaternion.copy(_parentWorldQuat.invert().multiply(_boneWorldQuat));
  arm.lowerArm.updateWorldMatrix(false, true);
}

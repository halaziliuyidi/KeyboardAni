import * as THREE from "three";
import type { ArmChainRig } from "../avatar/SkeletonAdapter";

export interface TorsoGuard {
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  minElbowY: number;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _at = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _poleVec = new THREE.Vector3();
const _poleOrtho = new THREE.Vector3();
const _desiredElbow = new THREE.Vector3();
const _clampedTarget = new THREE.Vector3();
const _uCurrent = new THREE.Vector3();
const _uDesired = new THREE.Vector3();
const _lCurrent = new THREE.Vector3();
const _lDesired = new THREE.Vector3();
const _deltaQuat = new THREE.Quaternion();
const _parentWorldQuat = new THREE.Quaternion();
const _boneWorldQuat = new THREE.Quaternion();

/**
 * Axis-agnostic analytical Two-Bone IK solver (Shoulder -> Elbow -> Wrist)
 * with optional torso-ellipsoid & desk-floor anti-clipping guard.
 */
export function solveTwoBoneIK(
  arm: ArmChainRig,
  targetWorld: THREE.Vector3,
  poleWorld: THREE.Vector3,
  torsoGuard?: TorsoGuard
): void {
  // 1. Reset to rest pose every frame so twist/error never accumulates
  arm.upperArm.quaternion.copy(arm.restUpperQuat);
  arm.lowerArm.quaternion.copy(arm.restLowerQuat);
  arm.hand.quaternion.copy(arm.restHandQuat);
  arm.upperArm.updateWorldMatrix(true, true);

  // 2. Read current world joint positions
  arm.upperArm.getWorldPosition(_a);
  arm.lowerArm.getWorldPosition(_b);
  arm.hand.getWorldPosition(_c);

  const l1 = Math.max(0.01, _a.distanceTo(_b));
  const l2 = Math.max(0.01, _b.distanceTo(_c));

  _at.subVectors(targetWorld, _a);
  const rawDist = _at.length();
  if (rawDist < 1e-5) return;

  const minDist = Math.abs(l1 - l2) + 0.015;
  const maxDist = (l1 + l2) * 0.992;
  const d = THREE.MathUtils.clamp(rawDist, minDist, maxDist);

  _dir.copy(_at).divideScalar(rawDist);
  _clampedTarget.copy(_a).addScaledVector(_dir, d);

  // 3. Law of cosines for shoulder angle
  const cosAlpha = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  // 4. Orthogonalize pole vector against target axis
  _poleVec.subVectors(poleWorld, _a);
  _poleOrtho.copy(_poleVec).addScaledVector(_dir, -_poleVec.dot(_dir));
  if (_poleOrtho.lengthSq() < 1e-6) {
    _poleOrtho.set(0, 0.2, 1);
    _poleOrtho.addScaledVector(_dir, -_poleOrtho.dot(_dir));
  }
  _poleOrtho.normalize();

  // 5. Compute desired elbow position
  _desiredElbow
    .copy(_a)
    .addScaledVector(_dir, cosAlpha * l1)
    .addScaledVector(_poleOrtho, sinAlpha * l1);

  // 5b. Anti-clipping guard: push elbow outside torso belly ellipsoid & above desk surface
  if (torsoGuard) {
    let pushed = false;
    if (_desiredElbow.y < torsoGuard.minElbowY) {
      _desiredElbow.y = torsoGuard.minElbowY;
      pushed = true;
    }

    const dx = (_desiredElbow.x - torsoGuard.centerX) / Math.max(0.05, torsoGuard.radiusX);
    const dz = (_desiredElbow.z - torsoGuard.centerZ) / Math.max(0.05, torsoGuard.radiusZ);
    const ellipSq = dx * dx + dz * dz;
    if (ellipSq < 1.0 && ellipSq > 1e-6) {
      const inv = 1.02 / Math.sqrt(ellipSq);
      _desiredElbow.x = torsoGuard.centerX + dx * inv * torsoGuard.radiusX;
      _desiredElbow.z = torsoGuard.centerZ + dz * inv * torsoGuard.radiusZ;
      pushed = true;
    }

    if (pushed) {
      // Re-project adjusted elbow onto the legal shoulder-to-target cone so upperArm stays exact length l1
      _poleVec.subVectors(_desiredElbow, _a);
      _poleOrtho.copy(_poleVec).addScaledVector(_dir, -_poleVec.dot(_dir));
      if (_poleOrtho.lengthSq() > 1e-6) {
        _poleOrtho.normalize();
        _desiredElbow
          .copy(_a)
          .addScaledVector(_dir, cosAlpha * l1)
          .addScaledVector(_poleOrtho, sinAlpha * l1);
      }
    }
  }

  _uCurrent.subVectors(_b, _a).normalize();
  _uDesired.subVectors(_desiredElbow, _a).normalize();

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

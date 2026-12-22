// Turning the camera of the 3D view about any point (SPEC_ETAPPE2B 16): turntable with +z up. No DOM access, no Three.js.
// A camera is { position, dir, up }: place, viewing direction and "up on the screen" (unit vectors, at right angles), global x east, y north, z up.

/** Limits of the polar angle (0: plan, 90 degrees: side view). Not exactly 0: there +z and the viewing direction give no azimuth. */
export const POLAR_MIN = 1e-5;
export const POLAR_MAX = Math.PI / 2;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Angle between +z and the direction from the model to the camera (0: from above, 90 degrees: horizontal, more: from below). */
export const polarAngle = (camera) => Math.acos(Math.min(1, Math.max(-1, -camera.dir[2])));

/** Azimuth of the camera as seen from the model. Looking steeply down or up, "up on the screen" gives it. */
function azimuth({ dir, up }) {
  if (Math.hypot(dir[0], dir[1]) > 0.5) return Math.atan2(-dir[1], -dir[0]);
  const s = dir[2] < 0 ? -1 : 1;
  return Math.atan2(s * up[1], s * up[0]);
}

/**
 * Turn the camera by dAzimuth about the vertical and by dPolar about the horizontal axis of the screen, both through `pivot` [rad]. The
 * polar angle is kept between the limits; a camera outside them (a fixed view from below) goes to the limit. Place and orientation turn
 * together, so the pivot keeps its coordinates in the system of the camera and stays at its place on the screen in both projections.
 */
export function turnCamera(camera, pivot, dAzimuth, dPolar) {
  const { position, dir, up } = camera;
  const a = azimuth(camera) + dAzimuth;
  const p = Math.min(POLAR_MAX, Math.max(POLAR_MIN, polarAngle(camera) + dPolar));
  const [ca, sa, cp, sp] = [Math.cos(a), Math.sin(a), Math.cos(p), Math.sin(p)];
  const nextDir = [-ca * sp, -sa * sp, -cp];
  const nextUp = [-ca * cp, -sa * cp, sp];
  const d = pivot.map((x, i) => x - position[i]);
  const [r, u, f] = [dot(d, cross(dir, up)), dot(d, up), dot(d, dir)]; // the pivot in the system of the camera
  const nextRight = cross(nextDir, nextUp);
  return { position: pivot.map((x, i) => x - r * nextRight[i] - u * nextUp[i] - f * nextDir[i]), dir: nextDir, up: nextUp };
}

/**
 * The pivot for a drag (16 point 2): the front point hit on a wedge (also behind the wall of the tube), else the front point on the
 * translucent tube, else the middle of the tube. `wedge` and `tube` are the points hit, or null.
 */
export function choosePivot({ wedge, tube, tubeMode, center }) {
  if (wedge) return wedge;
  if (tube && tubeMode === 'transparent') return tube;
  return center;
}

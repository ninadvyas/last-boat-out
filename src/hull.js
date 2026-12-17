// Plan shape of the dinghy, shared by the mesh, the physics and the water mask.
// Boat space: forward is -z, up is +y, metres. y = 0 is the resting waterline.
export const HALF_BEAM = 0.86; // tube centreline
export const BOW_START = -0.7;
export const BOW_LEN = 2.0;
export const STERN = 2.15; // transom
export const TUBE_R = 0.265;

export function halfWidth(z) {
  const t = Math.min(Math.max((BOW_START - z) / BOW_LEN, 0), 1);
  return HALF_BEAM * Math.pow(Math.max(1 - t * t, 0), 0.62);
}
export function sheer(z) { // height of the tube centreline
  const t = Math.min(Math.max((0.6 - z) / 3.3, 0), 1);
  return 0.27 + 0.42 * t * t;
}
// The V of the hull at station z: height at s = 0 (keel) .. 1 (chine)
export const keelAt = (z) => -0.40 + 0.80 * Math.min(Math.max((0.2 - z) / 2.9, 0), 1) ** 2.6;
export const chineAt = (z) => sheer(z) - 0.2;

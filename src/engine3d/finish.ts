/** Physical surface controls. Strengths are in the range 0 to 1 unless stated otherwise. */
export interface Finish {
  clearcoat?: number;
  coatRoughness?: number;
  /** Index of refraction. Ordinary glass is about 1.5. */
  ior?: number;
  /** See the scene through the material, with refraction of the environment map. */
  transmission?: number;
  /** Optical path in scene units for screen-space refraction. Zero keeps environment-only glass. */
  thickness?: number;
  iridescence?: number;
  /** Thin film thickness in nanometres. */
  filmThickness?: number;
  anisotropy?: number;
  /** Brushing direction in radians relative to the UV tangent. */
  anisotropyRotation?: number;
  /** Approximate light passing through thin surfaces. */
  scatter?: number;
  /** Multiplier for reflected environment light. */
  reflection?: number;
  /** Strength of tangent-space normal detail. */
  normalScale?: number;
}

const defaults = {
  clearcoat: 0,
  coatRoughness: 0,
  ior: 1.5,
  transmission: 0,
  thickness: 0,
  iridescence: 0,
  filmThickness: 400,
  anisotropy: 0,
  anisotropyRotation: 0,
  scatter: 0,
  reflection: 1,
  normalScale: 1,
};
const ranges: Partial<Record<keyof Finish, [number, number]>> = {
  ior: [1, 10],
  thickness: [0, 10000],
  filmThickness: [0, 10000],
  anisotropyRotation: [-1e6, 1e6],
  reflection: [0, 16],
  normalScale: [-16, 16],
};

/** Return a fresh value for an edited material. Ordinary materials need no extra storage. */
export function finish(options: Finish, previous?: Required<Finish>): Required<Finish> | undefined {
  let result = previous;
  for (const key of Object.keys(defaults) as (keyof Finish)[]) {
    const value = options[key];
    if (value === undefined || value === (result ?? defaults)[key]) continue;
    const [min, max] = ranges[key] ?? [0, 1];
    if (!Number.isFinite(value) || value < min || value > max)
      throw RangeError('Invalid material setting: ' + key);
    if (result === previous) result = { ...defaults, ...previous };
    result![key] = value;
  }
  return result;
}
export const baseFinish: Readonly<Required<Finish>> = Object.freeze(defaults);

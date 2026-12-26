/**
 * „Alpine Rush“ – Lichtstimmungen der vier Pisten.
 * Farben sind Bildinhalt der 3D-Szene (wie bei Malfarben/Skins) → feste Hex-Werte.
 */
import type { PisteId } from "./rules";

export interface Theme {
  skyTop: number;
  skyMid: number;
  horizon: number;
  /** Nebel (= Dunst am Horizont) */
  fog: number;
  fogDensity: number;
  /** Sonne/Mond: Richtung zum Licht (x, y, z) – z negativ = vor dem Fahrer */
  sun: [number, number, number];
  sunColor: number;
  sunPower: number;
  hemiSky: number;
  hemiGround: number;
  hemiPower: number;
  clouds: number;
  cloudColor: number;
  night: boolean;
  /** Schneeflocken-Dichte 0…1 */
  snowfall: number;
  snow: number;
  /** Farbe in Mulden/Schatten */
  snowDeep: number;
  rock: number;
  tree: number;
  treeDark: number;
}

export const THEMES: Record<PisteId, Theme> = {
  familie: {
    skyTop: 0x1f6fd6, skyMid: 0x6db4f0, horizon: 0xd9ecfa, fog: 0xcfe5f6, fogDensity: 0.0027,
    sun: [0.55, 0.62, 0.2], sunColor: 0xfff0d2, sunPower: 2.75,
    hemiSky: 0x9cc8f5, hemiGround: 0xc4d8ee, hemiPower: 1.55,
    clouds: 0.5, cloudColor: 0xffffff, night: false, snowfall: 0.45,
    snow: 0xf6fafe, snowDeep: 0xbcd6f0, rock: 0x6f7686, tree: 0x34704e, treeDark: 0x1f4c3a,
  },
  slalom: {
    skyTop: 0x3767b4, skyMid: 0xe9a985, horizon: 0xffd7a0, fog: 0xf2c9ab, fogDensity: 0.003,
    sun: [-0.62, 0.3, -0.5], sunColor: 0xffc98c, sunPower: 3.6,
    hemiSky: 0x8db0f2, hemiGround: 0xa9acd8, hemiPower: 1.6,
    clouds: 0.62, cloudColor: 0xffc9a8, night: false, snowfall: 0.35,
    snow: 0xfdf3ec, snowDeep: 0xb0aede, rock: 0x7a6a72, tree: 0x2c6a4e, treeDark: 0x1c4440,
  },
  nacht: {
    skyTop: 0x050b22, skyMid: 0x0e2348, horizon: 0x25496f, fog: 0x15304f, fogDensity: 0.0036,
    sun: [0.45, 0.6, -0.45], sunColor: 0x9dbbff, sunPower: 0.85,
    hemiSky: 0x4a78b8, hemiGround: 0x2a4570, hemiPower: 0.72,
    clouds: 0, cloudColor: 0x203050, night: true, snowfall: 0.8,
    snow: 0xe6eefb, snowDeep: 0x9db6e2, rock: 0x5d6480, tree: 0x24594c, treeDark: 0x173c40,
  },
  gletscher: {
    skyTop: 0x0b3f9e, skyMid: 0x3f97e6, horizon: 0xbfe9f7, fog: 0xb5def0, fogDensity: 0.0025,
    sun: [-0.35, 0.5, -0.62], sunColor: 0xffffff, sunPower: 2.8,
    hemiSky: 0x7fc4f5, hemiGround: 0xa5d9ea, hemiPower: 1.5,
    clouds: 0.3, cloudColor: 0xffffff, night: false, snowfall: 0.6,
    snow: 0xf0fafe, snowDeep: 0x97d4ec, rock: 0x7fb9d6, tree: 0x2f7a4c, treeDark: 0x1c5238,
  },
};

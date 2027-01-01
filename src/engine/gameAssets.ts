import type { ItemType, TrackId } from './types';

/**
 * Every picture and sound the game loads from /public, in one place.
 * No three.js or DOM imports here, so the tests can check that each file really exists.
 */

const BASE: string = import.meta.env?.BASE_URL ?? '/';
const image = (path: string): string => `${BASE}images/${path}`;

export const COVER_IMAGE = image('cover.webp');

/** Portrait of each pilot, by roster id. */
export const PILOT_PORTRAITS: Record<string, string> = {
  player: image('pilots/apex.webp'),
  'rival-1': image('pilots/valkiria.webp'),
  'rival-2': image('pilots/kuro.webp'),
  'rival-3': image('pilots/mina.webp'),
  'rival-4': image('pilots/rafaga.webp'),
  'rival-5': image('pilots/martillo.webp'),
};

/** Realistic, embedded-PBR race cars indexed by the six race slots. */
export const RACE_CAR_MODELS: Record<string, string> = {
  player: `${BASE}models/cars/minerva-gt.glb`,
  'rival-1': `${BASE}models/cars/charro-gala.glb`,
  'rival-2': `${BASE}models/cars/agave-muscle.glb`,
  'rival-3': `${BASE}models/cars/jacaranda-drift.glb`,
  'rival-4': `${BASE}models/cars/vocho-baja.glb`,
  'rival-5': `${BASE}models/cars/troca-tapatia.glb`,
};

export const ITEM_IMAGES: Record<Exclude<ItemType, 'none'>, string> = {
  homing_shell: image('items/missile.webp'),
  scrap_mine: image('items/mine.webp'),
  armor_shield: image('items/shield.webp'),
  star_overdrive: image('items/overdrive.webp'),
};

export const WORLD_IMAGES = {
  grass: image('world/grass.webp'),
  sand: image('world/sand.webp'),
  water: image('world/water.webp'),
  asphaltRoad: image('world/asphalt.webp'),
  sidewalkConcrete: image('world/sidewalk.webp'),
  concreteFacade: image('world/concrete-facade.webp'),
  campusFacade: image('world/campus.webp'),
  stadiumFacade: image('world/stadium.webp'),
  billboard: image('world/billboard.webp'),
} as const;

/** Copies of the sky picture that go around the full circle (120° each). */
export const SKY_TILES = 3;

export interface SkyPanorama {
  url: string;
  /** Size of the picture and the row where its horizon sits, in pixels. */
  width: number;
  height: number;
  horizonY: number;
  /** The picture fades to this colour at the horizon. The fog must be the same one or a line shows. */
  hazeHex: number;
  /** Column (0–1) of the landmark that should sit in front of the starting grid. */
  landmarkU: number;
}

export const SKY_PANORAMAS: Record<TrackId, SkyPanorama> = {
  'calzada-olimpica': {
    url: image('sky/calzada-olimpica.webp'),
    width: 1050,
    height: 664,
    horizonY: 634,
    hazeHex: 0x76617a,
    landmarkU: 0.78,
  },
  'coastal-solar': {
    url: image('sky/coastal-solar.webp'),
    width: 1050,
    height: 545,
    horizonY: 515,
    hazeHex: 0x54a7cb,
    landmarkU: 0.165,
  },
  'volcanic-overpass': {
    url: image('sky/volcanic-overpass.webp'),
    width: 1070,
    height: 646,
    horizonY: 616,
    hazeHex: 0x2c2244,
    landmarkU: 0.375,
  },
};

/**
 * Race music. Playback starts at 0 and then repeats loopStart → loopEnd.
 * The audio just around loopEnd is identical to the audio around loopStart, so the jump is not heard.
 */
export const RACE_MUSIC = {
  url: `${BASE}audio/race-loop.mp3`,
  loopStart: 24.350667,
  loopEnd: 81.950667,
} as const;

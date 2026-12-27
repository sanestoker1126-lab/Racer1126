import * as THREE from 'three';
import { SKY_TILES, SkyPanorama } from './gameAssets';
import { TrackDefinition, TrackId, Vec3 } from './types';

type Side = -1 | 1;

function smoothstep(from: number, to: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Sky
// ---------------------------------------------------------------------------

/**
 * Wraps the sky picture around the viewer. The mesh must be moved to the camera every frame,
 * so the painted horizon always sits exactly at eye level.
 */
export function createSkyPanorama(
  texture: THREE.Texture,
  sky: SkyPanorama,
  startDirection: Vec3,
): THREE.Mesh {
  const degPerPixel = 360 / SKY_TILES / sky.width;
  const above = THREE.MathUtils.degToRad(sky.horizonY * degPerPixel);
  const below = THREE.MathUtils.degToRad((sky.height - sky.horizonY) * degPerPixel);

  const geo = new THREE.SphereGeometry(500, 72, 24, 0, Math.PI * 2, Math.PI / 2 - above, above + below);
  geo.scale(-1, 1, 1); // visible from the inside, without mirroring the picture
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * SKY_TILES);

  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      map: texture,
      fog: false,
      toneMapped: false, // keep the exact colours, so the horizon matches the fog
      depthTest: false,
      depthWrite: false,
    }),
  );
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;

  const landmarkAngle = (sky.landmarkU / SKY_TILES) * Math.PI * 2;
  mesh.rotation.y = landmarkAngle - Math.atan2(startDirection.z, startDirection.x);
  return mesh;
}

// ---------------------------------------------------------------------------
// Ground
// ---------------------------------------------------------------------------

/** Past this distance the fog hides the ground completely. */
const GROUND_RADIUS = 2400;

export function createGroundPlane(material: THREE.Material, y: number, tileSize: number): THREE.Mesh {
  const geo = new THREE.CircleGeometry(GROUND_RADIUS, 48);
  geo.rotateX(-Math.PI * 0.5);
  mapToWorldGrid(geo, tileSize);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.y = y;
  return mesh;
}

/**
 * Flat ground with the strip covered by `terrain` cut out. Where the road leans, its inner edge
 * dips below ground level, and an uncut plane would cover part of the asphalt.
 */
export function createGroundAround(
  terrain: RoadsideTerrain,
  material: THREE.Material,
  y: number,
  tileSize: number,
): THREE.Group {
  const [infield, outside] = [...terrain.outlines].sort(
    (a, b) => Math.abs(THREE.ShapeUtils.area(a)) - Math.abs(THREE.ShapeUtils.area(b)),
  );
  const surroundings = new THREE.Shape();
  surroundings.absarc(0, 0, GROUND_RADIUS, 0, Math.PI * 2);
  surroundings.holes.push(new THREE.Path(outside));
  const geo = new THREE.ShapeGeometry([surroundings, new THREE.Shape(infield)], 48);
  geo.rotateX(-Math.PI * 0.5);
  mapToWorldGrid(geo, tileSize);
  const ground = new THREE.Mesh(geo, material);
  ground.position.y = y;

  // The cut ground has triangles over 2 km long, and pinholes flicker between them. The same grass
  // a little lower shows through instead of the sky. Drawn last, so what is hidden costs nothing.
  const backing = createGroundPlane(material, y - 3, tileSize);
  backing.renderOrder = 1;

  const group = new THREE.Group();
  group.add(ground, backing);
  return group;
}

/** Lays the texture on the world's XZ grid, so separate pieces of ground line up with each other. */
function mapToWorldGrid(geo: THREE.BufferGeometry, tileSize: number): void {
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / tileSize;
    uv[i * 2 + 1] = -pos.getZ(i) / tileSize;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

export interface RoadsideProfile {
  /** Metres past the road edge of each row of the terrain, nearest first. */
  rows: readonly number[];
  /** Height of each of those rows where the road runs at `roadY`. */
  heights: (roadY: number) => number[];
  tileSize: number;
}

export interface RoadsideTerrain {
  mesh: THREE.Mesh;
  /** Height of the terrain beside sample `i`, `dist` metres away from the centre of the road. */
  heightAt: (i: number, side: Side, dist: number) => number;
  /** Far border of the left and right strips, as (x, -z). */
  outlines: [THREE.Vector2[], THREE.Vector2[]];
}

export const PARK_LEVEL = -0.75;

/** Grass that carries the raised stretches of Calzada Olímpica down to the level of the park. */
export const GRASS_EMBANKMENT: RoadsideProfile = {
  rows: [3.4, 9, 17, 25, 37, 50],
  heights: (y) => {
    const shelf = Math.max(PARK_LEVEL, y - 0.75);
    return [
      y - 0.25,
      y - 0.6,
      Math.max(PARK_LEVEL, y - 0.65),
      shelf,
      PARK_LEVEL + (shelf - PARK_LEVEL) * 0.42,
      PARK_LEVEL,
    ];
  },
  tileSize: 10,
};

export const SEA_LEVEL = -10.5;

/** Beach beside the low stretches of the coast. It sinks into the sea where the road climbs. */
export const SAND_BEACH: RoadsideProfile = {
  rows: [0.3, 4, 10, 18, 26, 37, 50],
  heights: (y) => {
    const sunk = smoothstep(3, 6.2, y);
    const end = y - 2.3;
    return [
      y - 0.35,
      y - 0.9,
      y - 1.35,
      y - 1.5,
      end,
      end + (SEA_LEVEL - end) * 0.72,
      SEA_LEVEL - 1.6,
    ].map((h) => h + (SEA_LEVEL - 2.2 - h) * sunk);
  },
  tileSize: 9,
};

/** Terrain that follows both sides of the road. */
export function createRoadsideTerrain(
  track: TrackDefinition,
  material: THREE.Material,
  profile: RoadsideProfile,
): RoadsideTerrain {
  const { samples } = track;
  const n = samples.length;
  const m = profile.rows.length;
  const edge = track.roadWidth * 0.5 + profile.rows[0];
  const width = profile.rows[m - 1] - profile.rows[0];
  const sides: Side[] = [-1, 1];

  // On the inside of a bend there is less room: past the centre of the curve the strip would
  // fold over itself. `room` shrinks its width there.
  const room = sides.map((side) => {
    const tight = samples.map((_, i) => {
      const a = samples[(i - 1 + n) % n].tangent;
      const b = samples[(i + 1) % n].tangent;
      const turn = Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z); // > 0 turns right
      if (turn * side <= 0.001) return 1;
      const radius = (2 * track.totalLength) / n / Math.abs(turn);
      return Math.min(1, (0.8 * (radius - edge)) / width);
    });
    const reach = 7;
    const narrowest = tight.map((_, i) => {
      let min = 1;
      for (let k = -reach; k <= reach; k++) min = Math.min(min, tight[(i + k + n) % n]);
      return min;
    });
    return narrowest.map((_, i) => {
      let sum = 0;
      for (let k = -reach; k <= reach; k++) sum += narrowest[(i + k + n) % n];
      return sum / (reach * 2 + 1);
    });
  });

  const positions: number[] = [];
  const indices: number[] = [];
  const outlines: RoadsideTerrain['outlines'] = [[], []];
  sides.forEach((side, sideIndex) => {
    const base = sideIndex * n * m;
    for (let i = 0; i < n; i++) {
      const { pos, right, bankedRight } = samples[i];
      const heights = profile.heights(pos.y);
      for (let j = 0; j < m; j++) {
        const dist = edge + (profile.rows[j] - profile.rows[0]) * room[sideIndex][i];
        // The first rows follow the tilt of the road, the rest are level.
        const tilt = side * bankedRight.y * dist * Math.max(0, 1 - j * 0.5);
        const x = pos.x + right.x * side * dist;
        const z = pos.z + right.z * side * dist;
        positions.push(x, heights[j] + tilt, z);

        if (j === m - 1) {
          outlines[sideIndex].push(new THREE.Vector2(x, -z));
          continue;
        }
        const a = base + i * m + j;
        const b = a + 1;
        const c = base + ((i + 1) % n) * m + j;
        const d = c + 1;
        if (side === 1) indices.push(a, b, c, b, d, c);
        else indices.push(a, c, b, b, c, d);
      }
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  mapToWorldGrid(geo, profile.tileSize);

  const heightAt = (i: number, side: Side, dist: number): number => {
    const heights = profile.heights(samples[i].pos.y);
    const past = profile.rows[0] + (dist - edge) / room[side === -1 ? 0 : 1][i];
    if (past <= profile.rows[0]) return heights[0];
    for (let j = 1; j < m; j++) {
      const from = profile.rows[j - 1];
      const to = profile.rows[j];
      if (past <= to) return heights[j - 1] + (heights[j] - heights[j - 1]) * ((past - from) / (to - from));
    }
    return heights[m - 1];
  };

  return { mesh: new THREE.Mesh(geo, material), heightAt, outlines };
}

// ---------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------

/** Box whose walls repeat a facade picture every `tileWidth` metres instead of stretching it. */
export function createFacadeBox(w: number, h: number, d: number, tileWidth: number): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const alongDepth = Math.max(1, Math.round(d / tileWidth));
  const alongWidth = Math.max(1, Math.round(w / tileWidth));
  // Four corners per face, in the order +X, -X, +Y, -Y, +Z, -Z.
  for (let i = 0; i < 8; i++) uv.setX(i, uv.getX(i) * alongDepth);
  for (let i = 16; i < 24; i++) uv.setX(i, uv.getX(i) * alongWidth);
  return geo;
}

// ---------------------------------------------------------------------------
// Billboards
// ---------------------------------------------------------------------------

export interface PlacedBillboard {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Point of the road the billboard looks at. */
  viewX: number;
  viewZ: number;
}

/** Outside of a bend, where drivers look while they approach it. `at` is a fraction of the lap. */
const BILLBOARD_SPOTS: Record<TrackId, ReadonlyArray<{ at: number; side: Side }>> = {
  'calzada-olimpica': [
    { at: 0.225, side: -1 },
    { at: 0.5, side: -1 },
    { at: 0.86, side: -1 },
  ],
  'coastal-solar': [
    { at: 0.13, side: -1 },
    { at: 0.47, side: -1 },
    { at: 0.86, side: -1 },
  ],
  'volcanic-overpass': [
    { at: 0.12, side: 1 },
    { at: 0.43, side: 1 },
    { at: 0.8, side: 1 },
  ],
};

export function placeBillboards(track: TrackDefinition): PlacedBillboard[] {
  const { samples } = track;
  const n = samples.length;
  return BILLBOARD_SPOTS[track.id].map(({ at, side }) => {
    const i = Math.round(at * n) % n;
    const { pos, right } = samples[i];
    const dist = track.roadWidth * 0.5 + 10;
    const x = pos.x + right.x * side * dist;
    const z = pos.z + right.z * side * dist;
    const view = samples[(i - 17 + n) % n].pos;
    return { x, y: pos.y, z, yaw: Math.atan2(view.x - x, view.z - z), viewX: view.x, viewZ: view.z };
  });
}

/** True when something at (x, z) would hide a billboard from the road. */
export function hidesBillboard(x: number, z: number, billboards: readonly PlacedBillboard[]): boolean {
  return billboards.some((b) => {
    const dx = b.viewX - b.x;
    const dz = b.viewZ - b.z;
    const t = Math.min(1, Math.max(0, ((x - b.x) * dx + (z - b.z) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - b.x - dx * t, z - b.z - dz * t) < 9;
  });
}

export function createBillboards(
  billboards: readonly PlacedBillboard[],
  picture: THREE.Texture,
  glow: number,
): THREE.Group {
  const group = new THREE.Group();
  const width = 13;
  const height = 6.5;
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.6, metalness: 0.5 });
  const pictureMat = new THREE.MeshStandardMaterial({
    color: 0x9a9a9a,
    map: picture,
    emissive: 0xffffff,
    emissiveMap: picture,
    emissiveIntensity: glow,
    roughness: 0.9,
  });
  const frameGeo = new THREE.BoxGeometry(width + 0.5, height + 0.5, 0.4);
  const pictureGeo = new THREE.PlaneGeometry(width, height);
  const postLength = 24; // long enough to reach the ground on every track
  const postGeo = new THREE.CylinderGeometry(0.26, 0.3, postLength, 8);

  for (const b of billboards) {
    const sign = new THREE.Group();
    sign.position.set(b.x, b.y + 5.9, b.z);
    sign.rotation.y = b.yaw;
    const frame = new THREE.Mesh(frameGeo, frameMat);
    const face = new THREE.Mesh(pictureGeo, pictureMat);
    face.position.z = 0.24;
    sign.add(frame, face);
    for (const x of [-width * 0.3, width * 0.3]) {
      const post = new THREE.Mesh(postGeo, frameMat);
      post.position.set(x, -height / 2 - postLength / 2, -0.1);
      sign.add(post);
    }
    group.add(sign);
  }
  return group;
}

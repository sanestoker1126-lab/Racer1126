import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { buildTrackDefinition, getTrackList } from './trackMath';
import { TrackDefinition } from './types';
import {
  createRoadsideTerrain,
  GRASS_EMBANKMENT,
  hidesBillboard,
  placeBillboards,
  RoadsideProfile,
  SAND_BEACH,
} from './worldDecor';

/** Sidewalk in Guadalajara; on the coast, the strip of land the driver sees right past the rail. */
const VERGE = 3.5;

/** Heights of every stretch of road, verge included, that passes over or under (x, z). */
function roadHeights(track: TrackDefinition, x: number, z: number): number[] {
  const { samples } = track;
  const step = track.totalLength / samples.length;
  const heights: number[] = [];
  samples.forEach(({ pos, right, tangent, bankedRight }, i) => {
    const dx = x - pos.x;
    const dz = z - pos.z;
    const ahead = dx * tangent.x + dz * tangent.z;
    const lateral = dx * right.x + dz * right.z;
    if (Math.abs(ahead) > step || Math.abs(lateral) > track.roadWidth * 0.5 + VERGE) return;
    // The road climbs between one sample and the next.
    const next = samples[(i + (ahead > 0 ? 1 : samples.length - 1)) % samples.length];
    const here = pos.y + bankedRight.y * lateral;
    const there = next.pos.y + next.bankedRight.y * lateral;
    heights.push(here + ((there - here) * Math.abs(ahead)) / step);
  });
  return heights;
}

test('billboards stand off the road and nothing is allowed right in front of them', () => {
  for (const { id } of getTrackList()) {
    const track = buildTrackDefinition(id);
    const billboards = placeBillboards(track);
    assert.equal(billboards.length, 3);
    for (const b of billboards) {
      const clearance = Math.min(...track.samples.map((s) => Math.hypot(s.pos.x - b.x, s.pos.z - b.z)));
      assert.ok(clearance > track.roadWidth * 0.5 + 8, `${id}: billboard ${clearance.toFixed(1)} m from the centre`);
      assert.ok(hidesBillboard((b.x + b.viewX) / 2, (b.z + b.viewZ) / 2, billboards));
    }
  }
});

test('the beach and the grass embankment stay below the road and never fold over themselves', () => {
  const cases: Array<[TrackDefinition, RoadsideProfile]> = [
    [buildTrackDefinition('calzada-olimpica'), GRASS_EMBANKMENT],
    [buildTrackDefinition('coastal-solar'), SAND_BEACH],
  ];
  for (const [track, profile] of cases) {
    const { mesh } = createRoadsideTerrain(track, new THREE.MeshBasicMaterial(), profile);
    const pos = mesh.geometry.attributes.position;
    const index = mesh.geometry.index!;
    const [a, b, c, middle] = Array.from({ length: 4 }, () => new THREE.Vector3());
    let nearRoad = 0;
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(pos, index.getX(i));
      b.fromBufferAttribute(pos, index.getX(i + 1));
      c.fromBufferAttribute(pos, index.getX(i + 2));

      const facesUp = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
      assert.ok(facesUp > 0, `${track.id}: the ground folds near ${a.x.toFixed(0)}, ${a.z.toFixed(0)}`);

      middle.copy(a).add(b).add(c).divideScalar(3);
      for (const point of [a, b, c, middle]) {
        for (const road of roadHeights(track, point.x, point.z)) {
          nearRoad++;
          assert.ok(point.y < road, `${track.id}: ground at ${point.y.toFixed(2)}, road at ${road.toFixed(2)}`);
        }
      }
    }
    assert.ok(nearRoad > track.samples.length, 'the check never looked next to the road');
  }
});

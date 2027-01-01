import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  COVER_IMAGE,
  ITEM_IMAGES,
  PILOT_PORTRAITS,
  RACE_CAR_MODELS,
  RACE_MUSIC,
  SKY_PANORAMAS,
  WORLD_IMAGES,
} from './gameAssets';
import { PILOT_ROSTER } from './pilotAnimationLogic';
import { musicPositionAfter } from './soundEngine';
import { getTrackList } from './trackMath';

const publicFile = (url: string): Buffer => readFileSync(path.join(process.cwd(), 'public', url));

function webpSize(file: Buffer): { width: number; height: number } {
  assert.equal(file.toString('latin1', 0, 4) + file.toString('latin1', 8, 12), 'RIFFWEBP');
  const kind = file.toString('latin1', 12, 16);
  if (kind === 'VP8X') return { width: file.readUIntLE(24, 3) + 1, height: file.readUIntLE(27, 3) + 1 };
  if (kind === 'VP8L') {
    const bits = file.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return { width: file.readUInt16LE(26) & 0x3fff, height: file.readUInt16LE(28) & 0x3fff };
}

/** Length of an MPEG-1 Layer III file, adding up its frames. */
function mp3Seconds(file: Buffer): number {
  const kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const hz = [44100, 48000, 32000];
  const hasTag = file.toString('latin1', 0, 3) === 'ID3';
  let at = hasTag ? 10 + ((file[6] << 21) | (file[7] << 14) | (file[8] << 7) | file[9]) : 0;
  let seconds = 0;
  while (at + 4 <= file.length && file[at] === 0xff && (file[at + 1] & 0xfe) === 0xfa) {
    const rate = hz[(file[at + 2] >> 2) & 3];
    seconds += 1152 / rate;
    at += Math.floor((144000 * kbps[file[at + 2] >> 4]) / rate) + ((file[at + 2] >> 1) & 1);
  }
  return seconds;
}

test('every picture the game asks for is in public/ and is a readable WebP', () => {
  const urls = [
    COVER_IMAGE,
    ...Object.values(PILOT_PORTRAITS),
    ...Object.values(ITEM_IMAGES),
    ...Object.values(WORLD_IMAGES),
    ...Object.values(SKY_PANORAMAS).map((sky) => sky.url),
  ];
  assert.equal(new Set(urls).size, urls.length, 'the same file is used twice');
  for (const url of urls) {
    const { width, height } = webpSize(publicFile(url));
    assert.ok(width >= 128 && height >= 128, `${url} is ${width}x${height}`);
  }
});

test('every race slot points to a GLB 2.0 vehicle asset in public/', () => {
  assert.deepEqual(Object.keys(RACE_CAR_MODELS).sort(), [
    'player',
    'rival-1',
    'rival-2',
    'rival-3',
    'rival-4',
    'rival-5',
  ]);
  for (const url of Object.values(RACE_CAR_MODELS)) {
    const relativePath = url.replace(/^(\/|\.\/)/, '');
    const file = readFileSync(path.join(process.cwd(), 'public', relativePath));
    assert.equal(file.toString('ascii', 0, 4), 'glTF', `${url} has a GLB signature`);
    assert.equal(file.readUInt32LE(4), 2, `${url} is glTF 2.0`);
    const jsonLength = file.readUInt32LE(12);
    const gltf = JSON.parse(file.toString('utf8', 20, 20 + jsonLength));
    const root = gltf.nodes[gltf.scenes[gltf.scene ?? 0].nodes[0]];
    assert.equal(root.name, 'GDL_ForwardZ', `${url} has a +Z-oriented root`);
    assert.ok(Math.abs(root.rotation[1] + Math.SQRT1_2) < 1e-6, `${url} rotates +X to +Z`);
    assert.equal(gltf.nodes[root.children[0]].name, 'Body', `${url} exposes its body mesh node`);
  }
});

test('every pilot has a portrait and every circuit has a sky', () => {
  assert.deepEqual(Object.keys(PILOT_PORTRAITS).sort(), PILOT_ROSTER.map((pilot) => pilot.id).sort());
  assert.deepEqual(Object.keys(SKY_PANORAMAS).sort(), getTrackList().map((track) => track.id).sort());
});

test('the sky pictures have the size and horizon written in the manifest', () => {
  for (const sky of Object.values(SKY_PANORAMAS)) {
    assert.deepEqual(webpSize(publicFile(sky.url)), { width: sky.width, height: sky.height });
    assert.ok(sky.horizonY > 0 && sky.horizonY < sky.height);
  }
});

test('the music loop fits inside the file and its position wraps back to the loop start', () => {
  const { url, loopStart, loopEnd } = RACE_MUSIC;
  assert.ok(loopStart > 0 && loopStart < loopEnd);
  assert.ok(loopEnd < mp3Seconds(publicFile(url)), 'the loop ends after the file does');

  assert.equal(musicPositionAfter(0, 10), 10);
  assert.equal(musicPositionAfter(12, 5), 17);
  assert.ok(Math.abs(musicPositionAfter(0, loopEnd + 3) - (loopStart + 3)) < 1e-9);
  const fourLapsLater = musicPositionAfter(loopStart + 1, 4 * (loopEnd - loopStart));
  assert.ok(Math.abs(fourLapsLater - (loopStart + 1)) < 1e-9);
});

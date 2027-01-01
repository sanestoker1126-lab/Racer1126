import * as THREE from 'three';
import { RACE_CAR_MODELS, WORLD_IMAGES } from './gameAssets';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { sampleTrackAt, trackToWorld } from './trackMath';
import { TrackDefinition, TrackId } from './types';
import { TrackTextureBundle } from './textures';
import {
  createBillboards,
  createFacadeBox,
  createGroundAround,
  createGroundPlane,
  createRoadsideTerrain,
  GRASS_EMBANKMENT,
  hidesBillboard,
  PARK_LEVEL,
  placeBillboards,
  RoadsideTerrain,
  SAND_BEACH,
  SEA_LEVEL,
} from './worldDecor';
import { whenTextureReady } from './worldTextures';

import { getPilotSpec, PilotVisualSpec } from './pilotAnimationLogic';

const carGltfLoader = new GLTFLoader();
const carKtx2Loader = new KTX2Loader();
const carGltfCache = new Map<string, Promise<THREE.Group>>();
let carKtx2Configured = false;

/** Must run after renderer creation and before the first vehicle GLB load. */
export function configureCarTextureCompression(renderer: THREE.WebGLRenderer, workerLimit: number): void {
  if (carKtx2Configured) return;

  carKtx2Loader
    .setTranscoderPath(`${import.meta.env.BASE_URL}vendor/basis/`)
    .setWorkerLimit(Math.max(1, Math.min(4, Math.floor(workerLimit))))
    .detectSupport(renderer);
  carGltfLoader.setKTX2Loader(carKtx2Loader);
  carKtx2Configured = true;
}

/** The car GLBs ship with base-color, normal, and metallic/roughness maps. */
function hasCompleteCarTextureSet(scene: THREE.Group): boolean {
  let foundMesh = false;
  let complete = true;

  scene.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    foundMesh = true;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      const pbrMaterial = material as THREE.MeshStandardMaterial;
      if (!pbrMaterial.map || !pbrMaterial.normalMap || !pbrMaterial.roughnessMap) complete = false;
    }
  });

  return foundMesh && complete;
}

/** Start distinct vehicle loads together while the title screen is up, then reuse each parsed GLB for its slot. */
function loadCarGltf(url: string): Promise<THREE.Group> {
  const cached = carGltfCache.get(url);
  if (cached) return cached;

  const isPrimaryGlb = url.endsWith('.glb') && !url.endsWith('.fallback.glb');
  const fallbackUrl = isPrimaryGlb ? url.replace(/\.glb$/, '.fallback.glb') : null;
  const loadFallback = (reason: unknown): Promise<THREE.Group> => {
    if (!fallbackUrl) return Promise.reject(reason);
    console.warn(`KTX2 load failed or omitted required maps for ${url}; retrying its original GLB fallback.`, reason);
    return loadCarGltf(fallbackUrl);
  };
  const loading = carGltfLoader.loadAsync(url).then(
    (gltf) => {
      if (isPrimaryGlb && !hasCompleteCarTextureSet(gltf.scene)) {
        return loadFallback(new Error('GLTFLoader resolved without the expected base-color, normal, and ORM maps.'));
      }
      return gltf.scene;
    },
    (error: unknown) => loadFallback(error),
  );
  carGltfCache.set(url, loading);
  loading.catch(() => carGltfCache.delete(url));
  return loading;
}

export interface Pilot3DRig {
  root: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  steeringWheel: THREE.Group;
  dizzyStarsGroup: THREE.Group;
}

export interface KartRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  pilotRig: Pilot3DRig;
  frontWheels: THREE.Group[];
  allTireMeshes: THREE.Mesh[];
  flameLeft: THREE.Mesh;
  flameRight: THREE.Mesh;
  shieldMesh: THREE.Mesh;
  hullMaterial: THREE.MeshPhysicalMaterial;
  tailBarMat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
}

function buildPilot3DRig(pilot: PilotVisualSpec): Pilot3DRig {
  const root = new THREE.Group();
  root.position.set(0, 0.56, -0.06);

  const suitMat = new THREE.MeshStandardMaterial({
    color: pilot.suitNum,
    roughness: 0.62,
    metalness: 0.08,
  });
  const overallMat = new THREE.MeshStandardMaterial({
    color: pilot.overallNum,
    roughness: 0.72,
    metalness: 0.05,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: pilot.capNum,
    roughness: 0.48,
    metalness: 0.12,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: pilot.skinNum,
    roughness: 0.68,
    metalness: 0.02,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: pilot.hairNum,
    roughness: 0.75,
  });
  const gloveMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.4,
    metalness: 0.05,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.45,
    roughness: 0.25,
    metalness: 0.7,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.35,
    metalness: 0.4,
  });

  // 1. Articulated Steering Wheel mounted inside open cockpit
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0, 0.34, 0.48);
  steeringWheel.rotation.x = 0.45;
  const wheelRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.032, 8, 16), darkMat);
  const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 10), goldMat);
  wheelHub.rotation.x = Math.PI * 0.5;
  steeringWheel.add(wheelRing, wheelHub);
  root.add(steeringWheel);

  // 2. Torso Group (bounces, leans into turns, jumps off seat on tricks)
  const torsoGroup = new THREE.Group();
  root.add(torsoGroup);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.44, 0.30), suitMat);
  chest.position.set(0, 0.26, 0);
  chest.castShadow = true;
  torsoGroup.add(chest);

  const bib = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.32), overallMat);
  bib.position.set(0, 0.23, 0.01);
  torsoGroup.add(bib);

  // Iconic Mario golden overall buttons (front) + racing number stripe (back visible from chase cam)
  for (const sx of [-0.09, 0.09]) {
    const btn = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), goldMat);
    btn.position.set(sx, 0.31, 0.17);
    torsoGroup.add(btn);
  }
  const backEmblem = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.03, 12), gloveMat);
  backEmblem.rotation.x = Math.PI * 0.5;
  backEmblem.position.set(0, 0.30, -0.16);
  torsoGroup.add(backEmblem);

  // 3. Head + Classic Mario Peaked Racing Cap (very readable from rear Mario Kart chase camera!)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.54, 0.02);
  torsoGroup.add(headGroup);

  const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), skinMat);
  headSphere.position.y = 0.12;
  headSphere.castShadow = true;
  headGroup.add(headSphere);

  // Back hair band + side hair
  const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.15, 0.16), hairMat);
  hairBack.position.set(0, 0.08, -0.12);
  headGroup.add(hairBack);

  // Peaked Mario Bros Cap dome + front visor brim + white front & back emblems
  const capHeight = pilot.accessory === 'tall_cap' ? 0.22 : 0.16;
  const capDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.25, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
    capMat,
  );
  capDome.scale.set(1.06, capHeight / 0.18, 1.12);
  capDome.position.set(0, 0.20, -0.01);
  capDome.castShadow = true;
  headGroup.add(capDome);

  const capBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.045, 14), capMat);
  capBrim.scale.set(1.0, 1, 1.15);
  capBrim.position.set(0, 0.21, 0.16);
  capBrim.rotation.x = 0.12;
  headGroup.add(capBrim);

  const capBadgeFront = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 12), gloveMat);
  capBadgeFront.rotation.x = Math.PI * 0.5;
  capBadgeFront.position.set(0, 0.29, 0.24);
  headGroup.add(capBadgeFront);

  // Character-specific Mario-style accessories
  if (pilot.accessory === 'mustache' || pilot.accessory === 'tall_cap') {
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), skinMat);
    nose.position.set(0, 0.10, 0.22);
    headGroup.add(nose);
    const stache = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.055, 0.06), hairMat);
    stache.position.set(0, 0.04, 0.21);
    headGroup.add(stache);
  } else if (pilot.accessory === 'ponytail') {
    const ponytail = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.34, 8), hairMat);
    ponytail.rotation.x = -0.85;
    ponytail.position.set(0, 0.10, -0.28);
    headGroup.add(ponytail);
  } else if (pilot.accessory === 'visor') {
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 0.10), darkMat);
    visor.position.set(0, 0.13, 0.19);
    headGroup.add(visor);
  } else if (pilot.accessory === 'horns') {
    for (const sx of [-0.18, 0.18]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.20, 8), gloveMat);
      horn.position.set(sx, 0.34, 0.02);
      horn.rotation.z = -sx * 2.2;
      headGroup.add(horn);
    }
  } else if (pilot.accessory === 'crown_grin') {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.10, 6), goldMat);
    crown.position.set(0, 0.39, 0);
    headGroup.add(crown);
  }

  // 4. Articulated Left & Right Arms with Classic Plump White Mario Gloves
  const buildArm = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.29, 0.42, 0.02);

    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.34, 8), suitMat);
    sleeve.rotation.x = Math.PI * 0.5;
    sleeve.position.set(0, -0.02, 0.16);
    pivot.add(sleeve);

    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), gloveMat);
    glove.position.set(0, -0.02, 0.35);
    pivot.add(glove);

    return pivot;
  };

  const leftArmPivot = buildArm(-1);
  const rightArmPivot = buildArm(1);
  torsoGroup.add(leftArmPivot, rightArmPivot);

  // 5. Orbiting Golden Mario Dizzy Stars (visible during spin-out / hit_spin!)
  const dizzyStarsGroup = new THREE.Group();
  dizzyStarsGroup.position.set(0, 0.98, 0);
  dizzyStarsGroup.visible = false;
  const starGeo = new THREE.OctahedronGeometry(0.085, 0);
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    const star = new THREE.Mesh(starGeo, goldMat);
    star.position.set(Math.cos(angle) * 0.36, 0, Math.sin(angle) * 0.36);
    dizzyStarsGroup.add(star);
  }
  root.add(dizzyStarsGroup);

  return {
    root,
    torsoGroup,
    headGroup,
    leftArmPivot,
    rightArmPivot,
    steeringWheel,
    dizzyStarsGroup,
  };
}

/**
 * Builds an open-cockpit GT-Kart Spyder supercar (Burnout 3 bodywork + Mario Kart open driver cockpit)
 * with articulated 3D Mario-style pilot, metallic clearcoat, racing stripe, carbon splitter/diffuser,
 * wrap-around LED tailbar, and twin titanium nitro thrusters.
 * Bottom-center pivot sits strictly flush on road surface (y = 0).
 */
export function createKartRig(
  primaryColor: number,
  accentColor: number,
  contactShadowMap: THREE.CanvasTexture,
  kartId = 'player',
): KartRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const baseColor = new THREE.Color(primaryColor);

  const hullMaterial = new THREE.MeshPhysicalMaterial({
    color: primaryColor,
    roughness: 0.16,
    metalness: 0.45,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: accentColor,
    roughness: 0.22,
    metalness: 0.52,
    clearcoat: 0.85,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x11151f,
    roughness: 0.72,
    metalness: 0.2,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.18,
    metalness: 0.94,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x0f1218,
    roughness: 0.92,
    metalness: 0.04,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    roughness: 0.08,
    metalness: 0.35,
    transparent: true,
    opacity: 0.42,
    clearcoat: 1.0,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    roughness: 0.35,
    metalness: 0.4,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xe0f2fe,
    emissiveIntensity: 2.6,
    roughness: 0.12,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xff1e2d,
    emissive: 0xff1a2b,
    emissiveIntensity: 1.8,
    roughness: 0.15,
  });

  // 1. Carbon Underbody Floor Pan + Aggressive Front Splitter + Rear Diffuser
  const floorPan = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.14, 3.65), carbonMat);
  floorPan.position.set(0, 0.24, 0.04);
  floorPan.castShadow = true;
  bodyGroup.add(floorPan);

  const frontSplitter = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.08, 0.52), carbonMat);
  frontSplitter.position.set(0, 0.19, 1.72);
  bodyGroup.add(frontSplitter);

  const rearDiffuser = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.22, 0.34), carbonMat);
  rearDiffuser.position.set(0, 0.28, -1.72);
  bodyGroup.add(rearDiffuser);

  // 2. Sculpted Widebody GT Lower Hull + Sloped Aerodynamic Hood
  const mainBody = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.42, 3.38), hullMaterial);
  mainBody.position.set(0, 0.50, 0.02);
  mainBody.castShadow = true;
  bodyGroup.add(mainBody);

  const slopedHood = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.22, 1.32), hullMaterial);
  slopedHood.position.set(0, 0.68, 1.04);
  slopedHood.rotation.x = 0.14;
  slopedHood.castShadow = true;
  bodyGroup.add(slopedHood);

  // Center GT Racing Livery Stripe across hood
  const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.03, 1.34), accentMat);
  hoodStripe.position.set(0, 0.80, 1.04);
  hoodStripe.rotation.x = 0.14;
  bodyGroup.add(hoodStripe);

  // 3. Open-Cockpit Spyder Cockpit Tub, Low Aero Windscreen, Bucket Seat & Twin Roll Hoops
  const cockpitTub = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.18, 1.12), carbonMat);
  cockpitTub.position.set(0, 0.68, -0.02);
  bodyGroup.add(cockpitTub);

  const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.46, 0.14), carbonMat);
  seatBack.position.set(0, 0.86, -0.44);
  seatBack.rotation.x = -0.18;
  bodyGroup.add(seatBack);

  const lowWindscreen = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.22, 0.38), glassMat);
  lowWindscreen.position.set(0, 0.84, 0.62);
  lowWindscreen.rotation.x = 0.72;
  bodyGroup.add(lowWindscreen);

  // Rear fastback engine deck behind cockpit (leaves pilot 100% visible from Mario Kart chase cam!)
  const fastback = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.24, 0.86), carbonMat);
  fastback.position.set(0, 0.78, -1.08);
  fastback.rotation.x = -0.24;
  bodyGroup.add(fastback);

  // Twin chrome spyder roll hoops flanking headrest
  for (const side of [-0.42, 0.42]) {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.03, 8, 12, Math.PI), chromeMat);
    hoop.position.set(side, 0.90, -0.58);
    bodyGroup.add(hoop);
  }

  // 3B. Articulated 3D Mario-Bros-Style Pilot Seated Inside Open Cockpit
  const pilotSpec = getPilotSpec(kartId);
  const pilotRig = buildPilot3DRig(pilotSpec);
  bodyGroup.add(pilotRig.root);

  // 4. Sculpted Widebody Side Skirts, Fender Flares & Air Intakes
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.20, 1.86), accentMat);
    skirt.position.set(side * 0.96, 0.34, 0.02);
    bodyGroup.add(skirt);

    const sideIntake = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.72), carbonMat);
    sideIntake.position.set(side * 0.94, 0.56, -0.35);
    bodyGroup.add(sideIntake);

    // Sleek wing mirrors
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.16), hullMaterial);
    mirror.position.set(side * 0.82, 0.82, 0.42);
    bodyGroup.add(mirror);
  }

  // 5. High-Downforce Dual-Plane Carbon GT Wing + Endplates
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.07, 0.38), carbonMat);
  wingBlade.position.set(0, 1.12, -1.58);
  wingBlade.rotation.x = 0.14;
  wingBlade.castShadow = true;
  bodyGroup.add(wingBlade);

  const wingTrim = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.03, 0.12), accentMat);
  wingTrim.position.set(0, 1.16, -1.66);
  wingTrim.rotation.x = 0.14;
  bodyGroup.add(wingTrim);

  for (const side of [-1, 1]) {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.40, 0.28), carbonMat);
    pylon.position.set(side * 0.52, 0.90, -1.52);
    bodyGroup.add(pylon);

    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 0.46), accentMat);
    endplate.position.set(side * 0.98, 1.10, -1.58);
    bodyGroup.add(endplate);
  }

  // 6. Twin Titanium Nitro Exhausts + Vivid Burnout 3 Afterburner Cones
  const flameGeo = new THREE.ConeGeometry(0.19, 1.35, 10);
  flameGeo.rotateX(-Math.PI * 0.5);
  flameGeo.translate(0, 0, -0.68);

  const flameMatL = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.94,
  });
  const flameMatR = flameMatL.clone();

  const flameLeft = new THREE.Mesh(flameGeo, flameMatL);
  const flameRight = new THREE.Mesh(flameGeo, flameMatR);

  for (const [idx, side] of [-1, 1].entries()) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.42, 12), chromeMat);
    pipe.rotation.x = Math.PI * 0.5;
    pipe.position.set(side * 0.44, 0.38, -1.78);
    bodyGroup.add(pipe);

    const flame = idx === 0 ? flameLeft : flameRight;
    flame.position.set(side * 0.44, 0.38, -1.96);
    flame.scale.set(0.001, 0.001, 0.001);
    bodyGroup.add(flame);
  }

  // 7. Aggressive Xenon Headlight Blades & Full-Width LED Rear Tail Light Bar
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.10, 0.14), headlightMat);
    hl.position.set(side * 0.58, 0.56, 1.72);
    bodyGroup.add(hl);
  }
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.11, 0.09), taillightMat);
  tailBar.position.set(0, 0.66, -1.70);
  bodyGroup.add(tailBar);

  // 8. 4 Deep-Dish Performance Slick Tires + Metallic Alloy Rims + Red Calipers
  const wheelGeo = new THREE.CylinderGeometry(0.39, 0.39, 0.34, 16);
  wheelGeo.rotateZ(Math.PI * 0.5);
  const rimGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.36, 12);
  rimGeo.rotateZ(Math.PI * 0.5);
  const hubGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.38, 8);
  hubGeo.rotateZ(Math.PI * 0.5);

  const frontWheels: THREE.Group[] = [];
  const allTireMeshes: THREE.Mesh[] = [];

  const wheelPositions: Array<{ x: number; z: number; front: boolean }> = [
    { x: -0.94, z: 1.12, front: true },
    { x: 0.94, z: 1.12, front: true },
    { x: -0.98, z: -1.06, front: false },
    { x: 0.98, z: -1.06, front: false },
  ];

  for (const wp of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(wp.x, 0.39, wp.z);

    const tire = new THREE.Mesh(wheelGeo, tireMat);
    const rim = new THREE.Mesh(rimGeo, chromeMat);
    const hub = new THREE.Mesh(hubGeo, caliperMat);
    tire.add(rim, hub);
    tire.castShadow = true;
    pivot.add(tire);
    root.add(pivot);

    allTireMeshes.push(tire);
    if (wp.front) frontWheels.push(pivot);
  }

  // 9. Ground Contact Shadow Disc (y = +0.035 flush with banked road normal)
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.55, 4.35),
    new THREE.MeshBasicMaterial({
      map: contactShadowMap,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    }),
  );
  shadowPlane.rotation.x = -Math.PI * 0.5;
  shadowPlane.position.y = 0.035;
  root.add(shadowPlane);

  // 10. Translucent Armor Shield / Overdrive Energy Shell
  const shieldMesh = new THREE.Mesh(
    new THREE.SphereGeometry(2.05, 18, 14),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.75,
      transparent: true,
      opacity: 0.24,
      roughness: 0.12,
      metalness: 0.2,
      depthWrite: false,
    }),
  );
  shieldMesh.position.y = 0.75;
  shieldMesh.visible = false;
  bodyGroup.add(shieldMesh);

  // Keep the old low-poly rig as an error/loading fallback and retain the
  // nitro and shield effects; the real GLB takes over as soon as it is ready.
  const fallbackBody = new THREE.Group();
  fallbackBody.name = 'StylizedFallback';
  const effectNodes = new Set<THREE.Object3D>([flameLeft, flameRight, shieldMesh]);
  for (const child of [...bodyGroup.children]) {
    if (effectNodes.has(child)) continue;
    bodyGroup.remove(child);
    fallbackBody.add(child);
  }
  bodyGroup.add(fallbackBody);

  const realisticCar = new THREE.Group();
  realisticCar.name = 'RealisticCarModel';
  realisticCar.visible = false;
  bodyGroup.add(realisticCar);

  const carUrl = RACE_CAR_MODELS[kartId] ?? RACE_CAR_MODELS.player;
  void loadCarGltf(carUrl)
    .then((source) => {
      // A race may have been rebuilt while the asynchronous asset was loading.
      if (!root.parent) return;

      const model = source.clone(true);
      // The GLB root transform already orients the vehicle toward local +Z.
      model.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(model);
      const center = bounds.getCenter(new THREE.Vector3());
      model.position.set(-center.x, -bounds.min.y, -center.z);
      model.updateMatrixWorld(true);
      model.traverse((node) => {
        if (node instanceof THREE.Mesh) {
          // The player keeps full vehicle shadows; rival cars do not each add another
          // shadow-map draw and expensive per-pixel shadow lookups.
          node.castShadow = kartId === 'player';
          node.receiveShadow = kartId === 'player';
        }
      });

      realisticCar.add(model);
      fallbackBody.visible = false;
      for (const tire of allTireMeshes) tire.visible = false;
      realisticCar.visible = true;
    })
    .catch((error: unknown) => {
      console.warn(`No se pudo cargar el vehículo ${carUrl}; se conserva el fallback.`, error);
    });

  return {
    root,
    bodyGroup,
    pilotRig,
    frontWheels,
    allTireMeshes,
    flameLeft,
    flameRight,
    shieldMesh,
    hullMaterial,
    tailBarMat: taillightMat,
    baseColor,
  };
}

/**
 * Builds lightweight, clearly readable urban boulevard traffic vehicles
 * (Guadalajara yellow-white Taxis, sedans, and delivery vans) for Burnout 3
 * Near Misses, Traffic Checks, and Oncoming risks.
 */
export function createTrafficRig(
  kind: 'taxi' | 'sedan' | 'van',
  color: number,
  contactShadowMap: THREE.CanvasTexture,
): THREE.Group {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.34,
    metalness: 0.28,
    clearcoat: 0.65,
  });
  const cabinMat = new THREE.MeshStandardMaterial({
    color: kind === 'taxi' ? 0xf8fafc : color,
    roughness: 0.36,
    metalness: 0.22,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    roughness: 0.12,
    metalness: 0.72,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x11151d,
    roughness: 0.9,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfef08a,
    emissiveIntensity: 2.6,
    roughness: 0.15,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xff2233,
    emissive: 0xff1e2d,
    emissiveIntensity: 2.2,
    roughness: 0.18,
  });

  const isVan = kind === 'van';
  const length = isVan ? 4.4 : 3.95;
  const width = isVan ? 1.92 : 1.78;
  const lowerH = isVan ? 1.15 : 0.68;

  // Lower chassis body
  const lower = new THREE.Mesh(new THREE.BoxGeometry(width, lowerH, length), bodyMat);
  lower.position.y = 0.35 + lowerH * 0.5;
  root.add(lower);

  // Upper cabin
  const cabinH = isVan ? 0.68 : 0.58;
  const cabinL = isVan ? 3.55 : 2.05;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(width * 0.88, cabinH, cabinL), cabinMat);
  cabin.position.set(0, 0.35 + lowerH + cabinH * 0.45, isVan ? -0.18 : -0.15);
  root.add(cabin);

  // Tinted wrap-around windshield glass band
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.91, cabinH * 0.66, cabinL * 0.88),
    glassMat,
  );
  glass.position.set(0, 0.35 + lowerH + cabinH * 0.48, isVan ? -0.12 : -0.12);
  root.add(glass);

  // Guadalajara Taxi luminous roof sign
  if (kind === 'taxi') {
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.22, 0.28),
      new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xfacc15,
        emissiveIntensity: 1.6,
      }),
    );
    sign.position.set(0, 0.35 + lowerH + cabinH + 0.08, 0.05);
    root.add(sign);
  }

  // Bright front headlights (+Z) & red taillights (-Z) for instant oncoming readability
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.12), headMat);
    hl.position.set(side * (width * 0.34), 0.72, length * 0.5 + 0.02);
    root.add(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.2, 0.12), tailMat);
    tl.position.set(side * (width * 0.34), 0.74, -length * 0.5 - 0.02);
    root.add(tl);
  }

  // 4 wheels
  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 10);
  wheelGeo.rotateZ(Math.PI * 0.5);
  for (const [wx, wz] of [
    [-width * 0.48, length * 0.31],
    [width * 0.48, length * 0.31],
    [-width * 0.48, -length * 0.31],
    [width * 0.48, -length * 0.31],
  ]) {
    const w = new THREE.Mesh(wheelGeo, tireMat);
    w.position.set(wx, 0.36, wz);
    root.add(w);
  }

  // Contact shadow disc
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(width + 0.8, length + 0.8),
    new THREE.MeshBasicMaterial({
      map: contactShadowMap,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI * 0.5;
  shadow.position.y = 0.03;
  root.add(shadow);

  return root;
}

/** Missile pointing to +Z, shaped like its icon: red body, white fins and a flame. */
export function createMissileModel(): THREE.Group {
  const model = new THREE.Group();
  const redMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0x991b1b,
    emissiveIntensity: 0.6,
    roughness: 0.3,
    metalness: 0.2,
  });
  const finMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4, metalness: 0.2 });
  const nozzleMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.5, metalness: 0.7 });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.24, 1.15, 12), redMat);
  body.rotation.x = Math.PI * 0.5;
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 8), redMat);
  nose.scale.z = 1.9;
  nose.position.z = 0.57;
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.21, 0.2, 10), nozzleMat);
  nozzle.rotation.x = Math.PI * 0.5;
  nozzle.position.z = -0.67;
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.8, 8), flameMat);
  flame.rotation.x = -Math.PI * 0.5;
  flame.position.z = -1.15;
  model.add(body, nose, nozzle, flame);

  const finGeo = new THREE.BoxGeometry(0.05, 0.42, 0.48);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(finGeo, finMat);
    const angle = (i * Math.PI) / 2;
    fin.position.set(Math.sin(angle) * 0.4, Math.cos(angle) * 0.4, -0.42);
    fin.rotation.z = -angle;
    model.add(fin);
  }
  return model;
}

/** Mine lying on the road. Its picture looks the same from every side, so it always faces the camera. */
export function createMineModel(picture: THREE.Texture | null): THREE.Group {
  const model = new THREE.Group();
  const roadY = -0.45; // the simulation places mines this far above the asphalt
  if (picture) {
    const ball = new THREE.Sprite(new THREE.SpriteMaterial({ map: picture, alphaTest: 0.1 }));
    ball.scale.set(2.1, 2.1, 1);
    ball.position.y = roadY + 1.05;
    model.add(ball);
  } else {
    const ball = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.75, 0),
      new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xea580c,
        emissiveIntensity: 0.8,
        roughness: 0.3,
        metalness: 0.65,
      }),
    );
    ball.position.y = roadY + 0.75;
    model.add(ball);
  }

  // Bright ring on the asphalt, so the dark mine is seen in time
  const ringGeo = new THREE.RingGeometry(0.95, 1.25, 24);
  ringGeo.rotateX(-Math.PI * 0.5);
  const ring = new THREE.Mesh(
    ringGeo,
    new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.75, depthWrite: false }),
  );
  ring.position.y = roadY + 0.05;
  model.add(ring);
  return model;
}

/**
 * Builds the 3D spline ribbon asphalt road, raised side guardrails,
 * Start/Finish Gantry Arch, Boost Pads, and natural coastal/volcanic scenery.
 */
export function buildTrackWorld(
  track: TrackDefinition,
  textures: TrackTextureBundle,
): {
  worldGroup: THREE.Group;
  itemBoxMeshes: THREE.Mesh[];
  /** Drawn sky and hills, shown only until the sky picture of the track is ready. */
  basicBackdrop: THREE.Group;
  /** Sea of the coast; its texture drifts while the game runs. */
  seaMaterial: THREE.MeshLambertMaterial | null;
  skyColor: number;
  fogColor: number;
} {
  const isVolcanic = track.id === 'volcanic-overpass';
  const isGuadalajara = track.id === 'calzada-olimpica';
  const worldGroup = new THREE.Group();
  const basicBackdrop = new THREE.Group();
  worldGroup.add(basicBackdrop);
  const anisotropy = Math.min(8, textures.roadAlbedo.anisotropy);

  const samples = track.samples;
  const n = samples.length;
  const halfW = track.roadWidth * 0.5;

  // 0. Atmospheric Gradient Sky Dome (Golden-Hour Guadalajara / Coastal / Volcanic Twilight)
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 32;
  skyCanvas.height = 256;
  const sCtx = skyCanvas.getContext('2d')!;
  const skyGrad = sCtx.createLinearGradient(0, 0, 0, 256);
  if (isVolcanic) {
    skyGrad.addColorStop(0.0, '#090918');
    skyGrad.addColorStop(0.45, '#1d1638');
    skyGrad.addColorStop(0.68, '#582538');
    skyGrad.addColorStop(0.84, '#b45309');
    skyGrad.addColorStop(1.0, '#1e1624');
  } else if (isGuadalajara) {
    // Iconic warm late-afternoon Jalisco sky: deep cobalt zenith -> bright sky blue -> golden horizon haze
    skyGrad.addColorStop(0.0, '#1e5ba8');
    skyGrad.addColorStop(0.32, '#3b8ad9');
    skyGrad.addColorStop(0.54, '#88c5f2');
    skyGrad.addColorStop(0.66, '#f6d8b4');
    skyGrad.addColorStop(0.76, '#f7c58a');
    skyGrad.addColorStop(1.0, '#78917d');
  } else {
    skyGrad.addColorStop(0.0, '#1658a6');
    skyGrad.addColorStop(0.42, '#4ba3e8');
    skyGrad.addColorStop(0.68, '#bce3fa');
    skyGrad.addColorStop(0.82, '#fde6be');
    skyGrad.addColorStop(1.0, '#0b6380');
  }
  sCtx.fillStyle = skyGrad;
  sCtx.fillRect(0, 0, 32, 256);
  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(980, 24, 18),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  basicBackdrop.add(skyDome);

  // Warm sun disc low in the Jalisco / Coastal sky
  if (!isVolcanic) {
    const sunOrb = new THREE.Mesh(
      new THREE.CircleGeometry(36, 20),
      new THREE.MeshBasicMaterial({ color: 0xfff5d6, fog: false }),
    );
    sunOrb.position.set(220, 210, -760);
    sunOrb.lookAt(0, 0, 0);
    basicBackdrop.add(sunOrb);
  }

  // 1. Continuous Ribbon Road Geometry (locked 100% to smp.bankedRight & smp.bankedUp!)
  const roadVerts: number[] = [];
  const roadUvs: number[] = [];
  const roadIndices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const smp = samples[i % n];
    const rx = smp.bankedRight.x;
    const ry = smp.bankedRight.y;
    const rz = smp.bankedRight.z;

    const leftX = smp.pos.x - rx * halfW;
    const leftY = smp.pos.y - ry * halfW;
    const leftZ = smp.pos.z - rz * halfW;

    const rightX = smp.pos.x + rx * halfW;
    const rightY = smp.pos.y + ry * halfW;
    const rightZ = smp.pos.z + rz * halfW;

    roadVerts.push(leftX, leftY, leftZ, rightX, rightY, rightZ);
    const vCoord = i / n;
    roadUvs.push(0, vCoord, 1, vCoord);

    if (i < n) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      roadIndices.push(a, b, c, b, d, c);
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setIndex(roadIndices);
  roadGeo.computeVertexNormals();

  const roadMat = new THREE.MeshPhysicalMaterial({
    color: isGuadalajara ? 0x555b64 : 0x505762,
    bumpMap: textures.roadBump,
    bumpScale: 0.075,
    roughness: 0.52,
    metalness: 0.035,
    clearcoat: 0.38,
    clearcoatRoughness: 0.2,
    side: THREE.DoubleSide,
  });
  whenTextureReady(WORLD_IMAGES.asphaltRoad, { wrap: 'both', anisotropy }, (picture) => {
    picture.repeat.set(3, 72);
    roadMat.map = picture;
    roadMat.bumpMap = picture;
    roadMat.bumpScale = 0.085;
    roadMat.color.setHex(0x555b63);
    roadMat.needsUpdate = true;
  });

  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  worldGroup.add(roadMesh);
  const roadMarkings = new THREE.Mesh(
    roadGeo,
    new THREE.MeshStandardMaterial({
      map: textures.roadAlbedo,
      transparent: true,
      alphaTest: 0.04,
      depthWrite: false,
      roughness: 0.64,
      metalness: 0.01,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      side: THREE.DoubleSide,
    }),
  );
  roadMarkings.renderOrder = 1;
  roadMarkings.receiveShadow = true;
  worldGroup.add(roadMarkings);

  // Solid underside concrete bridge deck following exact banked surface (-0.55m along bankedUp)
  const deckVerts: number[] = [];
  const deckIndices: number[] = [];
  for (let i = 0; i <= n; i++) {
    const smp = samples[i % n];
    const hw = halfW + (isGuadalajara ? 3.5 : 0.55);
    const ux = smp.bankedUp.x * 0.55;
    const uy = smp.bankedUp.y * 0.55;
    const uz = smp.bankedUp.z * 0.55;
    deckVerts.push(
      smp.pos.x - smp.bankedRight.x * hw - ux,
      smp.pos.y - smp.bankedRight.y * hw - uy,
      smp.pos.z - smp.bankedRight.z * hw - uz,
      smp.pos.x + smp.bankedRight.x * hw - ux,
      smp.pos.y + smp.bankedRight.y * hw - uy,
      smp.pos.z + smp.bankedRight.z * hw - uz,
    );
    if (i < n) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      deckIndices.push(a, c, b, b, c, d);
    }
  }
  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckVerts, 3));
  deckGeo.setIndex(deckIndices);
  deckGeo.computeVertexNormals();
  worldGroup.add(
    new THREE.Mesh(
      deckGeo,
      new THREE.MeshStandardMaterial({
        color: isVolcanic ? 0x1f2433 : isGuadalajara ? 0x8b95a5 : 0x64748b,
        roughness: 0.88,
        metalness: 0.08,
        side: THREE.DoubleSide,
      }),
    ),
  );

  // Calzada Olímpica concrete banquetas (sidewalks) locked flush to banked edges!
  if (isGuadalajara) {
    const buildSidewalk = (side: -1 | 1) => {
      const swVerts: number[] = [];
      const swUvs: number[] = [];
      const swIndices: number[] = [];
      const inner = halfW + 0.1;
      const outer = halfW + 3.5;
      for (let i = 0; i <= n; i++) {
        const smp = samples[i % n];
        const liftX = smp.bankedUp.x * 0.24;
        const liftY = smp.bankedUp.y * 0.24;
        const liftZ = smp.bankedUp.z * 0.24;
        swVerts.push(
          smp.pos.x + smp.bankedRight.x * side * inner + liftX,
          smp.pos.y + smp.bankedRight.y * side * inner + liftY,
          smp.pos.z + smp.bankedRight.z * side * inner + liftZ,
          smp.pos.x + smp.bankedRight.x * side * outer + liftX,
          smp.pos.y + smp.bankedRight.y * side * outer + liftY,
          smp.pos.z + smp.bankedRight.z * side * outer + liftZ,
        );
        const v = (i / n) * 84;
        swUvs.push(0, v, 1, v);
        if (i < n) {
          const a = i * 2;
          const b = a + 1;
          const c = a + 2;
          const d = a + 3;
          if (side === 1) swIndices.push(a, b, c, b, d, c);
          else swIndices.push(a, c, b, b, c, d);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(swVerts, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(swUvs, 2));
      g.setIndex(swIndices);
      g.computeVertexNormals();
      const sidewalkMat = new THREE.MeshStandardMaterial({
        color: 0xb5b5b3,
        roughness: 0.91,
        metalness: 0.015,
        side: THREE.DoubleSide,
      });
      whenTextureReady(WORLD_IMAGES.sidewalkConcrete, { wrap: 'both', anisotropy }, (picture) => {
        picture.repeat.set(2, 1);
        sidewalkMat.map = picture;
        sidewalkMat.color.setHex(0xffffff);
        sidewalkMat.needsUpdate = true;
      });
      return new THREE.Mesh(g, sidewalkMat);
    };
    worldGroup.add(buildSidewalk(-1));
    worldGroup.add(buildSidewalk(1));
  }

  // 2. Left/right Burnout metallic guardrails / avenue curb barriers locked strictly to banked surface
  const buildRailRibbon = (side: -1 | 1) => {
    const verts: number[] = [];
    const indices: number[] = [];
    const railH = isGuadalajara ? 0.88 : 1.05;
    const edgeOffset = halfW + 0.18;

    for (let i = 0; i <= n; i++) {
      const smp = samples[i % n];
      const bx = smp.pos.x + smp.bankedRight.x * side * edgeOffset - smp.bankedUp.x * 0.45;
      const by = smp.pos.y + smp.bankedRight.y * side * edgeOffset - smp.bankedUp.y * 0.45;
      const bz = smp.pos.z + smp.bankedRight.z * side * edgeOffset - smp.bankedUp.z * 0.45;

      const tx = bx + smp.bankedUp.x * (railH + 0.45);
      const ty = by + smp.bankedUp.y * (railH + 0.45);
      const tz = bz + smp.bankedUp.z * (railH + 0.45);

      verts.push(bx, by, bz, tx, ty, tz);
      if (i < n) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        if (side === 1) {
          indices.push(a, b, c, b, d, c);
        } else {
          indices.push(a, c, b, b, c, d);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: isVolcanic ? 0xf59e0b : isGuadalajara ? 0xcbd5e1 : 0xe2e8f0,
      roughness: isGuadalajara ? 0.58 : 0.34,
      metalness: isGuadalajara ? 0.32 : 0.68,
      side: THREE.DoubleSide,
    });
    return new THREE.Mesh(geo, mat);
  };

  worldGroup.add(buildRailRibbon(-1));
  worldGroup.add(buildRailRibbon(1));

  // Support viaduct piers under elevated segments (InstancedMesh)
  const pierGeo = new THREE.CylinderGeometry(1.15, 1.45, 22, 10);
  const pierMat = new THREE.MeshStandardMaterial({
    color: isVolcanic ? 0x2a2f3d : 0x94a3b8,
    roughness: 0.85,
    metalness: 0.08,
  });
  const pierPositions: THREE.Vector3[] = [];
  for (let i = 0; i < n; i += 10) {
    const smp = samples[i];
    if (smp.pos.y > 0.8) {
      pierPositions.push(new THREE.Vector3(smp.pos.x, smp.pos.y - 11.4, smp.pos.z));
    }
  }
  if (pierPositions.length > 0) {
    const piers = new THREE.InstancedMesh(pierGeo, pierMat, pierPositions.length);
    const dummy = new THREE.Object3D();
    pierPositions.forEach((p, idx) => {
      dummy.position.copy(p);
      dummy.updateMatrix();
      piers.setMatrixAt(idx, dummy.matrix);
    });
    piers.computeBoundingSphere();
    worldGroup.add(piers);
  }

  // 3. Tall Iconic Start/Finish Gantry Arch (framed cleanly in initial spawn view!)
  const startSample = sampleTrackAt(track, 30);
  const gantry = new THREE.Group();
  gantry.position.set(startSample.pos.x, startSample.pos.y, startSample.pos.z);
  gantry.rotation.y = Math.atan2(startSample.tangent.x, startSample.tangent.z);

  const pillarMat = new THREE.MeshStandardMaterial({
    color: isVolcanic ? 0x29313a : isGuadalajara ? 0x303841 : 0x3a4148,
    roughness: 0.62,
    metalness: 0.56,
  });
  const pillarGeo = new THREE.BoxGeometry(1.25, 11.5, 1.4);
  for (const side of [-1, 1]) {
    const p = new THREE.Mesh(pillarGeo, pillarMat);
    p.position.set(side * (halfW + 1.3), 5.75, 0);
    p.castShadow = true;
    gantry.add(p);
  }
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(track.roadWidth + 3.6, 2.8, 0.85),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.gantryBannerMap,
      roughness: 0.72,
      metalness: 0.08,
    }),
  );
  banner.position.set(0, 9.8, 0);
  gantry.add(banner);

  for (let i = -1; i <= 1; i++) {
    const pod = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 10, 10),
      new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: 0x22c55e,
        emissiveIntensity: 1.6,
        roughness: 0.2,
      }),
    );
    pod.position.set(i * 2.4, 8.1, -0.46);
    gantry.add(pod);
  }
  worldGroup.add(gantry);

  // 4. Boost Pads embedded slightly above road (+0.06m, zero Z-fighting)
  const padGeo = new THREE.PlaneGeometry(4.6, 12.0);
  padGeo.rotateX(-Math.PI * 0.5);
  const padMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.boostPadMap,
    emissive: isVolcanic ? 0xf59e0b : 0x0ea5e9,
    emissiveMap: textures.boostPadMap,
    emissiveIntensity: 1.15,
    roughness: 0.28,
    metalness: 0.2,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const padBasis = new THREE.Matrix4();
  const padX = new THREE.Vector3();
  const padY = new THREE.Vector3();
  const padZ = new THREE.Vector3();

  for (const pad of track.boostPads) {
    const w = trackToWorld(track, pad.s, pad.lateralOffset, 0.06);
    const mesh = new THREE.Mesh(padGeo, padMat);
    mesh.position.set(w.pos.x, w.pos.y, w.pos.z);
    padX.set(-w.sample.bankedRight.x, -w.sample.bankedRight.y, -w.sample.bankedRight.z);
    padY.set(w.sample.bankedUp.x, w.sample.bankedUp.y, w.sample.bankedUp.z);
    padZ.set(w.sample.tangent.x, w.sample.tangent.y, w.sample.tangent.z);
    padBasis.makeBasis(padX, padY, padZ);
    mesh.quaternion.setFromRotationMatrix(padBasis);
    worldGroup.add(mesh);
  }

  // 5. Mario Kart Prismatic Rainbow Crystal Item Boxes (faceted shell + crystal edge cage + golden core)
  const boxGeo = new THREE.OctahedronGeometry(1.18, 0);
  const boxEdgeGeo = new THREE.EdgesGeometry(boxGeo);
  const boxEdgeMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.92,
  });
  const boxMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    emissive: 0xa855f7,
    emissiveIntensity: 0.62,
    roughness: 0.08,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    transparent: true,
    opacity: 0.84,
  });
  const coreGeo = new THREE.IcosahedronGeometry(0.56, 0);
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfacc15,
    emissiveIntensity: 1.65,
    roughness: 0.15,
    metalness: 0.45,
  });
  const haloGeo = new THREE.RingGeometry(0.95, 1.32, 16);
  haloGeo.rotateX(-Math.PI * 0.5);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
  });

  const itemBoxMeshes: THREE.Mesh[] = [];
  for (const sp of track.itemBoxSpawns) {
    const w = trackToWorld(track, sp.s, sp.lateralOffset, 1.65);
    const mesh = new THREE.Mesh(boxGeo, boxMat.clone());
    mesh.position.set(w.pos.x, w.pos.y, w.pos.z);
    mesh.userData.baseY = w.pos.y;
    const edgeWire = new THREE.LineSegments(boxEdgeGeo, boxEdgeMat);
    const core = new THREE.Mesh(coreGeo, coreMat);
    mesh.add(edgeWire, core);

    // Subtle ground crystal reflection ring on the banked asphalt
    const groundW = trackToWorld(track, sp.s, sp.lateralOffset, 0.08);
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.position.set(groundW.pos.x, groundW.pos.y, groundW.pos.z);
    padX.set(-groundW.sample.bankedRight.x, -groundW.sample.bankedRight.y, -groundW.sample.bankedRight.z);
    padY.set(groundW.sample.bankedUp.x, groundW.sample.bankedUp.y, groundW.sample.bankedUp.z);
    padZ.set(groundW.sample.tangent.x, groundW.sample.tangent.y, groundW.sample.tangent.z);
    padBasis.makeBasis(padX, padY, padZ);
    halo.quaternion.setFromRotationMatrix(padBasis);
    worldGroup.add(halo);

    worldGroup.add(mesh);
    itemBoxMeshes.push(mesh);
  }

  // Clearance helper so no building, rock, or tree ever intrudes onto any loop of the road
  const isClearOfTrack = (px: number, pz: number, minDist: number): boolean => {
    const minSq = minDist * minDist;
    for (let k = 0; k < n; k += 4) {
      const sp = samples[k].pos;
      const dx = px - sp.x;
      const dz = pz - sp.z;
      if (dx * dx + dz * dz < minSq) return false;
    }
    return true;
  };

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  const billboards = placeBillboards(track);
  whenTextureReady(WORLD_IMAGES.billboard, { anisotropy }, (picture) => {
    worldGroup.add(createBillboards(billboards, picture, isVolcanic ? 0.7 : 0.18));
  });

  if (isGuadalajara) {
    // =========================================================================
    // CALZADA OLÍMPICA · GUADALAJARA, JALISCO, MÉXICO — RECOGNIZABLE LANDMARKS
    // =========================================================================
    // Urban Guadalajara terrain ground plane (warm Jalisco park grass & urban concrete base)
    const turfMat = new THREE.MeshLambertMaterial({
      color: 0x5c7c48, // Urban park turf of Unidad Deportiva Revolución & Olímpica
    });
    whenTextureReady(WORLD_IMAGES.grass, { wrap: 'both', anisotropy }, (picture) => {
      turfMat.map = picture;
      turfMat.color.setHex(0x7d9678);
      turfMat.needsUpdate = true;
    });
    const embankment = createRoadsideTerrain(track, turfMat, GRASS_EMBANKMENT);
    worldGroup.add(
      embankment.mesh,
      createGroundAround(embankment, turfMat, PARK_LEVEL, GRASS_EMBANKMENT.tileSize),
    );

    // 1. ESTADIO TECNOLÓGICO / ESTADIO OLÍMPICO UdeG (right alongside start straight!)
    const stadium = new THREE.Group();
    stadium.position.set(58, -0.7, -85);
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x4e5761, roughness: 0.92, metalness: 0.03 });
    whenTextureReady(WORLD_IMAGES.concreteFacade, { wrap: 'both', anisotropy }, (picture) => {
      const concreteMap = picture.clone();
      concreteMap.repeat.set(1, 1);
      concreteMap.needsUpdate = true;
      concreteMat.map = concreteMap;
      concreteMat.color.setHex(0xffffff);
      concreteMat.needsUpdate = true;
    });
    const seatingMat = new THREE.MeshStandardMaterial({ color: 0x3b3033, roughness: 0.88 });
    const roofTrimMat = new THREE.MeshStandardMaterial({ color: 0x1c242d, roughness: 0.72, metalness: 0.5 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x414b56, roughness: 0.55, metalness: 0.66 });
    const floodLightMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xfef3c7,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });

    const outerBowlGeo = new THREE.CylinderGeometry(36, 31, 14, 24, 1, true);
    const bowlUv = outerBowlGeo.attributes.uv;
    for (let i = 0; i < bowlUv.count; i++) bowlUv.setX(i, bowlUv.getX(i) * 8); // facade picture, 8 times around
    const outerBowl = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(outerBowlGeo, concreteMat);
    outerBowl.position.y = 7;
    concreteMat.side = THREE.DoubleSide;
    whenTextureReady(WORLD_IMAGES.stadiumFacade, { wrap: 'horizontal', anisotropy }, (picture) => {
      outerBowl.material = new THREE.MeshStandardMaterial({
        color: 0x888b90,
        map: picture,
        roughness: 0.85,
        side: THREE.DoubleSide,
      });
    });
    stadium.add(outerBowl);

    const upperRim = new THREE.Mesh(new THREE.TorusGeometry(35.5, 2.2, 8, 28), roofTrimMat);
    upperRim.rotation.x = Math.PI * 0.5;
    upperRim.position.y = 14.2;
    stadium.add(upperRim);

    const innerTier = new THREE.Mesh(new THREE.CylinderGeometry(31, 24, 9, 24, 1, true), seatingMat);
    innerTier.position.y = 6;
    innerTier.material.side = THREE.DoubleSide;
    stadium.add(innerTier);

    const pitch = new THREE.Mesh(
      new THREE.CircleGeometry(24, 24),
      new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.88 }),
    );
    pitch.rotation.x = -Math.PI * 0.5;
    pitch.position.y = 0.6;
    stadium.add(pitch);

    // 4 Iconic Stadium Floodlight Towers framing the Guadalajara skyline
    for (const [tx, tz] of [
      [-28, -24],
      [28, -24],
      [-28, 24],
      [28, 24],
    ]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.0, 29, 8), steelMat);
      pole.position.set(tx, 14.5, tz);
      stadium.add(pole);
      const bank = new THREE.Mesh(new THREE.BoxGeometry(6.5, 2.8, 1.4), floodLightMat);
      bank.position.set(tx, 29.2, tz);
      bank.lookAt(58, 10, -85);
      stadium.add(bank);
    }
    worldGroup.add(stadium);

    // 2. CAMPUS CUCEI UdeG & MODERNIST JALISCO TERRACOTTA/CONCRETE PAVILIONS (West flank)
    const brickMat = new THREE.MeshStandardMaterial({ color: 0xb4533c, roughness: 0.85, metalness: 0.04 });
    const concreteFacadeMat = new THREE.MeshStandardMaterial({
      color: 0x8c9096,
      roughness: 0.84,
      metalness: 0.08,
    });
    whenTextureReady(WORLD_IMAGES.concreteFacade, { wrap: 'both', anisotropy }, (picture) => {
      picture.repeat.set(2, 1.5);
      concreteFacadeMat.map = picture;
      concreteFacadeMat.color.setHex(0xffffff);
      concreteFacadeMat.needsUpdate = true;
    });
    const glassBandMat = new THREE.MeshPhysicalMaterial({
      color: 0x27313e,
      roughness: 0.22,
      metalness: 0.48,
      clearcoat: 0.72,
    });
    const cuceiBuildings: Array<{ x: number; z: number; w: number; h: number; d: number; ry: number; brick: boolean }> = [
      { x: -42, z: -25, w: 22, h: 13, d: 34, ry: 0.04, brick: true },
      { x: -45, z: -95, w: 24, h: 17, d: 30, ry: -0.02, brick: false },
      { x: -48, z: -165, w: 26, h: 12, d: 28, ry: 0.12, brick: true },
      { x: -42, z: 65, w: 20, h: 14, d: 26, ry: -0.05, brick: false },
      { x: 112, z: 75, w: 28, h: 15, d: 24, ry: 0.22, brick: true },
      { x: 120, z: -175, w: 30, h: 19, d: 22, ry: -0.15, brick: false },
    ];
    for (const b of cuceiBuildings) {
      if (!isClearOfTrack(b.x, b.z, halfW + Math.max(b.w, b.d) * 0.52 + 4)) continue;
      const bGroup = new THREE.Group();
      bGroup.position.set(b.x, -0.75, b.z);
      bGroup.rotation.y = b.ry;

      const core = new THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(
        createFacadeBox(b.w, b.h, b.d, 12),
        b.brick ? brickMat : concreteFacadeMat,
      );
      core.position.y = b.h * 0.5;
      bGroup.add(core);
      const floorBands = new THREE.Group();
      bGroup.add(floorBands);
      if (b.brick) {
        // The facade picture already has its own windows and slabs, so it replaces the drawn ones
        whenTextureReady(WORLD_IMAGES.campusFacade, { wrap: 'horizontal', anisotropy }, (picture) => {
          const wall = new THREE.MeshStandardMaterial({ color: 0xc4c4c4, map: picture, roughness: 0.85 });
          core.material = [wall, wall, concreteMat, concreteMat, wall, wall];
          floorBands.visible = false;
        });
      }

      // Horizontal modernist window bands + concrete sun-breakers (parasoles típicos de CUCEI)
      const floors = Math.max(2, Math.floor(b.h / 4.2));
      for (let fl = 0; fl < floors; fl++) {
        const wy = 2.6 + fl * 3.8;
        const winBand = new THREE.Mesh(
          new THREE.BoxGeometry(b.w + 0.35, 1.35, b.d + 0.35),
          glassBandMat,
        );
        winBand.position.y = wy;
        floorBands.add(winBand);

        const slab = new THREE.Mesh(
          new THREE.BoxGeometry(b.w + 1.1, 0.35, b.d + 1.1),
          concreteMat,
        );
        slab.position.y = wy + 0.95;
        floorBands.add(slab);
      }
      worldGroup.add(bGroup);
    }

    // 3. VELÓDROMO / COMPLEJO CODE JALISCO (Curved Metallic Arch Pavilion)
    const velodrome = new THREE.Group();
    velodrome.position.set(162, -0.75, -135);
    velodrome.rotation.y = 0.4;
    const domeShell = new THREE.Mesh(
      new THREE.CylinderGeometry(24, 24, 44, 16, 1, false, 0, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.32, metalness: 0.65 }),
    );
    domeShell.rotation.z = Math.PI * 0.5;
    domeShell.scale.set(0.62, 1, 1);
    domeShell.position.y = 3.5;
    velodrome.add(domeShell);
    const domeBase = new THREE.Mesh(new THREE.BoxGeometry(45, 5, 48), concreteMat);
    domeBase.position.y = 2.5;
    velodrome.add(domeBase);
    worldGroup.add(velodrome);

    // 4. VIADUCTO LÍNEA 3 · MI TREN GUADALAJARA crossing OVER the northern curve!
    const crossSample = sampleTrackAt(track, track.totalLength * 0.16);
    const viaduct = new THREE.Group();
    viaduct.position.set(crossSample.pos.x, crossSample.pos.y, crossSample.pos.z);
    // Cross roughly perpendicular to Calzada Olímpica like Av. Revolución / Blvd. Marcelino
    viaduct.rotation.y = Math.atan2(crossSample.tangent.x, crossSample.tangent.z) + Math.PI * 0.48;

    const viaductDeck = new THREE.Mesh(
      new THREE.BoxGeometry(11.5, 2.2, 155),
      new THREE.MeshStandardMaterial({ color: 0x58616b, roughness: 0.9, metalness: 0.08 }),
    );
    viaductDeck.position.y = 13.5;
    viaduct.add(viaductDeck);

    // Signature Mi Tren cobalt blue accent rail along the viaduct parapet
    for (const side of [-1, 1]) {
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 1.35, 155),
        new THREE.MeshStandardMaterial({ color: 0x174556, roughness: 0.62, metalness: 0.28 }),
      );
      stripe.position.set(side * 5.8, 14.8, 0);
      viaduct.add(stripe);
    }

    // Heavy cylindrical concrete viaduct columns standing cleanly outside the boulevard
    for (const zOff of [-58, -28, 28, 58]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.0, 14, 12), concreteMat);
      col.position.set(0, 6.5, zOff);
      viaduct.add(col);
    }

    // Sleek Guadalajara Línea 3 light-rail train silhouette atop the viaduct!
    const trainBody = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 3.4, 36),
      new THREE.MeshPhysicalMaterial({ color: 0x9ca7af, roughness: 0.42, metalness: 0.18, clearcoat: 0.48 }),
    );
    trainBody.position.set(-2.2, 16.4, -6);
    viaduct.add(trainBody);
    const trainStripe = new THREE.Mesh(
      new THREE.BoxGeometry(3.52, 0.95, 36.1),
      new THREE.MeshStandardMaterial({ color: 0x123f55, roughness: 0.52, metalness: 0.12 }),
    );
    trainStripe.position.set(-2.2, 15.6, -6);
    viaduct.add(trainStripe);
    worldGroup.add(viaduct);

    // 5. ALUMBRADO PÚBLICO TAPATÍO (Boulevard Streetlamps along sidewalks via InstancedMesh)
    const lampSpots: Array<{ x: number; y: number; z: number; yaw: number; side: number }> = [];
    for (let i = 0; i < n; i += 9) {
      const smp = samples[i];
      const yaw = Math.atan2(smp.tangent.x, smp.tangent.z);
      for (const side of [-1, 1]) {
        const dist = halfW + 2.3;
        lampSpots.push({
          x: smp.pos.x + smp.right.x * side * dist,
          y: smp.pos.y,
          z: smp.pos.z + smp.right.z * side * dist,
          yaw,
          side,
        });
      }
    }
    const lampPoleInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.14, 0.2, 8.2, 6),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.72 }),
      lampSpots.length,
    );
    const lampHeadInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.6, 0.26, 0.48),
      new THREE.MeshStandardMaterial({
        color: 0xfffbeb,
        emissive: 0xfde68a,
        emissiveIntensity: 1.1,
        roughness: 0.2,
      }),
      lampSpots.length,
    );
    lampSpots.forEach((l, idx) => {
      dummy.position.set(l.x, l.y + 4.1, l.z);
      dummy.rotation.set(0, l.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lampPoleInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(l.x - Math.cos(l.yaw) * l.side * 0.7, l.y + 8.15, l.z + Math.sin(l.yaw) * l.side * 0.7);
      dummy.updateMatrix();
      lampHeadInst.setMatrixAt(idx, dummy.matrix);
    });
    lampPoleInst.computeBoundingSphere();
    lampHeadInst.computeBoundingSphere();
    worldGroup.add(lampPoleInst, lampHeadInst);

    // 6. JACARANDAS MORADAS & FRESNOS VERDES lining Calzada Olímpica!
    const validTrees: Array<{ x: number; y: number; z: number; s: number; ry: number; isJacaranda: boolean; shade: number }> = [];
    for (let i = 0; i < 150; i++) {
      const sampleIndex = (i * 2) % n;
      const smp = samples[sampleIndex];
      const side = i % 2 === 0 ? -1 : 1;
      const dist = halfW + 6.8 + ((i * 11) % 18);
      const px = smp.pos.x + smp.right.x * side * dist;
      const pz = smp.pos.z + smp.right.z * side * dist;
      if (!isClearOfTrack(px, pz, halfW + 5.0) || hidesBillboard(px, pz, billboards)) continue;
      validTrees.push({
        x: px,
        y: embankment.heightAt(sampleIndex, side, dist),
        z: pz,
        s: 0.85 + ((i * 17) % 32) / 100,
        ry: i * 1.3,
        isJacaranda: i % 3 === 0, // ~33% blooming Guadalajara purple jacarandas!
        shade: 0.88 + ((i * 9) % 24) / 100,
      });
    }

    if (validTrees.length > 0) {
      const trunkInst = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.3, 0.5, 5.2, 7),
        new THREE.MeshStandardMaterial({ color: 0x40312b, roughness: 0.94 }),
        validTrees.length,
      );
      const canopyMain = new THREE.InstancedMesh(
        new THREE.DodecahedronGeometry(3.4, 1),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94 }),
        validTrees.length,
      );
      const canopyTop = new THREE.InstancedMesh(
        new THREE.DodecahedronGeometry(2.3, 1),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96 }),
        validTrees.length,
      );

      validTrees.forEach((t, idx) => {
        dummy.position.set(t.x, t.y + 2.5 * t.s, t.z);
        dummy.rotation.set(0, t.ry, 0);
        dummy.scale.set(t.s, t.s, t.s);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(t.x, t.y + 6.2 * t.s, t.z);
        dummy.scale.set(t.s * 1.15, t.s * 0.85, t.s * 1.15);
        dummy.updateMatrix();
        canopyMain.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(t.x + 0.6 * t.s, t.y + 8.1 * t.s, t.z - 0.4 * t.s);
        dummy.scale.set(t.s * 0.95, t.s * 0.78, t.s * 0.95);
        dummy.updateMatrix();
        canopyTop.setMatrixAt(idx, dummy.matrix);

        const baseHex = t.isJacaranda ? 0x33273e : 0x24342d;
        const topHex = t.isJacaranda ? 0x43334c : 0x304038;
        tint.setHex(baseHex).multiplyScalar(t.shade);
        canopyMain.setColorAt(idx, tint);
        tint.setHex(topHex).multiplyScalar(t.shade);
        canopyTop.setColorAt(idx, tint);
      });

      trunkInst.computeBoundingSphere();
      canopyMain.computeBoundingSphere();
      canopyTop.computeBoundingSphere();
      worldGroup.add(trunkInst, canopyMain, canopyTop);
    }

    // 7. Distant Cerro del Cuatro / Barranca silhouette hills framing the Guadalajara horizon
    const hillGeo = new THREE.ConeGeometry(95, 42, 7);
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x6b8473, roughness: 0.95 });
    for (const [hx, hz, s] of [
      [-320, -420, 1.4],
      [90, -490, 1.7],
      [440, -320, 1.3],
      [480, 160, 1.5],
      [-280, 390, 1.6],
    ]) {
      const hill = new THREE.Mesh(hillGeo, hillMat);
      hill.position.set(hx, 18 * s - 4, hz);
      hill.scale.set(s * 1.6, s, s * 1.3);
      basicBackdrop.add(hill);
    }

    return {
      worldGroup,
      itemBoxMeshes,
      basicBackdrop,
      seaMaterial: null,
      skyColor: 0x6cb8ec,
      fogColor: 0xb7dcf5,
    };
  }

  // 6. Extended Natural Environment Terrain (Coastal Ocean OR Volcanic Basin)
  let beach: RoadsideTerrain | null = null;
  let seaMaterial: THREE.MeshLambertMaterial | null = null;
  if (isVolcanic) {
    const basinMat = new THREE.MeshStandardMaterial({ color: 0x17141f, roughness: 0.88, metalness: 0.1 });
    worldGroup.add(createGroundPlane(basinMat, SEA_LEVEL, 42));
  } else {
    const waterMat = new THREE.MeshLambertMaterial({ color: 0x0b6380 });
    whenTextureReady(WORLD_IMAGES.water, { wrap: 'both', anisotropy }, (picture) => {
      waterMat.map = picture;
      waterMat.color.setHex(0x8fa5ad);
      waterMat.needsUpdate = true;
    });
    seaMaterial = waterMat;
    worldGroup.add(createGroundPlane(waterMat, SEA_LEVEL, 42));

    const sandMat = new THREE.MeshLambertMaterial({ color: 0xd9b98a });
    whenTextureReady(WORLD_IMAGES.sand, { wrap: 'both', anisotropy }, (picture) => {
      sandMat.map = picture;
      sandMat.color.setHex(0xaea494);
      sandMat.needsUpdate = true;
    });
    beach = createRoadsideTerrain(track, sandMat, SAND_BEACH);
    worldGroup.add(beach.mesh);
  }

  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: isVolcanic ? 0x3b2d38 : 0xb88b5a,
    roughness: 0.88,
    metalness: 0.05,
  });

  const validRocks: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; shade: number }> = [];
  for (let i = 0; i < 160; i++) {
    const smp = samples[(i * 2) % n];
    const side = i % 2 === 0 ? 1 : -1;
    const dist = halfW + 26 + ((i * 29) % 58);
    const px = smp.pos.x + smp.right.x * side * dist;
    const pz = smp.pos.z + smp.right.z * side * dist;
    const scaleW = 7 + ((i * 11) % 14);
    const scaleH = 9 + ((i * 17) % 24);
    if (!isClearOfTrack(px, pz, halfW + scaleW + 7) || hidesBillboard(px, pz, billboards)) continue;
    validRocks.push({
      x: px,
      y: -10.5 + scaleH * 0.58,
      z: pz,
      sx: scaleW,
      sy: scaleH,
      sz: scaleW * 0.88,
      ry: i * 0.7,
      shade: 0.84 + ((i * 7) % 30) / 100,
    });
  }

  if (validRocks.length > 0) {
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, validRocks.length);
    validRocks.forEach((r, idx) => {
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(0, r.ry, 0);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      rockInst.setMatrixAt(idx, dummy.matrix);
      tint.setHex(isVolcanic ? 0x453240 : 0xc29869).multiplyScalar(r.shade);
      rockInst.setColorAt(idx, tint);
    });
    rockInst.computeBoundingSphere();
    worldGroup.add(rockInst);
  }

  const validTrees: Array<{ x: number; y: number; z: number; s: number; ry: number; lean: number; shade: number }> = [];
  for (let i = 0; i < 110; i++) {
    const sampleIndex = (i * 3) % n;
    const smp = samples[sampleIndex];
    const side = i % 2 === 0 ? -1 : 1;
    const dist = halfW + 9 + ((i * 13) % 14);
    const px = smp.pos.x + smp.right.x * side * dist;
    const pz = smp.pos.z + smp.right.z * side * dist;
    if (!isClearOfTrack(px, pz, halfW + 5.5) || hidesBillboard(px, pz, billboards)) continue;
    // On the coast trees only grow where there is sand above the sea
    const groundY = beach ? beach.heightAt(sampleIndex, side, dist) : Math.max(-10, smp.pos.y - 1.4);
    if (beach && groundY < SEA_LEVEL + 2.5) continue;
    validTrees.push({
      x: px,
      y: groundY,
      z: pz,
      s: 0.85 + ((i * 19) % 30) / 100,
      ry: i * 1.1,
      lean: side * 0.05,
      shade: 0.86 + ((i * 11) % 26) / 100,
    });
  }

  if (validTrees.length > 0) {
    const trunkInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.28, 0.52, 7.5, 7),
      new THREE.MeshStandardMaterial({ color: isVolcanic ? 0x334155 : 0x6d4224, roughness: 0.88 }),
      validTrees.length,
    );
    const lowerCrownInst = new THREE.InstancedMesh(
      new THREE.ConeGeometry(3.2, 4.0, 7),
      new THREE.MeshStandardMaterial({
        color: isVolcanic ? 0xf97316 : 0x15803d,
        emissive: isVolcanic ? 0xea580c : 0x000000,
        emissiveIntensity: isVolcanic ? 0.55 : 0,
        roughness: 0.75,
      }),
      validTrees.length,
    );
    const upperCrownInst = new THREE.InstancedMesh(
      new THREE.ConeGeometry(2.1, 3.2, 7),
      new THREE.MeshStandardMaterial({
        color: isVolcanic ? 0xfbbf24 : 0x22c55e,
        emissive: isVolcanic ? 0xf59e0b : 0x000000,
        emissiveIntensity: isVolcanic ? 0.75 : 0,
        roughness: 0.7,
      }),
      validTrees.length,
    );

    validTrees.forEach((t, idx) => {
      dummy.position.set(t.x, t.y + 3.6 * t.s, t.z);
      dummy.rotation.set(0, t.ry, t.lean);
      dummy.scale.set(t.s, t.s, t.s);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(t.x, t.y + 7.2 * t.s, t.z);
      dummy.scale.set(t.s * (isVolcanic ? 0.45 : 1.05), t.s * (isVolcanic ? 0.5 : 1), t.s * (isVolcanic ? 0.45 : 1.05));
      dummy.updateMatrix();
      lowerCrownInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(t.x, t.y + 9.4 * t.s, t.z);
      dummy.scale.set(t.s * (isVolcanic ? 0.35 : 0.95), t.s * (isVolcanic ? 0.4 : 0.95), t.s * (isVolcanic ? 0.35 : 0.95));
      dummy.updateMatrix();
      upperCrownInst.setMatrixAt(idx, dummy.matrix);

      tint.setHex(isVolcanic ? 0xf97316 : 0x15803d).multiplyScalar(t.shade);
      lowerCrownInst.setColorAt(idx, tint);
      tint.setHex(isVolcanic ? 0xfbbf24 : 0x16a34a).multiplyScalar(t.shade);
      upperCrownInst.setColorAt(idx, tint);
    });

    trunkInst.computeBoundingSphere();
    lowerCrownInst.computeBoundingSphere();
    upperCrownInst.computeBoundingSphere();
    worldGroup.add(trunkInst, lowerCrownInst, upperCrownInst);
  }

  const skyColor = isVolcanic ? 0x161224 : 0x5db7f0;
  const fogColor = isVolcanic ? 0x1e1830 : 0x8ccdf7;

  return {
    worldGroup,
    itemBoxMeshes,
    basicBackdrop,
    seaMaterial,
    skyColor,
    fogColor,
  };
}

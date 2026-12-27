import * as THREE from 'three';
import { TrackId } from './types';

export interface TrackTextureBundle {
  roadAlbedo: THREE.CanvasTexture;
  roadBump: THREE.CanvasTexture;
  boostPadMap: THREE.CanvasTexture;
  gantryBannerMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
}

export function createTrackTextures(
  trackId: TrackId,
  maxAnisotropy: number,
): TrackTextureBundle {
  const isVolcanic = trackId === 'volcanic-overpass';
  const isGuadalajara = trackId === 'calzada-olimpica';

  // 1. Road Albedo Texture
  const roadCanvas = document.createElement('canvas');
  roadCanvas.width = 512;
  roadCanvas.height = 512;
  const ctx = roadCanvas.getContext('2d')!;

  ctx.fillStyle = isVolcanic ? '#20242f' : isGuadalajara ? '#252a33' : '#2a303b';
  ctx.fillRect(0, 0, 512, 512);

  // Fine weathered asphalt aggregate texture
  for (let i = 0; i < 6400; i++) {
    const x = (i * 73) % 512;
    const y = (i * 197 + Math.floor(i / 7) * 13) % 512;
    const lum = isVolcanic ? 24 + (i % 22) : 30 + (i % 26);
    ctx.fillStyle = `rgb(${lum},${lum + 2},${lum + 6})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle dark rubber tire wear grooves along the 4 lanes
  ctx.fillStyle = 'rgba(8, 12, 18, 0.28)';
  ctx.fillRect(62, 0, 54, 512);
  ctx.fillRect(166, 0, 54, 512);
  ctx.fillRect(292, 0, 54, 512);
  ctx.fillRect(396, 0, 54, 512);

  if (isGuadalajara) {
    // Authentic Calzada Olímpica Mexican boulevard curbs (vivid traffic yellow + concrete)
    const stripeCount = 8;
    const stripeH = 512 / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#facc15' : '#cbd5e1';
      ctx.fillRect(0, i * stripeH, 24, stripeH);
      ctx.fillRect(488, i * stripeH, 24, stripeH);
    }

    // Crisp outer white boulevard shoulder lines
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(28, 0, 6, 512);
    ctx.fillRect(478, 0, 6, 512);

    // Double-yellow Mexican avenue median lines + reflective cat's-eyes (vialetas)
    ctx.fillStyle = '#facc15';
    ctx.fillRect(246, 0, 7, 512);
    ctx.fillRect(259, 0, 7, 512);
    ctx.fillStyle = '#fef08a';
    for (let y = 24; y < 512; y += 128) {
      ctx.fillRect(253, y, 6, 12);
    }

    // Crisp white dashed lane dividers for 4-lane boulevard feel
    ctx.fillStyle = '#f1f5f9';
    for (let y = 18; y < 512; y += 84) {
      ctx.fillRect(138, y, 6, 40);
      ctx.fillRect(368, y, 6, 40);
    }
  } else {
    // Racing circuit curbs
    const stripeCount = 8;
    const stripeH = 512 / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      const colorA = isVolcanic ? '#f59e0b' : '#ef4444';
      const colorB = isVolcanic ? '#1e293b' : '#f8fafc';
      ctx.fillStyle = i % 2 === 0 ? colorA : colorB;
      ctx.fillRect(0, i * stripeH, 28, stripeH);
      ctx.fillRect(484, i * stripeH, 28, stripeH);
    }

    ctx.fillStyle = isVolcanic ? '#fbbf24' : '#e2e8f0';
    ctx.fillRect(32, 0, 5, 512);
    ctx.fillRect(475, 0, 5, 512);

    ctx.fillStyle = isVolcanic ? '#f97316' : '#facc15';
    for (let y = 16; y < 512; y += 64) {
      ctx.fillRect(251, y, 10, 34);
    }
  }

  const roadAlbedo = new THREE.CanvasTexture(roadCanvas);
  roadAlbedo.colorSpace = THREE.SRGBColorSpace;
  roadAlbedo.wrapS = THREE.RepeatWrapping;
  roadAlbedo.wrapT = THREE.RepeatWrapping;
  roadAlbedo.repeat.set(1, 60);
  roadAlbedo.anisotropy = maxAnisotropy;

  // 2. Grayscale Asphalt Bump Map
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const x = (i * 53) % 256;
    const y = (i * 113 + Math.floor(i / 5) * 19) % 256;
    const v = 90 + (i % 75);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(x, y, 2, 2);
  }
  const roadBump = new THREE.CanvasTexture(bumpCanvas);
  roadBump.wrapS = THREE.RepeatWrapping;
  roadBump.wrapT = THREE.RepeatWrapping;
  roadBump.repeat.set(2, 120);
  roadBump.anisotropy = maxAnisotropy;

  // 3. Boost Pad Glowing Chevron Texture
  const padCanvas = document.createElement('canvas');
  padCanvas.width = 256;
  padCanvas.height = 512;
  const pCtx = padCanvas.getContext('2d')!;
  pCtx.fillStyle = '#091526';
  pCtx.fillRect(0, 0, 256, 512);

  const grad = pCtx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#f59e0b');
  grad.addColorStop(0.5, '#06b6d4');
  grad.addColorStop(1, '#38bdf8');

  pCtx.strokeStyle = grad;
  pCtx.lineWidth = 26;
  pCtx.lineCap = 'round';
  pCtx.lineJoin = 'round';
  for (let y = 70; y < 512; y += 110) {
    pCtx.beginPath();
    pCtx.moveTo(36, y + 48);
    pCtx.lineTo(128, y - 16);
    pCtx.lineTo(220, y + 48);
    pCtx.stroke();
  }
  const boostPadMap = new THREE.CanvasTexture(padCanvas);
  boostPadMap.colorSpace = THREE.SRGBColorSpace;
  boostPadMap.anisotropy = maxAnisotropy;

  // 4. Start/Finish Gantry Banner (Mexican Vialidad Green Sign for Calzada Olímpica GDL!)
  const banCanvas = document.createElement('canvas');
  banCanvas.width = 512;
  banCanvas.height = 128;
  const gCtx = banCanvas.getContext('2d')!;
  gCtx.fillStyle = '#0f172a';
  gCtx.fillRect(0, 0, 512, 128);
  const sq = 32;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 16; c++) {
      gCtx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#111827';
      gCtx.fillRect(c * sq, r * sq, sq, sq);
    }
  }

  if (isGuadalajara) {
    gCtx.fillStyle = '#065f46'; // Authentic Mexican highway/avenue emerald green sign
    gCtx.fillRect(0, 64, 512, 64);
    gCtx.strokeStyle = '#f8fafc';
    gCtx.lineWidth = 4;
    gCtx.strokeRect(4, 67, 504, 58);
    gCtx.fillStyle = '#ffffff';
    gCtx.font = 'bold 26px "Chakra Petch", sans-serif';
    gCtx.textAlign = 'center';
    gCtx.textBaseline = 'middle';
    gCtx.fillText('CALZADA OLÍMPICA · GUADALAJARA', 256, 97);
  } else {
    gCtx.fillStyle = '#0b1120';
    gCtx.fillRect(0, 64, 512, 64);
    gCtx.fillStyle = '#f59e0b';
    gCtx.fillRect(0, 62, 512, 5);
    gCtx.fillStyle = '#fbbf24';
    gCtx.font = 'bold 34px "Chakra Petch", sans-serif';
    gCtx.textAlign = 'center';
    gCtx.textBaseline = 'middle';
    gCtx.fillText('APEX BURNOUT · META', 256, 98);
  }

  const gantryBannerMap = new THREE.CanvasTexture(banCanvas);
  gantryBannerMap.colorSpace = THREE.SRGBColorSpace;
  gantryBannerMap.anisotropy = maxAnisotropy;

  // 5. Soft Radial Contact Shadow Disc
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 128;
  shCanvas.height = 128;
  const sCtx = shCanvas.getContext('2d')!;
  const rad = sCtx.createRadialGradient(64, 64, 12, 64, 64, 62);
  rad.addColorStop(0, 'rgba(0,0,0,0.85)');
  rad.addColorStop(0.58, 'rgba(0,0,0,0.45)');
  rad.addColorStop(1, 'rgba(0,0,0,0)');
  sCtx.fillStyle = rad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shCanvas);

  return {
    roadAlbedo,
    roadBump,
    boostPadMap,
    gantryBannerMap,
    contactShadowMap,
  };
}

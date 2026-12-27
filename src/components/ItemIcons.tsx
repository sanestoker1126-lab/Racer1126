import { useState } from 'react';
import { ITEM_IMAGES } from '../engine/gameAssets';
import { ItemType } from '../engine/types';

export function getItemMeta(item: ItemType): { name: string; hint: string; accent: string } {
  switch (item) {
    case 'homing_shell':
      return { name: 'Misil', hint: 'Buscador Takedown', accent: '#ef4444' };
    case 'scrap_mine':
      return { name: 'Mina Chatarra', hint: 'Trampa trasera', accent: '#f97316' };
    case 'armor_shield':
      return { name: 'Escudo Choque', hint: 'Blindaje + Slam', accent: '#38bdf8' };
    case 'star_overdrive':
      return { name: 'Sobrevoltaje', hint: 'Invulnerable + Nitro', accent: '#facc15' };
    default:
      return { name: 'Sin Ítem', hint: 'Recoge cajas ?', accent: '#64748b' };
  }
}

const preloaded: HTMLImageElement[] = [];

/** Loads the four pictures ahead of time, so the roulette never shows an empty slot while it spins. */
export function preloadItemPictures(): void {
  if (preloaded.length > 0) return;
  for (const url of Object.values(ITEM_IMAGES)) {
    const picture = new Image();
    picture.src = url;
    preloaded.push(picture);
  }
}

/** Picture of a power-up. Shows a dashed slot when there is none, or its initial if the file fails. */
export function ItemIcon({ item, className = 'w-8 h-8' }: { item: ItemType; className?: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = item === 'none' ? null : ITEM_IMAGES[item];

  if (url && url !== failedUrl) {
    return (
      <img
        src={url}
        alt=""
        draggable={false}
        onError={() => setFailedUrl(url)}
        className={`${className} object-contain`}
      />
    );
  }

  const { name, accent } = getItemMeta(item);
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect
        x="4"
        y="4"
        width="16"
        height="16"
        rx="3"
        fill="none"
        stroke={item === 'none' ? '#475569' : accent}
        strokeWidth="1.8"
        strokeDasharray={item === 'none' ? '3 3' : undefined}
      />
      <text
        x="12"
        y="16"
        textAnchor="middle"
        fill={accent}
        fontSize="12"
        fontWeight="700"
        fontFamily="Chakra Petch, sans-serif"
      >
        {item === 'none' ? '?' : name[0]}
      </text>
    </svg>
  );
}

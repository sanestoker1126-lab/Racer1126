import { useState } from 'react';
import { PILOT_PORTRAITS } from '../engine/gameAssets';
import { getPilotSpec, PilotAnimState } from '../engine/pilotAnimationLogic';
import { PilotSpriteAvatar } from './PilotSpriteAvatar';

interface PilotPortraitProps {
  pilotId: string;
  /** What the pilot is doing: the picture leans, lights up, spins or jumps with it. */
  animState?: PilotAnimState;
  className?: string;
}

const POSES: Record<PilotAnimState, string> = {
  idle_drive: '',
  turn_left: '-rotate-10',
  turn_right: 'rotate-10',
  boost_fist: 'scale-115 brightness-125 saturate-150',
  jump_trick: '-translate-y-1',
  item_throw: 'scale-110 rotate-6',
  hit_spin: 'animate-spin',
  victory_cheer: 'animate-bounce brightness-125',
};

/** Portrait of a pilot. If its file cannot be loaded, the drawn pixel-art pilot takes its place. */
export function PilotPortrait({ pilotId, animState = 'idle_drive', className = '' }: PilotPortraitProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const pilot = getPilotSpec(pilotId);
  const url = PILOT_PORTRAITS[pilot.id];

  return (
    <div
      className={`overflow-hidden shrink-0 ${className}`}
      style={{ background: `radial-gradient(circle at 50% 30%, ${pilot.capHex}80, #0b101b 80%)` }}
    >
      {url === failedUrl ? (
        <PilotSpriteAvatar
          pilotId={pilot.id}
          animState={animState}
          size={64}
          className="block w-full h-full"
        />
      ) : (
        <img
          src={url}
          alt={pilot.name}
          draggable={false}
          onError={() => setFailedUrl(url)}
          className={`block w-full h-full object-cover transition duration-150 ${POSES[animState]}`}
        />
      )}
    </div>
  );
}

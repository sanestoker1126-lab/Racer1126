import { useEffect, useState } from 'react';
import { Code2, Play, Sparkles, Trophy } from 'lucide-react';
import { COVER_IMAGE } from '../engine/gameAssets';
import { CareerProfile, formatRaceClock, MedalTier } from '../engine/progression';
import { getTrackList } from '../engine/trackMath';
import { TrackId } from '../engine/types';

interface TitleScreenProps {
  selectedTrack: TrackId;
  career: CareerProfile;
  onSelectTrack: (trackId: TrackId) => void;
  onStartRace: () => void;
  onOpenCodeStudio: () => void;
  onOpenPilotFrames: () => void;
  codeStudioOpen: boolean;
}

function getMedalMeta(medal: MedalTier): { label: string; colorClass: string } | null {
  if (medal === 'gold') return { label: 'ORO', colorClass: 'text-amber-300 border-amber-400/50 bg-amber-500/15' };
  if (medal === 'silver') return { label: 'PLATA', colorClass: 'text-slate-200 border-slate-300/40 bg-slate-400/15' };
  if (medal === 'bronze') return { label: 'BRONCE', colorClass: 'text-orange-300 border-orange-400/40 bg-orange-500/15' };
  return null;
}

export function TitleScreen({
  selectedTrack,
  career,
  onSelectTrack,
  onStartRace,
  onOpenCodeStudio,
  onOpenPilotFrames,
  codeStudioOpen,
}: TitleScreenProps) {
  const tracks = getTrackList();
  const [coverShown, setCoverShown] = useState(true);

  // Title-to-Start handshake: Enter or Space starts immediately unless C# Studio modal is open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (codeStudioOpen) return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onStartRace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onStartRace, codeStudioOpen]);

  return (
    <div className="fixed inset-0 z-20 overflow-y-auto flex flex-col justify-between p-4 sm:p-7 lg:p-9 short:p-3">
      {/* Cover picture. Picking a circuit fades it out, to show that circuit live behind the menu */}
      <div
        className={`fixed inset-0 -z-10 bg-[#0b0d16] pointer-events-none transition-opacity duration-700 ${
          coverShown ? '' : 'opacity-0'
        }`}
        data-testid="title-cover"
      >
        <img
          src={COVER_IMAGE}
          alt=""
          onError={() => setCoverShown(false)}
          className="w-full h-full object-cover object-right portrait:h-[calc(100%-370px)] portrait:object-[80%_50%] portrait:mask-b-from-70%"
        />
      </div>
      <div className="title-shade fixed inset-0 -z-10 pointer-events-none" />

      {/* Compact Menu Lockup: left edge, or bottom on upright phones — leaves the picture clear */}
      <div className="my-auto portrait:mb-0 w-full max-w-[364px] flex flex-col gap-3.5 short:gap-2.5">
        {/* Compact Inline SVG Emblem */}
        <div>
          <svg
            viewBox="0 0 420 96"
            className="w-full max-w-[295px] h-auto"
            role="img"
            aria-label="Apex Burnout Kart — Motor Híbrido C#"
          >
            <polygon points="0,8 18,8 8,36 0,36" fill="#f59e0b" />
            <polygon points="24,8 34,8 24,36 14,36" fill="#38bdf8" />
            <text
              x="44"
              y="32"
              fill="#f8fafc"
              fontFamily="Chakra Petch, sans-serif"
              fontWeight="700"
              fontStyle="italic"
              fontSize="31"
              letterSpacing="1.2"
            >
              APEX BURNOUT
            </text>
            <text
              x="2"
              y="74"
              fill="#f59e0b"
              fontFamily="Chakra Petch, sans-serif"
              fontWeight="700"
              fontStyle="italic"
              fontSize="41"
              letterSpacing="1.6"
            >
              KART ENGINE
            </text>
            <line x1="2" y1="88" x2="225" y2="88" stroke="#38bdf8" strokeWidth="2.5" />
            <text
              x="236"
              y="92"
              fill="#cbd5e1"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="600"
              fontSize="12.5"
            >
              BURNOUT 3 · C#
            </text>
          </svg>

          <p className="mt-1.5 text-xs text-slate-300 leading-snug short:hidden">
            Contramano, Traffic Check, Aftertouch y pilotos animados estilo Mario Bros sobre Calzada Olímpica.
          </p>
        </div>

        {/* Compact Circuit Selector */}
        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] font-semibold tracking-wider text-slate-400">
            CIRCUITO
          </span>
          <div className="flex flex-col gap-1.5">
            {tracks.map((track) => {
              const active = track.id === selectedTrack;
              const rec = career.records[track.id];
              const medal = rec ? getMedalMeta(rec.medal) : null;
              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => {
                    setCoverShown(false);
                    onSelectTrack(track.id);
                  }}
                  className={`text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
                    active
                      ? 'border-amber-400 text-white'
                      : 'border-white/12 text-slate-300 hover:border-white/30'
                  }`}
                  style={{
                    backgroundColor: active
                      ? 'rgba(245, 158, 11, 0.18)'
                      : 'rgba(10, 15, 25, 0.80)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-xs sm:text-sm font-bold leading-tight truncate">
                      {track.name}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {medal && (
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[9px] font-display font-bold tracking-wider ${medal.colorClass}`}
                        >
                          {medal.label}
                        </span>
                      )}
                      {rec?.bestTime !== null && rec?.bestTime !== undefined && (
                        <span className="font-mono-code text-[10px] text-cyan-300 tabular-nums">
                          {formatRaceClock(rec.bestTime)}
                        </span>
                      )}
                      {active && (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                      )}
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-400 leading-tight mt-0.5 truncate short:hidden">
                    {track.subtitle}
                  </div>
                </button>
              );
            })}
          </div>
          {career.totalRaces > 0 && (
            <div className="flex items-center gap-2 text-[10px] font-mono-code text-slate-300/90 pt-0.5">
              <Trophy className="w-3 h-3 text-amber-400 shrink-0" />
              <span>
                {career.totalWins} VICTORIAS · {career.totalTakedowns} DERRIBOS · {career.totalRaces} CARRERAS
              </span>
            </div>
          )}
        </div>

        {/* Compact Primary & Secondary CTAs (<= 3 actions total) */}
        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStartRace();
            }}
            className="flex-1 px-4 py-2.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm tracking-wide flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Iniciar Carrera</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenPilotFrames();
            }}
            className="px-3 py-2.5 rounded-md border border-amber-400/50 hover:border-amber-300 text-amber-200 font-display font-bold text-xs tracking-wide flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            style={{ backgroundColor: 'rgba(10, 15, 25, 0.86)' }}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400 max-[380px]:hidden" />
            <span>Frames</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenCodeStudio();
            }}
            className="px-3 py-2.5 rounded-md border border-white/25 hover:border-cyan-400 text-white font-display font-bold text-xs tracking-wide flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            style={{ backgroundColor: 'rgba(10, 15, 25, 0.86)' }}
          >
            <Code2 className="w-3.5 h-3.5 text-cyan-400 max-[380px]:hidden" />
            <span>Motor C#</span>
          </button>
        </div>
      </div>

      {/* Bottom Safe Margin: Compact single control hint line (touch screens have the gamepad instead) */}
      <div className="text-[11px] text-slate-300/85 tracking-wide pointer-coarse:hidden">
        WASD / Joystick · Espacio Derrape · Shift Boost x4 · E Poder · C Cámara · V Otros Autos · B Retrovisor · P Pausa/C#
      </div>
    </div>
  );
}

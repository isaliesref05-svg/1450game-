import { useMemo } from 'react';
import { ArrowLeft, Bot, Play, Shuffle, User } from 'lucide-react';
import { PartyAudio } from '../game/audio';
import { MINIGAME_ARTWORK, getMinigamePng } from '../game/pngAssets';
import { MINIGAME_LIST, MinigameId, PLAYER_COLORS } from '../game/types';

interface MinigamesScreenProps {
  playerCount: number;
  setPlayerCount: (n: number) => void;
  selectedMini: MinigameId;
  setSelectedMini: (id: MinigameId) => void;
  rounds: number;
  setRounds: (r: number) => void;
  localBots: boolean[];
  onToggleBot: (idx: number) => void;
  playerColors: string[];
  onStartMinigame: (id: MinigameId) => void;
  onBack: () => void;
}

export function MinigamesScreen({
  playerCount,
  setPlayerCount,
  selectedMini,
  setSelectedMini,
  rounds,
  setRounds,
  localBots,
  onToggleBot,
  playerColors,
  onStartMinigame,
  onBack,
}: MinigamesScreenProps) {
  const fallbackThumbs = useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of MINIGAME_LIST) {
      map[m.id] = getMinigamePng(m.id);
    }
    return map;
  }, []);

  const startRandom = () => {
    const pick = MINIGAME_LIST[Math.floor(Math.random() * MINIGAME_LIST.length)].id;
    setSelectedMini(pick);
    PartyAudio.play('buy');
    onStartMinigame(pick);
  };

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col bg-[#09090b] overflow-hidden">
      {/* Header */}
      <div className="shrink-0 px-3 sm:px-4 py-2 sm:py-3 bg-[#0d0e11] border-b border-zinc-800/90 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              PartyAudio.play('hit');
              onBack();
            }}
            className="h-8 sm:h-9 px-2.5 sm:px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold flex items-center gap-1.5 active:scale-95 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Geri</span>
          </button>
          <div>
            <h2 className="font-display text-lg sm:text-2xl font-extrabold text-white leading-none">
              MİNİ OYUNLAR
            </h2>
            <p className="text-[10px] sm:text-[11px] text-zinc-400">
              {playerCount} Oyunçu · {MINIGAME_LIST.length} Parti Rejimi
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-zinc-400 font-semibold hidden sm:inline">Raund:</span>
          <div className="flex rounded-lg bg-zinc-900 border border-zinc-800 p-0.5">
            {[1, 3, 5, 7].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  PartyAudio.play('hit');
                  setRounds(r);
                }}
                className={`h-7 w-7 sm:h-8 sm:w-8 rounded-md text-xs font-mono font-bold transition ${
                  rounds === r ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Player Count & Bot Lineup Strip */}
      <div className="shrink-0 px-3 sm:px-4 py-1.5 bg-[#0b0c0f] border-b border-zinc-800/80 flex items-center gap-1.5 overflow-x-auto mono-scroll">
        <div className="shrink-0 flex rounded-lg bg-zinc-900 border border-zinc-800 p-0.5 mr-1">
          {[2, 3, 4].map((cnt) => (
            <button
              key={cnt}
              type="button"
              onClick={() => {
                PartyAudio.play('hit');
                setPlayerCount(cnt);
              }}
              className={`h-6 px-2 rounded-md text-[11px] font-mono font-extrabold transition ${
                playerCount === cnt ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {cnt}P
            </button>
          ))}
        </div>
        <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-500 mr-0.5 shrink-0">
          Heyət:
        </span>
        {Array.from({ length: playerCount }).map((_, idx) => {
          const isBot = idx > 0 && !!localBots[idx];
          const col = playerColors[idx] || PLAYER_COLORS[idx] || '#3b82f6';
          return (
            <button
              key={idx}
              type="button"
              disabled={idx === 0}
              onClick={() => {
                if (idx === 0) return;
                PartyAudio.play('hit');
                onToggleBot(idx);
              }}
              className={`shrink-0 h-7 px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition ${
                idx === 0
                  ? 'bg-zinc-900/70 border-zinc-800 text-zinc-200 cursor-default'
                  : isBot
                    ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-200 hover:bg-cyan-500/25 active:scale-95'
                    : 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:border-zinc-500 active:scale-95'
              }`}
            >
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: col }} />
              <span>P{idx + 1}</span>
              <span className="text-[9px] font-mono uppercase opacity-80 flex items-center gap-0.5">
                {isBot ? <Bot className="w-3 h-3 text-cyan-300" /> : <User className="w-3 h-3 text-zinc-400" />}
                {isBot ? 'Bot' : 'İnsan'}
              </span>
            </button>
          );
        })}
      </div>

      {/* 5-card Symmetric Showcase Grid: 1+2+2 on portrait mobile, 2+3 on landscape/desktop */}
      <div className="flex-1 min-h-0 overflow-y-auto mono-scroll p-2.5 sm:p-4">
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 sm:gap-3.5 max-w-6xl mx-auto">
          {MINIGAME_LIST.map((m, idx) => {
            const active = selectedMini === m.id;
            const isNew = m.tag.startsWith('YENİ');
            const spanClass =
              idx === 0
                ? 'col-span-2 sm:col-span-3'
                : idx === 1
                  ? 'col-span-1 sm:col-span-3'
                  : 'col-span-1 sm:col-span-2';
            const imgHeightClass =
              idx <= 1 ? 'aspect-[16/10] sm:aspect-auto sm:h-40 md:h-48' : 'aspect-[16/10] sm:aspect-auto sm:h-36 md:h-44';
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  PartyAudio.play('hit');
                  setSelectedMini(m.id);
                }}
                onDoubleClick={() => onStartMinigame(m.id)}
                className={`${spanClass} group rounded-xl sm:rounded-2xl overflow-hidden border text-left flex flex-col bg-[#121317] transition active:scale-[0.98] ${
                  active
                    ? 'border-white ring-1 ring-white/80 shadow-[0_0_24px_rgba(255,255,255,0.14)]'
                    : 'border-zinc-800 hover:border-zinc-600'
                }`}
              >
                <div className={`relative ${imgHeightClass} w-full bg-zinc-950 overflow-hidden`}>
                  <img
                    src={MINIGAME_ARTWORK[m.id] || fallbackThumbs[m.id]}
                    alt={m.name}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const img = e.currentTarget;
                      const fb = fallbackThumbs[m.id];
                      if (fb && img.src !== fb) img.src = fb;
                    }}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#121317] via-transparent to-black/25" />
                </div>
                <div className="px-2.5 pb-2.5 pt-1.5 sm:px-3.5 sm:pb-3 sm:pt-2 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <span
                        className={`text-[9px] sm:text-[10px] font-mono tracking-wide truncate ${
                          isNew ? 'text-amber-300 font-bold' : 'text-emerald-400 font-bold'
                        }`}
                      >
                        {m.tag}
                      </span>
                    </div>
                    <h3 className="font-display text-base sm:text-xl font-bold text-white leading-tight truncate">
                      {m.name}
                    </h3>
                    <p className="text-[10px] sm:text-xs text-zinc-400 mt-0.5 leading-snug line-clamp-2">{m.desc}</p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom Action Bar */}
      <div className="shrink-0 px-3 sm:px-4 py-2 sm:py-3 bg-[#0d0e11] border-t border-zinc-800/90 flex items-center gap-2.5 sm:gap-3 apk-safe-bottom">
        <button
          type="button"
          onClick={startRandom}
          className="h-10 sm:h-12 px-3.5 sm:px-6 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 active:scale-95 transition shrink-0"
        >
          <Shuffle className="w-4 h-4" />
          <span>Təsadüfi</span>
        </button>

        <button
          type="button"
          onClick={() => {
            PartyAudio.play('buy');
            onStartMinigame(selectedMini);
          }}
          className="flex-1 h-10 sm:h-12 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-display text-xl sm:text-2xl font-extrabold tracking-wide flex items-center justify-center gap-2 active:scale-[0.98] transition"
        >
          <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-zinc-950" />
          <span>OYUNA BAŞLA</span>
        </button>
      </div>
    </div>
  );
}

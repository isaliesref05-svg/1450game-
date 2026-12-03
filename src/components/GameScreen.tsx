import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Coins,
  Home,
  Pause,
  Play,
  RotateCcw,
  Smartphone,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { PartyAudio } from '../game/audio';
import { MATCH_BASE_REWARD, MATCH_WIN_BONUS, PartyEconomy } from '../game/economy';
import { ARENA_H, ARENA_W } from '../game/maps';
import { fightEngine } from '../game/fightEngine';
import { minigameEngine, ZombieRevivePrompt } from '../game/minigameEngine';
import { onlineManager } from '../game/online';
import { inputPlayers, MapId, MinigameId, PLAYER_COLORS, PLAYER_NAMES, resetInputs, WeaponChoice } from '../game/types';
import { JoystickLayer } from './JoystickLayer';

export interface ActiveMatchConfig {
  mode: 'vs' | 'minigames';
  map: MapId;
  mini: MinigameId;
  playerCount: number;
  rounds: number;
  weapons: WeaponChoice[];
  loot: boolean;
  bots: boolean[];
  onlineMode: boolean;
  netRole: 'host' | 'guest' | null;
}

interface GameScreenProps {
  config: ActiveMatchConfig;
  playerColors: string[];
  muted: boolean;
  rematchSignal: number;
  onToggleSound: () => void;
  onExitToMenu: () => void;
}

export function GameScreen({
  config,
  playerColors,
  muted,
  rematchSignal,
  onToggleSound,
  onExitToMenu,
}: GameScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [hudValues, setHudValues] = useState<(number | string)[]>(
    Array.from({ length: config.playerCount }, () => 0)
  );
  const [roundInfo, setRoundInfo] = useState({ round: 1, maxRounds: config.rounds });
  const [winnerState, setWinnerState] = useState<{
    scores: number[];
    winners: number[];
    earned: { base: number; bonus: number; total: number } | null;
  } | null>(null);
  const [zombieRevive, setZombieRevive] = useState<ZombieRevivePrompt | null>(null);
  const [walletCoins, setWalletCoins] = useState(() => PartyEconomy.coins());
  const [portraitDismissed, setPortraitDismissed] = useState(false);

  useEffect(() => {
    setWalletCoins(PartyEconomy.coins());
    return PartyEconomy.subscribe(() => {
      setWalletCoins(PartyEconomy.coins());
    });
  }, []);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    resetInputs();
    setPaused(false);
    setWinnerState(null);
    setZombieRevive(null);

    const onEnd = (scores: number[], winners: number[]) => {
      const reward = PartyEconomy.awardMatch(MATCH_WIN_BONUS);
      PartyAudio.play('coin');
      setWinnerState({
        scores,
        winners,
        earned: reward
          ? { base: reward.base, bonus: reward.bonus, total: reward.total }
          : { base: MATCH_BASE_REWARD, bonus: MATCH_WIN_BONUS, total: MATCH_BASE_REWARD + MATCH_WIN_BONUS },
      });
    };

    if (config.mode === 'vs') {
      fightEngine.start(
        cv,
        config.map,
        config.playerCount,
        config.rounds,
        config.weapons,
        config.loot,
        config.netRole,
        {
          onHudUpdate: (scores, count, round, maxRounds) => {
            setHudValues(scores.slice(0, count));
            setRoundInfo({ round, maxRounds });
          },
          onMatchEnd: onEnd,
          onSendNet: () => {
            onlineManager.sendNetTick(
              'vs',
              fightEngine.paused,
              fightEngine.gameState === 'playing',
              () => fightEngine.serialize(),
              () => minigameEngine.serialize()
            );
          },
        },
        config.bots
      );
    } else {
      minigameEngine.start(
        cv,
        config.mini,
        config.playerCount,
        config.rounds,
        config.netRole,
        {
          onHudUpdate: (vals, count, round, maxRounds) => {
            setHudValues(vals.slice(0, count));
            setRoundInfo({ round, maxRounds });
          },
          onMatchEnd: onEnd,
          onZombieRevivePrompt: (info) => {
            setZombieRevive(info);
          },
          onSendNet: () => {
            onlineManager.sendNetTick(
              'minigames',
              minigameEngine.paused,
              minigameEngine.gameState === 'playing',
              () => fightEngine.serialize(),
              () => minigameEngine.serialize()
            );
          },
        },
        config.bots
      );
    }

    return () => {
      fightEngine.stop();
      minigameEngine.stop();
      resetInputs();
    };
  }, [config]);

  useEffect(() => {
    if (rematchSignal > 0) {
      setPaused(false);
      setWinnerState(null);
      setZombieRevive(null);
      resetInputs();
    }
  }, [rematchSignal]);

  const togglePause = () => {
    if (winnerState || zombieRevive) return;
    const next = !paused;
    setPaused(next);
    if (config.mode === 'vs') fightEngine.setPaused(next);
    else minigameEngine.setPaused(next);
  };

  const restartMatch = () => {
    setPaused(false);
    setWinnerState(null);
    setZombieRevive(null);
    resetInputs();
    if (config.onlineMode) {
      onlineManager.sendRematch();
    }
    if (config.mode === 'vs') fightEngine.restart();
    else minigameEngine.restart();
  };

  const handleZombieContinue = () => {
    if (!zombieRevive || config.netRole === 'guest') return;
    if (!PartyEconomy.spendCoins(zombieRevive.cost)) {
      PartyAudio.play('error');
      return;
    }
    PartyAudio.play('coin');
    setZombieRevive(null);
    minigameEngine.continueZombieAfterDeath();
  };

  const handleZombieDecline = () => {
    if (!zombieRevive || config.netRole === 'guest') return;
    setZombieRevive(null);
    minigameEngine.declineZombieContinue();
  };

  const exitMatch = () => {
    fightEngine.stop();
    minigameEngine.stop();
    if (config.onlineMode) onlineManager.cleanup();
    onExitToMenu();
  };

  const localHumanCount = config.onlineMode
    ? 1
    : Array.from({ length: config.playerCount }, (_, i) => i).filter((i) => !config.bots?.[i]).length;
  const soloAimControl = config.onlineMode || (localHumanCount === 1 && !config.bots?.[0]);
  const aimMini =
    soloAimControl &&
    config.mode === 'minigames' &&
    config.mini === 'zombie';
  const allowMouseAim = soloAimControl && (config.mode === 'vs' || aimMini);

  const updateMouseAim = (clientX: number, clientY: number) => {
    if (!allowMouseAim || paused || winnerState || zombieRevive) return;
    const cv = canvasRef.current;
    if (!cv) return;
    const rect = cv.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    if (config.mode === 'vs') {
      const sc = Math.min(rect.width / ARENA_W, rect.height / ARENA_H);
      const ox = (rect.width - ARENA_W * sc) / 2;
      const oy = (rect.height - ARENA_H * sc) / 2;
      const arenaX = (clientX - rect.left - ox) / sc;
      const arenaY = (clientY - rect.top - oy) / sc;
      const pos = fightEngine.getFighterPos(0);
      if (!pos) return;
      inputPlayers[0].aimAngle = Math.atan2(arenaY - pos.y, arenaX - pos.x);
    } else {
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      const pos = minigameEngine.getPlayerPos(0);
      if (!pos) return;
      inputPlayers[0].aimAngle = Math.atan2(my - pos.y, mx - pos.x);
    }
  };

  return (
    <div className="relative w-full h-[100dvh] bg-[#09090b] overflow-hidden select-none">
      {/* Full-bleed Game Canvas (supports PC Mouse Aim & Left-Click Shoot in Online VS & Aim Minigames) */}
      <canvas
        ref={canvasRef}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse') updateMouseAim(e.clientX, e.clientY);
        }}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button === 0 && allowMouseAim && !paused && !winnerState && !zombieRevive) {
            updateMouseAim(e.clientX, e.clientY);
            inputPlayers[0].action = true;
          }
        }}
        onPointerUp={(e) => {
          if (e.pointerType === 'mouse' && e.button === 0) {
            inputPlayers[0].action = false;
          }
        }}
        onPointerLeave={() => {
          inputPlayers[0].aimAngle = null;
          inputPlayers[0].action = false;
        }}
        className={`w-full h-full block touch-none ${allowMouseAim && !paused && !winnerState && !zombieRevive ? 'cursor-crosshair' : ''}`}
      />

      {/* Compact Top Monochrome HUD */}
      <div className="pointer-events-none fixed top-2 left-2 right-2 z-30 flex items-center justify-between gap-1.5 sm:gap-2">
        <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5 overflow-x-auto mono-scroll">
          {Array.from({ length: config.playerCount }).map((_, idx) => {
            const c = playerColors[idx] || PLAYER_COLORS[idx];
            const isBot = !!config.bots?.[idx];
            return (
              <div
                key={idx}
                className="h-7 px-1.5 sm:h-8 sm:px-2.5 rounded-lg bg-zinc-950/85 backdrop-blur-md border border-zinc-800 flex items-center gap-1 sm:gap-1.5 shrink-0"
              >
                <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full shrink-0" style={{ backgroundColor: c }} />
                {isBot && <Bot className="w-3 h-3 text-cyan-300 shrink-0" />}
                <span className="text-[10px] sm:text-[11px] font-semibold text-zinc-300 max-w-[46px] sm:max-w-[68px] truncate">
                  {PLAYER_NAMES[idx] || `P${idx + 1}`}
                </span>
                <span className="font-mono text-[11px] sm:text-xs font-extrabold text-white ml-0.5">
                  {hudValues[idx] ?? 0}
                </span>
              </div>
            );
          })}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          <div className="h-8 px-2.5 rounded-lg bg-zinc-950/85 backdrop-blur-md border border-zinc-800 text-[11px] font-mono font-bold text-zinc-300 hidden sm:flex items-center">
            R{roundInfo.round}/{roundInfo.maxRounds}
          </div>
          <button
            type="button"
            onClick={onToggleSound}
            aria-label="Səs"
            className="w-8 h-8 rounded-lg bg-zinc-950/85 backdrop-blur-md border border-zinc-800 hover:border-zinc-600 text-white flex items-center justify-center"
          >
            {muted ? <VolumeX className="w-4 h-4 text-zinc-500" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={togglePause}
            aria-label="Fasilə"
            className="w-8 h-8 rounded-lg bg-zinc-950/85 backdrop-blur-md border border-zinc-800 hover:border-zinc-600 text-white flex items-center justify-center"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Dismissible Portrait Landscape Suggestion Banner */}
      {!portraitDismissed && (
        <div className="sm:hidden portrait:flex hidden fixed bottom-32 left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-lg bg-zinc-950/90 border border-zinc-700 text-zinc-200 text-[11px] font-medium items-center gap-2 shadow-xl">
          <Smartphone className="w-3.5 h-3.5 text-zinc-400 rotate-90 shrink-0" />
          <span className="whitespace-nowrap">Geniş görünüş üçün telefonu çevirin</span>
          <button
            type="button"
            onClick={() => setPortraitDismissed(true)}
            aria-label="Bağla"
            className="p-0.5 text-zinc-400 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Analog Joysticks */}
      {!paused && !winnerState && !zombieRevive && (
        <JoystickLayer
          playerCount={config.playerCount}
          onlineMode={config.onlineMode}
          playerColors={playerColors}
          botSlots={config.bots}
        />
      )}

      {/* Zombie Paid Continue Modal */}
      {zombieRevive && !winnerState && (
        <div className="fixed inset-0 z-40 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#111216] border border-red-500/45 p-5 flex flex-col gap-3.5 shadow-[0_24px_60px_-15px_rgba(239,68,68,0.35)]">
            <div className="text-center flex flex-col items-center gap-1">
              <span className="px-2.5 py-0.5 rounded-md bg-red-500/15 border border-red-500/40 text-[10px] font-mono font-bold text-red-300 uppercase tracking-wider">
                DALĞA {zombieRevive.wave} / {zombieRevive.maxWaves}
              </span>
              <h3 className="font-display text-3xl font-extrabold text-white tracking-wide mt-0.5">
                QALDIĞIN YERDƏN DAVAM ET?
              </h3>
              <p className="text-xs text-zinc-400">
                Öldürülən zombi: <strong className="text-white">{zombieRevive.kills}</strong> · Hər dalğada +10 Coin artır (maks. 1,000)
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2.5">
                <div className="text-[10px] font-mono uppercase text-zinc-500">Davam Haqqı</div>
                <div className="font-mono text-base font-extrabold text-amber-300 flex items-center gap-1 mt-0.5">
                  <Coins className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{zombieRevive.cost.toLocaleString('en-US')}</span>
                </div>
              </div>
              <div className="rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2.5">
                <div className="text-[10px] font-mono uppercase text-zinc-500">Sənin Balansın</div>
                <div
                  className={`font-mono text-base font-extrabold flex items-center gap-1 mt-0.5 ${
                    walletCoins >= zombieRevive.cost ? 'text-emerald-300' : 'text-red-400'
                  }`}
                >
                  <Coins className="w-4 h-4 shrink-0" />
                  <span>{walletCoins.toLocaleString('en-US')}</span>
                </div>
              </div>
            </div>

            {config.netRole === 'guest' ? (
              <div className="rounded-xl bg-zinc-950 border border-zinc-800 px-3.5 py-3 text-center text-xs font-semibold text-zinc-300">
                Host qaldığınız yerdən davam etmə qərarı verir...
              </div>
            ) : (
              <>
                {walletCoins < zombieRevive.cost && (
                  <div className="rounded-lg bg-red-950/60 border border-red-500/40 px-3 py-2 text-center text-[11px] font-semibold text-red-200">
                    Balans kifayət etmir ({(zombieRevive.cost - walletCoins).toLocaleString('en-US')} Coin çatışmır)
                  </div>
                )}

                <div className="flex gap-2.5 pt-0.5">
                  <button
                    type="button"
                    onClick={handleZombieDecline}
                    className="flex-1 h-11 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-bold text-sm flex items-center justify-center gap-1.5"
                  >
                    <X className="w-4 h-4" />
                    <span>Bitir</span>
                  </button>
                  <button
                    type="button"
                    disabled={walletCoins < zombieRevive.cost}
                    onClick={handleZombieContinue}
                    className="flex-[1.4] h-11 rounded-xl bg-white hover:bg-zinc-200 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-950 font-extrabold text-sm flex items-center justify-center gap-1.5"
                  >
                    <Play className="w-4 h-4 fill-zinc-950" />
                    <span>Davam Et (-{zombieRevive.cost.toLocaleString('en-US')})</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Pause Modal */}
      {paused && !winnerState && !zombieRevive && (
        <div className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xs rounded-2xl bg-[#111216] border border-zinc-700 p-5 flex flex-col gap-3">
            <h3 className="font-display text-3xl font-extrabold text-white text-center tracking-wide">
              FASİLƏ
            </h3>
            <button
              type="button"
              onClick={togglePause}
              className="h-11 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-bold text-sm flex items-center justify-center gap-2"
            >
              <Play className="w-4 h-4 fill-zinc-950" />
              <span>Davam Et</span>
            </button>
            {!config.onlineMode && (
              <button
                type="button"
                onClick={restartMatch}
                className="h-11 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-white font-bold text-sm flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Yenidən Başlat</span>
              </button>
            )}
            <button
              type="button"
              onClick={exitMatch}
              className="h-11 rounded-xl bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 text-zinc-300 font-bold text-sm flex items-center justify-center gap-2"
            >
              <Home className="w-4 h-4" />
              <span>Menyuya Çıx</span>
            </button>
          </div>
        </div>
      )}

      {/* Winner Modal */}
      {winnerState && (() => {
        const isTie = winnerState.winners.length > 1;
        const primaryIdx = winnerState.winners[0] ?? 0;
        const winnerColor = isTie ? '#ffffff' : playerColors[primaryIdx] || PLAYER_COLORS[primaryIdx] || '#ffffff';
        const winnerName = PLAYER_NAMES[primaryIdx] || `P${primaryIdx + 1}`;
        return (
        <div className="fixed inset-0 z-40 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div
            className="w-full max-w-md rounded-2xl bg-[#111216] border p-6 flex flex-col gap-4 shadow-2xl"
            style={{
              borderColor: isTie ? 'rgb(63 63 70)' : `${winnerColor}88`,
              boxShadow: isTie ? undefined : `0 24px 60px -15px ${winnerColor}33`,
            }}
          >
            <div className="animate-winner-drop flex flex-col items-center text-center gap-2">
              <div
                className="w-12 h-12 rounded-2xl text-zinc-950 flex items-center justify-center mb-0.5 shadow-lg"
                style={{ backgroundColor: winnerColor }}
              >
                <Trophy className="w-6 h-6" />
              </div>
              {isTie ? (
                <h3 className="font-display text-4xl font-extrabold text-white leading-none">
                  BƏRABƏRLİK!
                </h3>
              ) : (
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <span
                    className="font-display text-4xl font-extrabold leading-none tracking-wide"
                    style={{
                      color: winnerColor,
                      textShadow: `0 0 22px ${winnerColor}55`,
                    }}
                  >
                    {winnerName}
                  </span>
                  <span
                    className="font-display text-2xl font-black px-3 py-1 rounded-lg text-zinc-950 leading-none tracking-wider"
                    style={{ backgroundColor: winnerColor }}
                  >
                    QAZANDI!
                  </span>
                </div>
              )}
              <p className="text-xs text-zinc-400">Oyun nəticələri</p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {winnerState.scores.map((sc, idx) => {
                const c = playerColors[idx] || PLAYER_COLORS[idx];
                const isW = winnerState.winners.includes(idx);
                return (
                  <div
                    key={idx}
                    className={`rounded-xl px-3 py-2.5 border flex items-center justify-between ${
                      isW ? 'bg-zinc-900 border-white/80' : 'bg-zinc-950 border-zinc-800'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: c }} />
                      <span className="text-xs font-bold text-white truncate">
                        {PLAYER_NAMES[idx] || `P${idx + 1}`}
                      </span>
                    </div>
                    <span className="font-mono text-base font-extrabold text-white">{sc}</span>
                  </div>
                );
              })}
            </div>

            {winnerState.earned && (
              <div className="rounded-xl bg-zinc-950 border border-zinc-800 px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span className="text-zinc-400 font-semibold flex items-center gap-1.5">
                  <Coins className="w-4 h-4 text-white" />
                  <span>Qazanılan Mükafat</span>
                </span>
                <span className="font-mono font-bold text-white">+{winnerState.earned.total} Coin</span>
              </div>
            )}

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={exitMatch}
                className="flex-1 h-11 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-bold text-sm flex items-center justify-center gap-2"
              >
                <Home className="w-4 h-4" />
                <span>Menyu</span>
              </button>
              <button
                type="button"
                onClick={restartMatch}
                className="flex-1 h-11 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-bold text-sm flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Təkrar Oyna</span>
              </button>
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
}

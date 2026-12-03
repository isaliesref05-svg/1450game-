import type { Fighter } from './fightEngine';
import type { ArenaMapDef } from './maps';
import { getLaserState, getPendulumBob } from './maps';
import type { MiniPlayer } from './minigameEngine';
import { inputPlayers, MinigameId, WeaponId } from './types';

export interface BotState {
  pulse: number;
  firePhase: number;
  strafeDir: number;
  strafeT: number;
  targetIdx: number;
  stuckT: number;
  lastX: number;
}

const botStates: BotState[] = [0, 1, 2, 3].map((i) => ({
  pulse: 0,
  firePhase: 0,
  strafeDir: i % 2 === 0 ? 1 : -1,
  strafeT: 40 + i * 15,
  targetIdx: -1,
  stuckT: 0,
  lastX: 0,
}));

export function resetBotStates() {
  botStates.forEach((s, i) => {
    s.pulse = 0;
    s.firePhase = 0;
    s.strafeDir = i % 2 === 0 ? 1 : -1;
    s.strafeT = 40 + i * 15;
    s.targetIdx = -1;
    s.stuckT = 0;
    s.lastX = 0;
  });
}

const MELEE_WEAPONS = new Set<WeaponId>(['fist', 'sword', 'katana', 'axe', 'hammer', 'chainsaw']);
const AUTO_BURST_WEAPONS = new Set<WeaponId>(['smg', 'rifle', 'minigun', 'flame', 'laser', 'chainsaw']);

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

function hasPlatformBelow(
  plats: [number, number, number, number][],
  x: number,
  y: number,
  maxDist: number
): boolean {
  for (const p of plats) {
    if (x >= p[0] - 8 && x <= p[0] + p[2] + 8 && p[1] >= y + 6 && p[1] <= y + maxDist) {
      return true;
    }
  }
  return false;
}

function hasLineOfSight(
  plats: [number, number, number, number][],
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  arenaH: number
): boolean {
  const steps = 6;
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const sx = x1 + (x2 - x1) * t;
    const sy = y1 + (y2 - y1) * t;
    for (const p of plats) {
      const isSolidBlock = p[3] > 34 || p[1] >= arenaH - 100;
      if (!isSolidBlock) continue;
      if (sx >= p[0] + 4 && sx <= p[0] + p[2] - 4 && sy >= p[1] + 4 && sy <= p[1] + p[3] - 4) {
        return false;
      }
    }
  }
  return true;
}

function pointToSegDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 0.001) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / len2, 0, 1);
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

export interface VsBotContext {
  bot: Fighter;
  fighters: Fighter[];
  allPlats: [number, number, number, number][];
  crates: { x: number; y: number; w: WeaponId }[];
  map: ArenaMapDef;
  lavaY: number;
  tick: number;
  arenaW: number;
  arenaH: number;
}

export function stepVsBotInput(ctx: VsBotContext) {
  const { bot, fighters, allPlats, crates, map, lavaY, tick, arenaW, arenaH } = ctx;
  const inp = inputPlayers[bot.index];
  const st = botStates[bot.index];
  if (!inp || !st || !bot.alive) return;

  inp.x = 0;
  inp.y = 0;
  inp.jump = false;
  inp.action = false;
  inp.releaseAction = false;
  inp.auto = false;

  if (--st.strafeT <= 0) {
    st.strafeT = 36 + Math.floor(Math.random() * 46);
    st.strafeDir = Math.random() < 0.5 ? -1 : 1;
  }

  // Stuck detector
  if (Math.abs(bot.x - st.lastX) < 0.35 && bot.ground) {
    st.stuckT++;
  } else {
    st.stuckT = 0;
  }
  st.lastX = bot.x;

  // Choose nearest alive opponent
  let target: Fighter | null = null;
  let bestScore = Infinity;
  for (const o of fighters) {
    if (!o.alive || o.index === bot.index) continue;
    const d = Math.hypot(o.x - bot.x, o.y - bot.y);
    const stickyBonus = o.index === st.targetIdx ? -55 : 0;
    const lowHpBonus = (100 - o.hp) * 0.4;
    const score = d + stickyBonus - lowHpBonus;
    if (score < bestScore) {
      bestScore = score;
      target = o;
    }
  }
  if (target) st.targetIdx = target.index;

  // Check if we want a crate (when unarmed or low ammo or close to crate)
  let desiredCrate: { x: number; y: number; w: WeaponId } | null = null;
  if (crates.length > 0 && (bot.weapon === 'fist' || (Number.isFinite(bot.ammo) && bot.ammo <= 3) || Math.random() < 0.35)) {
    let bestCd = Infinity;
    for (const c of crates) {
      if (map.lava && c.y > lavaY - 35) continue;
      const d = Math.hypot(c.x - bot.x, c.y - bot.y);
      if (d < bestCd) {
        bestCd = d;
        desiredCrate = c;
      }
    }
    if (desiredCrate && bot.weapon !== 'fist' && bestCd > 260) {
      desiredCrate = null;
    }
  }

  let goalX = target ? target.x : arenaW * 0.5;
  let goalY = target ? target.y : arenaH * 0.45;
  if (desiredCrate) {
    goalX = desiredCrate.x;
    goalY = desiredCrate.y;
  }

  // Determine ideal combat distance
  const wep = bot.weapon;
  const isMelee = MELEE_WEAPONS.has(wep);
  const isFlame = wep === 'flame';
  const distToTarget = target ? Math.hypot(target.x - bot.x, target.y - bot.y) : 999;

  let moveX = 0;
  let wantJump = false;
  let wantDrop = false;

  if (desiredCrate) {
    const dx = desiredCrate.x - bot.x;
    moveX = Math.abs(dx) > 12 ? Math.sign(dx) : 0;
  } else if (target) {
    const dx = target.x - bot.x;
    const idealMin = isMelee ? 26 : isFlame ? 95 : wep === 'mine' ? 130 : 165;
    const idealMax = isMelee ? 56 : isFlame ? 185 : wep === 'sniper' ? 420 : 310;

    if (distToTarget > idealMax) {
      moveX = Math.sign(dx);
    } else if (distToTarget < idealMin && !isMelee) {
      moveX = -Math.sign(dx || st.strafeDir);
    } else {
      moveX = isMelee ? Math.sign(dx) : st.strafeDir * 0.7;
    }
  }

  // Hazard avoidance: lasers, pendulums, rising lava, and arena boundaries
  if (map.lasers) {
    for (const l of map.lasers) {
      const state = getLaserState(l, tick);
      if (state !== 'warn' && state !== 'active') continue;
      const d = pointToSegDist(bot.x, bot.y, l.x1, l.y1, l.x2, l.y2);
      if (d < 52) {
        const midX = (l.x1 + l.x2) * 0.5;
        const midY = (l.y1 + l.y2) * 0.5;
        if (Math.abs(l.x2 - l.x1) > Math.abs(l.y2 - l.y1)) {
          // Horizontal laser -> jump over or drop below
          if (bot.y <= midY + 12) wantJump = true;
          else wantDrop = true;
        } else {
          // Vertical laser -> run away sideways
          moveX = bot.x >= midX ? 1 : -1;
        }
      }
    }
  }

  if (map.pendulums) {
    for (const pd of map.pendulums) {
      const [bx, by, br] = getPendulumBob(pd, tick);
      if (Math.hypot(bot.x - bx, bot.y - by) < br + 48) {
        moveX = bot.x >= bx ? 1 : -1;
        if (bot.y > by - 20 && bot.ground) wantJump = true;
      }
    }
  }

  // Rising lava & bottom chasm emergency recovery
  const dangerFloor = map.lava ? Math.min(arenaH - 72, lavaY - 46) : arenaH - 72;
  if (bot.y > dangerFloor || (!bot.ground && !hasPlatformBelow(allPlats, bot.x, bot.y, 260))) {
    // Steer back toward nearest safe platform above/center
    let bestPlatX = arenaW * 0.5;
    let bestPlatScore = Infinity;
    for (const p of allPlats) {
      if (map.lava && p[1] > lavaY - 45) continue;
      if (p[1] > arenaH - 40) continue;
      const px = p[0] + p[2] * 0.5;
      const sc = Math.hypot(px - bot.x, p[1] - bot.y);
      if (sc < bestPlatScore) {
        bestPlatScore = sc;
        bestPlatX = px;
      }
    }
    moveX = Math.abs(bestPlatX - bot.x) > 14 ? Math.sign(bestPlatX - bot.x) : 0;
    if (bot.vy > -1.2) wantJump = true;
  }

  // Keep inside arena X margin
  if (bot.x < 56) moveX = 1;
  else if (bot.x > arenaW - 56) moveX = -1;

  // Platform navigation: climb up or drop down toward goalY
  if (goalY < bot.y - 52) {
    // Find an overhead platform to step up onto (prefer jump pads if nearby)
    let climbX = goalX;
    let bestDist = Infinity;
    for (const p of allPlats) {
      if (p[1] < bot.y - 12 && p[1] >= bot.y - 195 && (!map.lava || p[1] < lavaY - 40)) {
        const cx = clamp(goalX, p[0] + 20, p[0] + p[2] - 20);
        const d = Math.abs(cx - bot.x) + Math.abs(p[1] - (bot.y - 90)) * 0.6;
        if (d < bestDist) {
          bestDist = d;
          climbX = cx;
        }
      }
    }
    if (map.pads) {
      for (const pd of map.pads) {
        const d = Math.hypot(pd[0] - bot.x, pd[1] - bot.y);
        if (d < 160 && d < bestDist) {
          bestDist = d;
          climbX = pd[0];
        }
      }
    }
    if (Math.abs(climbX - bot.x) > 18) moveX = Math.sign(climbX - bot.x);
    if (bot.ground || (bot.vy > 0.2 && bot.jumps > 0 && bot.y > goalY + 22)) {
      wantJump = true;
    }
  } else if (goalY > bot.y + 78 && bot.ground) {
    // Check if standing on a thin one-way platform and safe platform exists below
    const onOneWay = allPlats.some(
      (p) => p[3] <= 34 && p[1] < arenaH - 100 && Math.abs(bot.y + bot.hh - p[1]) <= 6 && bot.x + bot.hw > p[0] && bot.x - bot.hw < p[0] + p[2]
    );
    if (onOneWay && hasPlatformBelow(allPlats, bot.x, bot.y + 24, 240)) {
      const safeBelowY = allPlats
        .filter((p) => p[1] > bot.y + 24 && bot.x >= p[0] && bot.x <= p[0] + p[2])
        .reduce((acc, p) => Math.min(acc, p[1]), arenaH + 100);
      if (!map.lava || safeBelowY < lavaY - 28) {
        wantDrop = true;
      }
    }
  }

  // Ledge check when running on ground
  if (bot.ground && Math.abs(moveX) > 0.15) {
    const lookX = bot.x + moveX * 36;
    if (!hasPlatformBelow(allPlats, lookX, bot.y, 175)) {
      // Gap ahead: jump across if goal is in that direction, else turn around
      if (Math.sign(goalX - bot.x) === Math.sign(moveX) && distToTarget > 90) {
        wantJump = true;
      } else {
        moveX = -moveX;
      }
    }
  }

  // Jump out of stuck walls
  if (st.stuckT > 22) {
    wantJump = true;
    if (st.stuckT > 42) {
      st.strafeDir = -st.strafeDir;
      moveX = st.strafeDir;
      st.stuckT = 0;
    }
  }

  // Pulse jump so jh resets cleanly and double-jump triggers smoothly
  inp.x = clamp(moveX, -1, 1);
  if (wantDrop) {
    inp.y = 0.88;
    inp.jump = false;
  } else if (wantJump && !bot.jh) {
    inp.jump = true;
    inp.y = -0.9;
  } else if (bot.vy < -1.5 && goalY < bot.y - 40) {
    inp.y = -0.85;
  }

  // Aim & Combat execution
  if (target) {
    const aimDx = target.x + target.vx * (isMelee ? 1.5 : 4.5) - bot.x;
    const aimDy = target.y + target.vy * (isMelee ? 1 : 2.5) - bot.y;
    const wobble = Math.sin(tick * 0.12 + bot.index * 2.1) * (isMelee ? 0.03 : 0.065);
    const aim = Math.atan2(aimDy, aimDx) + wobble;

    inp.aimAngle = aim;
    inp.releaseX = Math.cos(aim);
    inp.releaseY = Math.sin(aim);

    const hasLos = isMelee || wep === 'bomb' || wep === 'grenade' || hasLineOfSight(allPlats, bot.x, bot.y - 6, target.x, target.y - 6, arenaH);

    // If blocked by thick geometry when trying to shoot, hop up to clear shot
    if (!hasLos && bot.ground && Math.random() < 0.08) {
      if (!bot.jh) {
        inp.jump = true;
        inp.y = -0.9;
      }
    }

    const inRange = isMelee
      ? distToTarget < (wep === 'katana' ? 88 : 74)
      : isFlame
        ? distToTarget < 215
        : wep === 'mine'
          ? distToTarget < 140 && bot.ground
          : distToTarget < 780;

    if (inRange && hasLos && bot.cd <= 0 && !bot.empty) {
      if (AUTO_BURST_WEAPONS.has(wep)) {
        st.firePhase = (st.firePhase + 1) % 18;
        if (st.firePhase < 14) {
          inp.action = true;
        } else {
          inp.releaseAction = true;
        }
      } else {
        st.firePhase = (st.firePhase + 1) % 3;
        if (st.firePhase === 1) {
          inp.action = true;
        } else if (st.firePhase === 2) {
          inp.releaseAction = true;
        }
      }
    } else if (bot.atkT <= 0) {
      st.firePhase = 0;
    }
  }
}

export interface MiniBotContext {
  player: MiniPlayer;
  players: MiniPlayer[];
  minigame: MinigameId;
  cw: number;
  ch: number;
  tick: number;
  mPlats: { x: number; y: number; w: number; h: number; spring?: boolean; kind?: string }[];
  coins: { x: number; y: number; kind?: string }[];
  zombies: { x: number; y: number; hp: number; kind: 0 | 1 | 2 | 3 }[];
  zPlats: { x: number; y: number; w: number; h: number; kind: string }[];
  zBarrels: { x: number; y: number; hp: number }[];
  zGroundY: number;
  zWorldW: number;
  meteors: { x: number; y: number; r: number; warn: number; targetX: number }[];
  meteorGeysers: { x: number; warn: number; eruptT: number; h: number }[];
  infLavaY: number;
  infSlags: { x: number; y: number; r: number; warn: number }[];
  stormBolts: { x: number; warn: number; flash: number; r: number }[];
  stormWave: { side: -1 | 1; warn: number; active: number; x: number } | null;
  avaY: number;
  avaWorldH: number;
  avaGaps: { x: number; y: number; w: number }[];
}

export function stepMiniBotInput(ctx: MiniBotContext) {
  const { player: p, minigame, cw, ch, tick } = ctx;
  const inp = inputPlayers[p.index];
  const st = botStates[p.index];
  if (!inp || !st || !p.alive) return;

  inp.x = 0;
  inp.y = 0;
  inp.jump = false;
  inp.action = false;
  inp.releaseAction = false;
  inp.auto = false;

  if (--st.strafeT <= 0) {
    st.strafeT = 32 + Math.floor(Math.random() * 45);
    st.strafeDir = Math.random() < 0.5 ? -1 : 1;
  }

  let moveX = 0;
  let wantJump = false;
  let wantDrop = false;
  let wantAction = false;

  switch (minigame) {
    case 'zombie': {
      // 1. Find nearest zombies (and check crowd near barrels)
      let nearestZ: { x: number; y: number; kind: number } | null = null;
      let nearestDist = Infinity;
      let threatLeft = 0;
      let threatRight = 0;

      for (const z of ctx.zombies) {
        const d = Math.hypot(z.x - p.x, z.y - p.y);
        if (z.x < p.x && d < 220) threatLeft++;
        if (z.x >= p.x && d < 220) threatRight++;
        const prio = d - (z.kind === 3 ? 28 : 0);
        if (prio < nearestDist) {
          nearestDist = prio;
          nearestZ = z;
        }
      }

      // Check barrel combo opportunity
      let barrelTarget: { x: number; y: number } | null = null;
      for (const br of ctx.zBarrels) {
        if (br.hp <= 0) continue;
        const dBr = Math.hypot(br.x - p.x, br.y - p.y);
        if (dBr < 360 && ctx.zombies.some((z) => Math.hypot(z.x - br.x, z.y - br.y) < 115)) {
          barrelTarget = br;
          break;
        }
      }

      // Look for nearby useful pickup
      let bestDrop: { x: number; y: number } | null = null;
      let bestDropDist = 300;
      for (const c of ctx.coins) {
        if (c.kind === 'medkit' && p.hp > 82) continue;
        const d = Math.hypot(c.x - p.x, c.y - p.y);
        const zombieOnDrop = ctx.zombies.some((z) => Math.hypot(z.x - c.x, z.y - c.y) < 55);
        if (!zombieOnDrop && d < bestDropDist) {
          bestDropDist = d;
          bestDrop = c;
        }
      }

      if (nearestZ && Math.hypot(nearestZ.x - p.x, nearestZ.y - p.y) < 115) {
        // Kite away from closest zombie or jump onto car/platform
        const awayDir = p.x >= nearestZ.x ? 1 : -1;
        moveX = awayDir;
        if (Math.abs(nearestZ.x - p.x) < 78 && Math.abs(nearestZ.y - p.y) < 58) {
          wantJump = true;
        }
        // If backed against world wall, jump over the horde toward open side
        if (p.x < 110) {
          moveX = 1;
          wantJump = true;
        } else if (p.x > ctx.zWorldW - 110) {
          moveX = -1;
          wantJump = true;
        }
      } else if (bestDrop) {
        moveX = Math.abs(bestDrop.x - p.x) > 12 ? Math.sign(bestDrop.x - p.x) : 0;
        if (bestDrop.y < p.y - 45) wantJump = true;
      } else if (nearestZ && Math.hypot(nearestZ.x - p.x, nearestZ.y - p.y) > 340) {
        moveX = Math.sign(nearestZ.x - p.x) * 0.85;
      } else {
        // Maintain spacing away from larger zombie side
        moveX = threatLeft > threatRight ? 0.7 : threatRight > threatLeft ? -0.7 : st.strafeDir * 0.45;
      }

      // Aim and fire at barrel or nearest zombie
      const aimTarget = barrelTarget || nearestZ;
      if (aimTarget) {
        const tgtY = barrelTarget ? aimTarget.y : aimTarget.y - 6;
        const aim = Math.atan2(tgtY - (p.y - 6), aimTarget.x - p.x) + Math.sin(tick * 0.14 + p.index) * 0.03;
        inp.aimAngle = aim;
        inp.releaseX = Math.cos(aim);
        inp.releaseY = Math.sin(aim);
        if (p.throwCd <= 0 && Math.hypot(aimTarget.x - p.x, aimTarget.y - p.y) < 620) {
          wantAction = true;
        }
      }
      break;
    }

    case 'meteor': {
      const deckY = ch - 56;
      // Score safe X positions across the bridge deck
      let bestX = p.x;
      let bestScore = -Infinity;
      const samples = 13;
      for (let s = 0; s < samples; s++) {
        const sx = 54 + (s / (samples - 1)) * (cw - 108);
        let sc = -Math.abs(sx - p.x) * 0.14;
        // Center slight bias
        sc -= Math.abs(sx - cw * 0.5) * 0.04;

        // Avoid falling/warning meteors
        for (const m of ctx.meteors) {
          const dangerX = m.warn > 0 ? m.targetX : m.x;
          const dist = Math.abs(sx - dangerX);
          const rad = m.r * 2.5 + 32;
          if (dist < rad) {
            sc -= (rad - dist) * (m.warn > 0 ? 4.5 : 6.0);
          }
        }
        // Avoid geysers
        for (const g of ctx.meteorGeysers) {
          const dist = Math.abs(sx - g.x);
          if (dist < 64) {
            sc -= (64 - dist) * 5.2;
          }
        }
        // Bonus for pickups if close and safe
        for (const c of ctx.coins) {
          if (c.kind === 'medkit' && p.hp > 85) continue;
          const d = Math.abs(sx - c.x);
          if (d < 90) sc += (90 - d) * 0.85;
        }
        if (sc > bestScore) {
          bestScore = sc;
          bestX = sx;
        }
      }

      const dx = bestX - p.x;
      moveX = Math.abs(dx) > 16 ? Math.sign(dx) : 0;

      // Emergency jump or dash if directly under falling meteor or erupting geyser
      const inDangerNow =
        ctx.meteors.some((m) => Math.abs((m.warn > 0 ? m.targetX : m.x) - p.x) < m.r * 2.1 && m.warn < 14) ||
        ctx.meteorGeysers.some((g) => Math.abs(g.x - p.x) < 42 && g.warn < 14);
      if (inDangerNow) {
        if (Math.abs(dx) > 28 && p.dashCooldown <= 0) wantAction = true;
        else if (p.y >= deckY - 36) wantJump = true;
      }
      // Jump up if pickup is on platform above
      if (ctx.coins.some((c) => Math.abs(c.x - p.x) < 50 && c.y < p.y - 40)) {
        wantJump = true;
      }
      break;
    }

    case 'inferno': {
      // Goal: reach summit platform (cw * 0.5, 185) before rising lava
      const summitPlat = ctx.mPlats.find((mp) => mp.kind === 'summit');
      const goalY = summitPlat ? summitPlat.y : 185;

      // Pick best platform strictly above feet (or spring pad near current level)
      let targetPlat: { x: number; y: number; w: number; spring?: boolean } | null = null;
      let bestCost = Infinity;

      for (const mp of ctx.mPlats) {
        if (mp.y >= p.y + 18) {
          // Allow spring pads on our current floor
          if (!mp.spring || Math.abs(mp.y - (p.y + 22)) > 26) continue;
        }
        const dy = p.y - mp.y;
        if (dy > 230) continue; // too high without intermediate step
        const midX = clamp(p.x, mp.x + 18, mp.x + mp.w - 18);
        const dx = Math.abs(midX - p.x);
        const springBonus = mp.spring ? -95 : 0;
        const summitBonus = mp.kind === 'summit' ? -130 : 0;
        const cost = dx + Math.abs(dy - 115) * 1.15 + springBonus + summitBonus;
        if (cost < bestCost) {
          bestCost = cost;
          targetPlat = mp;
        }
      }

      if (targetPlat) {
        const destX = targetPlat.spring
          ? targetPlat.x + targetPlat.w * 0.5
          : clamp(p.x, targetPlat.x + 22, targetPlat.x + targetPlat.w - 22);
        const dx = destX - p.x;
        moveX = Math.abs(dx) > 10 ? Math.sign(dx) : 0;

        const isAboveUs = targetPlat.y < p.y - 8;
        if (isAboveUs) {
          // Jump when grounded or jump-climb toward ledge if below platform top
          if (p.onGround || (p.vy > -0.4 && p.jumpsLeft > 0 && p.y + 18 > targetPlat.y)) {
            wantJump = true;
          }
        }
      } else if (summitPlat) {
        moveX = Math.sign(cw * 0.5 - p.x);
        if (p.y > goalY + 20) wantJump = true;
      }

      // Dodge falling molten slags
      for (const sl of ctx.infSlags) {
        if (Math.abs(sl.x - p.x) < 38 && sl.y < p.y + 10 && p.y - sl.y < 230) {
          moveX = p.x >= sl.x ? 1 : -1;
          if (moveX > 0 && p.x > cw - 60) moveX = -1;
          if (moveX < 0 && p.x < 60) moveX = 1;
        }
      }

      // Emergency jump if lava is close beneath!
      if (p.y + 95 > ctx.infLavaY && p.vy > 0) {
        wantJump = true;
      }
      break;
    }

    case 'storm': {
      const shipL = cw * 0.10;
      const shipW = cw * 0.80;
      const shipR = shipL + shipW;
      const deckY = ch - 94;

      // Stay strictly inside safe ship bounds
      if (p.x < shipL + 58) {
        moveX = 1;
        if (!p.onGround && p.y > deckY - 10) wantJump = true;
        if (p.dashCooldown <= 0 && p.x < shipL + 28) wantAction = true;
      } else if (p.x > shipR - 58) {
        moveX = -1;
        if (!p.onGround && p.y > deckY - 10) wantJump = true;
        if (p.dashCooldown <= 0 && p.x > shipR - 28) wantAction = true;
      } else {
        // Choose safest spot away from lightning & waves
        let bestX = p.x;
        let bestScore = -Infinity;
        for (let s = 0; s < 11; s++) {
          const sx = shipL + 50 + (s / 10) * (shipW - 100);
          let sc = -Math.abs(sx - p.x) * 0.12 - Math.abs(sx - cw * 0.5) * 0.05;
          for (const b of ctx.stormBolts) {
            const dist = Math.abs(sx - b.x);
            if (dist < b.r + 36) sc -= (b.r + 36 - dist) * 5.0;
          }
          for (const c of ctx.coins) {
            if (c.kind === 'medkit' && p.hp > 85) continue;
            const d = Math.abs(sx - c.x);
            if (d < 85) sc += (85 - d) * 0.9;
          }
          if (sc > bestScore) {
            bestScore = sc;
            bestX = sx;
          }
        }
        const dx = bestX - p.x;
        moveX = Math.abs(dx) > 14 ? Math.sign(dx) : 0;

        // Jump onto elevated containers or over incoming rogue wave
        if (ctx.stormWave) {
          const wv = ctx.stormWave;
          if (wv.active > 0 && Math.abs(wv.x - p.x) < 130 && p.y > deckY - 78) {
            wantJump = true;
          } else if (wv.warn > 0) {
            // Seek high container/catwalk
            const highPlat = ctx.mPlats.find((mp) => !mp.spring && mp.y < deckY - 40);
            if (highPlat && p.y > highPlat.y) {
              const hx = highPlat.x + highPlat.w * 0.5;
              if (Math.abs(hx - p.x) > 16) moveX = Math.sign(hx - p.x);
              wantJump = true;
            }
          }
        }

        // Dodge active bolt warning with dash
        if (ctx.stormBolts.some((b) => b.warn > 0 && b.warn < 12 && Math.abs(b.x - p.x) < b.r + 22)) {
          if (p.dashCooldown <= 0 && Math.abs(moveX) > 0.2) wantAction = true;
        }
      }
      break;
    }

    case 'avalanche': {
      // Goal: descend rapidly through open floor gaps (avaGaps) down to rescue base (avaWorldH - 140)
      const campY = ctx.avaWorldH - 140;
      const belowGaps = ctx.avaGaps.filter((g) => g.y >= p.y - 12);

      if (belowGaps.length > 0) {
        const nextY = belowGaps.reduce((min, g) => Math.min(min, g.y), Infinity);
        const tierGaps = belowGaps.filter((g) => Math.abs(g.y - nextY) < 20);
        let bestGap = tierGaps[0];
        let bestD = Infinity;
        for (const g of tierGaps) {
          const cx = g.x + g.w * 0.5;
          const d = Math.abs(cx - p.x);
          if (d < bestD) {
            bestD = d;
            bestGap = g;
          }
        }

        const gapCenterX = bestGap.x + bestGap.w * 0.5;
        const dx = gapCenterX - p.x;
        if (Math.abs(dx) > 10) {
          moveX = Math.sign(dx);
        }

        // Fast-fall straight down once lined up over the gap
        if (!p.onGround && Math.abs(dx) < bestGap.w * 0.34 && p.vy > 0.5) {
          wantDrop = true;
        }

        // Quick sideways dash if avalanche is close above and we're far from gap
        if (p.y - ctx.avaY < 170 && Math.abs(dx) > 95 && p.dashCooldown <= 0 && p.onGround) {
          wantAction = true;
        }
      } else if (p.y < campY - 30) {
        // Past final gap: drop cleanly to rescue camp
        wantDrop = !p.onGround;
        moveX = Math.sign(cw * 0.5 - p.x) * 0.4;
      }
      break;
    }
  }

  inp.x = clamp(moveX, -1, 1);
  if (wantDrop) {
    inp.y = 0.88;
    inp.jump = false;
  } else if (wantJump && !p.jh) {
    inp.jump = true;
    inp.y = -0.9;
  } else if (p.vy < -1.2 && minigame === 'inferno') {
    inp.y = -0.85;
  }

  if (wantAction) {
    if (minigame === 'zombie') {
      st.firePhase = (st.firePhase + 1) % 2;
      if (st.firePhase === 0) inp.action = true;
      else inp.releaseAction = true;
    } else {
      inp.action = true;
      inp.releaseAction = true;
    }
  }
}

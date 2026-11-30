import type { Citizen } from '../../entities/Citizen';
import {
  createArmedSurvivalist,
  createFriendlyNeighbor,
  createPanickedRunner,
} from '../../entities/Citizen';
import { NpcFaction, NpcState } from '../../entities/Npc';
import type { Difficulty } from '../../config/difficulty';
import { getZombieWaveSettings } from '../arcade-rules';

export function getNpcSpawnOffset(spawnZone: string): number {
  switch (spawnZone) {
    case 'BackPorch':
      return 62;
    case 'Yard':
      return 48;
    case 'LeftSidewalk':
      return 34;
    case 'SidewalkRight':
      return 34;
    case 'CenterStreet':
      return 0;
    case 'FrontPorch':
    default:
      return 52;
  }
}

export function getNpcSpawnPosition(
  spawnZone: string,
  houseX: number,
  houseY: number,
  index: number
): { x: number; y: number } {
  const isLeftSide = houseX < 480;
  const offset = getNpcSpawnOffset(spawnZone);
  const x =
    spawnZone === 'CenterStreet'
      ? 480 + (index % 2 === 0 ? -18 : 18)
      : isLeftSide
        ? houseX + offset
        : houseX - offset;
  const y = houseY + (spawnZone === 'Yard' ? 14 : spawnZone === 'CenterStreet' ? 2 : 6);

  return { x, y };
}

export function createCitizenFromPlan(
  faction: NpcFaction,
  state: NpcState,
  x: number,
  y: number
): Citizen {
  if (faction === NpcFaction.Trader) {
    return createFriendlyNeighbor(x, y);
  }

  if (faction === NpcFaction.Responder || faction === NpcFaction.HostileHuman) {
    return createArmedSurvivalist(x, y);
  }

  if (state === NpcState.Flee || state === NpcState.Travel) {
    return createPanickedRunner(x, y);
  }

  if (state === NpcState.Defend) {
    return createArmedSurvivalist(x, y);
  }

  return createFriendlyNeighbor(x, y);
}

export function getCurrentWaveSettings(
  day: number,
  difficulty: Difficulty,
  deliveredCount: number,
  zombieKillCount: number,
  adaptiveMultiplier: number
) {
  return getZombieWaveSettings(
    day,
    difficulty,
    deliveredCount,
    zombieKillCount,
    adaptiveMultiplier
  );
}

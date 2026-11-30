import Phaser from 'phaser';
import { BC } from '../../ui/broadcast-styles';
import { fadeToScene, floatingText, screenShake } from '../../utils/animations';
import type { ZombieType } from '../../entities/Zombie';
import { mergeCoopRuntimeState, setCoopRuntimeState } from '../../network/runtime';
import type { GameScene } from '../GameScene';
import type { CombatAlertTone, CombatEncounter } from '../combat-authorship';
import {
  getEliteProfile,
  getRouteEncounter,
  getRouteEventThreshold,
} from '../combat-authorship';

export function maybeTriggerRouteEncounter(scene: GameScene, completedDeliveries: number): void {
  if (scene.subscriberTotal <= 0) return;

  const threshold = getRouteEventThreshold(scene.nextRouteEncounterIndex);
  if (threshold === null) return;

  const progress = completedDeliveries / scene.subscriberTotal;
  if (progress < threshold) return;

  const encounter = getRouteEncounter(
    scene.nextRouteEncounterIndex,
    scene.gameState.day,
    scene.gameState.difficulty
  );
  scene.nextRouteEncounterIndex += 1;
  scene.launchEncounter(encounter);
}

export function launchEncounter(scene: GameScene, encounter: CombatEncounter): void {
  scene.hud.setCombatAlert(encounter.alert, encounter.tone, 2200);
  floatingText(
    scene,
    scene.cameras.main.centerX,
    96,
    encounter.label,
    scene.getAlertColor(encounter.tone),
    '24px'
  );
  screenShake(scene, encounter.tone === 'danger' ? 0.01 : 0.008, 180);
  encounter.groups.forEach(group => {
    scene.spawnEncounterGroup(group);
  });
}

export function spawnEncounterGroup(
  scene: GameScene,
  group: CombatEncounter['groups'][number]
): void {
  const lanePositions =
    group.spread === 'wide'
      ? [180, 320, 480, 640, 780]
      : group.spread === 'flank'
        ? [220, 740]
        : [360, 480, 600];

  for (let i = 0; i < group.count; i++) {
    const x = lanePositions[i % lanePositions.length] + Phaser.Math.Between(-18, 18);
    const y = Phaser.Math.Between(-70, 10) - Math.floor(i / lanePositions.length) * 28;
    scene.spawnZombieSprite(group.type, x, y, i < group.eliteCount);
  }
}

export function maybeAnnounceElite(scene: GameScene, type: ZombieType): void {
  if (scene.time.now - scene.lastEliteAnnouncementAt < 1400) return;

  scene.lastEliteAnnouncementAt = scene.time.now;
  const profile = getEliteProfile(type, scene.gameState.day);
  scene.hud.setCombatAlert(`${profile.label.toUpperCase()} INBOUND`, profile.tone, 1600);
}

export function getAlertColor(tone: CombatAlertTone): string {
  switch (tone) {
    case 'success':
      return BC.css.GREEN_BRIGHT;
    case 'warning':
      return BC.css.GOLD_GLOW;
    case 'danger':
    default:
      return BC.css.RED_GLOW;
  }
}

export function handleCoopDisconnect(scene: GameScene, reason: string): void {
  if (scene.isGunnerRole()) {
    mergeCoopRuntimeState(scene.registry, {
      peerConnected: false,
      phase: 'disconnected',
      statusMessage: reason,
    });
    if (!scene.transitioning) {
      scene.transitioning = true;
      fadeToScene(scene, 'OnlineCoopScene');
    }
    return;
  }

  if (scene.coopRuntime) {
    scene.coopRuntime = {
      ...scene.coopRuntime,
      peerConnected: false,
    };
    setCoopRuntimeState(scene.registry, scene.coopRuntime);
    mergeCoopRuntimeState(scene.registry, {
      phase: 'disconnected',
      statusMessage: reason,
    });
  }

  floatingText(
    scene,
    scene.cameras.main.centerX,
    72,
    'SOLO CONTROL RESTORED',
    BC.css.RED_GLOW,
    '20px'
  );
}

export function endRoute(scene: GameScene): void {
  if (scene.isVersusMode()) {
    scene.finishVersusMatch('route-complete');
    return;
  }

  // Calculate subscription changes
  const deliveryData = scene.route.houses.map((house, i) => ({
    house,
    delivered: scene.deliveries[i],
  }));

  fadeToScene(scene, 'TrainingScene', { deliveryData });
}

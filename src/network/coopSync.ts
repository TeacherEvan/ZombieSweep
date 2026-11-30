import Phaser from 'phaser';
import { TARGET_LABEL } from '../config/constants';
import { createPickup } from '../entities/Pickup';
import type { Zombie } from '../entities/Zombie';
import { BC } from '../ui/broadcast-styles';
import { fadeToScene } from '../utils/animations';
import type { GameScene, ZombieRenderState } from '../scenes/GameScene';
import type {
  DriverSnapshot,
  GunnerAction,
  GunnerActionType,
  ServerMessage,
} from './protocol';
import { cycleTargetId, resolveTargetId } from './coop-targeting';
import { setCoopSession, setCoopRuntimeState, mergeCoopRuntimeState } from './runtime';

export function isGunnerRole(scene: GameScene): boolean {
  return scene.coopRuntime?.enabled === true && scene.coopRuntime.role === 'gunner';
}

export function isDriverRole(scene: GameScene): boolean {
  return scene.coopRuntime?.enabled === true && scene.coopRuntime.role === 'driver';
}

export function isVersusMode(scene: GameScene): boolean {
  return scene.coopRuntime?.enabled === true && scene.coopRuntime.mode === 'versus';
}

export function driverOwnsCombat(scene: GameScene): boolean {
  if (scene.isVersusMode()) return true;
  return !scene.isDriverRole() || scene.coopRuntime?.peerConnected !== true;
}

export function bindCoopSession(scene: GameScene): void {
  if (!scene.coopSession) return;
  scene.unsubscribeCoopMessage?.();
  scene.unsubscribeCoopClose?.();
  scene.unsubscribeCoopMessage = scene.coopSession.onMessage(message => {
    scene.handleCoopMessage(message);
  });
  scene.unsubscribeCoopClose = scene.coopSession.onClose(() => {
    scene.coopSession = null;
    setCoopSession(scene.registry, null);
    scene.handleCoopDisconnect('Relay disconnected.');
  });
}

export function handleCoopMessage(scene: GameScene, message: ServerMessage): void {
  switch (message.type) {
    case 'gunner-action':
      if (!scene.isDriverRole()) return;
      scene.handleGunnerAction(message.action);
      return;
    case 'snapshot':
      if (!scene.isGunnerRole()) return;
      scene.applyDriverSnapshot(message.snapshot);
      return;
    case 'peer-status':
      if (!scene.coopRuntime) return;
      scene.coopRuntime = {
        ...scene.coopRuntime,
        peerConnected: message.connected,
      };
      setCoopRuntimeState(scene.registry, scene.coopRuntime);
      if (!message.connected) {
        scene.handleCoopDisconnect(
          scene.isDriverRole()
            ? 'Gunner link lost. Driver combat restored.'
            : 'Driver link lost. Returning to relay room.'
        );
      }
      return;
    case 'session-ended':
      scene.coopSession = null;
      setCoopSession(scene.registry, null);
      scene.handleCoopDisconnect(message.reason);
      return;
    case 'match-result':
      if (!scene.isGunnerRole() || !scene.isVersusMode()) return;
      if (!scene.transitioning) {
        scene.transitioning = true;
        mergeCoopRuntimeState(scene.registry, {
          phase: 'linked',
          statusMessage: 'Versus round complete. Awaiting relay return.',
        });
        fadeToScene(scene, 'GameOverScene', { versusResult: message.result });
      }
      return;
    default:
      return;
  }
}

export function handleGunnerAction(scene: GameScene, action: GunnerAction): void {
  const source: 'driver' | 'rival' = scene.isVersusMode() ? 'rival' : 'driver';
  switch (action.type) {
    case 'melee':
      scene.meleeAttack(source);
      break;
    case 'ranged':
      scene.rangedAttack(action.targetId, source);
      break;
    case 'throw-left':
      if (!scene.isVersusMode() && scene.player.paperCount > 0) {
        scene.throwNewspaper('left');
      }
      break;
    case 'throw-right':
      if (!scene.isVersusMode() && scene.player.paperCount > 0) {
        scene.throwNewspaper('right');
      }
      break;
  }
}

export function updateGunnerControls(scene: GameScene): void {
  const previousTarget =
    (scene.cursors?.left && Phaser.Input.Keyboard.JustDown(scene.cursors.left)) ||
    (scene.cursors?.up && Phaser.Input.Keyboard.JustDown(scene.cursors.up)) ||
    (scene.wasd?.A && Phaser.Input.Keyboard.JustDown(scene.wasd.A)) ||
    (scene.wasd?.W && Phaser.Input.Keyboard.JustDown(scene.wasd.W));
  const nextTarget =
    (scene.cursors?.right && Phaser.Input.Keyboard.JustDown(scene.cursors.right)) ||
    (scene.cursors?.down && Phaser.Input.Keyboard.JustDown(scene.cursors.down)) ||
    (scene.wasd?.D && Phaser.Input.Keyboard.JustDown(scene.wasd.D)) ||
    (scene.wasd?.S && Phaser.Input.Keyboard.JustDown(scene.wasd.S));

  if (previousTarget) {
    scene.cycleGunnerTarget('previous');
  } else if (nextTarget) {
    scene.cycleGunnerTarget('next');
  }

  if (
    (scene.keys?.SPACE && Phaser.Input.Keyboard.JustDown(scene.keys.SPACE)) ||
    scene.touchControls?.consumeAction('melee')
  ) {
    scene.sendGunnerAction('melee');
  }

  if (
    (scene.keys?.F && Phaser.Input.Keyboard.JustDown(scene.keys.F)) ||
    scene.touchControls?.consumeAction('ranged')
  ) {
    scene.sendGunnerAction('ranged');
  }

  if (
    !scene.isVersusMode() &&
    ((scene.keys?.Q && Phaser.Input.Keyboard.JustDown(scene.keys.Q)) ||
      scene.touchControls?.consumeAction('throwLeft'))
  ) {
    scene.sendGunnerAction('throw-left');
  }

  if (
    !scene.isVersusMode() &&
    ((scene.keys?.E && Phaser.Input.Keyboard.JustDown(scene.keys.E)) ||
      scene.touchControls?.consumeAction('throwRight'))
  ) {
    scene.sendGunnerAction('throw-right');
  }
}

export function pushDriverSnapshot(scene: GameScene): void {
  const snapshot: DriverSnapshot = {
    mode: scene.isVersusMode() ? 'versus' : 'coop',
    player: {
      x: scene.player.x,
      y: scene.player.y,
      alpha: scene.player.alpha,
    },
    worldY: scene.worldY,
    score: scene.gameState.score,
    lives: scene.gameState.lives,
    subscribers: scene.gameState.subscribers,
    paperCount: scene.player.paperCount,
    ammoCount: scene.player.rangedWeapon.ammo,
    deliveries: [...scene.deliveries],
    zombies: scene.zombieSprites.getChildren().map(obj => {
      const sprite = obj as Phaser.Physics.Arcade.Sprite;
      const zombie = sprite.getData('zombie') as Zombie;
      const renderState = sprite.getData('zombieRenderState') as ZombieRenderState;
      return {
        id: renderState.id,
        type: zombie.type,
        x: sprite.x,
        y: sprite.y,
        hp: zombie.hp,
        elite: renderState.elite,
      };
    }),
    pickups: scene.pickupSprites.getChildren().map(obj => {
      const sprite = obj as Phaser.Physics.Arcade.Sprite;
      const pickup = sprite.getData('pickup') as ReturnType<typeof createPickup>;
      return {
        id: sprite.getData('pickupId') as number,
        type: pickup.type,
        x: sprite.x,
        y: sprite.y,
        collected: pickup.collected,
      };
    }),
    versusScoreboard: scene.isVersusMode()
      ? {
          driverScore: scene.gameState.score,
          rivalScore: scene.versusRivalScore,
        }
      : undefined,
  };

  scene.coopSession?.send({ type: 'driver-snapshot', snapshot });
}

export function applyDriverSnapshot(scene: GameScene, snapshot: DriverSnapshot): void {
  if (scene.coopRuntime && scene.coopRuntime.mode !== snapshot.mode) {
    scene.coopRuntime = {
      ...scene.coopRuntime,
      mode: snapshot.mode,
    };
    setCoopRuntimeState(scene.registry, scene.coopRuntime);
  }
  scene.player.setPosition(snapshot.player.x, snapshot.player.y);
  scene.player.setAlpha(snapshot.player.alpha);
  scene.worldY = snapshot.worldY;
  scene.gameState.score = snapshot.score;
  scene.versusDriverScore = snapshot.versusScoreboard?.driverScore ?? snapshot.score;
  scene.versusRivalScore = snapshot.versusScoreboard?.rivalScore ?? 0;
  scene.gameState.lives = snapshot.lives;
  scene.gameState.subscribers = snapshot.subscribers;
  scene.player.paperCount = snapshot.paperCount;
  scene.player.rangedWeapon.ammo = snapshot.ammoCount;
  scene.deliveries = [...snapshot.deliveries];
  scene.deliveredCount = scene.deliveries.filter(Boolean).length;

  const completed = scene.deliveries.filter(
    (delivered, index) => delivered && scene.route.houses[index]?.isSubscriber
  ).length;
  scene.hud.setDeliveryProgress(completed, scene.subscriberTotal);

  snapshot.deliveries.forEach((delivered, index) => {
    if (delivered) {
      scene.route.houses[index]?.markDelivered();
    }
  });

  const zombieById = new Map<number, Phaser.Physics.Arcade.Sprite>();
  scene.zombieSprites.getChildren().forEach(obj => {
    const sprite = obj as Phaser.Physics.Arcade.Sprite;
    const renderState = sprite.getData('zombieRenderState') as ZombieRenderState | undefined;
    if (renderState) {
      zombieById.set(renderState.id, sprite);
    }
  });

  const snapshotZombieIds = new Set<number>();
  snapshot.zombies.forEach(remoteZombie => {
    snapshotZombieIds.add(remoteZombie.id);
    let sprite = zombieById.get(remoteZombie.id);
    if (!sprite) {
      sprite = scene.spawnZombieSprite(
        remoteZombie.type,
        remoteZombie.x,
        remoteZombie.y,
        remoteZombie.elite,
        undefined,
        remoteZombie.id
      );
    }
    const zombie = sprite.getData('zombie') as Zombie;
    zombie.hp = remoteZombie.hp;
    sprite.setPosition(remoteZombie.x, remoteZombie.y);
  });

  zombieById.forEach((sprite, id) => {
    if (!snapshotZombieIds.has(id)) {
      sprite.destroy();
    }
  });
  scene.selectedTargetId = resolveTargetId(snapshot.zombies, scene.selectedTargetId);

  const pickupById = new Map<number, Phaser.Physics.Arcade.Sprite>();
  scene.pickupSprites.getChildren().forEach(obj => {
    const sprite = obj as Phaser.Physics.Arcade.Sprite;
    pickupById.set(sprite.getData('pickupId') as number, sprite);
  });

  const snapshotPickupIds = new Set<number>();
  snapshot.pickups.forEach(remotePickup => {
    snapshotPickupIds.add(remotePickup.id);
    let sprite = pickupById.get(remotePickup.id);
    if (!sprite && !remotePickup.collected) {
      sprite = scene.spawnPickupSprite(
        remotePickup.type,
        remotePickup.x,
        remotePickup.y,
        remotePickup.id
      );
    }

    if (!sprite) return;

    const pickup = sprite.getData('pickup') as ReturnType<typeof createPickup>;
    pickup.collected = remotePickup.collected;
    sprite.setPosition(remotePickup.x, remotePickup.y);

    if (remotePickup.collected) {
      sprite.destroy();
    }
  });

  pickupById.forEach((sprite, id) => {
    if (!snapshotPickupIds.has(id)) {
      sprite.destroy();
    }
  });
}

export function sendGunnerAction(scene: GameScene, type: GunnerActionType): void {
  scene.coopSession?.send({
    type: 'gunner-action',
    action: {
      type,
      targetId: scene.selectedTargetId,
    },
  });
}

export function cycleGunnerTarget(scene: GameScene, direction: 'next' | 'previous'): void {
  const targets = scene.zombieSprites.getChildren().flatMap(obj => {
    const sprite = obj as Phaser.Physics.Arcade.Sprite;
    const renderState = sprite.getData('zombieRenderState') as ZombieRenderState | undefined;
    if (!renderState) return [];
    return [{ id: renderState.id, x: sprite.x, y: sprite.y }];
  });

  scene.selectedTargetId = cycleTargetId(targets, scene.selectedTargetId, direction);
  scene.updateGunnerTargetIndicator();
}

export function updateGunnerTargetIndicator(scene: GameScene): void {
  if (!scene.isGunnerRole()) return;

  const targetSprite =
    scene.selectedTargetId !== null ? scene.findZombieSpriteById(scene.selectedTargetId) : null;

  scene.gunnerReticle?.clear();

  if (!targetSprite) {
    scene.gunnerTargetText?.setText(
      scene.isVersusMode() ? TARGET_LABEL.RIVAL : TARGET_LABEL.DEFAULT
    );
    return;
  }

  const zombie = targetSprite.getData('zombie') as Zombie;
  const renderState = targetSprite.getData('zombieRenderState') as ZombieRenderState | undefined;
  const targetLabel = renderState?.elite
    ? `${scene.isVersusMode() ? 'RIVAL TARGET' : 'TARGET'}: ELITE ${zombie.type.toUpperCase()}`
    : `${scene.isVersusMode() ? 'RIVAL TARGET' : 'TARGET'}: ${zombie.type.toUpperCase()}`;

  scene.gunnerTargetText?.setText(targetLabel);
  scene.gunnerReticle?.lineStyle(2, BC.RED, 0.95);
  scene.gunnerReticle?.strokeCircle(targetSprite.x, targetSprite.y, 18);
  scene.gunnerReticle?.lineBetween(
    targetSprite.x - 26,
    targetSprite.y,
    targetSprite.x - 12,
    targetSprite.y
  );
  scene.gunnerReticle?.lineBetween(
    targetSprite.x + 12,
    targetSprite.y,
    targetSprite.x + 26,
    targetSprite.y
  );
  scene.gunnerReticle?.lineBetween(
    targetSprite.x,
    targetSprite.y - 26,
    targetSprite.x,
    targetSprite.y - 12
  );
  scene.gunnerReticle?.lineBetween(
    targetSprite.x,
    targetSprite.y + 12,
    targetSprite.x,
    targetSprite.y + 26
  );
}

import Phaser from 'phaser';
import type { Zombie } from '../../entities/Zombie';
import { ZombieType } from '../../entities/Zombie';
import { scoreRivalKill } from '../../network/versus-rules';
import { BC } from '../../ui/broadcast-styles';
import { headlineDelivery, headlineZombieKill } from '../../ui/ticker-bridge';
import { floatingText, screenShake } from '../../utils/animations';
import { classifyDelivery } from '../arcade-rules';
import type { GameScene } from '../GameScene';
import type { ZombieRenderState } from '../GameScene';

export function awardZombieKill(
  scene: GameScene,
  zombie: Zombie,
  sprite: Phaser.Physics.Arcade.Sprite,
  source: 'driver' | 'rival' = 'driver'
): void {
  const x = sprite.x;
  const y = sprite.y;
  const renderState = sprite.getData('zombieRenderState') as ZombieRenderState | undefined;
  const isElite = renderState?.elite ?? false;
  const eliteLabel = renderState?.eliteLabel ?? 'Elite';

  if (!(scene.isVersusMode() && source === 'rival')) {
    switch (zombie.type) {
      case ZombieType.Shambler:
        scene.scoreManager.shamblerKill();
        break;
      case ZombieType.Runner:
        scene.scoreManager.runnerKill();
        break;
      case ZombieType.Spitter:
        scene.scoreManager.spitterKill();
        break;
    }
    // Driver-side kills feed the live adaptive-difficulty signal.
    scene.gameState.liveKills++;
  } else {
    scene.versusRivalScore += scoreRivalKill(zombie.basePoints, scene.gameState.difficulty, {
      elite: isElite,
    });
  }

  if (zombie.type === ZombieType.Spitter) {
    // Spitter's acid sac bursts on death — feed the 3D acid-splash pool.
    scene.pendingAcidEvents.push({ x, y });
  }

  if (isElite) {
    const bonus = Math.max(25, Math.round(zombie.basePoints * 1.5));
    if (!(scene.isVersusMode() && source === 'rival')) {
      scene.scoreManager.bonus(bonus);
    }
    floatingText(
      scene,
      x,
      y - 44,
      `${eliteLabel.toUpperCase()} +${bonus}`,
      BC.css.RED_GLOW,
      '16px'
    );
  }

  // Combo tracking
  const result = scene.comboTracker.registerKill(scene.time.now);
  // Buffer the kill event + current combo tier for the 3D effects bridge.
  scene.pendingKillEvents.push({ x, y, intensity: isElite ? 1.6 : 1 });
  scene.lastComboTier = result.comboCount;
  if (result.isCombo) {
    const size = Math.min(12 + result.comboCount * 2, 24);
    const bonus = result.comboCount * 10;
    if (scene.isVersusMode() && source === 'rival') {
      scene.versusRivalScore += bonus;
    } else {
      scene.scoreManager.comboBonus(bonus);
    }
    floatingText(scene, x, y - 30, `+${bonus} COMBO!`, BC.css.GOLD_GLOW, `${size}px`);
  }

  if (scene.isVersusMode()) {
    scene.versusDriverScore = scene.gameState.score;
  }

  // Push a ticker headline every 5th kill (avoid spam)
  scene.zombieKillCount++;
  if (scene.zombieKillCount - scene.lastTickerKillCount >= 5) {
    scene.lastTickerKillCount = scene.zombieKillCount;
    headlineZombieKill();
  }

  scene.spawnGoreBurst(x, y, isElite ? 1.6 : 1);
  scene.trySpawnKillDrop(x, y, isElite);

  if (scene.zombieKillCount >= scene.nextSurgeKillThreshold) {
    scene.triggerBloodRush();
    scene.nextSurgeKillThreshold =
      scene.zombieKillCount + scene.getCurrentWaveSettings().surgeThreshold;
  }
}

export function checkDelivery(scene: GameScene, npSprite: Phaser.Physics.Arcade.Sprite): void {
  // Check if newspaper landed near a house
  let hit = false;
  for (let i = 0; i < scene.houseSprites.length; i++) {
    const { house, sprite: houseSprite } = scene.houseSprites[i];
    const xDist = Math.abs(npSprite.x - houseSprite.x);
    const yDist = Math.abs(npSprite.y - houseSprite.y);
    const deliveryResult = classifyDelivery(house, xDist, yDist);

    if (deliveryResult !== 'miss' && !scene.deliveries[i]) {
      if (house.isSubscriber) {
        scene.deliveries[i] = true;
        scene.deliveredCount++;
        house.markDelivered();
        // Update delivery progress
        const completed = scene.deliveries.filter(
          (d, idx) => d && scene.route.houses[idx].isSubscriber
        ).length;
        scene.hud.setDeliveryProgress(completed, scene.subscriberTotal);
        scene.maybeTriggerRouteEncounter(completed);
        if (deliveryResult === 'mailbox') {
          scene.scoreManager.mailboxDelivery();
          floatingText(
            scene,
            houseSprite.x,
            houseSprite.y - 20,
            'MAILBOX!',
            BC.css.GREEN_BRIGHT,
            '18px'
          );
          headlineDelivery();
        } else {
          scene.scoreManager.porchDelivery();
          floatingText(
            scene,
            houseSprite.x,
            houseSprite.y - 20,
            'DELIVERED',
            BC.css.GREEN,
            '14px'
          );
        }
      } else {
        const breakable = house.breakables[0];
        if (!house.damaged) {
          house.markDamaged();
          if (breakable?.name.includes('tombstone')) {
            scene.scoreManager.tombstoneKnock();
          } else {
            scene.scoreManager.windowBreak();
          }
        }
        floatingText(
          scene,
          houseSprite.x,
          houseSprite.y - 20,
          breakable?.name.toUpperCase() ?? 'CRASH!',
          BC.css.RED,
          '16px'
        );
        houseSprite.setTint(0xcc6666);
      }
      hit = true;
      break;
    }
  }

  // Delivery miss feedback — newspaper went out of bounds without hitting anything
  if (!hit) {
    floatingText(scene, npSprite.x, npSprite.y, 'MISS', BC.css.RED_DIM, '12px');
    screenShake(scene, 0.004, 100);
  }
}

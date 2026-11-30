import Phaser from 'phaser';
import { GAME } from '../../config/constants';
import { VEHICLE_STATS } from '../../config/vehicles';
import type { Citizen } from '../../entities/Citizen';
import { CitizenType } from '../../entities/Citizen';
import type { Newspaper } from '../../entities/Newspaper';
import { createNewspaper } from '../../entities/Newspaper';
import { PickupType } from '../../entities/Pickup';
import type { Zombie } from '../../entities/Zombie';
import { BC } from '../../ui/broadcast-styles';
import { headlineLifeLost } from '../../ui/ticker-bridge';
import {
  collectEffect,
  damageFlash,
  deathFlash,
  fadeToScene,
  floatingText,
  hitFlash,
  meleeSwingArc,
  screenShake,
} from '../../utils/animations';
import { getSurgeEncounter } from '../combat-authorship';
import type { GameScene } from '../GameScene';
import type { ZombieRenderState } from '../GameScene';

export function throwNewspaper(scene: GameScene, direction: 'left' | 'right'): void {
  scene.player.paperCount--;
  scene.gameState.liveThrows++;
  const isSunday = scene.dayManager.isSunday(scene.gameState.day);
  const np = createNewspaper(scene.player.x, scene.player.y, direction, isSunday);

  const sprite = scene.physics.add.sprite(scene.player.x, scene.player.y, 'newspaper');
  sprite.setData('newspaper', np);
  const vx = direction === 'left' ? -np.speed * 40 : np.speed * 40;
  sprite.setVelocity(vx, -30);
  scene.newspaperSprites.add(sprite);
}

export function meleeAttack(
  scene: GameScene,
  source: 'driver' | 'rival' = 'driver'
): void {
  const damage = scene.player.meleeWeapon.attack();
  const range = scene.player.meleeWeapon.range * 32;

  // Visual swing arc
  meleeSwingArc(scene, scene.player.x, scene.player.y, range, 0xccaa88);

  scene.zombieSprites.getChildren().forEach(obj => {
    const sprite = obj as Phaser.Physics.Arcade.Sprite;
    const dist = Phaser.Math.Distance.Between(scene.player.x, scene.player.y, sprite.x, sprite.y);
    if (dist < range) {
      const zombie = sprite.getData('zombie') as Zombie;
      zombie.takeDamage(damage);
      scene.applyKnockback(sprite, damage > 0 ? scene.player.meleeWeapon.knockback : 0);
      if (zombie.isDead()) {
        scene.awardZombieKill(zombie, sprite, source);
        deathFlash(scene, sprite);
      } else {
        hitFlash(scene, sprite);
      }
    }
  });
}

export function rangedAttack(
  scene: GameScene,
  targetId?: number | null,
  source: 'driver' | 'rival' = 'driver'
): void {
  const damage = scene.player.rangedWeapon.fire();
  if (damage === 0) return;

  let nearest: Phaser.Physics.Arcade.Sprite | null = null;
  let nearestDist = Infinity;

  if (targetId !== undefined && targetId !== null) {
    const targetedSprite = scene.findZombieSpriteById(targetId);
    if (targetedSprite) {
      const targetDist = Phaser.Math.Distance.Between(
        scene.player.x,
        scene.player.y,
        targetedSprite.x,
        targetedSprite.y
      );
      if (targetDist < scene.player.rangedWeapon.range * 32) {
        nearest = targetedSprite;
        nearestDist = targetDist;
      }
    }
  }

  scene.zombieSprites.getChildren().forEach(obj => {
    const sprite = obj as Phaser.Physics.Arcade.Sprite;
    const dist = Phaser.Math.Distance.Between(scene.player.x, scene.player.y, sprite.x, sprite.y);
    if (dist < scene.player.rangedWeapon.range * 32 && dist < nearestDist) {
      nearest = sprite;
      nearestDist = dist;
    }
  });

  if (nearest) {
    const zombie = nearest.getData('zombie') as Zombie;
    const weaponKnockback = damage > 0 ? scene.player.rangedWeapon.knockback : 0;
    zombie.takeDamage(damage);
    scene.applyKnockback(nearest, weaponKnockback);
    if (zombie.isDead()) {
      scene.awardZombieKill(zombie, nearest, source);
      deathFlash(scene, nearest);
    } else {
      hitFlash(scene, nearest);
    }
  }
}

export function triggerBloodRush(scene: GameScene): void {
  const encounter = getSurgeEncounter(
    scene.gameState.day,
    scene.gameState.difficulty,
    scene.getCurrentWaveSettings().count,
    scene.zombieKillCount
  );
  scene.launchEncounter(encounter);
}

export function spawnGoreBurst(scene: GameScene, x: number, y: number, intensity: number): void {
  const chunkCount = Math.round(5 * intensity);
  for (let i = 0; i < chunkCount; i++) {
    const chunk = scene.add.circle(x, y, Phaser.Math.Between(2, 4), BC.RED, 0.85);
    chunk.setDepth(8);
    scene.tweens.add({
      targets: chunk,
      x: x + Phaser.Math.Between(-26, 26) * intensity,
      y: y + Phaser.Math.Between(-18, 18) * intensity,
      alpha: 0,
      scale: 0.2,
      duration: 280 + Phaser.Math.Between(40, 140),
      ease: 'Cubic.easeOut',
      onComplete: () => {
        chunk.destroy();
      },
    });
  }
}

export function findZombieSpriteById(
  scene: GameScene,
  id: number
): Phaser.Physics.Arcade.Sprite | null {
  for (const obj of scene.zombieSprites.getChildren()) {
    const sprite = obj as Phaser.Physics.Arcade.Sprite;
    const renderState = sprite.getData('zombieRenderState') as ZombieRenderState | undefined;
    if (renderState?.id === id) {
      return sprite;
    }
  }

  return null;
}

/**
 * Applies knockback + a short hit-stun to a zombie when struck by a weapon.
 * The `knockback` stat was defined per-weapon but previously never consumed;
 * wiring it here gives attacks real weight and the iconic arcade "juice" of
 * enemies being shoved back and briefly unable to re-home. Elites shrug off
 * most of the impulse (they are bigger/heavier), scaled by elite scale.
 */
export function applyKnockback(
  scene: GameScene,
  sprite: Phaser.Physics.Arcade.Sprite,
  knockback: number
): void {
  if (knockback <= 0) return;
  const body = sprite.body as Phaser.Physics.Arcade.Body;
  if (!body) return;

  const renderState = sprite.getData('zombieRenderState') as ZombieRenderState | undefined;
  const eliteScale = renderState?.elite ? 1.6 : 1;
  const impulse = (knockback / eliteScale) * 240;
  const angle = Phaser.Math.Angle.Between(scene.player.x, scene.player.y, sprite.x, sprite.y);
  body.setVelocity(Math.cos(angle) * impulse, Math.sin(angle) * impulse);

  // Stagger window: homing is skipped while staggered so the impulse lands.
  const staggerMs = Math.min(900, 180 + knockback * 90);
  sprite.setData('staggerUntil', scene.time.now + staggerMs);
}

export function isZombieStaggered(
  scene: GameScene,
  sprite: Phaser.Physics.Arcade.Sprite
): boolean {
  const until = sprite.getData('staggerUntil') as number | undefined;
  return typeof until === 'number' && scene.time.now < until;
}

export function onNewspaperHitCitizen(
  scene: GameScene,
  paperObj: Phaser.Types.Physics.Arcade.GameObjectWithBody,
  citizenObj: Phaser.Types.Physics.Arcade.GameObjectWithBody
): void {
  const paperSprite = paperObj as Phaser.Physics.Arcade.Sprite;
  const citizenSprite = citizenObj as Phaser.Physics.Arcade.Sprite;
  const citizen = citizenSprite.getData('citizen') as Citizen | undefined;

  if (!citizen || citizenSprite.getData('resolved')) return;
  citizenSprite.setData('resolved', true);
  citizenSprite.setData('hit', true);
  citizenSprite.setData('contacted', true);

  switch (citizen.type) {
    case CitizenType.FriendlyNeighbor:
      scene.scoreManager.hitFriendlyNeighbor();
      break;
    case CitizenType.PanickedRunner:
      scene.scoreManager.hitPanickedRunner();
      break;
    case CitizenType.ArmedSurvivalist:
      scene.scoreManager.hitArmedSurvivalist();
      break;
  }

  floatingText(
    scene,
    citizenSprite.x,
    citizenSprite.y - 18,
    `${citizen.hitPenalty}`,
    BC.css.RED,
    '14px'
  );

  if (citizen.dropsPickup) {
    scene.spawnPickupSprite(PickupType.NewspaperBundle, citizenSprite.x, citizenSprite.y);
  }

  if (citizen.retaliates) {
    screenShake(scene, 0.01, 120);
  }

  collectEffect(scene, citizenSprite);
  paperSprite.destroy();
}

export function onCitizenContact(
  scene: GameScene,
  _player: Phaser.Types.Physics.Arcade.GameObjectWithBody,
  citizenObj: Phaser.Types.Physics.Arcade.GameObjectWithBody
): void {
  const citizenSprite = citizenObj as Phaser.Physics.Arcade.Sprite;
  const citizen = citizenSprite.getData('citizen') as Citizen | undefined;
  if (!citizen || citizenSprite.getData('resolved')) return;
  citizenSprite.setData('resolved', true);
  citizenSprite.setData('hit', true);
  citizenSprite.setData('contacted', true);

  switch (citizen.type) {
    case CitizenType.FriendlyNeighbor:
      scene.scoreManager.hitFriendlyNeighbor();
      break;
    case CitizenType.PanickedRunner:
      scene.scoreManager.hitPanickedRunner();
      break;
    case CitizenType.ArmedSurvivalist:
      scene.scoreManager.hitArmedSurvivalist();
      break;
  }

  floatingText(scene, citizenSprite.x, citizenSprite.y - 18, 'HIT!', BC.css.RED, '14px');
}

export function onPickup(
  scene: GameScene,
  _player: Phaser.Types.Physics.Arcade.GameObjectWithBody,
  pickupObj: Phaser.Types.Physics.Arcade.GameObjectWithBody
): void {
  const sprite = pickupObj as Phaser.Physics.Arcade.Sprite;
  const pickup = sprite.getData('pickup');
  if (pickup && !pickup.collected) {
    pickup.collect();
    if (pickup.type === 'NewspaperBundle') {
      scene.player.paperCount += pickup.quantity;
      floatingText(scene, sprite.x, sprite.y, `+${pickup.quantity} PAPERS`, BC.TEXT, '13px');
    } else if (pickup.type === 'AmmoCrate') {
      scene.player.rangedWeapon.addAmmo(pickup.quantity);
      floatingText(scene, sprite.x, sprite.y, `+${pickup.quantity} AMMO`, BC.css.AMBER, '13px');
    } else if (pickup.type === 'HealthKit') {
      if (scene.gameState.lives < GAME.STARTING_LIVES) {
        scene.gameState.gainLife();
        floatingText(scene, sprite.x, sprite.y, '+1 LIFE', BC.css.GREEN_BRIGHT, '13px');
      } else {
        scene.player.rangedWeapon.addAmmo(2);
        floatingText(scene, sprite.x, sprite.y, 'MED SCRAP +2 AMMO', BC.css.GOLD, '13px');
      }
    }
    collectEffect(scene, sprite);
  }
}

export function onHazardHit(scene: GameScene): void {
  if (scene.invulnerable) return;
  const stability = VEHICLE_STATS[scene.gameState.vehicle].stability;
  scene.startInvulnerability(stability);
  scene.gameState.loseLife();
  scene.gameState.liveHitsTaken++;
  screenShake(scene, 0.009 + (3 - stability) * 0.003, 200);
  damageFlash(scene, 180);
  headlineLifeLost();
  if (scene.gameState.isGameOver() && !scene.transitioning) {
    scene.transitioning = true;
    if (scene.isVersusMode()) {
      scene.finishVersusMatch('driver-down');
    } else {
      fadeToScene(scene, 'GameOverScene');
    }
  }
}

export function onZombieContact(
  scene: GameScene,
  _player: Phaser.Types.Physics.Arcade.GameObjectWithBody,
  zombieObj: Phaser.Types.Physics.Arcade.GameObjectWithBody
): void {
  if (scene.invulnerable) return;
  const stability = VEHICLE_STATS[scene.gameState.vehicle].stability;
  const sprite = zombieObj as Phaser.Physics.Arcade.Sprite;
  const zombie = sprite.getData('zombie') as Zombie;
  if (!zombie || zombie.isDead()) return;

  scene.startInvulnerability(stability);
  scene.gameState.loseLife();
  scene.gameState.liveHitsTaken++;
  screenShake(scene, 0.011 + (3 - stability) * 0.003, 250);
  damageFlash(scene, 200);
  headlineLifeLost();
  deathFlash(scene, sprite);

  if (scene.gameState.isGameOver() && !scene.transitioning) {
    scene.transitioning = true;
    if (scene.isVersusMode()) {
      scene.finishVersusMatch('driver-down');
    } else {
      fadeToScene(scene, 'GameOverScene');
    }
  }
}

export function onNewspaperHitZombie(
  scene: GameScene,
  npObj: Phaser.Types.Physics.Arcade.GameObjectWithBody,
  zombieObj: Phaser.Types.Physics.Arcade.GameObjectWithBody
): void {
  const npSprite = npObj as Phaser.Physics.Arcade.Sprite;
  const zombieSprite = zombieObj as Phaser.Physics.Arcade.Sprite;
  const zombie = zombieSprite.getData('zombie') as Zombie;
  const np = npSprite.getData('newspaper') as Newspaper;

  if (!zombie || zombie.isDead()) return;

  zombie.takeDamage(np.stunDamage);
  npSprite.destroy();
  scene.gameState.liveHits++;

  if (zombie.isDead()) {
    scene.awardZombieKill(zombie, zombieSprite);
    deathFlash(scene, zombieSprite);
  } else {
    hitFlash(scene, zombieSprite);
  }
}

/**
 * Grants a brief post-hit invulnerability window so a single zombie/hazard
 * contact cannot drain all lives in consecutive overlap frames. The window
 * scales with vehicle stability (flimsier rides stay vulnerable longer).
 */
export function startInvulnerability(scene: GameScene, stability: number): void {
  scene.invulnerable = true;
  scene.player.setAlpha(0.5);
  scene.time.delayedCall(900 + (3 - stability) * 250, () => {
    scene.invulnerable = false;
    if (scene.player && scene.player.active) {
      scene.player.setAlpha(1);
    }
  });
}

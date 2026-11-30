import Phaser from 'phaser';
import type { Citizen } from '../../entities/Citizen';
import {
  CitizenType,
  createArmedSurvivalist,
  createFriendlyNeighbor,
  createPanickedRunner,
} from '../../entities/Citizen';
import { NpcFaction, NpcRole } from '../../entities/Npc';
import type { Zombie } from '../../entities/Zombie';
import { createRunner, createShambler, createSpitter, ZombieType } from '../../entities/Zombie';
import { createPickup, PickupType } from '../../entities/Pickup';
import { resolveNpcSpriteTextureKey } from '../../systems/NpcAssets';
import { floatingText } from '../../utils/animations';
import { getHouseTextureKey } from '../arcade-rules';
import { getEliteProfile, resolveCombatPickupDrop } from '../combat-authorship';
import type { GameScene, ZombieRenderState } from '../GameScene';
import { createCitizenFromPlan, getNpcSpawnPosition } from './SpawnPlanner';

export function spawnHouses(scene: GameScene): void {
  const leftX = 48 + scene.mapConfig.streetWidth * 2;
  const rightX = 912 - scene.mapConfig.streetWidth * 2;
  const houseSpacing = 20 + (5 - scene.mapConfig.houseSeparation) * 1.5;

  scene.route.houses.forEach((house, i) => {
    const side = i % 2 === 0 ? leftX : rightX;
    const y = 68 + i * houseSpacing;
    const sprite = scene.physics.add.staticSprite(side, y, getHouseTextureKey(house));
    sprite.setData('house', house);
    scene.houseSprites.push({ house, sprite });
  });
}

export function spawnCitizens(scene: GameScene): void {
  scene.route.houses.forEach((house, i) => {
    if (i % 2 !== 0 && i % 3 !== 0) return;

    let citizen: Citizen;
    if (house.isSubscriber && house.type === 'Ranch') {
      citizen = createFriendlyNeighbor(0, 0);
    } else if (house.type === 'Victorian') {
      citizen = createArmedSurvivalist(0, 0);
    } else {
      citizen = createPanickedRunner(0, 0);
    }

    const placement = scene.houseSprites[i];
    const houseSprite = placement.sprite;
    const x = houseSprite.x < 480 ? houseSprite.x + 52 : houseSprite.x - 52;
    const y = houseSprite.y + 6;
    const key =
      citizen.type === CitizenType.FriendlyNeighbor
        ? 'citizen-friendly'
        : citizen.type === CitizenType.PanickedRunner
          ? 'citizen-panicked'
          : 'citizen-armed';

    const sprite = scene.physics.add.sprite(x, y, key);
    sprite.setData('citizen', citizen);
    sprite.setImmovable(true);
    sprite.setDepth(4);
    sprite.setBounce(0);
    scene.citizenSprites.add(sprite);

    if (citizen.type === CitizenType.PanickedRunner) {
      scene.tweens.add({
        targets: sprite,
        x: x + (houseSprite.x < 480 ? 18 : -18),
        duration: 900 + i * 40,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }
  });
}

export function spawnHazards(scene: GameScene): void {
  scene.route.hazards.forEach((hazard, i) => {
    const x = 300 + ((i * 67) % 360);
    const y = 100 + i * 60;
    const sprite = scene.physics.add.staticSprite(x, y, `hazard-${hazard.type.toLowerCase()}`);
    sprite.setData('hazard', hazard);
    scene.hazardSprites.add(sprite);
  });
}

export function spawnPickups(scene: GameScene): void {
  scene.route.pickups.forEach((pickup, i) => {
    const x = 250 + ((i * 130) % 460);
    const y = 150 + i * 80;
    spawnPickupSprite(scene, pickup.type, x, y);
  });
}

export function spawnRouteNpcs(scene: GameScene): void {
  scene.route.npcSpawns.forEach((plan, i) => {
    const placement = scene.houseSprites[i % scene.houseSprites.length];
    const houseSprite = placement.sprite;
    const { x, y } = getNpcSpawnPosition(plan.spawnZone, houseSprite.x, houseSprite.y, i);
    const key = resolveNpcSpriteTextureKey(
      {
        faction: plan.definition.faction,
        role: plan.definition.role,
        state: plan.state,
        textureKey: plan.definition.textureKey,
      },
      scene.textures
    );

    if (plan.definition.faction === NpcFaction.Infected) {
      const sprite = spawnZombieSprite(
        scene,
        plan.definition.role === NpcRole.Runner
          ? ZombieType.Runner
          : plan.definition.role === NpcRole.Spitter
            ? ZombieType.Spitter
            : ZombieType.Shambler,
        x,
        y,
        Phaser.Math.FloatBetween(0, 1) < scene.getCurrentWaveSettings().eliteChance * 0.5,
        key
      );
      sprite.setData('npcPlan', plan);
      return;
    }

    const citizen = createCitizenFromPlan(plan.definition.faction, plan.state, x, y);
    const sprite = scene.physics.add.sprite(x, y, key);
    sprite.setData('npcPlan', plan);
    sprite.setData('citizen', citizen);
    sprite.setImmovable(true);
    sprite.setDepth(4);
    sprite.setBounce(0);
    scene.citizenSprites.add(sprite);

    if (!citizen.isStationary) {
      scene.tweens.add({
        targets: sprite,
        x: x + (houseSprite.x < 480 ? 18 : -18),
        duration: 900 + i * 40,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }
  });
}

export function spawnZombieWave(scene: GameScene): void {
  const { count, eliteChance } = scene.getCurrentWaveSettings();
  for (let i = 0; i < count; i++) {
    const x = Phaser.Math.Between(150, 810);
    const y = Phaser.Math.Between(-50, -10);
    const types = [ZombieType.Shambler, ZombieType.Runner, ZombieType.Spitter];
    const maxTypeIndex = Math.min(types.length - 1, Math.floor(scene.gameState.day / 2));
    const type = types[Phaser.Math.Between(0, maxTypeIndex)];
    spawnZombieSprite(scene, type, x, y, Phaser.Math.FloatBetween(0, 1) < eliteChance);
  }
}

export function scheduleZombieWave(scene: GameScene): void {
  if (scene.transitioning) return;
  const { interval } = scene.getCurrentWaveSettings();
  scene.time.delayedCall(interval, () => {
    if (scene.transitioning) return;
    spawnZombieWave(scene);
    scheduleZombieWave(scene);
  });
}

export function spawnZombieSprite(
  scene: GameScene,
  type: ZombieType,
  x: number,
  y: number,
  elite = false,
  textureKey = `zombie-${type.toLowerCase()}`,
  forcedId?: number
): Phaser.Physics.Arcade.Sprite {
  let zombie: Zombie;
  switch (type) {
    case ZombieType.Runner:
      zombie = createRunner(x, y);
      break;
    case ZombieType.Spitter:
      zombie = createSpitter(x, y);
      break;
    case ZombieType.Shambler:
    default:
      zombie = createShambler(x, y);
      break;
  }

  const sprite = scene.physics.add.sprite(x, y, textureKey);
  // Drag so a knockback impulse decays naturally while the zombie is
  // staggered (the homing force is skipped during stagger). Normal homing
  // re-sets velocity every frame, so drag only bites during the stun.
  const zbody = sprite.body as Phaser.Physics.Arcade.Body;
  zbody.setDrag(320, 320);
  const renderState: ZombieRenderState = {
    elite,
    id: forcedId ?? scene.nextZombieId++,
  };
  scene.nextZombieId = Math.max(scene.nextZombieId, renderState.id + 1);

  if (elite) {
    const eliteProfile = getEliteProfile(type, scene.gameState.day);
    zombie.hp = Math.ceil(zombie.hp * eliteProfile.healthMultiplier);
    zombie.speed *= eliteProfile.speedMultiplier;
    zombie.damage += eliteProfile.damageBonus;
    zombie.basePoints = Math.round(zombie.basePoints * eliteProfile.pointsMultiplier);
    sprite.setScale(eliteProfile.scale);
    sprite.setTint(eliteProfile.tint);
    renderState.eliteLabel = eliteProfile.label;
  }

  sprite.setData('zombie', zombie);
  sprite.setData('zombieRenderState', renderState);
  scene.zombieSprites.add(sprite);
  if (elite && renderState.eliteLabel) {
    const eliteProfile = getEliteProfile(type, scene.gameState.day);
    floatingText(
      scene,
      x,
      y - 22,
      renderState.eliteLabel.toUpperCase(),
      scene.getAlertColor(eliteProfile.tone),
      '12px'
    );
    if (scene.hud) {
      scene.maybeAnnounceElite(type);
    }
  }
  return sprite;
}

export function spawnPickupSprite(
  scene: GameScene,
  pickup: PickupType,
  x: number,
  y: number,
  forcedId?: number
): Phaser.Physics.Arcade.Sprite {
  const pickupModel = createPickup(x, y, pickup);
  const key =
    pickup === PickupType.NewspaperBundle
      ? 'pickup-newspaper'
      : pickup === PickupType.AmmoCrate
        ? 'pickup-ammo'
        : 'pickup-health';
  const sprite = scene.physics.add.staticSprite(x, y, key);
  sprite.setData('pickup', pickupModel);
  const pickupId = forcedId ?? scene.nextPickupId++;
  scene.nextPickupId = Math.max(scene.nextPickupId, pickupId + 1);
  sprite.setData('pickupId', pickupId);
  scene.pickupSprites.add(sprite);
  return sprite;
}

export function trySpawnKillDrop(scene: GameScene, x: number, y: number, elite: boolean): void {
  const { pickupDropChance } = scene.getCurrentWaveSettings();
  const pickupType = resolveCombatPickupDrop({
    activePickupCount: scene.pickupSprites.countActive(true),
    ammo: scene.player.rangedWeapon.ammo,
    baseDropChance: pickupDropChance,
    chanceRoll: Phaser.Math.FloatBetween(0, 1),
    difficulty: scene.gameState.difficulty,
    elite,
    killCount: scene.zombieKillCount,
    lastDropKillCount: scene.lastPickupDropKillCount,
    lives: scene.gameState.lives,
    papers: scene.player.paperCount,
    typeRoll: Phaser.Math.FloatBetween(0, 1),
  });
  if (!pickupType) return;

  scene.lastPickupDropKillCount = scene.zombieKillCount;
  spawnPickupSprite(scene, pickupType, x, y);
}

/* eslint-disable @typescript-eslint/unbound-method */
import Phaser from 'phaser';
import { GAME, TARGET_LABEL } from '../config/constants';
import { VEHICLE_STATS, WeaponSlot } from '../config/vehicles';
import type { Citizen } from '../entities/Citizen';

import type { Newspaper } from '../entities/Newspaper';
import { NewspaperState } from '../entities/Newspaper';
import type { NpcFaction, NpcState } from '../entities/Npc';
import type { PickupType } from '../entities/Pickup';
import type {
  DriverSnapshot,
  GunnerAction,
  GunnerActionType,
  ServerMessage,
  VersusMatchReason,
} from '../network/protocol';
import type { CoopRuntimeState } from '../network/runtime';
import { getCoopRuntimeState, getCoopSession } from '../network/runtime';
import type { MultiplayerSession } from '../network/MultiplayerSession';

import type { CombatAlertTone, CombatEncounter } from './combat-authorship';

import type { Zombie } from '../entities/Zombie';
import type { ZombieType } from '../entities/Zombie';
import type { MapConfig } from '../maps/MapConfig';
import { MAPS } from '../maps/MapConfig';
import type { Route } from '../maps/MapGenerator';
import { generateRoute } from '../maps/MapGenerator';
import { ComboTracker } from '../systems/ComboTracker';
import { DayManager } from '../systems/DayManager';
import type { GameState } from '../systems/GameState';
import { getOrCreateGameState } from '../systems/GameState';
import { ScoreManager } from '../systems/ScoreManager';
import { BC, BROADCAST_FONT } from '../ui/broadcast-styles';
import { resolveBroadcastViewportContext } from '../ui/broadcast-viewport';
import { HUD } from '../ui/HUD';
import { PauseMenu } from '../ui/PauseMenu';

import { TouchControls } from '../ui/TouchControls';
import { fadeIn, isTouchPrimary } from '../utils/animations';
import type { MeleeWeapon, RangedWeapon } from '../weapons/Weapon';
import { createMeleeWeapon, createRangedWeapon } from '../weapons/Weapon';
import { getRouteScrollSpeed, getVehicleControlProfile } from './arcade-rules';
import type { Render3DManager } from '../three/Render3DManager';
import type { createEnvironmentBridge } from '../three/bridges/EnvironmentBridge';
import type { createEffectsBridge } from '../three/bridges/EffectsBridge';
import type { AcidEvent, KillEvent } from '../three/bridges/EffectsBridge';
import type { PlayerBridge } from '../three/bridges/PlayerBridge';
import type { ZombieBridge } from '../three/bridges/ZombieBridge';
import type { CitizenBridge } from '../three/bridges/CitizenBridge';
import {
  initRender3DLayer as initRender3DLayerImpl,
  syncRender3DLayer as syncRender3DLayerImpl,
  destroyRender3DLayer as destroyRender3DLayerImpl,
} from '../three/renderSync';
import {
  getNpcSpawnOffset as getNpcSpawnOffsetImpl,
  getNpcSpawnPosition as getNpcSpawnPositionImpl,
  createCitizenFromPlan as createCitizenFromPlanImpl,
  getCurrentWaveSettings as getCurrentWaveSettingsImpl,
} from './spawning/SpawnPlanner';
import {
  spawnHouses as spawnHousesImpl,
  spawnCitizens as spawnCitizensImpl,
  spawnHazards as spawnHazardsImpl,
  spawnPickups as spawnPickupsImpl,
  spawnRouteNpcs as spawnRouteNpcsImpl,
  spawnZombieWave as spawnZombieWaveImpl,
  scheduleZombieWave as scheduleZombieWaveImpl,
  spawnZombieSprite as spawnZombieSpriteImpl,
  spawnPickupSprite as spawnPickupSpriteImpl,
  trySpawnKillDrop as trySpawnKillDropImpl,
} from './spawning/SceneSpawner';
import {
  throwNewspaper as throwNewspaperImpl,
  meleeAttack as meleeAttackImpl,
  rangedAttack as rangedAttackImpl,
  triggerBloodRush as triggerBloodRushImpl,
  spawnGoreBurst as spawnGoreBurstImpl,
  findZombieSpriteById as findZombieSpriteByIdImpl,
  applyKnockback as applyKnockbackImpl,
  isZombieStaggered as isZombieStaggeredImpl,
  onNewspaperHitCitizen as onNewspaperHitCitizenImpl,
  onCitizenContact as onCitizenContactImpl,
  onPickup as onPickupImpl,
  onHazardHit as onHazardHitImpl,
  onZombieContact as onZombieContactImpl,
  onNewspaperHitZombie as onNewspaperHitZombieImpl,
  startInvulnerability as startInvulnerabilityImpl,
} from './combat/CombatEffects';
import {
  awardZombieKill as awardZombieKillImpl,
  checkDelivery as checkDeliveryImpl,
} from './combat/CombatScoring';
import {
  isGunnerRole as isGunnerRoleImpl,
  isDriverRole as isDriverRoleImpl,
  isVersusMode as isVersusModeImpl,
  driverOwnsCombat as driverOwnsCombatImpl,
  bindCoopSession as bindCoopSessionImpl,
  handleCoopMessage as handleCoopMessageImpl,
  handleGunnerAction as handleGunnerActionImpl,
  updateGunnerControls as updateGunnerControlsImpl,
  pushDriverSnapshot as pushDriverSnapshotImpl,
  applyDriverSnapshot as applyDriverSnapshotImpl,
  sendGunnerAction as sendGunnerActionImpl,
  cycleGunnerTarget as cycleGunnerTargetImpl,
  updateGunnerTargetIndicator as updateGunnerTargetIndicatorImpl,
} from '../network/coopSync';
import {
  maybeTriggerRouteEncounter as maybeTriggerRouteEncounterImpl,
  launchEncounter as launchEncounterImpl,
  spawnEncounterGroup as spawnEncounterGroupImpl,
  maybeAnnounceElite as maybeAnnounceEliteImpl,
  getAlertColor as getAlertColorImpl,
  handleCoopDisconnect as handleCoopDisconnectImpl,
  endRoute as endRouteImpl,
} from './encounters/EncounterDirector';
import {
  updateVersusScoreboard as updateVersusScoreboardImpl,
  finishVersusMatch as finishVersusMatchImpl,
} from '../network/versusScoreboard';

export interface PlayerSprite extends Phaser.Physics.Arcade.Sprite {
  paperCount: number;
  meleeWeapon: MeleeWeapon;
  rangedWeapon: RangedWeapon;
}

export interface HousePlacement {
  house: ReturnType<typeof generateRoute>['houses'][number];
  sprite: Phaser.Physics.Arcade.Sprite;
}

export interface ZombieRenderState {
  elite: boolean;
  eliteLabel?: string;
  id: number;
}

export class GameScene extends Phaser.Scene {
  gameState!: GameState;
  scoreManager!: ScoreManager;
  dayManager!: DayManager;
  mapConfig!: MapConfig;
  route!: Route;
  hud!: HUD;
  pauseMenu!: PauseMenu;
  touchControls?: TouchControls;

  player!: PlayerSprite;
  cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  wasd!: Record<string, Phaser.Input.Keyboard.Key>;
  keys!: Record<string, Phaser.Input.Keyboard.Key>;

  zombieSprites!: Phaser.Physics.Arcade.Group;
  newspaperSprites!: Phaser.Physics.Arcade.Group;
  houseSprites: HousePlacement[] = [];
  citizenSprites!: Phaser.Physics.Arcade.Group;
  hazardSprites!: Phaser.Physics.Arcade.StaticGroup;
  pickupSprites!: Phaser.Physics.Arcade.StaticGroup;

  scrollSpeed = 0;
  deliveredCount = 0;
  controlProfile!: ReturnType<typeof getVehicleControlProfile>;
  worldY = 0;
  deliveries: boolean[] = [];
  transitioning = false;
  invulnerable = false;
  zombieKillCount = 0;
  lastTickerKillCount = 0;

  /** Optional 3D environment layer. Null unless FEATURE_FLAGS.render3d is on. */
  render3d: Render3DManager | null = null;
  envBridge = null as ReturnType<typeof createEnvironmentBridge> | null;
  effectsBridge = null as ReturnType<typeof createEffectsBridge> | null;
  playerBridge: PlayerBridge | null = null;
  zombieBridge: ZombieBridge | null = null;
  citizenBridge: CitizenBridge | null = null;
  comboTracker!: ComboTracker;
  /** Buffered kill events for the current frame (drained into the effects bridge). */
  pendingKillEvents: KillEvent[] = [];
  pendingAcidEvents: AcidEvent[] = [];
  /** Current combo tier captured at the last kill (0 = no combo). */
  lastComboTier = 0;
  subscriberTotal = 0;
  viewportContext = resolveBroadcastViewportContext(960, 540, false);
  nextZombieId = 1;
  nextPickupId = 1;
  nextSurgeKillThreshold = 0;
  coopRuntime: CoopRuntimeState | null = null;
  coopSession: MultiplayerSession | null = null;
  unsubscribeCoopMessage?: () => void;
  unsubscribeCoopClose?: () => void;
  lastSnapshotSentAt = 0;
  selectedTargetId: number | null = null;
  gunnerTargetText?: Phaser.GameObjects.Text;
  gunnerReticle?: Phaser.GameObjects.Graphics;
  nextRouteEncounterIndex = 0;
  lastPickupDropKillCount = -999;
  lastEliteAnnouncementAt = -9999;
  versusDriverScore = 0;
  versusRivalScore = 0;
  versusScoreText?: Phaser.GameObjects.Text;

  constructor() {
    super({ key: 'GameScene' });
  }

  create(): void {
    this.gameState = getOrCreateGameState(this.registry);
    this.scoreManager = new ScoreManager(this.gameState);
    this.dayManager = new DayManager();
    this.transitioning = false;
    this.coopRuntime = getCoopRuntimeState(this.registry);
    this.coopSession = getCoopSession(this.registry);
    this.lastSnapshotSentAt = 0;
    this.selectedTargetId = null;
    this.nextRouteEncounterIndex = 0;
    this.lastPickupDropKillCount = -999;
    this.lastEliteAnnouncementAt = -9999;
    this.versusDriverScore = 0;
    this.versusRivalScore = 0;
    this.versusScoreText = undefined;
    const { width, height } = this.cameras.main;
    const touchPrimary = isTouchPrimary();
    this.viewportContext = resolveBroadcastViewportContext(
      window.innerWidth,
      window.innerHeight,
      touchPrimary
    );

    const mapName = this.dayManager.getMapForDay(this.gameState.day);
    const mapConfig = MAPS[mapName];
    this.mapConfig = mapConfig;
    this.route = generateRoute(
      mapConfig,
      this.gameState.difficulty,
      this.gameState.day,
      this.gameState.subscribers
    );

    this.deliveries = new Array(this.route.houses.length).fill(false);
    this.deliveredCount = 0;
    this.worldY = 0;
    this.comboTracker = new ComboTracker();
    this.subscriberTotal = this.route.houses.filter(h => h.isSubscriber).length;
    this.nextZombieId = 1;
    this.nextPickupId = 1;
    this.nextSurgeKillThreshold = this.getCurrentWaveSettings().surgeThreshold;

    const vehicleStats = VEHICLE_STATS[this.gameState.vehicle];
    this.controlProfile = getVehicleControlProfile(this.gameState.vehicle);

    // Create physics groups
    this.zombieSprites = this.physics.add.group();
    this.newspaperSprites = this.physics.add.group();
    this.citizenSprites = this.physics.add.group();
    this.hazardSprites = this.physics.add.staticGroup();
    this.pickupSprites = this.physics.add.staticGroup();
    this.houseSprites = [];

    // Player
    const playerKey = `player-${this.gameState.vehicle.toLowerCase()}`;
    this.player = this.physics.add.sprite(480, 450, playerKey) as PlayerSprite;
    this.player.setCollideWorldBounds(true);
    this.player.paperCount = GAME.STARTING_PAPERS;

    const meleeConfig = vehicleStats.weapons[WeaponSlot.Melee];
    const rangedConfig = vehicleStats.weapons[WeaponSlot.Ranged];
    this.player.meleeWeapon = createMeleeWeapon(meleeConfig);
    this.player.rangedWeapon = createRangedWeapon(rangedConfig);

    // Road background — dark asphalt with texture.
    // Initialize the optional 3D layer FIRST so we know whether it is actually
    // active; only skip the 2D backdrop when the 3D world is genuinely
    // rendering. If WebGL is unavailable the 3D layer degrades to null and we
    // keep the 2D road so the playfield is never a black void (design P4.3).
    this.initRender3DLayer();
    if (this.render3d?.isActive()) {
      this.cameras.main.setBackgroundColor('rgba(0,0,0,0)');
    } else {
      this.cameras.main.setBackgroundColor('#2a2a2a');
    }
    fadeIn(this);

    // Road surface detail — skipped only when the 3D layer is active.
    if (!this.render3d?.isActive()) {
      const roadGfx = this.add.graphics();
      roadGfx.setDepth(-10);
      // Center road area
      roadGfx.fillStyle(0x3a3a3a, 1);
      roadGfx.fillRect(140, 0, 680, 540);
      // Road lane lines (dashed)
      roadGfx.fillStyle(0x5a5a3a, 0.4);
      for (let ly = 0; ly < 540; ly += 40) {
        roadGfx.fillRect(477, ly, 6, 24);
      }
      // Road edge markings
      roadGfx.fillStyle(0x4a4a35, 0.3);
      roadGfx.fillRect(140, 0, 3, 540);
      roadGfx.fillRect(817, 0, 3, 540);

      // Sidewalks with texture
      const sidewalkGfx = this.add.graphics();
      sidewalkGfx.setDepth(-10);
      sidewalkGfx.fillStyle(0x666660, 1);
      sidewalkGfx.fillRect(20, 0, 120, 540);
      sidewalkGfx.fillRect(820, 0, 120, 540);
      // Sidewalk cracks
      sidewalkGfx.fillStyle(0x555550, 0.6);
      for (let sy = 0; sy < 540; sy += 60) {
        sidewalkGfx.fillRect(20, sy, 120, 2);
      }
      // Grass/dirt edges
      const edgeGfx = this.add.graphics();
      edgeGfx.setDepth(-10);
      edgeGfx.fillStyle(0x2d4a2d, 0.6);
      edgeGfx.fillRect(0, 0, 20, 540);
      edgeGfx.fillRect(940, 0, 20, 540);
    }

    // Atmospheric vignette effect on edges
    const vignetteGfx = this.add.graphics();
    vignetteGfx.setDepth(50);
    vignetteGfx.fillStyle(0x000000, 0.3);
    vignetteGfx.fillRect(0, 0, 30, 540);
    vignetteGfx.fillRect(930, 0, 30, 540);
    vignetteGfx.fillStyle(0x000000, 0.15);
    vignetteGfx.fillRect(0, 0, 960, 15);
    vignetteGfx.fillRect(0, 525, 960, 15);

    // Place houses on both sides of street
    this.spawnHouses();
    this.spawnCitizens();

    // Place hazards
    this.spawnHazards();

    // Place pickups
    this.spawnPickups();

    // Place NPCs from the route planner
    this.spawnRouteNpcs();

    // Input (guard keyboard availability for touch-only devices)
    const kb = this.input.keyboard;
    if (kb) {
      this.cursors = kb.createCursorKeys();
      this.wasd = {
        W: kb.addKey('W'),
        A: kb.addKey('A'),
        S: kb.addKey('S'),
        D: kb.addKey('D'),
      };
      this.keys = {
        Q: kb.addKey('Q'),
        E: kb.addKey('E'),
        SPACE: kb.addKey('SPACE'),
        F: kb.addKey('F'),
        ESC: kb.addKey('ESC'),
      };
    }

    if (this.viewportContext.touchPrimary) {
      this.touchControls = new TouchControls(this, width, height, this.viewportContext.uiScale);
    }

    // HUD + Pause
    this.hud = new HUD(this, this.gameState, this.player.paperCount, this.player.rangedWeapon.ammo);
    this.hud.setDeliveryProgress(0, this.subscriberTotal);
    this.pauseMenu = new PauseMenu(this);
    if (this.isGunnerRole()) {
      this.gunnerReticle = this.add.graphics().setDepth(12);
      this.gunnerTargetText = this.add
        .text(28, 86, this.isVersusMode() ? TARGET_LABEL.RIVAL : TARGET_LABEL.DEFAULT, {
          fontFamily: BROADCAST_FONT,
          fontSize: '11px',
          fontStyle: '700',
          color: BC.TEXT,
          letterSpacing: 1.5,
        })
        .setDepth(60)
        .setScrollFactor(0);
    }
    if (this.isVersusMode()) {
      this.versusScoreText = this.add
        .text(width - 28, 86, '', {
          fontFamily: BROADCAST_FONT,
          fontSize: '11px',
          fontStyle: '700',
          color: BC.css.GOLD_GLOW,
          align: 'right',
          letterSpacing: 1.2,
        })
        .setOrigin(1, 0)
        .setDepth(60)
        .setScrollFactor(0);
    }
    this.bindCoopSession();

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.touchControls?.destroy();
      this.touchControls = undefined;
      this.unsubscribeCoopMessage?.();
      this.unsubscribeCoopClose?.();
      // Tear down the 3D layer (safe no-op when flag was off).
      this.destroyRender3DLayer();
    });

    if (!this.isGunnerRole()) {
      // Collisions
      this.physics.add.overlap(
        this.player,
        this.pickupSprites,
        this.onPickup as unknown as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
        undefined,
        this
      );
      this.physics.add.overlap(this.player, this.hazardSprites, this.onHazardHit, undefined, this);
      this.physics.add.overlap(
        this.player,
        this.zombieSprites,
        this.onZombieContact as unknown as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
        undefined,
        this
      );
      this.physics.add.overlap(
        this.newspaperSprites,
        this.zombieSprites,
        this.onNewspaperHitZombie as unknown as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
        undefined,
        this
      );
      this.physics.add.overlap(
        this.newspaperSprites,
        this.citizenSprites,
        this.onNewspaperHitCitizen as unknown as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
        undefined,
        this
      );
      this.physics.add.overlap(
        this.player,
        this.citizenSprites,
        this.onCitizenContact as unknown as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
        undefined,
        this
      );

      this.scheduleZombieWave();
    }
  }

  update(_time: number, delta: number): void {
    if (this.transitioning) return;
    if (this.pauseMenu.getIsVisible()) return;

    if (this.touchControls?.consumeAction('pause')) {
      this.pauseMenu.toggle();
      return;
    }

    if (this.keys?.ESC && Phaser.Input.Keyboard.JustDown(this.keys.ESC)) {
      this.pauseMenu.toggle();
      return;
    }

    if (this.isGunnerRole()) {
      this.updateGunnerControls();
      this.updateGunnerTargetIndicator();
      this.hud.setPaperCount(this.player.paperCount);
      this.hud.setAmmoCount(this.player.rangedWeapon.ammo);
      this.hud.update();
      this.updateVersusScoreboard();
      return;
    }

    const controlProfile = this.controlProfile;
    const speed = controlProfile.maxSpeed;

    // Movement
    let vx = 0;
    let vy = 0;
    if (this.cursors?.left.isDown || this.wasd?.A.isDown || this.touchControls?.isHeld('left'))
      vx = -speed;
    if (this.cursors?.right.isDown || this.wasd?.D.isDown || this.touchControls?.isHeld('right'))
      vx = speed;
    if (this.cursors?.up.isDown || this.wasd?.W.isDown || this.touchControls?.isHeld('up'))
      vy = -speed;
    if (this.cursors?.down.isDown || this.wasd?.S.isDown || this.touchControls?.isHeld('down'))
      vy = speed;

    const body = this.player.body as Phaser.Physics.Arcade.Body;
    const responsiveness =
      vx !== 0 || vy !== 0
        ? controlProfile.inputResponsiveness
        : controlProfile.coastResponsiveness;
    this.player.setVelocity(
      Phaser.Math.Linear(body.velocity.x, vx, responsiveness),
      Phaser.Math.Linear(body.velocity.y, vy, responsiveness)
    );

    // Auto scroll
    const targetScrollSpeed =
      getRouteScrollSpeed(this.gameState.day, this.deliveredCount, this.gameState.difficulty) *
      (delta / 1000);
    this.scrollSpeed = Phaser.Math.Linear(this.scrollSpeed, targetScrollSpeed, 0.08);
    this.worldY += this.scrollSpeed;

    // Feed the 3D environment bridge (no-op unless render3d flag is on).
    this.syncRender3DLayer(delta);

    // Throw newspaper left/right
    if (
      (this.keys?.Q && Phaser.Input.Keyboard.JustDown(this.keys.Q) && this.player.paperCount > 0) ||
      ((this.touchControls?.consumeAction('throwLeft') ?? false) && this.player.paperCount > 0)
    ) {
      this.throwNewspaper('left');
    }
    if (
      (this.keys?.E && Phaser.Input.Keyboard.JustDown(this.keys.E) && this.player.paperCount > 0) ||
      ((this.touchControls?.consumeAction('throwRight') ?? false) && this.player.paperCount > 0)
    ) {
      this.throwNewspaper('right');
    }

    // Melee attack
    if (
      this.driverOwnsCombat() &&
      ((this.keys?.SPACE && Phaser.Input.Keyboard.JustDown(this.keys.SPACE)) ||
        this.touchControls?.consumeAction('melee'))
    ) {
      this.meleeAttack();
    }

    // Ranged attack
    if (
      this.driverOwnsCombat() &&
      ((this.keys?.F && Phaser.Input.Keyboard.JustDown(this.keys.F)) ||
        this.touchControls?.consumeAction('ranged'))
    ) {
      this.rangedAttack();
    }

    // Update newspaper positions
    this.newspaperSprites.getChildren().forEach(obj => {
      const np = obj as Phaser.Physics.Arcade.Sprite;
      const data = np.getData('newspaper') as Newspaper;
      if (data.state === NewspaperState.Flying) {
        // Check if out of bounds
        if (np.x < -50 || np.x > 1010) {
          this.checkDelivery(np);
          np.destroy();
        }
      }
    });

    // Move zombies toward player (skip homing while staggered so a knockback
    // impulse actually gets to throw its weight around instead of being
    // instantly overridden by moveToObject).
    this.zombieSprites.getChildren().forEach(obj => {
      const sprite = obj as Phaser.Physics.Arcade.Sprite;
      const zombie = sprite.getData('zombie') as Zombie;
      if (!zombie || zombie.isDead()) {
        return;
      }
      if (this.isZombieStaggered(sprite)) return;
      this.physics.moveToObject(sprite, this.player, zombie.speed * 20);
    });

    // Check if route is complete (passed all houses)
    if (this.worldY > this.route.houses.length * 50 + 220 && !this.transitioning) {
      this.transitioning = true;
      this.endRoute();
    }

    // Update HUD
    this.hud.setPaperCount(this.player.paperCount);
    this.hud.setAmmoCount(this.player.rangedWeapon.ammo);
    this.hud.setIntensity(this.gameState.getAdaptiveMultiplier());
    this.hud.setCombo(
      this.comboTracker.count,
      this.comboTracker.remainingMs(this.time.now),
      this.comboTracker.windowMs
    );
    this.hud.update();
    this.updateVersusScoreboard();

    if (
      this.isDriverRole() &&
      this.coopRuntime?.peerConnected &&
      this.time.now - this.lastSnapshotSentAt >= 80
    ) {
      this.pushDriverSnapshot();
      this.lastSnapshotSentAt = this.time.now;
    }
  }

  /**
   * Initialize the optional 3D environment layer. Flag-gated: when
   * FEATURE_FLAGS.render3d is OFF this is a complete no-op (no renderer, no
   * scene, no bridge). Touching it must never alter 2D game state. Any failure
   * (e.g. WebGL unavailable) degrades gracefully to a 2D-only run (P4.3).
   */
  initRender3DLayer(): void {
    initRender3DLayerImpl(this);
  }

  /** Push per-frame 2D state into the 3D layer. No-op when the flag is off. */
  syncRender3DLayer(delta: number): void {
    syncRender3DLayerImpl(this, delta);
  }

  /** Tear down the 3D layer on scene shutdown. Safe no-op when the flag was off. */
  destroyRender3DLayer(): void {
    destroyRender3DLayerImpl(this);
  }

  throwNewspaper(direction: 'left' | 'right'): void {
    throwNewspaperImpl(this, direction);
  }

  meleeAttack(source: 'driver' | 'rival' = 'driver'): void {
    meleeAttackImpl(this, source);
  }

  rangedAttack(targetId?: number | null, source: 'driver' | 'rival' = 'driver'): void {
    rangedAttackImpl(this, targetId, source);
  }

  awardZombieKill(
    zombie: Zombie,
    sprite: Phaser.Physics.Arcade.Sprite,
    source: 'driver' | 'rival' = 'driver'
  ): void {
    awardZombieKillImpl(this, zombie, sprite, source);
  }

  checkDelivery(npSprite: Phaser.Physics.Arcade.Sprite): void {
    checkDeliveryImpl(this, npSprite);
  }

  onNewspaperHitCitizen(
    paperObj: Phaser.Types.Physics.Arcade.GameObjectWithBody,
    citizenObj: Phaser.Types.Physics.Arcade.GameObjectWithBody
  ): void {
    onNewspaperHitCitizenImpl(this, paperObj, citizenObj);
  }

  onCitizenContact(
    _player: Phaser.Types.Physics.Arcade.GameObjectWithBody,
    citizenObj: Phaser.Types.Physics.Arcade.GameObjectWithBody
  ): void {
    onCitizenContactImpl(this, _player, citizenObj);
  }

  onPickup(
    _player: Phaser.Types.Physics.Arcade.GameObjectWithBody,
    pickupObj: Phaser.Types.Physics.Arcade.GameObjectWithBody
  ): void {
    onPickupImpl(this, _player, pickupObj);
  }

  onHazardHit(): void {
    onHazardHitImpl(this);
  }

  onZombieContact(
    _player: Phaser.Types.Physics.Arcade.GameObjectWithBody,
    zombieObj: Phaser.Types.Physics.Arcade.GameObjectWithBody
  ): void {
    onZombieContactImpl(this, _player, zombieObj);
  }

  /**
   * Grants a brief post-hit invulnerability window so a single zombie/hazard
   * contact cannot drain all lives in consecutive overlap frames. The window
   * scales with vehicle stability (flimsier rides stay vulnerable longer).
   */
  startInvulnerability(stability: number): void {
    startInvulnerabilityImpl(this, stability);
  }

  onNewspaperHitZombie(
    npObj: Phaser.Types.Physics.Arcade.GameObjectWithBody,
    zombieObj: Phaser.Types.Physics.Arcade.GameObjectWithBody
  ): void {
    onNewspaperHitZombieImpl(this, npObj, zombieObj);
  }

  spawnHouses(): void {
    spawnHousesImpl(this);
  }

  spawnCitizens(): void {
    spawnCitizensImpl(this);
  }

  spawnHazards(): void {
    spawnHazardsImpl(this);
  }

  spawnPickups(): void {
    spawnPickupsImpl(this);
  }

  spawnRouteNpcs(): void {
    spawnRouteNpcsImpl(this);
  }

  getNpcSpawnPosition(
    spawnZone: string,
    houseX: number,
    houseY: number,
    index: number
  ): { x: number; y: number } {
    return getNpcSpawnPositionImpl(spawnZone, houseX, houseY, index);
  }

  getNpcSpawnOffset(spawnZone: string): number {
    return getNpcSpawnOffsetImpl(spawnZone);
  }

  createCitizenFromPlan(faction: NpcFaction, state: NpcState, x: number, y: number): Citizen {
    return createCitizenFromPlanImpl(faction, state, x, y);
  }

  spawnZombieWave(): void {
    spawnZombieWaveImpl(this);
  }

  scheduleZombieWave(): void {
    scheduleZombieWaveImpl(this);
  }

  getCurrentWaveSettings() {
    return getCurrentWaveSettingsImpl(
      this.gameState.day,
      this.gameState.difficulty,
      this.deliveredCount,
      this.zombieKillCount,
      this.gameState.getAdaptiveMultiplier()
    );
  }

  spawnZombieSprite(
    type: ZombieType,
    x: number,
    y: number,
    elite = false,
    textureKey = `zombie-${type.toLowerCase()}`,
    forcedId?: number
  ): Phaser.Physics.Arcade.Sprite {
    return spawnZombieSpriteImpl(this, type, x, y, elite, textureKey, forcedId);
  }

  spawnPickupSprite(
    pickup: PickupType,
    x: number,
    y: number,
    forcedId?: number
  ): Phaser.Physics.Arcade.Sprite {
    return spawnPickupSpriteImpl(this, pickup, x, y, forcedId);
  }

  trySpawnKillDrop(x: number, y: number, elite: boolean): void {
    trySpawnKillDropImpl(this, x, y, elite);
  }

  triggerBloodRush(): void {
    triggerBloodRushImpl(this);
  }

  spawnGoreBurst(x: number, y: number, intensity: number): void {
    spawnGoreBurstImpl(this, x, y, intensity);
  }

  isGunnerRole(): boolean {
    return isGunnerRoleImpl(this);
  }

  isDriverRole(): boolean {
    return isDriverRoleImpl(this);
  }

  isVersusMode(): boolean {
    return isVersusModeImpl(this);
  }

  driverOwnsCombat(): boolean {
    return driverOwnsCombatImpl(this);
  }

  bindCoopSession(): void {
    bindCoopSessionImpl(this);
  }

  handleCoopMessage(message: ServerMessage): void {
    handleCoopMessageImpl(this, message);
  }

  handleGunnerAction(action: GunnerAction): void {
    handleGunnerActionImpl(this, action);
  }

  updateGunnerControls(): void {
    updateGunnerControlsImpl(this);
  }

  pushDriverSnapshot(): void {
    pushDriverSnapshotImpl(this);
  }

  applyDriverSnapshot(snapshot: DriverSnapshot): void {
    applyDriverSnapshotImpl(this, snapshot);
  }

  sendGunnerAction(type: GunnerActionType): void {
    sendGunnerActionImpl(this, type);
  }

  cycleGunnerTarget(direction: 'next' | 'previous'): void {
    cycleGunnerTargetImpl(this, direction);
  }

  findZombieSpriteById(id: number): Phaser.Physics.Arcade.Sprite | null {
    return findZombieSpriteByIdImpl(this, id);
  }

  /**
   * Applies knockback + a short hit-stun to a zombie when struck by a weapon.
   * The `knockback` stat was defined per-weapon but previously never consumed;
   * wiring it here gives attacks real weight and the iconic arcade "juice" of
   * enemies being shoved back and briefly unable to re-home. Elites shrug off
   * most of the impulse (they are bigger/heavier), scaled by elite scale.
   */
  applyKnockback(sprite: Phaser.Physics.Arcade.Sprite, knockback: number): void {
    applyKnockbackImpl(this, sprite, knockback);
  }

  isZombieStaggered(sprite: Phaser.Physics.Arcade.Sprite): boolean {
    return isZombieStaggeredImpl(this, sprite);
  }

  updateGunnerTargetIndicator(): void {
    updateGunnerTargetIndicatorImpl(this);
  }

  maybeTriggerRouteEncounter(completedDeliveries: number): void {
    maybeTriggerRouteEncounterImpl(this, completedDeliveries);
  }

  launchEncounter(encounter: CombatEncounter): void {
    launchEncounterImpl(this, encounter);
  }

  spawnEncounterGroup(group: CombatEncounter['groups'][number]): void {
    spawnEncounterGroupImpl(this, group);
  }

  maybeAnnounceElite(type: ZombieType): void {
    maybeAnnounceEliteImpl(this, type);
  }

  getAlertColor(tone: CombatAlertTone): string {
    return getAlertColorImpl(tone);
  }

  updateVersusScoreboard(): void {
    updateVersusScoreboardImpl(this);
  }

  finishVersusMatch(reason: VersusMatchReason): void {
    finishVersusMatchImpl(this, reason);
  }

  handleCoopDisconnect(reason: string): void {
    handleCoopDisconnectImpl(this, reason);
  }

  endRoute(): void {
    endRouteImpl(this);
  }
}

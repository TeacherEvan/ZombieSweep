import type Phaser from 'phaser';
import { FEATURE_FLAGS } from '../config/featureFlags';
import type { Citizen } from '../entities/Citizen';
import type { Zombie } from '../entities/Zombie';
import type { GameScene } from '../scenes/GameScene';
import { prefersReducedMotion } from '../utils/animations';
import { Render3DManager } from './Render3DManager';
import { createEnvironmentBridge, type EnvironmentBridgeSource } from './bridges/EnvironmentBridge';
import { createEffectsBridge, type EffectsBridgeSource } from './bridges/EffectsBridge';
import { PlayerBridge, type PlayerSourceItem } from './bridges/PlayerBridge';
import { ZombieBridge } from './bridges/ZombieBridge';
import { CitizenBridge } from './bridges/CitizenBridge';

/**
 * Initialize the optional 3D environment layer. Flag-gated: when
 * FEATURE_FLAGS.render3d is OFF this is a complete no-op (no renderer, no
 * scene, no bridge). Touching it must never alter 2D game state. Any failure
 * (e.g. WebGL unavailable) degrades gracefully to a 2D-only run (P4.3).
 */
export function initRender3DLayer(scene: GameScene): void {
  if (!FEATURE_FLAGS.render3d) return;
  try {
    const { width, height } = scene.cameras.main;
    const reducedMotion = prefersReducedMotion();
    scene.render3d = new Render3DManager({
      viewWidth: width,
      viewHeight: height,
      reducedMotion,
      // Mount the 3D canvas behind the (transparent) Phaser canvas so the world
      // shows through and the HUD paints on top (design P3/T3).
      mount: document.getElementById('app'),
    });
    scene.render3d.create();
    // When the 3D layer owns the world backdrop, make the Phaser camera
    // transparent so the 3D scene shows through (the opaque 2D road graphics
    // are skipped below). HUD/overlays still draw on this canvas. Guarded so
    // non-Phaser camera stubs (tests) don't trip the wiring.
    scene.cameras.main.setBackgroundColor?.('rgba(0,0,0,0)');
    const threeScene = scene.render3d.getScene();
    if (threeScene) {
      scene.envBridge = createEnvironmentBridge(
        threeScene,
        scene.render3d.getConfig(),
        reducedMotion
      );
      scene.envBridge.create();
      scene.envBridge.setEnabled(true);

      scene.effectsBridge = createEffectsBridge(
        threeScene,
        scene.render3d.getConfig(),
        reducedMotion
      );
      scene.effectsBridge.create();
      scene.effectsBridge.setEnabled(true);

      scene.playerBridge = new PlayerBridge(threeScene, scene.render3d.getConfig());
      scene.playerBridge.setEnabled(true);

      scene.zombieBridge = new ZombieBridge(threeScene, scene.render3d.getConfig());
      scene.zombieBridge.setEnabled(true);

      scene.citizenBridge = new CitizenBridge(threeScene, scene.render3d.getConfig());
      scene.citizenBridge.setEnabled(true);
    }
  } catch (err) {
    console.warn('[GameScene] 3D layer init failed — continuing in 2D only.', err);
    scene.render3d = null;
    scene.envBridge = null;
    scene.effectsBridge = null;
    scene.playerBridge = null;
    scene.zombieBridge = null;
    scene.citizenBridge = null;
  }
}

/** Push per-frame 2D state into the 3D layer. No-op when the flag is off. */
export function syncRender3DLayer(scene: GameScene, delta: number): void {
  if (!scene.envBridge) {
    // Flag OFF: nothing consumes the kill buffer, so drain it each frame to
    // avoid unbounded growth over a session.
    scene.pendingKillEvents = [];
    scene.pendingAcidEvents = [];
    scene.lastComboTier = 0;
    return;
  }
  const cam = scene.cameras.main;
  const hazards = scene.hazardSprites.getChildren().map(obj => {
    const sprite = obj as Phaser.Physics.Arcade.Sprite;
    const h = sprite.getData('hazard');
    // Pass the STABLE Phaser sprite as `sprite` (not a fresh wrapper literal)
    // so the hazard bridge keys on it across frames and reuses the mesh.
    return {
      hazardType: h.type,
      sprite,
    };
  });
  const source: EnvironmentBridgeSource[] = [
    {
      houses: scene.houseSprites.map(hp => ({
        house: { type: hp.house.type },
        sprite: hp.sprite,
      })),
      worldY: scene.worldY,
      hazards,
    },
  ];
  scene.envBridge.update({
    source,
    host: scene.render3d!.getScene()!,
    cam: { scrollX: cam.scrollX, scrollY: cam.scrollY, zoom: cam.zoom },
  });

  // Effects: projectiles (live sprites) + buffered kill bursts + combo tier.
  if (scene.effectsBridge) {
    const projectiles = scene.newspaperSprites.getChildren().map(obj => {
      const np = obj as Phaser.Physics.Arcade.Sprite;
      return { x: np.x, y: np.y, angle: (np.angle * Math.PI) / 180 };
    });
    const effectsSource: EffectsBridgeSource = {
      projectiles,
      killEvents: scene.pendingKillEvents,
      acidEvents: scene.pendingAcidEvents,
      comboTier: scene.lastComboTier,
      vehicleType: scene.gameState.vehicle,
    };
    scene.effectsBridge.update({
      source: [effectsSource],
      host: scene.render3d!.getScene()!,
      cam: { scrollX: cam.scrollX, scrollY: cam.scrollY, zoom: cam.zoom },
    });
  }

  if (scene.playerBridge && scene.player) {
    // Pass the stable player sprite itself as `sprite` (not a fresh wrapper),
    // so the bridge's key is stable across frames and the 3D mesh persists.
    const playerItem: PlayerSourceItem = {
      vehicle: scene.gameState.vehicle,
      sprite: scene.player,
    };
    scene.playerBridge.update({
      source: [playerItem],
      host: scene.render3d!.getScene()!,
      cam: { scrollX: cam.scrollX, scrollY: cam.scrollY, zoom: cam.zoom },
      dt: delta,
    });
  }

  if (scene.zombieBridge && scene.zombieSprites) {
    interface ZombieRenderState {
      elite?: boolean;
      id: number;
      eliteLabel?: string;
    }
    const zombies = scene.zombieSprites.getChildren().map(obj => {
      const sprite = obj as Phaser.Physics.Arcade.Sprite;
      const z = sprite.getData('zombie') as Zombie;
      const renderState = sprite.getData('zombieRenderState') as ZombieRenderState;
      // Pass the STABLE Phaser sprite itself as `sprite` (not a fresh wrapper
      // literal). The bridge keys on this object; a per-frame wrapper would
      // give a new key every tick and force a full mesh teardown/rebuild.
      return {
        type: z.type,
        elite: !!renderState?.elite,
        sprite,
      };
    });
    scene.zombieBridge.update({
      source: zombies,
      host: scene.render3d!.getScene()!,
      cam: { scrollX: cam.scrollX, scrollY: cam.scrollY, zoom: cam.zoom },
      dt: delta,
    });
  }

  if (scene.citizenBridge && scene.citizenSprites) {
    const citizens = scene.citizenSprites.getChildren().map(obj => {
      const sprite = obj as Phaser.Physics.Arcade.Sprite;
      const c = sprite.getData('citizen') as Citizen;
      // Stable Phaser sprite as the key (see zombie bridge note above).
      return {
        type: c.type,
        sprite,
      };
    });
    scene.citizenBridge.update({
      source: citizens,
      host: scene.render3d!.getScene()!,
      cam: { scrollX: cam.scrollX, scrollY: cam.scrollY, zoom: cam.zoom },
      dt: delta,
    });
  }

  // P4.2: feed the live 2D camera shake offset into the 3D ortho camera so
  // the 3D view shakes in sync. Phaser stores the live offset in the private
  // shakeEffect._offsetX/_offsetY; read defensively (no public accessor).
  const shake = (cam as unknown as { shakeEffect?: { _offsetX?: number; _offsetY?: number } })
    .shakeEffect;
  scene.render3d?.setCameraShake?.(shake?._offsetX ?? 0, shake?._offsetY ?? 0);

  scene.render3d!.update(delta);
}

/** Tear down the 3D layer on scene shutdown. Safe no-op when the flag was off. */
export function destroyRender3DLayer(scene: GameScene): void {
  if (scene.envBridge) {
    scene.envBridge.teardown();
    scene.envBridge = null;
  }
  if (scene.effectsBridge) {
    scene.effectsBridge.teardown();
    scene.effectsBridge = null;
  }
  if (scene.playerBridge) {
    scene.playerBridge.teardown();
    scene.playerBridge = null;
  }
  if (scene.zombieBridge) {
    scene.zombieBridge.teardown();
    scene.zombieBridge = null;
  }
  if (scene.citizenBridge) {
    scene.citizenBridge.teardown();
    scene.citizenBridge = null;
  }
  scene.pendingKillEvents = [];
  scene.pendingAcidEvents = [];
  scene.lastComboTier = 0;
  scene.render3d?.teardown();
  scene.render3d = null;
}

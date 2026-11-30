import { fadeToScene } from '../utils/animations';
import type { GameScene } from '../scenes/GameScene';
import type { VersusMatchReason } from './protocol';
import { createVersusMatchResult } from './versus-rules';
import { mergeCoopRuntimeState } from './runtime';

export function updateVersusScoreboard(scene: GameScene): void {
  if (!scene.isVersusMode() || !scene.versusScoreText) return;

  scene.versusDriverScore = scene.gameState.score;
  scene.versusScoreText.setText(
    `DRIVER ${scene.versusDriverScore}\nRIVAL ${scene.versusRivalScore}`
  );
}

export function finishVersusMatch(scene: GameScene, reason: VersusMatchReason): void {
  const result = createVersusMatchResult(scene.gameState.score, scene.versusRivalScore, reason);
  mergeCoopRuntimeState(scene.registry, {
    phase: 'linked',
    statusMessage: 'Versus round complete. Return to the relay room for another match.',
  });
  if (scene.isDriverRole()) {
    scene.coopSession?.send({
      type: 'host-finish-match',
      result,
    });
  }
  fadeToScene(scene, 'GameOverScene', { versusResult: result });
}

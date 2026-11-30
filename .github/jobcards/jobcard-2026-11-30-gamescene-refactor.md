# JobCard — GameScene.ts multi-folder refactor (2026-11-30)

## Summary

Resume the partial `2026-09-10-bigfile-ZombieSweep-GameScene.ts.md` plan: OBJ-001..004 are closed; OBJ-005 (reduce 2,128 → <=1,064 lines) and OBJ-006..012 (type-hardening) were blocked on budget. This card executes the plan's own recommended next step: dispatch `surgical-orchestration` workers per sub-module in parallel.

## Blueprint (`agentplan`)

```agentplan
@META id=BP-2026-1130-01|repo=ZombieSweep|head=93b3dad|branch=main
@STACK ts5+node20|npm|vitest|github-actions
@GATE build=npm run build|test=npm test|lint=npm run lint|types=npx tsc --noEmit -p tsconfig.build.json|test3d=npm run test:3d
@ENTRY Phaser scene bootstrap|src/main.ts
@FACT F1 GameScene.ts is 2128 lines; always-resident core (imports+interfaces+fields+create/update) is ~574 lines|src/scenes/GameScene.ts:1-574
@FACT F2 all 55 extractable methods live in GS:575-2128 across 5 clusters (3D, combat, spawning, coop, encounters)|src/scenes/GameScene.ts:575-2128
@FACT F3 thin one-line delegating wrappers keep test-visible private-by-name methods and Phaser overlap callbacks alive|src/scenes/invuln-window.test.ts:70-90
@FACT F4 tests stub scene fields live; extracted fns must use `scene.field` not snapshotted copies|src/scenes/GameScene.3d-integration.test.ts:148-191
@FACT F5 sprite identity is keyed on the original sprite object; no fresh wrappers per frame|src/three/bridges/ZombieBridge.ts:38
@FACT F6 kill/acid/combo buffers are aliased into EffectsBridge and deliberately not drained|src/scenes/GameScene.ts:669-671
@FACT F7 foundation makes all fields+methods public and exports the 3 module interfaces; behavior-neutral|src/scenes/GameScene.ts:112-174
@RISK R1 renaming/removing test-visible methods breaks invuln/knockback/3d tests and detaches collisions|blast=narrow
@RISK R2 module-cached field copies miss live test stubs and rebuild meshes|blast=wide
@RISK R3 deferred callbacks must read mutable scene fields (transitioning/invulnerable)|blast=wide
@RISK R4 versus score attribution + forced entity IDs must stay atomic|blast=wide
@GAP G1 coop snapshot handling has no direct tests; highest-risk cluster|conf=high|checked=src/network/*.test.ts
@DONE D1 pure rules already extracted in arcade-rules.ts / combat-authorship.ts / versus-rules.ts|src/scenes/arcade-rules.ts
@BAN .env|*.pem|server/*|package.json|package-lock.json|dist/*|todos.db

@JOB J0 [X] scope=src/scenes/GameScene.ts|goal=make fields+methods public, export interfaces|needs=F7|gate=types
@JOB J1 [/] scope=src/three/renderSync.ts|goal=extract 3D init/sync/destroy (GS:575-778)|needs=F4,F5,F6|gate=types
@JOB J2 [/] scope=src/scenes/spawning/|goal=extract 14 spawn methods (GS:1210-1569)|needs=F3,F4|gate=types
@JOB J3 [ ] scope=src/scenes/combat/|goal=extract 17 combat methods (GS:780-1208,1541-1569,1895-1933)|needs=J1,J2|gate=types
@JOB J4 [ ] scope=src/network/coopSync.ts + src/scenes/encounters/ + src/network/versusScoreboard.ts|goal=extract coop/encounter/versus methods (GS:1571-2128)|needs=J3|gate=types
@JOB J5 [ ] scope=src/scenes/GameScene.ts|goal=replace bodies with one-line delegating wrappers + imports|needs=J1,J2,J3,J4|gate=build,test,test3d,lint
@SEQ J0 -> J1 par J2 -> J3 -> J4 -> J5
@EXIT all JOB=[X] && wc -l GameScene.ts <= 1064 && GATE(build)=0 && GATE(test)=0 && GATE(test3d)=0 && GATE(lint)=0 && 2+2 review composed
```

## Baseline

- `npm run build`: PASS
- `npm run lint`: PASS
- `npm test`: 532/535 PASS — 3 pre-existing localStorage failures in `GameState.test.ts` (2) + `GameState.adaptive.test.ts` (1); environment-related, out of scope.
- `npm run test:3d`: same 3 pre-existing failures.
- `GameScene.ts`: 2,128 lines.

## Verification log

(append evidence per objective as jobs land)

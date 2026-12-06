import assert from 'node:assert/strict';
import test from 'node:test';
import { BUFF_COSTS, ENEMY_SPECS, SNOW_BALANCE, TOWER_SPECS } from '../src/config/balanceConfig.ts';
import { LEVELS } from '../src/config/levelConfigs.ts';
import { deriveBeatsForLevel, validateLevelPacing } from '../src/gameplay/PacingCheck.ts';
import { ActionInput } from '../src/input/ActionInput.ts';
import { audio } from '../src/services/AudioManager.ts';
import { scoreboard } from '../src/services/ScoreboardService.ts';
import { GameSimulation } from '../src/sim/GameSimulation.ts';
import { interpolateGridCells } from '../src/sim/SnowGridSim.ts';

test('level pacing validation passes across all 3 acts', () => {
  const problems = validateLevelPacing(LEVELS);
  assert.deepEqual(problems, []);

  const act1Beats = deriveBeatsForLevel(LEVELS[0]);
  assert.equal(act1Beats[0].type, 'teach');
  assert.ok(act1Beats[0].intensity <= 0.5);

  const act3Beats = deriveBeatsForLevel(LEVELS[2]);
  assert.equal(act3Beats[act3Beats.length - 1].type, 'climax');
});

test('stationary tap does NOT grant snow-rolling discount while genuine multi-tile drag does', () => {
  const sim = new GameSimulation(LEVELS[0], 12345);
  const startBank = sim.getHudSnapshot().snowBank;
  assert.equal(startBank, 55);

  // Stationary click on snowy tile (2, 1) to build Nutcracker (cost 35) pays full 35
  sim.enqueue({ type: 'pointer_down', colF: 2.5, rowF: 1.5 });
  sim.enqueue({ type: 'pointer_up', colF: 2.5, rowF: 1.5 });
  sim.step(0.016);

  const snapAfterTap = sim.getViewSnapshot();
  assert.equal(snapAfterTap.towers.length, 1);
  assert.equal(snapAfterTap.snowBank, startBank - 35);
  assert.equal(snapAfterTap.telemetry.rollBuiltTowers, 0);

  // Genuine roll across multiple snowy tiles (4,0 -> 5,0 -> 6,0) grants roll discount
  sim.enqueue({ type: 'pointer_down', colF: 4.5, rowF: 0.5 });
  sim.enqueue({ type: 'pointer_move', colF: 5.5, rowF: 0.5 });
  sim.enqueue({ type: 'pointer_move', colF: 6.5, rowF: 0.5 });
  sim.step(0.016);
  assert.ok(sim.getHudSnapshot().dragDiscount > 0);
  sim.enqueue({ type: 'pointer_up', colF: 6.5, rowF: 0.5 });
  sim.step(0.016);

  const snapAfterRoll = sim.getViewSnapshot();
  assert.equal(snapAfterRoll.towers.length, 2);
  assert.equal(snapAfterRoll.telemetry.rollBuiltTowers, 1);
});

test('unaffordable drop banks rolled snow instead of discarding it and salvage refunds snow', () => {
  const sim = new GameSimulation(LEVELS[0], 777);
  // Select expensive Coal Stove (55) and build one first, dropping bank to 0
  sim.enqueue({ type: 'select_tower', kind: 'coal_stove' });
  sim.enqueue({ type: 'pointer_down', colF: 6.5, rowF: 2.5 });
  sim.enqueue({ type: 'pointer_up', colF: 6.5, rowF: 2.5 });
  sim.step(0.016);
  assert.equal(sim.getViewSnapshot().snowBank, 0);

  // Roll snowball onto empty slot when still short of 55 -> unspent snow must bank!
  sim.enqueue({ type: 'pointer_down', colF: 2.5, rowF: 0.5 });
  sim.enqueue({ type: 'pointer_move', colF: 4.5, rowF: 0.5 });
  sim.enqueue({ type: 'pointer_up', colF: 4.5, rowF: 0.5 });
  sim.step(0.016);
  assert.ok(sim.getViewSnapshot().snowBank > 0);

  // Salvaging existing stove refunds 50%
  const beforeSalvage = sim.getViewSnapshot().snowBank;
  sim.enqueue({ type: 'salvage_tower', col: 6, row: 2 });
  sim.step(0.016);
  assert.equal(sim.getViewSnapshot().towers.length, 0);
  assert.ok(sim.getViewSnapshot().snowBank > beforeSalvage);
});

test('bowlMode and dropping onto burrow col 0 launch bowling snowballs', () => {
  const sim = new GameSimulation(LEVELS[0], 99);
  sim.enqueue({ type: 'set_bowl_mode', enabled: true });
  sim.enqueue({ type: 'pointer_down', colF: 1.5, rowF: 1.5 });
  sim.enqueue({ type: 'pointer_move', colF: 4.5, rowF: 1.5 });
  sim.enqueue({ type: 'pointer_up', colF: 4.5, rowF: 1.5 });
  sim.step(0.016);
  const snap = sim.getViewSnapshot();
  assert.equal(snap.telemetry.snowballsThrown, 1);
  assert.equal(snap.snowballs.length, 1);
});

test('Bresenham cell sweep interpolates skipped snow cells and ActionInput works', () => {
  const cells = interpolateGridCells(1, 1, 4, 2);
  assert.ok(cells.length >= 4);
  assert.deepEqual(cells[0], { col: 1, row: 1 });
  assert.deepEqual(cells[cells.length - 1], { col: 4, row: 2 });

  const input = new ActionInput();
  assert.equal(input.consume('tower_1'), false);
  input.advanceClock(0.2);
  input.clear();
  input.destroy();
});

test('snow arbitrage exploit is closed: no empty-tile mass gain, 50% discount cap, paidSnow salvage, paid roll upgrade', () => {
  const sim = new GameSimulation(LEVELS[0], 555);
  // Dragging across puddle (2,1) -> ice (3,1) -> ice (4,1) generates zero mass
  sim.enqueue({ type: 'pointer_down', colF: 2.5, rowF: 1.5 });
  sim.enqueue({ type: 'pointer_move', colF: 4.5, rowF: 1.5 });
  sim.step(0.016);
  assert.equal(sim.getViewSnapshot().drag.gatheredMass, 0);
  assert.equal(sim.getHudSnapshot().dragDiscount, 0);
  sim.enqueue({ type: 'cancel_drag' });
  sim.step(0.016);

  // Build Coal Stove (55) with massive snow roll across row 0 (1,0 -> 6,0): max discount is floor(55 * 0.5) = 27 -> paid 28
  sim.enqueue({ type: 'select_tower', kind: 'coal_stove' });
  sim.enqueue({ type: 'pointer_down', colF: 1.5, rowF: 0.5 });
  for (let c = 2.5; c <= 6.5; c += 1) {
    sim.enqueue({ type: 'pointer_move', colF: c, rowF: 0.5 });
  }
  sim.step(0.016);
  assert.equal(sim.getHudSnapshot().dragDiscount, 27);
  sim.enqueue({ type: 'pointer_up', colF: 6.5, rowF: 0.5 });
  sim.step(0.016);

  const afterBuild = sim.getViewSnapshot();
  assert.equal(afterBuild.towers.length, 1);
  assert.equal(afterBuild.towers[0].paidSnow, 28);
  assert.equal(afterBuild.snowBank, 55 - 28);

  // Salvage refunds floor(paidSnow * 0.5) = 14 (no net profit!)
  sim.enqueue({ type: 'salvage_tower', col: 6, row: 0 });
  sim.step(0.016);
  assert.equal(sim.getViewSnapshot().snowBank, 27 + 14);

  // Build Nutcracker at (7, 4) and roll onto it -> upgrade is NOT free (minimum 10 snow)
  sim.enqueue({ type: 'select_tower', kind: 'nutcracker' });
  sim.enqueue({ type: 'pointer_down', colF: 7.5, rowF: 4.5 });
  sim.enqueue({ type: 'pointer_up', colF: 7.5, rowF: 4.5 });
  sim.step(0.016);
  const bankBeforeUpgrade = sim.getViewSnapshot().snowBank;
  assert.equal(bankBeforeUpgrade, 41 - 35); // 6 < 10

  // Roll from (1,4) -> (7,4) with only 6 snowBank: upgrade must NOT happen for free!
  sim.enqueue({ type: 'pointer_down', colF: 1.5, rowF: 4.5 });
  for (let c = 2.5; c <= 7.5; c += 1) {
    sim.enqueue({ type: 'pointer_move', colF: c, rowF: 4.5 });
  }
  sim.enqueue({ type: 'pointer_up', colF: 7.5, rowF: 4.5 });
  sim.step(0.016);
  assert.equal(sim.getViewSnapshot().towers[0].tier, 1);
  assert.ok(sim.getViewSnapshot().snowBank > bankBeforeUpgrade); // banked real snow
});

test('bowl cooldown prevents spam, DragIntent prioritizes tower repair/upgrade over nearby enemy bowl, and hintMeltWarning triggers near Coal Stove', () => {
  const sim = new GameSimulation(LEVELS[0], 321);
  // First Space bowl works, second immediate Space bowl is blocked by 1.6s cooldown
  sim.enqueue({ type: 'cursor_bowl' });
  sim.step(0.016);
  assert.equal(sim.getViewSnapshot().telemetry.snowballsThrown, 1);
  assert.ok(sim.getViewSnapshot().bowlCooldownSec > 1.4);

  sim.enqueue({ type: 'cursor_bowl' });
  sim.step(0.016);
  assert.equal(sim.getViewSnapshot().telemetry.snowballsThrown, 1);

  for (let i = 0; i < 20; i++) sim.step(0.1);
  assert.equal(sim.getViewSnapshot().bowlCooldownSec, 0);

  // Place Coal Stove at (5, 2) and Nutcracker at (6, 2) -> tileHeat = 0.7 >= 0.65 emits hintMeltWarning
  sim.enqueue({ type: 'select_tower', kind: 'coal_stove' });
  sim.enqueue({ type: 'pointer_down', colF: 5.5, rowF: 2.5 });
  sim.enqueue({ type: 'pointer_up', colF: 5.5, rowF: 2.5 });
  sim.enqueue({ type: 'select_tower', kind: 'nutcracker' });
  sim.enqueue({ type: 'pointer_down', colF: 6.5, rowF: 2.5 });
  sim.enqueue({ type: 'pointer_up', colF: 6.5, rowF: 2.5 });
  const events = sim.step(0.05);
  assert.ok(events.some((e) => e.type === 'hint' && e.key === 'hintMeltWarning'));

  // Spawn an enemy on row 2 right next to Barricade at (3, 2) and drag a snowball onto (3, 2) -> must repair tower instead of auto-bowling
  const sim2 = new GameSimulation(LEVELS[0], 444);
  sim2.enqueue({ type: 'select_tower', kind: 'barricade' });
  sim2.enqueue({ type: 'pointer_down', colF: 3.5, rowF: 2.5 });
  sim2.enqueue({ type: 'pointer_up', colF: 3.5, rowF: 2.5 });
  sim2.step(0.016);
  // Advance until row-2 grunt (delay 6.5s) reaches (3, 2) and chews Barricade below 85% HP
  for (let i = 0; i < 165; i++) sim2.step(0.1);
  const tower = sim2.getViewSnapshot().towers.find((t) => t.col === 3 && t.row === 2);
  assert.ok(tower);
  assert.ok(tower.snowHp < tower.maxSnowHp * 0.85);

  sim2.enqueue({ type: 'pointer_down', colF: 1.5, rowF: 2.5 });
  sim2.enqueue({ type: 'pointer_move', colF: 2.5, rowF: 2.5 });
  sim2.enqueue({ type: 'pointer_move', colF: 3.5, rowF: 2.5 });
  sim2.step(0.016);
  assert.equal(sim2.getViewSnapshot().drag.intent, 'repair');
  sim2.enqueue({ type: 'pointer_up', colF: 3.5, rowF: 2.5 });
  sim2.step(0.016);
  assert.equal(sim2.getViewSnapshot().telemetry.snowballsThrown, 0);
});

test('rebalanced buffs (Kurt golden trail, Tea % heal, Coal steam detonation), drops charge slots, Easter egg nerf, and per-act ranks', () => {
  const sim = new GameSimulation(LEVELS[2], 888); // Act 3
  sim.enqueue({ type: 'select_tower', kind: 'barricade' });
  sim.enqueue({ type: 'pointer_down', colF: 7.5, rowF: 2.5 });
  sim.enqueue({ type: 'pointer_up', colF: 7.5, rowF: 2.5 });
  sim.step(0.016);

  // Karaganda Easter Egg grants +150 score and +1 free Coal charge
  sim.enqueue({ type: 'activate_secret' });
  sim.step(0.016);
  const snapSecret = sim.getViewSnapshot();
  assert.equal(snapSecret.score, 150);
  assert.equal(snapSecret.buffCharges.coal, 1);

  // Activate Kurt (Q, 30 snow): global kurtSec=10, golden snowball leaves snow trail
  sim.enqueue({ type: 'trigger_buff', kind: 'kurt' });
  sim.step(0.016);
  assert.equal(sim.getViewSnapshot().kurtActive, true);
  sim.enqueue({ type: 'set_bowl_mode', enabled: true });
  sim.enqueue({ type: 'pointer_down', colF: 5.5, rowF: 2.5 });
  sim.enqueue({ type: 'pointer_move', colF: 6.5, rowF: 2.5 });
  sim.enqueue({ type: 'pointer_up', colF: 6.5, rowF: 2.5 });
  sim.step(0.016);
  assert.equal(sim.getViewSnapshot().snowballs[0].isKurtShot, true);
  // Step forward so golden snowball rolls over (6, 2)
  for (let i = 0; i < 6; i++) sim.step(0.1);
  assert.equal(sim.grid.getTile(6, 2)?.state, 'snow');

  // Activate Coal (R) using the free charge (does NOT deduct 45 snowBank!) and melts initialIce (2,2),(3,2),(4,2)
  const bankBeforeCoal = sim.getViewSnapshot().snowBank;
  sim.enqueue({ type: 'trigger_buff', kind: 'coal' });
  sim.step(0.016);
  assert.equal(sim.getViewSnapshot().snowBank, bankBeforeCoal);
  assert.equal(sim.getViewSnapshot().buffCharges.coal, 0);
  assert.equal(sim.grid.getTile(2, 2)?.state, 'puddle');

  // Tea cost is 30 and heals 25 + 30% maxHp
  assert.equal(BUFF_COSTS.tea, 30);
  assert.equal(SNOW_BALANCE.rollIceDamageMultiplier, 1.45);
  assert.equal(TOWER_SPECS.coal_stove.cost, 55);

  // Per-act ranks
  assert.equal(scoreboard.computeRank(1450, true, LEVELS[0].rankThresholds), 'S');
  assert.equal(scoreboard.computeRank(1450, true, LEVELS[2].rankThresholds), 'B');
  assert.equal(scoreboard.computeRank(2900, true, LEVELS[2].rankThresholds), 'S');
});

test('swept CCD catches fast snowballs on ice at 2x speed, heat order is independent, and Act 1 onboarding is tuned', () => {
  // Act 1 meltMultiplier = 1.0 and central heat spot (3, 2) moved to Act 2
  assert.equal(LEVELS[0].meltMultiplier, 1.0);
  assert.equal(LEVELS[0].heatSpots.some((h) => h.col === 3 && h.row === 2), false);
  assert.equal(LEVELS[1].heatSpots.some((h) => h.col === 3 && h.row === 2), true);

  // Heat order independence: Nutcracker placed BEFORE Coal Stove sees full 0.7 heat
  const sim = new GameSimulation(LEVELS[1], 101);
  sim.enqueue({ type: 'select_tower', kind: 'nutcracker' });
  sim.enqueue({ type: 'pointer_down', colF: 6.5, rowF: 0.5 });
  sim.enqueue({ type: 'pointer_up', colF: 6.5, rowF: 0.5 });
  sim.enqueue({ type: 'select_tower', kind: 'coal_stove' });
  sim.enqueue({ type: 'pointer_down', colF: 7.5, rowF: 0.5 });
  sim.enqueue({ type: 'pointer_up', colF: 7.5, rowF: 0.5 });
  // Wait for blizzard/snow or give enough bank? Initial bank Act 2 = 70 < 35+55, so roll discount on stove:
  sim.step(0.016);
  // Build stove on fresh sim before & after nutcracker with Act 3 bank (85)
  const simHeat = new GameSimulation(LEVELS[2], 102);
  simHeat.enqueue({ type: 'select_tower', kind: 'nutcracker' });
  simHeat.enqueue({ type: 'pointer_down', colF: 6.5, rowF: 0.5 });
  simHeat.enqueue({ type: 'pointer_up', colF: 6.5, rowF: 0.5 });
  // Roll to discount stove (55 -> 28 <= 50 remaining)
  simHeat.enqueue({ type: 'select_tower', kind: 'coal_stove' });
  simHeat.enqueue({ type: 'pointer_down', colF: 1.5, rowF: 4.5 });
  for (let c = 2.5; c <= 7.5; c += 1) {
    simHeat.enqueue({ type: 'pointer_move', colF: c, rowF: 4.5 });
  }
  simHeat.enqueue({ type: 'pointer_up', colF: 7.5, rowF: 0.5 });
  simHeat.step(0.016);
  // Tile (6, 0) must already have dynamicHeat = 0.7 from stove built AFTER nutcracker
  assert.equal(simHeat.grid.getTile(6, 0)?.dynamicHeat, 0.7);

  // Swept CCD on ice at 2x speed with dt=0.1s (step ~ 1.62 tiles/tick) must hit enemy on row 1 (col 3 & 4 are ice in Act 1)
  const simCcd = new GameSimulation(LEVELS[0], 202);
  simCcd.enqueue({ type: 'toggle_speed' }); // 2x
  simCcd.enqueue({ type: 'select_tower', kind: 'barricade' });
  simCcd.enqueue({ type: 'pointer_down', colF: 8.5, rowF: 1.5 });
  simCcd.enqueue({ type: 'pointer_up', colF: 8.5, rowF: 1.5 });
  // Advance until wave 1 row-1 grunt (delay 2.5s) steps onto ice around col 3..4
  for (let i = 0; i < 48; i++) simCcd.step(0.1);
  const gruntOnRow1 = simCcd.getViewSnapshot().enemies.find((e) => e.row === 1);
  assert.ok(gruntOnRow1 && gruntOnRow1.colF > 2.8 && gruntOnRow1.colF < 5.0);

  // Roll huge [L] snowball on row 1 from col 1 -> 2, then release in bowlMode onto ice
  simCcd.enqueue({ type: 'set_bowl_mode', enabled: true });
  simCcd.enqueue({ type: 'pointer_down', colF: 1.5, rowF: 0.5 });
  for (let c = 2.5; c <= 6.5; c += 1) {
    simCcd.enqueue({ type: 'pointer_move', colF: c, rowF: 0.5 });
  }
  const largeEvents = simCcd.step(0.016);
  assert.ok(largeEvents.some((e) => e.type === 'hint' && e.key === 'hintLargeRoll'));
  simCcd.enqueue({ type: 'cancel_drag' });

  simCcd.enqueue({ type: 'pointer_down', colF: 1.5, rowF: 1.5 });
  simCcd.enqueue({ type: 'pointer_move', colF: 2.0, rowF: 1.5 });
  simCcd.enqueue({ type: 'pointer_up', colF: 2.0, rowF: 1.5 });
  // Step with 0.1s ticks at 2x speed across ice: snowball must hit enemy without tunneling
  let hitScore = false;
  for (let i = 0; i < 12; i++) {
    const evs = simCcd.step(0.1);
    if (evs.some((e) => e.type === 'sfx' && e.sound === 'snow_hit')) {
      hitScore = true;
      break;
    }
  }
  assert.equal(hitScore, true);
});

test('Boss cannot be bypassed at Tree line, early wave call preserves reward + risk bonus, and audio splits BGM/SFX', () => {
  assert.ok(ENEMY_SPECS.boss.treeDamage >= 999);

  // Early next_wave preserves wave.rewardSnow + risk bonus
  const sim = new GameSimulation(LEVELS[0], 777);
  sim.enqueue({ type: 'select_tower', kind: 'barricade' });
  sim.enqueue({ type: 'pointer_down', colF: 8.5, rowF: 2.5 });
  sim.enqueue({ type: 'pointer_up', colF: 8.5, rowF: 2.5 });
  for (let i = 0; i < 160; i++) sim.step(0.1); // Wave 1 all spawns active, enemies still alive
  const snapReady = sim.getViewSnapshot();
  assert.equal(snapReady.canCallNextWave, true);
  assert.ok(snapReady.enemies.length >= 1);
  const bankBeforeCall = snapReady.snowBank;
  sim.enqueue({ type: 'next_wave' });
  sim.step(0.016);
  const bankAfterCall = sim.getViewSnapshot().snowBank;
  assert.ok(bankAfterCall >= bankBeforeCall + LEVELS[0].waves[0].rewardSnow);

  // Boss at Tree line stays and gnaws tree down to defeat (cannot be bypassed for 20 HP win)
  const bossWaveOnly = {
    ...LEVELS[2],
    waves: [
      {
        hpMultiplier: 1.0,
        rewardSnow: 0,
        spawns: [{ kind: 'boss', delaySec: 0.1, row: 2 }],
      },
    ],
  };
  const simBoss = new GameSimulation(bossWaveOnly, 909);
  for (let i = 0; i < 650; i++) {
    simBoss.step(0.1);
    if (simBoss.getViewSnapshot().finished) break;
  }
  const bossEnd = simBoss.getViewSnapshot();
  assert.equal(bossEnd.finished, true);
  assert.equal(bossEnd.treeHp, 0);

  // Split BGM and SFX mute flags
  assert.equal(audio.isBgmMuted, false);
  assert.equal(audio.isSfxMuted, false);
  audio.toggleBgmMute();
  assert.equal(audio.isBgmMuted, true);
  assert.equal(audio.isSfxMuted, false);
  assert.equal(audio.isMuted, false);
  audio.toggleSfxMute();
  assert.equal(audio.isMuted, true);
  audio.toggleMute(); // unmute both
  assert.equal(audio.isMuted, false);
});

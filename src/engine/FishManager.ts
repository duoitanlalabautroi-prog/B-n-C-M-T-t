import { ARENA } from './types.ts';
import type { FishEntity, FishSpeciesKey, FishStormState, FishTier, GameConfig } from './types.ts';

const SPECIES_BASE_RADIUS: Record<FishSpeciesKey, number> = {
  clown: 19,
  neon: 16,
  reef: 24,
  puffer: 30,
  turtle: 34,
  ray: 38,
  angler: 42,
  boss: 68,
};

const SPECIES_DISPLAY_NAMES: Record<FishSpeciesKey, string> = {
  clown: 'Cá Hề',
  neon: 'Cá Neon Vàng',
  reef: 'Cá Xanh Đuôi Vàng',
  puffer: 'Cá Nóc',
  turtle: 'Rùa Biển',
  ray: 'Cá Đuối',
  angler: 'Cá Đèn Lồng',
  boss: 'Cá Mập Vàng Kho Báu',
};

export type FishResetMode = 'quick' | 'wave' | 'full';

export class FishManager {
  public fishes: FishEntity[] = [];
  public spawnCooldown = 0.5;
  public bossTimer = 30;
  public bossWarningTimer = 0;
  public storm: FishStormState = {
    active: false,
    remainingSec: 0,
    cooldownSec: 45,
  };
  private nextFishId = 1;

  public resetMatchTimers(config: GameConfig): void {
    this.fishes = [];
    this.spawnCooldown = 0.4;
    this.bossTimer = config.bossIntervalSec;
    this.bossWarningTimer = 0;
    this.storm = {
      active: false,
      remainingSec: 0,
      cooldownSec: config.fishStorm.cooldownBetweenSec,
    };
    this.seedInitialOcean(config);
  }

  public seedInitialOcean(config: GameConfig): void {
    this.fishes = [];
    for (let i = 0; i < 11; i++) {
      const tier = this.pickRandomTier(config, false);
      const tierCfg = config.fishTiers[tier];
      const species = this.pickSpeciesFromTier(tierCfg.speciesPool);
      const fromLeft = i % 2 === 0;
      const x = ARENA.WIDTH * (0.12 + Math.random() * 0.76);
      const y = ARENA.PLAY_TOP + 36 + Math.random() * (ARENA.PLAY_BOTTOM - ARENA.PLAY_TOP - 72);
      const speed = this.randRange(tierCfg.speedMin, tierCfg.speedMax);
      const dir = fromLeft ? 1 : -1;
      const hp = Math.round(this.randRange(tierCfg.hpMin, tierCfg.hpMax));
      this.fishes.push(
        this.createFish(
          tier,
          species,
          x,
          y,
          dir * speed,
          (Math.random() - 0.5) * 22,
          hp,
          tierCfg.reward,
          tierCfg.sizeScale,
          speed,
          i * 0.7
        )
      );
    }
  }

  public startFishStorm(config: GameConfig, customDurationSec?: number): void {
    this.storm.active = true;
    this.storm.remainingSec =
      customDurationSec && customDurationSec > 0 ? customDurationSec : config.fishStorm.durationSec;
    this.spawnCooldown = 0.05;
    // Immediately surge schools from multiple sides
    for (let i = 0; i < 4; i++) {
      this.spawnWave(config, false, true);
    }
  }

  public stopFishStorm(config: GameConfig): void {
    this.storm.active = false;
    this.storm.remainingSec = 0;
    this.storm.cooldownSec = config.fishStorm.cooldownBetweenSec;
  }

  public resetFishes(mode: FishResetMode, config: GameConfig): number {
    this.fishes = [];
    if (mode === 'quick') {
      for (let i = 0; i < 4; i++) {
        this.spawnWave(config, false, false);
      }
    } else if (mode === 'wave') {
      for (let i = 0; i < 7; i++) {
        this.spawnWave(config, false, true);
      }
    } else if (mode === 'full') {
      this.spawnCooldown = 0.2;
      this.bossTimer = config.bossIntervalSec;
      this.bossWarningTimer = 0;
      this.storm = {
        active: false,
        remainingSec: 0,
        cooldownSec: config.fishStorm.cooldownBetweenSec,
      };
      this.seedInitialOcean(config);
      for (let i = 0; i < 3; i++) {
        this.spawnWave(config, false, false);
      }
    }
    return this.fishes.length;
  }

  public spawnBoss(config: GameConfig): FishEntity {
    const tierCfg = config.fishTiers[5];
    const fromLeft = Math.random() < 0.5;
    const radius = SPECIES_BASE_RADIUS.boss * (config.bossSizeScale || tierCfg.sizeScale);
    const x = fromLeft ? -radius - 40 : ARENA.WIDTH + radius + 40;
    const y = (ARENA.PLAY_TOP + ARENA.PLAY_BOTTOM) / 2 + (Math.random() - 0.5) * 160;
    const speed = this.randRange(tierCfg.speedMin, tierCfg.speedMax);
    const dir = fromLeft ? 1 : -1;
    const boss = this.createFish(
      5,
      'boss',
      x,
      y,
      dir * speed,
      (Math.random() - 0.5) * 14,
      config.bossHp || Math.round(this.randRange(tierCfg.hpMin, tierCfg.hpMax)),
      config.bossReward || tierCfg.reward,
      config.bossSizeScale || tierCfg.sizeScale,
      speed,
      0
    );
    this.fishes.push(boss);
    this.bossWarningTimer = 3.5;
    return boss;
  }

  public spawnWave(config: GameConfig, forceBoss: boolean, isStormWave: boolean): void {
    if (forceBoss) {
      this.spawnBoss(config);
      return;
    }

    const tier = this.pickRandomTier(config, isStormWave || this.storm.active);
    const tierCfg = config.fishTiers[tier];
    const species = this.pickSpeciesFromTier(tierCfg.speciesPool);

    const fromLeft = Math.random() < 0.5;
    const safeTop = ARENA.PLAY_TOP + 38;
    const safeBottom = ARENA.PLAY_BOTTOM - 38;
    const baseY = safeTop + (0.1 + Math.random() * 0.8) * (safeBottom - safeTop);
    const baseRadius = SPECIES_BASE_RADIUS[species] * tierCfg.sizeScale;
    const baseX = fromLeft ? -baseRadius - 32 : ARENA.WIDTH + baseRadius + 32;

    const speed = this.randRange(tierCfg.speedMin, tierCfg.speedMax) * (isStormWave ? 1.18 : 1);
    const driftAngle = (Math.random() - 0.5) * 0.28;
    const dir = fromLeft ? 1 : -1;
    const vx = Math.cos(driftAngle) * speed * dir;
    const vy = Math.sin(driftAngle) * speed;

    const schoolCount =
      tier === 1
        ? (isStormWave ? 5 : 3) + Math.floor(Math.random() * 3)
        : tier === 2
          ? (isStormWave ? 3 : 2) + Math.floor(Math.random() * 2)
          : 1;

    for (let i = 0; i < schoolCount; i++) {
      const offsetX = -dir * i * (baseRadius * 2.15);
      const offsetY = (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * (baseRadius * 1.25);
      const hp = Math.round(this.randRange(tierCfg.hpMin, tierCfg.hpMax));
      this.fishes.push(
        this.createFish(
          tier,
          species,
          baseX + offsetX,
          Math.max(safeTop, Math.min(safeBottom, baseY + offsetY)),
          vx,
          vy,
          hp,
          tierCfg.reward,
          tierCfg.sizeScale,
          speed,
          i * 0.5
        )
      );
    }
  }

  public step(
    dt: number,
    config: GameConfig
  ): { bossSpawned: boolean; stormStarted: boolean; stormEnded: boolean } {
    let bossSpawned = false;
    let stormStarted = false;
    let stormEnded = false;

    if (this.bossWarningTimer > 0) {
      this.bossWarningTimer = Math.max(0, this.bossWarningTimer - dt);
    }

    // Fish Storm lifecycle
    if (this.storm.active) {
      this.storm.remainingSec -= dt;
      if (this.storm.remainingSec <= 0) {
        this.stopFishStorm(config);
        stormEnded = true;
      }
    } else if (config.fishStorm.autoEnabled) {
      this.storm.cooldownSec -= dt;
      if (this.storm.cooldownSec <= 0) {
        this.startFishStorm(config);
        stormStarted = true;
      }
    }

    // Boss cycle
    const bossAlive = this.fishes.some((f) => f.tier === 5 && !f.dead);
    if (!bossAlive) {
      this.bossTimer -= dt;
      if (this.bossTimer <= 0) {
        this.bossTimer = config.bossIntervalSec;
        this.spawnBoss(config);
        bossSpawned = true;
      }
    }

    // Spawn waves
    const cap = this.storm.active ? config.fishStorm.maxFishCount : config.maxFishes;
    const rateMult = this.storm.active ? Math.max(1, config.fishStorm.spawnRateMultiplier) : 1;
    this.spawnCooldown -= dt;
    if (this.spawnCooldown <= 0 && this.fishes.length < cap) {
      this.spawnWave(config, false, this.storm.active);
      this.spawnCooldown = Math.max(0.18, config.spawnIntervalSec / rateMult);
    }

    // Smooth swimming movement
    const safeTop = ARENA.PLAY_TOP + 26;
    const safeBottom = ARENA.PLAY_BOTTOM - 26;
    for (let i = this.fishes.length - 1; i >= 0; i--) {
      const f = this.fishes[i];
      f.phase += dt;
      if (f.hitFlash > 0) f.hitFlash = Math.max(0, f.hitFlash - dt);

      if (f.dead) {
        f.koTimer += dt;
        if (f.koTimer >= 0.32) {
          this.fishes.splice(i, 1);
        }
        continue;
      }

      // Smooth curved steering & subtle speed modulation
      const curAngle = Math.atan2(f.vy, f.vx);
      const targetTurn = Math.sin(f.phase * 0.9 + f.id) * f.turnRate;
      const nextAngle = curAngle + targetTurn * dt;
      const speedMod = 1 + Math.sin(f.phase * 1.4 + f.id * 0.7) * 0.12;
      const spd = f.speedBase * speedMod;

      f.vx = Math.cos(nextAngle) * spd;
      f.vy = Math.sin(nextAngle) * spd;

      f.x += f.vx * dt;
      f.y += (f.vy + Math.sin(f.phase * f.wobbleFreq) * f.wobbleAmp) * dt;

      // Soft vertical boundary bounce (smooth turn inward, never jerky snap)
      if (f.y < safeTop) {
        f.y = safeTop;
        if (f.vy < 0) f.vy = Math.abs(f.vy);
      } else if (f.y > safeBottom) {
        f.y = safeBottom;
        if (f.vy > 0) f.vy = -Math.abs(f.vy);
      }

      if (f.x < -240 || f.x > ARENA.WIDTH + 240) {
        this.fishes.splice(i, 1);
      }
    }

    return { bossSpawned, stormStarted, stormEnded };
  }

  private createFish(
    tier: FishTier,
    species: FishSpeciesKey,
    x: number,
    y: number,
    vx: number,
    vy: number,
    hp: number,
    reward: number,
    sizeScale: number,
    speedBase: number,
    phaseOffset: number
  ): FishEntity {
    const radius = SPECIES_BASE_RADIUS[species] * sizeScale;
    return {
      id: this.nextFishId++,
      tier,
      species,
      name: SPECIES_DISPLAY_NAMES[species],
      x,
      y,
      vx,
      vy,
      turnRate: species === 'boss' ? 0.08 : species === 'ray' ? 0.24 : 0.18,
      speedBase,
      radius,
      hp,
      maxHp: hp,
      reward,
      phase: phaseOffset || Math.random() * Math.PI * 2,
      wobbleAmp: species === 'boss' ? 7 : species === 'turtle' ? 9 : 16,
      wobbleFreq: species === 'clown' || species === 'neon' ? 3.2 : 1.7,
      hitFlash: 0,
      dead: false,
      koTimer: 0,
      killedBy: null,
      assistDamageByTeam: {},
    };
  }

  private pickRandomTier(config: GameConfig, isStorm: boolean): FishTier {
    const tiers: FishTier[] = [1, 2, 3, 4];
    const weights = tiers.map((t) =>
      Math.max(0, isStorm ? config.fishStorm.tierWeights[t] ?? 0 : config.fishTiers[t].spawnWeight)
    );
    const total = weights.reduce((a, b) => a + b, 0);
    if (total <= 0) return 1;
    let roll = Math.random() * total;
    for (let i = 0; i < tiers.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return tiers[i];
    }
    return 1;
  }

  private pickSpeciesFromTier(pool: FishSpeciesKey[]): FishSpeciesKey {
    if (!pool || pool.length === 0) return 'clown';
    return pool[Math.floor(Math.random() * pool.length)];
  }

  private randRange(min: number, max: number): number {
    return min + Math.random() * Math.max(0, max - min);
  }
}

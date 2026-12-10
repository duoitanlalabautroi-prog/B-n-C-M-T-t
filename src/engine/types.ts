export type TeamId = 0 | 1 | 2 | 3;

export type MatchPhase = 'lobby' | 'playing' | 'paused' | 'quiz' | 'gameover';

export type QuizPhase = 'QUIZ_ACTIVE' | 'STEAL_PHASE' | 'STEAL_ANSWER' | 'RESOLVED';

export type QuestionType = 'mc' | 'short';
export type QuestionDifficulty = 'easy' | 'medium' | 'hard';
export type QuestionStatus = 'unused' | 'selected' | 'used';

export type FishTier = 1 | 2 | 3 | 4 | 5;
export type FishSpeciesKey = 'clown' | 'neon' | 'reef' | 'puffer' | 'turtle' | 'ray' | 'angler' | 'boss';

export type ClientRole = 'team0' | 'team1' | 'team2' | 'team3' | 'projector' | 'admin';

export interface WeaponSpec {
  level: 1 | 2 | 3 | 4;
  cost: number;
  damage: number;
  speed: number;
  cooldown: number;
  netRadius: number;
  bulletRadius: number;
}

export interface FishTierConfig {
  tier: FishTier;
  label: string;
  hpMin: number;
  hpMax: number;
  sizeScale: number;
  reward: number;
  speedMin: number;
  speedMax: number;
  spawnWeight: number;
  speciesPool: FishSpeciesKey[];
}

export interface MilestoneConfigItem {
  value: number;
  enabled: boolean;
  reward: number;
  timeLimitSec: number;
}

export interface FishStormConfig {
  durationSec: number;
  spawnRateMultiplier: number;
  maxFishCount: number;
  autoEnabled: boolean;
  cooldownBetweenSec: number;
  tierWeights: Record<FishTier, number>;
}

export interface CombatConfig {
  attackCost: number;
  attackCooldownSec: number;
  stunChance: number;
  stunDurationSec: number;
  drainMin: number;
  drainMax: number;
  maxBombs: number;
  bombDropChance: number;
  bombStunDurationSec: number;
  bombDrainMin: number;
  bombDrainMax: number;
  protectionDurationSec: number;
}

export interface QuizConfig {
  primaryTimeSec: number;
  stealClaimTimeSec: number;
  stealAnswerTimeSec: number;
  correctReward: number;
  superWeaponDurationSec: number;
  stealNoAnswerPenalty: number;
  autoPresentOnMilestone: boolean;
  selfGradeMode: boolean;
}

export interface GameConfig {
  roomId: string;
  startingBalance: number;
  matchDurationSec: number;
  gameSpeed: number;
  maxFishes: number;
  spawnIntervalSec: number;
  bossIntervalSec: number;
  bossHp: number;
  bossReward: number;
  bossSizeScale: number;
  superWeaponDamage: number;
  superWeaponCost: number;
  superWeaponFreeFire: boolean;
  superWeaponDurationSec: number;
  sweepSpeedRad: number;
  sweepAngleDeg: number;
  teamNames: [string, string, string, string];
  teamAutoSweep: [boolean, boolean, boolean, boolean];
  weapons: Record<1 | 2 | 3 | 4, WeaponSpec>;
  fishTiers: Record<FishTier, FishTierConfig>;
  milestones: MilestoneConfigItem[];
  combat: CombatConfig;
  quiz: QuizConfig;
  fishStorm: FishStormConfig;
}

export interface TeamState {
  id: TeamId;
  name: string;
  colorPrimary: string;
  colorSecondary: string;
  colorGlow: string;
  edge: 'top' | 'bottom';
  x: number;
  y: number;
  baseAngle: number;
  angleOffset: number;
  sweepDir: 1 | -1;
  autoSweep: boolean;
  /** Unified primary resource: AMMUNITION === SCORE */
  balance: number;
  weaponLevel: 1 | 2 | 3 | 4;
  cooldown: number;
  recoil: number;
  superWeaponTimer: number;
  stunTimer: number;
  protectionTimer: number;
  attackCooldownTimer: number;
  bombs: number;
  fishCaught: number;
  bossesKilled: number;
  correctAnswers: number;
  attacksSent: number;
  attacksReceived: number;
  assistDamage: number;
  achievedMilestones: number[];
  connected: boolean;
  lastSeenAt: number;
}

export interface FishEntity {
  id: number;
  tier: FishTier;
  species: FishSpeciesKey;
  name: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  turnRate: number;
  speedBase: number;
  radius: number;
  hp: number;
  maxHp: number;
  reward: number;
  phase: number;
  wobbleAmp: number;
  wobbleFreq: number;
  hitFlash: number;
  dead: boolean;
  koTimer: number;
  killedBy: TeamId | null;
  assistDamageByTeam: Record<number, number>;
}

export interface BulletEntity {
  id: number;
  teamId: TeamId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  radius: number;
  damage: number;
  netRadius: number;
  isSuper: boolean;
  level: 1 | 2 | 3 | 4;
}

export interface NetEntity {
  id: number;
  teamId: TeamId;
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  color: string;
  isSuper: boolean;
}

export interface BombFlight {
  id: number;
  fromTeamId: TeamId;
  toTeamId: TeamId;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  progress: number;
  duration: number;
}

export interface QuizQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  imageUrl?: string;
  options: [string, string, string, string];
  correctIndex: number;
  shortAnswer?: string;
  explanation?: string;
  topic: string;
  difficulty: QuestionDifficulty;
  timeLimitSec: number;
  status: QuestionStatus;
}

export interface MilestoneTriggerRequest {
  id: string;
  teamId: TeamId;
  teamName: string;
  milestoneValue: number;
  reward: number;
  timeLimitSec: number;
  createdAt: number;
}

export interface QuizSession {
  id: string;
  triggerTeamId: TeamId;
  activeTeamId: TeamId | null;
  milestoneValue: number;
  reward: number;
  question: QuizQuestion;
  phase: QuizPhase;
  timer: number;
  paused: boolean;
  eliminatedOptions: number[];
  submittedShortText?: string;
  winnerTeamId: TeamId | null;
  isCorrect: boolean;
  selectedOption: number | null;
}

export interface EventLogEntry {
  id: number;
  ts: number;
  category: 'match' | 'combat' | 'quiz' | 'storm' | 'admin' | 'network';
  message: string;
}

export interface FishStormState {
  active: boolean;
  remainingSec: number;
  cooldownSec: number;
}

export interface RoomSnapshot {
  roomId: string;
  phase: MatchPhase;
  matchTimeRemaining: number;
  bossTimer: number;
  bossWarningTimer: number;
  fishStorm: FishStormState;
  config: GameConfig;
  teams: TeamState[];
  fishes: FishEntity[];
  bullets: BulletEntity[];
  milestoneQueue: MilestoneTriggerRequest[];
  activeQuiz: QuizSession | null;
  bombsInFlight: BombFlight[];
  eventLog: EventLogEntry[];
  serverTime: number;
}

export interface ArenaConstants {
  WIDTH: number;
  HEIGHT: number;
  PLAY_TOP: number;
  PLAY_BOTTOM: number;
}

export const ARENA: ArenaConstants = {
  WIDTH: 1440,
  HEIGHT: 900,
  PLAY_TOP: 108,
  PLAY_BOTTOM: 792,
};

export const TEAM_PALETTES: Record<
  TeamId,
  { name: string; primary: string; secondary: string; glow: string; net: string; edge: 'top' | 'bottom'; x: number; y: number; baseAngle: number }
> = {
  0: {
    name: 'Đội Đỏ',
    primary: '#ff4757',
    secondary: '#ff9f9f',
    glow: 'rgba(255, 71, 87, 0.68)',
    net: '#ff6b81',
    edge: 'top',
    x: 340,
    y: 120,
    baseAngle: Math.PI / 2,
  },
  1: {
    name: 'Đội Xanh Dương',
    primary: '#2e90ff',
    secondary: '#93c5fd',
    glow: 'rgba(46, 144, 255, 0.68)',
    net: '#38bdf8',
    edge: 'top',
    x: 1100,
    y: 120,
    baseAngle: Math.PI / 2,
  },
  2: {
    name: 'Đội Vàng',
    primary: '#ffc312',
    secondary: '#fef08a',
    glow: 'rgba(255, 195, 18, 0.68)',
    net: '#fde047',
    edge: 'bottom',
    x: 340,
    y: 780,
    baseAngle: -Math.PI / 2,
  },
  3: {
    name: 'Đội Xanh Lá',
    primary: '#22c55e',
    secondary: '#86efac',
    glow: 'rgba(34, 197, 94, 0.68)',
    net: '#4ade80',
    edge: 'bottom',
    x: 1100,
    y: 780,
    baseAngle: -Math.PI / 2,
  },
};

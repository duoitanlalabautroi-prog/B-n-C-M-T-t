import type { GameConfig, MatchPhase, TeamState } from './types.ts';

export class MatchManager {
  public phase: MatchPhase = 'lobby';
  public matchTimeRemaining: number;
  public endReason = '';
  public pausedFromPhase: MatchPhase = 'playing';

  constructor(config: GameConfig) {
    this.matchTimeRemaining = config.matchDurationSec;
  }

  public startMatch(config: GameConfig): void {
    this.phase = 'playing';
    this.matchTimeRemaining = config.matchDurationSec;
    this.endReason = '';
  }

  public pause(): boolean {
    if (this.phase !== 'playing' && this.phase !== 'quiz') return false;
    this.pausedFromPhase = this.phase;
    this.phase = 'paused';
    return true;
  }

  public resume(): boolean {
    if (this.phase !== 'paused') return false;
    this.phase = this.pausedFromPhase === 'quiz' ? 'quiz' : 'playing';
    return true;
  }

  public enterQuiz(): void {
    if (this.phase === 'playing') {
      this.phase = 'quiz';
    }
  }

  public exitQuizToPlaying(): void {
    if (this.phase === 'quiz') {
      this.phase = 'playing';
    }
  }

  public finishMatch(reason: string): void {
    this.phase = 'gameover';
    this.endReason = reason;
  }

  public stepClock(dt: number): boolean {
    if (this.phase !== 'playing') return false;
    this.matchTimeRemaining -= dt;
    if (this.matchTimeRemaining <= 0) {
      this.matchTimeRemaining = 0;
      this.finishMatch('Đã hết thời gian thi đấu!');
      return true;
    }
    return false;
  }

  public rankTeamsForPodium(teams: TeamState[]): TeamState[] {
    return teams
      .slice()
      .sort((a, b) => {
        if (b.balance !== a.balance) return b.balance - a.balance;
        if (b.correctAnswers !== a.correctAnswers) return b.correctAnswers - a.correctAnswers;
        if (b.fishCaught !== a.fishCaught) return b.fishCaught - a.fishCaught;
        return a.id - b.id;
      });
  }
}

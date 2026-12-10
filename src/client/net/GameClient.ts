import type { ClientRole, GameConfig, QuizQuestion, RoomSnapshot, TeamId } from '../../engine/types.ts';

export type ServerMessageHandler = (type: string, payload: any) => void;

export class GameClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private shouldReconnect = true;
  private lastAimSendTs = 0;

  public roomId = 'LOP10A';
  public role: ClientRole = 'projector';
  public teamId: TeamId | null = null;
  public connected = false;
  public lastError: string | null = null;
  public snapshot: RoomSnapshot | null = null;
  public questionBank: QuizQuestion[] = [];

  private listeners: Set<ServerMessageHandler> = new Set();

  public onMessage(fn: ServerMessageHandler): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  public connect(roomId: string, role: ClientRole): void {
    this.roomId = roomId.toUpperCase();
    this.role = role;
    this.shouldReconnect = true;
    this.lastError = null;
    this.openSocket();
  }

  public disconnect(): void {
    this.shouldReconnect = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    this.lastError = null;
  }

  public send(type: string, payload: unknown = {}): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type, payload }));
  }

  public sendTeamInput(rotateDir: -1 | 0 | 1, firing: boolean, force = false): void {
    const now = performance.now();
    if (!force && now - this.lastAimSendTs < 40) return;
    this.lastAimSendTs = now;
    this.send('team:input', { rotateDir, firing });
  }

  private openSocket(): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
    }
    try {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.addEventListener('open', () => {
        this.connected = true;
        this.lastError = null;
        this.sendJoin();
        this.emit('ws:connected', { connected: true, error: null });
      });

      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          this.applyServerMessage(msg.type, msg.payload);
          this.emit(msg.type, msg.payload);
        } catch {}
      });

      ws.addEventListener('error', () => {
        this.lastError = 'Không thể kết nối WebSocket tới máy chủ phòng đấu.';
        this.emit('ws:connected', { connected: false, error: this.lastError });
      });

      ws.addEventListener('close', () => {
        this.connected = false;
        this.emit('ws:connected', { connected: false, error: this.lastError });
        if (this.shouldReconnect && this.reconnectTimer === null) {
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            this.openSocket();
          }, 1200);
        }
      });
    } catch {
      this.connected = false;
      this.lastError = 'Trình duyệt không thể khởi tạo kết nối WebSocket.';
      this.emit('ws:connected', { connected: false, error: this.lastError });
    }
  }

  private sendJoin(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'join', roomId: this.roomId, role: this.role }));
  }

  private applyServerMessage(type: string, payload: any): void {
    if (type === 'init:snapshot') {
      this.teamId = payload.teamId;
      this.snapshot = payload.snapshot;
      if (Array.isArray(payload.questionBank)) {
        this.questionBank = payload.questionBank;
      }
      return;
    }

    if (!this.snapshot) return;

    if (type === 'match:started' && payload.snapshot) {
      this.snapshot = payload.snapshot;
      return;
    }

    if (type === 'tick:delta') {
      this.snapshot.phase = payload.phase;
      this.snapshot.matchTimeRemaining = payload.matchTimeRemaining;
      this.snapshot.bossTimer = payload.bossTimer;
      this.snapshot.bossWarningTimer = payload.bossWarningTimer;
      this.snapshot.fishStorm = payload.fishStorm;
      this.snapshot.fishes = payload.fishes;
      this.snapshot.bullets = payload.bullets;
      this.snapshot.bombsInFlight = payload.bombsInFlight;
      this.snapshot.milestoneQueue = payload.milestoneQueue;
      this.snapshot.activeQuiz = payload.activeQuiz;
      this.snapshot.serverTime = payload.serverTime;

      if (Array.isArray(payload.teams)) {
        payload.teams.forEach((td: any, idx: number) => {
          if (this.snapshot && this.snapshot.teams[idx]) {
            Object.assign(this.snapshot.teams[idx], td);
          }
        });
      }
      return;
    }

    if (type === 'config:updated') {
      this.snapshot.config = payload.config;
      if (Array.isArray(payload.teams)) {
        this.snapshot.teams = payload.teams;
      }
    } else if (type === 'questions:updated') {
      this.questionBank = payload.questionBank;
    } else if (type === 'team:connection' && this.snapshot.teams[payload.teamId]) {
      this.snapshot.teams[payload.teamId].connected = payload.connected;
    } else if (type === 'team:weapon_changed' && this.snapshot.teams[payload.teamId]) {
      this.snapshot.teams[payload.teamId].weaponLevel = payload.weaponLevel;
    } else if (type === 'team:balance_adjusted' && this.snapshot.teams[payload.teamId]) {
      this.snapshot.teams[payload.teamId].balance = payload.balance;
    } else if (type === 'match:phase') {
      this.snapshot.phase = payload.phase;
    } else if (type === 'match:ended') {
      this.snapshot.phase = 'gameover';
    } else if (type === 'quiz:started' || type === 'quiz:updated') {
      this.snapshot.activeQuiz = payload.activeQuiz;
      if (type === 'quiz:started') this.snapshot.phase = 'quiz';
    } else if (type === 'quiz:closed') {
      this.snapshot.activeQuiz = null;
      this.snapshot.phase = payload.phase;
    } else if (type === 'storm:started' || type === 'storm:stopped') {
      this.snapshot.fishStorm = payload.fishStorm;
    } else if (type === 'fish:reset') {
      this.snapshot.fishes = payload.fishes;
      this.snapshot.bullets = [];
    } else if (type === 'milestone:queue_updated') {
      this.snapshot.milestoneQueue = payload.milestoneQueue;
    }
  }

  private emit(type: string, payload: any): void {
    this.listeners.forEach((fn) => fn(type, payload));
  }
}

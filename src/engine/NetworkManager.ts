import type { WebSocket, WebSocketServer } from 'ws';
import { validateQuestionInput } from './AdminManager.ts';
import type { FishResetMode } from './FishManager.ts';
import { GameRoomEngine } from './GameRoomEngine.ts';
import type { ClientRole, GameConfig, QuizQuestion, TeamId } from './types.ts';

interface ClientSession {
  ws: WebSocket;
  roomId: string;
  role: ClientRole;
  teamId: TeamId | null;
  lastMsgTs: number;
  msgBurst: number;
}

export interface PersistenceHooks {
  loadConfig: () => GameConfig | null;
  saveConfig: (config: GameConfig) => void;
  loadQuestions: () => QuizQuestion[];
  saveQuestions: (questions: QuizQuestion[]) => void;
}

export class NetworkManager {
  private rooms = new Map<string, GameRoomEngine>();
  private clients = new Map<WebSocket, ClientSession>();
  private persistence: PersistenceHooks;

  constructor(persistence: PersistenceHooks) {
    this.persistence = persistence;
  }

  public getOrCreateRoom(roomId: string): GameRoomEngine {
    const cleanId = (roomId || 'LOP10A').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16) || 'LOP10A';
    let room = this.rooms.get(cleanId);
    if (!room) {
      const savedConfig = this.persistence.loadConfig();
      const cfg = savedConfig ? { ...savedConfig, roomId: cleanId } : undefined;
      const questions = this.persistence.loadQuestions();
      room = new GameRoomEngine(cleanId, cfg, questions);
      this.rooms.set(cleanId, room);
    }
    return room;
  }

  public attachWebSocketServer(wss: WebSocketServer): void {
    wss.on('connection', (ws) => {
      ws.on('message', (raw) => {
        try {
          const text = typeof raw === 'string' ? raw : raw.toString('utf8');
          const msg = JSON.parse(text);
          this.handleMessage(ws, msg);
        } catch {
          this.send(ws, { type: 'error', payload: { message: 'Gói tin không hợp lệ.' } });
        }
      });

      ws.on('close', () => {
        const session = this.clients.get(ws);
        if (!session) return;
        this.clients.delete(ws);
        const room = this.rooms.get(session.roomId);
        if (!room) return;
        if (session.teamId !== null) {
          const stillHasSocket = Array.from(this.clients.values()).some(
            (c) => c.roomId === session.roomId && c.teamId === session.teamId
          );
          if (!stillHasSocket) {
            room.teamManager.setConnected(session.teamId, false);
            room.adminManager.log('network', `${room.teamManager.getTeam(session.teamId).name} mất kết nối (Offline).`);
            this.broadcastRoom(room.roomId, {
              type: 'team:connection',
              payload: { teamId: session.teamId, connected: false },
            });
          }
        }
        if (session.role === 'admin') {
          room.hasConnectedAdmin = Array.from(this.clients.values()).some(
            (c) => c.roomId === session.roomId && c.role === 'admin'
          );
        }
      });
    });

    // Authoritative 20Hz simulation & delta tick
    let lastTs = Date.now();
    setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      this.rooms.forEach((room) => {
        room.step(dt);
        const events = room.drainEvents();
        for (const ev of events) {
          this.broadcastRoom(room.roomId, ev);
        }

        if (
          room.matchManager.phase === 'playing' ||
          room.matchManager.phase === 'quiz'
        ) {
          this.broadcastRoom(room.roomId, {
            type: 'tick:delta',
            payload: {
              phase: room.matchManager.phase,
              matchTimeRemaining: room.matchManager.matchTimeRemaining,
              bossTimer: room.fishManager.bossTimer,
              bossWarningTimer: room.fishManager.bossWarningTimer,
              fishStorm: room.fishManager.storm,
              fishes: room.fishManager.fishes.map((f) => ({
                id: f.id,
                tier: f.tier,
                species: f.species,
                x: Math.round(f.x * 10) / 10,
                y: Math.round(f.y * 10) / 10,
                vx: Math.round(f.vx * 10) / 10,
                vy: Math.round(f.vy * 10) / 10,
                radius: f.radius,
                hp: f.hp,
                maxHp: f.maxHp,
                reward: f.reward,
                phase: Math.round(f.phase * 100) / 100,
                hitFlash: f.hitFlash,
                dead: f.dead,
                koTimer: f.koTimer,
              })),
              bullets: room.projectileManager.bullets.map((b) => ({
                id: b.id,
                teamId: b.teamId,
                x: Math.round(b.x * 10) / 10,
                y: Math.round(b.y * 10) / 10,
                vx: b.vx,
                vy: b.vy,
                angle: b.angle,
                radius: b.radius,
                isSuper: b.isSuper,
                level: b.level,
              })),
              bombsInFlight: room.combatManager.bombsInFlight,
              teams: room.teamManager.teams.map((t) => ({
                id: t.id,
                name: t.name,
                balance: t.balance,
                weaponLevel: t.weaponLevel,
                angleOffset: Math.round(t.angleOffset * 1000) / 1000,
                autoSweep: t.autoSweep,
                recoil: t.recoil,
                superWeaponTimer: Math.round(t.superWeaponTimer * 10) / 10,
                stunTimer: Math.round(t.stunTimer * 10) / 10,
                protectionTimer: Math.round(t.protectionTimer * 10) / 10,
                attackCooldownTimer: Math.round(t.attackCooldownTimer * 10) / 10,
                bombs: t.bombs,
                fishCaught: t.fishCaught,
                bossesKilled: t.bossesKilled,
                correctAnswers: t.correctAnswers,
                attacksSent: t.attacksSent,
                attacksReceived: t.attacksReceived,
                achievedMilestones: t.achievedMilestones,
                connected: t.connected,
              })),
              milestoneQueue: room.milestoneManager.queue,
              activeQuiz: room.quizManager.activeQuiz,
              serverTime: now,
            },
          });
        }
      });
    }, 50);
  }

  private handleMessage(ws: WebSocket, msg: any): void {
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'join') {
      const roomId = String(msg.roomId || 'LOP10A');
      const role = String(msg.role || 'projector') as ClientRole;
      const room = this.getOrCreateRoom(roomId);

      let teamId: TeamId | null = null;
      if (role === 'team0') teamId = 0;
      else if (role === 'team1') teamId = 1;
      else if (role === 'team2') teamId = 2;
      else if (role === 'team3') teamId = 3;

      this.clients.set(ws, {
        ws,
        roomId: room.roomId,
        role,
        teamId,
        lastMsgTs: Date.now(),
        msgBurst: 0,
      });

      if (teamId !== null) {
        room.teamManager.setConnected(teamId, true);
        room.adminManager.log('network', `${room.teamManager.getTeam(teamId).name} đã kết nối.`);
        this.broadcastRoom(room.roomId, {
          type: 'team:connection',
          payload: { teamId, connected: true },
        });
      }
      if (role === 'admin') {
        room.hasConnectedAdmin = true;
      }

      this.send(ws, {
        type: 'init:snapshot',
        payload: {
          role,
          teamId,
          snapshot: room.getSnapshot(),
          questionBank: room.questionBank,
        },
      });
      return;
    }

    const session = this.clients.get(ws);
    if (!session) return;

    // Simple per-client rate limiter (max 90 messages/sec)
    const now = Date.now();
    if (now - session.lastMsgTs < 1000) {
      session.msgBurst++;
      if (session.msgBurst > 90) return;
    } else {
      session.lastMsgTs = now;
      session.msgBurst = 1;
    }

    const room = this.rooms.get(session.roomId);
    if (!room) return;
    const p = msg.payload || {};

    // Team-only commands (strictly enforced against session.teamId)
    if (session.teamId !== null) {
      const tid = session.teamId;
      switch (msg.type) {
        case 'team:input': {
          const rot = p.rotateDir === -1 ? -1 : p.rotateDir === 1 ? 1 : 0;
          room.setTeamInput(tid, rot, Boolean(p.firing));
          return;
        }
        case 'team:shoot': {
          room.tryShootTeam(tid);
          return;
        }
        case 'team:level': {
          const delta = p.delta === -1 ? -1 : 1;
          room.switchWeaponLevel(tid, delta, typeof p.level === 'number' ? p.level : undefined);
          return;
        }
        case 'team:attack': {
          const targetId = Number(p.toTeamId) as TeamId;
          const res = room.handleDirectAttack(tid, targetId);
          if (!res.ok) {
            this.send(ws, { type: 'action:rejected', payload: { message: res.reason } });
          }
          return;
        }
        case 'team:bomb': {
          const targetId = Number(p.toTeamId) as TeamId;
          const res = room.handleLaunchBomb(tid, targetId);
          if (!res.ok) {
            this.send(ws, { type: 'action:rejected', payload: { message: res.reason } });
          }
          return;
        }
        case 'quiz:steal': {
          room.handleQuizClaimSteal(tid);
          return;
        }
        case 'quiz:answer': {
          room.handleQuizAnswer(tid, p.optionIndex, p.shortText);
          return;
        }
      }
    }

    // Projector / shared quiz shortcuts if used on projector display
    if (session.role === 'projector' && msg.type === 'quiz:steal') {
      const tid = Number(p.teamId) as TeamId;
      if (tid >= 0 && tid <= 3) room.handleQuizClaimSteal(tid);
      return;
    }

    // Admin commands
    if (session.role === 'admin') {
      switch (msg.type) {
        case 'admin:match_start':
          room.startNewMatch();
          return;
        case 'admin:match_pause':
          room.matchManager.pause();
          room.adminManager.log('admin', 'Admin tạm dừng trận đấu.');
          this.broadcastRoom(room.roomId, { type: 'match:phase', payload: { phase: room.matchManager.phase } });
          return;
        case 'admin:match_resume':
          room.matchManager.resume();
          room.adminManager.log('admin', 'Admin tiếp tục trận đấu.');
          this.broadcastRoom(room.roomId, { type: 'match:phase', payload: { phase: room.matchManager.phase } });
          return;
        case 'admin:match_end':
          room.matchManager.finishMatch('Quản trò đã kết thúc trận đấu!');
          room.adminManager.log('admin', 'Admin chủ động kết thúc trận đấu.');
          this.broadcastRoom(room.roomId, {
            type: 'match:ended',
            payload: {
              reason: room.matchManager.endReason,
              ranked: room.matchManager.rankTeamsForPodium(room.teamManager.teams),
            },
          });
          return;
        case 'admin:update_config': {
          room.config = room.adminManager.mergeConfigPatch(room.config, p.config || {});
          room.teamManager.syncFromConfig(room.config);
          this.persistence.saveConfig(room.config);
          room.adminManager.log('admin', 'Đã cập nhật & đồng bộ cấu hình hệ thống.');
          this.broadcastRoom(room.roomId, {
            type: 'config:updated',
            payload: { config: room.config, teams: room.teamManager.teams },
          });
          return;
        }
        case 'admin:set_team_balance': {
          const tid = Number(p.teamId) as TeamId;
          const team = room.teamManager.getTeam(tid);
          if (team) {
            room.economyManager.setBalance(team, Number(p.balance || 0));
            room.adminManager.log('admin', `Chỉnh balance ${team.name} -> ${team.balance}.`);
            this.broadcastRoom(room.roomId, {
              type: 'team:balance_adjusted',
              payload: { teamId: tid, balance: team.balance },
            });
          }
          return;
        }
        case 'admin:set_team_bombs': {
          const tid = Number(p.teamId) as TeamId;
          const team = room.teamManager.getTeam(tid);
          if (team) {
            team.bombs = Math.max(0, Math.min(room.config.combat.maxBombs, Math.round(Number(p.bombs || 0))));
            room.adminManager.log('admin', `Chỉnh bom ${team.name} -> ${team.bombs}.`);
          }
          return;
        }
        case 'admin:spawn_boss':
          room.fishManager.spawnBoss(room.config);
          room.adminManager.log('admin', 'Admin triệu hồi Boss Kho Báu!');
          this.broadcastRoom(room.roomId, { type: 'boss:spawned', payload: { warningSec: 3.5 } });
          return;
        case 'admin:storm_start':
          room.triggerFishStorm(typeof p.durationSec === 'number' ? p.durationSec : undefined);
          return;
        case 'admin:storm_stop':
          room.stopFishStorm();
          return;
        case 'admin:fish_reset': {
          const mode = (['quick', 'wave', 'full'].includes(p.mode) ? p.mode : 'quick') as FishResetMode;
          room.resetFishes(mode);
          return;
        }
        case 'admin:quiz_present': {
          const tid = Number(p.teamId ?? 0) as TeamId;
          room.presentQuestion(
            p.questionId,
            tid,
            Number(p.milestoneValue || 0),
            typeof p.reward === 'number' ? p.reward : undefined,
            typeof p.timeLimitSec === 'number' ? p.timeLimitSec : undefined,
            p.milestoneReqId
          );
          return;
        }
        case 'admin:quiz_dismiss_milestone':
          if (p.milestoneReqId) {
            room.milestoneManager.removeRequest(String(p.milestoneReqId));
            this.broadcastRoom(room.roomId, {
              type: 'milestone:queue_updated',
              payload: { milestoneQueue: room.milestoneManager.queue },
            });
          }
          return;
        case 'admin:quiz_pause':
          if (room.quizManager.togglePause()) {
            this.broadcastRoom(room.roomId, { type: 'quiz:updated', payload: { activeQuiz: room.quizManager.activeQuiz } });
          } else {
            this.broadcastRoom(room.roomId, { type: 'quiz:updated', payload: { activeQuiz: room.quizManager.activeQuiz } });
          }
          return;
        case 'admin:quiz_transfer':
          if (room.quizManager.transferTurn(Number(p.teamId) as TeamId)) {
            this.broadcastRoom(room.roomId, { type: 'quiz:updated', payload: { activeQuiz: room.quizManager.activeQuiz } });
          }
          return;
        case 'admin:quiz_judge':
          room.adminJudgeQuiz(Boolean(p.isCorrect));
          return;
        case 'admin:quiz_force_end':
          room.closeQuizAndContinue();
          return;
        case 'admin:quiz_continue':
          room.closeQuizAndContinue();
          return;
        case 'admin:question_save': {
          const existingIds = new Set(room.questionBank.map((q) => q.id));
          const editId = p.editingId ? String(p.editingId) : undefined;
          const res = validateQuestionInput(p.question || {}, existingIds, editId);
          if (!res.ok) {
            this.send(ws, { type: 'action:rejected', payload: { message: res.error } });
            return;
          }
          if (editId) {
            room.questionBank = room.questionBank.map((q) => (q.id === editId ? res.question : q));
          } else {
            room.questionBank.push(res.question);
          }
          this.persistence.saveQuestions(room.questionBank);
          this.broadcastRoom(room.roomId, {
            type: 'questions:updated',
            payload: { questionBank: room.questionBank },
          });
          return;
        }
        case 'admin:question_delete': {
          const qId = String(p.id || '');
          room.questionBank = room.questionBank.filter((q) => q.id !== qId);
          this.persistence.saveQuestions(room.questionBank);
          this.broadcastRoom(room.roomId, {
            type: 'questions:updated',
            payload: { questionBank: room.questionBank },
          });
          return;
        }
        case 'admin:question_import': {
          const items = Array.isArray(p.questions) ? p.questions : [];
          const existingIds = new Set(room.questionBank.map((q) => q.id));
          let added = 0;
          const errors: string[] = [];
          for (const item of items) {
            const res = validateQuestionInput(item, existingIds);
            if (res.ok) {
              existingIds.add(res.question.id);
              room.questionBank.push(res.question);
              added++;
            } else {
              errors.push(res.error);
            }
          }
          this.persistence.saveQuestions(room.questionBank);
          this.broadcastRoom(room.roomId, {
            type: 'questions:updated',
            payload: { questionBank: room.questionBank, importSummary: { added, errors } },
          });
          return;
        }
      }
    }
  }

  private send(ws: WebSocket, msg: unknown): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private broadcastRoom(roomId: string, msg: unknown): void {
    const serialized = JSON.stringify(msg);
    this.clients.forEach((session) => {
      if (session.roomId === roomId && session.ws.readyState === session.ws.OPEN) {
        session.ws.send(serialized);
      }
    });
  }
}

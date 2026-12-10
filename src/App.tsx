import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ClientRole, QuizQuestion, RoomSnapshot, TeamId } from './engine/types.ts';
import { SoundFX } from './client/audio/SoundFX.ts';
import { FirebaseProvider, useFirebase } from './client/firebase/FirebaseProvider.tsx';
import { saveCloudMatchRecord } from './client/firebase/firestoreSync.ts';
import { GameClient } from './client/net/GameClient.ts';
import { AdminDashboard } from './client/views/AdminDashboard.tsx';
import { ArenaView } from './client/views/ArenaView.tsx';
import { LobbyScreen } from './client/views/LobbyScreen.tsx';
import { PodiumModal, SharedQuizOverlay } from './client/views/SharedOverlays.tsx';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class GameErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Lỗi hiển thị không xác định' };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Fishing Quiz Battle UI error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-screen h-screen bg-[#042731] flex items-center justify-center p-4">
          <div className="modal-ocean-card rounded-3xl max-w-md w-full px-8 py-6 text-center space-y-4">
            <div className="text-xl font-black text-amber-200">
              Đã xảy ra lỗi hiển thị
            </div>
            <p className="text-xs text-sky-200 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-gold-arcade px-6 py-2.5 rounded-xl text-sm cursor-pointer"
            >
              Tải lại trang
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function parseInitialParams(): { roomId: string; role: ClientRole; autoJoin: boolean } {
  if (typeof window === 'undefined') {
    return { roomId: 'LOP10A', role: 'projector', autoJoin: false };
  }
  const sp = new URLSearchParams(window.location.search);
  const roomId = (sp.get('room') || 'LOP10A').toUpperCase();
  const rawRole = sp.get('role') || '';
  const validRoles: ClientRole[] = ['team0', 'team1', 'team2', 'team3', 'projector', 'admin'];
  const isValidRole = validRoles.includes(rawRole as ClientRole);
  const role: ClientRole = isValidRole ? (rawRole as ClientRole) : 'projector';
  const autoJoin = sp.get('autostart') === '1' || isValidRole;
  return { roomId, role, autoJoin };
}

function AppContent() {
  const initial = useMemo(() => parseInitialParams(), []);
  const clientRef = useRef<GameClient | null>(null);
  if (!clientRef.current) clientRef.current = new GameClient();
  const soundRef = useRef<SoundFX | null>(null);
  if (!soundRef.current) soundRef.current = new SoundFX();

  const [joined, setJoined] = useState(false);
  const [role, setRole] = useState<ClientRole>(initial.role);
  const [roomId, setRoomId] = useState<string>(initial.roomId);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [questionBank, setQuestionBank] = useState<QuizQuestion[]>([]);
  const [myTeamId, setMyTeamId] = useState<TeamId | null>(null);
  const [endReason, setEndReason] = useState<string>('');
  const [wsConnected, setWsConnected] = useState(false);
  const [wsError, setWsError] = useState<string | null>(null);

  const client = clientRef.current;
  const sound = soundRef.current;
  const { user, authReady } = useFirebase();
  const savedMatchKeyRef = useRef<string | null>(null);

  useEffect(() => {
    let lastUiSync = 0;
    const unsub = client.onMessage((type, payload) => {
      if (type === 'ws:connected') {
        setWsConnected(Boolean(payload.connected));
        setWsError(payload?.error ? String(payload.error) : null);
      } else if (type === 'match:ended' && payload?.reason) {
        setEndReason(String(payload.reason));
      } else if (type === 'match:started') {
        setEndReason('');
      }

      if (type === 'tick:delta') {
        const now = performance.now();
        if (now - lastUiSync < 120) return;
        lastUiSync = now;
      }

      if (client.snapshot) {
        setSnapshot({ ...client.snapshot });
        setMyTeamId(client.teamId);
      }
      if (client.questionBank) {
        setQuestionBank(client.questionBank.slice());
      }
    });

    return () => {
      unsub();
      client.disconnect();
    };
  }, [client]);

  const handleJoin = useCallback(
    (nextRoomId: string, nextRole: ClientRole) => {
      const cleanRoom = (nextRoomId || 'LOP10A').toUpperCase();
      setRoomId(cleanRoom);
      setRole(nextRole);
      setJoined(true);
      setSnapshot(null);
      setWsError(null);
      client.connect(cleanRoom, nextRole);

      try {
        const url = new URL(window.location.href);
        url.searchParams.set('room', cleanRoom);
        url.searchParams.set('role', nextRole);
        window.history.replaceState({}, '', url.toString());
      } catch {}
    },
    [client]
  );

  // Auto-join when URL specifies ?role=... or ?autostart=1
  useEffect(() => {
    if (initial.autoJoin && !joined) {
      handleJoin(initial.roomId, initial.role);
    }
  }, [handleJoin, initial.autoJoin, initial.role, initial.roomId, joined]);

  const handleChangeRole = useCallback(() => {
    client.disconnect();
    setJoined(false);
    setSnapshot(null);
    setMyTeamId(null);
    setWsError(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('role');
      url.searchParams.delete('autostart');
      window.history.replaceState({}, '', url.toString());
    } catch {}
  }, [client]);

  useEffect(() => {
    if (!snapshot) return;
    if (snapshot.phase !== 'gameover') {
      savedMatchKeyRef.current = null;
      return;
    }
    if (!authReady || !user || !user.emailVerified || role !== 'admin') return;
    const matchKey = `${snapshot.roomId}_${snapshot.teams.map((t) => t.balance).join('_')}`;
    if (savedMatchKeyRef.current === matchKey) return;
    savedMatchKeyRef.current = matchKey;
    const elapsedSec = Math.max(0, Math.round(snapshot.config.matchDurationSec - snapshot.matchTimeRemaining));
    void saveCloudMatchRecord(user.uid, {
      roomId: snapshot.roomId,
      reason: endReason || 'Kết thúc trận đấu!',
      durationSec: elapsedSec,
      teams: snapshot.teams,
    }).catch((err) => {
      console.error('Failed to persist match record to Firestore:', err);
    });
  }, [authReady, endReason, role, snapshot, user]);

  if (!joined) {
    return (
      <LobbyScreen
        initialRoomId={roomId}
        initialRole={role}
        onJoin={handleJoin}
      />
    );
  }

  if (!snapshot) {
    return (
      <div className="w-screen h-screen bg-[#042731] flex items-center justify-center p-4">
        <div className="modal-ocean-card rounded-3xl max-w-md w-full px-8 py-6 text-center space-y-3">
          <div className="text-xl font-black text-amber-200">
            Đang kết nối phòng {roomId}...
          </div>
          <div className="text-xs text-sky-200">
            Vai trò: <strong className="uppercase">{role}</strong> · WebSocket:{' '}
            {wsConnected ? 'Đã mở' : 'Đang thiết lập'}
          </div>
          {wsError && (
            <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded-xl px-3 py-2">
              {wsError} (Đang tự động thử lại...)
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => client.connect(roomId, role)}
              className="btn-gold-arcade px-4 py-2 rounded-xl text-xs cursor-pointer"
            >
              Thử kết nối lại
            </button>
            <button
              type="button"
              onClick={handleChangeRole}
              className="px-4 py-2 rounded-xl bg-slate-800 border border-slate-500 text-xs font-bold cursor-pointer"
            >
              Quay lại chọn vai trò
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {role === 'admin' ? (
        <AdminDashboard
          client={client}
          snapshot={snapshot}
          questionBank={questionBank}
          sound={sound}
          onChangeRole={handleChangeRole}
        />
      ) : (
        <ArenaView
          client={client}
          snapshot={snapshot}
          role={role}
          myTeamId={myTeamId}
          sound={sound}
          onChangeRole={handleChangeRole}
        />
      )}

      {/* Shared Global Quiz Overlay synced across Admin, Projector, and 4 Teams */}
      {snapshot.activeQuiz && (
        <SharedQuizOverlay
          quiz={snapshot.activeQuiz}
          teams={snapshot.teams}
          role={role}
          myTeamId={myTeamId}
          onClaimSteal={(tid) => client.send('quiz:steal', tid !== undefined ? { teamId: tid } : {})}
          onSubmitMc={(optionIndex) => client.send('quiz:answer', { optionIndex })}
          onSubmitShort={(shortText) => client.send('quiz:answer', { shortText })}
          onAdminContinue={() => client.send('admin:quiz_continue', {})}
          onAdminJudge={(isCorrect) => client.send('admin:quiz_judge', { isCorrect })}
        />
      )}

      {/* 4-Team Final Podium Modal */}
      {snapshot.phase === 'gameover' && (
        <PodiumModal
          teams={snapshot.teams}
          reason={endReason}
          canRestart={role === 'admin'}
          onRestart={() => client.send('admin:match_start', {})}
          onBackLobby={handleChangeRole}
        />
      )}
    </>
  );
}

export default function App() {
  return (
    <GameErrorBoundary>
      <FirebaseProvider>
        <AppContent />
      </FirebaseProvider>
    </GameErrorBoundary>
  );
}

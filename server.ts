import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { createDefaultConfig, createDefaultQuestions, validateQuestionInput } from './src/engine/AdminManager.ts';
import { NetworkManager } from './src/engine/NetworkManager.ts';
import type { GameConfig, QuizQuestion } from './src/engine/types.ts';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), 'data');
const CONFIG_FILE = path.resolve(DATA_DIR, 'admin-config.json');
const QUESTIONS_FILE = path.resolve(DATA_DIR, 'question-bank.json');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function assertInsideDataDir(targetPath: string): void {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid persistence path outside data directory');
  }
}

function loadConfigFromDisk(): GameConfig | null {
  try {
    assertInsideDataDir(CONFIG_FILE);
    if (!fs.existsSync(CONFIG_FILE)) return null;
    const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
    return JSON.parse(raw) as GameConfig;
  } catch {
    return null;
  }
}

function saveConfigToDisk(config: GameConfig): void {
  try {
    ensureDataDir();
    assertInsideDataDir(CONFIG_FILE);
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only edge envs
  }
}

function loadQuestionsFromDisk(): QuizQuestion[] {
  try {
    assertInsideDataDir(QUESTIONS_FILE);
    if (!fs.existsSync(QUESTIONS_FILE)) {
      const defaults = createDefaultQuestions();
      saveQuestionsToDisk(defaults);
      return defaults;
    }
    const raw = fs.readFileSync(QUESTIONS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as QuizQuestion[];
    }
    return createDefaultQuestions();
  } catch {
    return createDefaultQuestions();
  }
}

function saveQuestionsToDisk(questions: QuizQuestion[]): void {
  try {
    ensureDataDir();
    assertInsideDataDir(QUESTIONS_FILE);
    fs.writeFileSync(QUESTIONS_FILE, JSON.stringify(questions, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const networkManager = new NetworkManager({
    loadConfig: loadConfigFromDisk,
    saveConfig: saveConfigToDisk,
    loadQuestions: loadQuestionsFromDisk,
    saveQuestions: saveQuestionsToDisk,
  });

  // Pre-create default classroom room
  networkManager.getOrCreateRoom('LOP10A');

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: Date.now() });
  });

  app.get('/api/room/:roomId/state', (req, res) => {
    const room = networkManager.getOrCreateRoom(req.params.roomId);
    res.json(room.getSnapshot());
  });

  app.get('/api/questions', (req, res) => {
    const roomId = String(req.query.roomId || 'LOP10A');
    const room = networkManager.getOrCreateRoom(roomId);
    res.json({ questions: room.questionBank });
  });

  app.post('/api/questions/import', (req, res) => {
    const roomId = String(req.body?.roomId || 'LOP10A');
    const room = networkManager.getOrCreateRoom(roomId);
    const items = Array.isArray(req.body?.questions) ? req.body.questions : [];
    const existingIds = new Set(room.questionBank.map((q) => q.id));
    let added = 0;
    const errors: string[] = [];
    for (const item of items) {
      const check = validateQuestionInput(item, existingIds);
      if (check.ok) {
        existingIds.add(check.question.id);
        room.questionBank.push(check.question);
        added++;
      } else {
        errors.push(check.error);
      }
    }
    saveQuestionsToDisk(room.questionBank);
    res.json({ added, errors, total: room.questionBank.length });
  });

  app.post('/api/config/reset', (req, res) => {
    const roomId = String(req.body?.roomId || 'LOP10A');
    const room = networkManager.getOrCreateRoom(roomId);
    room.config = createDefaultConfig(room.roomId);
    room.teamManager.syncFromConfig(room.config);
    saveConfigToDisk(room.config);
    res.json({ ok: true, config: room.config });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  networkManager.attachWebSocketServer(wss);

  const distDir = path.resolve(process.cwd(), 'dist');
  const hasDist = fs.existsSync(path.join(distDir, 'index.html'));
  const isDevLifecycle = process.env.npm_lifecycle_event === 'dev';
  const isProd = process.env.NODE_ENV === 'production' || (!isDevLifecycle && hasDist);

  const serveDist = () => {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  };

  if (!isProd) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: false,
          allowedHosts: true,
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch (err) {
      if (hasDist) {
        console.warn('Vite dev middleware failed, falling back to built dist/:', err);
        serveDist();
      } else {
        throw err;
      }
    }
  } else {
    serveDist();
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Fishing Quiz Battle multiplayer server listening on port ${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

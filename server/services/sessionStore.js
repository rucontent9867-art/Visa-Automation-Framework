/**
 * sessionStore.js
 *
 * In-memory + async debounced disk persistence for sessions and executions.
 * Data file: data/store.json
 */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

class SessionStore {
  constructor() {
    this.sessions = [];            // array of session objects
    this.executionsById = {};      // map execId -> exec object
    this.settings = {
      excludeStoppedSessions: true,
      hideIncompleteTests: true,
      enableScreenshotCapture: false,
    };
    this.saveTimer = null;
    this.isDirty = false;
    this.isWriting = false;

    this.init();
    this.setupShutdownHooks();
  }

  init() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    if (fs.existsSync(STORE_FILE)) {
      try {
        const raw = fs.readFileSync(STORE_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        this.sessions = parsed.sessions || [];
        this.executionsById = parsed.executionsById || {};
        this.settings = {
          excludeStoppedSessions: true,
          hideIncompleteTests: true,
          enableScreenshotCapture: false,
          ...(parsed.settings || {}),
        };

        // Never replay an execution that may already have submitted a live form.
        let modified = false;
        const interruptedSessionIds = new Set();
        for (const id in this.executionsById) {
          const exec = this.executionsById[id];
          if (exec.status === 'RUNNING') {
            exec.status = 'STOPPED';
            exec.error = 'Server restarted while this execution was active; automatic replay is disabled.';
            exec.endTime = new Date().toISOString();
            if (exec.sessionId) interruptedSessionIds.add(exec.sessionId);
            modified = true;
          }
        }
        if (interruptedSessionIds.size > 0) {
          const stoppedAt = new Date().toISOString();
          for (const exec of Object.values(this.executionsById)) {
            if (interruptedSessionIds.has(exec.sessionId) && exec.status === 'PENDING') {
              exec.status = 'STOPPED';
              exec.error = 'Session interrupted by server restart; pending live work was not replayed.';
              exec.endTime = stoppedAt;
              modified = true;
            }
          }
          for (const session of this.sessions) {
            if (interruptedSessionIds.has(session.id)) {
              session.status = 'STOPPED';
              session.stopRequested = true;
              session.completedAt = stoppedAt;
              modified = true;
            }
          }
        }
        if (modified) {
          this.saveSync();
        }
      } catch (err) {
        console.error('[sessionStore] Error parsing store.json:', err.message);
        this.sessions = [];
        this.executionsById = {};
        this.settings = {
          excludeStoppedSessions: true,
          hideIncompleteTests: true,
          enableScreenshotCapture: false,
        };
      }
    } else {
      this.saveSync();
    }
  }

  setupShutdownHooks() {
    const onExit = () => {
      if (this.isDirty) {
        this.saveSync();
      }
    };
    process.on('exit', onExit);
  }

  /**
   * Schedule an asynchronous debounced write to store.json.
   * Default delay is 500ms.
   */
  save(delay = 500) {
    this.isDirty = true;
    if (this.saveTimer) return;

    this.saveTimer = setTimeout(() => {
      this.saveAsync();
    }, delay);
  }

  /**
   * Asynchronously writes current state to disk without blocking Node event loop.
   */
  async saveAsync() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.isDirty || this.isWriting) return;

    this.isWriting = true;
    this.isDirty = false;
    const tmpFile = `${STORE_FILE}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;

    try {
      await fs.promises.mkdir(DATA_DIR, { recursive: true });
      const data = {
        sessions: this.sessions,
        executionsById: this.executionsById,
        settings: this.settings,
      };
      // Write-then-rename: a crash or a concurrent read never sees a half-written store.json.
      await fs.promises.writeFile(tmpFile, JSON.stringify(data, null, 2), 'utf8');
      await fs.promises.rename(tmpFile, STORE_FILE);
    } catch (err) {
      console.error('[sessionStore] Async save error:', err.message);
      this.isDirty = true; // Re-mark dirty to retry on next cycle
      try { await fs.promises.rm(tmpFile, { force: true }); } catch (_) {}
    } finally {
      this.isWriting = false;
      if (this.isDirty && !this.saveTimer) {
        this.save(50);
      }
    }
  }

  async flushBeforeExternalSideEffect() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }

    const deadline = Date.now() + 10000;
    while (this.isWriting) {
      if (Date.now() >= deadline) {
        throw new Error('Timed out waiting for the session store write; live execution was not started.');
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.saveSync()) {
      throw new Error('Could not persist execution state; live execution was not started.');
    }
  }

  /**
   * Synchronous fallback write for initialization and graceful exit.
   */
  saveSync() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const data = {
        sessions: this.sessions,
        executionsById: this.executionsById,
        settings: this.settings,
      };
      // Atomic replace, so an interrupted shutdown cannot leave a truncated store.json.
      const tmpFile = `${STORE_FILE}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(tmpFile, STORE_FILE);
      this.isDirty = false;
      return true;
    } catch (err) {
      console.error('[sessionStore] Error saving store.json synchronously:', err.message);
      return false;
    }
  }

  nextRunNumber() {
    const todayKey = (val) => {
      const d = val ? new Date(val) : new Date();
      if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    };
    const today = todayKey(new Date());
    const todaySessions = this.sessions.filter((s) => todayKey(s.createdAt) === today);
    if (todaySessions.length === 0) return 1;
    const maxNum = Math.max(...todaySessions.map((s) => Number(s.runNumber) || 0));
    return maxNum > 0 ? maxNum + 1 : todaySessions.length + 1;
  }

  upsertSession(session) {
    const idx = this.sessions.findIndex(s => s.id === session.id);
    if (idx >= 0) {
      this.sessions[idx] = { ...this.sessions[idx], ...session };
    } else {
      this.sessions.push(session);
    }
    this.save(500);
  }

  upsertExecution(exec) {
    this.executionsById[exec.id] = { ...this.executionsById[exec.id], ...exec };
    this.save(500);
  }

  getSession(id) {
    return this.sessions.find(s => s.id === id) || null;
  }

  getExecution(id) {
    return this.executionsById[id] || null;
  }

  getExecutionsForSession(sessionId) {
    const session = this.getSession(sessionId);
    if (!session || !Array.isArray(session.executionIds)) return [];
    return session.executionIds.map(id => this.executionsById[id]).filter(Boolean);
  }

  getAllSessions() {
    return this.sessions;
  }

  getAllData() {
    return {
      sessions: this.sessions,
      executionsById: this.executionsById,
      settings: this.settings || { excludeStoppedSessions: true, hideIncompleteTests: true, enableScreenshotCapture: false },
    };
  }

  getSettings() {
    return this.settings || { excludeStoppedSessions: true, hideIncompleteTests: true, enableScreenshotCapture: false };
  }

  updateSettings(newSettings) {
    this.settings = {
      ...this.getSettings(),
      ...newSettings,
    };
    this.save(100);
    return this.settings;
  }

  clear() {
    this.sessions = [];
    this.executionsById = {};
    this.saveSync();
  }
}

module.exports = new SessionStore();


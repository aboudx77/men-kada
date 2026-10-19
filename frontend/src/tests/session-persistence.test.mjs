import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isLocalSession,
  createLocalSession
} from '../services/sessionService.js';
import {
  checkVictoryCondition
} from '../features/game/logic/gameRules.js';

// Mock browser sessionStorage for testing storage contract
const memoryStorage = new Map();
globalThis.sessionStorage = {
  getItem: (key) => memoryStorage.get(key) ?? null,
  setItem: (key, val) => memoryStorage.set(key, String(val)),
  removeItem: (key) => memoryStorage.delete(key),
  clear: () => memoryStorage.clear()
};

// Import functions after mock
const {
  saveSessionToStorage,
  getStoredSession,
  clearStoredSession,
  updateGameSession
} = await import('../services/sessionService.js');

test('Session Lifecycle: Local guest session initializes with active status', () => {
  const session = createLocalSession({
    teamA: 'فريق قاسيون',
    teamB: 'فريق بردى'
  });

  assert.equal(session.status, 'active');
  assert.equal(session.team_a_score, 0);
  assert.equal(session.team_b_score, 0);
  assert.equal(isLocalSession(session.id), true);
});

test('Session Storage: Active session persists and restores without finished status', () => {
  memoryStorage.clear();
  const session = createLocalSession();

  saveSessionToStorage(session, 'game');
  const restored = getStoredSession();

  assert.equal(restored.view, 'game');
  assert.equal(restored.session?.status, 'active');
  assert.equal(restored.session?.victory_reason, undefined);
});

test('Session Storage: Finished state persists and restores winner/reason', () => {
  memoryStorage.clear();
  const session = {
    ...createLocalSession(),
    status: 'finished',
    victory_reason: 'manual',
    team_a_score: 600,
    team_b_score: 400
  };

  saveSessionToStorage(session, 'game');
  const restored = getStoredSession();

  assert.equal(restored.view, 'game');
  assert.equal(restored.session?.status, 'finished');
  assert.equal(restored.session?.victory_reason, 'manual');
  assert.equal(restored.session?.team_a_score, 600);
  assert.equal(restored.session?.team_b_score, 400);
});

test('Session Storage: Clearing stored session prevents new games from inheriting finished state', () => {
  memoryStorage.clear();
  const finishedSession = {
    ...createLocalSession(),
    status: 'finished',
    victory_reason: 'elimination'
  };

  saveSessionToStorage(finishedSession, 'game');
  assert.equal(getStoredSession().session?.status, 'finished');

  clearStoredSession();
  const cleared = getStoredSession();
  assert.equal(cleared.session, null);
  assert.equal(cleared.view, 'landing');

  // New session is completely fresh
  const newSession = createLocalSession();
  assert.equal(newSession.status, 'active');
  assert.equal(newSession.victory_reason, undefined);
});

test('Session Storage: Active session persists when visiting admin view and restores on reload', () => {
  memoryStorage.clear();
  const session = createLocalSession({ teamA: 'الأهلي', teamB: 'الكرامة' });

  // 1. In active match, session saved for game view
  saveSessionToStorage(session, 'game');
  assert.equal(getStoredSession().view, 'game');

  // 2. User navigates to admin view while match is active
  saveSessionToStorage(session, 'admin');
  const restoredAdmin = getStoredSession();
  assert.equal(restoredAdmin.view, 'admin');
  assert.equal(restoredAdmin.session?.team_a_name, 'الأهلي');
  assert.equal(restoredAdmin.session?.status, 'active');

  // 3. Visiting landing without session purges storage
  saveSessionToStorage(null, 'landing');
  const cleared = getStoredSession();
  assert.equal(cleared.session, null);
  assert.equal(cleared.view, 'landing');
});

test('Game Rules: Automatic victory condition correctly detects elimination', () => {
  const victoryCheck = checkVictoryCondition({
    scoreA: 1000,
    scoreB: 200,
    remPointsA: 0,
    remPointsB: 400,
    allBoardDone: false
  });

  assert.equal(victoryCheck.isVictory, true);
  assert.equal(victoryCheck.reason, 'elimination');
  assert.equal(victoryCheck.leaderTeam, 'Team A');
});

test('Game Rules: Automatic victory condition correctly detects all tiles completed', () => {
  const victoryCheck = checkVictoryCondition({
    scoreA: 600,
    scoreB: 400,
    remPointsA: 0,
    remPointsB: 0,
    allBoardDone: true
  });

  assert.equal(victoryCheck.isVictory, true);
  assert.equal(victoryCheck.reason, 'all_done');
  assert.equal(victoryCheck.leaderTeam, 'Team A');
});

test('Game Rules: Active game does not trigger victory prematurely', () => {
  const victoryCheck = checkVictoryCondition({
    scoreA: 200,
    scoreB: 200,
    remPointsA: 600,
    remPointsB: 600,
    allBoardDone: false
  });

  assert.equal(victoryCheck.isVictory, false);
});

test('Session Initialization: Empty or whitespace-only team names fall back to default names', () => {
  const sessionEmpty = createLocalSession({ teamA: '', teamB: '' });
  assert.equal(sessionEmpty.team_a_name, 'فريق قاسيون');
  assert.equal(sessionEmpty.team_b_name, 'فريق بردى');

  const sessionWhitespace = createLocalSession({ teamA: '   ', teamB: '\t  \n' });
  assert.equal(sessionWhitespace.team_a_name, 'فريق قاسيون');
  assert.equal(sessionWhitespace.team_b_name, 'فريق بردى');
});

test('Session Initialization: Team names are sanitized and trimmed of surrounding whitespace', () => {
  const sessionTrimmed = createLocalSession({ teamA: '  نسور دمشق  ', teamB: ' فرسان الشهباء \t' });
  assert.equal(sessionTrimmed.team_a_name, 'نسور دمشق');
  assert.equal(sessionTrimmed.team_b_name, 'فرسان الشهباء');
});

test('Session Update: Local sessions return true without remote API calls', async () => {
  const isOk = await updateGameSession('local-12345', { team_a_score: 200 });
  assert.equal(isOk, true);
});

test('Session Update: Gracefully recovers from PGRST204 when remote database lacks used_tiles column', async () => {
  const updateCalls = [];

  const mockClient = {
    from: (table) => ({
      update: (payload) => ({
        eq: async (col, val) => {
          updateCalls.push({ table, payload, col, val });
          // First call: if used_tiles is present, simulate PostgREST PGRST204 schema error
          if ('used_tiles' in payload) {
            return {
              error: {
                code: 'PGRST204',
                message: "Could not find the 'used_tiles' column of 'game_sessions' in the schema cache"
              }
            };
          }
          // Retry call without used_tiles: succeeds
          return { error: null };
        }
      })
    })
  };

  const remoteSessionId = '00000000-0000-0000-0000-000000000001';
  const success = await updateGameSession(
    remoteSessionId,
    {
      team_a_score: 400,
      team_b_score: 200,
      current_turn: 'Team B',
      used_questions: [101, 'q-102'],
      used_tiles: ['arts-200']
    },
    mockClient
  );

  assert.equal(success, true);
  assert.equal(updateCalls.length, 2, 'Should attempt first update, catch PGRST204, and retry');

  // Verify first call included used_tiles and sanitized used_questions
  assert.deepEqual(updateCalls[0].payload.used_tiles, ['arts-200']);
  assert.deepEqual(updateCalls[0].payload.used_questions, [101, 102]);

  // Verify retry call omitted used_tiles to preserve scores on unmigrated remote database
  assert.equal('used_tiles' in updateCalls[1].payload, false, 'Retry payload must omit used_tiles');
  assert.equal(updateCalls[1].payload.team_a_score, 400);
  assert.equal(updateCalls[1].payload.team_b_score, 200);
  assert.equal(updateCalls[1].payload.current_turn, 'Team B');
});

test('Session Security: updateGameSession targets only the specified sessionId and sanitizes used_questions', async () => {
  let targetedId = null;
  let receivedPayload = null;

  const mockClient = {
    from: (table) => {
      assert.equal(table, 'game_sessions');
      return {
        update: (payload) => {
          receivedPayload = payload;
          return {
            eq: async (column, value) => {
              assert.equal(column, 'id');
              targetedId = value;
              return { error: null };
            }
          };
        }
      };
    }
  };

  const maliciousQuestions = ['1', 'malicious-string', null, undefined, 42, 'q-99'];
  const res = await updateGameSession('target-uuid-1234', {
    used_questions: maliciousQuestions,
    team_a_score: 500
  }, mockClient);

  assert.equal(res, true);
  assert.equal(targetedId, 'target-uuid-1234', 'Must restrict update strictly to targeted sessionId');
  assert.deepEqual(receivedPayload.used_questions, [1, 42, 99], 'Must filter out invalid non-numeric entries and sanitize IDs');
  assert.equal(receivedPayload.team_a_score, 500);
});

test('Session Security: Client sessionService module does NOT expose any deleteSession method', async () => {
  const serviceModule = await import('../services/sessionService.js');
  assert.equal(typeof serviceModule.deleteSession, 'undefined', 'deleteSession must not be exposed to frontend client');
  assert.equal(typeof serviceModule.deleteGameSession, 'undefined', 'deleteGameSession must not be exposed to frontend client');
  assert.equal(typeof serviceModule.removeSession, 'undefined', 'removeSession must not be exposed to frontend client');
});

test('Session Security: Local sessions never trigger remote database mutations', async () => {
  let dbCalled = false;
  const mockClient = {
    from: () => {
      dbCalled = true;
      return {
        update: () => ({ eq: async () => ({ error: null }) })
      };
    }
  };

  const res = await updateGameSession('local-123456789', { team_a_score: 100 }, mockClient);
  assert.equal(res, true);
  assert.equal(dbCalled, false, 'Local guest sessions must never invoke remote DB operations');
});



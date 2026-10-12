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
  clearStoredSession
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

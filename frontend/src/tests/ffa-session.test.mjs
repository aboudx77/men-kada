import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isFfaSession,
  createLocalFfaSession,
  markFfaTileUsed,
  isFfaTileUsed,
  isFfaQuestionCommitted,
  activateFfaSessionCard,
  openFfaQuestionInSession,
  updateFfaQuestionTiming,
  submitFfaSessionAnswer,
  handleFfaSessionTimeout,
  commitFfaQuestionResult,
  restoreFfaSession,
  normalizeFfaSessionState,
  cancelPendingFfaCard,
  cancelFfaActiveQuestion,
  isFfaCardPendingForPlayer
} from '../features/game/logic/ffaSessionModel.js';

import {
  FFA_QUESTION_PHASES,
  FFA_TIMERS
} from '../features/game/logic/ffaQuestionLifecycle.js';

import { getNextPlayerTurn, isTileDone } from '../features/game/logic/gameRules.js';
import { findSwapQuestionCandidate } from '../features/game/logic/questionEngine.js';

// Setup Mock sessionStorage for storage integration tests
const memoryStorage = new Map();
globalThis.sessionStorage = {
  getItem: (key) => memoryStorage.get(key) ?? null,
  setItem: (key, val) => memoryStorage.set(key, String(val)),
  removeItem: (key) => memoryStorage.delete(key),
  clear: () => memoryStorage.clear()
};

const {
  saveSessionToStorage,
  getStoredSession
} = await import('../services/sessionService.js');

// ============================================================================
// Phase 2.2: FFA Session Model, Persistence & Recovery Test Suite
// ============================================================================

test('Test 1: createLocalFfaSession creates normalized session with players, turn order, and clean tracking arrays', () => {
  const session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'أحمد', score: 100, cards: ['double', 'shield'] },
      { id: 'p2', name: 'سارة', score: 200, cards: ['steal', 'freeze'] }
    ],
    selectedCategories: ['تاريخ', 'علوم'],
    roundId: 2,
    gameName: 'سهرة الأبطال'
  });

  assert.equal(session.game_mode, 'ffa');
  assert.equal(session.round_id, 2);
  assert.equal(session.game_name, 'سهرة الأبطال');
  assert.equal(session.status, 'active');
  assert.deepEqual(session.selected_categories, ['تاريخ', 'علوم']);
  assert.equal(session.players.length, 2);
  assert.equal(session.players[0].name, 'أحمد');
  assert.equal(session.players[0].score, 100);
  assert.deepEqual(session.player_order, ['p1', 'p2']);
  assert.equal(session.current_turn, 'p1');
  assert.deepEqual(session.used_questions, []);
  assert.deepEqual(session.used_tiles, []);
  assert.deepEqual(session.committed_question_resolutions, []);
  assert.equal(session.active_question, null);
  assert.equal(session.pending_card_effects.double, false);
});

test('Test 2: isFfaSession accurately distinguishes FFA sessions from Two-Team and invalid objects', () => {
  assert.equal(isFfaSession({ game_mode: 'ffa' }), true);
  assert.equal(isFfaSession({ team_a_name: 'فريق A', team_b_name: 'فريق B' }), false);
  assert.equal(isFfaSession(null), false);
  assert.equal(isFfaSession(undefined), false);
  assert.equal(isFfaSession({}), false);
});

test('Test 3: Separation of tile usage from question resolution commitment (Requirement 1)', () => {
  let session = createLocalFfaSession();
  assert.equal(isFfaTileUsed(session, 'tile-hist-200'), false);

  // 1. Mark tile as used on board independently
  session = markFfaTileUsed(session, 'tile-hist-200');
  assert.equal(isFfaTileUsed(session, 'tile-hist-200'), true);
  assert.equal(isFfaQuestionCommitted(session, 'tile-hist-200'), false);
  assert.deepEqual(session.used_tiles, ['tile-hist-200']);
  // Scores and committed resolutions remain untouched!
  assert.deepEqual(session.committed_question_resolutions, []);
  assert.equal(session.players[0].score, 0);

  // 2. Marking same tile again is idempotent
  session = markFfaTileUsed(session, 'tile-hist-200');
  assert.equal(session.used_tiles.length, 1);
});

test('Test 4: openFfaQuestionInSession binds initial duration, deadline, and stable resolution key', () => {
  const session = createLocalFfaSession();
  const startTime = 1000000;
  const question = { id: 42, points: 300, category: 'تاريخ', time_limit: 30 };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question,
    primaryPlayerId: 'player_1',
    tileId: 'tile-hist-300-42',
    currentTime: startTime
  });

  const q = sessionWithQ.active_question;
  assert.ok(q);
  assert.equal(q.questionId, 42);
  assert.equal(q.tileId, 'tile-hist-300-42');
  assert.equal(q.basePoints, 300);
  assert.equal(q.primaryPlayerId, 'player_1');
  assert.equal(q.phase, FFA_QUESTION_PHASES.PRIMARY_THINKING);
  assert.equal(q.currentAttemptPlayerId, 'player_1');
  assert.equal(q.timeLimitSeconds, 30);
  assert.equal(q.remainingTimeSeconds, 30);
  assert.equal(q.deadlineTimestamp, startTime + 30000);
  assert.equal(q.timerRunning, true);
  assert.equal(q.timerPaused, false);
  assert.equal(q.timeExpired, false);
  assert.equal(q.resolved, false);
});

test('Test 5: Timer recovery from deadline calculates remaining seconds without silent full reset (Requirement 2)', () => {
  const session = createLocalFfaSession();
  const startTime = 1000000;
  const question = { id: 10, points: 200 };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question,
    currentTime: startTime
  });

  // User leaves and reloads 12 seconds later (18 seconds remaining)
  const reloadTime = startTime + 12000;
  const serialized = JSON.parse(JSON.stringify(sessionWithQ));
  const restored = restoreFfaSession(serialized, { currentTime: reloadTime });

  assert.equal(restored.active_question.remainingTimeSeconds, 18);
  assert.equal(restored.active_question.timerRunning, true);
  assert.equal(restored.active_question.timeExpired, false);
  assert.equal(restored.active_question.needsTimeoutHandling, false);
});

test('Test 6: Timer recovery when time expired sets remaining to 0 and flags timeout handling without resetting to 30s (Requirement 2)', () => {
  const session = createLocalFfaSession();
  const startTime = 1000000;
  const question = { id: 10, points: 200 };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question,
    currentTime: startTime
  });

  // User leaves and reloads 35 seconds later (deadline expired by 5 seconds)
  const reloadTime = startTime + 35000;
  const serialized = JSON.parse(JSON.stringify(sessionWithQ));
  const restored = restoreFfaSession(serialized, { currentTime: reloadTime });

  // Must NOT reset to 30 seconds!
  assert.equal(restored.active_question.remainingTimeSeconds, 0);
  assert.equal(restored.active_question.timerRunning, false);
  assert.equal(restored.active_question.timeExpired, true);
  assert.equal(restored.active_question.needsTimeoutHandling, true);
});

test('Test 7: Paused timer recovery preserves exact remaining time without decrement (Requirement 2)', () => {
  const session = createLocalFfaSession();
  const startTime = 1000000;
  const question = { id: 10, points: 200 };

  let sessionWithQ = openFfaQuestionInSession(session, {
    question,
    currentTime: startTime
  });

  // Pause timer at 21 seconds remaining
  sessionWithQ = updateFfaQuestionTiming(sessionWithQ, {
    remainingTimeSeconds: 21,
    timerPaused: true,
    timerRunning: false,
    currentTime: startTime + 9000
  });

  // Reload 50 seconds later
  const reloadTime = startTime + 59000;
  const serialized = JSON.parse(JSON.stringify(sessionWithQ));
  const restored = restoreFfaSession(serialized, { currentTime: reloadTime });

  assert.equal(restored.active_question.remainingTimeSeconds, 21);
  assert.equal(restored.active_question.timerPaused, true);
  assert.equal(restored.active_question.timerRunning, false);
  assert.equal(restored.active_question.timeExpired, false);
});

test('Test 8: Timeout does NOT trigger trap penalty merely due to timeout, and advances to normal steal (Requirement 2)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 100, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 100, cards: ['trap'] },
      { id: 'p3', name: 'لاعب 3', score: 100, cards: [] }
    ]
  });

  // p2 places trap against p1
  const trapRes = activateFfaSessionCard(session, {
    cardId: 'trap',
    playerId: 'p2',
    targetPlayerId: 'p1'
  });
  assert.equal(trapRes.success, true);
  session = trapRes.session;

  // Open question with trap active against p1
  session = openFfaQuestionInSession(session, {
    question: { id: 55, points: 200 },
    primaryPlayerId: 'p1',
    currentTime: 1000
  });

  assert.equal(session.active_question.isTrapActive, true);
  assert.equal(session.active_question.trapTargetPlayerId, 'p1');

  // Time expires on p1's attempt (30s)
  const timeoutRes = handleFfaSessionTimeout(session, { currentTime: 31000 });
  assert.equal(timeoutRes.success, true);
  session = timeoutRes.session;

  // Key invariant: p1 was NOT penalized for simply timing out!
  assert.equal(session.active_question.penalizedPlayerId, null);
  // Transitions to NORMAL_STEAL with next player (p2) and 10s timer
  assert.equal(session.active_question.phase, FFA_QUESTION_PHASES.NORMAL_STEAL);
  assert.equal(session.active_question.currentAttemptPlayerId, 'p2');
  assert.deepEqual(session.active_question.attemptedPlayerIds, ['p1']);
  assert.equal(session.active_question.remainingTimeSeconds, FFA_TIMERS.STEAL_DURATION);
  assert.equal(session.active_question.deadlineTimestamp, 31000 + 10000);
});

test('Test 9: Guard prevents duplicate or premature timeout calls (Requirement 2)', () => {
  let session = createLocalFfaSession();
  session = openFfaQuestionInSession(session, {
    question: { id: 99, points: 200 },
    currentTime: 1000
  });

  // Calling timeout while timer is still running returns TIMER_STILL_RUNNING
  const prematureRes = handleFfaSessionTimeout(session, { currentTime: 5000 });
  assert.equal(prematureRes.success, false);
  assert.equal(prematureRes.reason, 'TIMER_STILL_RUNNING');

  // Trigger legitimate timeout at expiration
  const timeoutRes = handleFfaSessionTimeout(session, { currentTime: 31000 });
  assert.equal(timeoutRes.success, true);
  session = timeoutRes.session;

  // Calling timeout again immediately at same timestamp is rejected (new 10s timer is running!)
  const duplicateRes = handleFfaSessionTimeout(session, { currentTime: 31000 });
  assert.equal(duplicateRes.success, false);
  assert.equal(duplicateRes.reason, 'TIMER_STILL_RUNNING');
});

test('Test 10: Intercept Steal consumes card only on success, rejects duplicate activation, and survives recovery (Requirement 3)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['steal'] },
      { id: 'p3', name: 'لاعب 3', score: 0, cards: [] }
    ]
  });

  session = openFfaQuestionInSession(session, {
    question: { id: 7, points: 400 },
    primaryPlayerId: 'p1',
    currentTime: 10000
  });

  // 1. Successful intercept steal by p2
  const stealRes = activateFfaSessionCard(session, {
    cardId: 'steal',
    playerId: 'p2',
    currentTime: 15000
  });

  assert.equal(stealRes.success, true);
  session = stealRes.session;

  // p2's card inventory must have steal deducted
  const p2 = session.players.find(p => p.id === 'p2');
  assert.deepEqual(p2.cards, []);

  // active_question switched to INTERCEPT_THINKING
  assert.equal(session.active_question.phase, FFA_QUESTION_PHASES.INTERCEPT_THINKING);
  assert.equal(session.active_question.currentAttemptPlayerId, 'p2');
  assert.equal(session.active_question.interceptUsed, true);
  assert.equal(session.active_question.remainingTimeSeconds, 10);
  assert.equal(session.active_question.deadlineTimestamp, 15000 + 10000);

  // 2. Duplicate activation by p2 fails because card is no longer in inventory
  const dupRes1 = activateFfaSessionCard(session, {
    cardId: 'steal',
    playerId: 'p2',
    currentTime: 16000
  });
  assert.equal(dupRes1.success, false);
  assert.equal(dupRes1.reason, 'CARD_NOT_IN_INVENTORY');

  // 3. Serialize and restore: inventory and intercept state remain intact
  const serialized = JSON.parse(JSON.stringify(session));
  const restored = restoreFfaSession(serialized, { currentTime: 18000 });
  const restoredP2 = restored.players.find(p => p.id === 'p2');

  assert.deepEqual(restoredP2.cards, []);
  assert.equal(restored.active_question.phase, FFA_QUESTION_PHASES.INTERCEPT_THINKING);
  assert.equal(restored.active_question.remainingTimeSeconds, 7); // 25000 - 18000 = 7s

  // 4. Retry after recovery still fails
  const dupRes2 = activateFfaSessionCard(restored, {
    cardId: 'steal',
    playerId: 'p2',
    currentTime: 18000
  });
  assert.equal(dupRes2.success, false);
  assert.equal(dupRes2.reason, 'CARD_NOT_IN_INVENTORY');
});

test('Test 11: Rejected card activation does NOT consume card and leaves zero partial state (Requirement 3)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['double'] }
    ]
  });

  // p2 tries to activate 'double' when it is p1's turn
  const rejectedRes = activateFfaSessionCard(session, {
    cardId: 'double',
    playerId: 'p2'
  });

  assert.equal(rejectedRes.success, false);
  assert.equal(rejectedRes.reason, 'PRIMARY_ONLY');

  // p2's inventory is 100% untouched
  assert.deepEqual(rejectedRes.session.players[1].cards, ['double']);
  // pending effects are 100% untouched
  assert.equal(rejectedRes.session.pending_card_effects.double, false);
});

test('Test 12: In-question lifeline cards (swap, ai, expert) are deducted only for current attempting player', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['ai', 'expert'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['ai'] }
    ]
  });

  session = openFfaQuestionInSession(session, {
    question: { id: 1, points: 200 },
    primaryPlayerId: 'p1'
  });

  // p2 tries to use AI when p1 is attempting -> rejected
  const p2Ai = activateFfaSessionCard(session, {
    cardId: 'ai',
    playerId: 'p2'
  });
  assert.equal(p2Ai.success, false);
  assert.equal(p2Ai.reason, 'NOT_CURRENT_ATTEMPTING_PLAYER');
  assert.deepEqual(p2Ai.session.players[1].cards, ['ai']);

  // p1 uses AI -> accepted and deducted
  const p1Ai = activateFfaSessionCard(session, {
    cardId: 'ai',
    playerId: 'p1'
  });
  assert.equal(p1Ai.success, true);
  assert.deepEqual(p1Ai.session.players[0].cards, ['expert']);
  assert.equal(p1Ai.session.active_question.aiUsed, true);
});

test('Test 13: commitFfaQuestionResult is idempotent and prevents double scoring or double penalties (Requirement 1)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 100, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 100, cards: [] },
      { id: 'p3', name: 'لاعب 3', score: 100, cards: [] }
    ]
  });

  session = openFfaQuestionInSession(session, {
    question: { id: 50, points: 200 },
    tileId: 'tile-50',
    primaryPlayerId: 'p1'
  });

  // p1 answers correctly
  const answerRes = submitFfaSessionAnswer(session, {
    playerId: 'p1',
    isCorrect: true
  });
  assert.equal(answerRes.success, true);
  session = answerRes.session;
  assert.equal(session.active_question.resolved, true);

  // 1. First commit: points awarded, turn advanced, resolution recorded
  const commit1 = commitFfaQuestionResult(session);
  assert.equal(commit1.success, true);
  assert.equal(commit1.alreadyCommitted, false);
  session = commit1.session;

  const p1 = session.players.find(p => p.id === 'p1');
  assert.equal(p1.score, 300); // 100 + 200
  assert.deepEqual(session.committed_question_resolutions, ['tile-50']);
  assert.equal(isFfaQuestionCommitted(session, 'tile-50'), true);
  assert.deepEqual(session.used_tiles, ['tile-50']);
  assert.deepEqual(session.used_questions, [50]);
  assert.equal(session.current_turn, 'p2'); // advanced

  // 2. Repeated commit on the same session: NO-OP, no extra points!
  const commit2 = commitFfaQuestionResult(session);
  assert.equal(commit2.success, true);
  assert.equal(commit2.alreadyCommitted, true);
  assert.equal(commit2.session.players.find(p => p.id === 'p1').score, 300);
  assert.equal(commit2.session.current_turn, 'p2');

  // 3. Re-committing an active_question after reload also prevented
  const sessionCopy = {
    ...session,
    active_question: {
      questionId: 50,
      tileId: 'tile-50',
      resolutionKey: 'tile-50',
      resolved: true,
      resolution: {
        winnerPlayerId: 'p1',
        penalizedPlayerId: null,
        awardPoints: 200,
        penaltyPoints: 0
      }
    }
  };
  const commit3 = commitFfaQuestionResult(sessionCopy);
  assert.equal(commit3.success, true);
  assert.equal(commit3.alreadyCommitted, true);
  assert.equal(commit3.session.players.find(p => p.id === 'p1').score, 300);
});

test('Test 14: Sequential normal steal correctly handles wrong answer, transitions, and resolves exhausted', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] },
      { id: 'p3', name: 'لاعب 3', score: 0, cards: [] }
    ]
  });

  session = openFfaQuestionInSession(session, {
    question: { id: 77, points: 200 },
    primaryPlayerId: 'p1'
  });

  // p1 fails -> p2's turn in NORMAL_STEAL
  session = submitFfaSessionAnswer(session, { playerId: 'p1', isCorrect: false }).session;
  assert.equal(session.active_question.phase, FFA_QUESTION_PHASES.NORMAL_STEAL);
  assert.equal(session.active_question.currentAttemptPlayerId, 'p2');

  // p2 fails -> p3's turn in NORMAL_STEAL
  session = submitFfaSessionAnswer(session, { playerId: 'p2', isCorrect: false }).session;
  assert.equal(session.active_question.phase, FFA_QUESTION_PHASES.NORMAL_STEAL);
  assert.equal(session.active_question.currentAttemptPlayerId, 'p3');

  // p3 fails -> question resolved as EXHAUSTED (all players attempted)
  session = submitFfaSessionAnswer(session, { playerId: 'p3', isCorrect: false }).session;
  assert.equal(session.active_question.resolved, true);
  assert.equal(session.active_question.resolution.winnerPlayerId, null);
  assert.equal(session.active_question.resolution.awardPoints, 0);

  // Commit result
  session = commitFfaQuestionResult(session).session;
  assert.equal(session.players[0].score, 0);
  assert.equal(session.players[1].score, 0);
  assert.equal(session.players[2].score, 0);
  assert.equal(session.current_turn, 'p2');
});

test('Test 15: sessionStorage roundtrip with getStoredSession restores FFA session seamlessly', () => {
  memoryStorage.clear();

  const session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'بطل 1', score: 50, cards: ['shield'] },
      { id: 'p2', name: 'بطل 2', score: 75, cards: ['double'] }
    ]
  });

  saveSessionToStorage(session, 'game');
  const restoredResult = getStoredSession();

  assert.equal(restoredResult.view, 'game');
  assert.ok(restoredResult.session);
  assert.equal(restoredResult.session.game_mode, 'ffa');
  assert.equal(restoredResult.session.players.length, 2);
  assert.equal(restoredResult.session.players[0].score, 50);
});

test('Test 16: Two-team session compatibility: Two-team session is preserved unmodified by restoreFfaSession and getStoredSession', () => {
  memoryStorage.clear();

  const twoTeamSession = {
    id: 'local-legacy-1',
    team_a_name: 'فريق قاسيون',
    team_b_name: 'فريق بردى',
    team_a_score: 500,
    team_b_score: 300,
    current_turn: 'Team A',
    used_questions: [1, 2, 3],
    used_tiles: ['tile-1'],
    status: 'active'
  };

  // Direct restoreFfaSession call on two-team session returns original object unmodified
  const directRestored = restoreFfaSession(twoTeamSession);
  assert.deepEqual(directRestored, twoTeamSession);

  // Storage roundtrip preserves two-team session completely
  saveSessionToStorage(twoTeamSession, 'game');
  const fromStorage = getStoredSession();

  assert.equal(fromStorage.view, 'game');
  assert.equal(fromStorage.session.team_a_score, 500);
  assert.equal(fromStorage.session.team_b_score, 300);
  assert.equal(fromStorage.session.game_mode, undefined);
});

test('Test 17: Resilience: restoreFfaSession handles missing, malformed, or null fields safely', () => {
  assert.equal(restoreFfaSession(null), null);
  assert.equal(restoreFfaSession(undefined), undefined);
  assert.equal(restoreFfaSession('invalid'), 'invalid');

  const malformed = {
    game_mode: 'ffa',
    players: [
      { id: 'p1', name: null, score: 'corrupted', cards: null },
      null,
      { id: null, name: 'لاعب مجهول', score: NaN }
    ],
    player_order: null,
    used_questions: null,
    used_tiles: null,
    committed_question_resolutions: null,
    active_question: {
      questionId: null,
      basePoints: -50,
      remainingTimeSeconds: 'invalid',
      deadlineTimestamp: null,
      timerRunning: true
    }
  };

  const recovered = restoreFfaSession(malformed);
  assert.ok(recovered);
  assert.equal(recovered.players.length, 3);
  assert.equal(recovered.players[0].score, 0); // sanitized from 'corrupted'
  assert.deepEqual(recovered.players[0].cards, []); // sanitized from null
  assert.equal(recovered.players[2].score, 0); // sanitized from NaN
  assert.ok(Array.isArray(recovered.player_order));
  assert.ok(Array.isArray(recovered.used_questions));
  assert.ok(Array.isArray(recovered.used_tiles));
  assert.ok(Array.isArray(recovered.committed_question_resolutions));
  assert.equal(recovered.active_question.basePoints, 200); // sanitized fallback
});

test('Test 18 (Phase 2.3.1): Valid question selection preserves all question content fields in active_question', () => {
  const session = createLocalFfaSession();
  const qBankEntity = {
    id: 42,
    question_text: 'ما هي عاصمة سوريا وأقدم عاصمة مأهولة في التاريخ؟',
    answer: 'دمشق',
    approved_answer: 'دمشق (الشام)',
    category: 'تاريخ',
    points: 400,
    tileId: 'tile-history-400-42'
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: qBankEntity,
    tileId: qBankEntity.tileId
  });

  assert.ok(sessionWithQ.active_question);
  assert.equal(sessionWithQ.active_question.id, 42);
  assert.equal(sessionWithQ.active_question.question_text, 'ما هي عاصمة سوريا وأقدم عاصمة مأهولة في التاريخ؟');
  assert.equal(sessionWithQ.active_question.answer, 'دمشق');
  assert.equal(sessionWithQ.active_question.approved_answer, 'دمشق (الشام)');
  assert.equal(sessionWithQ.active_question.category, 'تاريخ');
  assert.equal(sessionWithQ.active_question.points, 400);
  assert.equal(sessionWithQ.active_question.basePoints, 400);
  assert.equal(sessionWithQ.active_question.tileId, 'tile-history-400-42');
});

test('Test 19 (Phase 2.3.1): First Player Selection Method and starterPlayerId initialization and persistence', () => {
  const players = [
    { id: 'player_1', name: 'سامر', cards: ['double'] },
    { id: 'player_2', name: 'ليلى', cards: ['shield'] },
    { id: 'player_3', name: 'عمر', cards: ['steal'] }
  ];

  // Option B: Order
  const sessionOrder = createLocalFfaSession({
    players,
    firstPlayerSelectionMethod: 'order',
    starterPlayerId: 'player_1'
  });
  assert.equal(sessionOrder.first_player_selection_method, 'order');
  assert.equal(sessionOrder.starter_player_id, 'player_1');
  assert.equal(sessionOrder.current_turn, 'player_1');

  // Option A: Random (picked player_2)
  const sessionRandom = createLocalFfaSession({
    players,
    firstPlayerSelectionMethod: 'random',
    starterPlayerId: 'player_2'
  });
  assert.equal(sessionRandom.first_player_selection_method, 'random');
  assert.equal(sessionRandom.starter_player_id, 'player_2');
  assert.equal(sessionRandom.current_turn, 'player_2');

  // Reload recovery preserves starter info
  const serialized = JSON.parse(JSON.stringify(sessionRandom));
  const restored = restoreFfaSession(serialized);
  assert.equal(restored.first_player_selection_method, 'random');
  assert.equal(restored.starter_player_id, 'player_2');
  assert.equal(restored.current_turn, 'player_2');
});

test('Test 20 (Phase 2.3.1): Question content and host pending winner survive reload roundtrip', () => {
  const session = createLocalFfaSession();
  const q = {
    id: 101,
    question_text: 'من هو الشاعر السوري الملقب بشاعر المرأة؟',
    answer: 'نزار قباني',
    approved_answer: 'نزار قباني',
    category: 'أدب وشعر',
    points: 600
  };

  const sessionWithQ = openFfaQuestionInSession(session, { question: q });
  // Host reveals answer and selects player_2 in judgment panel
  sessionWithQ.active_question = {
    ...sessionWithQ.active_question,
    show_answer: true,
    timerRunning: false,
    timerPaused: true,
    pending_winner_id: 'player_2'
  };

  const serialized = JSON.parse(JSON.stringify(sessionWithQ));
  const restored = restoreFfaSession(serialized);

  assert.ok(restored.active_question);
  assert.equal(restored.active_question.question_text, 'من هو الشاعر السوري الملقب بشاعر المرأة؟');
  assert.equal(restored.active_question.approved_answer, 'نزار قباني');
  assert.equal(restored.active_question.show_answer, true);
  assert.equal(restored.active_question.pending_winner_id, 'player_2');
  assert.equal(restored.active_question.timerRunning, false);
});

test('Test 21 (Phase 2.3.1): Host Judgment (مين جاوب؟) commits points to chosen winner and advances turn', () => {
  const session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'لاعب 1', score: 0, cards: ['double'] },
      { id: 'player_2', name: 'لاعب 2', score: 0, cards: [] },
      { id: 'player_3', name: 'لاعب 3', score: 0, cards: [] }
    ]
  });

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 200, points: 300 },
    tileId: 'tile-200'
  });

  // Host judges that player_2 (an opponent) answered correctly
  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'player_2' });
  assert.equal(commitRes.success, true);
  assert.equal(commitRes.session.players.find(p => p.id === 'player_2').score, 300);
  assert.equal(commitRes.session.players.find(p => p.id === 'player_1').score, 0);
  assert.ok(commitRes.session.used_tiles.includes('tile-200'));
  // Cyclical rotation advances turn from player_1 to player_2
  assert.equal(commitRes.session.current_turn, 'player_2');
  assert.equal(commitRes.session.active_question, null);

  // Idempotent: repeating commit cannot award points again
  const repeatRes = commitFfaQuestionResult(commitRes.session, {
    winnerPlayerId: 'player_2',
    tileId: 'tile-200'
  });
  assert.equal(repeatRes.alreadyCommitted, true);
  assert.equal(repeatRes.session.players.find(p => p.id === 'player_2').score, 300);
});

test('Test 22 (Rule: Nobody answers correctly on trapped question): Host Judgment choosing nobody gives 0 award, penalizes trapped target 1x base points, and advances turn', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'لاعب 1', score: 100, cards: [] },
      { id: 'player_2', name: 'لاعب 2', score: 100, cards: ['trap'] },
      { id: 'player_3', name: 'لاعب 3', score: 100, cards: [] }
    ]
  });

  // Player 2 placed a trap against Player 1
  session.pending_card_effects = { trap: true, trap_target_id: 'player_1', trap_placer_id: 'player_2' };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 300, points: 400 },
    tileId: 'tile-300'
  });

  assert.equal(sessionWithQ.active_question.isTrapActive, true);

  // Host clicks "لا توجد إجابة صحيحة" (nobody answered)
  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: null });
  assert.equal(commitRes.success, true);

  // Requirement: Nobody answering penalizes trapped player 1x base points (100 - 400 = -300)
  assert.equal(commitRes.session.players.find(p => p.id === 'player_1').score, -300);
  assert.equal(commitRes.session.players.find(p => p.id === 'player_2').score, 100);
  assert.ok(commitRes.session.used_tiles.includes('tile-300'));
  assert.equal(commitRes.session.current_turn, 'player_2');
});

test('Test 23 (Phase 2.3.1): Double doubles award only, while Trap penalty is 1x base points and applied when opponent answers', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'لاعب 1', score: 200, cards: ['double'] },
      { id: 'player_2', name: 'لاعب 2', score: 0, cards: ['trap'] },
      { id: 'player_3', name: 'لاعب 3', score: 0, cards: [] }
    ]
  });

  // Double active for primary + Trap active on primary
  session.pending_card_effects = {
    double: true,
    trap: true,
    trap_target_id: 'player_1',
    trap_placer_id: 'player_2'
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 400, points: 500 },
    tileId: 'tile-400'
  });

  assert.equal(sessionWithQ.active_question.isDouble, true);
  assert.equal(sessionWithQ.active_question.isTrapActive, true);

  // Case A: Opponent (player_3) answers correctly
  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'player_3' });
  assert.equal(commitRes.success, true);

  // Winner (player_3) gets doubled points (1000) because Double attaches to the question
  assert.equal(commitRes.session.players.find(p => p.id === 'player_3').score, 1000);
  // Trapped primary (player_1) gets 1x penalty (500 deducted, NEVER doubled!)
  assert.equal(commitRes.session.players.find(p => p.id === 'player_1').score, 200 - 500); // -300
});

test('Test 24 (Phase 2.3.1): Two-Team session compatibility remains 100% preserved', () => {
  const legacySession = {
    id: 'team-session-1',
    team_a_name: 'فريق قاسيون',
    team_b_name: 'فريق بردى',
    team_a_score: 800,
    team_b_score: 600,
    current_turn: 'Team A',
    used_questions: [1, 2, 3],
    used_tiles: ['A-1', 'B-2']
  };

  const restored = restoreFfaSession(legacySession);
  assert.deepEqual(restored, legacySession);
});

// ============================================================================
// Double Points Transfer Suite (FFA)
// ============================================================================

test('Test 25 (Double Points): Activating player answers correctly and receives double points', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 100, cards: ['double'] },
      { id: 'p2', name: 'لاعب 2', score: 100, cards: [] }
    ]
  });

  session.pending_card_effects = { double: true };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 101, points: 300 },
    tileId: 'tile-101'
  });

  assert.equal(sessionWithQ.active_question.isDouble, true);
  assert.equal(sessionWithQ.active_question.points, 300);

  const res = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'p1' });
  assert.equal(res.success, true);
  assert.equal(res.session.players.find(p => p.id === 'p1').score, 100 + (300 * 2)); // 700
  assert.equal(res.session.players.find(p => p.id === 'p2').score, 100);
});

test('Test 26 (Double Points): Activating player answers incorrectly, another player answers correctly and receives double points', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 50, cards: ['double'] },
      { id: 'p2', name: 'لاعب 2', score: 50, cards: [] },
      { id: 'p3', name: 'لاعب 3', score: 50, cards: [] }
    ]
  });

  session.pending_card_effects = { double: true };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 102, points: 400 },
    tileId: 'tile-102'
  });

  assert.equal(sessionWithQ.active_question.isDouble, true);

  // p2 answers correctly after p1 activated double
  const res = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'p2' });
  assert.equal(res.success, true);
  assert.equal(res.session.players.find(p => p.id === 'p1').score, 50); // Original activating player gets no points
  assert.equal(res.session.players.find(p => p.id === 'p2').score, 50 + (400 * 2)); // 850 (receives full double)
  assert.equal(res.session.players.find(p => p.id === 'p3').score, 50);
});

test('Test 27 (Double Points): A different player successfully steals the question and receives double points', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double'] },
      { id: 'p2', name: 'سارق', score: 0, cards: ['steal'] }
    ]
  });

  session.pending_card_effects = { double: true };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 103, points: 500 },
    tileId: 'tile-103'
  });

  // p2 intercepts question via steal card
  const stealRes = activateFfaSessionCard(sessionWithQ, { cardId: 'steal', playerId: 'p2' });
  assert.equal(stealRes.success, true);
  assert.equal(stealRes.session.active_question.isDouble, true);
  assert.equal(stealRes.session.active_question.currentAttemptPlayerId, 'p2');

  // p2 answers correctly
  const commitRes = commitFfaQuestionResult(stealRes.session, { winnerPlayerId: 'p2' });
  assert.equal(commitRes.success, true);
  assert.equal(commitRes.session.players.find(p => p.id === 'p2').score, 1000); // 500 * 2
  assert.equal(commitRes.session.players.find(p => p.id === 'p1').score, 0);
});

test('Test 28 (Double Points): Nobody answers correctly on a Double question and zero points are awarded', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 100, cards: ['double'] },
      { id: 'p2', name: 'لاعب 2', score: 100, cards: [] }
    ]
  });

  session.pending_card_effects = { double: true };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 104, points: 300 },
    tileId: 'tile-104'
  });

  const res = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'nobody' });
  assert.equal(res.success, true);
  assert.equal(res.session.players.find(p => p.id === 'p1').score, 100);
  assert.equal(res.session.players.find(p => p.id === 'p2').score, 100);
  assert.ok(res.session.used_tiles.includes('tile-104'));
});

test('Test 29 (Double Points): Trap penalty remains 1x base question points and is never doubled', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1 (وقع في الفخ)', score: 300, cards: ['double'] },
      { id: 'p2', name: 'لاعب 2 (أجاب)', score: 0, cards: [] }
    ]
  });

  session.pending_card_effects = {
    double: true,
    trap: true,
    trap_target_id: 'p1',
    trap_placer_id: 'p2'
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 105, points: 600 },
    tileId: 'tile-105'
  });

  // p2 answers correctly
  const res = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'p2' });
  assert.equal(res.success, true);
  // p2 gets double points (600 * 2 = 1200)
  assert.equal(res.session.players.find(p => p.id === 'p2').score, 1200);
  // p1 incurs 1x base penalty ONLY (600 deducted, NEVER 1200)
  assert.equal(res.session.players.find(p => p.id === 'p1').score, 300 - 600); // -300
});

test('Test 30 (Double Points): Idempotency prevents applying double points multiple times', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double'] }
    ]
  });

  session.pending_card_effects = { double: true };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 106, points: 400 },
    tileId: 'tile-106'
  });

  const firstCommit = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'p1' });
  assert.equal(firstCommit.success, true);
  assert.equal(firstCommit.alreadyCommitted, false);
  assert.equal(firstCommit.session.players[0].score, 800);

  // Second commit attempt
  const secondCommit = commitFfaQuestionResult(firstCommit.session, { winnerPlayerId: 'p1' });
  assert.equal(secondCommit.success, true);
  assert.equal(secondCommit.alreadyCommitted, true);
  assert.equal(secondCommit.session.players[0].score, 800); // NOT 1600!
});

test('Test 31 (Double Points): Restoring an active session preserves Double Points and commits exactly once', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] }
    ]
  });

  session.pending_card_effects = { double: true };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 107, points: 350 },
    tileId: 'tile-107'
  });

  // Simulate refresh / storage roundtrip
  const serialized = JSON.parse(JSON.stringify(sessionWithQ));
  const restored = restoreFfaSession(serialized);

  assert.equal(restored.active_question.isDouble, true);
  assert.equal(restored.active_question.points, 350);

  // Opponent answers on restored session
  const res = commitFfaQuestionResult(restored, { winnerPlayerId: 'p2' });
  assert.equal(res.success, true);
  assert.equal(res.session.players.find(p => p.id === 'p2').score, 700); // 350 * 2
});

test('Test 32 (Double Points): Question without Double Points retains normal scoring behavior', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] }
    ]
  });

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 108, points: 200 },
    tileId: 'tile-108'
  });

  assert.equal(sessionWithQ.active_question.isDouble, false);

  const res = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'p2' });
  assert.equal(res.success, true);
  assert.equal(res.session.players.find(p => p.id === 'p2').score, 200); // Normal 1x
});

test('Test 33 (Trap Targeting): Activating Trap allows choosing a player other than the current-turn player and stores selected target', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'أحمد', score: 0, cards: [] },
      { id: 'player_2', name: 'محمد', score: 0, cards: ['trap'] },
      { id: 'player_3', name: 'سارة', score: 0, cards: [] },
      { id: 'player_4', name: 'ليلى', score: 0, cards: [] }
    ]
  });

  // Current turn is player_1. Player 2 activates Trap against Player 3 (not player_1)
  const res = activateFfaSessionCard(session, {
    cardId: 'trap',
    playerId: 'player_2',
    targetPlayerId: 'player_3'
  });

  assert.equal(res.success, true);
  assert.equal(res.session.pending_card_effects.trap, true);
  assert.equal(res.session.pending_card_effects.trap_target_id, 'player_3');
  assert.equal(res.session.pending_card_effects.trap_placer_id, 'player_2');
  assert.ok(!res.session.players.find(p => p.id === 'player_2').cards.includes('trap'), 'Card is deducted from player 2');
});

test('Test 34 (Trap Targeting): Cancelling target selection does not consume the card or activate the Trap', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'أحمد', score: 0, cards: [] },
      { id: 'player_2', name: 'محمد', score: 0, cards: ['trap'] },
      { id: 'player_3', name: 'سارة', score: 0, cards: [] }
    ]
  });

  // Host activates trap for player_2 against player_3, but then cancels/untoggles before opening question
  const actRes = activateFfaSessionCard(session, {
    cardId: 'trap',
    playerId: 'player_2',
    targetPlayerId: 'player_3'
  });
  assert.equal(actRes.success, true);
  assert.ok(!actRes.session.players.find(p => p.id === 'player_2').cards.includes('trap'));

  // Cancel pending card
  const cancelRes = cancelPendingFfaCard(actRes.session, {
    cardId: 'trap',
    playerId: 'player_2'
  });
  assert.equal(cancelRes.success, true);
  assert.equal(cancelRes.session.pending_card_effects.trap, false);
  assert.equal(cancelRes.session.pending_card_effects.trap_target_id, null);
  assert.equal(cancelRes.session.pending_card_effects.trap_placer_id, null);
  assert.ok(cancelRes.session.players.find(p => p.id === 'player_2').cards.includes('trap'), 'Card is restored to player 2');
});

test('Test 35 (Trap Penalty): A different player answers correctly; the selected Trap target receives base penalty while current-turn player is not penalized', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'أحمد', score: 300, cards: [] },   // Current turn
      { id: 'player_2', name: 'محمد', score: 100, cards: ['trap'] }, // Placer
      { id: 'player_3', name: 'سارة', score: 500, cards: [] },   // Target
      { id: 'player_4', name: 'ليلى', score: 200, cards: [] }    // Winner
    ]
  });

  // Player 2 traps Player 3
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'player_3',
    trap_placer_id: 'player_2'
  };

  // Turn reaches Player 3 and Player 3 opens their question:
  session.current_turn = 'player_3';
  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 501, points: 500 },
    tileId: 'tile-501',
    primaryPlayerId: 'player_3'
  });

  assert.equal(sessionWithQ.active_question.trapTargetPlayerId, 'player_3');
  assert.equal(sessionWithQ.active_question.isTrapActive, true);

  // Host judges that Player 4 answered correctly
  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'player_4' });
  assert.equal(commitRes.success, true);

  // Assertions:
  // 1. Winner Player 4 receives +500: 200 + 500 = 700
  assert.equal(commitRes.session.players.find(p => p.id === 'player_4').score, 700);
  // 2. Trapped target Player 3 incurs -500 penalty: 500 - 500 = 0
  assert.equal(commitRes.session.players.find(p => p.id === 'player_3').score, 0);
  // 3. Current-turn Player 1 is NOT penalized: remains 300
  assert.equal(commitRes.session.players.find(p => p.id === 'player_1').score, 300);
  // 4. Placer Player 2 is unaffected: remains 100
  assert.equal(commitRes.session.players.find(p => p.id === 'player_2').score, 100);
});

test('Test 36 (Trap & Double Points): Double Points and Trap work together seamlessly (2x winner, 1x trap target)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'أحمد', score: 0, cards: ['double'] },
      { id: 'player_2', name: 'محمد', score: 0, cards: ['trap'] },
      { id: 'player_3', name: 'سارة', score: 0, cards: [] }
    ]
  });

  // Question value 500. Double is active. Player 2 is Trap target. Player 3 answers correctly.
  session.current_turn = 'player_2';
  session.pending_card_effects = {
    double: true,
    trap: true,
    trap_target_id: 'player_2',
    trap_placer_id: 'player_1'
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 502, points: 500 },
    tileId: 'tile-502',
    primaryPlayerId: 'player_2'
  });

  // Host judges that Player 3 answered correctly
  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'player_3' });
  assert.equal(commitRes.success, true);

  // Expected result from prompt:
  // - Player 3 receives +1000 points (500 * 2)
  // - Player 2 receives -500-point Trap penalty (1x base value, never doubled)
  // - Player 1 receives 0
  assert.equal(commitRes.session.players.find(p => p.id === 'player_3').score, 1000);
  assert.equal(commitRes.session.players.find(p => p.id === 'player_2').score, -500);
  assert.equal(commitRes.session.players.find(p => p.id === 'player_1').score, 0);
});

test('Test 37 (Trap Penalty): Selected Trap target answers correctly and cancels the trap penalty', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'أحمد', score: 200, cards: [] },
      { id: 'player_2', name: 'محمد', score: 200, cards: ['trap'] },
      { id: 'player_3', name: 'سارة', score: 300, cards: [] }
    ]
  });

  // Player 2 traps Player 3 on 400-point question
  session.current_turn = 'player_3';
  session.pending_card_effects = {
    double: true,
    trap: true,
    trap_target_id: 'player_3',
    trap_placer_id: 'player_2'
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 503, points: 400 },
    tileId: 'tile-503',
    primaryPlayerId: 'player_3'
  });

  // Host judges that trapped player Player 3 answered correctly!
  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'player_3' });
  assert.equal(commitRes.success, true);

  // Player 3 receives full doubled points (400 * 2 = 800) and trap penalty is canceled (no deduction)
  // 300 + 800 = 1100
  assert.equal(commitRes.session.players.find(p => p.id === 'player_3').score, 1100);
  assert.equal(commitRes.session.players.find(p => p.id === 'player_1').score, 200);
  assert.equal(commitRes.session.players.find(p => p.id === 'player_2').score, 200);
});

test('Test 38 (Trap Idempotency): Penalty is applied only once when committing the result repeatedly', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'أحمد', score: 100, cards: [] },
      { id: 'player_2', name: 'محمد', score: 200, cards: [] },
      { id: 'player_3', name: 'سارة', score: 500, cards: [] }
    ]
  });

  session.current_turn = 'player_2';
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'player_2',
    trap_placer_id: 'player_1'
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 504, points: 300 },
    tileId: 'tile-504',
    primaryPlayerId: 'player_2'
  });

  // First commit
  const firstCommit = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'player_3', tileId: 'tile-504' });
  assert.equal(firstCommit.success, true);
  assert.equal(firstCommit.session.players.find(p => p.id === 'player_3').score, 800);
  assert.equal(firstCommit.session.players.find(p => p.id === 'player_2').score, -100); // 200 - 300 = -100

  // Repeated commit with same tileId
  const repeatCommit = commitFfaQuestionResult(firstCommit.session, { winnerPlayerId: 'player_3', tileId: 'tile-504' });
  assert.equal(repeatCommit.alreadyCommitted, true);
  // Scores must be identical, not deducted twice!
  assert.equal(repeatCommit.session.players.find(p => p.id === 'player_3').score, 800);
  assert.equal(repeatCommit.session.players.find(p => p.id === 'player_2').score, -100);
});

test('Test 39 (Trap Persistence): Restoring session preserves Trap target across page reload and commits accurately', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'أحمد', score: 0, cards: [] },
      { id: 'player_2', name: 'محمد', score: 100, cards: ['trap'] },
      { id: 'player_3', name: 'سارة', score: 400, cards: [] }
    ]
  });

  session.current_turn = 'player_3';
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'player_3',
    trap_placer_id: 'player_2'
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 505, points: 400 },
    tileId: 'tile-505',
    primaryPlayerId: 'player_3'
  });

  // Simulate full browser storage serialization and recovery
  const serialized = JSON.parse(JSON.stringify(sessionWithQ));
  const restored = restoreFfaSession(serialized);

  assert.equal(restored.active_question.isTrapActive, true);
  assert.equal(restored.active_question.trapTargetPlayerId, 'player_3');

  // Commit on restored session: Player 1 answers correctly
  const commitRes = commitFfaQuestionResult(restored, { winnerPlayerId: 'player_1' });
  assert.equal(commitRes.success, true);

  // Player 1 +400, Player 3 -400 (400 - 400 = 0)
  assert.equal(commitRes.session.players.find(p => p.id === 'player_1').score, 400);
  assert.equal(commitRes.session.players.find(p => p.id === 'player_3').score, 0);
});

test('Test 40 (Trap Invariant): Timer expiration alone does NOT trigger a trap penalty', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'أحمد', score: 500, cards: [] },
      { id: 'player_2', name: 'محمد', score: 500, cards: [] }
    ]
  });

  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'player_1',
    trap_placer_id: 'player_2'
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 506, points: 500 },
    tileId: 'tile-506'
  });

  // Primary timer expires
  const timeoutRes = handleFfaSessionTimeout(sessionWithQ, { force: true });
  assert.equal(timeoutRes.success, true);

  // Invariant: Timeout alone does NOT deduct trap penalty
  assert.equal(timeoutRes.session.players.find(p => p.id === 'player_1').score, 500);
  assert.equal(timeoutRes.session.players.find(p => p.id === 'player_2').score, 500);
});

test('Test 41 (Trap Rule): Nobody answers correctly on a trapped question; target loses base points', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'أحمد', score: 250, cards: [] },
      { id: 'player_2', name: 'محمد', score: 350, cards: [] },
      { id: 'player_3', name: 'سارة', score: 450, cards: [] }
    ]
  });

  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'player_3',
    trap_placer_id: 'player_2'
  };
  session.current_turn = 'player_3';

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 507, points: 300 },
    primaryPlayerId: 'player_3',
    tileId: 'tile-507'
  });
  assert.equal(sessionWithQ.active_question.isTrapActive, true);
  assert.equal(sessionWithQ.active_question.trapTargetPlayerId, 'player_3');

  // Host judges that nobody answered correctly
  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: null });
  assert.equal(commitRes.success, true);

  // Invariant: Target player_3 loses base points (450 - 300 = 150)
  assert.equal(commitRes.session.players.find(p => p.id === 'player_1').score, 250);
  assert.equal(commitRes.session.players.find(p => p.id === 'player_2').score, 350);
  assert.equal(commitRes.session.players.find(p => p.id === 'player_3').score, 150);
  assert.ok(commitRes.session.used_tiles.includes('tile-507'));
});

test('Test 42 (Trap Rule): Player placing the Trap cannot target themselves (CANNOT_TRAP_SELF)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'أحمد', score: 0, cards: [] },
      { id: 'player_2', name: 'محمد', score: 0, cards: ['trap'] }
    ]
  });

  // Player 2 attempts to target player_2
  const res = activateFfaSessionCard(session, {
    cardId: 'trap',
    playerId: 'player_2',
    targetPlayerId: 'player_2'
  });

  assert.equal(res.success, false);
  assert.equal(res.reason, 'CANNOT_TRAP_SELF');
  assert.ok(session.players.find(p => p.id === 'player_2').cards.includes('trap'), 'Card is preserved in inventory');
});

test('Test 43 (Bug 1 - Cancel target selection & refresh roundtrip): Cancelling target selection never consumes card, leaves state untouched, and survives reload', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'أحمد', score: 100, cards: [] },
      { id: 'player_2', name: 'محمد', score: 100, cards: ['trap'] },
      { id: 'player_3', name: 'سارة', score: 100, cards: [] }
    ]
  });

  // 1. Simulating modal opening and closing without confirmation:
  // GameBoard holds local modal state; session is untouched.
  assert.equal(session.pending_card_effects.trap, false);
  assert.equal(session.pending_card_effects.trap_target_id, null);
  assert.ok(session.players.find(p => p.id === 'player_2').cards.includes('trap'));

  // 2. Refresh page after cancellation
  const restoredAfterCancel = restoreFfaSession(JSON.parse(JSON.stringify(session)));
  assert.equal(restoredAfterCancel.pending_card_effects.trap, false);
  assert.equal(restoredAfterCancel.pending_card_effects.trap_target_id, null);
  assert.ok(restoredAfterCancel.players.find(p => p.id === 'player_2').cards.includes('trap'), 'Trap card remains available after refresh');

  // 3. Confirming target activates trap:
  const actRes = activateFfaSessionCard(session, {
    cardId: 'trap',
    playerId: 'player_2',
    targetPlayerId: 'player_3'
  });
  assert.equal(actRes.success, true);
  assert.equal(actRes.session.pending_card_effects.trap, true);
  assert.equal(actRes.session.pending_card_effects.trap_target_id, 'player_3');
  assert.ok(!actRes.session.players.find(p => p.id === 'player_2').cards.includes('trap'));

  // 4. Untoggling / canceling already active trap before question opens:
  const cancelRes = cancelPendingFfaCard(actRes.session, {
    cardId: 'trap',
    playerId: 'player_2'
  });
  assert.equal(cancelRes.success, true);
  assert.equal(cancelRes.session.pending_card_effects.trap, false);
  assert.equal(cancelRes.session.pending_card_effects.trap_target_id, null);
  assert.ok(cancelRes.session.players.find(p => p.id === 'player_2').cards.includes('trap'), 'Card is restored to inventory');

  // 5. Refreshing after untoggling preserves clean state:
  const restoredAfterUntoggle = restoreFfaSession(JSON.parse(JSON.stringify(cancelRes.session)));
  assert.equal(restoredAfterUntoggle.pending_card_effects.trap, false);
  assert.equal(restoredAfterUntoggle.pending_card_effects.trap_target_id, null);
  assert.ok(restoredAfterUntoggle.players.find(p => p.id === 'player_2').cards.includes('trap'));
});

test('Test 44 (Bug 2 & 3 - Target differs from current-turn player; negative score mutation and restoration)', () => {
  // Setup: player_1 has turn (score 300); player_3 is target (score 200); base points = 500
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'أحمد', score: 300, cards: [] },   // Current turn
      { id: 'player_2', name: 'محمد', score: 100, cards: ['trap'] }, // Placer
      { id: 'player_3', name: 'سارة', score: 200, cards: [] },   // Target
      { id: 'player_4', name: 'ليلى', score: 0, cards: [] }      // Winner
    ]
  });

  // Activate trap targeting player_3 (NOT player_1)
  const actRes = activateFfaSessionCard(session, {
    cardId: 'trap',
    playerId: 'player_2',
    targetPlayerId: 'player_3'
  });
  assert.equal(actRes.success, true);
  assert.equal(actRes.session.pending_card_effects.trap, true);
  assert.equal(actRes.session.pending_card_effects.trap_target_id, 'player_3');

  // Step A: Player 1 opens their own question while Player 3 is trapped:
  // Invariant: Trap must NOT activate on Player 1's question and must stay pending!
  const p1Question = openFfaQuestionInSession(actRes.session, {
    question: { id: 601, points: 500 },
    tileId: 'tile-601'
  });
  assert.equal(p1Question.active_question.isTrapActive, false);
  assert.equal(p1Question.active_question.trapTargetPlayerId, null);
  assert.equal(p1Question.pending_card_effects.trap, true);
  assert.equal(p1Question.pending_card_effects.trap_target_id, 'player_3');

  // Player 1 answers their question correctly:
  const p1Commit = commitFfaQuestionResult(p1Question, { winnerPlayerId: 'player_1' });
  assert.equal(p1Commit.success, true);
  // Player 1 receives +500: 300 + 500 = 800
  assert.equal(p1Commit.session.players.find(p => p.id === 'player_1').score, 800);
  // Player 3 is NOT penalized: remains 200!
  assert.equal(p1Commit.session.players.find(p => p.id === 'player_3').score, 200);
  // Pending trap is preserved!
  assert.equal(p1Commit.session.pending_card_effects.trap, true);
  assert.equal(p1Commit.session.pending_card_effects.trap_target_id, 'player_3');

  // Step B: Turn reaches Player 3 and Player 3 opens their question:
  let p3Session = { ...p1Commit.session, current_turn: 'player_3' };
  const p3Question = openFfaQuestionInSession(p3Session, {
    question: { id: 602, points: 500 },
    tileId: 'tile-602',
    primaryPlayerId: 'player_3'
  });

  // Now Trap becomes active on Player 3's question!
  assert.equal(p3Question.active_question.isTrapActive, true);
  assert.equal(p3Question.active_question.trapTargetPlayerId, 'player_3');
  assert.equal(p3Question.pending_card_effects.trap, false);

  // Player 4 answers correctly (steals/judged winner)
  const commitRes = commitFfaQuestionResult(p3Question, { winnerPlayerId: 'player_4' });
  assert.equal(commitRes.success, true);

  // 1. Winner Player 4 receives +500: 0 + 500 = 500
  assert.equal(commitRes.session.players.find(p => p.id === 'player_4').score, 500);
  // 2. Trapped target Player 3 loses base points: 200 - 500 = -300!
  assert.equal(commitRes.session.players.find(p => p.id === 'player_3').score, -300);
  // 3. Player 1 is unaffected: remains 800
  assert.equal(commitRes.session.players.find(p => p.id === 'player_1').score, 800);

  // Negative score persistence test: reload roundtrip preserves -300 without clamping
  const restored = restoreFfaSession(JSON.parse(JSON.stringify(commitRes.session)));
  assert.equal(restored.players.find(p => p.id === 'player_3').score, -300);
});

test('Test 45 (Bug 2 - Double Points + Trap penalty: doubled reward for winner, single base penalty for target)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'أحمد', score: 300, cards: [] },
      { id: 'player_2', name: 'محمد', score: 100, cards: ['trap'] },   // Placer
      { id: 'player_3', name: 'سارة', score: 200, cards: ['double'] }, // Target holding Double
      { id: 'player_4', name: 'ليلى', score: 100, cards: [] }      // Winner
    ]
  });

  // Player 2 traps Player 3
  const trapRes = activateFfaSessionCard(session, {
    cardId: 'trap',
    playerId: 'player_2',
    targetPlayerId: 'player_3'
  });
  assert.equal(trapRes.success, true);

  // Turn reaches Player 3; Player 3 activates Double Points on their turn
  let p3Session = { ...trapRes.session, current_turn: 'player_3' };
  const doubleRes = activateFfaSessionCard(p3Session, {
    cardId: 'double',
    playerId: 'player_3'
  });
  assert.equal(doubleRes.success, true);

  // Player 3 opens their question with base 500
  const sessionWithQ = openFfaQuestionInSession(doubleRes.session, {
    question: { id: 602, points: 500 },
    tileId: 'tile-602',
    primaryPlayerId: 'player_3'
  });
  assert.equal(sessionWithQ.active_question.isDouble, true);
  assert.equal(sessionWithQ.active_question.isTrapActive, true);
  assert.equal(sessionWithQ.active_question.trapTargetPlayerId, 'player_3');

  // Player 4 answers correctly (steals/judged winner)
  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'player_4' });
  assert.equal(commitRes.success, true);

  // Winner receives doubled points: 100 + (500 * 2) = 1100
  assert.equal(commitRes.session.players.find(p => p.id === 'player_4').score, 1100);
  // Trap target receives single 1x base penalty: 200 - 500 = -300 (NOT doubled to -1000!)
  assert.equal(commitRes.session.players.find(p => p.id === 'player_3').score, -300);
  // Player 1 is unaffected: remains 300
  assert.equal(commitRes.session.players.find(p => p.id === 'player_1').score, 300);
});

test('Test 46 (Bug 2 - Shield cancels Trap under existing rules)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'أحمد', score: 300, cards: [] },
      { id: 'player_2', name: 'محمد', score: 100, cards: ['trap'] },
      { id: 'player_3', name: 'سارة', score: 200, cards: ['shield'] }, // Target holding Shield
      { id: 'player_4', name: 'ليلى', score: 100, cards: [] }
    ]
  });

  // Player 2 traps Player 3
  const trapRes = activateFfaSessionCard(session, {
    cardId: 'trap',
    playerId: 'player_2',
    targetPlayerId: 'player_3'
  });
  assert.equal(trapRes.success, true);

  // Player 3 protects themselves with Shield
  const shieldRes = activateFfaSessionCard(trapRes.session, {
    cardId: 'shield',
    playerId: 'player_3',
    targetPlayerId: 'player_3'
  });
  assert.equal(shieldRes.success, true);
  assert.equal(shieldRes.session.pending_card_effects.shield, true);

  // Turn reaches Player 3 and Player 3 opens question: Shield neutralizes the trap
  let p3Session = { ...shieldRes.session, current_turn: 'player_3' };
  const sessionWithQ = openFfaQuestionInSession(p3Session, {
    question: { id: 603, points: 500 },
    tileId: 'tile-603',
    primaryPlayerId: 'player_3'
  });
  assert.equal(sessionWithQ.active_question.isShieldActive, true);
  assert.equal(sessionWithQ.active_question.isTrapActive, false);
  assert.equal(sessionWithQ.active_question.trapTargetPlayerId, null);

  // Player 4 answers correctly
  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'player_4' });
  assert.equal(commitRes.success, true);

  // Player 4 gets award: 100 + 500 = 600
  assert.equal(commitRes.session.players.find(p => p.id === 'player_4').score, 600);
  // Player 3 incurs NO penalty because shield neutralized trap: remains 200!
  assert.equal(commitRes.session.players.find(p => p.id === 'player_3').score, 200);
  assert.equal(commitRes.session.players.find(p => p.id === 'player_1').score, 300);
});

test('Test 47 (Single Source of Truth - Trap target never inferred from current_turn or primary)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'pA', name: 'أحمد', score: 100, cards: [] },       // Turn
      { id: 'pB', name: 'محمد', score: 100, cards: ['trap'] },   // Placer
      { id: 'pC', name: 'سارة', score: 100, cards: [] }        // Target
    ]
  });

  // Activate trap explicitly targeting pC
  const actRes = activateFfaSessionCard(session, {
    cardId: 'trap',
    playerId: 'pB',
    targetPlayerId: 'pC'
  });
  assert.equal(actRes.session.pending_card_effects.trap_target_id, 'pC');

  // pA opens question: Trap does not activate
  const pAQuestion = openFfaQuestionInSession(actRes.session, {
    question: { id: 604, points: 200 },
    primaryPlayerId: 'pA'
  });
  assert.equal(pAQuestion.active_question.isTrapActive, false);
  assert.equal(pAQuestion.pending_card_effects.trap_target_id, 'pC');

  // Turn rotates to pC; pC opens question: Trap activates strictly for pC!
  let pCSession = { ...actRes.session, current_turn: 'pC' };
  const sessionWithQ = openFfaQuestionInSession(pCSession, {
    question: { id: 604, points: 200 },
    primaryPlayerId: 'pC'
  });

  assert.equal(sessionWithQ.active_question.trapTargetPlayerId, 'pC');
  assert.equal(sessionWithQ.active_question.isTrapActive, true);
  assert.notEqual(sessionWithQ.active_question.trapTargetPlayerId, 'pA');

  // Reload while question is open
  const restored = restoreFfaSession(JSON.parse(JSON.stringify(sessionWithQ)));
  assert.equal(restored.active_question.trapTargetPlayerId, 'pC');
  assert.equal(restored.active_question.isTrapActive, true);

  // Commit question: pC answered correctly (target answers)
  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'pC' });
  assert.equal(commitRes.success, true);
  // Target answering correctly cancels trap: awards points, 0 penalty
  assert.equal(commitRes.session.players.find(p => p.id === 'pC').score, 300);
  assert.equal(commitRes.session.players.find(p => p.id === 'pA').score, 100);

  // Turn rotates to next player, active question cleared, pending effects clean
  assert.equal(commitRes.session.active_question, null);
  assert.equal(commitRes.session.pending_card_effects.trap, false);
  assert.equal(commitRes.session.pending_card_effects.trap_target_id, null);
});

test('Test 48 (Lifecycle Engine Integration: submitFfaAnswer awards winner and penalizes trap target in single step)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 300, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 200, cards: ['trap'] },
      { id: 'p3', name: 'لاعب 3', score: 200, cards: [] }
    ]
  });

  // p2 traps p3
  const actRes = activateFfaSessionCard(session, {
    cardId: 'trap',
    playerId: 'p2',
    targetPlayerId: 'p3'
  });

  // p3 opens their trapped question
  let p3Session = { ...actRes.session, current_turn: 'p3' };
  const sessionWithQ = openFfaQuestionInSession(p3Session, {
    question: { id: 605, points: 500 },
    primaryPlayerId: 'p3'
  });
  assert.equal(sessionWithQ.active_question.isTrapActive, true);
  assert.equal(sessionWithQ.active_question.trapTargetPlayerId, 'p3');

  // p3 fails their question -> p3 incurs penalty
  const failRes = submitFfaSessionAnswer(sessionWithQ, { playerId: 'p3', isCorrect: false });
  assert.equal(failRes.success, true);
  assert.equal(failRes.session.active_question.penalizedPlayerId, 'p3');

  // p1 steals in normal steal and answers correctly
  const answerRes = submitFfaSessionAnswer(failRes.session, {
    playerId: 'p1',
    isCorrect: true
  });
  assert.equal(answerRes.success, true);
  const answeredSession = answerRes.session;

  assert.equal(answeredSession.active_question.resolved, true);
  assert.equal(answeredSession.active_question.resolution.winnerPlayerId, 'p1');
  assert.equal(answeredSession.active_question.resolution.penalizedPlayerId, 'p3');
  assert.equal(answeredSession.active_question.resolution.penaltyPoints, 500);

  // Commit result
  const commitRes = commitFfaQuestionResult(answeredSession);
  assert.equal(commitRes.success, true);
  assert.equal(commitRes.session.players.find(p => p.id === 'p1').score, 800);
  assert.equal(commitRes.session.players.find(p => p.id === 'p3').score, -300); // 200 - 500 = -300!
});

test('Test 49 (Rule: Trap on Player 3 while Player 1 has turn does not activate on Player 1 question, and remains pending)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['trap'] },
      { id: 'p3', name: 'لاعب 3', score: 0, cards: [] }
    ]
  });

  // p2 traps p3 while p1 has turn
  const actRes = activateFfaSessionCard(session, {
    cardId: 'trap',
    playerId: 'p2',
    targetPlayerId: 'p3'
  });
  assert.equal(actRes.success, true);

  // p1 opens question
  const p1Q = openFfaQuestionInSession(actRes.session, {
    question: { id: 701, points: 200 },
    primaryPlayerId: 'p1'
  });

  // 1. Trap does NOT activate on p1's question
  assert.equal(p1Q.active_question.isTrapActive, false);
  assert.equal(p1Q.active_question.trapTargetPlayerId, null);
  // 2. Trap remains pending for p3
  assert.equal(p1Q.pending_card_effects.trap, true);
  assert.equal(p1Q.pending_card_effects.trap_target_id, 'p3');

  // p1 answers correctly
  const commit1 = commitFfaQuestionResult(p1Q, { winnerPlayerId: 'p1' });
  assert.equal(commit1.success, true);
  // p1 gets 200, p3 incurs 0 penalty
  assert.equal(commit1.session.players.find(p => p.id === 'p1').score, 200);
  assert.equal(commit1.session.players.find(p => p.id === 'p3').score, 0);
  // Trap remains pending after p1's question commits!
  assert.equal(commit1.session.pending_card_effects.trap, true);
  assert.equal(commit1.session.pending_card_effects.trap_target_id, 'p3');
});

test('Test 50 (Rule: Player 2 opens question before Player 3: no Trap penalty, Trap remains pending)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 200, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 100, cards: [] },
      { id: 'p3', name: 'لاعب 3', score: 300, cards: [] }
    ]
  });
  session.current_turn = 'p2';
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'p3',
    trap_placer_id: 'p1'
  };

  // p2 opens question
  const p2Q = openFfaQuestionInSession(session, {
    question: { id: 702, points: 400 },
    primaryPlayerId: 'p2'
  });

  assert.equal(p2Q.active_question.isTrapActive, false);
  assert.equal(p2Q.pending_card_effects.trap, true);
  assert.equal(p2Q.pending_card_effects.trap_target_id, 'p3');

  // p2 answers correctly
  const commit2 = commitFfaQuestionResult(p2Q, { winnerPlayerId: 'p2' });
  assert.equal(commit2.session.players.find(p => p.id === 'p2').score, 500);
  assert.equal(commit2.session.players.find(p => p.id === 'p3').score, 300);
  assert.equal(commit2.session.pending_card_effects.trap, true);
  assert.equal(commit2.session.pending_card_effects.trap_target_id, 'p3');
});

test('Test 51 (Rule: When Player 3 opens their own question, Trap activates; another answering penalizes Player 3)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 200, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 500, cards: [] },
      { id: 'p3', name: 'لاعب 3', score: 300, cards: [] }
    ]
  });
  session.current_turn = 'p3';
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'p3',
    trap_placer_id: 'p1'
  };

  // p3 opens question: Trap activates!
  const p3Q = openFfaQuestionInSession(session, {
    question: { id: 703, points: 300 },
    primaryPlayerId: 'p3'
  });
  assert.equal(p3Q.active_question.isTrapActive, true);
  assert.equal(p3Q.active_question.trapTargetPlayerId, 'p3');
  assert.equal(p3Q.pending_card_effects.trap, false);

  // p1 answers correctly (steals/judged winner)
  const commit3 = commitFfaQuestionResult(p3Q, { winnerPlayerId: 'p1' });
  assert.equal(commit3.session.players.find(p => p.id === 'p1').score, 500); // 200 + 300
  assert.equal(commit3.session.players.find(p => p.id === 'p3').score, 0);   // 300 - 300
  assert.equal(commit3.session.pending_card_effects.trap, false);
});

test('Test 52 (Rule: Pending and active Trap states survive session restoration without activating early or losing target)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] },
      { id: 'p3', name: 'لاعب 3', score: 0, cards: [] }
    ]
  });
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'p3',
    trap_placer_id: 'p2'
  };

  // 1. Serialization while pending on GameBoard
  const restoredBoard = restoreFfaSession(JSON.parse(JSON.stringify(session)));
  assert.equal(restoredBoard.pending_card_effects.trap, true);
  assert.equal(restoredBoard.pending_card_effects.trap_target_id, 'p3');

  // 2. Serialization while p1 is answering their question (pending trap NOT active on p1 question)
  const p1Q = openFfaQuestionInSession(restoredBoard, {
    question: { id: 704, points: 200 },
    primaryPlayerId: 'p1'
  });
  const restoredP1Q = restoreFfaSession(JSON.parse(JSON.stringify(p1Q)));
  assert.equal(restoredP1Q.active_question.isTrapActive, false);
  assert.equal(restoredP1Q.pending_card_effects.trap, true);
  assert.equal(restoredP1Q.pending_card_effects.trap_target_id, 'p3');

  // 3. Serialization while p3 is answering their question (trap IS active)
  let p3Session = { ...restoredBoard, current_turn: 'p3' };
  const p3Q = openFfaQuestionInSession(p3Session, {
    question: { id: 705, points: 200 },
    primaryPlayerId: 'p3'
  });
  const restoredP3Q = restoreFfaSession(JSON.parse(JSON.stringify(p3Q)));
  assert.equal(restoredP3Q.active_question.isTrapActive, true);
  assert.equal(restoredP3Q.active_question.trapTargetPlayerId, 'p3');
});

test('Test 53 (Rule: After the target question resolves, Trap cannot affect subsequent questions)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] },
      { id: 'p3', name: 'لاعب 3', score: 500, cards: [] }
    ]
  });
  session.current_turn = 'p3';
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'p3',
    trap_placer_id: 'p2'
  };

  // p3 opens and completes trapped question
  const p3Q = openFfaQuestionInSession(session, {
    question: { id: 706, points: 200 },
    primaryPlayerId: 'p3'
  });
  const commitP3 = commitFfaQuestionResult(p3Q, { winnerPlayerId: 'p1' });
  assert.equal(commitP3.session.pending_card_effects.trap, false);

  // Next turn (p1) opens another question: must have NO trap
  const nextQ = openFfaQuestionInSession(commitP3.session, {
    question: { id: 707, points: 200 },
    primaryPlayerId: 'p1'
  });
  assert.equal(nextQ.active_question.isTrapActive, false);
  assert.equal(nextQ.active_question.trapTargetPlayerId, null);
  assert.equal(nextQ.pending_card_effects.trap, false);
});

test('Test 54 (Rule: If target turn ends without opening a question, pending Trap remains pending)', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] },
      { id: 'p3', name: 'لاعب 3', score: 500, cards: [] }
    ]
  });
  session.current_turn = 'p3';
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'p3',
    trap_placer_id: 'p2'
  };

  // Turn is manually switched without opening question
  const nextTurn = getNextPlayerTurn(session.current_turn, session.players);
  const switchedSession = { ...session, current_turn: nextTurn };

  assert.equal(switchedSession.current_turn, 'p1');
  assert.equal(switchedSession.pending_card_effects.trap, true);
  assert.equal(switchedSession.pending_card_effects.trap_target_id, 'p3');
});

test('Test 55 (Case A - Missing behavior): Active Trap on Player 3 penalizes Player 3 by base points when nobody answers correctly', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'لاعب 1', score: 100, cards: [] },
      { id: 'player_2', name: 'لاعب 2', score: 100, cards: ['trap'] },
      { id: 'player_3', name: 'لاعب 3', score: 100, cards: [] }
    ]
  });

  session.current_turn = 'player_3';
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'player_3',
    trap_placer_id: 'player_2'
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 801, points: 200 },
    primaryPlayerId: 'player_3',
    tileId: 'tile-801'
  });
  assert.equal(sessionWithQ.active_question.isTrapActive, true);
  assert.equal(sessionWithQ.active_question.trapTargetPlayerId, 'player_3');

  // Nobody answers correctly
  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: null });
  assert.equal(commitRes.success, true);

  const p3 = commitRes.session.players.find(p => p.id === 'player_3');
  // Score drops from 100 to -100 (negative score supported)
  assert.equal(p3.score, -100);
});

test('Test 56 (Case B - Duplicate protection): Committing nobody-answered outcome twice deducts penalty only once', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'player_2', name: 'لاعب 2', score: 0, cards: [] },
      { id: 'player_3', name: 'لاعب 3', score: 100, cards: [] }
    ]
  });

  session.current_turn = 'player_3';
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'player_3',
    trap_placer_id: 'player_2'
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 802, points: 200 },
    primaryPlayerId: 'player_3',
    tileId: 'tile-802'
  });

  const commit1 = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'nobody', tileId: 'tile-802' });
  assert.equal(commit1.success, true);
  assert.equal(commit1.session.players.find(p => p.id === 'player_3').score, -100);

  // Commit again with same tile/resolution key
  const commit2 = commitFfaQuestionResult(commit1.session, { winnerPlayerId: 'nobody', tileId: 'tile-802' });
  assert.equal(commit2.success, true);
  assert.equal(commit2.alreadyCommitted, true);
  assert.equal(commit2.session.players.find(p => p.id === 'player_3').score, -100);
});

test('Test 57 (Case C - Other player wins): Player 1 answers Player 3 trapped question correctly; P1 gets reward and P3 loses base points', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'لاعب 1', score: 100, cards: [] },
      { id: 'player_2', name: 'لاعب 2', score: 100, cards: [] },
      { id: 'player_3', name: 'لاعب 3', score: 100, cards: [] }
    ]
  });

  session.current_turn = 'player_3';
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'player_3',
    trap_placer_id: 'player_2'
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 803, points: 200 },
    primaryPlayerId: 'player_3',
    tileId: 'tile-803'
  });

  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'player_1' });
  assert.equal(commitRes.success, true);

  assert.equal(commitRes.session.players.find(p => p.id === 'player_1').score, 300); // 100 + 200
  assert.equal(commitRes.session.players.find(p => p.id === 'player_3').score, -100); // 100 - 200
});

test('Test 58 (Case D - Target wins): Player 3 answers their own trapped question correctly; no Trap penalty', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'لاعب 1', score: 100, cards: [] },
      { id: 'player_2', name: 'لاعب 2', score: 100, cards: [] },
      { id: 'player_3', name: 'لاعب 3', score: 100, cards: [] }
    ]
  });

  session.current_turn = 'player_3';
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'player_3',
    trap_placer_id: 'player_2'
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 804, points: 200 },
    primaryPlayerId: 'player_3',
    tileId: 'tile-804'
  });

  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'player_3' });
  assert.equal(commitRes.success, true);

  assert.equal(commitRes.session.players.find(p => p.id === 'player_3').score, 300); // 100 + 200, 0 penalty
  assert.equal(commitRes.session.players.find(p => p.id === 'player_1').score, 100);
});

test('Test 59 (Case E - Shield): Valid Shield protects Player 3 from Trap; nobody answers correctly and 0 penalty is deducted', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'لاعب 1', score: 100, cards: [] },
      { id: 'player_2', name: 'لاعب 2', score: 100, cards: [] },
      { id: 'player_3', name: 'لاعب 3', score: 100, cards: ['shield'] }
    ]
  });

  session.current_turn = 'player_3';
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'player_3',
    trap_placer_id: 'player_2',
    shield: true
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 805, points: 200 },
    primaryPlayerId: 'player_3',
    tileId: 'tile-805'
  });

  assert.equal(sessionWithQ.active_question.isShieldActive, true);
  assert.equal(sessionWithQ.active_question.isTrapActive, false); // neutralized by shield

  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: null });
  assert.equal(commitRes.success, true);

  // Protected by shield: score remains 100
  assert.equal(commitRes.session.players.find(p => p.id === 'player_3').score, 100);
});

test('Test 60 (Case F - Double Points interaction): Double Points is active on Player 3 trapped question; nobody answers and P3 loses only 1x base points', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'لاعب 1', score: 100, cards: [] },
      { id: 'player_2', name: 'لاعب 2', score: 100, cards: [] },
      { id: 'player_3', name: 'لاعب 3', score: 300, cards: ['double'] }
    ]
  });

  session.current_turn = 'player_3';
  session.pending_card_effects = {
    double: true,
    trap: true,
    trap_target_id: 'player_3',
    trap_placer_id: 'player_2'
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 806, points: 200 },
    primaryPlayerId: 'player_3',
    tileId: 'tile-806'
  });

  assert.equal(sessionWithQ.active_question.isDouble, true);
  assert.equal(sessionWithQ.active_question.isTrapActive, true);

  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: 'nobody' });
  assert.equal(commitRes.success, true);

  // Penalty is 1x base points (200), not doubled (400). P3: 300 - 200 = 100
  assert.equal(commitRes.session.players.find(p => p.id === 'player_3').score, 100);
  assert.equal(commitRes.session.players.find(p => p.id === 'player_1').score, 100);
});

test('Test 61 (Case G - Pending Trap timing): Trap on Player 3 during Player 1 turn; Player 1 question with no correct answer does not penalize Player 3', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'لاعب 1', score: 200, cards: [] },
      { id: 'player_2', name: 'لاعب 2', score: 200, cards: [] },
      { id: 'player_3', name: 'لاعب 3', score: 200, cards: [] }
    ]
  });

  // Current turn is player_1, Trap is targeting player_3
  session.current_turn = 'player_1';
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'player_3',
    trap_placer_id: 'player_2'
  };

  // player_1 opens a question
  const p1Q = openFfaQuestionInSession(session, {
    question: { id: 807, points: 200 },
    primaryPlayerId: 'player_1',
    tileId: 'tile-807'
  });
  assert.equal(p1Q.active_question.isTrapActive, false);
  assert.equal(p1Q.pending_card_effects.trap, true);

  // Nobody answers player_1's question
  const commitP1 = commitFfaQuestionResult(p1Q, { winnerPlayerId: null });
  assert.equal(commitP1.success, true);

  // Player 3 loses NOTHING, Trap remains pending
  assert.equal(commitP1.session.players.find(p => p.id === 'player_3').score, 200);
  assert.equal(commitP1.session.pending_card_effects.trap, true);
  assert.equal(commitP1.session.pending_card_effects.trap_target_id, 'player_3');

  // Turn rotates to player_2 -> nobody answers, trap still pending
  const p2Q = openFfaQuestionInSession(commitP1.session, {
    question: { id: 808, points: 200 },
    primaryPlayerId: 'player_2',
    tileId: 'tile-808'
  });
  assert.equal(p2Q.active_question.isTrapActive, false);
  const commitP2 = commitFfaQuestionResult(p2Q, { winnerPlayerId: null });
  assert.equal(commitP2.session.players.find(p => p.id === 'player_3').score, 200);
  assert.equal(commitP2.session.pending_card_effects.trap, true);

  // Turn reaches player_3 -> player_3 opens their question
  const p3Q = openFfaQuestionInSession(commitP2.session, {
    question: { id: 809, points: 300 },
    primaryPlayerId: 'player_3',
    tileId: 'tile-809'
  });
  assert.equal(p3Q.active_question.isTrapActive, true);
  assert.equal(p3Q.active_question.trapTargetPlayerId, 'player_3');

  // Nobody answers player_3's question -> Player 3 now loses base points
  const commitP3 = commitFfaQuestionResult(p3Q, { winnerPlayerId: null });
  assert.equal(commitP3.success, true);
  assert.equal(commitP3.session.players.find(p => p.id === 'player_3').score, -100); // 200 - 300
});

test('Test 62 (Case H - Lifecycle cleanup and persistence): After penalty committed, Trap is cleared, does not affect next question, and persists across restore', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'لاعب 1', score: 100, cards: [] },
      { id: 'player_2', name: 'لاعب 2', score: 100, cards: [] },
      { id: 'player_3', name: 'لاعب 3', score: 200, cards: [] }
    ]
  });

  session.current_turn = 'player_3';
  session.pending_card_effects = {
    trap: true,
    trap_target_id: 'player_3',
    trap_placer_id: 'player_2'
  };

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 810, points: 250 },
    primaryPlayerId: 'player_3',
    tileId: 'tile-810'
  });

  const commitRes = commitFfaQuestionResult(sessionWithQ, { winnerPlayerId: null });
  assert.equal(commitRes.success, true);
  assert.equal(commitRes.session.pending_card_effects.trap, false);
  assert.equal(commitRes.session.active_question, null);

  // Restore session (simulating page refresh F5)
  const restored = restoreFfaSession(commitRes.session);
  assert.equal(restored.players.find(p => p.id === 'player_3').score, -50); // 200 - 250
  assert.equal(restored.pending_card_effects.trap, false);

  // Next question has NO trap
  const nextQ = openFfaQuestionInSession(restored, {
    question: { id: 811, points: 100 },
    primaryPlayerId: restored.current_turn,
    tileId: 'tile-811'
  });
  assert.equal(nextQ.active_question.isTrapActive, false);
  const nextCommit = commitFfaQuestionResult(nextQ, { winnerPlayerId: null });
  assert.equal(nextCommit.session.players.find(p => p.id === 'player_3').score, -50); // Unchanged!
});

// ============================================================================
// Phase 2.4 / Group 1: Question Lifecycle, Timer & Safe Exit / Card Refunds
// ============================================================================

test('Test 63 (Phase 2.4 - Timer Reset): Intercept and Normal Steal reset to 10s duration while Primary resets to 30s', () => {
  const session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['steal'] },
      { id: 'p3', name: 'لاعب 3', score: 0, cards: [] }
    ]
  });

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 901, points: 200 },
    primaryPlayerId: 'p1'
  });

  // Primary thinking phase timer reset
  assert.equal(sessionWithQ.active_question.phase, FFA_QUESTION_PHASES.PRIMARY_THINKING);
  const isPrimarySteal = sessionWithQ.active_question.phase === FFA_QUESTION_PHASES.INTERCEPT_THINKING || sessionWithQ.active_question.phase === FFA_QUESTION_PHASES.NORMAL_STEAL;
  const primaryDuration = isPrimarySteal ? FFA_TIMERS.STEAL_DURATION : FFA_TIMERS.PRIMARY_DURATION;
  assert.equal(primaryDuration, 30);

  // Intercept steal thinking phase timer reset
  const stealRes = activateFfaSessionCard(sessionWithQ, { cardId: 'steal', playerId: 'p2' });
  assert.equal(stealRes.success, true);
  assert.equal(stealRes.session.active_question.phase, FFA_QUESTION_PHASES.INTERCEPT_THINKING);
  const isInterceptSteal = stealRes.session.active_question.phase === FFA_QUESTION_PHASES.INTERCEPT_THINKING || stealRes.session.active_question.phase === FFA_QUESTION_PHASES.NORMAL_STEAL;
  const interceptDuration = isInterceptSteal ? FFA_TIMERS.STEAL_DURATION : FFA_TIMERS.PRIMARY_DURATION;
  assert.equal(interceptDuration, 10);

  // Normal steal phase timer reset (p2 times out in intercept thinking, p3 gets normal steal)
  const timeoutRes = handleFfaSessionTimeout(stealRes.session, { force: true });
  assert.equal(timeoutRes.success, true);
  assert.equal(timeoutRes.session.active_question.phase, FFA_QUESTION_PHASES.NORMAL_STEAL);
  assert.equal(timeoutRes.session.active_question.currentAttemptPlayerId, 'p3');
  const isNormalSteal = timeoutRes.session.active_question.phase === FFA_QUESTION_PHASES.INTERCEPT_THINKING || timeoutRes.session.active_question.phase === FFA_QUESTION_PHASES.NORMAL_STEAL;
  const normalStealDuration = isNormalSteal ? FFA_TIMERS.STEAL_DURATION : FFA_TIMERS.PRIMARY_DURATION;
  assert.equal(normalStealDuration, 10);
});

test('Test 64 (Phase 2.4 - Answer Reveal Phase): Revealing answer keeps a valid phase and show_answer flag', () => {
  const session = createLocalFfaSession();
  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 902, points: 400 },
    primaryPlayerId: 'player_1'
  });

  // Simulate handleRevealAnswer
  const revealedSession = {
    ...sessionWithQ,
    active_question: {
      ...sessionWithQ.active_question,
      show_answer: true,
      show_who_answered: false,
      phase: sessionWithQ.active_question.phase, // Remains PRIMARY_THINKING
      timerRunning: false,
      timerPaused: true
    }
  };

  assert.equal(revealedSession.active_question.phase, FFA_QUESTION_PHASES.PRIMARY_THINKING);
  assert.equal(revealedSession.active_question.show_answer, true);
  assert.equal(revealedSession.active_question.timerRunning, false);
  assert.equal(revealedSession.active_question.timerPaused, true);
});

test('Test 65 (Phase 2.4 - Answer Reveal Persistence): Saving and restoring session after revealing answer preserves revealed state', () => {
  const session = createLocalFfaSession();
  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 903, points: 200, question_text: 'سؤال اختبار كشف الإجابة', answer: 'دمشق' },
    primaryPlayerId: 'player_1'
  });

  const revealedSession = {
    ...sessionWithQ,
    active_question: {
      ...sessionWithQ.active_question,
      show_answer: true,
      phase: sessionWithQ.active_question.phase,
      timerRunning: false,
      timerPaused: true,
      remainingTimeSeconds: 15
    }
  };

  // Persist to storage and recover
  saveSessionToStorage(revealedSession, 'game');
  const restored = getStoredSession().session;

  assert.ok(restored);
  assert.ok(restored.active_question);
  assert.equal(restored.active_question.show_answer, true);
  assert.equal(restored.active_question.timerRunning, false);
  assert.equal(restored.active_question.timerPaused, true);
  assert.equal(restored.active_question.phase, FFA_QUESTION_PHASES.PRIMARY_THINKING);
  assert.equal(restored.active_question.question_text, 'سؤال اختبار كشف الإجابة');
  assert.equal(restored.active_question.answer, 'دمشق');
});

test('Test 66 (Phase 2.4 - Safe Exit & Refund): Exiting before answer reveal refunds consumed assistance cards and does not affect scores or tiles', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] }
    ]
  });

  // Activate double card
  const actRes = activateFfaSessionCard(session, { cardId: 'double', playerId: 'p1' });
  assert.equal(actRes.success, true);
  session = actRes.session;
  assert.deepEqual(session.players.find(p => p.id === 'p1').cards, []); // Consumed

  // Open question with double active
  session = openFfaQuestionInSession(session, {
    question: { id: 904, points: 400 },
    primaryPlayerId: 'p1',
    tileId: 'tile-904'
  });
  assert.equal(session.active_question.isDouble, true);

  // Return to board before revealing answer
  const canceledSession = cancelFfaActiveQuestion(session);

  // Verification:
  assert.equal(canceledSession.active_question, null);
  assert.deepEqual(canceledSession.players.find(p => p.id === 'p1').cards, ['double'], 'Double card refunded exactly once');
  assert.equal(canceledSession.players.find(p => p.id === 'p1').score, 0, 'No points awarded');
  assert.deepEqual(canceledSession.used_tiles, [], 'Tile not marked as used');
  assert.deepEqual(canceledSession.used_questions, [], 'Question not marked as used');
  assert.deepEqual(canceledSession.committed_question_resolutions, []);
  assert.equal(canceledSession.current_turn, 'p1', 'Turn stays with player');
});

test('Test 67 (Phase 2.4 - Safe Exit Scope): Cards not consumed for the active question are NOT refunded', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['expert'] }
    ]
  });

  // Open question without any card
  session = openFfaQuestionInSession(session, {
    question: { id: 905, points: 200 },
    primaryPlayerId: 'p1',
    tileId: 'tile-905'
  });

  const canceledSession = cancelFfaActiveQuestion(session);
  assert.equal(canceledSession.active_question, null);
  assert.deepEqual(canceledSession.players.find(p => p.id === 'p1').cards, []);
  assert.deepEqual(canceledSession.players.find(p => p.id === 'p2').cards, ['expert'], 'P2 cards unaffected');
});

test('Test 68 (Phase 2.4 - Safe Exit Idempotency): Repeating exit action does not duplicate card refund', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['freeze'] }
    ]
  });

  session = activateFfaSessionCard(session, { cardId: 'freeze', playerId: 'p1' }).session;
  assert.deepEqual(session.players[0].cards, []);

  session = openFfaQuestionInSession(session, {
    question: { id: 906, points: 200 },
    primaryPlayerId: 'p1'
  });
  assert.equal(session.active_question.isFreezeActive, true);

  // First cancellation
  const cancel1 = cancelFfaActiveQuestion(session);
  assert.deepEqual(cancel1.players[0].cards, ['freeze']);

  // Second cancellation on already canceled session
  const cancel2 = cancelFfaActiveQuestion(cancel1);
  assert.deepEqual(cancel2.players[0].cards, ['freeze'], 'Card is NOT duplicated');
  assert.equal(cancel2.players[0].cards.length, 1);
});

test('Test 69 (Phase 2.4 - Safe Exit Post-Reveal): Exiting after revealing answer does NOT refund cards', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] }
    ]
  });

  session = activateFfaSessionCard(session, { cardId: 'double', playerId: 'p1' }).session;
  session = openFfaQuestionInSession(session, {
    question: { id: 907, points: 400 },
    primaryPlayerId: 'p1'
  });

  // Reveal answer
  session.active_question = {
    ...session.active_question,
    show_answer: true
  };

  // Exit after reveal
  const postRevealExit = cancelFfaActiveQuestion(session);
  assert.equal(postRevealExit.active_question, null);
  assert.deepEqual(postRevealExit.players[0].cards, [], 'Cards consumed are NOT refunded after answer has been revealed');
  assert.ok(postRevealExit.used_questions.includes(907), 'Question 907 is burned into used_questions');
  assert.ok(postRevealExit.used_tiles.length > 0, 'Tile is burned into used_tiles');
  assert.equal(postRevealExit.current_turn, 'p2', 'Turn rotated to next player after burning question');
});

test('Test 70 (Phase 2.4 - Safe Exit Pending Trap): Exiting a question does NOT delete a pending Trap targeting a future player', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'player_1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'player_2', name: 'لاعب 2', score: 0, cards: ['trap'] },
      { id: 'player_3', name: 'لاعب 3', score: 0, cards: [] }
    ]
  });

  session.current_turn = 'player_1';

  // P2 places Trap on P3
  session = activateFfaSessionCard(session, {
    cardId: 'trap',
    playerId: 'player_2',
    targetPlayerId: 'player_3'
  }).session;

  assert.equal(session.pending_card_effects.trap, true);
  assert.equal(session.pending_card_effects.trap_target_id, 'player_3');
  assert.deepEqual(session.players.find(p => p.id === 'player_2').cards, []); // Trap consumed

  // Player 1 opens question (Trap does NOT activate because primary is P1, not P3)
  session = openFfaQuestionInSession(session, {
    question: { id: 908, points: 200 },
    primaryPlayerId: 'player_1'
  });
  assert.equal(session.active_question.isTrapActive, false);
  assert.equal(session.pending_card_effects.trap, true, 'Trap remains pending for P3');

  // Player 1 returns to board before reveal
  const canceled = cancelFfaActiveQuestion(session);
  assert.equal(canceled.active_question, null);
  assert.equal(canceled.pending_card_effects.trap, true, 'Pending Trap on P3 is preserved');
  assert.equal(canceled.pending_card_effects.trap_target_id, 'player_3');
  assert.deepEqual(canceled.players.find(p => p.id === 'player_2').cards, [], 'P2 trap is still pending, not refunded');
});

test('Test 71 (Phase 2.4 - Safe Exit After Storage Restore): Session restored from storage can safely exit with card refund', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double'] }
    ]
  });

  session = activateFfaSessionCard(session, { cardId: 'double', playerId: 'p1' }).session;
  session = openFfaQuestionInSession(session, {
    question: { id: 909, points: 200 },
    primaryPlayerId: 'p1'
  });

  // Save to storage and restore
  saveSessionToStorage(session, 'game');
  const restored = getStoredSession().session;

  assert.equal(restored.active_question.isDouble, true);
  assert.deepEqual(restored.players[0].cards, []);

  // Cancel question on restored session
  const canceled = cancelFfaActiveQuestion(restored);
  assert.equal(canceled.active_question, null);
  assert.deepEqual(canceled.players[0].cards, ['double'], 'Double refunded accurately after page reload');
});

test('Test 72 (Phase 2.4 - Multi-Card Refund): Intercept Steal + Double + Trap + Shield are all refunded to respective players', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double', 'shield'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['trap'] },
      { id: 'p3', name: 'لاعب 3', score: 0, cards: ['steal'] }
    ]
  });

  session.current_turn = 'p1';

  // 1. P2 places Trap targeting P1
  session = activateFfaSessionCard(session, { cardId: 'trap', playerId: 'p2', targetPlayerId: 'p1' }).session;
  // 2. P1 activates Shield
  session = activateFfaSessionCard(session, { cardId: 'shield', playerId: 'p1', targetPlayerId: 'p1' }).session;
  // 3. P1 activates Double
  session = activateFfaSessionCard(session, { cardId: 'double', playerId: 'p1' }).session;

  // Open question
  session = openFfaQuestionInSession(session, {
    question: { id: 910, points: 400 },
    primaryPlayerId: 'p1'
  });

  assert.equal(session.active_question.isDouble, true);
  assert.equal(session.active_question.isTrapActive, false, 'Trap neutralized by Shield');
  assert.equal(session.active_question.trapPlacerPlayerId, 'p2');
  assert.equal(session.active_question.isShieldActive, true);

  // 4. P3 triggers Intercept Steal
  session = activateFfaSessionCard(session, { cardId: 'steal', playerId: 'p3' }).session;
  assert.equal(session.active_question.interceptUsed, true);
  assert.equal(session.active_question.thiefPlayerId, 'p3');

  // All 4 cards have been consumed
  assert.deepEqual(session.players.find(p => p.id === 'p1').cards, []);
  assert.deepEqual(session.players.find(p => p.id === 'p2').cards, []);
  assert.deepEqual(session.players.find(p => p.id === 'p3').cards, []);

  // Cancel question before revealing answer
  const canceled = cancelFfaActiveQuestion(session);

  assert.equal(canceled.active_question, null);
  assert.deepEqual(canceled.players.find(p => p.id === 'p1').cards, ['double'], 'P1 gets double back');
  assert.deepEqual(canceled.players.find(p => p.id === 'p2').cards, [], 'P2 trap remains pending in session, not refunded to cards');
  assert.deepEqual(canceled.players.find(p => p.id === 'p3').cards, ['steal'], 'P3 gets steal back');
  assert.equal(canceled.pending_card_effects.trap, true, 'Trap remains pending on P1');
  assert.equal(canceled.pending_card_effects.trap_target_id, 'p1');
  assert.equal(canceled.pending_card_effects.trap_placer_id, 'p2');
  assert.equal(canceled.pending_card_effects.shield, true, 'Shield remains pending on P1');
});

// ============================================================================
// Phase 2.4: Quick Steal Card (السرقة الخاطفة) Mechanics and Validation Tests
// ============================================================================

test('Test 73 (Quick Steal Activation): Opponent activating steal transitions to INTERCEPT_THINKING, deducts card once, sets 10s timer', () => {
  const session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['steal'] }
    ]
  });

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 920, points: 300 },
    primaryPlayerId: 'p1'
  });

  assert.equal(sessionWithQ.active_question.phase, FFA_QUESTION_PHASES.PRIMARY_THINKING);
  assert.equal(sessionWithQ.active_question.currentAttemptPlayerId, 'p1');

  // Opponent P2 steals
  const stealRes = activateFfaSessionCard(sessionWithQ, { cardId: 'steal', playerId: 'p2' });
  assert.equal(stealRes.success, true);
  assert.equal(stealRes.session.active_question.phase, FFA_QUESTION_PHASES.INTERCEPT_THINKING);
  assert.equal(stealRes.session.active_question.currentAttemptPlayerId, 'p2');
  assert.equal(stealRes.session.active_question.thiefPlayerId, 'p2');
  assert.equal(stealRes.session.active_question.interceptUsed, true);
  assert.equal(stealRes.session.active_question.timeLimitSeconds, 10);
  assert.equal(stealRes.session.active_question.remainingTimeSeconds, 10);
  assert.ok(stealRes.session.active_question.deadlineTimestamp > Date.now());

  // Deducted exactly once from P2, P1 untouched
  assert.deepEqual(stealRes.session.players.find(p => p.id === 'p2').cards, []);
  assert.deepEqual(stealRes.session.players.find(p => p.id === 'p1').cards, []);
});

test('Test 74 (Quick Steal Self-Steal Prevention): Primary player cannot steal their own question', () => {
  const session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['steal'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] }
    ]
  });

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 921, points: 200 },
    primaryPlayerId: 'p1'
  });

  const stealRes = activateFfaSessionCard(sessionWithQ, { cardId: 'steal', playerId: 'p1' });
  assert.equal(stealRes.success, false);
  assert.equal(stealRes.reason, 'PRIMARY_CANNOT_STEAL');
  // Card remains in inventory
  assert.deepEqual(stealRes.session.players.find(p => p.id === 'p1').cards, ['steal']);
  assert.equal(stealRes.session.active_question.phase, FFA_QUESTION_PHASES.PRIMARY_THINKING);
});

test('Test 75 (Quick Steal Freeze Interaction): Steal is rejected with FROZEN reason when freeze is active', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['freeze'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['steal'] }
    ]
  });

  session = activateFfaSessionCard(session, { cardId: 'freeze', playerId: 'p1' }).session;
  session = openFfaQuestionInSession(session, {
    question: { id: 922, points: 200 },
    primaryPlayerId: 'p1'
  });

  assert.equal(session.active_question.isFreezeActive, true);

  const stealRes = activateFfaSessionCard(session, { cardId: 'steal', playerId: 'p2' });
  assert.equal(stealRes.success, false);
  assert.equal(stealRes.reason, 'FROZEN');
  // Card was not deducted from P2
  assert.deepEqual(stealRes.session.players.find(p => p.id === 'p2').cards, ['steal']);
});

test('Test 76 (Quick Steal Phase Guard): Steal is rejected when answer is revealed or question resolved', () => {
  const session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['steal'] }
    ]
  });

  let sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 923, points: 200 },
    primaryPlayerId: 'p1'
  });

  // Reveal answer
  sessionWithQ = {
    ...sessionWithQ,
    active_question: {
      ...sessionWithQ.active_question,
      show_answer: true
    }
  };

  const stealRes = activateFfaSessionCard(sessionWithQ, { cardId: 'steal', playerId: 'p2' });
  assert.equal(stealRes.success, false);
  assert.equal(stealRes.reason, 'INVALID_PHASE');
  assert.deepEqual(stealRes.session.players.find(p => p.id === 'p2').cards, ['steal']);
});

test('Test 77 (Quick Steal Idempotency): Repeating steal or multiple steals rejected and card deducted only once', () => {
  const session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['steal'] },
      { id: 'p3', name: 'لاعب 3', score: 0, cards: ['steal'] }
    ]
  });

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 924, points: 200 },
    primaryPlayerId: 'p1'
  });

  // P2 steals successfully
  const steal1 = activateFfaSessionCard(sessionWithQ, { cardId: 'steal', playerId: 'p2' });
  assert.equal(steal1.success, true);
  assert.deepEqual(steal1.session.players.find(p => p.id === 'p2').cards, []);

  // P2 tries to steal again (no longer has card)
  const steal2 = activateFfaSessionCard(steal1.session, { cardId: 'steal', playerId: 'p2' });
  assert.equal(steal2.success, false);
  assert.equal(steal2.reason, 'CARD_NOT_IN_INVENTORY');

  // P3 tries to steal question already intercepted (no longer in PRIMARY_THINKING phase)
  const steal3 = activateFfaSessionCard(steal1.session, { cardId: 'steal', playerId: 'p3' });
  assert.equal(steal3.success, false);
  assert.equal(steal3.reason, 'INVALID_PHASE');
  assert.deepEqual(steal3.session.players.find(p => p.id === 'p3').cards, ['steal']);
});

test('Test 78 (Quick Steal Session Persistence): Intercept state and 10s timer survive storage roundtrip', () => {
  const session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['steal'] }
    ]
  });

  const sessionWithQ = openFfaQuestionInSession(session, {
    question: { id: 925, points: 200 },
    primaryPlayerId: 'p1'
  });

  const stealRes = activateFfaSessionCard(sessionWithQ, { cardId: 'steal', playerId: 'p2' });
  assert.equal(stealRes.success, true);

  const serialized = JSON.stringify(stealRes.session);
  const parsed = JSON.parse(serialized);
  const restored = restoreFfaSession(parsed);

  assert.equal(restored.active_question.phase, FFA_QUESTION_PHASES.INTERCEPT_THINKING);
  assert.equal(restored.active_question.currentAttemptPlayerId, 'p2');
  assert.equal(restored.active_question.thiefPlayerId, 'p2');
  assert.equal(restored.active_question.interceptUsed, true);
  assert.equal(restored.active_question.timeLimitSeconds, 10);
  assert.ok(restored.active_question.remainingTimeSeconds > 0 && restored.active_question.remainingTimeSeconds <= 10);
});

// ============================================================================
// Phase 2.4: Pending Trap Retention on Question Cancellation Tests
// ============================================================================

test('Test 79 (Pending Trap Retention on Cancel): Canceling targeted player question restores Trap to pending_card_effects and does not duplicate card', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['trap'] }
    ]
  });

  session.current_turn = 'p1';

  // P2 traps P1
  session = activateFfaSessionCard(session, { cardId: 'trap', playerId: 'p2', targetPlayerId: 'p1' }).session;
  assert.equal(session.pending_card_effects.trap, true);
  assert.equal(session.pending_card_effects.trap_target_id, 'p1');
  assert.deepEqual(session.players.find(p => p.id === 'p2').cards, []);

  // P1 opens question
  session = openFfaQuestionInSession(session, {
    question: { id: 930, points: 200 },
    primaryPlayerId: 'p1'
  });
  assert.equal(session.active_question.isTrapActive, true);
  assert.equal(session.active_question.trapTargetPlayerId, 'p1');
  assert.equal(session.pending_card_effects.trap, false, 'Pending trap consumed by active question');

  // Cancel question before revealing answer
  const canceled = cancelFfaActiveQuestion(session);
  assert.equal(canceled.active_question, null);

  // Trap must be preserved in pending_card_effects, NOT refunded to P2's hand
  assert.equal(canceled.pending_card_effects.trap, true, 'Trap restored to pending_card_effects');
  assert.equal(canceled.pending_card_effects.trap_target_id, 'p1');
  assert.equal(canceled.pending_card_effects.trap_placer_id, 'p2');
  assert.deepEqual(canceled.players.find(p => p.id === 'p2').cards, [], 'P2 hand does not duplicate card');
});

test('Test 80 (Pending Trap Retried Question): Re-opening a new question after cancellation re-arms the preserved Trap', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 100, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 100, cards: ['trap'] }
    ]
  });

  session.current_turn = 'p1';

  // P2 traps P1
  session = activateFfaSessionCard(session, { cardId: 'trap', playerId: 'p2', targetPlayerId: 'p1' }).session;

  // P1 opens first question and cancels
  session = openFfaQuestionInSession(session, {
    question: { id: 931, points: 200 },
    primaryPlayerId: 'p1'
  });
  session = cancelFfaActiveQuestion(session);
  assert.equal(session.pending_card_effects.trap, true);

  // P1 opens a second question: Trap re-arms automatically!
  session = openFfaQuestionInSession(session, {
    question: { id: 932, points: 300 },
    primaryPlayerId: 'p1'
  });
  assert.equal(session.active_question.isTrapActive, true);
  assert.equal(session.active_question.trapTargetPlayerId, 'p1');
  assert.equal(session.active_question.trapPlacerPlayerId, 'p2');

  // When P2 answers correctly, P1 incurs the base trap penalty (300)
  const commit = commitFfaQuestionResult(session, { winnerPlayerId: 'p2' });
  assert.equal(commit.success, true);
  assert.equal(commit.session.players.find(p => p.id === 'p2').score, 400, 'P2 gets 100 + 300');
  assert.equal(commit.session.players.find(p => p.id === 'p1').score, -200, 'P1 gets 100 - 300');
  assert.equal(commit.session.pending_card_effects.trap, false, 'Trap consumed after final resolution');
});

test('Test 81 (Pending Trap Persistence Across Storage): Pending Trap preserved after cancellation survives storage restore roundtrip', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['trap'] }
    ]
  });

  session.current_turn = 'p1';
  session = activateFfaSessionCard(session, { cardId: 'trap', playerId: 'p2', targetPlayerId: 'p1' }).session;
  session = openFfaQuestionInSession(session, {
    question: { id: 933, points: 200 },
    primaryPlayerId: 'p1'
  });
  session = cancelFfaActiveQuestion(session);

  // Save to storage and restore
  saveSessionToStorage(session, 'game');
  const restored = getStoredSession().session;

  assert.equal(restored.pending_card_effects.trap, true);
  assert.equal(restored.pending_card_effects.trap_target_id, 'p1');
  assert.equal(restored.pending_card_effects.trap_placer_id, 'p2');
  assert.deepEqual(restored.players.find(p => p.id === 'p2').cards, []);
});

test('Test 82 (Pending Trap and Shield Interaction on Cancel): Both Trap and Shield remain pending together when question is canceled', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 100, cards: ['shield'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['trap'] }
    ]
  });

  session.current_turn = 'p1';

  // P2 traps P1, P1 activates Shield
  session = activateFfaSessionCard(session, { cardId: 'trap', playerId: 'p2', targetPlayerId: 'p1' }).session;
  session = activateFfaSessionCard(session, { cardId: 'shield', playerId: 'p1', targetPlayerId: 'p1' }).session;

  // Open question: Shield neutralizes trap for this question
  session = openFfaQuestionInSession(session, {
    question: { id: 934, points: 200 },
    primaryPlayerId: 'p1'
  });
  assert.equal(session.active_question.isShieldActive, true);
  assert.equal(session.active_question.isTrapActive, false);

  // Cancel question before reveal
  const canceled = cancelFfaActiveQuestion(session);
  assert.equal(canceled.active_question, null);

  // Both Trap and Shield must remain pending in session together
  assert.equal(canceled.pending_card_effects.trap, true, 'Trap remains pending');
  assert.equal(canceled.pending_card_effects.trap_target_id, 'p1');
  assert.equal(canceled.pending_card_effects.shield, true, 'Shield remains pending');
  assert.deepEqual(canceled.players.find(p => p.id === 'p1').cards, [], 'P1 does not duplicate shield into hand');
  assert.deepEqual(canceled.players.find(p => p.id === 'p2').cards, [], 'P2 does not duplicate trap into hand');

  // Re-opening question re-arms both Trap and Shield: Shield neutralizes trap on retry!
  const retrySession = openFfaQuestionInSession(canceled, {
    question: { id: 935, points: 200 },
    primaryPlayerId: 'p1'
  });
  assert.equal(retrySession.active_question.isShieldActive, true);
  assert.equal(retrySession.active_question.isTrapActive, false);
});

// ============================================================================
// Phase 2.4: Post-Reveal Question Burn & Safe Exit Regression Tests
// ============================================================================

test('Test 83 (Burn Question on Safe Exit After Answer Reveal): Exiting after answer reveal permanently burns question and tile and rotates turn', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 100, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 200, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  // Open question with specific category, points, and id
  session = openFfaQuestionInSession(session, {
    question: { id: 940, points: 200, category: 'history' },
    primaryPlayerId: 'p1',
    tileId: 'history-200-940'
  });
  assert.equal(session.active_question.tileId, 'history-200-940');

  // Reveal answer
  session.active_question = {
    ...session.active_question,
    show_answer: true
  };

  // Exit back to board after reveal
  const burnedSession = cancelFfaActiveQuestion(session);

  // Verifications:
  assert.equal(burnedSession.active_question, null, 'Active question is cleared');
  assert.ok(burnedSession.used_questions.includes(940), 'Question ID 940 is in used_questions');
  assert.ok(burnedSession.used_tiles.includes('history-200-940'), 'Tile ID history-200-940 is in used_tiles');
  assert.equal(burnedSession.current_turn, 'p2', 'Turn rotated to next player (p2)');
  assert.equal(burnedSession.players.find(p => p.id === 'p1').score, 100, 'Score is unchanged (0 award)');
  assert.equal(burnedSession.players.find(p => p.id === 'p2').score, 200, 'Score is unchanged');

  // Verify board completion rule recognizes tile as done
  assert.equal(isTileDone({ id: 940, tileId: 'history-200-940' }, burnedSession.used_tiles, burnedSession.used_questions), true);
  assert.equal(isFfaTileUsed(burnedSession, 'history-200-940'), true);
});

test('Test 84 (Burn Question Persistence Across Storage): Burned question tile survives storage roundtrip and remains unpickable', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  session = openFfaQuestionInSession(session, {
    question: { id: 941, points: 400, category: 'science' },
    primaryPlayerId: 'p1',
    tileId: 'science-400-941'
  });

  // Reveal answer and cancel
  session.active_question = {
    ...session.active_question,
    show_answer: true
  };
  const burnedSession = cancelFfaActiveQuestion(session);

  // Save to storage and restore
  saveSessionToStorage(burnedSession, 'game');
  const restored = getStoredSession().session;

  // Verifications on restored session
  assert.equal(restored.active_question, null);
  assert.ok(restored.used_questions.includes(941), 'Question preserved in restored used_questions');
  assert.ok(restored.used_tiles.includes('science-400-941'), 'Tile preserved in restored used_tiles');
  assert.equal(restored.current_turn, 'p2', 'Rotated turn preserved in restored session');
  assert.equal(isTileDone({ id: 941, tileId: 'science-400-941' }, restored.used_tiles, restored.used_questions), true);
  assert.equal(isFfaTileUsed(restored, 'science-400-941'), true);
});

test('Test 85 (Contrast Test - Safe Exit Before Reveal vs After Reveal): Exiting before reveal preserves question; exiting after reveal burns it', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double', 'freeze'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  // Part 1: Pre-reveal cancellation with Double points
  session = activateFfaSessionCard(session, { cardId: 'double', playerId: 'p1' }).session;
  session = openFfaQuestionInSession(session, {
    question: { id: 942, points: 200, category: 'sports' },
    primaryPlayerId: 'p1',
    tileId: 'sports-200-942'
  });
  assert.equal(session.active_question.isDouble, true);

  // Exit BEFORE revealing answer
  const preRevealExit = cancelFfaActiveQuestion(session);
  assert.equal(preRevealExit.active_question, null);
  assert.deepEqual(preRevealExit.players.find(p => p.id === 'p1').cards, ['freeze', 'double'], 'Double refunded');
  assert.equal(preRevealExit.used_questions.includes(942), false, 'Question 942 NOT burned');
  assert.equal(preRevealExit.used_tiles.includes('sports-200-942'), false, 'Tile sports-200-942 NOT burned');
  assert.equal(isTileDone({ id: 942, tileId: 'sports-200-942' }, preRevealExit.used_tiles, preRevealExit.used_questions), false);
  assert.equal(preRevealExit.current_turn, 'p1', 'Turn stays with p1');

  // Part 2: Post-reveal cancellation with Freeze
  session = activateFfaSessionCard(preRevealExit, { cardId: 'freeze', playerId: 'p1' }).session;
  session = openFfaQuestionInSession(session, {
    question: { id: 943, points: 300, category: 'geography' },
    primaryPlayerId: 'p1',
    tileId: 'geography-300-943'
  });
  session.active_question = {
    ...session.active_question,
    show_answer: true
  };

  // Exit AFTER revealing answer
  const postRevealExit = cancelFfaActiveQuestion(session);
  assert.equal(postRevealExit.active_question, null);
  assert.deepEqual(postRevealExit.players.find(p => p.id === 'p1').cards, ['double'], 'Freeze NOT refunded');
  assert.equal(postRevealExit.used_questions.includes(943), true, 'Question 943 IS burned');
  assert.equal(postRevealExit.used_tiles.includes('geography-300-943'), true, 'Tile geography-300-943 IS burned');
  assert.equal(isTileDone({ id: 943, tileId: 'geography-300-943' }, postRevealExit.used_tiles, postRevealExit.used_questions), true);
  assert.equal(postRevealExit.current_turn, 'p2', 'Turn rotated to p2');
});

test('Test 86 (Swapped Question Burn Handling with Multiple IDs): Burning a swapped question records all related question IDs and the board tile ID', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 50, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 50, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  // Open initial question with tileId
  session = openFfaQuestionInSession(session, {
    question: { id: 944, points: 500, category: 'cinema' },
    primaryPlayerId: 'p1',
    tileId: 'cinema-500-tile'
  });

  // Simulate swapping to replacement question 945
  session.active_question = {
    ...session.active_question,
    id: 945,
    questionId: 945,
    originalQuestionId: 944,
    tileId: 'cinema-500-tile',
    swapUsed: true,
    show_answer: true
  };

  const burned = cancelFfaActiveQuestion(session);

  // Both the original 944 and replacement 945 must be marked used
  assert.ok(burned.used_questions.includes(944), 'Original question ID 944 marked used');
  assert.ok(burned.used_questions.includes(945), 'Replacement question ID 945 marked used');
  assert.ok(burned.used_tiles.includes('cinema-500-tile'), 'Board tile ID marked used');
  assert.equal(burned.current_turn, 'p2', 'Turn rotated');

  // Both questions and the tile are considered done by isTileDone
  assert.equal(isTileDone({ id: 944, tileId: 'cinema-500-tile' }, burned.used_tiles, burned.used_questions), true);
  assert.equal(isTileDone({ id: 945, tileId: 'cinema-500-tile' }, burned.used_tiles, burned.used_questions), true);
});

// ============================================================================
// Phase 2.4 - Group 2 (Step 1): FFA Swap State Integration & Persistence Tests
// ============================================================================

test('Test 87 (Swap State Integration): Activating Swap updates active_question with replacement text, answer, and id, while preserving originalQuestion reference and tileId', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['swap'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  // Open initial question
  session = openFfaQuestionInSession(session, {
    question: {
      id: 101,
      question_text: 'ما هي عاصمة سوريا؟',
      answer: 'دمشق',
      category: 'geography',
      points: 200,
      tileId: 'geo-200-101'
    },
    primaryPlayerId: 'p1',
    tileId: 'geo-200-101'
  });

  const replacementQ = {
    id: 999,
    originalDbId: 999,
    question_text: 'ما هو أطول نهر في العالم؟',
    answer: 'نهر النيل',
    category: 'geography',
    points: 200,
    tileId: 'geo-200-101'
  };

  const res = activateFfaSessionCard(session, {
    cardId: 'swap',
    playerId: 'p1',
    replacementQuestion: replacementQ
  });

  assert.equal(res.success, true);
  const q = res.session.active_question;

  // Replacement question details are active
  assert.equal(q.id, 999);
  assert.equal(q.questionId, 999);
  assert.equal(q.question_text, 'ما هو أطول نهر في العالم؟');
  assert.equal(q.answer, 'نهر النيل');
  assert.equal(q.swapUsed, true);
  assert.equal(q.lifelineUsed, 'swap');

  // Original question and tile references are preserved
  assert.equal(q.tileId, 'geo-200-101');
  assert.equal(q.originalQuestionId, 101);
  assert.ok(q.originalQuestion, 'Original question snapshot exists');
  assert.equal(q.originalQuestion.id, 101);
  assert.equal(q.originalQuestion.question_text, 'ما هي عاصمة سوريا؟');
  assert.equal(q.originalQuestion.answer, 'دمشق');

  // Question is NOT added to used_questions yet before reveal or resolution
  assert.ok(!res.session.used_questions.includes(101));
  assert.ok(!res.session.used_questions.includes(999));
});

test('Test 88 (Swap Card Inventory & Deductions): Swap card is deducted once and cannot be used twice on the same question or without inventory', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['swap'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['swap'] }
    ]
  });
  session.current_turn = 'p1';

  session = openFfaQuestionInSession(session, {
    question: { id: 101, points: 200, question_text: 'سؤال أصلي', answer: 'إجابة أصلية' },
    primaryPlayerId: 'p1'
  });

  // Non-attempting player p2 cannot activate swap
  const p2Try = activateFfaSessionCard(session, {
    cardId: 'swap',
    playerId: 'p2',
    replacementQuestion: { id: 202, question_text: 'سؤال بديل' }
  });
  assert.equal(p2Try.success, false);
  assert.equal(p2Try.reason, 'NOT_CURRENT_ATTEMPTING_PLAYER');
  assert.deepEqual(session.players[1].cards, ['swap']);

  // Current attempting player p1 activates swap -> succeeds and deducted
  const p1Res = activateFfaSessionCard(session, {
    cardId: 'swap',
    playerId: 'p1',
    replacementQuestion: { id: 202, question_text: 'سؤال بديل', answer: 'إجابة بديلة' }
  });
  assert.equal(p1Res.success, true);
  assert.deepEqual(p1Res.session.players[0].cards, [], 'Swap deducted from p1');

  // Trying to swap again on same question -> rejected (already used)
  const p1TryAgain = activateFfaSessionCard(p1Res.session, {
    cardId: 'swap',
    playerId: 'p1',
    replacementQuestion: { id: 303, question_text: 'سؤال بديل ثانٍ' }
  });
  assert.equal(p1TryAgain.success, false);
});

test('Test 89 (Swap Preserves Tactical Modifiers): Swapping preserves Double Points, Trap status, scores, and turn sequence without clobbering', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 150, cards: ['double', 'swap'] },
      { id: 'p2', name: 'لاعب 2', score: 200, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  // Activate double before opening question
  const doubleAct = activateFfaSessionCard(session, { cardId: 'double', playerId: 'p1' });
  session = doubleAct.session;

  // Open question with Double active
  session = openFfaQuestionInSession(session, {
    question: { id: 50, points: 300, question_text: 'سؤال 50', answer: '50' },
    primaryPlayerId: 'p1'
  });
  assert.equal(session.active_question.isDouble, true);
  assert.equal(session.active_question.basePoints, 300);

  // Swap question
  const swapped = activateFfaSessionCard(session, {
    cardId: 'swap',
    playerId: 'p1',
    replacementQuestion: { id: 51, points: 300, question_text: 'سؤال 51', answer: '51' }
  });

  assert.equal(swapped.success, true);
  const q = swapped.session.active_question;
  assert.equal(q.isDouble, true, 'isDouble preserved after swap');
  assert.equal(q.basePoints, 300, 'basePoints preserved after swap');
  assert.equal(swapped.session.players[0].score, 150, 'Score untouched');
  assert.equal(swapped.session.current_turn, 'p1', 'Turn untouched');
});

test('Test 90 (Swap Persistence Roundtrip): Swapped active question survives serialization and restore without loss of replacement or original data', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['swap'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  session = openFfaQuestionInSession(session, {
    question: { id: 700, question_text: 'سؤال 700', answer: 'جواب 700', points: 400 },
    primaryPlayerId: 'p1',
    tileId: 'tile-700'
  });

  const swapped = activateFfaSessionCard(session, {
    cardId: 'swap',
    playerId: 'p1',
    replacementQuestion: { id: 701, question_text: 'سؤال 701', answer: 'جواب 701', points: 400 }
  });

  // Roundtrip through JSON serialization and restoreFfaSession / normalizeFfaSessionState
  const serialized = JSON.stringify(swapped.session);
  const restored = restoreFfaSession(JSON.parse(serialized));

  const q = restored.active_question;
  assert.ok(q, 'Active question exists after restore');
  assert.equal(q.id, 701, 'Replacement question ID preserved');
  assert.equal(q.question_text, 'سؤال 701', 'Replacement text preserved');
  assert.equal(q.answer, 'جواب 701', 'Replacement answer preserved');
  assert.equal(q.originalQuestionId, 700, 'Original question ID preserved');
  assert.equal(q.originalQuestion.question_text, 'سؤال 700', 'Original question snapshot preserved');
  assert.equal(q.tileId, 'tile-700', 'Tile ID preserved');
  assert.equal(q.swapUsed, true, 'swapUsed preserved');
  assert.deepEqual(restored.players[0].cards, [], 'Player inventory deduction preserved');

  // Test normalizeFfaSessionState alias
  assert.equal(typeof normalizeFfaSessionState, 'function');
  const normalized = normalizeFfaSessionState(JSON.parse(serialized));
  assert.equal(normalized.active_question.id, 701);
});

test('Test 91 (Non-Swap Lifelines & Regular Questions Unaffected): AI and Expert lifelines and normal questions operate without deviation', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['ai', 'expert'] }
    ]
  });
  session.current_turn = 'p1';

  session = openFfaQuestionInSession(session, {
    question: { id: 800, points: 200, question_text: 'سؤال عادي', answer: 'جواب عادي' },
    primaryPlayerId: 'p1'
  });

  const aiRes = activateFfaSessionCard(session, { cardId: 'ai', playerId: 'p1' });
  assert.equal(aiRes.success, true);
  assert.equal(aiRes.session.active_question.aiUsed, true);
  assert.equal(aiRes.session.active_question.id, 800);
  assert.ok(!aiRes.session.active_question.originalQuestionId, 'No originalQuestionId on unswapped question');

  const expertRes = activateFfaSessionCard(aiRes.session, { cardId: 'expert', playerId: 'p1' });
  assert.equal(expertRes.success, true);
  assert.equal(expertRes.session.active_question.expertUsed, true);
  assert.equal(expertRes.session.active_question.id, 800);
});

// ============================================================================
// Phase 2.4 - Group 2 (Step 2): FFA Question IDs & Unified Board Tile Tests
// ============================================================================

test('Test 92 (FFA Question ID Suffix Prevention): Replacement question in FFA mode never receives -teamB or team suffixes', () => {
  const currentQ = { id: 101, points: 200, category: 'history', tileId: 'hist-teamB-200' };
  const allQ = [
    { id: 101, points: 200, category: 'history' },
    { id: 102, points: 200, category: 'history', question_text: 'سؤال تاريخي جديد' }
  ];

  // In FFA mode (isFfa: true)
  const candidateFfa = findSwapQuestionCandidate({
    currentQuestion: currentQ,
    originalQuestion: currentQ,
    boardColumns: [],
    allQuestions: allQ,
    usedQuestions: [],
    teamSide: 'Team B', // even if teamSide was passed as Team B
    isFfa: true
  });

  assert.ok(candidateFfa, 'Candidate found');
  assert.equal(candidateFfa.id, 102, 'FFA question ID does NOT contain -teamB suffix');
  assert.equal(typeof candidateFfa.id, 'number', 'Numeric type preserved without string conversion');
  assert.equal(candidateFfa.originalDbId, 102);

  // In FFA mode with teamSide: 'ffa'
  const candidateFfaTeam = findSwapQuestionCandidate({
    currentQuestion: currentQ,
    originalQuestion: currentQ,
    boardColumns: [],
    allQuestions: allQ,
    usedQuestions: [],
    teamSide: 'ffa',
    isFfa: false
  });
  assert.equal(candidateFfaTeam.id, 102, 'teamSide: ffa does not append suffix');

  // Contrast with Team Mode (isFfa: false, teamSide: 'Team B')
  const candidateTeamModeB = findSwapQuestionCandidate({
    currentQuestion: currentQ,
    originalQuestion: currentQ,
    boardColumns: [],
    allQuestions: allQ,
    usedQuestions: [],
    teamSide: 'Team B',
    isFfa: false
  });
  assert.equal(candidateTeamModeB.id, '102-teamB', 'Team Mode Team B retains -teamB suffix');

  // Contrast with Team Mode (isFfa: false, teamSide: 'Team A')
  const candidateTeamModeA = findSwapQuestionCandidate({
    currentQuestion: currentQ,
    originalQuestion: currentQ,
    boardColumns: [],
    allQuestions: allQ,
    usedQuestions: [],
    teamSide: 'Team A',
    isFfa: false
  });
  assert.equal(candidateTeamModeA.id, 102, 'Team Mode Team A retains clean id');
});

test('Test 93 (Unified Board Tile Updating across Columns A and B): Swapped tile is found and updated whether in questionsA or questionsB without corrupting other tiles', () => {
  const colInitial = {
    category: 'sports',
    questionsA: [
      { id: 201, points: 200, tileId: 'sports-teamA-200', category: 'sports' },
      { id: 202, points: 400, tileId: 'sports-teamA-400', category: 'sports' }
    ],
    questionsB: [
      { id: '203-teamB', originalDbId: 203, points: 200, tileId: 'sports-teamB-200', category: 'sports' },
      { id: '204-teamB', originalDbId: 204, points: 400, tileId: 'sports-teamB-400', category: 'sports' }
    ]
  };

  const updateBoardColumns = (boardCols, originalTileId, currentQId, nextQ) => {
    return boardCols.map(col => {
      const matchTile = (q) => Boolean(
        (originalTileId && q.tileId === originalTileId) ||
        (currentQId != null && (q.id === currentQId || String(q.id) === String(currentQId)))
      );
      const updatedTile = (q) => ({
        ...nextQ,
        tileId: q.tileId || originalTileId,
        originalTileId: q.tileId || originalTileId,
        originalQuestionId: currentQId
      });
      return {
        ...col,
        questionsA: (col.questionsA || []).map(q => matchTile(q) ? updatedTile(q) : q),
        questionsB: (col.questionsB || []).map(q => matchTile(q) ? updatedTile(q) : q)
      };
    });
  };

  // Case 1: Swap tile in questionsA
  const nextQA = { id: 299, points: 200, category: 'sports', question_text: 'سؤال رياضي A جديد' };
  const updatedColsA = updateBoardColumns([colInitial], 'sports-teamA-200', 201, nextQA);

  assert.equal(updatedColsA[0].questionsA[0].id, 299, 'questionsA[0] updated to replacement question');
  assert.equal(updatedColsA[0].questionsA[0].tileId, 'sports-teamA-200', 'Original tileId preserved in questionsA');
  assert.equal(updatedColsA[0].questionsA[0].originalQuestionId, 201, 'originalQuestionId recorded');
  assert.equal(updatedColsA[0].questionsA[1].id, 202, 'questionsA[1] untouched');
  assert.equal(updatedColsA[0].questionsB[0].id, '203-teamB', 'questionsB untouched when swapping questionsA');

  // Case 2: Swap tile in questionsB
  const nextQB = { id: 399, points: 400, category: 'sports', question_text: 'سؤال رياضي B جديد' };
  const updatedColsB = updateBoardColumns([colInitial], 'sports-teamB-400', '204-teamB', nextQB);

  assert.equal(updatedColsB[0].questionsB[1].id, 399, 'questionsB[1] updated to replacement question');
  assert.equal(updatedColsB[0].questionsB[1].tileId, 'sports-teamB-400', 'Original tileId preserved in questionsB');
  assert.equal(updatedColsB[0].questionsB[1].originalQuestionId, '204-teamB', 'originalQuestionId recorded');
  assert.equal(updatedColsB[0].questionsB[0].id, '203-teamB', 'questionsB[0] untouched');
  assert.equal(updatedColsB[0].questionsA[0].id, 201, 'questionsA untouched when swapping questionsB');
});

test('Test 94 (tileId and isTileDone Compatibility): Updated tile preserves tileId and functions correctly with isTileDone', () => {
  const originalTile = { id: 401, tileId: 'arts-teamA-200', category: 'arts', points: 200 };
  const replacementCandidate = { id: 499, category: 'arts', points: 200, question_text: 'فن بديل' };

  const updatedTile = {
    ...replacementCandidate,
    tileId: originalTile.tileId,
    originalTileId: originalTile.tileId,
    originalQuestionId: originalTile.id
  };

  // Initially unplayed: not done
  assert.equal(isTileDone(updatedTile, [], []), false, 'Updated tile is not done initially');

  // Marked done via tileId in used_tiles
  assert.equal(isTileDone(updatedTile, ['arts-teamA-200'], []), true, 'Recognized done by tileId in used_tiles');

  // Marked done via replacement question ID in used_questions
  assert.equal(isTileDone(updatedTile, [], [499]), true, 'Recognized done by replacement ID in used_questions');
});

test('Test 95 (Full FFA Swap Flow with Board Tile & Session Integration): Clean question ID and board tile reference preserved through session lifecycle', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 100, cards: ['swap'] },
      { id: 'p2', name: 'لاعب 2', score: 100, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  // Tile from left column questionsB (originally had teamB in tileId)
  const boardTile = {
    id: 501,
    originalDbId: 501,
    points: 600,
    category: 'science',
    tileId: 'science-teamB-600',
    question_text: 'سؤال أصلي علوم',
    answer: 'إجابة أصلية'
  };

  session = openFfaQuestionInSession(session, {
    question: boardTile,
    primaryPlayerId: 'p1',
    tileId: boardTile.tileId
  });

  const allQuestions = [
    boardTile,
    { id: 502, points: 600, category: 'science', question_text: 'سؤال بديل علوم', answer: 'إجابة بديلة' }
  ];

  const candidate = findSwapQuestionCandidate({
    currentQuestion: session.active_question,
    originalQuestion: boardTile,
    boardColumns: [],
    allQuestions,
    usedQuestions: session.used_questions,
    teamSide: 'ffa',
    isFfa: true
  });

  assert.equal(candidate.id, 502, 'Clean replacement ID without -teamB');
  assert.equal(candidate.originalDbId, 502);
  assert.equal(candidate.tileId, 'science-teamB-600', 'Original tileId preserved on candidate');

  const activationRes = activateFfaSessionCard(session, {
    cardId: 'swap',
    playerId: 'p1',
    replacementQuestion: candidate
  });

  assert.equal(activationRes.success, true);
  const activeQ = activationRes.session.active_question;
  assert.equal(activeQ.id, 502);
  assert.equal(activeQ.questionId, 502);
  assert.equal(activeQ.originalQuestionId, 501);
  assert.equal(activeQ.tileId, 'science-teamB-600');
  assert.equal(activeQ.question_text, 'سؤال بديل علوم');
  assert.equal(activeQ.answer, 'إجابة بديلة');
  assert.equal(activeQ.points, 600);
  assert.deepEqual(activationRes.session.players[0].cards, [], 'Swap card deducted');
  assert.equal(activationRes.session.players[0].score, 100, 'Score preserved');
});

test('Test 96 (Candidate Exclusion & Robust Type-Safe ID Comparison): Numbers, strings, and team-suffixed IDs are safely excluded from swap pool', () => {
  const currentQ = { id: 601, points: 200, category: 'general' };
  const allQ = [
    { id: 601, points: 200, category: 'general' }, // current
    { id: 602, points: 200, category: 'general' }, // on board as string "602"
    { id: 603, points: 200, category: 'general' }, // on board as "603-teamB"
    { id: 604, points: 200, category: 'general' }, // in usedQuestions as string "604"
    { id: 605, points: 200, category: 'general' }  // clean candidate
  ];

  const boardCols = [{
    category: 'general',
    questionsA: [{ id: '602', points: 200 }],
    questionsB: [{ id: '603-teamB', originalDbId: 603, points: 200 }]
  }];

  const candidate = findSwapQuestionCandidate({
    currentQuestion: currentQ,
    originalQuestion: currentQ,
    boardColumns: boardCols,
    allQuestions: allQ,
    usedQuestions: ['604'],
    isFfa: true
  });

  assert.ok(candidate, 'Candidate found');
  assert.equal(candidate.id, 605, 'Excluded 601 (current), 602 (str on board), 603 (teamB on board), and 604 (str in used)');
});

// ============================================================================
// Phase 2.4 - Modal Close Resolution & False Burn Toast Prevention Tests
// ============================================================================

function evaluateModalCloseResolution(closeReason, currentActiveQuestion, session, isFfa = true) {
  const isCommitted = Boolean(
    closeReason &&
    typeof closeReason === 'object' &&
    closeReason.committed === true &&
    !('nativeEvent' in closeReason)
  );
  const wasRevealedAndBurned = Boolean(
    !isCommitted &&
    isFfa &&
    (currentActiveQuestion?.show_answer || session?.active_question?.show_answer) &&
    !(currentActiveQuestion?.resolved || session?.active_question?.resolved)
  );
  return {
    isCommitted,
    wasRevealedAndBurned,
    shouldCancel: Boolean(isFfa && !isCommitted)
  };
}

test('Test 97 (Commit Normal Question): Committing awards points, closes tile, and passes committed: true with zero burn alert', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 100, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 100, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  session = openFfaQuestionInSession(session, {
    question: { id: 701, points: 300, category: 'history' },
    primaryPlayerId: 'p1',
    tileId: 'history-300-701'
  });

  // Reveal answer
  session.active_question = { ...session.active_question, show_answer: true };
  const preCommitQuestionState = { ...session.active_question };

  // Host commits result for p1
  const commitRes = commitFfaQuestionResult(session, { winnerPlayerId: 'p1' });
  assert.equal(commitRes.success, true);
  assert.equal(commitRes.session.players.find(p => p.id === 'p1').score, 400);
  assert.ok(commitRes.session.used_questions.includes(701));
  assert.ok(commitRes.session.used_tiles.includes('history-300-701'));
  assert.equal(commitRes.session.active_question, null);

  // Modal closes with { committed: true }
  const closeEval = evaluateModalCloseResolution(
    { committed: true },
    preCommitQuestionState,
    session, // stale render session
    true
  );

  assert.equal(closeEval.isCommitted, true, 'Marked as committed');
  assert.equal(closeEval.wasRevealedAndBurned, false, 'Burn alert MUST NOT trigger');
  assert.equal(closeEval.shouldCancel, false, 'cancelFfaActiveQuestion MUST NOT run');
});

test('Test 98 (Commit Swapped Question): Committing after Swap awards points, closes original board tile, and suppresses burn alert', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 200, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 200, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  // Open initial tile
  session = openFfaQuestionInSession(session, {
    question: { id: 801, points: 400, category: 'science' },
    primaryPlayerId: 'p1',
    tileId: 'science-400-tile'
  });

  // Swap to replacement question 802
  session.active_question = {
    ...session.active_question,
    id: 802,
    questionId: 802,
    originalQuestionId: 801,
    tileId: 'science-400-tile',
    swapUsed: true,
    show_answer: true
  };
  const preCommitQuestion = { ...session.active_question };

  // Host commits result for p2 (steal or correct answer)
  const commitRes = commitFfaQuestionResult(session, { winnerPlayerId: 'p2' });
  assert.equal(commitRes.success, true);
  assert.equal(commitRes.session.players.find(p => p.id === 'p2').score, 600);
  assert.ok(commitRes.session.used_tiles.includes('science-400-tile'), 'Original board tile marked used');
  assert.ok(commitRes.session.used_questions.includes(802), 'Replacement question marked used');
  assert.equal(isTileDone({ id: 801, tileId: 'science-400-tile' }, commitRes.session.used_tiles, commitRes.session.used_questions), true);

  // Close with { committed: true }
  const closeEval = evaluateModalCloseResolution(
    { committed: true },
    preCommitQuestion,
    session,
    true
  );

  assert.equal(closeEval.isCommitted, true);
  assert.equal(closeEval.wasRevealedAndBurned, false, 'False burn alert suppressed for swapped question');
  assert.equal(closeEval.shouldCancel, false);
});

test('Test 99 (Exit After Answer Reveal Without Commit): Canceling/closing after reveal burns question and shows alert', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 100, cards: [] },
      { id: 'p2', name: 'لاعب 2', score: 100, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  session = openFfaQuestionInSession(session, {
    question: { id: 901, points: 200, category: 'sports' },
    primaryPlayerId: 'p1',
    tileId: 'sports-200-tile'
  });

  // Reveal answer without committing
  session.active_question = { ...session.active_question, show_answer: true };

  // User closes via Escape or close button without commit argument
  const closeEval = evaluateModalCloseResolution(
    undefined,
    session.active_question,
    session,
    true
  );

  assert.equal(closeEval.isCommitted, false);
  assert.equal(closeEval.wasRevealedAndBurned, true, 'Burn toast MUST trigger on uncommitted reveal exit');
  assert.equal(closeEval.shouldCancel, true);

  // cancelFfaActiveQuestion burns the question and rotates turn
  const canceled = cancelFfaActiveQuestion(session);
  assert.ok(canceled.used_questions.includes(901));
  assert.ok(canceled.used_tiles.includes('sports-200-tile'));
  assert.equal(canceled.current_turn, 'p2');
  assert.equal(canceled.players[0].score, 100, 'Zero points awarded');
});

test('Test 100 (Exit Before Answer Reveal): Exiting before reveal refunds consumed assistance cards without burn alert', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 100, cards: ['double'] },
      { id: 'p2', name: 'لاعب 2', score: 100, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  // Activate double card before opening question (pre-question timing)
  session = activateFfaSessionCard(session, { cardId: 'double', playerId: 'p1' }).session;
  assert.deepEqual(session.players[0].cards, [], 'Card consumed');

  session = openFfaQuestionInSession(session, {
    question: { id: 902, points: 200, category: 'art' },
    primaryPlayerId: 'p1',
    tileId: 'art-200-tile'
  });
  assert.equal(session.active_question.isDouble, true);
  assert.equal(session.active_question.show_answer, undefined);

  // User closes modal before reveal
  const closeEval = evaluateModalCloseResolution(
    undefined,
    session.active_question,
    session,
    true
  );

  assert.equal(closeEval.isCommitted, false);
  assert.equal(closeEval.wasRevealedAndBurned, false, 'No burn alert before reveal');
  assert.equal(closeEval.shouldCancel, true);

  const canceled = cancelFfaActiveQuestion(session);
  assert.deepEqual(canceled.players[0].cards, ['double'], 'Double card refunded to player 1');
  assert.equal(canceled.used_questions.includes(902), false, 'Question NOT burned');
  assert.equal(canceled.current_turn, 'p1', 'Turn stays with p1');
});

test('Test 101 (Failed Commit Handling): Failure to commit does not bypass error and is not treated as committed', () => {
  let session = createLocalFfaSession({
    players: [{ id: 'p1', name: 'لاعب 1', score: 50, cards: [] }]
  });
  session.active_question = null; // No active question to commit

  const res = commitFfaQuestionResult(session, { winnerPlayerId: 'p1' });
  assert.equal(res.success, false, 'Commit fails when no active question');

  // Since res.success is false, UI does not pass { committed: true }
  const closeEval = evaluateModalCloseResolution(
    { committed: false },
    null,
    session,
    true
  );
  assert.equal(closeEval.isCommitted, false);
});

test('Test 102 (Event Spoofing & Strict Truthiness Check): React SyntheticEvent or arbitrary objects cannot spoof committed: true', () => {
  const fakeClickEvent = {
    type: 'click',
    nativeEvent: {},
    target: { tagName: 'BUTTON' },
    preventDefault: () => {},
    stopPropagation: () => {}
  };

  const activeQ = { id: 903, show_answer: true };
  const session = { active_question: activeQ };

  // Passing click event
  const res1 = evaluateModalCloseResolution(fakeClickEvent, activeQ, session, true);
  assert.equal(res1.isCommitted, false);
  assert.equal(res1.wasRevealedAndBurned, true, 'Event treated as regular uncommitted close');

  // Passing truthy object without committed property
  const res2 = evaluateModalCloseResolution({ reason: 'close' }, activeQ, session, true);
  assert.equal(res2.isCommitted, false);

  // Passing string 'true' instead of boolean true
  const res3 = evaluateModalCloseResolution({ committed: 'true' }, activeQ, session, true);
  assert.equal(res3.isCommitted, false);

  // Passing null or undefined
  assert.equal(evaluateModalCloseResolution(null, activeQ, session, true).isCommitted, false);
  assert.equal(evaluateModalCloseResolution(undefined, activeQ, session, true).isCommitted, false);
});

// ============================================================================
// Phase 2.4 - Swap Timer 30s Full Reset & Intercept Interaction Tests
// ============================================================================

test('Test 103 (Swap Timer Reset to 30s): Successful Swap resets remainingTimeSeconds to 30, sets deadlineTimestamp to currentTime + 30000, and keeps timer running', () => {
  const t0 = 1700000000000;
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['swap'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  // Open initial question at t0
  session = openFfaQuestionInSession(session, {
    question: { id: 101, points: 200, category: 'history' },
    primaryPlayerId: 'p1',
    currentTime: t0
  });

  // Verify initial timing
  assert.equal(session.active_question.remainingTimeSeconds, 30);
  assert.equal(session.active_question.deadlineTimestamp, t0 + 30000);

  // Simulate 12 seconds passing: player swaps at t0 + 12000
  const tSwap = t0 + 12000;
  session.active_question = {
    ...session.active_question,
    remainingTimeSeconds: 18,
    deadlineTimestamp: t0 + 30000
  };

  const swapRes = activateFfaSessionCard(session, {
    cardId: 'swap',
    playerId: 'p1',
    replacementQuestion: { id: 102, points: 200, category: 'history', question_text: 'سؤال بديل' },
    currentTime: tSwap
  });

  assert.equal(swapRes.success, true);
  const q = swapRes.session.active_question;

  // Requirements: 30s full reset, new deadline, running, not paused, not expired
  assert.equal(q.remainingTimeSeconds, 30, 'Remaining seconds reset to 30');
  assert.equal(q.timeLimitSeconds, 30, 'Time limit is 30');
  assert.equal(q.deadlineTimestamp, tSwap + 30000, 'Deadline is exactly tSwap + 30000');
  assert.equal(q.timerRunning, true, 'Timer is running');
  assert.equal(q.timerPaused, false, 'Timer is not paused');
  assert.equal(q.timeExpired, false, 'Timer is not expired');
});

test('Test 104 (Swap Failure Preserves Timer): Failed Swap activation does not alter remainingTimeSeconds or deadlineTimestamp', () => {
  const t0 = 1700000000000;
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: [] }, // No swap card!
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['swap'] }
    ]
  });
  session.current_turn = 'p1';

  session = openFfaQuestionInSession(session, {
    question: { id: 101, points: 200, category: 'history' },
    primaryPlayerId: 'p1',
    currentTime: t0
  });

  session.active_question = {
    ...session.active_question,
    remainingTimeSeconds: 15,
    deadlineTimestamp: t0 + 30000
  };

  const tFail = t0 + 15000;
  const failRes = activateFfaSessionCard(session, {
    cardId: 'swap',
    playerId: 'p1',
    replacementQuestion: { id: 102, points: 200, category: 'history' },
    currentTime: tFail
  });

  assert.equal(failRes.success, false);
  assert.equal(failRes.session.active_question.remainingTimeSeconds, 15, 'Timer untouched on failure');
  assert.equal(failRes.session.active_question.deadlineTimestamp, t0 + 30000, 'Deadline untouched on failure');
});

test('Test 105 (Swap Session Restore Timing): Session restored after Swap uses new deadlineTimestamp and restores actual remaining seconds without granting an extra 30s', () => {
  const t0 = 1700000000000;
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['swap'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  session = openFfaQuestionInSession(session, {
    question: { id: 101, points: 200, category: 'history' },
    primaryPlayerId: 'p1',
    currentTime: t0
  });

  // Swap at t0 + 10s
  const tSwap = t0 + 10000;
  const swapRes = activateFfaSessionCard(session, {
    cardId: 'swap',
    playerId: 'p1',
    replacementQuestion: { id: 102, points: 200, category: 'history' },
    currentTime: tSwap
  });

  assert.equal(swapRes.session.active_question.deadlineTimestamp, tSwap + 30000);

  // Simulate refresh 8 seconds after swap: tRestore = tSwap + 8000 (22 seconds left before deadline)
  const tRestore = tSwap + 8000;
  const restored = restoreFfaSession(swapRes.session, { currentTime: tRestore });

  assert.equal(restored.active_question.deadlineTimestamp, tSwap + 30000, 'New deadline preserved across restore');
  assert.equal(restored.active_question.remainingTimeSeconds, 22, 'Calculates exactly 22 seconds remaining from new deadline');
  assert.equal(restored.active_question.timerRunning, true);
  assert.equal(restored.active_question.timeExpired, false);
});

test('Test 106 (Quick Steal After Swap): Opponent triggering Quick Steal after Swap receives exactly 10s, overriding 30s without regression', () => {
  const t0 = 1700000000000;
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['swap'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['steal'] }
    ]
  });
  session.current_turn = 'p1';

  session = openFfaQuestionInSession(session, {
    question: { id: 101, points: 200, category: 'history' },
    primaryPlayerId: 'p1',
    currentTime: t0
  });

  // Swap at t0 + 5s
  const tSwap = t0 + 5000;
  session = activateFfaSessionCard(session, {
    cardId: 'swap',
    playerId: 'p1',
    replacementQuestion: { id: 102, points: 200, category: 'history' },
    currentTime: tSwap
  }).session;

  assert.equal(session.active_question.remainingTimeSeconds, 30);
  assert.equal(session.active_question.deadlineTimestamp, tSwap + 30000);

  // Player 2 intercepts via Quick Steal at tSwap + 6s
  const tSteal = tSwap + 6000;
  const stealRes = activateFfaSessionCard(session, {
    cardId: 'steal',
    playerId: 'p2',
    currentTime: tSteal
  });

  assert.equal(stealRes.success, true);
  const stolenQ = stealRes.session.active_question;
  assert.equal(stolenQ.currentAttemptPlayerId, 'p2');
  assert.equal(stolenQ.timeLimitSeconds, 10, 'Quick steal gets 10s limit');
  assert.equal(stolenQ.remainingTimeSeconds, 10, 'Quick steal gets 10s remaining');
  assert.equal(stolenQ.deadlineTimestamp, tSteal + 10000, 'Deadline is tSteal + 10000, not overridden by 30s');
  assert.equal(stolenQ.timerRunning, true);
});

test('Test 107 (Team Mode Immunity): Legacy Two-Team sessions are unaffected by FFA Swap timer reset logic', () => {
  const twoTeamSession = {
    id: 'session-2team',
    game_mode: 'classic',
    current_turn: 'Team A',
    team_a_score: 500,
    team_b_score: 300,
    team_a_cards: ['swap'],
    team_b_cards: []
  };

  assert.equal(isFfaSession(twoTeamSession), false);
  const restored = restoreFfaSession(twoTeamSession);
  assert.deepEqual(restored, twoTeamSession, 'Two-Team session returned intact');

  const cardRes = activateFfaSessionCard(twoTeamSession, { cardId: 'swap', playerId: 'Team A' });
  assert.equal(cardRes.success, false);
  assert.equal(cardRes.reason, 'NOT_FFA_SESSION');
});

// ============================================================================
// Phase 2.5: Pre-Question Tactical Card Cancellation Tests (Cases 1 - 12)
// ============================================================================

test('Test 108 (Case 1 - Cancel Trap): Activating trap then canceling before question restores trap card and clears trap flags', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double', 'shield'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['trap'] },
      { id: 'p3', name: 'لاعب 3', score: 0, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  // p2 places trap targeting p1
  const actRes = activateFfaSessionCard(session, { cardId: 'trap', playerId: 'p2', targetPlayerId: 'p1' });
  assert.equal(actRes.success, true);
  session = actRes.session;
  assert.equal(session.pending_card_effects.trap, true);
  assert.equal(session.pending_card_effects.trap_target_id, 'p1');
  assert.equal(session.pending_card_effects.trap_placer_id, 'p2');
  assert.equal(session.players.find(p => p.id === 'p2').cards.includes('trap'), false);
  assert.equal(isFfaCardPendingForPlayer(session, 'trap', 'p2'), true);
  assert.equal(isFfaCardPendingForPlayer(session, 'trap', 'p1'), false);

  // p2 cancels trap before question is chosen
  const cancelRes = cancelPendingFfaCard(session, { cardId: 'trap', playerId: 'p2' });
  assert.equal(cancelRes.success, true);
  session = cancelRes.session;

  assert.equal(session.pending_card_effects.trap, false);
  assert.equal(session.pending_card_effects.trap_target_id, null);
  assert.equal(session.pending_card_effects.trap_placer_id, null);
  assert.equal(session.players.find(p => p.id === 'p2').cards.includes('trap'), true);
  assert.equal(isFfaCardPendingForPlayer(session, 'trap', 'p2'), false);
});

test('Test 109 (Case 2 - Cancel Double): Activating double then canceling restores card and does not double points on subsequent question', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  // p1 activates double
  const actRes = activateFfaSessionCard(session, { cardId: 'double', playerId: 'p1' });
  assert.equal(actRes.success, true);
  session = actRes.session;
  assert.equal(session.pending_card_effects.double, true);
  assert.equal(session.pending_card_effects.double_activator_id, 'p1');
  assert.equal(session.players.find(p => p.id === 'p1').cards.includes('double'), false);
  assert.equal(isFfaCardPendingForPlayer(session, 'double', 'p1'), true);

  // p1 cancels double
  const cancelRes = cancelPendingFfaCard(session, { cardId: 'double', playerId: 'p1' });
  assert.equal(cancelRes.success, true);
  session = cancelRes.session;
  assert.equal(session.pending_card_effects.double, false);
  assert.equal(session.pending_card_effects.double_activator_id, null);
  assert.equal(session.players.find(p => p.id === 'p1').cards.includes('double'), true);
  assert.equal(isFfaCardPendingForPlayer(session, 'double', 'p1'), false);

  // Open question: verify double is NOT active
  session = openFfaQuestionInSession(session, {
    question: { id: 201, points: 200, question_text: 'سؤال اختباري', answer: 'جواب' },
    primaryPlayerId: 'p1'
  });
  assert.equal(session.active_question.isDouble, false, 'Question points are NOT doubled');

  // Submit correct answer: awards base points (200), not double (400)
  session = submitFfaSessionAnswer(session, { playerId: 'p1', isCorrect: true }).session;
  session = commitFfaQuestionResult(session, { resolutionKey: 'q-201' }).session;
  assert.equal(session.players.find(p => p.id === 'p1').score, 200, 'Score is 200, not 400');
});

test('Test 110 (Case 3 - Cancel Shield): Activating shield then canceling restores card and leaves trap active without shield', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['shield'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['trap'] }
    ]
  });
  session.current_turn = 'p1';

  // p2 arms trap against p1
  session = activateFfaSessionCard(session, { cardId: 'trap', playerId: 'p2', targetPlayerId: 'p1' }).session;

  // p1 activates shield to counter the trap
  const shieldAct = activateFfaSessionCard(session, { cardId: 'shield', playerId: 'p1', targetPlayerId: 'p1' });
  assert.equal(shieldAct.success, true);
  session = shieldAct.session;
  assert.equal(session.pending_card_effects.shield, true);
  assert.equal(session.pending_card_effects.shield_activator_id, 'p1');
  assert.equal(session.players.find(p => p.id === 'p1').cards.includes('shield'), false);
  assert.equal(isFfaCardPendingForPlayer(session, 'shield', 'p1'), true);

  // p1 cancels shield before question is opened
  const shieldCancel = cancelPendingFfaCard(session, { cardId: 'shield', playerId: 'p1' });
  assert.equal(shieldCancel.success, true);
  session = shieldCancel.session;

  assert.equal(session.pending_card_effects.shield, false);
  assert.equal(session.pending_card_effects.shield_activator_id, null);
  assert.equal(session.players.find(p => p.id === 'p1').cards.includes('shield'), true);
  // Trap remains active against p1
  assert.equal(session.pending_card_effects.trap, true);
  assert.equal(session.pending_card_effects.trap_target_id, 'p1');

  // Open question: trap is active, but shield is NOT active
  session = openFfaQuestionInSession(session, {
    question: { id: 301, points: 200, question_text: 'سؤال فخ', answer: 'جواب' },
    primaryPlayerId: 'p1'
  });
  assert.equal(session.active_question.isTrapActive, true);
  assert.equal(session.active_question.isShieldActive, false, 'Shield is not active on question');
});

test('Test 111 (Case 4 - Cancel Freeze): Activating freeze then canceling restores card and clears pending freeze', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['freeze'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: [] }
    ]
  });
  session.current_turn = 'p1';

  // p1 activates freeze
  const actRes = activateFfaSessionCard(session, { cardId: 'freeze', playerId: 'p1' });
  assert.equal(actRes.success, true);
  session = actRes.session;
  assert.equal(session.pending_card_effects.freeze, true);
  assert.equal(session.pending_card_effects.freeze_activator_id, 'p1');
  assert.equal(session.players.find(p => p.id === 'p1').cards.includes('freeze'), false);
  assert.equal(isFfaCardPendingForPlayer(session, 'freeze', 'p1'), true);

  // p1 cancels freeze
  const cancelRes = cancelPendingFfaCard(session, { cardId: 'freeze', playerId: 'p1' });
  assert.equal(cancelRes.success, true);
  session = cancelRes.session;

  assert.equal(session.pending_card_effects.freeze, false);
  assert.equal(session.pending_card_effects.freeze_activator_id, null);
  assert.equal(session.players.find(p => p.id === 'p1').cards.includes('freeze'), true);
  assert.equal(isFfaCardPendingForPlayer(session, 'freeze', 'p1'), false);

  // Question opened afterwards has no freeze
  session = openFfaQuestionInSession(session, {
    question: { id: 401, points: 200, question_text: 'سؤال', answer: 'جواب' },
    primaryPlayerId: 'p1'
  });
  assert.equal(session.active_question.isFreezeActive, false);
});

test('Test 112 (Case 5 - Idempotency): Repeated cancellation calls cannot refund card more than once', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double'] }
    ]
  });
  session.current_turn = 'p1';

  session = activateFfaSessionCard(session, { cardId: 'double', playerId: 'p1' }).session;
  assert.equal(session.players[0].cards.filter(c => c === 'double').length, 0);

  // First cancel call: succeeds
  const call1 = cancelPendingFfaCard(session, { cardId: 'double', playerId: 'p1' });
  assert.equal(call1.success, true);
  session = call1.session;
  assert.equal(session.players[0].cards.filter(c => c === 'double').length, 1);

  // Second rapid click / cancel call: fails cleanly without adding duplicate card
  const call2 = cancelPendingFfaCard(session, { cardId: 'double', playerId: 'p1' });
  assert.equal(call2.success, false);
  assert.equal(call2.reason, 'CARD_NOT_PENDING');
  assert.equal(call2.session.players[0].cards.filter(c => c === 'double').length, 1, 'Card not duplicated');

  // Third cancel call: still fails safely
  const call3 = cancelPendingFfaCard(session, { cardId: 'double', playerId: 'p1' });
  assert.equal(call3.success, false);
  assert.equal(call3.session.players[0].cards.filter(c => c === 'double').length, 1, 'Card strictly 1');
});

test('Test 113 (Case 6 - Phase Boundary): Card cannot be canceled after a question is opened', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double'] }
    ]
  });
  session.current_turn = 'p1';

  session = activateFfaSessionCard(session, { cardId: 'double', playerId: 'p1' }).session;
  session = openFfaQuestionInSession(session, {
    question: { id: 501, points: 200, question_text: 'سؤال مفتوح', answer: 'جواب' },
    primaryPlayerId: 'p1'
  });

  assert.ok(session.active_question, 'Question is active');

  // Attempt to cancel double while question is open: MUST BE REJECTED
  const cancelRes = cancelPendingFfaCard(session, { cardId: 'double', playerId: 'p1' });
  assert.equal(cancelRes.success, false);
  assert.equal(cancelRes.reason, 'QUESTION_ALREADY_OPEN');
  assert.equal(cancelRes.session.players[0].cards.includes('double'), false, 'Inventory not restored via pre-question cancel');
});

test('Test 114 (Case 7 - Refresh Before Cancel): Refreshing page preserves pending card and it remains cancelable', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double', 'shield'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['trap'] }
    ]
  });
  session.current_turn = 'p1';

  // p2 activates trap
  session = activateFfaSessionCard(session, { cardId: 'trap', playerId: 'p2', targetPlayerId: 'p1' }).session;

  // Simulate page refresh before question is opened
  const serialized = JSON.parse(JSON.stringify(session));
  const restored = restoreFfaSession(serialized);

  assert.equal(restored.pending_card_effects.trap, true);
  assert.equal(restored.pending_card_effects.trap_target_id, 'p1');
  assert.equal(restored.pending_card_effects.trap_placer_id, 'p2');
  assert.equal(isFfaCardPendingForPlayer(restored, 'trap', 'p2'), true);

  // Now cancel the restored pending card
  const cancelRes = cancelPendingFfaCard(restored, { cardId: 'trap', playerId: 'p2' });
  assert.equal(cancelRes.success, true);
  assert.equal(cancelRes.session.pending_card_effects.trap, false);
  assert.equal(cancelRes.session.players.find(p => p.id === 'p2').cards.includes('trap'), true);
});

test('Test 115 (Case 8 - Refresh After Cancel): Refreshing page after cancellation keeps card restored and effect clean', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['freeze'] }
    ]
  });
  session.current_turn = 'p1';

  session = activateFfaSessionCard(session, { cardId: 'freeze', playerId: 'p1' }).session;
  session = cancelPendingFfaCard(session, { cardId: 'freeze', playerId: 'p1' }).session;

  // Simulate page reload
  const serialized = JSON.parse(JSON.stringify(session));
  const restored = restoreFfaSession(serialized);

  assert.equal(restored.pending_card_effects.freeze, false);
  assert.equal(restored.players[0].cards.includes('freeze'), true);
  assert.equal(isFfaCardPendingForPlayer(restored, 'freeze', 'p1'), false);
});

test('Test 116 (Case 9 - Refresh After Question Resolution): Consumed card is not restored by page reload', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['double'] }
    ]
  });
  session.current_turn = 'p1';

  // Activate double and open question
  session = activateFfaSessionCard(session, { cardId: 'double', playerId: 'p1' }).session;
  session = openFfaQuestionInSession(session, {
    question: { id: 601, points: 200, question_text: 'سؤال مستهلك', answer: 'جواب' },
    primaryPlayerId: 'p1'
  });

  // Answer correctly and resolve question
  session = submitFfaSessionAnswer(session, { playerId: 'p1', isCorrect: true }).session;
  session = commitFfaQuestionResult(session, { resolutionKey: 'q-601' }).session;

  // Simulate refresh after question is complete
  const serialized = JSON.parse(JSON.stringify(session));
  const restored = restoreFfaSession(serialized);

  assert.equal(restored.players[0].cards.includes('double'), false, 'Double card remains consumed');
  assert.equal(restored.pending_card_effects.double, false);
  assert.equal(isFfaCardPendingForPlayer(restored, 'double', 'p1'), false);
});

test('Test 117 (Case 10 - Non-Interference): Other players, scores, turn sequence, and used tiles remain intact', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 300, cards: ['double'] },
      { id: 'p2', name: 'لاعب 2', score: 500, cards: ['trap', 'expert'] },
      { id: 'p3', name: 'لاعب 3', score: 100, cards: ['swap', 'ai'] }
    ]
  });
  session.current_turn = 'p1';
  session.used_tiles = ['cat1-200-1'];
  session.used_questions = [1];

  // p1 activates then cancels double
  session = activateFfaSessionCard(session, { cardId: 'double', playerId: 'p1' }).session;
  session = cancelPendingFfaCard(session, { cardId: 'double', playerId: 'p1' }).session;

  // Turn, scores, tiles, and other players' cards must be 100% unchanged
  assert.equal(session.current_turn, 'p1');
  assert.deepEqual(session.used_tiles, ['cat1-200-1']);
  assert.deepEqual(session.used_questions, [1]);
  assert.equal(session.players.find(p => p.id === 'p1').score, 300);
  assert.equal(session.players.find(p => p.id === 'p2').score, 500);
  assert.equal(session.players.find(p => p.id === 'p3').score, 100);
  assert.deepEqual(session.players.find(p => p.id === 'p2').cards, ['trap', 'expert']);
  assert.deepEqual(session.players.find(p => p.id === 'p3').cards, ['swap', 'ai']);
});

test('Test 118 (Case 11 - Excluded Cards Invariance): Swap, AI, Expert, and Steal cannot be canceled via pre-question cancel', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['swap', 'ai', 'expert', 'steal'] }
    ]
  });
  session.current_turn = 'p1';

  // Calling cancelPendingFfaCard on excluded cards fails with CARD_NOT_CANCELABLE
  for (const excludedCard of ['swap', 'ai', 'expert', 'steal']) {
    const res = cancelPendingFfaCard(session, { cardId: excludedCard, playerId: 'p1' });
    assert.equal(res.success, false);
    assert.equal(res.reason, 'CARD_NOT_CANCELABLE');
  }
});

test('Test 119 (Case 12 - Team Mode Invariance): Team Mode sessions are rejected by cancelPendingFfaCard', () => {
  const teamSession = {
    id: 'team-sess',
    game_mode: 'classic',
    current_turn: 'Team A',
    team_a_cards: ['double', 'trap']
  };

  const res = cancelPendingFfaCard(teamSession, { cardId: 'double', playerId: 'Team A' });
  assert.equal(res.success, false);
  assert.equal(res.reason, 'NOT_FFA_SESSION');
});

test('Test 120 (Trap Cancel Shield Refund): Canceling trap refunds shield to player who armed shield against it', () => {
  let session = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'لاعب 1', score: 0, cards: ['shield'] },
      { id: 'p2', name: 'لاعب 2', score: 0, cards: ['trap'] }
    ]
  });
  session.current_turn = 'p1';

  // p2 arms trap against p1
  session = activateFfaSessionCard(session, { cardId: 'trap', playerId: 'p2', targetPlayerId: 'p1' }).session;

  // p1 arms shield against the trap
  session = activateFfaSessionCard(session, { cardId: 'shield', playerId: 'p1', targetPlayerId: 'p1' }).session;

  assert.equal(session.pending_card_effects.trap, true);
  assert.equal(session.pending_card_effects.shield, true);
  assert.equal(session.players.find(p => p.id === 'p1').cards.includes('shield'), false);
  assert.equal(session.players.find(p => p.id === 'p2').cards.includes('trap'), false);

  // p2 cancels the trap
  const cancelRes = cancelPendingFfaCard(session, { cardId: 'trap', playerId: 'p2' });
  assert.equal(cancelRes.success, true);
  session = cancelRes.session;

  // Both trap and shield must be cleared from pending and refunded to respective owners
  assert.equal(session.pending_card_effects.trap, false);
  assert.equal(session.pending_card_effects.shield, false);
  assert.equal(session.players.find(p => p.id === 'p2').cards.includes('trap'), true, 'p2 gets trap back');
  assert.equal(session.players.find(p => p.id === 'p1').cards.includes('shield'), true, 'p1 gets shield back');
});







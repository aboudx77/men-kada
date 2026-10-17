import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FFA_QUESTION_PHASES,
  FFA_TIMERS,
  FFA_RESOLUTION_REASONS,
  createFfaQuestionState,
  getNextEligiblePlayer,
  canTriggerFfaInterceptSteal,
  triggerFfaInterceptSteal,
  submitFfaAnswer,
  handleFfaTimeout,
  resolveFfaQuestion,
  validateFfaPreQuestionCard,
  applyFfaQuestionResolution
} from '../features/game/logic/ffaQuestionLifecycle.js';

// ============================================================================
// Phase 2.1: Free-for-All (FFA) Question Lifecycle Unit Tests
// ============================================================================

test('Test 1: Question initializes with primary player, 30s timer, and PRIMARY_THINKING phase', () => {
  const players = ['player_1', 'player_2', 'player_3'];
  const state = createFfaQuestionState({
    questionId: 101,
    basePoints: 400,
    primaryPlayerId: 'player_1',
    players
  });

  assert.equal(state.questionId, 101);
  assert.equal(state.basePoints, 400);
  assert.equal(state.primaryPlayerId, 'player_1');
  assert.equal(state.phase, FFA_QUESTION_PHASES.PRIMARY_THINKING);
  assert.equal(state.currentAttemptPlayerId, 'player_1');
  assert.equal(state.timeLimitSeconds, FFA_TIMERS.PRIMARY_DURATION);
  assert.deepEqual(state.attemptedPlayerIds, []);
  assert.equal(state.resolved, false);
  assert.equal(state.resolution, null);
});

test('Test 2: Correct answer by primary player without Double awards base points and resolves', () => {
  const state = createFfaQuestionState({
    basePoints: 200,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2', 'p3'],
    isDouble: false
  });

  const nextState = submitFfaAnswer(state, { playerId: 'p1', isCorrect: true });

  assert.equal(nextState.resolved, true);
  assert.equal(nextState.phase, FFA_QUESTION_PHASES.RESOLVED);
  assert.equal(nextState.currentAttemptPlayerId, null);
  assert.deepEqual(nextState.attemptedPlayerIds, ['p1']);
  assert.deepEqual(nextState.resolution, {
    winnerPlayerId: 'p1',
    penalizedPlayerId: null,
    awardPoints: 200,
    penaltyPoints: 0,
    reason: FFA_RESOLUTION_REASONS.PRIMARY_CORRECT
  });
});

test('Test 3: Correct answer by primary player with Double awards 2x base points', () => {
  const state = createFfaQuestionState({
    basePoints: 400,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2', 'p3'],
    isDouble: true
  });

  const nextState = submitFfaAnswer(state, { playerId: 'p1', isCorrect: true });

  assert.equal(nextState.resolved, true);
  assert.equal(nextState.resolution.awardPoints, 800, 'Double card awards 2x base points');
  assert.equal(nextState.resolution.winnerPlayerId, 'p1');
});

test('Test 4: Wrong answer by primary player transitions to NORMAL_STEAL with 10s timer', () => {
  const state = createFfaQuestionState({
    basePoints: 200,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2', 'p3']
  });

  const nextState = submitFfaAnswer(state, { playerId: 'p1', isCorrect: false });

  assert.equal(nextState.resolved, false);
  assert.equal(nextState.phase, FFA_QUESTION_PHASES.NORMAL_STEAL);
  assert.equal(nextState.currentAttemptPlayerId, 'p2');
  assert.equal(nextState.timeLimitSeconds, 10);
  assert.deepEqual(nextState.attemptedPlayerIds, ['p1']);
});

test('Test 5: Primary player timeout does NOT trigger trap penalty and opens NORMAL_STEAL', () => {
  const state = createFfaQuestionState({
    basePoints: 600,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2', 'p3'],
    isTrapActive: true,
    trapTargetPlayerId: 'p1'
  });

  assert.equal(state.isTrapActive, true);
  assert.equal(state.trapLiablePlayerId, 'p1');

  // Primary times out without answering
  const nextState = handleFfaTimeout(state);

  assert.equal(nextState.resolved, false);
  assert.equal(nextState.phase, FFA_QUESTION_PHASES.NORMAL_STEAL);
  assert.equal(nextState.currentAttemptPlayerId, 'p2');
  assert.equal(nextState.timeLimitSeconds, 10);
  // Invariant: Timeout alone does NOT trigger trap penalty
  assert.equal(nextState.penalizedPlayerId, null);
  assert.deepEqual(nextState.attemptedPlayerIds, ['p1']);
});

test('Test 6: Normal steal rotates sequentially according to playerOrder', () => {
  const players = ['p1', 'p2', 'p3', 'p4'];
  let state = createFfaQuestionState({
    basePoints: 200,
    primaryPlayerId: 'p1',
    players
  });

  // p1 fails -> p2 gets attempt
  state = submitFfaAnswer(state, { playerId: 'p1', isCorrect: false });
  assert.equal(state.phase, FFA_QUESTION_PHASES.NORMAL_STEAL);
  assert.equal(state.currentAttemptPlayerId, 'p2');

  // p2 fails -> p3 gets attempt
  state = submitFfaAnswer(state, { playerId: 'p2', isCorrect: false });
  assert.equal(state.phase, FFA_QUESTION_PHASES.NORMAL_STEAL);
  assert.equal(state.currentAttemptPlayerId, 'p3');

  // p3 times out -> p4 gets attempt
  state = handleFfaTimeout(state);
  assert.equal(state.phase, FFA_QUESTION_PHASES.NORMAL_STEAL);
  assert.equal(state.currentAttemptPlayerId, 'p4');

  // Verify getNextEligiblePlayer directly
  assert.equal(getNextEligiblePlayer(players, ['p1', 'p2'], 'p2'), 'p3');
  assert.equal(getNextEligiblePlayer(players, ['p1', 'p2', 'p3', 'p4'], 'p4'), null);
});

test('Test 7: Record attempted players and strictly reject duplicate attempts by same player', () => {
  const state = createFfaQuestionState({
    basePoints: 200,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2', 'p3']
  });

  // p1 fails
  const afterP1 = submitFfaAnswer(state, { playerId: 'p1', isCorrect: false });
  assert.deepEqual(afterP1.attemptedPlayerIds, ['p1']);
  assert.equal(afterP1.currentAttemptPlayerId, 'p2');

  // p1 tries to submit again during p2 turn -> strictly rejected
  const rogueAttempt = submitFfaAnswer(afterP1, { playerId: 'p1', isCorrect: true });
  assert.equal(rogueAttempt, afterP1, 'State remains unchanged on unauthorized attempt');
  assert.equal(rogueAttempt.currentAttemptPlayerId, 'p2');
  assert.equal(rogueAttempt.resolved, false);
});

test('Test 8: Exhausting all eligible players resolves question with no winner', () => {
  let state = createFfaQuestionState({
    basePoints: 300,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2']
  });

  // p1 fails
  state = submitFfaAnswer(state, { playerId: 'p1', isCorrect: false });
  assert.equal(state.currentAttemptPlayerId, 'p2');

  // p2 fails -> no eligible players left
  state = submitFfaAnswer(state, { playerId: 'p2', isCorrect: false });

  assert.equal(state.resolved, true);
  assert.equal(state.phase, FFA_QUESTION_PHASES.RESOLVED);
  assert.equal(state.currentAttemptPlayerId, null);
  assert.deepEqual(state.resolution, {
    winnerPlayerId: null,
    penalizedPlayerId: null,
    awardPoints: 0,
    penaltyPoints: 0,
    reason: FFA_RESOLUTION_REASONS.EXHAUSTED
  });
});

test('Test 9: Successful normal steal awards points to stealer and resolves question', () => {
  let state = createFfaQuestionState({
    basePoints: 400,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2', 'p3']
  });

  state = submitFfaAnswer(state, { playerId: 'p1', isCorrect: false });
  state = submitFfaAnswer(state, { playerId: 'p2', isCorrect: true });

  assert.equal(state.resolved, true);
  assert.equal(state.phase, FFA_QUESTION_PHASES.RESOLVED);
  assert.deepEqual(state.resolution, {
    winnerPlayerId: 'p2',
    penalizedPlayerId: null,
    awardPoints: 400,
    penaltyPoints: 0,
    reason: FFA_RESOLUTION_REASONS.NORMAL_STEAL_CORRECT
  });
});

test('Test 10: Failed normal steal transitions to next eligible player without duplicate penalty', () => {
  let state = createFfaQuestionState({
    basePoints: 400,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2', 'p3'],
    isTrapActive: true,
    trapTargetPlayerId: 'p1'
  });

  // p1 fails -> p1 incurs trap penalty (-400)
  state = submitFfaAnswer(state, { playerId: 'p1', isCorrect: false });
  assert.equal(state.penalizedPlayerId, 'p1');

  // p2 in normal steal fails -> does NOT incur trap penalty (trap was targeted at p1)
  state = submitFfaAnswer(state, { playerId: 'p2', isCorrect: false });
  assert.equal(state.penalizedPlayerId, 'p1', 'Penalized player remains p1, p2 is not penalized');
  assert.equal(state.currentAttemptPlayerId, 'p3');
  assert.equal(state.timeLimitSeconds, 10);
});

test('Test 11: Intercept Steal succeeds, transfers trap liability, and thief answers correctly', () => {
  let state = createFfaQuestionState({
    basePoints: 400,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2', 'p3'],
    isDouble: true,
    isTrapActive: true,
    trapTargetPlayerId: 'p1'
  });

  // Check and trigger intercept steal by p3
  const canSteal = canTriggerFfaInterceptSteal(state, { thiefPlayerId: 'p3', hasStealCard: true });
  assert.equal(canSteal.allowed, true);

  state = triggerFfaInterceptSteal(state, { thiefPlayerId: 'p3', hasStealCard: true });
  assert.equal(state.phase, FFA_QUESTION_PHASES.INTERCEPT_THINKING);
  assert.equal(state.currentAttemptPlayerId, 'p3');
  assert.equal(state.timeLimitSeconds, 10);
  assert.equal(state.trapLiablePlayerId, 'p3', 'Trap risk transferred to thief');

  // p3 answers correctly
  state = submitFfaAnswer(state, { playerId: 'p3', isCorrect: true });
  assert.equal(state.resolved, true);
  assert.deepEqual(state.resolution, {
    winnerPlayerId: 'p3',
    penalizedPlayerId: null,
    awardPoints: 800, // Doubled!
    penaltyPoints: 0,
    reason: FFA_RESOLUTION_REASONS.INTERCEPT_CORRECT
  });
});

test('Test 12: Intercept Steal fails, thief incurs trap penalty, and normal steal begins excluding primary and thief', () => {
  let state = createFfaQuestionState({
    basePoints: 400,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2', 'p3', 'p4'],
    isTrapActive: true,
    trapTargetPlayerId: 'p1'
  });

  // p3 intercepts
  state = triggerFfaInterceptSteal(state, { thiefPlayerId: 'p3', hasStealCard: true });
  assert.equal(state.trapLiablePlayerId, 'p3');

  // p3 answers wrong!
  state = submitFfaAnswer(state, { playerId: 'p3', isCorrect: false });

  // Invariant: Thief incurs trap penalty
  assert.equal(state.penalizedPlayerId, 'p3');
  assert.equal(state.phase, FFA_QUESTION_PHASES.NORMAL_STEAL);

  // Both p1 and p3 are disqualified/attempted
  assert.ok(state.attemptedPlayerIds.includes('p1'));
  assert.ok(state.attemptedPlayerIds.includes('p3'));

  // Normal steal moves to p2 (next eligible player after p1)
  assert.equal(state.currentAttemptPlayerId, 'p2');

  // p2 answers correctly in normal steal!
  state = submitFfaAnswer(state, { playerId: 'p2', isCorrect: true });
  assert.equal(state.resolved, true);
  assert.deepEqual(state.resolution, {
    winnerPlayerId: 'p2',
    penalizedPlayerId: 'p3',
    awardPoints: 400,
    penaltyPoints: 400,
    reason: FFA_RESOLUTION_REASONS.NORMAL_STEAL_CORRECT
  });
});

test('Test 13: Freeze blocks both Intercept Steal and Normal Steal without consuming card', () => {
  // Scenario 1: Intercept steal blocked by freeze
  const state = createFfaQuestionState({
    basePoints: 200,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2', 'p3'],
    isFreezeActive: true
  });

  const check = canTriggerFfaInterceptSteal(state, { thiefPlayerId: 'p2', hasStealCard: true });
  assert.equal(check.allowed, false);
  assert.equal(check.reason, 'FROZEN');

  const afterInterceptAttempt = triggerFfaInterceptSteal(state, { thiefPlayerId: 'p2', hasStealCard: true });
  assert.equal(afterInterceptAttempt, state, 'State remains completely unchanged');
  assert.equal(afterInterceptAttempt.phase, FFA_QUESTION_PHASES.PRIMARY_THINKING);

  // Scenario 2: When primary fails with freeze active, normal steal is blocked and question ends
  const afterPrimaryFail = submitFfaAnswer(state, { playerId: 'p1', isCorrect: false });
  assert.equal(afterPrimaryFail.resolved, true);
  assert.equal(afterPrimaryFail.phase, FFA_QUESTION_PHASES.RESOLVED);
  assert.equal(afterPrimaryFail.resolution.reason, FFA_RESOLUTION_REASONS.FROZEN_NO_STEAL);
  assert.equal(afterPrimaryFail.resolution.winnerPlayerId, null);
});

test('Test 14: Trap with wrong answer deducts EXACT 1x base points and is NEVER doubled', () => {
  const state = createFfaQuestionState({
    basePoints: 800,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2'],
    isDouble: true,
    isTrapActive: true,
    trapTargetPlayerId: 'p1'
  });

  const nextState = submitFfaAnswer(state, { playerId: 'p1', isCorrect: false });
  assert.equal(nextState.penalizedPlayerId, 'p1');

  // If p2 also fails, resolving the question:
  const resolvedState = submitFfaAnswer(nextState, { playerId: 'p2', isCorrect: false });
  assert.equal(resolvedState.resolved, true);
  assert.equal(resolvedState.resolution.penaltyPoints, 800, 'Penalty is exactly 1x base, never 1600');
  assert.equal(resolvedState.resolution.penalizedPlayerId, 'p1');
});

test('Test 15: Trapped player answering correctly cancels trap penalty', () => {
  const state = createFfaQuestionState({
    basePoints: 400,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2'],
    isDouble: true,
    isTrapActive: true,
    trapTargetPlayerId: 'p1'
  });

  const resolved = submitFfaAnswer(state, { playerId: 'p1', isCorrect: true });
  assert.equal(resolved.resolved, true);
  assert.equal(resolved.resolution.winnerPlayerId, 'p1');
  assert.equal(resolved.resolution.awardPoints, 800);
  assert.equal(resolved.resolution.penaltyPoints, 0, 'Trap penalty canceled on correct answer');
  assert.equal(resolved.resolution.penalizedPlayerId, null);
});

test('Test 16: Shield neutralizes Trap prior to opening question', () => {
  const state = createFfaQuestionState({
    basePoints: 400,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2'],
    isTrapActive: true,
    isShieldActive: true, // Shield neutralizes trap!
    trapTargetPlayerId: 'p1'
  });

  assert.equal(state.isTrapActive, false, 'Shield neutralizes trap in initial state');
  assert.equal(state.trapLiablePlayerId, null);

  // When p1 answers wrong, 0 penalty is applied
  const nextState = submitFfaAnswer(state, { playerId: 'p1', isCorrect: false });
  assert.equal(nextState.penalizedPlayerId, null);
});

test('Test 17: Double persists when question transitions to normal steal', () => {
  let state = createFfaQuestionState({
    basePoints: 400,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2', 'p3'],
    isDouble: true
  });

  state = submitFfaAnswer(state, { playerId: 'p1', isCorrect: false });
  assert.equal(state.isDouble, true, 'Double remains active');

  // p2 answers correctly in normal steal
  state = submitFfaAnswer(state, { playerId: 'p2', isCorrect: true });
  assert.equal(state.resolution.awardPoints, 800, 'Stealer receives full doubled points');
  assert.equal(state.resolution.winnerPlayerId, 'p2');
});

test('Test 18: Reject invalid actions without modifying state', () => {
  const state = createFfaQuestionState({
    basePoints: 200,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2', 'p3']
  });

  // Action by non-turn player
  const s1 = submitFfaAnswer(state, { playerId: 'p3', isCorrect: true });
  assert.equal(s1, state);

  // Missing player ID
  const s2 = submitFfaAnswer(state, { isCorrect: true });
  assert.equal(s2, state);

  // Primary tries to intercept steal own question
  const s3 = triggerFfaInterceptSteal(state, { thiefPlayerId: 'p1', hasStealCard: true });
  assert.equal(s3, state);

  // Thief without steal card
  const s4 = triggerFfaInterceptSteal(state, { thiefPlayerId: 'p2', hasStealCard: false });
  assert.equal(s4, state);
});

test('Test 19: Question resolution is idempotent and cannot duplicate points or penalties', () => {
  let state = createFfaQuestionState({
    basePoints: 200,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2']
  });

  state = submitFfaAnswer(state, { playerId: 'p1', isCorrect: true });
  assert.equal(state.resolved, true);

  // Subsequent submissions on resolved question
  const resubmission = submitFfaAnswer(state, { playerId: 'p1', isCorrect: true });
  assert.equal(resubmission, state, 'State reference remains strictly identical on re-submit');

  const timeoutOnResolved = handleFfaTimeout(state);
  assert.equal(timeoutOnResolved, state, 'State reference remains strictly identical on timeout');

  const manualResolveOnResolved = resolveFfaQuestion(state);
  assert.equal(manualResolveOnResolved, state, 'State reference remains strictly identical on re-resolve');
});

test('Test 20: Immutability: State transitions do NOT mutate input state or players array', () => {
  const players = [
    { id: 'p1', name: 'أحمد', score: 100 },
    { id: 'p2', name: 'محمد', score: 200 },
    { id: 'p3', name: 'سارة', score: 300 }
  ];
  const playersSnapshot = JSON.stringify(players);

  const state = createFfaQuestionState({
    basePoints: 200,
    primaryPlayerId: 'p1',
    players,
    isDouble: true
  });
  const stateSnapshot = JSON.stringify(state);

  const s1 = submitFfaAnswer(state, { playerId: 'p1', isCorrect: false });
  assert.equal(JSON.stringify(state), stateSnapshot, 'Input state not mutated after wrong answer');
  assert.equal(JSON.stringify(players), playersSnapshot, 'Players array not mutated');

  const s2 = submitFfaAnswer(s1, { playerId: 'p2', isCorrect: true });
  assert.equal(JSON.stringify(players), playersSnapshot, 'Players array unmutated before applyResolution');

  // Apply resolution to players array
  const updatedPlayers = applyFfaQuestionResolution(players, s2);
  assert.equal(JSON.stringify(players), playersSnapshot, 'Input players array unmutated after applyResolution');
  assert.equal(updatedPlayers[0].score, 100);
  assert.equal(updatedPlayers[1].score, 600, 'p2 awarded 200 * 2 = 400 (200 + 400 = 600)');
  assert.equal(updatedPlayers[2].score, 300);
});

test('Test 21: Pre-question card validation (validateFfaPreQuestionCard)', () => {
  // 1. Double & Freeze: Primary only
  assert.deepEqual(validateFfaPreQuestionCard({
    cardId: 'double',
    playerId: 'p1',
    primaryPlayerId: 'p1',
    availableCards: ['double']
  }), { allowed: true, cardType: 'double' });

  assert.deepEqual(validateFfaPreQuestionCard({
    cardId: 'double',
    playerId: 'p2',
    primaryPlayerId: 'p1',
    availableCards: ['double']
  }), { allowed: false, reason: 'PRIMARY_ONLY' });

  // 2. Trap: Opponent only, cannot trap self
  assert.deepEqual(validateFfaPreQuestionCard({
    cardId: 'trap',
    playerId: 'p2',
    primaryPlayerId: 'p1',
    targetPlayerId: 'p1',
    availableCards: ['trap']
  }), { allowed: true, cardType: 'trap', targetPlayerId: 'p1' });

  assert.deepEqual(validateFfaPreQuestionCard({
    cardId: 'trap',
    playerId: 'p1',
    primaryPlayerId: 'p1',
    availableCards: ['trap']
  }), { allowed: false, reason: 'OPPONENT_ONLY' });

  assert.deepEqual(validateFfaPreQuestionCard({
    cardId: 'trap',
    playerId: 'p2',
    primaryPlayerId: 'p1',
    targetPlayerId: 'p2',
    availableCards: ['trap']
  }), { allowed: false, reason: 'CANNOT_TRAP_SELF' });

  // 3. Shield: requires active trap
  assert.deepEqual(validateFfaPreQuestionCard({
    cardId: 'shield',
    playerId: 'p1',
    primaryPlayerId: 'p1',
    isTrapActive: false,
    availableCards: ['shield']
  }), { allowed: false, reason: 'NO_ACTIVE_TRAP' });

  assert.deepEqual(validateFfaPreQuestionCard({
    cardId: 'shield',
    playerId: 'p1',
    primaryPlayerId: 'p1',
    targetPlayerId: 'p1',
    isTrapActive: true,
    availableCards: ['shield']
  }), { allowed: true, cardType: 'shield' });

  // 4. Missing card from availableCards
  assert.deepEqual(validateFfaPreQuestionCard({
    cardId: 'double',
    playerId: 'p1',
    primaryPlayerId: 'p1',
    availableCards: ['expert']
  }), { allowed: false, reason: 'CARD_NOT_AVAILABLE' });
});

test('Test 21 (Phase 2.4 / Group 1): Intercept Steal is rejected once answer is revealed (show_answer: true)', () => {
  const state = createFfaQuestionState({
    basePoints: 400,
    primaryPlayerId: 'p1',
    players: ['p1', 'p2', 'p3']
  });

  const revealedState = { ...state, show_answer: true };
  const check = canTriggerFfaInterceptSteal(revealedState, { thiefPlayerId: 'p2', hasStealCard: true });
  assert.equal(check.allowed, false);
  assert.equal(check.reason, 'INVALID_PHASE');
});


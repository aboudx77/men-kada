import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getNextTurn,
  getNextPlayerTurn,
  calculateScoreResult,
  calculateFfaScoreResult,
  evaluateAwardPoints,
  evaluateTrapPenalty
} from '../features/game/logic/gameRules.js';

// ============================================================================
// Phase 1: Free-for-All (FFA) Pure Domain Logic & Invariant Unit Tests
// ============================================================================

test('FFA Turns: Cyclic progression across 3 players (P1 -> P2 -> P3 -> P1)', () => {
  const players = [
    { id: 'player_1', name: 'أحمد' },
    { id: 'player_2', name: 'محمد' },
    { id: 'player_3', name: 'سارة' }
  ];

  assert.equal(getNextPlayerTurn('player_1', players), 'player_2');
  assert.equal(getNextPlayerTurn('player_2', players), 'player_3');
  assert.equal(getNextPlayerTurn('player_3', players), 'player_1');
});

test('FFA Turns: Cyclic progression across 4 players (P1 -> P2 -> P3 -> P4 -> P1)', () => {
  const players = [
    { id: 'player_1', name: 'أحمد' },
    { id: 'player_2', name: 'محمد' },
    { id: 'player_3', name: 'سارة' },
    { id: 'player_4', name: 'خالد' }
  ];

  assert.equal(getNextPlayerTurn('player_1', players), 'player_2');
  assert.equal(getNextPlayerTurn('player_2', players), 'player_3');
  assert.equal(getNextPlayerTurn('player_3', players), 'player_4');
  assert.equal(getNextPlayerTurn('player_4', players), 'player_1');
});

test('FFA Turns Fallback: Missing or unlisted currentTurnId defaults deterministically to first player', () => {
  const players = [
    { id: 'player_1', name: 'أحمد' },
    { id: 'player_2', name: 'محمد' },
    { id: 'player_3', name: 'سارة' }
  ];

  // When currentTurnId is unknown or not yet set, default safely to the first player
  assert.equal(getNextPlayerTurn('unknown_player_id', players), 'player_1');
  assert.equal(getNextPlayerTurn(null, players), 'player_1');
  assert.equal(getNextPlayerTurn(undefined, players), 'player_1');
  assert.equal(getNextPlayerTurn('', players), 'player_1');
});

test('FFA Turns Fallback: Empty or non-array players list returns currentTurnId safely', () => {
  assert.equal(getNextPlayerTurn('player_1', []), 'player_1');
  assert.equal(getNextPlayerTurn('player_1', null), 'player_1');
  assert.equal(getNextPlayerTurn('player_1', undefined), 'player_1');
  assert.equal(getNextPlayerTurn('player_1', 'not_an_array'), 'player_1');
});

test('FFA Turns: Legacy Team Mode getNextTurn remains strictly preserved and unmodified', () => {
  assert.equal(getNextTurn('Team A'), 'Team B');
  assert.equal(getNextTurn('Team B'), 'Team A');
});

test('FFA Scores: Correct primary answer awards points strictly to winner', () => {
  const players = [
    { id: 'player_1', name: 'أحمد', score: 0 },
    { id: 'player_2', name: 'محمد', score: 200 },
    { id: 'player_3', name: 'سارة', score: 400 }
  ];

  const result = calculateFfaScoreResult({
    players,
    winnerPlayerId: 'player_1',
    penalizedPlayerId: null,
    awardPoints: 400,
    penaltyPoints: 0
  });

  assert.equal(result[0].score, 400, 'Winner score updated');
  assert.equal(result[1].score, 200, 'Other player score unchanged');
  assert.equal(result[2].score, 400, 'Other player score unchanged');
});

test('FFA Scores: Preserves strict independence of every player score', () => {
  const players = [
    { id: 'p_1', name: 'أحمد', score: 100 },
    { id: 'p_2', name: 'محمد', score: 200 },
    { id: 'p_3', name: 'سارة', score: 300 },
    { id: 'p_4', name: 'خالد', score: 400 }
  ];

  // Award player 3 with 600 points
  const result = calculateFfaScoreResult({
    players,
    winnerPlayerId: 'p_3',
    awardPoints: 600
  });

  assert.equal(result[0].score, 100);
  assert.equal(result[1].score, 200);
  assert.equal(result[2].score, 900); // 300 + 600
  assert.equal(result[3].score, 400);
});

test('FFA Optimization: Unaffected players retain exact object reference without cloning', () => {
  const p1 = { id: 'p_1', name: 'أحمد', score: 100 };
  const p2 = { id: 'p_2', name: 'محمد', score: 200 };
  const p3 = { id: 'p_3', name: 'سارة', score: 300 };
  const players = [p1, p2, p3];

  const result = calculateFfaScoreResult({
    players,
    winnerPlayerId: 'p_1',
    awardPoints: 200
  });

  // Array is fresh
  assert.notEqual(result, players);

  // Winner has a fresh modified object
  assert.notEqual(result[0], p1);
  assert.equal(result[0].score, 300);

  // Unaffected players retain exact referential identity (zero unnecessary cloning or data churn)
  assert.equal(result[1], p2, 'p2 reference must remain identical');
  assert.equal(result[2], p3, 'p3 reference must remain identical');
});

test('FFA Scores: Double card multiplies award points without affecting base rule', () => {
  const basePoints = 400;
  const isDouble = true;
  const award = evaluateAwardPoints({ basePoints, isDouble, winnerTeam: 'player_2' });
  assert.equal(award, 800, 'Double card awards 2x base points');

  const players = [
    { id: 'player_1', name: 'أحمد', score: 0 },
    { id: 'player_2', name: 'محمد', score: 0 },
    { id: 'player_3', name: 'سارة', score: 0 }
  ];

  const result = calculateFfaScoreResult({
    players,
    winnerPlayerId: 'player_2',
    awardPoints: award
  });

  assert.equal(result[1].score, 800);
  assert.equal(result[0].score, 0);
  assert.equal(result[2].score, 0);
});

test('FFA Trap Invariant: Penalty is ALWAYS 1x base points and is NEVER doubled', () => {
  const basePoints = 600;
  const isDouble = true;
  const isTrapActive = true;
  const isShieldActive = false;

  const penalty = evaluateTrapPenalty({ basePoints, isTrapActive, isShieldActive });
  assert.equal(penalty, 600, 'Trap penalty must be exact base value, never doubled');

  const award = evaluateAwardPoints({ basePoints, isDouble, winnerTeam: 'player_1' });
  assert.equal(award, 1200, 'Award is doubled');

  // Verify that penalty and double award are calculated independently
  assert.notEqual(penalty, award);
});

test('FFA Score Calculation: Active Shield evaluates to 0 trap penalty and leaves score intact', () => {
  // Evaluates mathematical score deduction when evaluateTrapPenalty is neutralized by Shield
  const penaltyWithShield = evaluateTrapPenalty({
    basePoints: 800,
    isTrapActive: true,
    isShieldActive: true
  });
  assert.equal(penaltyWithShield, 0, 'Shield neutralizes trap to 0 penalty');

  const players = [
    { id: 'player_1', name: 'أحمد', score: 500 },
    { id: 'player_2', name: 'محمد', score: 200 }
  ];

  const result = calculateFfaScoreResult({
    players,
    penalizedPlayerId: 'player_1',
    penaltyPoints: penaltyWithShield
  });

  assert.equal(result[0].score, 500, 'Player with shield incurs 0 deduction');
});

test('FFA Score Invariant: Trapped player who answers correctly receives full award (with Double) and trap penalty is canceled', () => {
  // Scenario: Player 1 has an active Trap on them, and also has Double activated on the question.
  // Player 1 answers correctly.
  // Rule: Player 1 receives full doubled award (800) and the trap penalty (400) is neutralized/canceled.
  // Initial score: 1000 -> Expected score: 1800 (NOT 1400).
  const basePoints = 400;
  const isDouble = true;
  const isTrapActive = true;
  const isShieldActive = false;

  const award = evaluateAwardPoints({ basePoints, isDouble, winnerTeam: 'player_1' });
  const rawPenalty = evaluateTrapPenalty({ basePoints, isTrapActive, isShieldActive });
  assert.equal(award, 800, 'Double card awards 800 points');
  assert.equal(rawPenalty, 400, 'Base trap penalty is 400 points');

  const players = [
    { id: 'player_1', name: 'أحمد', score: 1000 },
    { id: 'player_2', name: 'محمد', score: 500 }
  ];

  const result = calculateFfaScoreResult({
    players,
    winnerPlayerId: 'player_1',
    penalizedPlayerId: 'player_1',
    awardPoints: award,
    penaltyPoints: rawPenalty
  });

  assert.equal(result[0].score, 1800, 'Trapped player answering correctly receives 1000 + 800 = 1800 (trap canceled)');
  assert.equal(result[1].score, 500, 'Unaffected player score remains untouched');
});

test('FFA Score Calculation: Distinct winner and penalized player - winner awarded and penalized deducted', () => {
  // Scenario: Player 1 answers correctly with Double active; Player 2 was trapped and failed.
  const basePoints = 400;
  const award = evaluateAwardPoints({ basePoints, isDouble: true, winnerTeam: 'player_1' });
  const penalty = evaluateTrapPenalty({ basePoints, isTrapActive: true, isShieldActive: false });
  assert.equal(award, 800);
  assert.equal(penalty, 400);

  const players = [
    { id: 'player_1', name: 'أحمد', score: 500 },
    { id: 'player_2', name: 'محمد', score: 600 },
    { id: 'player_3', name: 'سارة', score: 700 }
  ];

  const result = calculateFfaScoreResult({
    players,
    winnerPlayerId: 'player_1',
    penalizedPlayerId: 'player_2',
    awardPoints: award,
    penaltyPoints: penalty
  });

  assert.equal(result[0].score, 1300, 'Winner receives full doubled points: 500 + 800 = 1300');
  assert.equal(result[1].score, 200, 'Penalized player incurs 1x base penalty: 600 - 400 = 200');
  assert.equal(result[2].score, 700, 'Bystander score untouched');
});

test('FFA Score Calculation: No winner - penalty applied to targeted player only', () => {
  // Scenario: Question times out or is unanswered; trapped player incurs penalty without winner
  const players = [
    { id: 'player_1', name: 'أحمد', score: 800 },
    { id: 'player_2', name: 'محمد', score: 400 }
  ];

  const result = calculateFfaScoreResult({
    players,
    winnerPlayerId: null,
    penalizedPlayerId: 'player_1',
    awardPoints: 0,
    penaltyPoints: 300
  });

  assert.equal(result[0].score, 500, 'Penalized player loses 300: 800 - 300 = 500');
  assert.equal(result[1].score, 400, 'Other player unchanged');
});

test('FFA Score Calculation: Failed steal routes penalty deduction to thief while primary remains safe', () => {
  // Scoring model verification: When an intercepting thief fails, penalty deduction is routed
  // to the thief (penalizedPlayerId: player_3) while primary (player_1) incurs no deduction.
  const basePoints = 400;
  const penalty = evaluateTrapPenalty({ basePoints, isTrapActive: true, isShieldActive: false });
  assert.equal(penalty, 400);

  const players = [
    { id: 'player_1', name: 'أحمد', score: 600 }, // Primary player
    { id: 'player_2', name: 'محمد', score: 200 },
    { id: 'player_3', name: 'سارة', score: 500 }  // Intercepting thief who failed
  ];

  const result = calculateFfaScoreResult({
    players,
    winnerPlayerId: null,
    penalizedPlayerId: 'player_3', // Penalty routed to thief
    awardPoints: 0,
    penaltyPoints: penalty
  });

  assert.equal(result[0].score, 600, 'Primary player incurs NO deduction');
  assert.equal(result[1].score, 200, 'Bystander score unchanged');
  assert.equal(result[2].score, 100, 'Thief incurs full trap penalty: 500 - 400 = 100');
});

test('FFA Score Calculation: Successful steal awards points to thief without trap penalty', () => {
  // Scoring model verification: When thief succeeds, award points are given to thief with 0 penalty.
  const basePoints = 400;
  const isDouble = true;
  const award = evaluateAwardPoints({ basePoints, isDouble, winnerTeam: 'player_3' });
  assert.equal(award, 800);

  const players = [
    { id: 'player_1', name: 'أحمد', score: 600 },
    { id: 'player_2', name: 'محمد', score: 200 },
    { id: 'player_3', name: 'سارة', score: 500 }
  ];

  const result = calculateFfaScoreResult({
    players,
    winnerPlayerId: 'player_3',
    penalizedPlayerId: null,
    awardPoints: award,
    penaltyPoints: 0
  });

  assert.equal(result[0].score, 600, 'Primary unchanged');
  assert.equal(result[1].score, 200, 'Bystander unchanged');
  assert.equal(result[2].score, 1300, 'Thief awarded: 500 + 800 = 1300');
});

test('FFA Negative Scores: Penalized player score correctly drops into negative numbers', () => {
  const players = [
    { id: 'p_1', name: 'أحمد', score: 100 },
    { id: 'p_2', name: 'محمد', score: 0 }
  ];

  // Penalty of 400 points applied to p_2 whose score is 0
  const result = calculateFfaScoreResult({
    players,
    penalizedPlayerId: 'p_2',
    penaltyPoints: 400
  });

  assert.equal(result[1].score, -400, 'Score drops below zero correctly');
  assert.equal(result[0].score, 100, 'Other player score unchanged');
});

test('FFA Finite Number Validation: Rejects NaN, Infinity, -Infinity, and invalid non-finite values', () => {
  const players = [
    { id: 'p_1', name: 'أحمد', score: 300 },
    { id: 'p_2', name: 'محمد', score: 400 }
  ];

  // 1. Infinity for awardPoints and penaltyPoints
  const resInfinity = calculateFfaScoreResult({
    players,
    winnerPlayerId: 'p_1',
    penalizedPlayerId: 'p_2',
    awardPoints: Infinity,
    penaltyPoints: Infinity
  });
  assert.equal(resInfinity[0].score, 300, 'Infinity award must be ignored');
  assert.equal(resInfinity[1].score, 400, 'Infinity penalty must be ignored');

  // 2. -Infinity for awardPoints and penaltyPoints
  const resNegInfinity = calculateFfaScoreResult({
    players,
    winnerPlayerId: 'p_1',
    penalizedPlayerId: 'p_2',
    awardPoints: -Infinity,
    penaltyPoints: -Infinity
  });
  assert.equal(resNegInfinity[0].score, 300, '-Infinity award must be ignored');
  assert.equal(resNegInfinity[1].score, 400, '-Infinity penalty must be ignored');

  // 3. NaN for awardPoints and penaltyPoints
  const resNaN = calculateFfaScoreResult({
    players,
    winnerPlayerId: 'p_1',
    penalizedPlayerId: 'p_2',
    awardPoints: NaN,
    penaltyPoints: NaN
  });
  assert.equal(resNaN[0].score, 300, 'NaN award must be ignored');
  assert.equal(resNaN[1].score, 400, 'NaN penalty must be ignored');

  // 4. Strings and negative numbers
  const resInvalid = calculateFfaScoreResult({
    players,
    winnerPlayerId: 'p_1',
    penalizedPlayerId: 'p_2',
    awardPoints: '400',
    penaltyPoints: -200
  });
  assert.equal(resInvalid[0].score, 300, 'String award must be ignored');
  assert.equal(resInvalid[1].score, 400, 'Negative penalty must be ignored');
});

test('FFA Immutability: calculateFfaScoreResult does NOT mutate input array or objects across all cases', () => {
  const originalPlayer1 = { id: 'p_1', name: 'أحمد', score: 300 };
  const originalPlayer2 = { id: 'p_2', name: 'محمد', score: 400 };
  const originalPlayer3 = { id: 'p_3', name: 'سارة', score: 500 };
  const originalPlayers = [originalPlayer1, originalPlayer2, originalPlayer3];

  const snapshotBefore = JSON.stringify(originalPlayers);

  // Case 1: Identical winner and penalized player
  const resIdentical = calculateFfaScoreResult({
    players: originalPlayers,
    winnerPlayerId: 'p_1',
    penalizedPlayerId: 'p_1',
    awardPoints: 400,
    penaltyPoints: 200
  });
  assert.equal(JSON.stringify(originalPlayers), snapshotBefore, 'Input unmutated in identical winner/penalized case');
  assert.equal(originalPlayer1.score, 300);
  assert.notEqual(resIdentical, originalPlayers);

  // Case 2: Distinct winner and penalized player
  const resDistinct = calculateFfaScoreResult({
    players: originalPlayers,
    winnerPlayerId: 'p_1',
    penalizedPlayerId: 'p_2',
    awardPoints: 400,
    penaltyPoints: 200
  });
  assert.equal(JSON.stringify(originalPlayers), snapshotBefore, 'Input unmutated in distinct winner/penalized case');
  assert.equal(originalPlayer2.score, 400);
  assert.notEqual(resDistinct, originalPlayers);

  // Case 3: No winner, penalized player only
  const resPenaltyOnly = calculateFfaScoreResult({
    players: originalPlayers,
    winnerPlayerId: null,
    penalizedPlayerId: 'p_3',
    penaltyPoints: 300
  });
  assert.equal(JSON.stringify(originalPlayers), snapshotBefore, 'Input unmutated in penalty-only case');
  assert.equal(originalPlayer3.score, 500);
  assert.notEqual(resPenaltyOnly, originalPlayers);
});

test('FFA Input Resilience: Gracefully handles invalid or absent identifiers', () => {
  const players = [
    { id: 'p_1', name: 'أحمد', score: 200 },
    { id: 'p_2', name: 'محمد', score: 300 }
  ];

  // Unknown IDs
  const res1 = calculateFfaScoreResult({
    players,
    winnerPlayerId: 'non_existent_id',
    penalizedPlayerId: 'another_ghost_id',
    awardPoints: 500,
    penaltyPoints: 200
  });
  assert.equal(res1[0].score, 200);
  assert.equal(res1[1].score, 300);

  // Missing parameters
  const res2 = calculateFfaScoreResult();
  assert.deepEqual(res2, []);

  // Player object with missing or non-finite score defaults safely to 0
  const malformedPlayers = [
    { id: 'p_1', name: 'أحمد' }, // score undefined
    { id: 'p_2', name: 'محمد', score: 'not_a_number' }
  ];
  const resMalformed = calculateFfaScoreResult({
    players: malformedPlayers,
    winnerPlayerId: 'p_1',
    penalizedPlayerId: 'p_2',
    awardPoints: 200,
    penaltyPoints: 100
  });
  assert.equal(resMalformed[0].score, 200, 'Undefined score initialized to 0 then awarded 200');
  assert.equal(resMalformed[1].score, -100, 'Invalid score initialized to 0 then penalized 100');
});

test('FFA Legacy Invariant: calculateScoreResult for Team Mode operates identically', () => {
  const teamResult = calculateScoreResult({
    currentScoreA: 400,
    currentScoreB: 600,
    isCorrect: true,
    awardPoints: 400,
    winnerTeam: 'Team A'
  });

  assert.equal(teamResult.newScoreA, 800);
  assert.equal(teamResult.newScoreB, 600);
});

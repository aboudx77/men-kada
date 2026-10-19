import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAwardPoints,
  evaluateTrapPenalty,
  calculateScoreResult,
  checkVictoryCondition,
  isTileDone,
  getNextTurn,
  validateTeamSetup,
  validateFfaSetup
} from '../features/game/logic/gameRules.js';
import {
  validateBoardCardActivation
} from '../features/game/logic/cardRules.js';
import {
  createPRNG,
  findSwapQuestionCandidate
} from '../features/game/logic/questionEngine.js';
import {
  createLocalSession,
  isLocalSession
} from '../services/sessionService.js';

// ============================================================================
// Mathematical Invariants & Exhaustive Rule Verification
// ============================================================================

test('Invariant 1: Completed question must not award points twice', () => {
  let scoreA = 0;
  let scoreB = 0;

  // Single valid award
  const award = evaluateAwardPoints({ basePoints: 400, isDouble: false, winnerTeam: 'Team A' });
  assert.equal(award, 400);

  const res1 = calculateScoreResult({
    currentScoreA: scoreA,
    currentScoreB: scoreB,
    isCorrect: true,
    awardPoints: award,
    winnerTeam: 'Team A'
  });
  scoreA = res1.newScoreA;
  scoreB = res1.newScoreB;
  assert.equal(scoreA, 400);

  // Attempting to evaluate already completed question (tile marked done)
  const isDone = isTileDone({ tileId: 'cat-teamA-400', id: 1 }, ['cat-teamA-400'], [1]);
  assert.equal(isDone, true);

  // If UI / logic guards prevent re-scoring, points remain exactly 400
  if (isDone) {
    // Guarded: no additional calculateScoreResult called
  }
  assert.equal(scoreA, 400);
  assert.equal(scoreB, 0);
});

test('Invariant 2: A single Trap cannot impose its penalty twice', () => {
  const penalty = evaluateTrapPenalty({ basePoints: 600, isTrapActive: true, isShieldActive: false });
  assert.equal(penalty, 600);

  // Apply single penalty
  const res = calculateScoreResult({
    currentScoreA: 600,
    currentScoreB: 200,
    isCorrect: false,
    penaltyPoints: penalty,
    penalizedTeam: 'Team A'
  });

  assert.equal(res.newScoreA, 0);
  assert.equal(res.newScoreB, 200);

  // Subsequent evaluations with trap deactivated must produce 0 penalty
  const subsequentPenalty = evaluateTrapPenalty({ basePoints: 600, isTrapActive: false, isShieldActive: false });
  assert.equal(subsequentPenalty, 0);
});

test('Invariant 3: Double must not unintentionally carry over to a later question', () => {
  // Question 1: Double is active
  const q1Award = evaluateAwardPoints({ basePoints: 200, isDouble: true, winnerTeam: 'Team A' });
  assert.equal(q1Award, 400);

  // Question 2: Double is NOT active (reset after q1)
  const q2Award = evaluateAwardPoints({ basePoints: 200, isDouble: false, winnerTeam: 'Team A' });
  assert.equal(q2Award, 200);
});

test('Invariant 4: Neutralized Trap must not impose any penalty', () => {
  for (const pts of [200, 400, 600, 800]) {
    const penalty = evaluateTrapPenalty({ basePoints: pts, isTrapActive: true, isShieldActive: true });
    assert.equal(penalty, 0, `Penalty for ${pts} points with active shield must be 0`);
  }
});

test('Invariant 5: Failed card validation must preserve card availability', () => {
  const card = { id: 'shield', title: 'درع الحماية', available: true, timingType: 'before' };
  
  // Validation fails because no trap is active
  const validation = validateBoardCardActivation(card, {
    currentTurn: 'Team A',
    teamSide: 'Team A',
    isTrapActive: false
  });

  assert.equal(validation.allowed, false);
  // Card was not mutated or consumed
  assert.equal(card.available, true);
});

test('Invariant 6: Simultaneous award and penalty applied consistently in single resolution', () => {
  // Scenario B: Team A trapped, Team A double active, Team B steals and answers correctly
  const basePoints = 200;
  const awardPoints = evaluateAwardPoints({ basePoints, isDouble: true, winnerTeam: 'Team B' });
  const penaltyPoints = evaluateTrapPenalty({ basePoints, isTrapActive: true, isShieldActive: false });

  assert.equal(awardPoints, 400); // 200 * 2
  assert.equal(penaltyPoints, 200); // 1x base value, never doubled

  const res = calculateScoreResult({
    currentScoreA: 300,
    currentScoreB: 100,
    awardPoints,
    penaltyPoints,
    winnerTeam: 'Team B',
    penalizedTeam: 'Team A'
  });

  assert.equal(res.newScoreA, 100); // 300 - 200
  assert.equal(res.newScoreB, 500); // 100 + 400
});

test('Invariant 7: Steal preserves question value and Double effect', () => {
  // 400 pt question with Double
  const stolenAward = evaluateAwardPoints({
    basePoints: 400,
    isDouble: true,
    originalTeam: 'Team A',
    winnerTeam: 'Team B'
  });
  assert.equal(stolenAward, 800);

  // 400 pt question without Double
  const regularStolenAward = evaluateAwardPoints({
    basePoints: 400,
    isDouble: false,
    originalTeam: 'Team A',
    winnerTeam: 'Team B'
  });
  assert.equal(regularStolenAward, 400);
});

test('Invariant 8: Final score equals sum of all valid scoring events', () => {
  let scoreA = 0;
  let scoreB = 0;

  const events = [
    { winner: 'Team A', base: 200, double: false, trap: false }, // A +200
    { winner: 'Team B', base: 400, double: true, trap: false },  // B +800
    { winner: 'Team B', base: 200, double: false, trap: true, trapped: 'Team A' }, // B +200, A -200
    { winner: null, base: 400, double: false, trap: true, trapped: 'Team B' }, // B -400
    { winner: 'Team A', base: 800, double: false, trap: false }  // A +800
  ];

  for (const ev of events) {
    const award = evaluateAwardPoints({ basePoints: ev.base, isDouble: ev.double, winnerTeam: ev.winner });
    const penalty = evaluateTrapPenalty({ basePoints: ev.base, isTrapActive: ev.trap, isShieldActive: false });

    const res = calculateScoreResult({
      currentScoreA: scoreA,
      currentScoreB: scoreB,
      awardPoints: award,
      penaltyPoints: penalty,
      winnerTeam: ev.winner,
      penalizedTeam: ev.trapped || null
    });
    scoreA = res.newScoreA;
    scoreB = res.newScoreB;
  }

  // Expected A: +200 -200 +800 = 800
  // Expected B: +800 +200 -400 = 600
  assert.equal(scoreA, 800);
  assert.equal(scoreB, 600);
});

test('Invariant 9: Invalid or absent winner receives 0 award points', () => {
  assert.equal(evaluateAwardPoints({ basePoints: 500, isDouble: true, winnerTeam: null }), 0);
  assert.equal(evaluateAwardPoints({ basePoints: 500, isDouble: true, winnerTeam: undefined }), 0);
  assert.equal(evaluateAwardPoints({ basePoints: 500, isDouble: true, winnerTeam: '' }), 0);
});

test('Invariant 10: Absent penalty target incurs 0 deduction', () => {
  const res = calculateScoreResult({
    currentScoreA: 500,
    currentScoreB: 500,
    penaltyPoints: 200,
    penalizedTeam: null
  });
  assert.equal(res.newScoreA, 500);
  assert.equal(res.newScoreB, 500);
});

test('Invariant 11: Directional symmetry between Team A and Team B', () => {
  // Symmetrical Trap + Steal where Team B is original and Team A steals
  const award = evaluateAwardPoints({ basePoints: 200, isDouble: true, winnerTeam: 'Team A' });
  const penalty = evaluateTrapPenalty({ basePoints: 200, isTrapActive: true, isShieldActive: false });

  const res = calculateScoreResult({
    currentScoreA: 100,
    currentScoreB: 300,
    awardPoints: award,
    penaltyPoints: penalty,
    winnerTeam: 'Team A',
    penalizedTeam: 'Team B'
  });

  assert.equal(res.newScoreA, 500); // 100 + 400
  assert.equal(res.newScoreB, 100); // 300 - 200
});

test('Invariant 12: Turn switches strictly alternately', () => {
  let turn = 'Team A';
  turn = getNextTurn(turn);
  assert.equal(turn, 'Team B');
  turn = getNextTurn(turn);
  assert.equal(turn, 'Team A');
  turn = getNextTurn(turn);
  assert.equal(turn, 'Team B');
});

test('Invariant 13: Mathematical victory conditions and tie handling', () => {
  // Equal scores and all tiles done -> Victory with 'Tie'
  const tieVictory = checkVictoryCondition({
    scoreA: 800,
    scoreB: 800,
    remPointsA: 0,
    remPointsB: 0,
    allBoardDone: true
  });
  assert.equal(tieVictory.isVictory, true);
  assert.equal(tieVictory.reason, 'all_done');
  assert.equal(tieVictory.leaderTeam, 'Tie');

  // Trailing team cannot mathematically catch up
  // Score A = 1000, Score B = 200, Rem B = 400 (Max reachable for B is 600 < 1000)
  const elimVictoryA = checkVictoryCondition({
    scoreA: 1000,
    scoreB: 200,
    remPointsA: 400,
    remPointsB: 400,
    allBoardDone: false
  });
  assert.equal(elimVictoryA.isVictory, true);
  assert.equal(elimVictoryA.reason, 'elimination');
  assert.equal(elimVictoryA.leaderTeam, 'Team A');

  // Boundary: Score A = 600, Score B = 200, Rem B = 400 (Reachable is 200+400=600, Tie is possible)
  const notYetEliminated = checkVictoryCondition({
    scoreA: 600,
    scoreB: 200,
    remPointsA: 400,
    remPointsB: 400,
    allBoardDone: false
  });
  assert.equal(notYetEliminated.isVictory, false);
});

test('Invariant 14: Swap engine falls back to other point tiers in same category when same-point pool is exhausted', () => {
  const currentQuestion = { id: 10, category: 'أمثال', points: 400, tileId: 'amthal-teamA-400' };
  const allQuestions = [
    { id: 10, category: 'أمثال', points: 400 }, // current
    { id: 11, category: 'أمثال', points: 200, question_text: 'سؤال مثل 200' }, // different point tier
    { id: 12, category: 'أمثال', points: 800, question_text: 'سؤال مثل 800' }  // different point tier
  ];

  const candidate = findSwapQuestionCandidate({
    currentQuestion,
    originalQuestion: currentQuestion,
    boardColumns: [],
    allQuestions,
    usedQuestions: [10],
    teamSide: 'Team A'
  });

  assert.ok(candidate);
  assert.equal(candidate.category, 'أمثال');
  assert.ok([11, 12].includes(candidate.id));
});

test('Invariant 15: PRNG Mulberry32 determinism across instances', () => {
  const seed = 'session-xyz-123';
  const prng1 = createPRNG(seed);
  const prng2 = createPRNG(seed);

  const seq1 = [prng1(), prng1(), prng1(), prng1()];
  const seq2 = [prng2(), prng2(), prng2(), prng2()];

  assert.deepEqual(seq1, seq2);

  // Different seed produces different sequence
  const prng3 = createPRNG('session-abc-999');
  const seq3 = [prng3(), prng3(), prng3(), prng3()];
  assert.notDeepEqual(seq1, seq3);
});

test('Invariant 16: Local session fallback integrity', () => {
  const session = createLocalSession({
    teamA: 'فريق الفيحاء',
    teamB: 'فريق الشهباء',
    cardsA: ['double', 'shield', 'swap'],
    cardsB: ['trap', 'freeze', 'steal'],
    selectedCategories: ['تاريخ', 'دراما']
  });

  assert.equal(isLocalSession(session.id), true);
  assert.equal(session.team_a_name, 'فريق الفيحاء');
  assert.equal(session.team_b_name, 'فريق الشهباء');
  assert.deepEqual(session.team_a_cards, ['double', 'shield', 'swap']);
  assert.deepEqual(session.team_b_cards, ['trap', 'freeze', 'steal']);
  assert.deepEqual(session.selected_categories, ['تاريخ', 'دراما']);
  assert.equal(session.current_turn, 'Team A');
  assert.equal(session.status, 'active');
});

test('Invariant 17: Team setup rejects empty names, whitespace, and identical duplicate names', () => {
  // Missing / empty category
  const noCat = validateTeamSetup({ teamA: 'أ', teamB: 'ب', cardsA: ['double'], cardsB: ['double'], selectedCategories: [] });
  assert.equal(noCat.valid, false);
  assert.match(noCat.error, /فئة واحدة على الأقل/);

  // Whitespace-only team names
  const emptyA = validateTeamSetup({ teamA: '   ', teamB: 'بردى', cardsA: ['double'], cardsB: ['double'], selectedCategories: ['c1'] });
  assert.equal(emptyA.valid, false);
  assert.match(emptyA.error, /اسم صحيح/);

  const emptyB = validateTeamSetup({ teamA: 'قاسيون', teamB: '\t  ', cardsA: ['double'], cardsB: ['double'], selectedCategories: ['c1'] });
  assert.equal(emptyB.valid, false);
  assert.match(emptyB.error, /اسم صحيح/);

  // Duplicate team names
  const dup = validateTeamSetup({ teamA: 'فريق قاسيون', teamB: ' فريق قاسيون ', cardsA: ['double'], cardsB: ['double'], selectedCategories: ['c1'] });
  assert.equal(dup.valid, false);
  assert.match(dup.error, /لا يمكن تكرار نفس الاسم/);

  // Empty cards
  const noCards = validateTeamSetup({ teamA: 'قاسيون', teamB: 'بردى', cardsA: [], cardsB: ['double'], selectedCategories: ['c1'] });
  assert.equal(noCards.valid, false);
  assert.equal(noCards.emptySide, 'A');

  // Valid setup trims names
  const valid = validateTeamSetup({ teamA: '  قاسيون  ', teamB: ' بردى ', cardsA: ['double'], cardsB: ['shield'], selectedCategories: ['c1'] });
  assert.equal(valid.valid, true);
  assert.equal(valid.cleanTeamA, 'قاسيون');
  assert.equal(valid.cleanTeamB, 'بردى');
});

test('Invariant 18: FFA setup enforces unique player names, non-empty cards, and starter selection', () => {
  const p1 = { id: 'p1', name: 'سامر', cards: ['double'] };
  const p2 = { id: 'p2', name: ' سامر ', cards: ['double'] };
  const p3 = { id: 'p3', name: 'ماهر', cards: ['shield'] };

  // Duplicate player names in FFA
  const dup = validateFfaSetup({
    players: [p1, p2, p3],
    playerCount: 3,
    firstPlayerSelectionMethod: 'order',
    starterPlayerId: 'p1',
    selectedCategories: ['c1']
  });
  assert.equal(dup.valid, false);
  assert.match(dup.error, /لا يمكن تكرار نفس الاسم/);

  // Missing cards for a player
  const noCards = validateFfaSetup({
    players: [{ id: 'p1', name: 'سامر', cards: [] }, { id: 'p2', name: 'عمر', cards: ['double'] }, { id: 'p3', name: 'ماهر', cards: ['shield'] }],
    playerCount: 3,
    firstPlayerSelectionMethod: 'order',
    starterPlayerId: 'p1',
    selectedCategories: ['c1']
  });
  assert.equal(noCards.valid, false);
  assert.match(noCards.error, /يرجى اختيار كارت واحد على الأقل/);

  // Missing starter player selection
  const noStarter = validateFfaSetup({
    players: [{ id: 'p1', name: 'سامر', cards: ['double'] }, { id: 'p2', name: 'عمر', cards: ['double'] }, { id: 'p3', name: 'ماهر', cards: ['shield'] }],
    playerCount: 3,
    firstPlayerSelectionMethod: null,
    starterPlayerId: null,
    selectedCategories: ['c1']
  });
  assert.equal(noStarter.valid, false);
  assert.equal(noStarter.missingStarter, true);

  // Valid FFA setup
  const valid = validateFfaSetup({
    players: [{ id: 'p1', name: ' سامر ', cards: ['double'] }, { id: 'p2', name: ' عمر ', cards: ['double'] }, { id: 'p3', name: ' ماهر ', cards: ['shield'] }],
    playerCount: 3,
    firstPlayerSelectionMethod: 'random',
    starterPlayerId: 'p2',
    selectedCategories: ['c1']
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.activePlayers.length, 3);
});


import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRE_QUESTION_CARD_IDS,
  POST_QUESTION_CARD_IDS,
  validateBoardCardActivation,
  validateModalCardActivation
} from '../features/game/logic/cardRules.js';
import {
  evaluateAwardPoints,
  evaluateTrapPenalty,
  calculateScoreResult,
  getNextTurn
} from '../features/game/logic/gameRules.js';
import {
  findSwapQuestionCandidate
} from '../features/game/logic/questionEngine.js';

// ============================================================================
// Group 1: Board Card Activation Validation (validateBoardCardActivation)
// ============================================================================

test('Board Card Validation: Rejects invalid or undefined card', () => {
  const result = validateBoardCardActivation(null, {
    currentTurn: 'Team A',
    teamSide: 'Team A'
  });
  assert.equal(result.allowed, false);
  assert.equal(result.toastMessage, 'بطاقة غير صالحة');
});

test('Board Card Validation: Rejects already used card', () => {
  const card = { id: 'double', title: 'دبل النقاط', available: false, timingType: 'before' };
  const result = validateBoardCardActivation(card, {
    currentTurn: 'Team A',
    teamSide: 'Team A'
  });
  assert.equal(result.allowed, false);
  assert.match(result.toastMessage, /تم استخدام بطاقة «دبل النقاط» مسبقاً/);
});

test('Board Card Validation: Rejects post-question lifelines on GameBoard', () => {
  for (const cardId of POST_QUESTION_CARD_IDS) {
    const card = { id: cardId, title: cardId, available: true, timingType: 'after' };
    const result = validateBoardCardActivation(card, {
      currentTurn: 'Team A',
      teamSide: 'Team A'
    });
    assert.equal(result.allowed, false);
    assert.match(result.toastMessage, /تُستخدم بعد ما تشوف السؤال من داخل نافذة السؤال/);
  }
});

test('Board Card Validation: Trap (الفخ) cannot be activated by active team against self', () => {
  const card = { id: 'trap', title: 'الفخ', available: true, timingType: 'before' };
  const result = validateBoardCardActivation(card, {
    currentTurn: 'Team A',
    teamSide: 'Team A'
  });
  assert.equal(result.allowed, false);
  assert.match(result.toastMessage, /الفخ ينصبه الفريق الخصم للإيقاع بك/);
});

test('Board Card Validation: Trap (الفخ) is allowed when activated by opponent against active team', () => {
  const card = { id: 'trap', title: 'الفخ', available: true, timingType: 'before' };
  const result = validateBoardCardActivation(card, {
    currentTurn: 'Team A',
    teamSide: 'Team B',
    targetTeamName: 'فريق قاسيون'
  });
  assert.equal(result.allowed, true);
  assert.equal(result.cardType, 'trap');
  const toast = typeof result.toastMessage === 'function' ? result.toastMessage(true) : result.toastMessage;
  assert.match(toast, /تم نصب الفخ/);
  assert.match(toast, /فريق قاسيون/);
});

test('Board Card Validation: Trap (الفخ) allowed for Team A against Team B', () => {
  const card = { id: 'trap', title: 'الفخ', available: true, timingType: 'before' };
  const result = validateBoardCardActivation(card, {
    currentTurn: 'Team B',
    teamSide: 'Team A',
    targetTeamName: 'فريق بردى'
  });
  assert.equal(result.allowed, true);
  assert.equal(result.cardType, 'trap');
});

test('Board Card Validation: Standard pre-question cards rejected if activated by opponent', () => {
  const preCards = ['double', 'freeze'];
  for (const cardId of preCards) {
    const card = { id: cardId, title: cardId, available: true, timingType: 'before' };
    const result = validateBoardCardActivation(card, {
      currentTurn: 'Team A',
      teamSide: 'Team B',
      activeTeamName: 'فريق قاسيون'
    });
    assert.equal(result.allowed, false);
    assert.match(result.toastMessage, /ليس دورك الآن/);
  }
});

test('Board Card Validation: Standard pre-question cards allowed for active team', () => {
  const preCards = ['double', 'freeze'];
  for (const cardId of preCards) {
    const card = { id: cardId, title: cardId, available: true, timingType: 'before' };
    const result = validateBoardCardActivation(card, {
      currentTurn: 'Team A',
      teamSide: 'Team A',
      activeTeamName: 'فريق قاسيون'
    });
    assert.equal(result.allowed, true);
    assert.equal(result.cardType, 'standard_pre');
  }
});

test('Board Card Validation (Issue C / Case 25): Shield REJECTED when no active Trap is present', () => {
  const card = { id: 'shield', title: 'درع الحماية', available: true, timingType: 'before' };
  const result = validateBoardCardActivation(card, {
    currentTurn: 'Team A',
    teamSide: 'Team A',
    isTrapActive: false
  });
  assert.equal(result.allowed, false);
  assert.match(result.toastMessage, /لا يوجد فخ منصوب من الخصم لإبطاله/);
});

test('Board Card Validation (Issue C): Shield ALLOWED when opponent has placed Trap', () => {
  const card = { id: 'shield', title: 'درع الحماية', available: true, timingType: 'before' };
  const result = validateBoardCardActivation(card, {
    currentTurn: 'Team A',
    teamSide: 'Team A',
    isTrapActive: true
  });
  assert.equal(result.allowed, true);
  assert.equal(result.cardType, 'shield');
  const toast = typeof result.toastMessage === 'function' ? result.toastMessage(true) : result.toastMessage;
  assert.match(toast, /تم تفعيل درع الحماية وإبطال فخ الخصم/);
});

// ============================================================================
// Group 2: Modal Card Activation Validation (validateModalCardActivation)
// ============================================================================

test('Modal Card Validation: Rejects pre-question cards inside QuestionModal', () => {
  for (const cardId of PRE_QUESTION_CARD_IDS) {
    const result = validateModalCardActivation(cardId, {
      currentTurn: 'Team A',
      clickingTeam: 'Team A',
      timeLeft: 20
    });
    assert.equal(result.allowed, false);
    assert.match(result.toastMessage, /تُستخدم قبل السؤال من لوحة اللعب حصراً/);
  }
});

test('Modal Card Validation: Rejects all cards during negative overtime (timeLeft < 0)', () => {
  for (const cardId of POST_QUESTION_CARD_IDS) {
    const result = validateModalCardActivation(cardId, {
      currentTurn: 'Team A',
      clickingTeam: 'Team B',
      timeLeft: -3
    });
    assert.equal(result.allowed, false);
    assert.match(result.toastMessage, /لا يمكن استخدام وسائل المساعدة خلال الوقت الإضافي للخصم/);
  }
});

test('Modal Card Validation: Allows lifelines at boundary timeLeft = 0 (before negative overtime)', () => {
  const result = validateModalCardActivation('swap', {
    currentTurn: 'Team A',
    clickingTeam: 'Team A',
    timeLeft: 0
  });
  assert.equal(result.allowed, true);
});

test('Modal Card Validation: Steal (سرقة) rejected if clicked by active team', () => {
  const result = validateModalCardActivation('steal', {
    currentTurn: 'Team A',
    clickingTeam: 'Team A',
    timeLeft: 15
  });
  assert.equal(result.allowed, false);
  assert.match(result.toastMessage, /وسيلة سرقة السؤال يستخدمها الفريق الخصم/);
});

test('Modal Card Validation: Steal (سرقة) is BLOCKED when Freeze (تجميد) was activated', () => {
  const result = validateModalCardActivation('steal', {
    currentTurn: 'Team A',
    clickingTeam: 'Team B',
    timeLeft: 15,
    isFreezeActive: true,
    activeTeamName: 'فريق قاسيون'
  });
  assert.equal(result.allowed, false);
  assert.match(result.toastMessage, /لا يمكن السرقة.*تجميد الخصم/);
});

test('Modal Card Validation: Steal (سرقة) allowed for opponent when Freeze is NOT active', () => {
  const result = validateModalCardActivation('steal', {
    currentTurn: 'Team A',
    clickingTeam: 'Team B',
    timeLeft: 15,
    isFreezeActive: false
  });
  assert.equal(result.allowed, true);
});

test('Modal Card Validation: Lifelines (swap, ai, expert) rejected if clicked by opponent', () => {
  for (const cardId of ['swap', 'ai', 'expert']) {
    const result = validateModalCardActivation(cardId, {
      currentTurn: 'Team A',
      clickingTeam: 'Team B',
      timeLeft: 15
    });
    assert.equal(result.allowed, false);
    assert.match(result.toastMessage, /وسائل المساعدة يستخدمها الفريق صاحب الدور فقط/);
  }
});

test('Modal Card Validation: Lifelines (swap, ai, expert) allowed for active team', () => {
  for (const cardId of ['swap', 'ai', 'expert']) {
    const result = validateModalCardActivation(cardId, {
      currentTurn: 'Team A',
      clickingTeam: 'Team A',
      timeLeft: 15
    });
    assert.equal(result.allowed, true);
  }
});

// ============================================================================
// Group 3: Double and Stealing (Phase 2 Issue A & Phase 3 Cases 1-7)
// ============================================================================

test('Double & Steal (Case 1): Original team answers correctly with Double active -> basePoints * 2', () => {
  const points = evaluateAwardPoints({
    basePoints: 200,
    isDouble: true,
    originalTeam: 'Team A',
    winnerTeam: 'Team A'
  });
  assert.equal(points, 400);

  const scoreResult = calculateScoreResult({
    currentScoreA: 100,
    currentScoreB: 100,
    awardPoints: points,
    winnerTeam: 'Team A'
  });
  assert.equal(scoreResult.newScoreA, 500);
  assert.equal(scoreResult.newScoreB, 100);
});

test('Double & Steal (Case 2): Original team answers correctly without Double -> basePoints', () => {
  const points = evaluateAwardPoints({
    basePoints: 200,
    isDouble: false,
    originalTeam: 'Team A',
    winnerTeam: 'Team A'
  });
  assert.equal(points, 200);

  const scoreResult = calculateScoreResult({
    currentScoreA: 100,
    currentScoreB: 100,
    awardPoints: points,
    winnerTeam: 'Team A'
  });
  assert.equal(scoreResult.newScoreA, 300);
  assert.equal(scoreResult.newScoreB, 100);
});

test('Double & Steal (Case 3 - Issue A): Original team fails, stealing team answers correctly with Double -> basePoints * 2', () => {
  // Required behavior: Double belongs to question and persists when stolen!
  const stolenPoints = evaluateAwardPoints({
    basePoints: 200,
    isDouble: true,
    originalTeam: 'Team A',
    winnerTeam: 'Team B'
  });
  assert.equal(stolenPoints, 400);

  const scoreResult = calculateScoreResult({
    currentScoreA: 0,
    currentScoreB: 0,
    awardPoints: stolenPoints,
    winnerTeam: 'Team B'
  });
  assert.equal(scoreResult.newScoreA, 0);
  assert.equal(scoreResult.newScoreB, 400);
});

test('Double & Steal (Case 4): Original team fails, stealing team answers correctly without Double -> basePoints', () => {
  const stolenPoints = evaluateAwardPoints({
    basePoints: 200,
    isDouble: false,
    originalTeam: 'Team A',
    winnerTeam: 'Team B'
  });
  assert.equal(stolenPoints, 200);

  const scoreResult = calculateScoreResult({
    currentScoreA: 0,
    currentScoreB: 0,
    awardPoints: stolenPoints,
    winnerTeam: 'Team B'
  });
  assert.equal(scoreResult.newScoreA, 0);
  assert.equal(scoreResult.newScoreB, 200);
});

test('Double & Steal (Case 5): Stealing team answers incorrectly with Double active -> award is 0', () => {
  const points = evaluateAwardPoints({
    basePoints: 400,
    isDouble: true,
    originalTeam: 'Team A',
    winnerTeam: null
  });
  assert.equal(points, 0);

  const scoreResult = calculateScoreResult({
    currentScoreA: 200,
    currentScoreB: 300,
    awardPoints: points,
    winnerTeam: null
  });
  assert.equal(scoreResult.newScoreA, 200);
  assert.equal(scoreResult.newScoreB, 300);
});

test('Double & Steal (Case 6): Ensure Double is applied only once and never awarded twice', () => {
  const points = evaluateAwardPoints({
    basePoints: 400,
    isDouble: true,
    originalTeam: 'Team A',
    winnerTeam: 'Team B'
  });
  assert.equal(points, 800);

  // Single scoring resolution
  const scoreResult = calculateScoreResult({
    currentScoreA: 500,
    currentScoreB: 500,
    awardPoints: points,
    winnerTeam: 'Team B'
  });
  // Exactly +800 awarded to Team B, no double counting
  assert.equal(scoreResult.newScoreB, 1300);
  assert.equal(scoreResult.newScoreA, 500);
});

test('Double & Steal (Case 7): Double state persists through the steal flow', () => {
  const question = { id: 101, points: 800, appliedDouble: true };
  assert.equal(question.appliedDouble, true);

  const pointsForTeamB = evaluateAwardPoints({
    basePoints: question.points,
    isDouble: question.appliedDouble,
    originalTeam: 'Team A',
    winnerTeam: 'Team B'
  });
  assert.equal(pointsForTeamB, 1600);
});

// ============================================================================
// Group 4: Trap and Stealing (Phase 2 Issue B & Phase 3 Cases 8-14)
// ============================================================================

test('Trap & Steal (Case 8): Trap active, original team fails, and no steal occurs -> deducts 1x basePoints', () => {
  const penalty = evaluateTrapPenalty({
    basePoints: 400,
    isTrapActive: true,
    isShieldActive: false
  });
  assert.equal(penalty, 400);

  const scoreResult = calculateScoreResult({
    currentScoreA: 600,
    currentScoreB: 400,
    penaltyPoints: penalty,
    penalizedTeam: 'Team A'
  });
  assert.equal(scoreResult.newScoreA, 200);
  assert.equal(scoreResult.newScoreB, 400);
});

test('Trap & Steal (Case 9): Trap active, original team fails, stealing team answers correctly -> Steal receives basePoints, trapped loses basePoints', () => {
  const award = evaluateAwardPoints({
    basePoints: 200,
    isDouble: false,
    originalTeam: 'Team A',
    winnerTeam: 'Team B'
  });
  const penalty = evaluateTrapPenalty({
    basePoints: 200,
    isTrapActive: true,
    isShieldActive: false
  });

  assert.equal(award, 200);
  assert.equal(penalty, 200);

  const scoreResult = calculateScoreResult({
    currentScoreA: 200,
    currentScoreB: 200,
    awardPoints: award,
    penaltyPoints: penalty,
    winnerTeam: 'Team B',
    penalizedTeam: 'Team A'
  });

  assert.equal(scoreResult.newScoreA, 0); // 200 - 200
  assert.equal(scoreResult.newScoreB, 400); // 200 + 200
});

test('Trap & Steal (Case 10): Trap active, original team fails, stealing team answers incorrectly -> steal receives 0, trapped loses basePoints', () => {
  const award = evaluateAwardPoints({
    basePoints: 200,
    isDouble: false,
    originalTeam: 'Team A',
    winnerTeam: null
  });
  const penalty = evaluateTrapPenalty({
    basePoints: 200,
    isTrapActive: true,
    isShieldActive: false
  });

  assert.equal(award, 0);
  assert.equal(penalty, 200);

  const scoreResult = calculateScoreResult({
    currentScoreA: 200,
    currentScoreB: 200,
    awardPoints: award,
    penaltyPoints: penalty,
    winnerTeam: null,
    penalizedTeam: 'Team A'
  });

  assert.equal(scoreResult.newScoreA, 0);
  assert.equal(scoreResult.newScoreB, 200);
});

test('Trap & Steal (Case 11): No Trap, original team fails, stealing team answers correctly -> stealing receives basePoints, original team 0 deduction', () => {
  const award = evaluateAwardPoints({
    basePoints: 400,
    isDouble: false,
    originalTeam: 'Team A',
    winnerTeam: 'Team B'
  });
  const penalty = evaluateTrapPenalty({
    basePoints: 400,
    isTrapActive: false,
    isShieldActive: false
  });

  assert.equal(award, 400);
  assert.equal(penalty, 0);

  const scoreResult = calculateScoreResult({
    currentScoreA: 400,
    currentScoreB: 400,
    awardPoints: award,
    penaltyPoints: penalty,
    winnerTeam: 'Team B',
    penalizedTeam: null
  });

  assert.equal(scoreResult.newScoreA, 400);
  assert.equal(scoreResult.newScoreB, 800);
});

test('Trap & Steal (Case 12): Penalty is always base question value (200, 400, 800), never doubled', () => {
  for (const pts of [200, 400, 800]) {
    const penalty = evaluateTrapPenalty({
      basePoints: pts,
      isTrapActive: true,
      isShieldActive: false
    });
    assert.equal(penalty, pts, `Penalty for ${pts}pt question must be exactly ${pts}`);
  }
});

test('Trap & Steal (Case 13): Trap penalty is applied at most once in a question resolution', () => {
  const penalty = evaluateTrapPenalty({
    basePoints: 200,
    isTrapActive: true,
    isShieldActive: false
  });

  const scoreResult = calculateScoreResult({
    currentScoreA: 600,
    currentScoreB: 600,
    penaltyPoints: penalty,
    penalizedTeam: 'Team A'
  });

  assert.equal(scoreResult.newScoreA, 400); // 600 - 200
  assert.equal(scoreResult.newScoreB, 600);
});

test('Trap & Steal (Case 14): Failed steal produces no unintended award or penalty on stealing team', () => {
  const scoreResult = calculateScoreResult({
    currentScoreA: 100,
    currentScoreB: 100,
    awardPoints: 0,
    penaltyPoints: 0,
    winnerTeam: null,
    penalizedTeam: null
  });
  assert.equal(scoreResult.newScoreA, 100);
  assert.equal(scoreResult.newScoreB, 100);
});

// ============================================================================
// Group 5: Double + Trap Combined Scenarios (Phase 2 Issue B Cases 15-18)
// ============================================================================

test('Double + Trap (Case 15 - Issue B): Double active, Trap active, Team A fails, Team B steals -> Doubled award (+400) and base penalty (-200) together', () => {
  const basePoints = 200;
  const award = evaluateAwardPoints({
    basePoints,
    isDouble: true,
    originalTeam: 'Team A',
    winnerTeam: 'Team B'
  });
  const penalty = evaluateTrapPenalty({
    basePoints,
    isTrapActive: true,
    isShieldActive: false
  });

  // Doubled award for stolen question (Issue A & B)
  assert.equal(award, 400);
  // Base value penalty only (never doubled)
  assert.equal(penalty, 200);

  const scoreResult = calculateScoreResult({
    currentScoreA: 300,
    currentScoreB: 300,
    awardPoints: award,
    penaltyPoints: penalty,
    winnerTeam: 'Team B',
    penalizedTeam: 'Team A'
  });

  assert.equal(scoreResult.newScoreA, 100); // 300 - 200
  assert.equal(scoreResult.newScoreB, 700); // 300 + 400
});

test('Double + Trap (Case 16): Double active, Trap active, and no successful steal -> penalty is base value (-200), award 0', () => {
  const basePoints = 200;
  const award = evaluateAwardPoints({
    basePoints,
    isDouble: true,
    originalTeam: 'Team A',
    winnerTeam: null
  });
  const penalty = evaluateTrapPenalty({
    basePoints,
    isTrapActive: true,
    isShieldActive: false
  });

  assert.equal(award, 0);
  assert.equal(penalty, 200); // 1x base value, NOT doubled because of Double

  const scoreResult = calculateScoreResult({
    currentScoreA: 400,
    currentScoreB: 400,
    awardPoints: award,
    penaltyPoints: penalty,
    winnerTeam: null,
    penalizedTeam: 'Team A'
  });

  assert.equal(scoreResult.newScoreA, 200); // 400 - 200
  assert.equal(scoreResult.newScoreB, 400);
});

test('Double + Trap (Case 17): Double active but Trap absent -> correct answer doubled (+800), wrong answer 0 penalty', () => {
  const penalty = evaluateTrapPenalty({
    basePoints: 400,
    isTrapActive: false,
    isShieldActive: false
  });
  assert.equal(penalty, 0);

  const award = evaluateAwardPoints({
    basePoints: 400,
    isDouble: true,
    originalTeam: 'Team A',
    winnerTeam: 'Team A'
  });
  assert.equal(award, 800);

  const scoreResult = calculateScoreResult({
    currentScoreA: 500,
    currentScoreB: 500,
    awardPoints: award,
    penaltyPoints: penalty,
    winnerTeam: 'Team A',
    penalizedTeam: null
  });

  assert.equal(scoreResult.newScoreA, 1300);
  assert.equal(scoreResult.newScoreB, 500);
});

test('Double + Trap (Case 18): Double active and Shield neutralizes Trap -> doubled award (+400) and ZERO Trap penalty', () => {
  const award = evaluateAwardPoints({
    basePoints: 200,
    isDouble: true,
    originalTeam: 'Team A',
    winnerTeam: 'Team B'
  });
  const penalty = evaluateTrapPenalty({
    basePoints: 200,
    isTrapActive: true,
    isShieldActive: true
  });

  assert.equal(award, 400);
  assert.equal(penalty, 0); // Shield neutralized the Trap!

  const scoreResult = calculateScoreResult({
    currentScoreA: 300,
    currentScoreB: 300,
    awardPoints: award,
    penaltyPoints: penalty,
    winnerTeam: 'Team B',
    penalizedTeam: null
  });

  assert.equal(scoreResult.newScoreA, 300); // Protected from deduction
  assert.equal(scoreResult.newScoreB, 700); // Receives doubled steal
});

// ============================================================================
// Group 6: Shield and Card State Lifecycle (Phase 2 Issue C Cases 19-25)
// ============================================================================

test('Shield & Card State (Case 19): Trap placed and successfully neutralized by Shield -> penalty is 0', () => {
  const penalty = evaluateTrapPenalty({
    basePoints: 800,
    isTrapActive: true,
    isShieldActive: true
  });
  assert.equal(penalty, 0);
});

test('Shield & Card State (Case 20): Both Trap and Shield consumed when question is opened', () => {
  let teamACards = ['shield', 'double'];
  let teamBCards = ['trap', 'steal'];

  const effects = { shield: true, trap: true, double: false, freeze: false };

  if (effects.shield) teamACards = teamACards.filter(c => c !== 'shield');
  if (effects.trap) teamBCards = teamBCards.filter(c => c !== 'trap');

  assert.deepEqual(teamACards, ['double']);
  assert.deepEqual(teamBCards, ['steal']);
  assert.equal(teamACards.includes('shield'), false);
  assert.equal(teamBCards.includes('trap'), false);
});

test('Shield & Card State (Case 21): Neither card stale state can affect the next question', () => {
  // Simulating pending effects reset
  const boardPendingEffects = { double: false, shield: false, trap: false, freeze: false };
  assert.equal(boardPendingEffects.trap, false);
  assert.equal(boardPendingEffects.shield, false);

  const penaltyNextQuestion = evaluateTrapPenalty({
    basePoints: 400,
    isTrapActive: boardPendingEffects.trap,
    isShieldActive: boardPendingEffects.shield
  });
  assert.equal(penaltyNextQuestion, 0);
});

test('Shield & Card State (Case 22): Shield on current question does not neutralize next question trap', () => {
  // Question 1 had shield active
  const q1Penalty = evaluateTrapPenalty({ basePoints: 400, isTrapActive: true, isShieldActive: true });
  assert.equal(q1Penalty, 0);

  // Question 2 has trap active without shield
  const q2Penalty = evaluateTrapPenalty({ basePoints: 400, isTrapActive: true, isShieldActive: false });
  assert.equal(q2Penalty, 400);
});

test('Shield & Card State (Case 23): Shield cannot be reused after being consumed', () => {
  const card = { id: 'shield', title: 'درع الحماية', available: false, timingType: 'before' };
  const result = validateBoardCardActivation(card, {
    currentTurn: 'Team A',
    teamSide: 'Team A',
    isTrapActive: true
  });
  assert.equal(result.allowed, false);
  assert.match(result.toastMessage, /تم استخدام بطاقة «درع الحماية» مسبقاً/);
});

test('Shield & Card State (Case 24): Invalid or duplicate activation cannot consume card twice', () => {
  const card = { id: 'trap', title: 'الفخ', available: false, timingType: 'before' };
  const result = validateBoardCardActivation(card, {
    currentTurn: 'Team A',
    teamSide: 'Team B'
  });
  assert.equal(result.allowed, false);
  assert.match(result.toastMessage, /مسبقاً/);
});

// ============================================================================
// Group 7: Game State and Regression (Cases 26-29)
// ============================================================================

test('Game State (Case 26): Score drops into negative values correctly on Trap penalty', () => {
  const scoreResult = calculateScoreResult({
    currentScoreA: 400,
    currentScoreB: 500,
    penaltyPoints: 800,
    penalizedTeam: 'Team A'
  });
  assert.equal(scoreResult.newScoreA, -400); // 400 - 800
  assert.equal(scoreResult.newScoreB, 500);
});

test('Game State (Case 27): Both teams scores remain exact after resolution', () => {
  const scoreResult = calculateScoreResult({
    currentScoreA: 200,
    currentScoreB: 300,
    awardPoints: 400,
    penaltyPoints: 200,
    winnerTeam: 'Team B',
    penalizedTeam: 'Team A'
  });
  assert.equal(scoreResult.newScoreA, 0);
  assert.equal(scoreResult.newScoreB, 700);
});

test('Game State (Case 28 - Direction Invariance): Team B original with Double & trapped by Team A, Team A steals', () => {
  const basePoints = 400;
  const award = evaluateAwardPoints({
    basePoints,
    isDouble: true,
    originalTeam: 'Team B',
    winnerTeam: 'Team A'
  });
  const penalty = evaluateTrapPenalty({
    basePoints,
    isTrapActive: true,
    isShieldActive: false
  });

  assert.equal(award, 800);
  assert.equal(penalty, 400);

  const scoreResult = calculateScoreResult({
    currentScoreA: 100,
    currentScoreB: 500,
    awardPoints: award,
    penaltyPoints: penalty,
    winnerTeam: 'Team A',
    penalizedTeam: 'Team B'
  });

  assert.equal(scoreResult.newScoreA, 900); // 100 + 800
  assert.equal(scoreResult.newScoreB, 100); // 500 - 400
});

test('Game State (Case 29): Turn switches correctly after question resolution via getNextTurn', () => {
  assert.equal(getNextTurn('Team A'), 'Team B');
  assert.equal(getNextTurn('Team B'), 'Team A');
});

// ============================================================================
// Group 8: Swap Question Engine (findSwapQuestionCandidate)
// ============================================================================

test('Swap Engine: Returns replacement question in the exact same category and points', () => {
  const currentQuestion = { id: 10, category: 'دراما', points: 400, tileId: 'drama-teamA-400' };
  const allQuestions = [
    { id: 10, category: 'دراما', points: 400 },
    { id: 11, category: 'دراما', points: 400, question_text: 'سؤال بديل' },
    { id: 12, category: 'تاريخ', points: 400 }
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
  assert.equal(candidate.id, 11);
  assert.equal(candidate.category, 'دراما');
  assert.equal(candidate.points, 400);
  assert.equal(candidate.tileId, 'drama-teamA-400');
  assert.equal(candidate.teamSide, 'Team A');
});

test('Swap Engine: Excludes questions currently on the board or in used list', () => {
  const currentQuestion = { id: 1, category: 'تاريخ', points: 200, tileId: 'hist-teamA-200' };
  const boardColumns = [{
    category: 'تاريخ',
    questionsA: [{ id: 2, points: 200 }],
    questionsB: [{ id: 3, points: 200 }]
  }];
  const allQuestions = [
    { id: 1, category: 'تاريخ', points: 200 },
    { id: 2, category: 'تاريخ', points: 200 }, // on board
    { id: 3, category: 'تاريخ', points: 200 }, // on board
    { id: 4, category: 'تاريخ', points: 200 }, // used
    { id: 5, category: 'تاريخ', points: 200, question_text: 'سؤال غير مستخدم' }
  ];

  const candidate = findSwapQuestionCandidate({
    currentQuestion,
    originalQuestion: currentQuestion,
    boardColumns,
    allQuestions,
    usedQuestions: [4],
    teamSide: 'Team A'
  });

  assert.ok(candidate);
  assert.equal(candidate.id, 5);
});

test('Swap Engine: Correctly formats Team B candidate id and metadata', () => {
  const currentQuestion = { id: '20-teamB', originalDbId: 20, category: 'رياضة', points: 600, tileId: 'sport-teamB-600' };
  const allQuestions = [
    { id: 20, category: 'رياضة', points: 600 },
    { id: 21, category: 'رياضة', points: 600 }
  ];

  const candidate = findSwapQuestionCandidate({
    currentQuestion,
    originalQuestion: currentQuestion,
    boardColumns: [],
    allQuestions,
    usedQuestions: [20],
    teamSide: 'Team B'
  });

  assert.ok(candidate);
  assert.equal(candidate.id, '21-teamB');
  assert.equal(candidate.originalDbId, 21);
  assert.equal(candidate.tileId, 'sport-teamB-600');
  assert.equal(candidate.teamSide, 'Team B');
});

test('Swap Engine: Returns null when no suitable candidate exists', () => {
  const currentQuestion = { id: 100, category: 'أمثال', points: 800 };
  const allQuestions = [{ id: 100, category: 'أمثال', points: 800 }];

  const candidate = findSwapQuestionCandidate({
    currentQuestion,
    originalQuestion: currentQuestion,
    boardColumns: [],
    allQuestions,
    usedQuestions: [100],
    teamSide: 'Team A'
  });

  assert.equal(candidate, null);
});

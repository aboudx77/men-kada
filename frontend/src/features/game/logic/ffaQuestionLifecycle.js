/**
 * ffaQuestionLifecycle.js
 * Pure domain state machine and lifecycle logic for Free-for-All (FFA) question flow:
 * - Primary player 30s attempt
 * - Intercept steal (السرقة الخاطفة - 10s attempt, card consumption, trap liability transfer)
 * - Normal steal (السرقة العادية - 10s sequential attempts across eligible players)
 * - Tactical modifiers: Double (x2), Trap (-1x base, non-doubled), Shield (neutralizes trap), Freeze (blocks all steals)
 * - Idempotent, immutable state transitions free of UI, timer, or external dependencies.
 */

import {
  evaluateAwardPoints,
  calculateFfaScoreResult
} from './gameRules.js';

export const FFA_QUESTION_PHASES = Object.freeze({
  PRIMARY_THINKING: 'PRIMARY_THINKING',
  INTERCEPT_THINKING: 'INTERCEPT_THINKING',
  NORMAL_STEAL: 'NORMAL_STEAL',
  RESOLVED: 'RESOLVED'
});

export const FFA_TIMERS = Object.freeze({
  PRIMARY_DURATION: 30,
  STEAL_DURATION: 10
});

export const FFA_RESOLUTION_REASONS = Object.freeze({
  PRIMARY_CORRECT: 'PRIMARY_CORRECT',
  INTERCEPT_CORRECT: 'INTERCEPT_CORRECT',
  NORMAL_STEAL_CORRECT: 'NORMAL_STEAL_CORRECT',
  EXHAUSTED: 'EXHAUSTED',
  FROZEN_NO_STEAL: 'FROZEN_NO_STEAL'
});

/**
 * Creates an immutable initial state object for an FFA question.
 *
 * @param {Object} params
 * @param {string|number} [params.questionId]
 * @param {number} [params.basePoints=200]
 * @param {string} params.primaryPlayerId
 * @param {Array<Object|string>} [params.players=[]] - Array of player objects or ID strings
 * @param {boolean} [params.isDouble=false]
 * @param {boolean} [params.isShieldActive=false]
 * @param {boolean} [params.isTrapActive=false]
 * @param {string|null} [params.trapTargetPlayerId=null]
 * @param {string|null} [params.trapPlacerPlayerId=null]
 * @param {boolean} [params.isFreezeActive=false]
 * @param {number} [params.initialDuration=30]
 * @returns {Readonly<Object>} Immutable initial question state
 */
export function createFfaQuestionState({
  questionId = null,
  basePoints = 200,
  primaryPlayerId = null,
  players = [],
  isDouble = false,
  isShieldActive = false,
  isTrapActive = false,
  trapTargetPlayerId = null,
  trapPlacerPlayerId = null,
  isFreezeActive = false,
  initialDuration = FFA_TIMERS.PRIMARY_DURATION
} = {}) {
  const playerOrder = Array.isArray(players)
    ? players.map(p => (p && typeof p === 'object' ? p.id : p)).filter(Boolean)
    : [];

  const resolvedPrimaryId = primaryPlayerId || playerOrder[0] || null;

  // Shield neutralizes trap prior to opening question.
  // Trap target must be explicitly provided; never infer from primary or current turn.
  const effectiveTrapActive = Boolean(isTrapActive && !isShieldActive && trapTargetPlayerId);
  const resolvedTrapTarget = effectiveTrapActive
    ? (trapTargetPlayerId || null)
    : null;

  const validBasePoints = (typeof basePoints === 'number' && Number.isFinite(basePoints) && basePoints > 0)
    ? basePoints
    : 200;

  const validDuration = (typeof initialDuration === 'number' && Number.isFinite(initialDuration) && initialDuration > 0)
    ? initialDuration
    : FFA_TIMERS.PRIMARY_DURATION;

  return Object.freeze({
    questionId: questionId ?? null,
    basePoints: validBasePoints,
    primaryPlayerId: resolvedPrimaryId,
    playerOrder: Object.freeze([...playerOrder]),
    phase: FFA_QUESTION_PHASES.PRIMARY_THINKING,
    currentAttemptPlayerId: resolvedPrimaryId,
    attemptedPlayerIds: Object.freeze([]),

    // Tactical card modifiers
    isDouble: Boolean(isDouble),
    isShieldActive: Boolean(isShieldActive),
    isTrapActive: effectiveTrapActive,
    trapTargetPlayerId: resolvedTrapTarget,
    trapPlacerPlayerId: isTrapActive ? (trapPlacerPlayerId || null) : null,
    isFreezeActive: Boolean(isFreezeActive),

    // Trap liability: player at risk of trap deduction if they answer wrong
    trapLiablePlayerId: effectiveTrapActive ? resolvedTrapTarget : null,

    // Trap penalty holder: set if and only if liable player submits an incorrect answer
    penalizedPlayerId: null,

    // Intercept tracking
    interceptUsed: false,
    thiefPlayerId: null,

    timeLimitSeconds: validDuration,
    resolved: false,
    resolution: null
  });
}

/**
 * Finds the next eligible player in cyclic player order who has not yet attempted.
 *
 * @param {string[]} [playerOrder=[]]
 * @param {string[]} [attemptedPlayerIds=[]]
 * @param {string|null} [fromPlayerId=null]
 * @returns {string|null} Next player ID or null if none remain
 */
export function getNextEligiblePlayer(playerOrder = [], attemptedPlayerIds = [], fromPlayerId = null) {
  if (!Array.isArray(playerOrder) || playerOrder.length === 0) return null;
  const attemptedSet = new Set(attemptedPlayerIds || []);

  let fromIndex = playerOrder.indexOf(fromPlayerId);
  if (fromIndex === -1) fromIndex = 0;

  for (let i = 1; i <= playerOrder.length; i++) {
    const candidateIndex = (fromIndex + i) % playerOrder.length;
    const candidateId = playerOrder[candidateIndex];
    if (!attemptedSet.has(candidateId)) {
      return candidateId;
    }
  }
  return null;
}

/**
 * Validates whether an Intercept Steal (السرقة الخاطفة) can be triggered.
 *
 * @param {Object} state - Current question state
 * @param {Object} params
 * @param {string} params.thiefPlayerId
 * @param {boolean} [params.hasStealCard=false]
 * @returns {{ allowed: boolean, reason?: string }}
 */
export function canTriggerFfaInterceptSteal(state, { thiefPlayerId, hasStealCard = false } = {}) {
  if (!state || state.resolved || state.phase !== FFA_QUESTION_PHASES.PRIMARY_THINKING || state.show_answer) {
    return { allowed: false, reason: 'INVALID_PHASE' };
  }
  if (state.isFreezeActive) {
    return { allowed: false, reason: 'FROZEN' };
  }
  if (state.interceptUsed) {
    return { allowed: false, reason: 'ALREADY_INTERCEPTED' };
  }
  if (!thiefPlayerId || thiefPlayerId === state.primaryPlayerId) {
    return { allowed: false, reason: 'PRIMARY_CANNOT_STEAL' };
  }
  if (Array.isArray(state.playerOrder) && state.playerOrder.length > 0 && !state.playerOrder.includes(thiefPlayerId)) {
    return { allowed: false, reason: 'NOT_PARTICIPATING_PLAYER' };
  }
  if (!hasStealCard) {
    return { allowed: false, reason: 'NO_STEAL_CARD' };
  }
  return { allowed: true };
}

/**
 * Executes an Intercept Steal on the question during PRIMARY_THINKING.
 * Transfers answering attempt and trap liability to the intercepting thief.
 * If rejected (e.g. freeze or invalid state), returns the state unmodified.
 *
 * @param {Object} state
 * @param {Object} params
 * @param {string} params.thiefPlayerId
 * @param {boolean} [params.hasStealCard=false]
 * @returns {Readonly<Object>} Next question state
 */
export function triggerFfaInterceptSteal(state, { thiefPlayerId, hasStealCard = false } = {}) {
  const check = canTriggerFfaInterceptSteal(state, { thiefPlayerId, hasStealCard });
  if (!check.allowed) {
    return state; // Invariant: rejected event leaves state untouched, card not consumed
  }

  return Object.freeze({
    ...state,
    phase: FFA_QUESTION_PHASES.INTERCEPT_THINKING,
    currentAttemptPlayerId: thiefPlayerId,
    thiefPlayerId,
    interceptUsed: true,
    timeLimitSeconds: FFA_TIMERS.STEAL_DURATION,
    // Risk of trap penalty transfers to the intercepting thief
    trapLiablePlayerId: state.isTrapActive ? thiefPlayerId : null
  });
}

/**
 * Handles answer submission by the currently attempting player.
 *
 * @param {Object} state - Current question state
 * @param {Object} params
 * @param {string} params.playerId - Submitting player ID
 * @param {boolean} params.isCorrect - Answer outcome
 * @returns {Readonly<Object>} Next question state
 */
export function submitFfaAnswer(state, { playerId, isCorrect } = {}) {
  // Idempotency: Reject already resolved state or missing state
  if (!state || state.resolved || state.phase === FFA_QUESTION_PHASES.RESOLVED) {
    return state;
  }

  // Reject submission if not the designated attempting player
  if (!playerId || playerId !== state.currentAttemptPlayerId) {
    return state;
  }

  const {
    basePoints,
    isDouble,
    phase,
    primaryPlayerId,
    playerOrder,
    attemptedPlayerIds,
    isTrapActive,
    trapLiablePlayerId,
    isFreezeActive
  } = state;

  const currentAttempted = new Set(attemptedPlayerIds);
  currentAttempted.add(playerId);

  // ==========================================
  // CASE 1: CORRECT ANSWER
  // ==========================================
  if (isCorrect) {
    const award = evaluateAwardPoints({
      basePoints,
      isDouble,
      winnerTeam: playerId
    });

    // Trap rule:
    // If any player other than the selected Trap target answers correctly, apply base penalty to selected target.
    // If the selected target answers correctly, cancel the Trap and apply no penalty.
    const activePenalizedId = state.penalizedPlayerId || null;
    let resolvedPenalizedId = activePenalizedId;
    let penalty = activePenalizedId ? basePoints : 0;

    const trapTarget = state.trapTargetPlayerId;
    if (state.isTrapActive && !state.isShieldActive && trapTarget) {
      if (playerId === trapTarget || playerId === state.trapLiablePlayerId) {
        // Trapped player answered correctly (or interceptor defused): trap canceled, 0 penalty
        resolvedPenalizedId = null;
        penalty = 0;
      } else if (!resolvedPenalizedId) {
        // Opponent/another player answered correctly: trap target receives 1x base penalty
        resolvedPenalizedId = trapTarget;
        penalty = basePoints;
      }
    }

    let reason = FFA_RESOLUTION_REASONS.NORMAL_STEAL_CORRECT;
    if (phase === FFA_QUESTION_PHASES.PRIMARY_THINKING) {
      reason = FFA_RESOLUTION_REASONS.PRIMARY_CORRECT;
    } else if (phase === FFA_QUESTION_PHASES.INTERCEPT_THINKING) {
      reason = FFA_RESOLUTION_REASONS.INTERCEPT_CORRECT;
    }

    return Object.freeze({
      ...state,
      phase: FFA_QUESTION_PHASES.RESOLVED,
      currentAttemptPlayerId: null,
      attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
      resolved: true,
      resolution: Object.freeze({
        winnerPlayerId: playerId,
        penalizedPlayerId: resolvedPenalizedId,
        awardPoints: award,
        penaltyPoints: penalty,
        reason
      })
    });
  }

  // ==========================================
  // CASE 2: WRONG ANSWER
  // ==========================================
  // If the wrong answering player holds trap liability, trap penalty is applied (1x base, non-doubled)
  let newPenalizedId = state.penalizedPlayerId || null;
  if (isTrapActive && trapLiablePlayerId && playerId === trapLiablePlayerId) {
    newPenalizedId = playerId;
  }

  // Sub-case 2.1: Failed during PRIMARY_THINKING
  if (phase === FFA_QUESTION_PHASES.PRIMARY_THINKING) {
    // If freeze is active, freeze prevents both intercept and normal steal
    if (isFreezeActive) {
      return Object.freeze({
        ...state,
        phase: FFA_QUESTION_PHASES.RESOLVED,
        currentAttemptPlayerId: null,
        attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
        penalizedPlayerId: newPenalizedId,
        resolved: true,
        resolution: Object.freeze({
          winnerPlayerId: null,
          penalizedPlayerId: newPenalizedId,
          awardPoints: 0,
          penaltyPoints: newPenalizedId ? basePoints : 0,
          reason: FFA_RESOLUTION_REASONS.FROZEN_NO_STEAL
        })
      });
    }

    // Begin normal sequential steal
    const nextPlayer = getNextEligiblePlayer(playerOrder, Array.from(currentAttempted), primaryPlayerId);
    if (!nextPlayer) {
      return Object.freeze({
        ...state,
        phase: FFA_QUESTION_PHASES.RESOLVED,
        currentAttemptPlayerId: null,
        attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
        penalizedPlayerId: newPenalizedId,
        resolved: true,
        resolution: Object.freeze({
          winnerPlayerId: null,
          penalizedPlayerId: newPenalizedId,
          awardPoints: 0,
          penaltyPoints: newPenalizedId ? basePoints : 0,
          reason: FFA_RESOLUTION_REASONS.EXHAUSTED
        })
      });
    }

    return Object.freeze({
      ...state,
      phase: FFA_QUESTION_PHASES.NORMAL_STEAL,
      currentAttemptPlayerId: nextPlayer,
      attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
      penalizedPlayerId: newPenalizedId,
      timeLimitSeconds: FFA_TIMERS.STEAL_DURATION
    });
  }

  // Sub-case 2.2: Failed during INTERCEPT_THINKING
  if (phase === FFA_QUESTION_PHASES.INTERCEPT_THINKING) {
    // Both primary player and the failed interceptor are excluded from further attempts
    currentAttempted.add(primaryPlayerId);
    currentAttempted.add(playerId);

    const nextPlayer = getNextEligiblePlayer(playerOrder, Array.from(currentAttempted), primaryPlayerId);
    if (!nextPlayer) {
      return Object.freeze({
        ...state,
        phase: FFA_QUESTION_PHASES.RESOLVED,
        currentAttemptPlayerId: null,
        attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
        penalizedPlayerId: newPenalizedId,
        resolved: true,
        resolution: Object.freeze({
          winnerPlayerId: null,
          penalizedPlayerId: newPenalizedId,
          awardPoints: 0,
          penaltyPoints: newPenalizedId ? basePoints : 0,
          reason: FFA_RESOLUTION_REASONS.EXHAUSTED
        })
      });
    }

    return Object.freeze({
      ...state,
      phase: FFA_QUESTION_PHASES.NORMAL_STEAL,
      currentAttemptPlayerId: nextPlayer,
      attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
      penalizedPlayerId: newPenalizedId,
      timeLimitSeconds: FFA_TIMERS.STEAL_DURATION
    });
  }

  // Sub-case 2.3: Failed during NORMAL_STEAL
  if (phase === FFA_QUESTION_PHASES.NORMAL_STEAL) {
    const nextPlayer = getNextEligiblePlayer(playerOrder, Array.from(currentAttempted), playerId);
    if (!nextPlayer) {
      return Object.freeze({
        ...state,
        phase: FFA_QUESTION_PHASES.RESOLVED,
        currentAttemptPlayerId: null,
        attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
        penalizedPlayerId: newPenalizedId,
        resolved: true,
        resolution: Object.freeze({
          winnerPlayerId: null,
          penalizedPlayerId: newPenalizedId,
          awardPoints: 0,
          penaltyPoints: newPenalizedId ? basePoints : 0,
          reason: FFA_RESOLUTION_REASONS.EXHAUSTED
        })
      });
    }

    return Object.freeze({
      ...state,
      currentAttemptPlayerId: nextPlayer,
      attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
      penalizedPlayerId: newPenalizedId,
      timeLimitSeconds: FFA_TIMERS.STEAL_DURATION
    });
  }

  return state;
}

/**
 * Handles expiration of timer for the currently attempting player.
 * Rule: Timeout alone does NOT trigger trap penalty.
 *
 * @param {Object} state - Current question state
 * @returns {Readonly<Object>} Next question state
 */
export function handleFfaTimeout(state) {
  if (!state || state.resolved || state.phase === FFA_QUESTION_PHASES.RESOLVED) {
    return state;
  }

  const {
    basePoints,
    phase,
    primaryPlayerId,
    playerOrder,
    currentAttemptPlayerId,
    attemptedPlayerIds,
    isFreezeActive,
    penalizedPlayerId
  } = state;

  const currentAttempted = new Set(attemptedPlayerIds);
  if (currentAttemptPlayerId) {
    currentAttempted.add(currentAttemptPlayerId);
  }

  // Sub-case 1: Timeout during PRIMARY_THINKING
  if (phase === FFA_QUESTION_PHASES.PRIMARY_THINKING) {
    if (isFreezeActive) {
      return Object.freeze({
        ...state,
        phase: FFA_QUESTION_PHASES.RESOLVED,
        currentAttemptPlayerId: null,
        attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
        resolved: true,
        resolution: Object.freeze({
          winnerPlayerId: null,
          penalizedPlayerId: penalizedPlayerId || null,
          awardPoints: 0,
          penaltyPoints: penalizedPlayerId ? basePoints : 0,
          reason: FFA_RESOLUTION_REASONS.FROZEN_NO_STEAL
        })
      });
    }

    const nextPlayer = getNextEligiblePlayer(playerOrder, Array.from(currentAttempted), primaryPlayerId);
    if (!nextPlayer) {
      return Object.freeze({
        ...state,
        phase: FFA_QUESTION_PHASES.RESOLVED,
        currentAttemptPlayerId: null,
        attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
        resolved: true,
        resolution: Object.freeze({
          winnerPlayerId: null,
          penalizedPlayerId: penalizedPlayerId || null,
          awardPoints: 0,
          penaltyPoints: penalizedPlayerId ? basePoints : 0,
          reason: FFA_RESOLUTION_REASONS.EXHAUSTED
        })
      });
    }

    return Object.freeze({
      ...state,
      phase: FFA_QUESTION_PHASES.NORMAL_STEAL,
      currentAttemptPlayerId: nextPlayer,
      attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
      timeLimitSeconds: FFA_TIMERS.STEAL_DURATION
    });
  }

  // Sub-case 2: Timeout during INTERCEPT_THINKING
  if (phase === FFA_QUESTION_PHASES.INTERCEPT_THINKING) {
    currentAttempted.add(primaryPlayerId);

    const nextPlayer = getNextEligiblePlayer(playerOrder, Array.from(currentAttempted), primaryPlayerId);
    if (!nextPlayer) {
      return Object.freeze({
        ...state,
        phase: FFA_QUESTION_PHASES.RESOLVED,
        currentAttemptPlayerId: null,
        attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
        resolved: true,
        resolution: Object.freeze({
          winnerPlayerId: null,
          penalizedPlayerId: penalizedPlayerId || null,
          awardPoints: 0,
          penaltyPoints: penalizedPlayerId ? basePoints : 0,
          reason: FFA_RESOLUTION_REASONS.EXHAUSTED
        })
      });
    }

    return Object.freeze({
      ...state,
      phase: FFA_QUESTION_PHASES.NORMAL_STEAL,
      currentAttemptPlayerId: nextPlayer,
      attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
      timeLimitSeconds: FFA_TIMERS.STEAL_DURATION
    });
  }

  // Sub-case 3: Timeout during NORMAL_STEAL
  if (phase === FFA_QUESTION_PHASES.NORMAL_STEAL) {
    const nextPlayer = getNextEligiblePlayer(playerOrder, Array.from(currentAttempted), currentAttemptPlayerId);
    if (!nextPlayer) {
      return Object.freeze({
        ...state,
        phase: FFA_QUESTION_PHASES.RESOLVED,
        currentAttemptPlayerId: null,
        attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
        resolved: true,
        resolution: Object.freeze({
          winnerPlayerId: null,
          penalizedPlayerId: penalizedPlayerId || null,
          awardPoints: 0,
          penaltyPoints: penalizedPlayerId ? basePoints : 0,
          reason: FFA_RESOLUTION_REASONS.EXHAUSTED
        })
      });
    }

    return Object.freeze({
      ...state,
      currentAttemptPlayerId: nextPlayer,
      attemptedPlayerIds: Object.freeze(Array.from(currentAttempted)),
      timeLimitSeconds: FFA_TIMERS.STEAL_DURATION
    });
  }

  return state;
}

/**
 * Manually or programmatically forces resolution of an active question.
 * Idempotent: If already resolved, returns state unmodified.
 *
 * @param {Object} state
 * @param {Object} [params]
 * @param {string} [params.reason='MANUAL']
 * @returns {Readonly<Object>} Resolved state
 */
export function resolveFfaQuestion(state, { reason = 'MANUAL' } = {}) {
  if (!state || state.resolved || state.phase === FFA_QUESTION_PHASES.RESOLVED) {
    return state;
  }

  const basePoints = state.basePoints || 200;
  const penalized = state.penalizedPlayerId || null;

  return Object.freeze({
    ...state,
    phase: FFA_QUESTION_PHASES.RESOLVED,
    currentAttemptPlayerId: null,
    resolved: true,
    resolution: Object.freeze({
      winnerPlayerId: null,
      penalizedPlayerId: penalized,
      awardPoints: 0,
      penaltyPoints: penalized ? basePoints : 0,
      reason
    })
  });
}

/**
 * Validates pre-question card activation in FFA (Double, Freeze, Trap, Shield).
 *
 * @param {Object} params
 * @param {string} params.cardId
 * @param {string} params.playerId
 * @param {string} params.primaryPlayerId
 * @param {string|null} [params.targetPlayerId=null]
 * @param {boolean} [params.isTrapActive=false]
 * @param {string[]} [params.availableCards=[]]
 * @returns {{ allowed: boolean, reason?: string, cardType?: string, targetPlayerId?: string }}
 */
export function validateFfaPreQuestionCard({
  cardId,
  playerId,
  primaryPlayerId,
  targetPlayerId = null,
  isTrapActive = false,
  availableCards = []
} = {}) {
  if (!['double', 'shield', 'trap', 'freeze'].includes(cardId)) {
    return { allowed: false, reason: 'INVALID_PRE_CARD' };
  }

  if (Array.isArray(availableCards) && !availableCards.includes(cardId)) {
    return { allowed: false, reason: 'CARD_NOT_AVAILABLE' };
  }

  if (cardId === 'double' || cardId === 'freeze') {
    if (playerId !== primaryPlayerId) {
      return { allowed: false, reason: 'PRIMARY_ONLY' };
    }
    return { allowed: true, cardType: cardId };
  }

  if (cardId === 'trap') {
    if (playerId === primaryPlayerId) {
      return { allowed: false, reason: 'OPPONENT_ONLY' };
    }
    if (!targetPlayerId) {
      return { allowed: false, reason: 'TARGET_REQUIRED' };
    }
    if (targetPlayerId === playerId) {
      return { allowed: false, reason: 'CANNOT_TRAP_SELF' };
    }
    return { allowed: true, cardType: 'trap', targetPlayerId };
  }

  if (cardId === 'shield') {
    if (!isTrapActive) {
      return { allowed: false, reason: 'NO_ACTIVE_TRAP' };
    }
    if (targetPlayerId && playerId !== targetPlayerId) {
      return { allowed: false, reason: 'NOT_TRAP_TARGET' };
    }
    return { allowed: true, cardType: 'shield' };
  }

  return { allowed: false, reason: 'UNKNOWN_VALIDATION' };
}

/**
 * Applies the outcome of an FFA question resolution to players' scores.
 * Bridges FFA question lifecycle resolution to Phase 1 calculateFfaScoreResult.
 *
 * @param {Array<Object>} players - List of player objects ({ id, score, ... })
 * @param {Object} questionState - Resolved question state
 * @returns {Array<Object>} Fresh array of players with updated scores
 */
export function applyFfaQuestionResolution(players = [], questionState = null) {
  if (!Array.isArray(players) || !questionState || !questionState.resolution) {
    return players;
  }

  const { resolution } = questionState;

  return calculateFfaScoreResult({
    players,
    winnerPlayerId: resolution.winnerPlayerId,
    penalizedPlayerId: resolution.penalizedPlayerId,
    awardPoints: resolution.awardPoints,
    penaltyPoints: resolution.penaltyPoints
  });
}

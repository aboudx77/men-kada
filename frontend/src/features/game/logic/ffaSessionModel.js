/**
 * ffaSessionModel.js
 * Pure domain model, state transitions, serialization, and recovery for Free-for-All (FFA) sessions:
 * - Session creation, player inventory, and turn sequence
 * - Active question state lifecycle integration with timing/deadline persistence
 * - Timer recovery from deadline without silent full resets
 * - Idempotent score commitment (prevents duplicate awards or penalties on reload/retry)
 * - Safe card consumption (only upon successful activation, rejecting double consumption)
 * - Backward compatibility with legacy Two-Team sessions
 */

import {
  createFfaQuestionState,
  canTriggerFfaInterceptSteal,
  triggerFfaInterceptSteal,
  submitFfaAnswer,
  handleFfaTimeout,
  validateFfaPreQuestionCard,
  applyFfaQuestionResolution,
  FFA_TIMERS,
  FFA_QUESTION_PHASES
} from './ffaQuestionLifecycle.js';

import {
  getNextPlayerTurn
} from './gameRules.js';

export const DEFAULT_FFA_CARDS = Object.freeze(['double', 'shield', 'trap', 'swap', 'ai', 'expert', 'steal', 'freeze']);

/**
 * Checks whether a given session represents an FFA session.
 *
 * @param {Object} [session]
 * @returns {boolean}
 */
export function isFfaSession(session) {
  return Boolean(session && session.game_mode === 'ffa');
}

/**
 * Generates an in-memory local FFA session object.
 *
 * @param {Object} params
 * @param {Array<Object>} [params.players=[]]
 * @param {string[]} [params.selectedCategories=[]]
 * @param {number} [params.roundId=1]
 * @param {string} [params.gameName='سهرة التحدي الفردي']
 * @returns {Object} Clean FFA session object
 */
export function createLocalFfaSession({
  players = [],
  selectedCategories = [],
  roundId = 1,
  gameName = 'سهرة التحدي الفردي',
  firstPlayerSelectionMethod = 'order',
  starterPlayerId = null
} = {}) {
  const normalizedPlayers = (Array.isArray(players) && players.length > 0)
    ? players.map((p, idx) => {
      const cards = Array.isArray(p?.cards) ? [...p.cards] : ['double', 'shield', 'steal'];
      const initialCards = Array.isArray(p?.initial_cards) ? [...p.initial_cards] : [...cards];
      return {
        id: String(p?.id || `player_${idx + 1}`),
        name: String(p?.name || `لاعب ${idx + 1}`),
        score: (typeof p?.score === 'number' && Number.isFinite(p.score)) ? p.score : 0,
        cards,
        initial_cards: initialCards,
        color: p?.color || (idx === 0 ? '#ef4444' : idx === 1 ? '#f59e0b' : idx === 2 ? '#10b981' : '#3b82f6')
      };
    })
    : [
      { id: 'player_1', name: 'لاعب 1', score: 0, cards: ['double', 'shield', 'steal'], initial_cards: ['double', 'shield', 'steal'], color: '#ef4444' },
      { id: 'player_2', name: 'لاعب 2', score: 0, cards: ['double', 'trap', 'expert'], initial_cards: ['double', 'trap', 'expert'], color: '#f59e0b' },
      { id: 'player_3', name: 'لاعب 3', score: 0, cards: ['swap', 'ai', 'double'], initial_cards: ['swap', 'ai', 'double'], color: '#10b981' }
    ];

  const playerOrder = normalizedPlayers.map(p => p.id);
  const resolvedStarterId = (starterPlayerId && playerOrder.includes(starterPlayerId))
    ? starterPlayerId
    : (playerOrder[0] || null);

  return {
    id: 'local-' + Date.now(),
    game_mode: 'ffa',
    round_id: roundId,
    game_name: gameName,
    status: 'active',
    selected_categories: [...selectedCategories],
    players: normalizedPlayers,
    player_order: playerOrder,
    first_player_selection_method: firstPlayerSelectionMethod,
    starter_player_id: resolvedStarterId,
    current_turn: resolvedStarterId,
    used_questions: [],
    used_tiles: [],
    committed_question_resolutions: [],
    pending_card_effects: {
      double: false,
      double_activator_id: null,
      shield: false,
      shield_activator_id: null,
      trap: false,
      trap_target_id: null,
      trap_placer_id: null,
      freeze: false,
      freeze_activator_id: null
    },
    active_question: null
  };
}

/**
 * Separately marks a tile as used on the board without committing question results or altering scores.
 *
 * @param {Object} session
 * @param {string} tileId
 * @returns {Object} Updated session
 */
export function markFfaTileUsed(session, tileId) {
  if (!isFfaSession(session) || !tileId) {
    return session;
  }
  const usedTiles = Array.isArray(session.used_tiles) ? [...session.used_tiles] : [];
  if (!usedTiles.includes(tileId)) {
    usedTiles.push(tileId);
  }
  return {
    ...session,
    used_tiles: usedTiles
  };
}

/**
 * Checks if a board tile has already been used in this FFA session.
 *
 * @param {Object} session
 * @param {string} tileId
 * @returns {boolean}
 */
export function isFfaTileUsed(session, tileId) {
  if (!isFfaSession(session) || !tileId) return false;
  return Array.isArray(session.used_tiles) && session.used_tiles.includes(tileId);
}

/**
 * Checks if a question resolution has already been committed to player scores.
 *
 * @param {Object} session
 * @param {string} resolutionKey
 * @returns {boolean}
 */
export function isFfaQuestionCommitted(session, resolutionKey) {
  if (!isFfaSession(session) || !resolutionKey) return false;
  return Array.isArray(session.committed_question_resolutions) &&
    session.committed_question_resolutions.includes(resolutionKey);
}

/**
 * Activates a card in an FFA session.
 * - Pre-question cards (double, shield, trap, freeze) require no active question.
 * - In-question cards (steal / intercept, swap, ai, expert) require an active question.
 * Rule: Card is deducted from player's inventory IF AND ONLY IF activation succeeds.
 * Rejected activation leaves inventory and effects completely untouched.
 *
 * @param {Object} session
 * @param {Object} params
 * @param {string} params.cardId
 * @param {string} params.playerId
 * @param {string|null} [params.targetPlayerId=null]
 * @param {Object|null} [params.replacementQuestion=null]
 * @param {number} [params.currentTime=Date.now()]
 * @returns {{ success: boolean, session: Object, reason?: string }}
 */
export function activateFfaSessionCard(session, {
  cardId,
  playerId,
  targetPlayerId = null,
  replacementQuestion = null,
  currentTime = Date.now()
} = {}) {
  if (!isFfaSession(session)) {
    return { success: false, session, reason: 'NOT_FFA_SESSION' };
  }

  const players = session.players || [];
  const playerIndex = players.findIndex(p => p && p.id === playerId);
  if (playerIndex === -1) {
    return { success: false, session, reason: 'PLAYER_NOT_FOUND' };
  }

  const player = players[playerIndex];
  const playerCards = Array.isArray(player.cards) ? [...player.cards] : [];

  if (!playerCards.includes(cardId)) {
    return { success: false, session, reason: 'CARD_NOT_IN_INVENTORY' };
  }

  // =========================================================================
  // CASE 1: In-Question Intercept Steal
  // =========================================================================
  if (cardId === 'steal') {
    if (!session.active_question) {
      return { success: false, session, reason: 'NO_ACTIVE_QUESTION' };
    }

    const check = canTriggerFfaInterceptSteal(session.active_question, {
      thiefPlayerId: playerId,
      hasStealCard: true
    });

    if (!check.allowed) {
      return { success: false, session, reason: check.reason };
    }

    // Execution allowed: deduct card exactly once
    const updatedCards = playerCards.filter((c, idx) => idx !== playerCards.indexOf(cardId));
    const updatedPlayers = players.map((p, idx) => idx === playerIndex ? { ...p, cards: updatedCards } : p);

    const nextQuestionState = triggerFfaInterceptSteal(session.active_question, {
      thiefPlayerId: playerId,
      hasStealCard: true
    });

    const activeQuestionWithTiming = Object.freeze({
      ...nextQuestionState,
      timeLimitSeconds: FFA_TIMERS.STEAL_DURATION,
      remainingTimeSeconds: FFA_TIMERS.STEAL_DURATION,
      deadlineTimestamp: currentTime + (FFA_TIMERS.STEAL_DURATION * 1000),
      timerRunning: true,
      timerPaused: false,
      timeExpired: false,
      lastSavedAt: currentTime
    });

    return {
      success: true,
      session: {
        ...session,
        players: updatedPlayers,
        active_question: activeQuestionWithTiming
      }
    };
  }

  // =========================================================================
  // CASE 2: In-Question Lifelines (swap, ai, expert)
  // =========================================================================
  if (cardId === 'swap' || cardId === 'ai' || cardId === 'expert') {
    if (!session.active_question) {
      return { success: false, session, reason: 'NO_ACTIVE_QUESTION' };
    }
    const q = session.active_question;
    if (q.resolved) {
      return { success: false, session, reason: 'QUESTION_ALREADY_RESOLVED' };
    }
    // Lifelines can only be used by the currently attempting player
    if (playerId !== q.currentAttemptPlayerId) {
      return { success: false, session, reason: 'NOT_CURRENT_ATTEMPTING_PLAYER' };
    }
    if (cardId === 'swap' && q.swapUsed) {
      return { success: false, session, reason: 'SWAP_ALREADY_USED' };
    }

    // Deduct card from inventory
    const updatedCards = playerCards.filter((c, idx) => idx !== playerCards.indexOf(cardId));
    const updatedPlayers = players.map((p, idx) => idx === playerIndex ? { ...p, cards: updatedCards } : p);

    let updatedQ;
    if (cardId === 'swap' && replacementQuestion) {
      const originalSnapshot = q.originalQuestion || Object.freeze({
        id: q.id ?? q.questionId,
        questionId: q.questionId ?? q.id,
        originalDbId: q.originalDbId ?? q.id,
        question_text: q.question_text || q.question || '',
        question: q.question || q.question_text || '',
        answer: q.answer || q.approved_answer || '',
        approved_answer: q.approved_answer || q.answer || '',
        category: q.category || '',
        points: (typeof q.basePoints === 'number' && q.basePoints > 0) ? q.basePoints : (q.points || 200),
        tileId: q.tileId || null
      });

      const origQId = q.originalQuestionId || originalSnapshot.id;
      const repQId = replacementQuestion.id ?? replacementQuestion.questionId;
      const repDbId = replacementQuestion.originalDbId ?? repQId;

      updatedQ = Object.freeze({
        ...q,
        ...replacementQuestion,
        id: repQId,
        questionId: repQId,
        originalDbId: repDbId,
        replacementQuestionId: repQId,
        originalQuestionId: origQId,
        originalQuestion: originalSnapshot,
        question_text: replacementQuestion.question_text || replacementQuestion.question || '',
        question: replacementQuestion.question || replacementQuestion.question_text || '',
        answer: replacementQuestion.answer || replacementQuestion.approved_answer || '',
        approved_answer: replacementQuestion.approved_answer || replacementQuestion.answer || '',
        category: replacementQuestion.category || q.category || '',
        points: (typeof q.basePoints === 'number' && q.basePoints > 0) ? q.basePoints : (q.points || replacementQuestion.points || 200),
        basePoints: (typeof q.basePoints === 'number' && q.basePoints > 0) ? q.basePoints : (q.points || replacementQuestion.points || 200),
        tileId: q.tileId,
        resolutionKey: q.resolutionKey,
        lifelineUsed: cardId,
        [`${cardId}Used`]: true,
        timeLimitSeconds: FFA_TIMERS.PRIMARY_DURATION,
        remainingTimeSeconds: FFA_TIMERS.PRIMARY_DURATION,
        deadlineTimestamp: currentTime + (FFA_TIMERS.PRIMARY_DURATION * 1000),
        timerRunning: true,
        timerPaused: false,
        timeExpired: false,
        lastSavedAt: currentTime
      });
    } else {
      updatedQ = Object.freeze({
        ...q,
        lifelineUsed: cardId,
        [`${cardId}Used`]: true,
        lastSavedAt: currentTime
      });
    }

    return {
      success: true,
      session: {
        ...session,
        players: updatedPlayers,
        active_question: updatedQ
      }
    };
  }

  // =========================================================================
  // CASE 3: Pre-Question Cards (double, shield, trap, freeze)
  // =========================================================================
  if (session.active_question) {
    return { success: false, session, reason: 'QUESTION_ALREADY_OPEN' };
  }

  const pending = session.pending_card_effects || {};
  if (cardId === 'trap' && pending.trap) {
    return { success: false, session, reason: 'ALREADY_ACTIVE' };
  }
  const isTrapActive = Boolean(pending.trap && pending.trap_target_id === playerId);

  const validation = validateFfaPreQuestionCard({
    cardId,
    playerId,
    primaryPlayerId: session.current_turn,
    targetPlayerId,
    isTrapActive,
    availableCards: playerCards
  });

  if (!validation.allowed) {
    return { success: false, session, reason: validation.reason };
  }

  // Deduct card from inventory
  const updatedCards = playerCards.filter((c, idx) => idx !== playerCards.indexOf(cardId));
  const updatedPlayers = players.map((p, idx) => idx === playerIndex ? { ...p, cards: updatedCards } : p);

  const updatedPending = { ...pending };

  if (cardId === 'double') {
    updatedPending.double = true;
    updatedPending.double_activator_id = playerId;
  } else if (cardId === 'freeze') {
    updatedPending.freeze = true;
    updatedPending.freeze_activator_id = playerId;
  } else if (cardId === 'trap') {
    updatedPending.trap = true;
    updatedPending.trap_target_id = validation.targetPlayerId || targetPlayerId;
    updatedPending.trap_placer_id = playerId;
  } else if (cardId === 'shield') {
    updatedPending.shield = true;
    updatedPending.shield_activator_id = playerId;
  }

  return {
    success: true,
    session: {
      ...session,
      players: updatedPlayers,
      pending_card_effects: updatedPending
    }
  };
}

/**
 * Checks whether a specific pre-question tactical card is currently pending activation for a player.
 *
 * @param {Object} session
 * @param {string} cardId
 * @param {string} playerId
 * @returns {boolean}
 */
export function isFfaCardPendingForPlayer(session, cardId, playerId) {
  if (!isFfaSession(session) || !session.pending_card_effects || !cardId || !playerId) {
    return false;
  }
  const pending = session.pending_card_effects;
  if (cardId === 'trap') {
    return Boolean(pending.trap && pending.trap_placer_id === playerId);
  }
  if (cardId === 'double') {
    return Boolean(pending.double && (pending.double_activator_id === playerId || (!pending.double_activator_id && playerId === session.current_turn)));
  }
  if (cardId === 'freeze') {
    return Boolean(pending.freeze && (pending.freeze_activator_id === playerId || (!pending.freeze_activator_id && playerId === session.current_turn)));
  }
  if (cardId === 'shield') {
    return Boolean(pending.shield && (
      pending.shield_activator_id === playerId ||
      (!pending.shield_activator_id && (pending.trap_target_id ? playerId === pending.trap_target_id : playerId === session.current_turn))
    ));
  }
  return false;
}

/**
 * Safely cancels a pending pre-question tactical card before the question is opened.
 * Restores the card to the player's inventory and resets the pending flag, activator, and target.
 * Rejects cancellation if a question is already open (phase boundary enforced).
 * Idempotent against repeated rapid clicks: returns success: false if card is not pending.
 *
 * @param {Object} session
 * @param {Object} params
 * @param {string} params.cardId
 * @param {string} params.playerId
 * @returns {{ success: boolean, session: Object, reason?: string }}
 */
export function cancelPendingFfaCard(session, { cardId, playerId } = {}) {
  if (!isFfaSession(session) || !session.pending_card_effects) {
    return { success: false, session, reason: 'NOT_FFA_SESSION' };
  }

  // Once a question is selected or open, cancellation is strictly forbidden
  if (session.active_question) {
    return { success: false, session, reason: 'QUESTION_ALREADY_OPEN' };
  }

  const allowedPreQuestionCards = ['trap', 'double', 'shield', 'freeze'];
  if (!allowedPreQuestionCards.includes(cardId)) {
    return { success: false, session, reason: 'CARD_NOT_CANCELABLE' };
  }

  const pending = session.pending_card_effects;
  const players = session.players || [];
  const playerIndex = players.findIndex(p => p.id === playerId);
  if (playerIndex === -1) {
    return { success: false, session, reason: 'PLAYER_NOT_FOUND' };
  }

  const updatedPending = { ...pending };
  const restoredCards = [...(players[playerIndex].cards || [])];
  let shieldRefundPlayerId = null;

  if (cardId === 'trap') {
    if (!pending.trap || pending.trap_placer_id !== playerId) {
      return { success: false, session, reason: 'CARD_NOT_PENDING' };
    }
    updatedPending.trap = false;
    updatedPending.trap_target_id = null;
    updatedPending.trap_placer_id = null;
    if (!restoredCards.includes('trap')) {
      restoredCards.push('trap');
    }
    // If shield was armed against this trap, also clean it up and refund to shield activator
    if (pending.shield) {
      updatedPending.shield = false;
      shieldRefundPlayerId = pending.shield_activator_id;
      updatedPending.shield_activator_id = null;
    }
  } else if (cardId === 'double') {
    const isDoubleActivator = pending.double_activator_id === playerId || (!pending.double_activator_id && playerId === session.current_turn);
    if (!pending.double || !isDoubleActivator) {
      return { success: false, session, reason: 'CARD_NOT_PENDING' };
    }
    updatedPending.double = false;
    updatedPending.double_activator_id = null;
    if (!restoredCards.includes('double')) {
      restoredCards.push('double');
    }
  } else if (cardId === 'freeze') {
    const isFreezeActivator = pending.freeze_activator_id === playerId || (!pending.freeze_activator_id && playerId === session.current_turn);
    if (!pending.freeze || !isFreezeActivator) {
      return { success: false, session, reason: 'CARD_NOT_PENDING' };
    }
    updatedPending.freeze = false;
    updatedPending.freeze_activator_id = null;
    if (!restoredCards.includes('freeze')) {
      restoredCards.push('freeze');
    }
  } else if (cardId === 'shield') {
    const isShieldActivator = pending.shield_activator_id === playerId ||
      (!pending.shield_activator_id && (pending.trap_target_id ? playerId === pending.trap_target_id : playerId === session.current_turn));
    if (!pending.shield || !isShieldActivator) {
      return { success: false, session, reason: 'CARD_NOT_PENDING' };
    }
    updatedPending.shield = false;
    updatedPending.shield_activator_id = null;
    if (!restoredCards.includes('shield')) {
      restoredCards.push('shield');
    }
  } else {
    return { success: false, session, reason: 'UNSUPPORTED_CARD' };
  }

  const updatedPlayers = players.map((p, idx) => {
    if (idx === playerIndex) {
      return { ...p, cards: restoredCards };
    }
    if (shieldRefundPlayerId && p.id === shieldRefundPlayerId) {
      const pCards = Array.isArray(p.cards) ? [...p.cards] : [];
      if (!pCards.includes('shield')) {
        pCards.push('shield');
      }
      return { ...p, cards: pCards };
    }
    return p;
  });

  return {
    success: true,
    session: {
      ...session,
      players: updatedPlayers,
      pending_card_effects: updatedPending
    }
  };
}

/**
 * Safely cancels and closes the active FFA question when returning to the board.
 * - If answer has NOT been revealed: Automatically refunds any assistance cards
 *   consumed specifically for this active question, restoring players' card inventories.
 * - If answer HAS been revealed: Does NOT refund cards (preserves post-reveal behavior).
 * - Idempotent: If no active question is present or already canceled, returns session unmodified.
 * - Leaves scores, used_tiles, used_questions, and turn sequence intact.
 * - Preserves any pending effects targeting future turns (e.g. pending Trap for another player).
 *
 * @param {Object} session - Active FFA session
 * @returns {Object} Updated session with active_question cleared and cards refunded if pre-reveal
 */
export function cancelFfaActiveQuestion(session) {
  if (!isFfaSession(session) || !session.active_question) {
    return session;
  }

  const q = session.active_question;

  // 1. If answer was already revealed and question was not resolved:
  // Burn the question and tile permanently, do NOT refund assistance cards,
  // do NOT award points or penalties, and rotate turn to the next player.
  if (q.show_answer && !q.resolved) {
    const resolvedQId = q.questionId ?? q.id;
    const resolvedTileId = q.tileId || (q.category && q.points && q.id ? `${q.category}-${q.points}-${q.id}` : null) || (resolvedQId != null ? `tile-${resolvedQId}` : null);

    const usedQuestions = Array.isArray(session.used_questions) ? [...session.used_questions] : [];
    const questionIdsToAdd = Array.from(new Set([
      resolvedQId,
      q.id,
      q.questionId,
      q.originalQuestionId,
      q.originalDbId
    ].filter(id => id != null)));

    for (const qId of questionIdsToAdd) {
      if (!usedQuestions.includes(qId)) {
        usedQuestions.push(qId);
      }
    }

    const usedTiles = Array.isArray(session.used_tiles) ? [...session.used_tiles] : [];
    if (resolvedTileId && !usedTiles.includes(resolvedTileId)) {
      usedTiles.push(resolvedTileId);
    }

    // Rotate turn to next player in cyclic sequence
    const nextTurn = getNextPlayerTurn(session.current_turn, session.players);

    return {
      ...session,
      used_questions: usedQuestions,
      used_tiles: usedTiles,
      current_turn: nextTurn,
      active_question: null,
      last_burned_question_id: resolvedQId,
      last_burned_tile_id: resolvedTileId
    };
  }

  // 2. If question was already resolved: simply clear active_question
  if (q.resolved) {
    return {
      ...session,
      active_question: null
    };
  }

  // Answer was NOT revealed: compute refunds for cards consumed specifically for this active question
  const players = Array.isArray(session.players) ? session.players.map(p => ({
    ...p,
    cards: Array.isArray(p.cards) ? [...p.cards] : []
  })) : [];

  const refundCardToPlayer = (playerId, cardId) => {
    if (!playerId || !cardId) return;
    const p = players.find(player => player.id === playerId);
    if (p) {
      p.cards.push(cardId);
    }
  };

  const pending = session.pending_card_effects || {};
  const restoredPending = {
    ...pending
  };

  // If a trap was armed for this active question, restore it to pending_card_effects
  // so the trap remains pending on the target player until a question is actually resolved!
  // Neither the Trap card nor the Shield card is refunded to inventory hands, because
  // both remain armed/pending in the game session without duplication.
  const armedTarget = q.armedTrapTargetPlayerId || q.trapTargetPlayerId;
  const armedPlacer = q.armedTrapPlacerPlayerId || q.trapPlacerPlayerId;
  if (armedTarget && armedPlacer) {
    restoredPending.trap = true;
    restoredPending.trap_target_id = armedTarget;
    restoredPending.trap_placer_id = armedPlacer;
    if (q.isShieldActive) {
      restoredPending.shield = true;
    }
  }

  // 1. Double points (activated by primary player before question opened)
  if (q.isDouble && q.primaryPlayerId) {
    refundCardToPlayer(q.primaryPlayerId, 'double');
  }

  // 2. Freeze card (activated by primary player before question opened)
  if (q.isFreezeActive && q.primaryPlayerId) {
    refundCardToPlayer(q.primaryPlayerId, 'freeze');
  }

  // 3. Intercept Steal card (activated during question by thiefPlayerId)
  if (q.interceptUsed && q.thiefPlayerId) {
    refundCardToPlayer(q.thiefPlayerId, 'steal');
  }

  // 4. In-question lifelines (ai, expert, swap)
  const attemptPlayerId = q.currentAttemptPlayerId || q.primaryPlayerId;
  if (q.aiUsed || q.lifelineUsed === 'ai') {
    refundCardToPlayer(attemptPlayerId, 'ai');
  }
  if (q.expertUsed || q.lifelineUsed === 'expert') {
    refundCardToPlayer(attemptPlayerId, 'expert');
  }
  if (q.swapUsed || q.lifelineUsed === 'swap') {
    refundCardToPlayer(attemptPlayerId, 'swap');
  }

  return {
    ...session,
    players,
    pending_card_effects: restoredPending,
    active_question: null
  };
}

/**
 * Opens a question on the board, binding pending pre-question card modifiers,
 * starting the 30s countdown, and calculating the initial deadline.
 *
 * @param {Object} session
 * @param {Object} params
 * @param {Object} params.question - Question bank entity
 * @param {string|null} [params.primaryPlayerId=null]
 * @param {string|null} [params.tileId=null]
 * @param {number} [params.currentTime=Date.now()]
 * @returns {Object} Updated session with active_question
 */
export function openFfaQuestionInSession(session, {
  question,
  primaryPlayerId = null,
  tileId = null,
  currentTime = Date.now()
} = {}) {
  if (!isFfaSession(session) || !question) {
    return session;
  }

  const pending = session.pending_card_effects || {};
  const resolvedPrimaryId = primaryPlayerId || session.current_turn || session.player_order?.[0] || 'player_1';
  const resolvedTileId = tileId || question.tileId || `${question.category || 'cat'}-${question.points || 200}-${question.id}`;
  const resolutionKey = String(resolvedTileId || (question.id != null ? `q-${question.id}` : `q-${currentTime}`));

  const basePoints = (typeof question.points === 'number' && Number.isFinite(question.points) && question.points > 0)
    ? question.points
    : 200;

  const getFfaTierDuration = (p) => {
    if (p >= 800) return 90;
    if (p >= 400) return 60;
    return FFA_TIMERS.PRIMARY_DURATION;
  };

  const initialDuration = question.time_limit || getFfaTierDuration(basePoints);

  // A Trap only activates for this question if the question's actual primary/current-turn player
  // matches the explicitly selected trap target!
  const isTrapForThisQuestion = Boolean(
    pending.trap &&
    pending.trap_target_id &&
    pending.trap_target_id === resolvedPrimaryId
  );
  const isShieldForThisQuestion = Boolean(isTrapForThisQuestion && pending.shield);

  const initialQuestionState = createFfaQuestionState({
    questionId: question.id,
    basePoints,
    primaryPlayerId: resolvedPrimaryId,
    players: session.players,
    isDouble: Boolean(pending.double),
    isShieldActive: isShieldForThisQuestion,
    isTrapActive: isTrapForThisQuestion,
    trapTargetPlayerId: isTrapForThisQuestion ? pending.trap_target_id : null,
    trapPlacerPlayerId: isTrapForThisQuestion ? (pending.trap_placer_id || null) : null,
    isFreezeActive: Boolean(pending.freeze),
    initialDuration
  });

  const activeQuestionWithTiming = Object.freeze({
    ...question, // Preserves ALL question fields (question_text, answer, category, media, hints, etc.)
    ...initialQuestionState,
    armedTrapTargetPlayerId: isTrapForThisQuestion ? pending.trap_target_id : null,
    armedTrapPlacerPlayerId: isTrapForThisQuestion ? (pending.trap_placer_id || null) : null,
    id: question.id ?? initialQuestionState.questionId,
    questionId: question.id ?? initialQuestionState.questionId,
    question_text: question.question_text || question.question || '',
    question: question.question || question.question_text || '',
    answer: question.answer || question.approved_answer || '',
    approved_answer: question.approved_answer || question.answer || '',
    category: question.category || '',
    points: basePoints,
    tileId: resolvedTileId,
    resolutionKey,
    timeLimitSeconds: initialDuration,
    remainingTimeSeconds: initialDuration,
    deadlineTimestamp: currentTime + (initialDuration * 1000),
    timerRunning: true,
    timerPaused: false,
    timeExpired: false,
    lastSavedAt: currentTime
  });

  return {
    ...session,
    active_question: activeQuestionWithTiming,
    // Reset pending effects:
    // double and freeze are always consumed for the current question
    // trap and shield are ONLY consumed if they activated for this question;
    // otherwise, they remain pending for the target player's turn!
    pending_card_effects: {
      double: false,
      double_activator_id: null,
      freeze: false,
      freeze_activator_id: null,
      shield: isTrapForThisQuestion ? false : Boolean(pending.shield),
      shield_activator_id: isTrapForThisQuestion ? null : (pending.shield_activator_id || null),
      trap: isTrapForThisQuestion ? false : Boolean(pending.trap),
      trap_target_id: isTrapForThisQuestion ? null : (pending.trap_target_id || null),
      trap_placer_id: isTrapForThisQuestion ? null : (pending.trap_placer_id || null)
    }
  };
}

/**
 * Updates the timing representation of the active question (e.g. pause, resume, tick).
 *
 * @param {Object} session
 * @param {Object} params
 * @param {number} [params.remainingTimeSeconds]
 * @param {boolean} [params.timerRunning]
 * @param {boolean} [params.timerPaused]
 * @param {number} [params.currentTime=Date.now()]
 * @returns {Object} Updated session
 */
export function updateFfaQuestionTiming(session, {
  remainingTimeSeconds,
  timerRunning,
  timerPaused,
  currentTime = Date.now()
} = {}) {
  if (!isFfaSession(session) || !session.active_question) {
    return session;
  }

  const q = session.active_question;
  const newPaused = timerPaused !== undefined ? Boolean(timerPaused) : q.timerPaused;
  const newRunning = timerRunning !== undefined ? Boolean(timerRunning) : q.timerRunning;

  let newRemaining = (typeof remainingTimeSeconds === 'number' && Number.isFinite(remainingTimeSeconds))
    ? Math.max(0, remainingTimeSeconds)
    : q.remainingTimeSeconds;

  let newDeadline = q.deadlineTimestamp;
  if (!newPaused && newRunning) {
    newDeadline = currentTime + (newRemaining * 1000);
  }

  return {
    ...session,
    active_question: Object.freeze({
      ...q,
      remainingTimeSeconds: newRemaining,
      deadlineTimestamp: newDeadline,
      timerRunning: newRunning,
      timerPaused: newPaused,
      timeExpired: newRemaining <= 0,
      lastSavedAt: currentTime
    })
  };
}

/**
 * Submits an answer for the active FFA question, updating question phase and timing.
 *
 * @param {Object} session
 * @param {Object} params
 * @param {string} params.playerId
 * @param {boolean} params.isCorrect
 * @param {number} [params.currentTime=Date.now()]
 * @returns {{ success: boolean, session: Object }}
 */
export function submitFfaSessionAnswer(session, {
  playerId,
  isCorrect,
  currentTime = Date.now()
} = {}) {
  if (!isFfaSession(session) || !session.active_question) {
    return { success: false, session };
  }

  const currentQ = session.active_question;
  const nextQ = submitFfaAnswer(currentQ, { playerId, isCorrect });

  if (nextQ === currentQ) {
    // Unchanged / rejected
    return { success: false, session };
  }

  let updatedTimingQ = nextQ;
  if (nextQ.resolved) {
    updatedTimingQ = Object.freeze({
      ...nextQ,
      remainingTimeSeconds: 0,
      timerRunning: false,
      deadlineTimestamp: null,
      timeExpired: false,
      lastSavedAt: currentTime
    });
  } else {
    // Transitioned to next stealer with 10s attempt
    updatedTimingQ = Object.freeze({
      ...nextQ,
      remainingTimeSeconds: nextQ.timeLimitSeconds,
      deadlineTimestamp: currentTime + (nextQ.timeLimitSeconds * 1000),
      timerRunning: true,
      timerPaused: false,
      timeExpired: false,
      lastSavedAt: currentTime
    });
  }

  return {
    success: true,
    session: {
      ...session,
      active_question: updatedTimingQ
    }
  };
}

/**
 * Handles expiration of timer for the currently attempting player in an active FFA question.
 * Invariant: Timeout alone does NOT apply trap penalty (guaranteed by handleFfaTimeout).
 * Protection: Prevents duplicate timeout processing if timer is still running or already resolved.
 *
 * @param {Object} session
 * @param {Object} [params]
 * @param {number} [params.currentTime=Date.now()]
 * @param {boolean} [params.force=false] - Bypass deadline check if explicitly timing out
 * @returns {{ success: boolean, session: Object, reason?: string }}
 */
export function handleFfaSessionTimeout(session, {
  currentTime = Date.now(),
  force = false
} = {}) {
  if (!isFfaSession(session) || !session.active_question) {
    return { success: false, session };
  }

  const currentQ = session.active_question;

  // Idempotency: Reject timeout if already resolved
  if (currentQ.resolved) {
    return { success: false, session, reason: 'ALREADY_RESOLVED' };
  }

  // Idempotency: Reject premature timeout if timer is running and deadline has not passed
  if (!force && currentQ.timerRunning && currentQ.deadlineTimestamp && currentTime < currentQ.deadlineTimestamp && currentQ.remainingTimeSeconds > 0) {
    return { success: false, session, reason: 'TIMER_STILL_RUNNING' };
  }

  const nextQ = handleFfaTimeout(currentQ);

  if (nextQ === currentQ) {
    return { success: false, session };
  }

  let updatedTimingQ = nextQ;
  if (nextQ.resolved) {
    updatedTimingQ = Object.freeze({
      ...nextQ,
      remainingTimeSeconds: 0,
      timerRunning: false,
      deadlineTimestamp: null,
      timeExpired: false,
      lastSavedAt: currentTime
    });
  } else {
    // Transitioned to next eligible stealer (10s)
    updatedTimingQ = Object.freeze({
      ...nextQ,
      remainingTimeSeconds: nextQ.timeLimitSeconds,
      deadlineTimestamp: currentTime + (nextQ.timeLimitSeconds * 1000),
      timerRunning: true,
      timerPaused: false,
      timeExpired: false,
      lastSavedAt: currentTime
    });
  }

  return {
    success: true,
    session: {
      ...session,
      active_question: updatedTimingQ
    }
  };
}

/**
 * Commits a resolved or judged question outcome to the session cumulative scores.
 * Idempotent: If resolutionKey is already committed, returns without modifying scores!
 *
 * @param {Object} session
 * @param {Object} [params]
 * @param {string|null} [params.tileId=null]
 * @param {string|number|null} [params.questionId=null]
 * @param {string|null} [params.resolutionKey=null]
 * @param {string|null|undefined} [params.winnerPlayerId=undefined] - When provided, builds resolution from host judgment
 * @returns {{ success: boolean, session: Object, alreadyCommitted: boolean }}
 */
export function commitFfaQuestionResult(session, {
  tileId = null,
  questionId = null,
  resolutionKey = null,
  winnerPlayerId = undefined
} = {}) {
  if (!isFfaSession(session)) {
    return { success: false, session, alreadyCommitted: false };
  }

  const activeQ = session.active_question;
  const resolvedTileId = tileId || activeQ?.tileId || (activeQ?.questionId != null ? `tile-${activeQ.questionId}` : null);
  const resolvedQId = questionId ?? activeQ?.questionId ?? activeQ?.id;
  const key = resolutionKey || activeQ?.resolutionKey || resolvedTileId || (resolvedQId != null ? String(resolvedQId) : null) || session.last_committed_resolution_key;

  const committedList = Array.isArray(session.committed_question_resolutions)
    ? [...session.committed_question_resolutions]
    : [];

  // Idempotency: Avoid applying points or penalty twice
  if (key && committedList.includes(key)) {
    return {
      success: true,
      session,
      alreadyCommitted: true
    };
  }

  if (!activeQ) {
    return { success: false, session, alreadyCommitted: false };
  }

  let resolutionToApply = activeQ.resolution;

  // Build resolution directly if host selected a winner (or nobody)
  if (winnerPlayerId !== undefined) {
    const isWinnerValid = Boolean(winnerPlayerId && winnerPlayerId !== 'nobody');
    const resolvedWinnerId = isWinnerValid ? winnerPlayerId : null;
    const basePts = (typeof activeQ.basePoints === 'number' && Number.isFinite(activeQ.basePoints) && activeQ.basePoints > 0)
      ? activeQ.basePoints
      : (activeQ.points || 200);
    const awardPoints = isWinnerValid ? (basePts * (activeQ.isDouble ? 2 : 1)) : 0;

    let penalizedPlayerId = null;
    let penaltyPoints = 0;
    const isTrapActive = Boolean(activeQ.isTrapActive && !activeQ.isShieldActive);
    const trapTarget = activeQ.trapTargetPlayerId || null;

    // Trap rule:
    // - Target answers correctly: Trap is canceled without penalty (penalizedPlayerId = null, penaltyPoints = 0)
    // - Another player answers correctly: Winner gets award, trap target loses 1x base points
    // - Nobody answers correctly: Trap target loses 1x base points
    if (isTrapActive && trapTarget) {
      if (resolvedWinnerId !== trapTarget) {
        penalizedPlayerId = trapTarget;
        penaltyPoints = basePts; // Always 1x base points, never doubled
      }
    }

    resolutionToApply = Object.freeze({
      winnerPlayerId: resolvedWinnerId,
      penalizedPlayerId,
      awardPoints,
      penaltyPoints,
      reason: resolvedWinnerId ? 'CORRECT_ANSWER' : 'NO_WINNER'
    });
  } else if (resolutionToApply) {
    const isTrapActive = Boolean(activeQ.isTrapActive && !activeQ.isShieldActive);
    const trapTarget = activeQ.trapTargetPlayerId || null;
    const basePts = (typeof activeQ.basePoints === 'number' && Number.isFinite(activeQ.basePoints) && activeQ.basePoints > 0)
      ? activeQ.basePoints
      : (activeQ.points || 200);

    if (isTrapActive && trapTarget) {
      if (resolutionToApply.winnerPlayerId === trapTarget) {
        resolutionToApply = Object.freeze({
          ...resolutionToApply,
          penalizedPlayerId: null,
          penaltyPoints: 0
        });
      } else {
        resolutionToApply = Object.freeze({
          ...resolutionToApply,
          penalizedPlayerId: trapTarget,
          penaltyPoints: basePts
        });
      }
    }
  }

  if (!resolutionToApply) {
    return { success: false, session, alreadyCommitted: false };
  }

  const actualKey = key || `res-${Date.now()}`;

  // Apply score calculation via Phase 1 pure function
  const updatedPlayers = applyFfaQuestionResolution(session.players, { resolution: resolutionToApply });

  const usedQuestions = Array.isArray(session.used_questions) ? [...session.used_questions] : [];
  if (resolvedQId != null && !usedQuestions.includes(resolvedQId)) {
    usedQuestions.push(resolvedQId);
  }

  const usedTiles = Array.isArray(session.used_tiles) ? [...session.used_tiles] : [];
  if (resolvedTileId && !usedTiles.includes(resolvedTileId)) {
    usedTiles.push(resolvedTileId);
  }

  committedList.push(actualKey);

  // Rotate turn to next player in cyclic order
  const nextTurn = getNextPlayerTurn(session.current_turn, updatedPlayers);

  return {
    success: true,
    alreadyCommitted: false,
    session: {
      ...session,
      players: updatedPlayers,
      used_questions: usedQuestions,
      used_tiles: usedTiles,
      committed_question_resolutions: committedList,
      last_committed_resolution_key: actualKey,
      current_turn: nextTurn,
      active_question: null
    }
  };
}

/**
 * Convenient wrapper for committing a question from the host judgment panel.
 *
 * @param {Object} session
 * @param {Object} params
 * @param {string|null} params.winnerPlayerId
 * @returns {{ success: boolean, session: Object, alreadyCommitted: boolean }}
 */
export function judgeAndCommitFfaQuestion(session, { winnerPlayerId = null } = {}) {
  return commitFfaQuestionResult(session, { winnerPlayerId });
}


/**
 * Restores and sanitizes an FFA session from storage (e.g. sessionStorage or reload).
 * - Restores remaining timer from deadline without full silent resets.
 * - If time has expired while away, marks timer as expired (0s) safely and flags timeout handling needed.
 * - Preserves attempted player IDs, card inventories, scores, and active question state.
 * - Backward-compatible: If session is two-team mode, returns it intact.
 *
 * @param {Object} rawSession
 * @param {Object} [options]
 * @param {number} [options.currentTime=Date.now()]
 * @returns {Object} Recovered consistent session
 */
export function restoreFfaSession(rawSession, { currentTime = Date.now() } = {}) {
  if (!rawSession || typeof rawSession !== 'object') {
    return rawSession;
  }

  // Preserve legacy two-team sessions completely
  if (!isFfaSession(rawSession)) {
    return rawSession;
  }

  const players = Array.isArray(rawSession.players)
    ? rawSession.players.map((p, idx) => {
      const cards = Array.isArray(p?.cards) ? [...p.cards] : [];
      const initialCards = Array.isArray(p?.initial_cards) ? [...p.initial_cards] : [...cards];
      return {
        id: String(p?.id || `player_${idx + 1}`),
        name: String(p?.name || `لاعب ${idx + 1}`),
        score: (typeof p?.score === 'number' && Number.isFinite(p.score)) ? p.score : 0,
        cards,
        initial_cards: initialCards,
        color: p?.color || (idx === 0 ? '#ef4444' : idx === 1 ? '#f59e0b' : idx === 2 ? '#10b981' : '#3b82f6')
      };
    })
    : [];

  const playerOrder = Array.isArray(rawSession.player_order) && rawSession.player_order.length > 0
    ? [...rawSession.player_order]
    : players.map(p => p.id);

  const restoredSession = {
    ...rawSession,
    players,
    player_order: playerOrder,
    first_player_selection_method: rawSession.first_player_selection_method || 'order',
    starter_player_id: rawSession.starter_player_id || playerOrder[0] || null,
    current_turn: rawSession.current_turn || rawSession.starter_player_id || playerOrder[0] || null,
    used_questions: Array.isArray(rawSession.used_questions) ? [...rawSession.used_questions] : [],
    used_tiles: Array.isArray(rawSession.used_tiles) ? [...rawSession.used_tiles] : [],
    committed_question_resolutions: Array.isArray(rawSession.committed_question_resolutions)
      ? [...rawSession.committed_question_resolutions]
      : [],
    pending_card_effects: rawSession.pending_card_effects ? {
      double: Boolean(rawSession.pending_card_effects.double),
      double_activator_id: rawSession.pending_card_effects.double ? (rawSession.pending_card_effects.double_activator_id || null) : null,
      shield: Boolean(rawSession.pending_card_effects.shield),
      shield_activator_id: rawSession.pending_card_effects.shield ? (rawSession.pending_card_effects.shield_activator_id || null) : null,
      trap: Boolean(rawSession.pending_card_effects.trap && rawSession.pending_card_effects.trap_target_id),
      trap_target_id: rawSession.pending_card_effects.trap ? (rawSession.pending_card_effects.trap_target_id || null) : null,
      trap_placer_id: rawSession.pending_card_effects.trap ? (rawSession.pending_card_effects.trap_placer_id || null) : null,
      freeze: Boolean(rawSession.pending_card_effects.freeze),
      freeze_activator_id: rawSession.pending_card_effects.freeze ? (rawSession.pending_card_effects.freeze_activator_id || null) : null
    } : {
      double: false,
      double_activator_id: null,
      shield: false,
      shield_activator_id: null,
      trap: false,
      trap_target_id: null,
      trap_placer_id: null,
      freeze: false,
      freeze_activator_id: null
    }
  };

  // Recover active question if present
  if (rawSession.active_question && typeof rawSession.active_question === 'object') {
    const q = rawSession.active_question;

    let remainingSeconds = (typeof q.remainingTimeSeconds === 'number' && Number.isFinite(q.remainingTimeSeconds))
      ? q.remainingTimeSeconds
      : (q.timeLimitSeconds || FFA_TIMERS.PRIMARY_DURATION);

    let isTimerRunning = Boolean(q.timerRunning);
    const isPaused = Boolean(q.timerPaused);
    let deadline = q.deadlineTimestamp;
    let timeExpired = false;

    if (!q.resolved) {
      if (isPaused) {
        // Paused: preserve exact remaining seconds without decrement
        isTimerRunning = false;
        timeExpired = (remainingSeconds <= 0);
      } else if (deadline && typeof deadline === 'number') {
        // Calculate remaining seconds from saved deadline
        const calculatedRemaining = Math.ceil((deadline - currentTime) / 1000);
        if (calculatedRemaining > 0) {
          remainingSeconds = calculatedRemaining;
          isTimerRunning = true;
          timeExpired = false;
        } else {
          remainingSeconds = 0;
          isTimerRunning = false;
          timeExpired = true;
        }
      } else {
        if (remainingSeconds <= 0) {
          isTimerRunning = false;
          timeExpired = true;
        }
      }
    } else {
      remainingSeconds = 0;
      isTimerRunning = false;
      deadline = null;
      timeExpired = false;
    }

    const resolutionKey = q.resolutionKey || q.tileId || (q.questionId != null ? `q-${q.questionId}` : null);

    restoredSession.active_question = Object.freeze({
      ...q, // Spreads all question fields (question_text, answer, media, category, etc.)
      id: q.id ?? q.questionId,
      questionId: q.questionId ?? q.id ?? null,
      question_text: q.question_text || q.question || '',
      question: q.question || q.question_text || '',
      answer: q.answer || q.approved_answer || '',
      approved_answer: q.approved_answer || q.answer || '',
      category: q.category || '',
      points: (typeof q.basePoints === 'number' && Number.isFinite(q.basePoints) && q.basePoints > 0) ? q.basePoints : (q.points || 200),
      tileId: q.tileId || null,
      resolutionKey,
      basePoints: (typeof q.basePoints === 'number' && Number.isFinite(q.basePoints) && q.basePoints > 0) ? q.basePoints : 200,
      primaryPlayerId: q.primaryPlayerId || playerOrder[0] || null,
      playerOrder: Object.freeze(Array.isArray(q.playerOrder) ? [...q.playerOrder] : [...playerOrder]),
      phase: q.phase || FFA_QUESTION_PHASES.PRIMARY_THINKING,
      currentAttemptPlayerId: q.currentAttemptPlayerId || null,
      attemptedPlayerIds: Object.freeze(Array.isArray(q.attemptedPlayerIds) ? [...q.attemptedPlayerIds] : []),

      isDouble: Boolean(q.isDouble),
      isShieldActive: Boolean(q.isShieldActive),
      isTrapActive: Boolean(q.isTrapActive && q.trapTargetPlayerId),
      trapTargetPlayerId: q.trapTargetPlayerId || null,
      trapPlacerPlayerId: q.trapPlacerPlayerId || null,
      armedTrapTargetPlayerId: q.armedTrapTargetPlayerId || null,
      armedTrapPlacerPlayerId: q.armedTrapPlacerPlayerId || null,
      isFreezeActive: Boolean(q.isFreezeActive),
      trapLiablePlayerId: q.trapTargetPlayerId || null,
      penalizedPlayerId: q.penalizedPlayerId || null,

      interceptUsed: Boolean(q.interceptUsed),
      thiefPlayerId: q.thiefPlayerId || null,

      aiUsed: Boolean(q.aiUsed),
      expertUsed: Boolean(q.expertUsed),
      swapUsed: Boolean(q.swapUsed),
      lifelineUsed: q.lifelineUsed || null,
      originalQuestionId: q.originalQuestionId || null,
      originalQuestion: q.originalQuestion ? Object.freeze({ ...q.originalQuestion }) : null,
      replacementQuestionId: q.replacementQuestionId || (q.swapUsed ? (q.id ?? q.questionId) : null),

      timeLimitSeconds: q.timeLimitSeconds || FFA_TIMERS.PRIMARY_DURATION,
      remainingTimeSeconds: remainingSeconds,
      deadlineTimestamp: deadline,
      timerRunning: isTimerRunning,
      timerPaused: isPaused,
      timeExpired,
      needsTimeoutHandling: Boolean(timeExpired && !q.resolved),
      lastSavedAt: currentTime,

      show_answer: Boolean(q.show_answer),
      show_who_answered: Boolean(q.show_who_answered),
      pending_winner_id: q.pending_winner_id || null,
      resolved: Boolean(q.resolved),
      resolution: q.resolution ? Object.freeze({ ...q.resolution }) : null
    });
  }

  return restoredSession;
}

export const normalizeFfaSessionState = restoreFfaSession;


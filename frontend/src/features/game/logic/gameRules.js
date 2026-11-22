/**
 * gameRules.js
 * Pure domain logic for score calculation, victory conditions,
 * mathematical early elimination, tile completion checks, turn rotation,
 * and card-based point/trap evaluations.
 * 
 * Free of React state and Supabase dependencies.
 */

/**
 * Checks whether a given question/tile has already been played.
 * Prioritizes tileId against usedTiles, with backward-compatible fallback to usedQuestions.
 * 
 * @param {Object|number|string} q
 * @param {string[]} [usedTiles]
 * @param {Array<number|string>} [usedQuestions]
 * @returns {boolean}
 */
export function isTileDone(q, usedTiles = [], usedQuestions = []) {
  if (!q) return false;
  const tileId = typeof q === 'object' ? q.tileId : null;
  const qId = typeof q === 'object' ? q.id : q;

  // 1. Direct match on tileId in used_tiles (Primary source of truth)
  if (tileId && usedTiles && usedTiles.includes(tileId)) {
    return true;
  }

  // 2. If used_tiles is active, rely strictly on tileId
  if (usedTiles && usedTiles.length > 0) {
    if (tileId) return usedTiles.includes(tileId);
  }

  // 3. Fallback for legacy session where used_tiles wasn't populated yet:
  if (typeof q === 'object' && q.teamSide === 'Team B') {
    return Boolean(usedQuestions?.includes(qId) && String(qId).includes('-teamB'));
  }

  return Boolean(usedQuestions?.includes(qId));
}

/**
 * Calculates remaining available points on the board for Team A and Team B,
 * and determines if all tiles across the board are exhausted.
 * 
 * @param {Array<Object>} boardColumns
 * @param {string[]} [usedTiles]
 * @param {Array<number|string>} [usedQuestions]
 * @returns {{ remPointsA: number, remPointsB: number, allBoardDone: boolean }}
 */
export function calculateRemainingPoints(boardColumns = [], usedTiles = [], usedQuestions = []) {
  if (!boardColumns || boardColumns.length === 0) {
    return { remPointsA: 0, remPointsB: 0, allBoardDone: false };
  }

  const isDone = (q) => isTileDone(q, usedTiles, usedQuestions);

  const remPointsA = boardColumns.reduce((sum, col) =>
    sum + (col.questionsA || [])
      .filter(q => !isDone(q))
      .reduce((s, q) => s + (q.points || 0), 0), 0
  );

  const remPointsB = boardColumns.reduce((sum, col) =>
    sum + (col.questionsB || [])
      .filter(q => !isDone(q))
      .reduce((s, q) => s + (q.points || 0), 0), 0
  );

  const allBoardDone = boardColumns.every(col =>
    (col.questionsA || []).every(q => isDone(q)) &&
    (col.questionsB || []).every(q => isDone(q))
  );

  return { remPointsA, remPointsB, allBoardDone };
}

/**
 * Evaluates whether the game has reached victory, either because all tiles
 * have been answered, or due to mathematical early elimination (where the leading
 * team has more points than the trailing team can possibly catch up with).
 * 
 * @param {Object} params
 * @param {number} params.scoreA
 * @param {number} params.scoreB
 * @param {number} params.remPointsA
 * @param {number} params.remPointsB
 * @param {boolean} params.allBoardDone
 * @returns {{ isVictory: boolean, reason: 'all_done' | 'elimination' | null, leaderTeam: 'Team A' | 'Team B' | 'Tie' }}
 */
export function checkVictoryCondition({ scoreA = 0, scoreB = 0, remPointsA = 0, remPointsB = 0, allBoardDone = false }) {
  const leaderTeam = scoreA > scoreB ? 'Team A' : scoreB > scoreA ? 'Team B' : 'Tie';

  if (allBoardDone) {
    return { isVictory: true, reason: 'all_done', leaderTeam };
  }

  // Mathematical early elimination check:
  // If Team A has more points than Team B can reach even if Team B scores all remaining points
  if (scoreA > scoreB + remPointsB) {
    return { isVictory: true, reason: 'elimination', leaderTeam: 'Team A' };
  }

  // If Team B has more points than Team A can reach even if Team A scores all remaining points
  if (scoreB > scoreA + remPointsA) {
    return { isVictory: true, reason: 'elimination', leaderTeam: 'Team B' };
  }

  return { isVictory: false, reason: null, leaderTeam };
}

/**
 * Evaluates the reward points to award to the team that answered correctly.
 * 
 * Rules (Source of Truth - Phase 2 Issue A & Phase 3):
 * - If Double is active on the question, the reward is basePoints * 2,
 *   regardless of whether the original team or the stealing team answers correctly.
 *   (The Double effect belongs to the question and persists when stolen).
 * - Without Double, the reward is basePoints.
 * - If no team answered correctly (winnerTeam is null/empty), reward is 0.
 * 
 * @param {Object} params
 * @param {number} params.basePoints - Base question point value (e.g. 200, 400, 800)
 * @param {boolean} [params.isDouble=false] - Whether Double card was activated on this question
 * @param {string} [params.originalTeam] - Team that owns the question ('Team A' | 'Team B')
 * @param {string} [params.winnerTeam] - Team that answered correctly ('Team A' | 'Team B' | null)
 * @returns {number} Points to award to the winnerTeam
 */
export function evaluateAwardPoints({ basePoints = 0, isDouble = false, originalTeam: _originalTeam = null, winnerTeam = null }) {
  if (!winnerTeam || basePoints <= 0) return 0;
  return isDouble ? (basePoints * 2) : basePoints;
}

/**
 * Evaluates the Trap penalty to deduct from the trapped team if they fail to answer.
 * 
 * Rules (Source of Truth - Phase 2 Issue B, C & Phase 3):
 * - When Trap is active against a team and that team fails to answer,
 *   deduct exactly 1x base question points.
 * - If Shield is active, it neutralizes the Trap (penalty is 0).
 * - If Trap is not active, penalty is 0.
 * - The Trap penalty is calculated independently of Double and is NEVER doubled.
 * 
 * @param {Object} params
 * @param {number} params.basePoints - Base question point value
 * @param {boolean} [params.isTrapActive=false] - Whether Trap was placed against the team
 * @param {boolean} [params.isShieldActive=false] - Whether Shield was active to protect the team
 * @returns {number} Penalty points to deduct (1x basePoints or 0)
 */
export function evaluateTrapPenalty({ basePoints = 0, isTrapActive = false, isShieldActive = false }) {
  if (!isTrapActive || isShieldActive || basePoints <= 0) {
    return 0;
  }
  // Base question value only, never doubled
  return basePoints;
}

/**
 * Calculates updated team scores after an answer is evaluated.
 * Supports awarding points to a winner team, applying a trap penalty to a penalized team,
 * or BOTH simultaneously in the same question resolution (Issue B: Steal + Trap).
 * 
 * @param {Object} params
 * @param {number} [params.currentScoreA=0]
 * @param {number} [params.currentScoreB=0]
 * @param {boolean} [params.isCorrect=false]
 * @param {number} [params.points=0] - Legacy single points parameter
 * @param {number} [params.awardPoints] - Points to award to winnerTeam
 * @param {number} [params.penaltyPoints] - Points to deduct from penalizedTeam
 * @param {string} [params.winnerTeam] 'Team A' | 'Team B'
 * @param {string} [params.penalizedTeam] 'Team A' | 'Team B' (when trap penalty applies)
 * @returns {{ newScoreA: number, newScoreB: number }}
 */
export function calculateScoreResult({
  currentScoreA = 0,
  currentScoreB = 0,
  isCorrect = false,
  points = 0,
  awardPoints,
  penaltyPoints,
  winnerTeam = null,
  penalizedTeam = null
}) {
  let newScoreA = currentScoreA;
  let newScoreB = currentScoreB;

  // 1. Award points to winnerTeam (if any team answered correctly)
  const resolvedAward = awardPoints !== undefined ? awardPoints : (isCorrect ? points : 0);
  if (resolvedAward > 0 && winnerTeam) {
    if (winnerTeam === 'Team A') {
      newScoreA += resolvedAward;
    } else if (winnerTeam === 'Team B') {
      newScoreB += resolvedAward;
    }
  }

  // 2. Deduct penalty points from penalizedTeam (Trap effect)
  const resolvedPenalty = penaltyPoints !== undefined
    ? penaltyPoints
    : (!isCorrect && points > 0 ? points : 0);

  if (resolvedPenalty > 0 && penalizedTeam) {
    if (penalizedTeam === 'Team A') {
      newScoreA -= resolvedPenalty;
    } else if (penalizedTeam === 'Team B') {
      newScoreB -= resolvedPenalty;
    }
  }

  return { newScoreA, newScoreB };
}

/**
 * Switches the active team turn.
 * 
 * @param {string} currentTurn 'Team A' | 'Team B'
 * @returns {'Team A' | 'Team B'}
 */
export function getNextTurn(currentTurn) {
  return currentTurn === 'Team A' ? 'Team B' : 'Team A';
}

/**
 * Switches the active turn in Free-for-All mode in cyclic sequential order.
 * Returns the next player's ID, looping back to the first player after the last.
 * Pure function: does not mutate the players array.
 *
 * Fallback behavior:
 * - If currentTurnId is not found in the players list, it defaults deterministically
 *   to the first player's ID (players[0]?.id), providing a safe initial turn assignment.
 * - If players is empty or not an array, it returns currentTurnId safely.
 *
 * @param {string} currentTurnId - ID of current player (e.g. 'player_1')
 * @param {Array<Object>} [players=[]] - List of player objects ({ id, name, ... })
 * @returns {string} ID of next player in sequence
 */
export function getNextPlayerTurn(currentTurnId, players = []) {
  if (!Array.isArray(players) || players.length === 0) {
    return currentTurnId;
  }
  const currentIndex = players.findIndex(p => p && p.id === currentTurnId);
  if (currentIndex === -1) {
    return players[0]?.id ?? currentTurnId;
  }
  const nextIndex = (currentIndex + 1) % players.length;
  return players[nextIndex]?.id ?? currentTurnId;
}

/**
 * Calculates updated player scores after an answer resolution in Free-for-All mode.
 * Pure function: Does not mutate the input players array or inner player objects.
 *
 * Rules & Invariants:
 * - Unaffected players are returned by identity without cloning, preventing unnecessary state churn.
 * - Winner receives awardPoints added to their score.
 * - If winnerPlayerId and penalizedPlayerId are identical (trapped player answers correctly),
 *   the trap penalty is neutralized (resolvedPenalty = 0), awarding full points without penalty deduction.
 * - When winner and penalized players are distinct, winner gets awardPoints and penalized player incurs penaltyPoints.
 * - Penalized player incurs penaltyPoints deducted from their score (can drop into negative values).
 * - Finite number validation: awardPoints and penaltyPoints must be finite positive numbers.
 *   Values such as NaN, Infinity, -Infinity, negative numbers, or non-numeric types are strictly rejected (evaluated as 0).
 * - If winnerPlayerId or penalizedPlayerId does not match any player, unaffected scores are returned safely.
 *
 * @param {Object} params
 * @param {Array<Object>} [params.players=[]] - Array of player objects ({ id, score, ... })
 * @param {string|null} [params.winnerPlayerId=null] - ID of player who answered correctly
 * @param {string|null} [params.penalizedPlayerId=null] - ID of player incurring trap penalty
 * @param {number} [params.awardPoints=0] - Points to award to winnerPlayerId (must be positive finite number)
 * @param {number} [params.penaltyPoints=0] - Points to deduct from penalizedPlayerId (must be positive finite number)
 * @returns {Array<Object>} Fresh array of player objects with updated scores
 */
export function calculateFfaScoreResult({
  players = [],
  winnerPlayerId = null,
  penalizedPlayerId = null,
  awardPoints = 0,
  penaltyPoints = 0
} = {}) {
  if (!Array.isArray(players)) return [];

  const resolvedAward = typeof awardPoints === 'number' && Number.isFinite(awardPoints) && awardPoints > 0
    ? awardPoints
    : 0;
  const rawPenalty = typeof penaltyPoints === 'number' && Number.isFinite(penaltyPoints) && penaltyPoints > 0
    ? penaltyPoints
    : 0;
  const resolvedPenalty = (winnerPlayerId && penalizedPlayerId && winnerPlayerId === penalizedPlayerId)
    ? 0
    : rawPenalty;

  return players.map(player => {
    if (!player || typeof player !== 'object') return player;

    let delta = 0;
    if (winnerPlayerId && player.id === winnerPlayerId) {
      delta += resolvedAward;
    }
    if (penalizedPlayerId && player.id === penalizedPlayerId) {
      delta -= resolvedPenalty;
    }

    if (delta === 0) {
      // Unaffected player: retain exact object reference without cloning
      return player;
    }

    const currentScore = typeof player.score === 'number' && Number.isFinite(player.score)
      ? player.score
      : 0;

    return {
      ...player,
      score: currentScore + delta
    };
  });
}

/**
 * Validates Two-Team match setup parameters.
 * Enforces non-empty, non-whitespace, and unique team names, as well as category and card requirements.
 *
 * @param {Object} params
 * @param {string} params.teamA
 * @param {string} params.teamB
 * @param {string[]} params.cardsA
 * @param {string[]} params.cardsB
 * @param {string[]} params.selectedCategories
 * @returns {{ valid: boolean, error?: string, cleanTeamA?: string, cleanTeamB?: string, emptySide?: string }}
 */
export function validateTeamSetup({ teamA, teamB, cardsA, cardsB, selectedCategories }) {
  const cleanTeamA = (typeof teamA === 'string' && teamA.trim()) ? teamA.trim() : '';
  const cleanTeamB = (typeof teamB === 'string' && teamB.trim()) ? teamB.trim() : '';

  if (!selectedCategories || selectedCategories.length === 0) {
    return { valid: false, error: 'يرجى اختيار فئة واحدة على الأقل قبل بدء المباراة' };
  }
  if (!cleanTeamA || !cleanTeamB) {
    return { valid: false, error: 'يرجى إدخال اسم صحيح لكل فريق!' };
  }
  const MAX_NAME_LENGTH = 40;
  if (cleanTeamA.length > MAX_NAME_LENGTH || cleanTeamB.length > MAX_NAME_LENGTH) {
    return { valid: false, error: `اسم الفريق طويل جداً (الحد الأقصى ${MAX_NAME_LENGTH} حرفاً)!` };
  }
  if (cleanTeamA === cleanTeamB) {
    return { valid: false, error: 'يرجى اختيار اسم مختلف لكل فريق (لا يمكن تكرار نفس الاسم للفريقين)!' };
  }
  if (!cardsA || cardsA.length === 0 || !cardsB || cardsB.length === 0) {
    const emptySide = (!cardsA || cardsA.length === 0) && (!cardsB || cardsB.length === 0) ? 'both' : (!cardsA || cardsA.length === 0 ? 'A' : 'B');
    return { valid: false, error: 'يرجى اختيار كارت واحد على الأقل لكل فريق', emptySide };
  }
  return { valid: true, cleanTeamA, cleanTeamB };
}

/**
 * Validates Free-For-All (FFA) match setup parameters.
 * Enforces unique player names, non-empty names, card selections, and starter player resolution.
 *
 * @param {Object} params
 * @param {Array<Object>} params.players
 * @param {number} params.playerCount
 * @param {string|null} params.firstPlayerSelectionMethod
 * @param {string|null} params.starterPlayerId
 * @param {string[]} params.selectedCategories
 * @returns {{ valid: boolean, error?: string, activePlayers?: Array<Object>, invalidPlayerIndices?: number[], cardError?: Object, missingStarter?: boolean }}
 */
export function validateFfaSetup({ players, playerCount, firstPlayerSelectionMethod, starterPlayerId, selectedCategories }) {
  if (!selectedCategories || selectedCategories.length === 0) {
    return { valid: false, error: 'يرجى اختيار فئة واحدة على الأقل قبل بدء المباراة' };
  }
  const activePlayers = (players || []).slice(0, playerCount);
  const emptyIndices = [];
  activePlayers.forEach((p, idx) => {
    if (!p.name || !p.name.trim()) emptyIndices.push(idx);
  });
  if (emptyIndices.length > 0) {
    return { valid: false, error: 'يرجى إدخال اسم لكل لاعب!', invalidPlayerIndices: emptyIndices };
  }
  const MAX_NAME_LENGTH = 40;
  const longIndices = [];
  activePlayers.forEach((p, idx) => {
    if (p.name && p.name.trim().length > MAX_NAME_LENGTH) longIndices.push(idx);
  });
  if (longIndices.length > 0) {
    return { valid: false, error: `اسم اللاعب طويل جداً (الحد الأقصى ${MAX_NAME_LENGTH} حرفاً)!`, invalidPlayerIndices: longIndices };
  }
  const playerNames = activePlayers.map(p => p.name.trim());
  const uniqueNames = new Set(playerNames);
  if (uniqueNames.size !== playerNames.length) {
    return { valid: false, error: 'يرجى اختيار اسم مختلف لكل لاعب (لا يمكن تكرار نفس الاسم للاعبين)!' };
  }
  for (let idx = 0; idx < activePlayers.length; idx++) {
    const p = activePlayers[idx];
    if (!p.cards || p.cards.length === 0) {
      return { valid: false, error: `يرجى اختيار كارت واحد على الأقل لـ ${p.name}`, cardError: { playerIndex: idx, message: `يرجى اختيار كارت واحد على الأقل لـ ${p.name}` } };
    }
  }
  if (!firstPlayerSelectionMethod || !starterPlayerId) {
    return { valid: false, error: 'يرجى تحديد طريقة اختيار اللاعب الأول (القرعة العشوائية أو حسب الترتيب) قبل بدء اللعبة!', missingStarter: true };
  }
  return { valid: true, activePlayers };
}


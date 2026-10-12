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

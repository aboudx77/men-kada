/**
 * questionEngine.js
 * Pure logic engine for question generation, deterministic PRNG distribution,
 * Fisher-Yates array shuffling, LRU history management, and question swapping.
 * 
 * Free of React hooks and external UI dependencies.
 */

const SEEN_QUESTIONS_KEY = 'men_kada_seen_questions';
const SEEN_QUESTIONS_CAP = 250;

/**
 * Creates a deterministic 32-bit PRNG (Mulberry32) from a string or numeric seed.
 * Ensures consistent, high-entropy board layouts for given session IDs.
 * 
 * @param {string|number} seed
 * @returns {() => number} Returns float in range [0, 1)
 */
export function createPRNG(seed) {
  let seedInt = 0;
  const seedStr = String(seed || 'default_seed');
  for (let i = 0; i < seedStr.length; i++) {
    seedInt = (Math.imul(31, seedInt) + seedStr.charCodeAt(i)) | 0;
  }
  return function rng() {
    let t = (seedInt += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic Fisher-Yates shuffle using a provided PRNG.
 * 
 * @template T
 * @param {T[]} arr
 * @param {() => number} rng
 * @returns {T[]} Shuffled shallow copy
 */
export function shuffleWithPRNG(arr, rng = Math.random) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Retrieves the persistent LRU list of recently seen question IDs.
 * 
 * @returns {number[]}
 */
export function getRecentlySeenQuestionIds() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(SEEN_QUESTIONS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/**
 * Updates the persistent LRU list with newly encountered question IDs.
 * Keeps recently seen items at the end and enforces the max cap.
 * 
 * @param {Array<number|string>} newIds
 * @returns {number[]} The updated list
 */
export function saveRecentlySeenQuestionIds(newIds = []) {
  try {
    if (typeof localStorage === 'undefined') return [];
    const current = getRecentlySeenQuestionIds();
    const numericIds = (newIds || []).map(Number).filter(n => !isNaN(n));
    if (numericIds.length === 0) return current;

    // Filter out previous occurrences and append at the end (LRU order)
    const updated = Array.from(new Set([...current.filter(id => !numericIds.includes(id)), ...numericIds]));
    const capped = updated.slice(-SEEN_QUESTIONS_CAP);
    localStorage.setItem(SEEN_QUESTIONS_KEY, JSON.stringify(capped));
    return capped;
  } catch {
    return [];
  }
}

/**
 * Groups questions by category and point tiers (200, 400, 600, 800).
 * 
 * @param {Array<Object>} questionsList
 * @returns {Record<string, { 200: Object[], 400: Object[], 600: Object[], 800: Object[] }>}
 */
export function groupQuestionsByCategoryAndTier(questionsList = []) {
  const categoriesMap = {};
  questionsList.forEach((q) => {
    if (!q || !q.category) return;
    if (!categoriesMap[q.category]) {
      categoriesMap[q.category] = { 200: [], 400: [], 600: [], 800: [] };
    }
    const pts = Number(q.points);
    if (categoriesMap[q.category][pts]) {
      categoriesMap[q.category][pts].push(q);
    }
  });
  return categoriesMap;
}

/**
 * Sorts a list of questions prioritizing unseen questions (fresh-first),
 * then sorting seen questions by oldest-seen-first.
 * 
 * @param {Array<Object>} list
 * @param {number[]} recentlySeenIds
 * @param {() => number} rng
 * @returns {Array<Object>}
 */
export function sortTierSmart(list, recentlySeenIds = [], rng = Math.random) {
  if (!list || list.length <= 1) return list || [];
  const fresh = list.filter(q => !recentlySeenIds.includes(Number(q.id)));
  const seen = list.filter(q => recentlySeenIds.includes(Number(q.id)))
    .sort((a, b) => recentlySeenIds.indexOf(Number(a.id)) - recentlySeenIds.indexOf(Number(b.id)));
  return [...shuffleWithPRNG(fresh, rng), ...seen];
}

/**
 * Builds the board columns layout for Team A (right) and Team B (left).
 * 
 * @param {Object} options
 * @param {Array<Object>} options.questionsData
 * @param {string[]} [options.selectedCategories]
 * @param {string|number} [options.sessionId]
 * @param {number[]} [options.recentlySeenIds]
 * @returns {{ columns: Array<Object>, boardDbIds: number[] }}
 */
export function buildBoardColumns({
  questionsData = [],
  selectedCategories = [],
  sessionId = 'default_seed',
  recentlySeenIds = getRecentlySeenQuestionIds()
}) {
  const categoriesMap = groupQuestionsByCategoryAndTier(questionsData);
  let catKeys = Object.keys(categoriesMap);

  if (selectedCategories && Array.isArray(selectedCategories) && selectedCategories.length > 0) {
    catKeys = catKeys.filter(k => selectedCategories.includes(k));
    if (catKeys.length === 0) catKeys = Object.keys(categoriesMap);
  }
  catKeys = catKeys.slice(0, 6);

  const rng = createPRNG(sessionId);

  const columns = catKeys.map((catName) => {
    const catQuestions = categoriesMap[catName] || { 200: [], 400: [], 600: [], 800: [] };

    const tier200 = sortTierSmart(catQuestions[200] || [], recentlySeenIds, rng);
    const tier400 = sortTierSmart(catQuestions[400] || [], recentlySeenIds, rng);
    const tierTier3 = sortTierSmart([...(catQuestions[600] || []), ...(catQuestions[800] || [])], recentlySeenIds, rng);

    // Team A (Right): index 0
    const q200_A = tier200[0] ? { ...tier200[0], teamSide: 'Team A', tileId: `${catName}-teamA-200` } : null;
    const q400_A = tier400[0] ? { ...tier400[0], teamSide: 'Team A', tileId: `${catName}-teamA-400` } : null;
    const qTier3_A = tierTier3[0] ? { ...tierTier3[0], teamSide: 'Team A', tileId: `${catName}-teamA-${tierTier3[0].points || 800}` } : null;

    // Team B (Left): index 1 (isolated with distinct id, originalDbId, teamSide, tileId)
    const raw_200_B = tier200[1] || tier200[0];
    const raw_400_B = tier400[1] || tier400[0];
    const raw_Tier3_B = tierTier3[1] || tierTier3[0];

    const q200_B = raw_200_B ? {
      ...raw_200_B,
      id: `${raw_200_B.id}-teamB`,
      originalDbId: raw_200_B.id,
      teamSide: 'Team B',
      tileId: `${catName}-teamB-200`
    } : null;

    const q400_B = raw_400_B ? {
      ...raw_400_B,
      id: `${raw_400_B.id}-teamB`,
      originalDbId: raw_400_B.id,
      teamSide: 'Team B',
      tileId: `${catName}-teamB-400`
    } : null;

    const qTier3_B = raw_Tier3_B ? {
      ...raw_Tier3_B,
      id: `${raw_Tier3_B.id}-teamB`,
      originalDbId: raw_Tier3_B.id,
      teamSide: 'Team B',
      tileId: `${catName}-teamB-${raw_Tier3_B.points || 800}`
    } : null;

    return {
      category: catName,
      questionsA: [q200_A, q400_A, qTier3_A].filter(Boolean),
      questionsB: [q200_B, q400_B, qTier3_B].filter(Boolean)
    };
  });

  const boardDbIds = columns.flatMap(col => [
    ...(col.questionsA || []).map(q => q.originalDbId || q.id),
    ...(col.questionsB || []).map(q => q.originalDbId || q.id)
  ]).filter(Boolean);

  return { columns, boardDbIds };
}

/**
 * Finds a suitable replacement question when a team activates the "Swap" lifeline.
 * 
 * @param {Object} options
 * @param {Object} options.currentQuestion
 * @param {Object} options.originalQuestion
 * @param {Array<Object>} options.boardColumns
 * @param {Array<Object>} options.allQuestions
 * @param {Array<number|string>} options.usedQuestions
 * @param {string} [options.teamSide='Team A']
 * @param {boolean} [options.isFfa=false]
 * @param {number[]} [options.recentlySeenIds]
 * @returns {Object|null}
 */
export function findSwapQuestionCandidate({
  currentQuestion,
  originalQuestion,
  boardColumns = [],
  allQuestions = [],
  usedQuestions = [],
  teamSide = 'Team A',
  isFfa = false,
  recentlySeenIds = getRecentlySeenQuestionIds()
}) {
  if (!currentQuestion) return null;

  const originalTileId = originalQuestion?.tileId || currentQuestion?.tileId;

  // Question IDs already occupying any tile on the current board
  const boardQuestionIds = boardColumns.flatMap(c => [
    ...(c.questionsA || []).flatMap(q => [q.id, q.originalDbId].filter(Boolean)),
    ...(c.questionsB || []).flatMap(q => [q.id, q.originalDbId].filter(Boolean))
  ]);

  const updatedUsed = Array.from(new Set([
    ...usedQuestions,
    currentQuestion?.id,
    originalQuestion?.id,
    currentQuestion?.originalDbId,
    originalQuestion?.originalDbId
  ].filter(Boolean)));

  const matchesId = (candidateId, targetId) => {
    if (candidateId == null || targetId == null) return false;
    if (candidateId === targetId) return true;
    const strCandidate = String(candidateId);
    const strTarget = String(targetId);
    if (strCandidate === strTarget) return true;
    const cleanTarget = strTarget.replace(/-team[AB]$/i, '');
    if (strCandidate === cleanTarget) return true;
    const numCandidate = Number(candidateId);
    const numTarget = Number(cleanTarget);
    return Number.isFinite(numCandidate) && Number.isFinite(numTarget) && numCandidate === numTarget;
  };

  const isExcluded = (candidate) => {
    const cid = candidate.id;
    if (matchesId(cid, currentQuestion?.id)) return true;
    if (matchesId(cid, originalQuestion?.id)) return true;
    if (matchesId(cid, currentQuestion?.originalDbId)) return true;
    if (matchesId(cid, originalQuestion?.originalDbId)) return true;
    if (boardQuestionIds.some(bid => matchesId(cid, bid))) return true;
    if (updatedUsed.some(uid => matchesId(cid, uid))) return true;
    return false;
  };

  const candidates = allQuestions.filter(q =>
    q.category === currentQuestion.category && !isExcluded(q)
  );

  const samePoints = candidates.filter(q => Number(q.points) === Number(currentQuestion.points));
  const pool = samePoints.length > 0
    ? samePoints
    : (candidates.length > 0
      ? candidates
      : allQuestions.filter(q => q.category === currentQuestion.category && !isExcluded(q)));

  const freshPool = pool.filter(q => !recentlySeenIds.includes(Number(q.id)));
  const finalPool = freshPool.length > 0 ? freshPool : pool;

  if (finalPool.length === 0) return null;

  const picked = finalPool[Math.floor(Math.random() * finalPool.length)];
  if (!picked) return null;

  // In FFA mode or when teamSide is 'ffa', NEVER append team suffixes like -teamB
  const isTeamB = !isFfa && teamSide === 'Team B';
  const cleanId = isTeamB ? `${picked.id}-teamB` : picked.id;

  return {
    ...picked,
    id: cleanId,
    originalDbId: picked.id,
    tileId: originalTileId,
    teamSide: isFfa ? (originalQuestion?.teamSide || currentQuestion?.teamSide || 'ffa') : teamSide
  };
}

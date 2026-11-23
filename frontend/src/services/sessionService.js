/**
 * sessionService.js
 * Centralized service for game sessions management, Supabase persistence,
 * local/offline session fallback, Realtime synchronization, and browser storage.
 */

import { supabase } from '../lib/supabase.js';
import { isFfaSession, restoreFfaSession, normalizeFfaSessionState } from '../features/game/logic/ffaSessionModel.js';

export { isFfaSession, restoreFfaSession, normalizeFfaSessionState };

export const SESSION_STORAGE_KEY = 'men_kada_active_session';
export const VIEW_STORAGE_KEY = 'men_kada_current_view';

/**
 * Whitelist of valid persistent columns in the Supabase `game_sessions` table.
 * Used to filter out transient RPC action parameters (such as award_points, winner_team, etc.)
 * before sending direct table updates to avoid PostgREST PGRST204 (status 400) schema errors.
 */
export const VALID_GAME_SESSION_COLUMNS = Object.freeze(new Set([
  'round_id',
  'team_a_name',
  'team_b_name',
  'team_a_score',
  'team_b_score',
  'team_a_cards',
  'team_b_cards',
  'current_turn',
  'used_questions',
  'used_tiles',
  'status'
]));

/**
 * Sanitizes an update payload to retain only columns that exist in `game_sessions`.
 * 
 * @param {Object} payload
 * @returns {Object} Clean payload containing only persistent table columns
 */
export function sanitizeGameSessionPayload(payload) {
  if (!payload || typeof payload !== 'object') return {};
  const clean = {};
  for (const [key, val] of Object.entries(payload)) {
    if (VALID_GAME_SESSION_COLUMNS.has(key)) {
      clean[key] = val;
    }
  }
  return clean;
}

/**
 * Determines whether a session ID represents a local (offline or guest) session.
 * 
 * @param {string|number|null|undefined} id
 * @returns {boolean}
 */
export function isLocalSession(id) {
  return !id || String(id).startsWith('local-');
}

/**
 * Creates an in-memory local game session object for offline or unauthenticated gameplay.
 * 
 * @param {Object} params
 * @param {string} [params.teamA]
 * @param {string} [params.teamB]
 * @param {string[]} [params.cardsA]
 * @param {string[]} [params.cardsB]
 * @param {string[]} [params.selectedCategories]
 * @param {number} [params.roundId]
 * @returns {Object}
 */
export function createLocalSession({
  teamA = 'فريق قاسيون',
  teamB = 'فريق بردى',
  cardsA = ['swap', 'expert', 'double'],
  cardsB = ['swap', 'expert', 'double'],
  selectedCategories = [],
  roundId = 1
} = {}) {
  const cleanTeamA = (typeof teamA === 'string' && teamA.trim()) ? teamA.trim() : 'فريق قاسيون';
  const cleanTeamB = (typeof teamB === 'string' && teamB.trim()) ? teamB.trim() : 'فريق بردى';
  return {
    id: 'local-' + Date.now(),
    team_a_name: cleanTeamA,
    team_b_name: cleanTeamB,
    team_a_cards: cardsA,
    team_b_cards: cardsB,
    current_turn: 'Team A',
    team_a_score: 0,
    team_b_score: 0,
    used_questions: [],
    used_tiles: [],
    round_id: roundId,
    selected_categories: selectedCategories,
    status: 'active'
  };
}

export const SESSION_SECRET_PREFIX = 'men_kada_secret_';

/**
 * Saves the session authorization token into browser sessionStorage.
 * 
 * @param {string|number} sessionId 
 * @param {string} secret 
 */
export function saveSessionSecret(sessionId, secret) {
  try {
    if (typeof sessionStorage !== 'undefined' && sessionId && secret) {
      sessionStorage.setItem(`${SESSION_SECRET_PREFIX}${sessionId}`, String(secret));
    }
  } catch (e) {
    console.warn('sessionStorage secret save warning:', e);
  }
}

/**
 * Retrieves the session authorization token from sessionStorage.
 * 
 * @param {string|number} sessionId 
 * @returns {string|null}
 */
export function getSessionSecret(sessionId) {
  try {
    if (typeof sessionStorage !== 'undefined' && sessionId) {
      const direct = sessionStorage.getItem(`${SESSION_SECRET_PREFIX}${sessionId}`);
      if (direct) return direct;
    }
    // Fallback: check active session in sessionStorage
    if (typeof sessionStorage !== 'undefined') {
      const activeStr = sessionStorage.getItem('men_kada_active_session');
      if (activeStr) {
        const active = JSON.parse(activeStr);
        if (active && (active.id === sessionId || !sessionId)) {
          return active._hostSecret || active._teamAToken || active._teamBToken || null;
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Clears the session authorization token from sessionStorage.
 * 
 * @param {string|number} sessionId 
 */
export function clearSessionSecret(sessionId) {
  try {
    if (typeof sessionStorage !== 'undefined' && sessionId) {
      sessionStorage.removeItem(`${SESSION_SECRET_PREFIX}${sessionId}`);
    }
  } catch {
    // ignore
  }
}

/**
 * Creates a game session, attempting Supabase secure backend RPC first,
 * falling back to direct insertion or local session on failure or offline status.
 * 
 * @param {Object} params
 * @param {string} [params.teamA]
 * @param {string} [params.teamB]
 * @param {string[]} [params.cardsA]
 * @param {string[]} [params.cardsB]
 * @param {string[]} [params.selectedCategories]
 * @param {string} [_gameName]
 * @returns {Promise<Object>}
 */
export async function createGameSession({
  teamA,
  teamB,
  cardsA,
  cardsB,
  selectedCategories = [],
  _gameName
}) {
  const cleanTeamA = (typeof teamA === 'string' && teamA.trim()) ? teamA.trim() : 'فريق قاسيون';
  const cleanTeamB = (typeof teamB === 'string' && teamB.trim()) ? teamB.trim() : 'فريق بردى';
  const fallback = createLocalSession({ teamA: cleanTeamA, teamB: cleanTeamB, cardsA, cardsB, selectedCategories });

  try {
    // Attempt secure backend RPC to atomically generate session and host secret
    if (typeof supabase?.rpc === 'function') {
      const { data: rpcData, error: rpcError } = await supabase.rpc('create_secure_game_session', {
        p_team_a_name: cleanTeamA,
        p_team_b_name: cleanTeamB,
        p_team_a_cards: cardsA,
        p_team_b_cards: cardsB,
        p_selected_categories: selectedCategories
      });

      if (!rpcError && rpcData?.session?.id) {
        if (rpcData.host_secret) {
          saveSessionSecret(rpcData.session.id, rpcData.host_secret);
        }
        return {
          ...rpcData.session,
          _hostSecret: rpcData.host_secret,
          _teamAToken: rpcData.team_a_token,
          _teamBInviteToken: rpcData.team_b_invite_token,
          selected_categories: selectedCategories
        };
      }
    }

    // Direct insert fallback (with initial scores forced to 0 for RLS compliance)
    const { data, error } = await supabase
      .from('game_sessions')
      .insert([
        {
          team_a_name: cleanTeamA,
          team_b_name: cleanTeamB,
          team_a_cards: cardsA,
          team_b_cards: cardsB,
          current_turn: 'Team A',
          team_a_score: 0,
          team_b_score: 0,
          used_questions: [],
          round_id: 1,
          status: 'active'
        }
      ])
      .select()
      .single();

    if (error) {
      console.warn('Supabase session insertion warning, falling back to local session:', error);
      return fallback;
    }

    return { ...data, selected_categories: selectedCategories };
  } catch (err) {
    console.error('Session creation error, falling back to local session:', err);
    return fallback;
  }
}

/**
 * Joins an existing game session from another device or window,
 * claiming a participant team token if a valid invite token is provided.
 * 
 * @param {string|number} sessionId 
 * @param {string|null} [inviteToken=null]
 * @param {Object} [customClient=null]
 * @returns {Promise<Object|null>}
 */
export async function joinGameSession(sessionId, inviteToken = null, customClient = null) {
  if (isLocalSession(sessionId)) return null;

  const client = customClient || supabase;
  const existingSecret = getSessionSecret(sessionId);

  try {
    if (typeof client?.rpc === 'function') {
      const { data, error } = await client.rpc('join_secure_game_session', {
        p_session_id: sessionId,
        p_invite_token: inviteToken,
        p_player_token: existingSecret || null
      });

      if (!error && data?.session) {
        if (data.player_token) {
          saveSessionSecret(sessionId, data.player_token);
        }
        return {
          ...data.session,
          _playerToken: data.player_token,
          _role: data.role
        };
      }
    }

    // Direct read fallback
    const { data: directData, error: directError } = await client
      .from('game_sessions')
      .select()
      .eq('id', sessionId)
      .single();

    if (!directError && directData) {
      return directData;
    }
    return null;
  } catch (err) {
    console.warn('Failed to join game session:', err);
    return null;
  }
}

/**
 * Submits an authorized game action to the trusted PostgreSQL backend RPC.
 * Validates session token, bounds checks, turn sequence, and score integrity.
 * 
 * @param {string|number} sessionId 
 * @param {string} action 'ANSWER_QUESTION' | 'USE_CARD' | 'SWAP_QUESTION' | 'SWITCH_TURN' | 'ADJUST_SCORE' | 'FINISH_GAME' | 'SYNC_STATE'
 * @param {Object} payload 
 * @param {Object} [customClient=null] 
 * @returns {Promise<{ success: boolean, session?: Object, error?: any }>}
 */
export async function submitSecureAction(sessionId, action, payload = {}, customClient = null) {
  if (isLocalSession(sessionId)) return { success: true };

  const client = customClient || supabase;
  const token = payload.token || getSessionSecret(sessionId) || '';

  try {
    if (typeof client?.rpc === 'function') {
      const { data, error } = await client.rpc('submit_game_action', {
        p_session_id: sessionId,
        p_token: token,
        p_action: action,
        p_payload: payload
      });

      if (error) {
        console.warn(`Secure game action ${action} failed:`, error);
        return { success: false, error };
      }
      return { success: true, session: data };
    }
    return { success: false, error: new Error('RPC client unavailable') };
  } catch (err) {
    console.warn('Network error during secure action submission:', err);
    return { success: false, error: err };
  }
}

/**
 * Updates an active session in Supabase if it's a remote session.
 * Automatically sanitizes used_questions to numeric array for database integrity.
 * Routes to secure RPC backend when available, maintaining compatibility.
 * 
 * @param {string|number} sessionId
 * @param {Object} updates
 * @param {Object} [customClient] Optional client override for testing or custom scope
 * @returns {Promise<boolean>}
 */
export async function updateGameSession(sessionId, updates = {}, customClient = null) {
  if (isLocalSession(sessionId)) return true;

  const client = customClient || supabase;

  try {
    const payload = { ...updates };

    // Format used_questions to numeric IDs if present
    if (Array.isArray(payload.used_questions)) {
      payload.used_questions = payload.used_questions
        .map(id => typeof id === 'number' ? id : parseInt(String(id).replace(/[^0-9]/g, ''), 10))
        .filter(n => !isNaN(n));
    }

    // Format question_id to numeric integer if present
    if (payload.question_id !== undefined && payload.question_id !== null) {
      const parsedQid = typeof payload.question_id === 'number'
        ? payload.question_id
        : parseInt(String(payload.question_id).replace(/[^0-9]/g, ''), 10);
      payload.question_id = Number.isFinite(parsedQid) ? parsedQid : null;
    }

    // If client supports RPC and is the production Supabase client, prioritize secure action submission
    if (typeof client?.rpc === 'function') {
      let action = 'SYNC_STATE';
      if (payload.status === 'finished') {
        action = 'FINISH_GAME';
      } else if (payload.tile_id || (payload.question_id && payload.points !== undefined)) {
        action = 'ANSWER_QUESTION';
      } else if (payload.card_id && payload.team_side) {
        action = 'USE_CARD';
      } else if (payload.team_a_cards || payload.team_b_cards) {
        action = 'SYNC_STATE';
      } else if (payload.current_turn && Object.keys(payload).length === 1) {
        action = 'SWITCH_TURN';
      } else if ((payload.team_a_score !== undefined || payload.team_b_score !== undefined) && !payload.used_tiles) {
        action = 'ADJUST_SCORE';
      } else {
        action = 'SYNC_STATE';
      }

      const res = await submitSecureAction(sessionId, action, payload, client);
      if (res.success) {
        return true;
      }
    }

    // Direct table update (fallback for mock test clients or unmigrated environments)
    // Sanitize payload to only existing columns in game_sessions to prevent PostgREST PGRST204 errors
    const cleanPayload = sanitizeGameSessionPayload(payload);
    if (Object.keys(cleanPayload).length === 0) {
      return true;
    }

    const { error } = await client
      .from('game_sessions')
      .update(cleanPayload)
      .eq('id', sessionId);

    if (error) {
      // Graceful fallback if remote database schema has not yet applied the used_tiles migration (PGRST204)
      if (error.code === 'PGRST204' && 'used_tiles' in cleanPayload) {
        const { used_tiles: _omitted, ...fallbackPayload } = cleanPayload;
        const retryResult = await client
          .from('game_sessions')
          .update(fallbackPayload)
          .eq('id', sessionId);
        if (!retryResult.error) {
          console.warn('Remote session updated without used_tiles (pending database schema migration)');
          return true;
        }
      }
      console.warn('Remote session update warning:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('Network error during session update:', err);
    return false;
  }
}

/**
 * Subscribes to Realtime UPDATE events for a remote session.
 * Returns an unsubscribe callback for clean unmounting.
 * 
 * @param {string|number} sessionId
 * @param {(updatedSession: Object) => void} onUpdate
 * @returns {() => void} Unsubscribe function
 */
export function subscribeToSession(sessionId, onUpdate) {
  if (isLocalSession(sessionId)) {
    return () => {};
  }

  try {
    const channel = supabase
      .channel(`public:game_sessions:id=eq.${sessionId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'game_sessions',
          filter: `id=eq.${sessionId}`,
        },
        (payload) => {
          if (payload?.new && typeof onUpdate === 'function') {
            onUpdate(payload.new);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  } catch (err) {
    console.warn('Realtime subscription failed:', err);
    return () => {};
  }
}

/**
 * Persists session state to sessionStorage for recovery after page reload.
 * Preserves the active match session when visiting administrative views ('admin').
 * 
 * @param {Object|null} session
 * @param {string} currentView
 */
export function saveSessionToStorage(session, currentView) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (currentView === 'game' && session) {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      sessionStorage.setItem(VIEW_STORAGE_KEY, 'game');
    } else if (currentView === 'admin' && session) {
      // Retain active match session while administrator manages questions
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      sessionStorage.setItem(VIEW_STORAGE_KEY, 'admin');
    } else {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
      sessionStorage.removeItem(VIEW_STORAGE_KEY);
    }
  } catch (e) {
    console.warn('sessionStorage sync warning:', e);
  }
}

/**
 * Retrieves the stored session from sessionStorage if available.
 * 
 * @returns {{ session: Object|null, view: string }}
 */
export function getStoredSession() {
  try {
    if (typeof sessionStorage === 'undefined') return { session: null, view: 'landing' };
    const savedView = sessionStorage.getItem(VIEW_STORAGE_KEY);
    const savedSession = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if ((savedView === 'game' || savedView === 'admin') && savedSession) {
      const parsed = JSON.parse(savedSession);
      const session = isFfaSession(parsed) ? restoreFfaSession(parsed) : parsed;
      return { session, view: savedView };
    }
  } catch {
    // sessionStorage unavailable
  }
  return { session: null, view: 'landing' };
}

/**
 * Clears active session from sessionStorage.
 */
export function clearStoredSession() {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const saved = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed?.id) clearSessionSecret(parsed.id);
      } catch {
        // ignore
      }
    }
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    sessionStorage.removeItem(VIEW_STORAGE_KEY);
  } catch {
    // ignore
  }
}

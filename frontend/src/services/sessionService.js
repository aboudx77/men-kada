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
  return {
    id: 'local-' + Date.now(),
    team_a_name: teamA || 'فريق قاسيون',
    team_b_name: teamB || 'فريق بردى',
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

/**
 * Creates a game session, attempting Supabase remote insertion first,
 * and seamlessly falling back to a local session on failure or offline status.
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
  const fallback = createLocalSession({ teamA, teamB, cardsA, cardsB, selectedCategories });

  try {
    const { data, error } = await supabase
      .from('game_sessions')
      .insert([
        {
          team_a_name: teamA || 'فريق قاسيون',
          team_b_name: teamB || 'فريق بردى',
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
 * Updates an active session in Supabase if it's a remote session.
 * Automatically sanitizes used_questions to numeric array for database integrity.
 * 
 * @param {string|number} sessionId
 * @param {Object} updates
 * @returns {Promise<boolean>}
 */
export async function updateGameSession(sessionId, updates = {}) {
  if (isLocalSession(sessionId)) return true;

  try {
    const payload = { ...updates };

    // Format used_questions to numeric IDs if present
    if (Array.isArray(payload.used_questions)) {
      payload.used_questions = payload.used_questions
        .map(id => typeof id === 'number' ? id : parseInt(String(id).replace(/[^0-9]/g, ''), 10))
        .filter(n => !isNaN(n));
    }

    const { error } = await supabase
      .from('game_sessions')
      .update(payload)
      .eq('id', sessionId);

    if (error) {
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
    if (savedView === 'game' && savedSession) {
      const parsed = JSON.parse(savedSession);
      const session = isFfaSession(parsed) ? restoreFfaSession(parsed) : parsed;
      return { session, view: 'game' };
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
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    sessionStorage.removeItem(VIEW_STORAGE_KEY);
  } catch {
    // ignore
  }
}

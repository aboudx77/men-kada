/**
 * adminRouting.js
 * Centralized, pure routing logic and session-storage helpers for administrative views.
 * 
 * Provides deterministic view transitions between match/landing views and the
 * administrative panel (#/admin), preserving active gameplay sessions and
 * navigation history across direct opens, in-app transitions, and browser back/forward.
 */

export const PREV_ADMIN_VIEW_STORAGE_KEY = 'men_kada_prev_admin_view';

/**
 * Resolves the initial active view, prioritizing the window location hash
 * over any stored session view.
 * 
 * @param {string} [hash=''] - Current window location hash
 * @param {string} [storedView='landing'] - View restored from session storage
 * @returns {string} Initial view identifier
 */
export function resolveInitialView(hash = '', storedView = 'landing') {
  if (typeof hash === 'string' && hash.startsWith('#/admin')) {
    return 'admin';
  }
  return storedView || 'landing';
}

/**
 * Computes the view transition resulting from a window location hash change.
 * Pure and deterministic function without side-effects.
 * 
 * @param {Object} params
 * @param {string} [params.hash=''] - Current window location hash
 * @param {string} params.currentView - Active view identifier
 * @param {string|null} [params.previousView=null] - View active before entering admin
 * @param {string} [params.fallbackView='landing'] - Fallback view if no previous view exists
 * @returns {{ nextView: string, nextPreviousView: string|null }}
 */
export function computeHashViewTransition({
  hash = '',
  currentView,
  previousView = null,
  fallbackView = 'landing'
}) {
  const isAdminRoute = typeof hash === 'string' && hash.startsWith('#/admin');

  if (isAdminRoute) {
    return {
      nextView: 'admin',
      nextPreviousView: currentView !== 'admin' ? currentView : previousView
    };
  }

  // Exiting admin route when hash no longer points to #/admin
  if (currentView === 'admin') {
    const target = (previousView && previousView !== 'admin')
      ? previousView
      : (fallbackView || 'landing');
    return {
      nextView: target,
      nextPreviousView: null
    };
  }

  // Non-admin route changes do not modify view state
  return {
    nextView: currentView,
    nextPreviousView: previousView
  };
}

/**
 * Safely retrieves the stored previous admin view from sessionStorage.
 * 
 * @returns {string|null}
 */
export function getStoredPreviousAdminView() {
  try {
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage.getItem(PREV_ADMIN_VIEW_STORAGE_KEY) || null;
    }
  } catch {
    // sessionStorage unavailable or restricted
  }
  return null;
}

/**
 * Safely persists the previous admin view to sessionStorage.
 * 
 * @param {string|null} view
 */
export function setStoredPreviousAdminView(view) {
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (view) {
        sessionStorage.setItem(PREV_ADMIN_VIEW_STORAGE_KEY, view);
      } else {
        sessionStorage.removeItem(PREV_ADMIN_VIEW_STORAGE_KEY);
      }
    }
  } catch {
    // sessionStorage unavailable or restricted
  }
}

/**
 * Safely clears the stored previous admin view from sessionStorage.
 */
export function clearStoredPreviousAdminView() {
  setStoredPreviousAdminView(null);
}

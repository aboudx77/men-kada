import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// =============================================================================
// Mock Browser Environment for Node Test Runner
// =============================================================================

const memoryStorage = new Map();
if (typeof globalThis.sessionStorage === 'undefined') {
  globalThis.sessionStorage = {
    getItem: (key) => memoryStorage.get(key) ?? null,
    setItem: (key, val) => memoryStorage.set(key, String(val)),
    removeItem: (key) => memoryStorage.delete(key),
    clear: () => memoryStorage.clear()
  };
}

// =============================================================================
// Import Production Functions Directly from adminRouting.js
// =============================================================================

import {
  PREV_ADMIN_VIEW_STORAGE_KEY,
  resolveInitialView,
  computeHashViewTransition,
  getStoredPreviousAdminView,
  setStoredPreviousAdminView,
  clearStoredPreviousAdminView
} from '../features/admin/adminRouting.js';

// =============================================================================
// Test Suite 1: Source Code & Architectural Integrity in App.jsx
// =============================================================================

test('App.jsx Integrity: Imports production routing helpers from adminRouting module', () => {
  const appSource = fs.readFileSync(new URL('../App.jsx', import.meta.url), 'utf8');

  // Verify functions are imported from the dedicated module
  assert.ok(
    appSource.includes("from './features/admin/adminRouting"),
    'App.jsx must import from ./features/admin/adminRouting'
  );
  assert.ok(
    appSource.includes('resolveInitialView'),
    'App.jsx must import and use resolveInitialView'
  );
  assert.ok(
    appSource.includes('computeHashViewTransition'),
    'App.jsx must import and use computeHashViewTransition'
  );

  // Verify functions are NOT duplicated as local declarations in App.jsx
  assert.equal(
    appSource.includes('function resolveInitialView'),
    false,
    'App.jsx must not declare duplicate resolveInitialView'
  );
  assert.equal(
    appSource.includes('function computeHashViewTransition'),
    false,
    'App.jsx must not declare duplicate computeHashViewTransition'
  );

  // Verify state initialization reads window.location.hash directly
  assert.ok(
    appSource.includes('resolveInitialView(initialHash, getStoredSession().view)'),
    'AppContent must initialize currentView directly from hash via resolveInitialView'
  );

  // Verify handleHashChange delegates to computeHashViewTransition
  assert.ok(
    appSource.includes('computeHashViewTransition('),
    'handleHashChange must use computeHashViewTransition'
  );

  // Verify clean cleanup in useEffect
  assert.ok(
    appSource.includes("window.removeEventListener('hashchange', handleHashChange)"),
    'useEffect must cleanly unregister hashchange listener'
  );
});

test('App.jsx Integrity: State updaters are pure without embedded storage side effects', () => {
  const appSource = fs.readFileSync(new URL('../App.jsx', import.meta.url), 'utf8');

  // Ensure setCurrentView is not used with an updater function that calls setState or sessionStorage
  const functionalUpdaterMatch = appSource.match(/setCurrentView\s*\(\s*\(\s*\w+\s*\)\s*=>/);
  assert.equal(
    functionalUpdaterMatch,
    null,
    'setCurrentView should use direct value updates, avoiding side effects inside functional updaters'
  );
});

// =============================================================================
// Test Suite 2: Direct Open via #/admin (Production resolveInitialView)
// =============================================================================

test('Initial Resolution: Direct load with #/admin resolves immediately to admin view', () => {
  const view = resolveInitialView('#/admin', 'landing');
  assert.equal(view, 'admin');
});

test('Initial Resolution: Direct load with #/admin/questions subpath resolves to admin view', () => {
  const view = resolveInitialView('#/admin/questions', 'landing');
  assert.equal(view, 'admin');
});

test('Initial Resolution: Direct load with #/admin overrides stored landing view', () => {
  const view = resolveInitialView('#/admin', 'landing');
  assert.equal(view, 'admin');
});

test('Initial Resolution: Direct load with #/admin overrides active stored game view on startup', () => {
  const view = resolveInitialView('#/admin', 'game');
  assert.equal(view, 'admin');
});

test('Initial Resolution: Direct load without hash preserves stored session view (game)', () => {
  const view = resolveInitialView('', 'game');
  assert.equal(view, 'game');
});

test('Initial Resolution: Direct load without hash preserves stored session view (setup)', () => {
  const view = resolveInitialView('', 'setup');
  assert.equal(view, 'setup');
});

test('Initial Resolution: Direct load without hash and without stored session defaults to landing', () => {
  const viewNull = resolveInitialView('', null);
  assert.equal(viewNull, 'landing');

  const viewEmpty = resolveInitialView('', '');
  assert.equal(viewEmpty, 'landing');
});

test('Initial Resolution: Direct load with non-admin hash returns stored view or landing', () => {
  const viewSection = resolveInitialView('#how-to-play-section', 'landing');
  assert.equal(viewSection, 'landing');

  const viewGameSection = resolveInitialView('#tactical-cards', 'game');
  assert.equal(viewGameSection, 'game');
});

// =============================================================================
// Test Suite 3: Transition from Main / Game Views to Admin (Production computeHashViewTransition)
// =============================================================================

test('Transition In: Transition from landing to admin when hash changes to #/admin', () => {
  const transition = computeHashViewTransition({
    hash: '#/admin',
    currentView: 'landing',
    previousView: null,
    fallbackView: 'landing'
  });

  assert.equal(transition.nextView, 'admin');
  assert.equal(transition.nextPreviousView, 'landing');
});

test('Transition In: Transition from active game to admin preserves game as previous view', () => {
  const transition = computeHashViewTransition({
    hash: '#/admin',
    currentView: 'game',
    previousView: null,
    fallbackView: 'game'
  });

  assert.equal(transition.nextView, 'admin');
  assert.equal(transition.nextPreviousView, 'game');
});

test('Transition In: Transition from setup to admin preserves setup as previous view', () => {
  const transition = computeHashViewTransition({
    hash: '#/admin',
    currentView: 'setup',
    previousView: null,
    fallbackView: 'landing'
  });

  assert.equal(transition.nextView, 'admin');
  assert.equal(transition.nextPreviousView, 'setup');
});

// =============================================================================
// Test Suite 4: Repeated Transitions and History Preservation
// =============================================================================

test('History Preservation: Sub-path change within admin (#/admin -> #/admin/questions) keeps original previous view', () => {
  const transition = computeHashViewTransition({
    hash: '#/admin/questions',
    currentView: 'admin',
    previousView: 'game',
    fallbackView: 'game'
  });

  assert.equal(transition.nextView, 'admin');
  assert.equal(transition.nextPreviousView, 'game', 'Must NOT overwrite previous view with admin!');
});

test('History Preservation: Repeated transitions within admin do not corrupt previous view', () => {
  // First step: into admin from setup
  const step1 = computeHashViewTransition({
    hash: '#/admin',
    currentView: 'setup',
    previousView: null
  });
  assert.equal(step1.nextView, 'admin');
  assert.equal(step1.nextPreviousView, 'setup');

  // Second step: user clicks a sub-route inside admin (#/admin/import)
  const step2 = computeHashViewTransition({
    hash: '#/admin/import',
    currentView: step1.nextView,
    previousView: step1.nextPreviousView
  });
  assert.equal(step2.nextView, 'admin');
  assert.equal(step2.nextPreviousView, 'setup');

  // Third step: user clicks another sub-route (#/admin/export)
  const step3 = computeHashViewTransition({
    hash: '#/admin/export',
    currentView: step2.nextView,
    previousView: step2.nextPreviousView
  });
  assert.equal(step3.nextView, 'admin');
  assert.equal(step3.nextPreviousView, 'setup');
});

// =============================================================================
// Test Suite 5: Exiting Admin when Hash Changes Away from #/admin
// =============================================================================

test('Transition Out: Exiting admin when hash is cleared restores previous landing view', () => {
  const transition = computeHashViewTransition({
    hash: '',
    currentView: 'admin',
    previousView: 'landing',
    fallbackView: 'landing'
  });

  assert.equal(transition.nextView, 'landing');
  assert.equal(transition.nextPreviousView, null);
});

test('Transition Out: Exiting admin when hash is cleared restores active game session view', () => {
  const transition = computeHashViewTransition({
    hash: '',
    currentView: 'admin',
    previousView: 'game',
    fallbackView: 'game'
  });

  assert.equal(transition.nextView, 'game');
  assert.equal(transition.nextPreviousView, null);
});

test('Transition Out: Exiting admin when opened directly without previous view falls back safely', () => {
  const transitionWithGameSession = computeHashViewTransition({
    hash: '',
    currentView: 'admin',
    previousView: null,
    fallbackView: 'game'
  });
  assert.equal(transitionWithGameSession.nextView, 'game');

  const transitionWithoutSession = computeHashViewTransition({
    hash: '',
    currentView: 'admin',
    previousView: null,
    fallbackView: 'landing'
  });
  assert.equal(transitionWithoutSession.nextView, 'landing');
});

// =============================================================================
// Test Suite 6: Navigation Preservation for Non-Admin Routes
// =============================================================================

test('Preservation: Non-admin hash changes do not disturb active game view', () => {
  const transition = computeHashViewTransition({
    hash: '#section-score',
    currentView: 'game',
    previousView: null,
    fallbackView: 'landing'
  });

  assert.equal(transition.nextView, 'game');
  assert.equal(transition.nextPreviousView, null);
});

test('Preservation: Non-admin hash changes do not disturb setup view', () => {
  const transition = computeHashViewTransition({
    hash: '',
    currentView: 'setup',
    previousView: null,
    fallbackView: 'landing'
  });

  assert.equal(transition.nextView, 'setup');
});

test('Preservation: Non-admin hash changes do not disturb landing view', () => {
  const transition = computeHashViewTransition({
    hash: '#how-to-play',
    currentView: 'landing',
    previousView: null,
    fallbackView: 'landing'
  });

  assert.equal(transition.nextView, 'landing');
});

// =============================================================================
// Test Suite 7: Storage Persistence Helpers
// =============================================================================

test('Storage Helpers: setStoredPreviousAdminView and getStoredPreviousAdminView persist correctly', () => {
  memoryStorage.clear();

  setStoredPreviousAdminView('game');
  assert.equal(getStoredPreviousAdminView(), 'game');
  assert.equal(memoryStorage.get(PREV_ADMIN_VIEW_STORAGE_KEY), 'game');

  setStoredPreviousAdminView('setup');
  assert.equal(getStoredPreviousAdminView(), 'setup');

  clearStoredPreviousAdminView();
  assert.equal(getStoredPreviousAdminView(), null);
  assert.equal(memoryStorage.get(PREV_ADMIN_VIEW_STORAGE_KEY), undefined);
});

// =============================================================================
// Test Suite 8: Pure Function Verification (No Side Effects)
// =============================================================================

test('Purity: computeHashViewTransition does not mutate inputs or external storage', () => {
  memoryStorage.clear();
  memoryStorage.set('sentinel', 'immutable');

  const input = {
    hash: '#/admin',
    currentView: 'game',
    previousView: null,
    fallbackView: 'game'
  };
  Object.freeze(input);

  const result = computeHashViewTransition(input);

  assert.equal(result.nextView, 'admin');
  assert.equal(result.nextPreviousView, 'game');
  assert.equal(memoryStorage.get('sentinel'), 'immutable');
  assert.equal(memoryStorage.size, 1, 'No storage writes should occur during transition calculation');
});

// =============================================================================
// Test Suite 9: Simulated Event Lifecycle & Listener Cleanup
// =============================================================================

test('Lifecycle Simulation: Simulating hashchange dispatch and clean unmount', () => {
  const listeners = new Set();
  const mockWindow = {
    location: { hash: '' },
    addEventListener: (type, handler) => {
      if (type === 'hashchange') listeners.add(handler);
    },
    removeEventListener: (type, handler) => {
      if (type === 'hashchange') listeners.delete(handler);
    }
  };

  let simulatedCurrentView = 'landing';
  let simulatedPrevView = null;

  const handleHashChange = () => {
    const transition = computeHashViewTransition({
      hash: mockWindow.location.hash,
      currentView: simulatedCurrentView,
      previousView: simulatedPrevView,
      fallbackView: 'landing'
    });
    if (transition.nextPreviousView !== simulatedPrevView) {
      simulatedPrevView = transition.nextPreviousView;
    }
    if (transition.nextView !== simulatedCurrentView) {
      simulatedCurrentView = transition.nextView;
    }
  };

  // Mount
  mockWindow.addEventListener('hashchange', handleHashChange);
  assert.equal(listeners.size, 1);

  // Navigate to #/admin
  mockWindow.location.hash = '#/admin';
  handleHashChange();
  assert.equal(simulatedCurrentView, 'admin');
  assert.equal(simulatedPrevView, 'landing');

  // Navigate back to ''
  mockWindow.location.hash = '';
  handleHashChange();
  assert.equal(simulatedCurrentView, 'landing');
  assert.equal(simulatedPrevView, null);

  // Unmount
  mockWindow.removeEventListener('hashchange', handleHashChange);
  assert.equal(listeners.size, 0, 'Listener must be completely unregistered on unmount');
});

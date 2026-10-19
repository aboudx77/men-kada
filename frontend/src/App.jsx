import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import LandingPage from './components/LandingPage';
import SetupPage from './components/SetupPage';
import GameBoard from './components/GameBoard';
import InfoModal from './components/InfoModal';
import Navbar from './components/Navbar';
import MobileDrawer from './components/MobileDrawer';
import RequireAuthModal from './components/RequireAuthModal';
import { useUser, useClerk } from '@clerk/clerk-react';
import {
  createGameSession,
  joinGameSession,
  subscribeToSession,
  saveSessionToStorage,
  getStoredSession,
  clearStoredSession
} from './services/sessionService';
import { createLocalFfaSession } from './features/game/logic/ffaSessionModel';
const AdminQuestionsPage = lazy(() => import('./features/admin/AdminQuestionsPage'));
import {
  resolveInitialView,
  computeHashViewTransition,
  getStoredPreviousAdminView,
  setStoredPreviousAdminView,
  clearStoredPreviousAdminView
} from './features/admin/adminRouting';

function AppContent({ hasClerk, isSignedIn, user, openSignIn: _openSignIn, onLocalLogin }) {
  const [currentView, setCurrentView] = useState(() => {
    const initialHash = (typeof window !== 'undefined') ? window.location.hash : '';
    return resolveInitialView(initialHash, getStoredSession().view);
  });
  const [session, setSession] = useState(() => getStoredSession().session);
  const [previousViewBeforeAdmin, setPreviousViewBeforeAdmin] = useState(() => {
    return getStoredPreviousAdminView();
  });

  // Keep synchronous refs to avoid stale closures in event listeners
  const currentViewRef = useRef(currentView);
  const sessionRef = useRef(session);
  const previousViewBeforeAdminRef = useRef(previousViewBeforeAdmin);

  useEffect(() => {
    currentViewRef.current = currentView;
  }, [currentView]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    previousViewBeforeAdminRef.current = previousViewBeforeAdmin;
  }, [previousViewBeforeAdmin]);

  const [modalState, setModalState] = useState({ isOpen: false, tab: 'rules' });
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Persist session to sessionStorage to recover from accidental page refresh
  useEffect(() => {
    saveSessionToStorage(session, currentView);
  }, [currentView, session]);

  // Subscribe to realtime updates for the session
  useEffect(() => {
    if (!session?.id) return;
    return subscribeToSession(session.id, setSession);
  }, [session?.id]);

  // Connect to shared multiplayer session if session ID is provided in URL (?session=UUID)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const urlSessionId = searchParams.get('session');
      const urlInviteToken = searchParams.get('invite');
      if (urlSessionId && (!sessionRef.current || sessionRef.current.id !== urlSessionId)) {
        joinGameSession(urlSessionId, urlInviteToken).then((joined) => {
          if (joined) {
            setSession(joined);
            setCurrentView('game');
            if (urlInviteToken && typeof window !== 'undefined' && window.history?.replaceState) {
              const cleanUrl = `${window.location.pathname}?session=${encodeURIComponent(urlSessionId)}`;
              window.history.replaceState({}, document.title, cleanUrl);
            }
          }
        });
      }
    } catch {
      // URL parsing failed or unavailable
    }
  }, []);

  const [pendingGameConfig, setPendingGameConfig] = useState(null);

  const executeStartGame = useCallback(async (teamA, teamB, cardsA, cardsB, selectedCategories, gameName) => {
    const newSession = await createGameSession({
      teamA,
      teamB,
      cardsA,
      cardsB,
      selectedCategories,
      _gameName: gameName
    });
    setSession(newSession);
    setCurrentView('game');
  }, []);

  const executeStartFfaGame = useCallback(async (config) => {
    const newSession = createLocalFfaSession({
      players: config.players,
      selectedCategories: config.selectedCategories,
      gameName: config.gameName,
      firstPlayerSelectionMethod: config.firstPlayerSelectionMethod,
      starterPlayerId: config.starterPlayerId
    });
    setSession(newSession);
    setCurrentView('game');
  }, []);

  // Auto-launch match when user completes sign in
  useEffect(() => {
    if (!isSignedIn || !pendingGameConfig) return;
    const cfg = pendingGameConfig;
    const t = setTimeout(() => {
      setPendingGameConfig(null);
      setAuthModalOpen(false);
      if (cfg.gameMode === 'ffa') {
        executeStartFfaGame(cfg);
      } else {
        executeStartGame(cfg.teamA, cfg.teamB, cfg.cardsA, cfg.cardsB, cfg.selectedCategories, cfg.gameName);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [isSignedIn, pendingGameConfig, executeStartGame, executeStartFfaGame]);

  // Handle hash route changes (e.g. #/admin or #/admin/questions)
  const handleHashChange = useCallback(() => {
    const hash = (typeof window !== 'undefined') ? window.location.hash : '';
    const activeCurrentView = currentViewRef.current;
    const storedPrev = getStoredPreviousAdminView();
    const activePrevView = storedPrev || previousViewBeforeAdminRef.current;
    const activeSession = sessionRef.current;

    const transition = computeHashViewTransition({
      hash,
      currentView: activeCurrentView,
      previousView: activePrevView,
      fallbackView: activeSession ? 'game' : 'landing'
    });

    // If neither view nor previous view changes, return early
    if (transition.nextView === activeCurrentView && transition.nextPreviousView === activePrevView) {
      return;
    }

    // 1. Update previousView state and storage OUTSIDE the updater if it changed
    if (transition.nextPreviousView !== activePrevView) {
      previousViewBeforeAdminRef.current = transition.nextPreviousView;
      setPreviousViewBeforeAdmin(transition.nextPreviousView);
      setStoredPreviousAdminView(transition.nextPreviousView);
    }

    // 2. Update currentView state if it changed (pure value update)
    if (transition.nextView !== activeCurrentView) {
      currentViewRef.current = transition.nextView;
      setCurrentView(transition.nextView);
    }
  }, []);

  // Register hashchange listener once on mount and unregister on unmount
  useEffect(() => {
    handleHashChange();
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [handleHashChange]);

  const openRules = () => setModalState({ isOpen: true, tab: 'rules' });
  const openCards = () => setModalState({ isOpen: true, tab: 'cards' });
  const closeModal = () => setModalState({ isOpen: false, tab: 'rules' });

  // Allow everyone to freely explore setup, select categories, and choose cards
  const startSetup = () => {
    setCurrentView('setup');
  };

  const handleAdminBack = useCallback(() => {
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#/admin')) {
      window.location.hash = '';
      return;
    }
    // Fallback if hash is already empty
    const prev = previousViewBeforeAdminRef.current || getStoredPreviousAdminView();
    const fallback = sessionRef.current ? 'game' : 'landing';
    const target = (prev && prev !== 'admin') ? prev : fallback;
    clearStoredPreviousAdminView();
    previousViewBeforeAdminRef.current = null;
    setPreviousViewBeforeAdmin(null);
    currentViewRef.current = target;
    setCurrentView(target);
  }, []);

  const goHome = useCallback(() => {
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#/admin')) {
      window.location.hash = '';
    }
    clearStoredPreviousAdminView();
    previousViewBeforeAdminRef.current = null;
    setPreviousViewBeforeAdmin(null);
    clearStoredSession();
    sessionRef.current = null;
    setSession(null);
    currentViewRef.current = 'landing';
    setCurrentView('landing');
  }, []);

  const startGame = async (configOrTeamA, teamB, cardsA, cardsB, selectedCategories, gameName) => {
    if (typeof configOrTeamA === 'object' && configOrTeamA !== null && configOrTeamA.gameMode === 'ffa') {
      if (isSignedIn) {
        await executeStartFfaGame(configOrTeamA);
        return;
      }
      setPendingGameConfig(configOrTeamA);
      setAuthModalOpen(true);
      return;
    }
    if (isSignedIn) {
      await executeStartGame(configOrTeamA, teamB, cardsA, cardsB, selectedCategories, gameName);
      return;
    }
    // Only ask for sign-in when the user actually clicks to start the game
    setPendingGameConfig({ teamA: configOrTeamA, teamB, cardsA, cardsB, selectedCategories, gameName });
    setAuthModalOpen(true);
  };

  const restartMatch = () => {
    clearStoredSession();
    setSession(null);
    setCurrentView('setup');
  };

  const handleNavigateSection = useCallback((sectionId) => {
    if (currentView !== 'landing') {
      setCurrentView('landing');
      setTimeout(() => {
        const el = document.getElementById(sectionId);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 150);
    } else {
      const el = document.getElementById(sectionId);
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }
  }, [currentView]);

  return (
    <div>
      {/* Top Navbar: Hidden during active gameplay and admin page */}
      {currentView !== 'game' && currentView !== 'admin' && (
        <Navbar
          currentView={currentView}
          onGoHome={goHome}
          onStartSetup={startSetup}
          onNavigateSection={handleNavigateSection}
          hasClerk={hasClerk}
          user={user}
          onOpenAuthModal={() => setAuthModalOpen(true)}
          mobileMenuOpen={mobileMenuOpen}
          onToggleMobileMenu={() => setMobileMenuOpen(prev => !prev)}
        />
      )}

      {/* Mobile Navigation Drawer: Hidden in admin mode */}
      {currentView !== 'admin' && (
        <MobileDrawer
          isOpen={mobileMenuOpen}
          onClose={() => setMobileMenuOpen(false)}
          currentView={currentView}
          onGoHome={goHome}
          onStartSetup={startSetup}
          onNavigateSection={handleNavigateSection}
          hasClerk={hasClerk}
          user={user}
          onOpenAuthModal={() => setAuthModalOpen(true)}
        />
      )}

      {/* Standalone Admin Questions Management View */}
      {currentView === 'admin' && (
        <Suspense fallback={
          <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-page)', direction: 'rtl', color: 'var(--syrian-green)', fontSize: '1.2rem', fontWeight: 700 }}>
            جاري تحميل لوحة المشرف...
          </div>
        }>
          <AdminQuestionsPage
            onBack={handleAdminBack}
            hasClerk={hasClerk}
          />
        </Suspense>
      )}

      {/* Dynamic Views */}
      {currentView === 'landing' && (
        <LandingPage 
          onStart={startSetup} 
          onOpenRules={openRules} 
          onOpenCards={openCards} 
        />
      )}

      {currentView === 'setup' && (
        <SetupPage 
          onStartGame={startGame} 
          onBack={goHome} 
        />
      )}

      {currentView === 'game' && session && (
        <GameBoard 
          key={session.id}
          session={session} 
          setSession={setSession} 
          onRestart={restartMatch}
          onOpenRules={openRules}
          onBackToSetup={() => setCurrentView('setup')}
          onExitToHome={goHome}
        />
      )}

      {/* Rules and Cards Modal */}
      <InfoModal 
        isOpen={modalState.isOpen} 
        initialTab={modalState.tab} 
        onClose={closeModal} 
      />

      {/* Require Auth Modal */}
      <RequireAuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        hasClerk={hasClerk}
        onLocalLogin={onLocalLogin}
        onGuestContinue={async (guestName) => {
          if (onLocalLogin) onLocalLogin(guestName || 'ضيف التحدي');
          if (pendingGameConfig) {
            const cfg = pendingGameConfig;
            setPendingGameConfig(null);
            if (cfg.gameMode === 'ffa') {
              await executeStartFfaGame(cfg);
            } else {
              await executeStartGame(cfg.teamA, cfg.teamB, cfg.cardsA, cfg.cardsB, cfg.selectedCategories, cfg.gameName);
            }
          }
        }}
      />
    </div>
  );
}

function ClerkApp(props) {
  const { isSignedIn, user } = useUser();
  const clerk = useClerk();

  return (
    <AppContent
      {...props}
      isSignedIn={isSignedIn}
      user={user}
      openSignIn={() => clerk.openSignIn({})}
    />
  );
}

function NonClerkApp(props) {
  const [localUser, setLocalUser] = useState(() => {
    const saved = localStorage.getItem('men_kada_user');
    return saved ? JSON.parse(saved) : null;
  });

  const handleLocalLogin = (name) => {
    const u = { name };
    localStorage.setItem('men_kada_user', JSON.stringify(u));
    setLocalUser(u);
  };

  return (
    <AppContent
      {...props}
      isSignedIn={!!localUser}
      user={localUser}
      onLocalLogin={handleLocalLogin}
    />
  );
}

function App({ hasClerk }) {
  if (hasClerk) {
    return <ClerkApp hasClerk={true} />;
  }
  return <NonClerkApp hasClerk={false} />;
}

export default App;

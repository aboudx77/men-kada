import { useState, useEffect, useCallback } from 'react';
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
  subscribeToSession,
  saveSessionToStorage,
  getStoredSession,
  clearStoredSession
} from './services/sessionService';
import { createLocalFfaSession } from './features/game/logic/ffaSessionModel';

function AppContent({ hasClerk, isSignedIn, user, openSignIn: _openSignIn, onLocalLogin }) {
  const [currentView, setCurrentView] = useState(() => getStoredSession().view);
  const [session, setSession] = useState(() => getStoredSession().session);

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

  const openRules = () => setModalState({ isOpen: true, tab: 'rules' });
  const openCards = () => setModalState({ isOpen: true, tab: 'cards' });
  const closeModal = () => setModalState({ isOpen: false, tab: 'rules' });

  // Allow everyone to freely explore setup, select categories, and choose cards
  const startSetup = () => {
    setCurrentView('setup');
  };

  const goHome = () => {
    clearStoredSession();
    setSession(null);
    setCurrentView('landing');
  };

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
      {/* Top Navbar: Hidden during active gameplay */}
      {currentView !== 'game' && (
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

      {/* Mobile Navigation Drawer */}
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

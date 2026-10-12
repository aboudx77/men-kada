import React from 'react';
import { Menu, X } from 'lucide-react';
import logoMain from '../assets/logo-transparent.webp';
import { ClerkAuthCorner, FallbackAuthCorner } from './AuthCorner';

/**
 * Top application navigation bar.
 * Provides brand identity, desktop navigation links, authentication corner,
 * and the responsive mobile menu toggle button.
 * 
 * @param {Object} props
 * @param {string} props.currentView - Active view identifier ('landing' | 'setup' | 'game')
 * @param {() => void} props.onGoHome - Handler to navigate to landing page
 * @param {() => void} props.onStartSetup - Handler to start new game setup
 * @param {(sectionId: string) => void} props.onNavigateSection - Handler to scroll to a landing section
 * @param {boolean} props.hasClerk - Whether Clerk authentication is enabled
 * @param {Object|null} props.user - Active user object (for guest/local auth)
 * @param {() => void} props.onOpenAuthModal - Handler to open authentication dialog
 * @param {boolean} props.mobileMenuOpen - State of the mobile navigation drawer
 * @param {() => void} props.onToggleMobileMenu - Handler to toggle mobile drawer visibility
 */
export function Navbar({
  currentView,
  onGoHome,
  onStartSetup,
  onNavigateSection,
  hasClerk,
  user,
  onOpenAuthModal,
  mobileMenuOpen,
  onToggleMobileMenu
}) {
  return (
    <header className="navbar">
      {/* Right: Brand Title & Syrian Logo */}
      <div className="nav-brand" onClick={onGoHome}>
        <img
          src={logoMain}
          alt="مين قدا"
          style={{
            height: '48px',
            width: 'auto',
            objectFit: 'contain',
            cursor: 'pointer'
          }}
        />
      </div>

      {/* Desktop Navigation Links */}
      <nav className="nav-links desktop-nav-links">
        <button 
          type="button"
          className={`nav-item ${currentView === 'landing' ? 'active' : ''}`}
          onClick={onGoHome}
        >
          الرئيسية
        </button>
        <button 
          type="button"
          className={`nav-item ${currentView === 'setup' || currentView === 'game' ? 'active' : ''}`}
          onClick={onStartSetup}
        >
          العب الآن
        </button>
        <button 
          type="button"
          className="nav-item" 
          onClick={() => onNavigateSection('how-to-play-section')}
        >
          طريقة اللعب
        </button>
        <button 
          type="button"
          className="nav-item" 
          onClick={() => onNavigateSection('tactical-cards-section')}
        >
          وسائل المساعدة
        </button>
      </nav>

      {/* Left: Clerk Auth Corner & Mobile Hamburger Button */}
      <div className="nav-actions">
        <div className="desktop-auth-corner">
          {hasClerk ? (
            <ClerkAuthCorner onPromptKey={onOpenAuthModal} />
          ) : (
            <FallbackAuthCorner 
              onOpenAuthModal={onOpenAuthModal} 
              user={user} 
            />
          )}
        </div>

        <button
          type="button"
          className="mobile-hamburger-btn"
          onClick={onToggleMobileMenu}
          aria-label="قائمة الموقع"
          aria-expanded={mobileMenuOpen}
        >
          {mobileMenuOpen ? <X size={26} /> : <Menu size={26} />}
        </button>
      </div>
    </header>
  );
}

export default Navbar;

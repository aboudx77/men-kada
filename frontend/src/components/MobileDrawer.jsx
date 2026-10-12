import React from 'react';
import { Home, Play, BookOpen, Shield, X } from 'lucide-react';
import logoMain from '../assets/logo-transparent.webp';
import { ClerkAuthCorner, FallbackAuthCorner } from './AuthCorner';

/**
 * Mobile responsive navigation drawer.
 * Displays off-canvas menu overlay on mobile screen sizes.
 * 
 * @param {Object} props
 * @param {boolean} props.isOpen - Whether the drawer is currently open
 * @param {() => void} props.onClose - Handler to close the drawer
 * @param {string} props.currentView - Active view identifier ('landing' | 'setup' | 'game')
 * @param {() => void} props.onGoHome - Handler to navigate to landing page
 * @param {() => void} props.onStartSetup - Handler to start new game setup
 * @param {(sectionId: string) => void} props.onNavigateSection - Handler to scroll to a landing section
 * @param {boolean} props.hasClerk - Whether Clerk authentication is enabled
 * @param {Object|null} props.user - Active user object (for guest/local auth)
 * @param {() => void} props.onOpenAuthModal - Handler to open authentication dialog
 */
export function MobileDrawer({
  isOpen,
  onClose,
  currentView,
  onGoHome,
  onStartSetup,
  onNavigateSection,
  hasClerk,
  user,
  onOpenAuthModal
}) {
  if (!isOpen) return null;

  return (
    <div 
      className="mobile-drawer-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div 
        className="mobile-drawer-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mobile-drawer-header">
          <img src={logoMain} alt="مين قدا" className="mobile-drawer-logo" />
          <button
            type="button"
            className="mobile-drawer-close"
            onClick={onClose}
            aria-label="إغلاق القائمة"
          >
            <X size={22} />
          </button>
        </div>

        <div className="mobile-drawer-links">
          <button 
            type="button"
            className={`mobile-drawer-link ${currentView === 'landing' ? 'active' : ''}`}
            onClick={() => {
              onClose();
              onGoHome();
            }}
          >
            <Home size={20} />
            <span>الرئيسية</span>
          </button>

          <button 
            type="button"
            className={`mobile-drawer-link play-highlight ${currentView === 'setup' || currentView === 'game' ? 'active' : ''}`}
            onClick={() => {
              onClose();
              onStartSetup();
            }}
          >
            <Play size={20} />
            <span>العب الآن</span>
          </button>

          <button 
            type="button"
            className="mobile-drawer-link"
            onClick={() => {
              onClose();
              onNavigateSection('how-to-play-section');
            }}
          >
            <BookOpen size={20} />
            <span>طريقة اللعب</span>
          </button>

          <button 
            type="button"
            className="mobile-drawer-link"
            onClick={() => {
              onClose();
              onNavigateSection('tactical-cards-section');
            }}
          >
            <Shield size={20} />
            <span>وسائل المساعدة</span>
          </button>
        </div>

        <div className="mobile-drawer-footer">
          {hasClerk ? (
            <ClerkAuthCorner onPromptKey={() => {
              onClose();
              onOpenAuthModal();
            }} />
          ) : (
            <FallbackAuthCorner 
              onOpenAuthModal={() => {
                onClose();
                onOpenAuthModal();
              }} 
              user={user} 
            />
          )}
        </div>
      </div>
    </div>
  );
}

export default MobileDrawer;

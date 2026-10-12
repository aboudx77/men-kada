import React from 'react';
import { LogIn } from 'lucide-react';
import {
  SignedIn,
  SignedOut,
  SignInButton,
  UserButton,
  useUser
} from '@clerk/clerk-react';

export function ClerkAuthCorner({ onPromptKey: _onPromptKey }) {
  const { user } = useUser();

  return (
    <div className="auth-corner">
      <SignedOut>
        <SignInButton mode="modal">
          <button className="btn-signin">
            <LogIn size={18} />
            <span>دخول</span>
          </button>
        </SignInButton>
      </SignedOut>

      <SignedIn>
        <div className="user-profile-badge">
          <span className="user-name-text">
            {user?.firstName ? `أهلاً، ${user.firstName}` : 'حساب اللاعب'}
          </span>
          <UserButton afterSignOutUrl="/" />
        </div>
      </SignedIn>
    </div>
  );
}

export function FallbackAuthCorner({ onOpenAuthModal, user }) {
  if (user) {
    return (
      <div className="auth-corner">
        <div className="user-profile-badge">
          <span className="user-name-text">{user.name || 'لاعب مسجل'}</span>
          <div style={{
            width: '28px',
            height: '28px',
            borderRadius: '50%',
            background: 'var(--syrian-green)',
            color: 'white',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '0.8rem',
            fontWeight: 800
          }}>
            ✓
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-corner">
      <button className="btn-signin" onClick={onOpenAuthModal}>
        <LogIn size={18} />
        <span>دخول</span>
      </button>
    </div>
  );
}

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import { ClerkProvider } from '@clerk/clerk-react';

const clerkKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY || '';
const hasClerk = Boolean(clerkKey && clerkKey.startsWith('pk_'));

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {hasClerk ? (
      <ClerkProvider publishableKey={clerkKey} afterSignOutUrl="/">
        <App hasClerk={true} />
      </ClerkProvider>
    ) : (
      <App hasClerk={false} />
    )}
  </StrictMode>
);

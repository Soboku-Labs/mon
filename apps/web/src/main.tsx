import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('No #root element to mount into');

/*
 * Refuse to run inside somebody else's page.
 *
 * The header that does this properly, `frame-ancestors`, cannot be set from a
 * `<meta>` tag and this is served from a host that sends no custom headers.
 * So the app checks for itself: framed by another origin, it does not mount —
 * an invisible copy of the sign-in form laid over somebody else's button is
 * the attack, and an app that never renders cannot be clicked.
 *
 * Reading `top.location` across origins throws, which is itself the answer.
 */
function framedByAnotherOrigin(): boolean {
  if (window.top === window.self) return false;
  try {
    return window.top?.location.origin !== window.location.origin;
  } catch {
    return true;
  }
}

if (framedByAnotherOrigin()) {
  root.textContent = 'Mon does not run inside another site. Open it directly.';
} else {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

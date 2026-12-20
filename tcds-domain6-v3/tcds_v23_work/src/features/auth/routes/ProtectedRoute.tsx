import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import { hasPermission } from '../policy/authorizationPolicy';

export function ProtectedRoute({ children, permission }: { children: ReactNode; permission?: string }) {
  const { state, session } = useAuth();
  const location = useLocation();

  // G6-D01: the placeholder is only for the first check, before anyone is signed in. When a signed-in session is
  // re-checked (AuthContext re-runs the bootstrap on every reconnect), the page stays mounted, so it keeps what it
  // holds (a refusal, the camera, a scan waiting for Reconcile Same Scan). The checks below still run on the result:
  // a session that ends goes to sign-in, a restricted one to /auth/restricted. The server authorizes every action.
  if (state === 'bootstrapping' && !session.authenticated) {
    return <div className="flex min-h-[60vh] items-center justify-center" role="status" aria-live="polite"><div className="skeleton h-14 w-56 rounded-2xl" /></div>;
  }

  if (!session.authenticated) return <Navigate to="/" replace state={{ from: location.pathname + location.search }} />;
  if (session.context?.restrictedSession && location.pathname !== '/auth/restricted') return <Navigate to="/auth/restricted" replace />;
  if (permission && !hasPermission(session.context, permission)) return <Navigate to="/dashboard" replace state={{ deniedPermission: permission }} />;

  return <>{children}</>;
}

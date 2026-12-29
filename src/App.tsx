import React from 'react';
import { RouterProvider, useRouter } from './context/RouterContext';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './components/ToastProvider';
import { RealtimeProvider } from './context/RealtimeContext';
import { ThemeProvider } from './context/ThemeContext';
import { PublicSite } from './pages/PublicSite';
import { LoginSelectionPage, PortalLoginPage } from './pages/PortalAuth';
import { AdminPortal } from './pages/AdminPortal';
import { HrPortal } from './pages/HrPortal';
import { CandidatePortal } from './pages/CandidatePortal';
import { ClientReviewPage } from './pages/ClientReviewPage';

const AppRoutes: React.FC = () => {
  const { path } = useRouter();

  if (path === '/login') return <LoginSelectionPage />;
  if (path === '/login/admin') return <PortalLoginPage portal="admin" />;
  if (path === '/login/hr') return <PortalLoginPage portal="hr" />;
  if (path === '/login/candidate') return <PortalLoginPage portal="candidate" />;

  if (path.startsWith('/client-review/')) {
    const token = decodeURIComponent(path.slice('/client-review/'.length));
    return <ClientReviewPage token={token} />;
  }
  if (path === '/admin' || path.startsWith('/admin/')) return <AdminPortal />;
  if (path === '/hr' || path.startsWith('/hr/')) return <HrPortal />;
  if (path === '/candidate' || path.startsWith('/candidate/')) return <CandidatePortal />;

  return <PublicSite />;
};

export default function App() {
  return (
    <ThemeProvider>
      <RouterProvider>
        <AuthProvider>
          <ToastProvider>
            <RealtimeProvider>
              <AppRoutes />
            </RealtimeProvider>
          </ToastProvider>
        </AuthProvider>
      </RouterProvider>
    </ThemeProvider>
  );
}

import React from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { ThemeProvider } from 'next-themes';
import { Toaster } from './components/ui/sonner';
import Login from './pages/Login';
import AuthCallback from './pages/AuthCallback';
import Onboarding from './pages/Onboarding';
import Dashboard from './pages/Dashboard';
import HistoryPage from './pages/History';
import TripPlanner from './pages/TripPlanner';
import Profile from './pages/Profile';
import Health from './pages/Health';
import ProtectedRoute from './components/ProtectedRoute';
import Taskbar from './components/Taskbar';
import Particles from './components/Particles';
import { UIProvider, useUI } from './context/UIContext';
import './App.css';

function AppRouter() {
  const location = useLocation();
  const { isMaster, user, logout } = useUI();

  const searchParams = new URLSearchParams(location.search);
  if (location.hash?.includes('access_token=') || searchParams.has('code')) {
    return <AuthCallback />;
  }

  const isHiddenDiagnostic = location.pathname === '/health';
  const isAuthRoute = ['/', '/login', '/auth/callback', '/onboarding'].includes(location.pathname);
  const showTaskbar =
    !isMaster &&
    !isHiddenDiagnostic &&
    !isAuthRoute &&
    ['/dashboard', '/history', '/trip/', '/profile'].some((path) =>
      location.pathname.includes(path)
    );

  return (
    <>
      {isMaster && !isAuthRoute && !isHiddenDiagnostic && (
        <div className="fixed top-4 right-6 z-[100] flex items-center gap-4 obsidian-glass px-5 py-2.5 rounded-full">
          <div className="flex flex-col text-right">
            <span className="text-[9px] font-bold uppercase tracking-[0.25em] text-[#D96C4A]">
              Master Overwatch
            </span>
            <span className="text-xs font-bold text-white">{user?.email}</span>
          </div>
          <button
            type="button"
            onClick={logout}
            title="Sign Out"
            className="w-9 h-9 rounded-full bg-[#D96C4A]/20 border border-[#D96C4A]/30 flex items-center justify-center text-[#D96C4A] hover:bg-[#D96C4A] hover:text-white transition-all"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
          </button>
        </div>
      )}

      <Routes>
        <Route path="/" element={<Login />} />
        <Route path="/login" element={<Login />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        {/* Hidden direct-URL-only health page — intentionally never linked anywhere in UI */}
        <Route path="/health" element={<Health />} />
        <Route path="/onboarding" element={<ProtectedRoute><Onboarding /></ProtectedRoute>} />
        <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
        <Route path="/history" element={<ProtectedRoute><HistoryPage /></ProtectedRoute>} />
        <Route path="/trip/:tripId" element={<ProtectedRoute><TripPlanner /></ProtectedRoute>} />
        <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
      </Routes>
      {showTaskbar && <Taskbar />}
    </>
  );
}

function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="light">
      <div className="App relative min-h-screen overflow-x-hidden">
        <Particles />
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <UIProvider>
            <AppRouter />
          </UIProvider>
        </BrowserRouter>
        <Toaster position="top-right" />
      </div>
    </ThemeProvider>
  );
}

export default App;

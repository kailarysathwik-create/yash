import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { tripAPI } from '../api/tripAPI';
import { useUI } from '../context/UIContext';

const ProtectedRoute = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { setUser } = useUI();
  const [isAuthenticated, setIsAuthenticated] = useState(
    location.state?.user ? true : null
  );

  useEffect(() => {
    if (location.state?.user) {
      setUser(location.state.user);
      setIsAuthenticated(true);
      return;
    }

    let cancelled = false;
    const checkAuth = async () => {
      try {
        const data = await tripAPI.auth.getMeFull();
        if (cancelled) return;
        const { user: userData, needs_onboarding } = data;
        setUser(userData);
        setIsAuthenticated(true);

        if (needs_onboarding && !location.pathname.includes('/onboarding')) {
          navigate('/onboarding', { replace: true });
        }
      } catch (error) {
        if (cancelled) return;
        setIsAuthenticated(false);
        navigate('/login', { replace: true });
      }
    };

    checkAuth();
    return () => {
      cancelled = true;
    };
  }, [navigate, location, setUser]);

  if (isAuthenticated === null) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F7F5F0] gap-4">
        <div className="w-14 h-14 rounded-2xl neu-clay flex items-center justify-center">
          <div className="w-7 h-7 rounded-full border-3 border-[#E8E6E1] border-t-[#D96C4A] animate-spin" />
        </div>
        <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-[#5A6B5D]">
          Verifying Session
        </p>
      </div>
    );
  }

  return isAuthenticated ? children : null;
};

export default ProtectedRoute;

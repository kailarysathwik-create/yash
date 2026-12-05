import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { tripAPI } from '../api/tripAPI';
import { useUI } from '../context/UIContext';
import { supabase } from '../lib/supabaseClient';

const AuthCallback = () => {
  const navigate = useNavigate();
  const { setUser } = useUI();
  const hasProcessed = useRef(false);

  useEffect(() => {
    if (hasProcessed.current) return;
    hasProcessed.current = true;

    const processAuth = async () => {
      try {
        const hash = window.location.hash;
        const searchParams = new URLSearchParams(window.location.search);
        const code = searchParams.get('code');

        let accessToken = null;

        if (code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) {
            navigate('/login', { state: { error: error.message } });
            return;
          }
          accessToken = data.session?.access_token;
        } else if (hash?.includes('access_token=')) {
          const params = new URLSearchParams(hash.substring(1));
          accessToken = params.get('access_token');
          const error = params.get('error');
          const errorDescription = params.get('error_description');
          if (error) {
            navigate('/login', { state: { error: errorDescription || error } });
            return;
          }
        }

        window.history.replaceState(null, '', window.location.pathname);

        if (!accessToken) {
          navigate('/login', { state: { error: 'Authentication token missing from callback.' } });
          return;
        }

        const data = await tripAPI.auth.session(accessToken);
        const { user, needs_onboarding } = data;
        setUser(user);

        if (needs_onboarding) {
          navigate('/onboarding', { state: { user }, replace: true });
        } else {
          navigate('/dashboard', { state: { user }, replace: true });
        }
      } catch (error) {
        const errorMessage =
          error.response?.data?.msg ||
          error.response?.data?.detail ||
          'Authentication failed. Please try again.';
        navigate('/login', { state: { error: errorMessage } });
      }
    };

    processAuth();
  }, [navigate, setUser]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#F7F5F0] gap-5">
      <div className="w-16 h-16 rounded-3xl neu-clay flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-3 border-[#E8E6E1] border-t-[#D96C4A] animate-spin" />
      </div>
      <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-[#5A6B5D]">
        Establishing Secure Session
      </p>
    </div>
  );
};

export default AuthCallback;

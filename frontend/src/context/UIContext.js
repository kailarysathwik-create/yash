import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { tripAPI, sessionTokenStore } from '../api/tripAPI';

const UIContext = createContext();

export const UIProvider = ({ children }) => {
  const [isTaskbarSlid, setTaskbarSlid] = useState(false);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const u = await tripAPI.auth.getMe();
      setUser(u);
      return u;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const path = window.location.pathname;
    const isPublicDiagnostic = path === '/health';
    if (isPublicDiagnostic && !sessionTokenStore.get()) {
      setLoading(false);
      return;
    }
    refreshUser();
  }, [refreshUser]);

  const isMaster = Boolean(user?.is_master);

  const logout = async () => {
    try {
      await tripAPI.auth.logout();
    } catch {
      sessionTokenStore.clear();
    }
    setUser(null);
    window.location.href = '/login';
  };

  return (
    <UIContext.Provider
      value={{
        isTaskbarSlid,
        setTaskbarSlid,
        user,
        setUser,
        refreshUser,
        isMaster,
        logout,
        loading,
      }}
    >
      {children}
    </UIContext.Provider>
  );
};

export const useUI = () => {
  const context = useContext(UIContext);
  if (!context) {
    throw new Error('useUI must be used within a UIProvider');
  }
  return context;
};

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authService } from '../services/auth';
import { setAccessToken, clearAccessToken, setOnUnauthorized } from '../services/api';
import { socketService } from '../services/socket';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  // Clear state on unauthorized response from API
  const handleUnauthorized = useCallback(() => {
    setUser(null);
    clearAccessToken();
    socketService.disconnect();
  }, []);

  useEffect(() => {
    setOnUnauthorized(handleUnauthorized);
  }, [handleUnauthorized]);

  // Restore session on mount via refresh token cookie
  useEffect(() => {
    let isMounted = true;

    async function restoreSession() {
      try {
        // Attempt token rotation via secure HttpOnly cookie
        const newAccessToken = await authService.refreshToken();
        if (newAccessToken && isMounted) {
          const userData = await authService.getMe();
          if (isMounted) {
            setUser(userData);
            socketService.connect();
          }
        }
      } catch (err) {
        // No active session or cookie expired
        if (isMounted) {
          setUser(null);
          clearAccessToken();
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    restoreSession();

    return () => {
      isMounted = false;
    };
  }, []);

  const login = async (email, password) => {
    const data = await authService.login({ email, password });
    setUser(data.user);
    socketService.connect();
    return data.user;
  };

  const signup = async (name, email, password) => {
    const data = await authService.signup({ name, email, password });
    setUser(data.user);
    socketService.connect();
    return data.user;
  };

  const logout = async () => {
    try {
      await authService.logout();
    } finally {
      setUser(null);
      clearAccessToken();
      socketService.disconnect();
    }
  };

  const refreshUser = async () => {
    try {
      const userData = await authService.getMe();
      setUser(userData);
      return userData;
    } catch (err) {
      console.warn('[AuthContext] Failed to refresh user profile:', err.message);
    }
  };

  const value = {
    user,
    isAuthenticated: !!user,
    isLoading,
    login,
    signup,
    logout,
    refreshUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

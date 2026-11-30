import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authService } from '../services/auth';
import { tokenStorage } from '../services/tokenStorage';
import { setOnUnauthorized } from '../services/api';
import { socketService } from '../services/socket';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // Synchronously initialize from storage so page refresh never causes an unwanted logout or flicker
  const [user, setUser] = useState(() => tokenStorage.getUserData());
  const [isLoading, setIsLoading] = useState(() => {
    const hasTokens = !!(tokenStorage.getAccessToken() || tokenStorage.getRefreshToken());
    const hasUser = !!tokenStorage.getUserData();
    // Only show full-page loading if we have tokens but no cached user to display yet
    return hasTokens && !hasUser;
  });

  // Handle unrecoverable 401 response from API
  const handleUnauthorized = useCallback(() => {
    setUser(null);
    tokenStorage.clearAuthStorage();
    socketService.disconnect();
  }, []);

  useEffect(() => {
    setOnUnauthorized(handleUnauthorized);
  }, [handleUnauthorized]);

  // Restore and validate session on mount
  useEffect(() => {
    let isMounted = true;

    async function restoreSession() {
      const accessToken = tokenStorage.getAccessToken();
      const refreshToken = tokenStorage.getRefreshToken();

      // No tokens at all -> definitely not logged in
      if (!accessToken && !refreshToken) {
        if (isMounted) {
          setUser(null);
          setIsLoading(false);
        }
        return;
      }

      // If user is already cached, ensure socket connects
      const cached = tokenStorage.getUserData();
      if (cached && isMounted) {
        setUser(cached);
        socketService.connect();
      }

      try {
        let freshUser = null;
        try {
          freshUser = await authService.getMe();
        } catch (meError) {
          const is401 = meError.status === 401 || meError.response?.status === 401;
          if (is401 && refreshToken) {
            // Attempt token rotation
            const newToken = await authService.refreshToken();
            if (newToken) {
              freshUser = await authService.getMe();
            }
          } else {
            // If it's a network glitch (e.g. server spin-up or offline), keep cached user
            const isNetworkError = !meError.status && !meError.response?.status;
            if (isNetworkError && cached) {
              console.warn('[AuthContext] Network unreachable during restore, keeping cached session');
              if (isMounted) {
                setIsLoading(false);
              }
              return;
            }
            throw meError;
          }
        }

        if (freshUser && isMounted) {
          setUser(freshUser);
          tokenStorage.setUserData(freshUser);
          socketService.connect();
        }
      } catch (err) {
        console.warn('[AuthContext] Session restore failed:', err.message);
        const isAuthError =
          err.status === 401 ||
          err.status === 403 ||
          err.response?.status === 401 ||
          err.response?.status === 403;

        if (isAuthError && isMounted) {
          setUser(null);
          tokenStorage.clearAuthStorage();
          socketService.disconnect();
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
    const loggedInUser = data.user;
    setUser(loggedInUser);
    socketService.connect();
    return loggedInUser;
  };

  const signup = async (name, email, password) => {
    const data = await authService.signup({ name, email, password });
    const newUser = data.user;
    setUser(newUser);
    socketService.connect();
    return newUser;
  };

  const logout = async () => {
    try {
      await authService.logout();
    } finally {
      setUser(null);
      tokenStorage.clearAuthStorage();
      socketService.disconnect();
    }
  };

  const refreshUser = async () => {
    try {
      const userData = await authService.getMe();
      if (userData) {
        setUser(userData);
        tokenStorage.setUserData(userData);
        return userData;
      }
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

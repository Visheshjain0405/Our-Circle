import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authApi, setOnUnauthorized } from '../services/api';
import {
  getAccessToken,
  getRefreshToken,
  setTokens,
  getUserData,
  setUserData,
  clearAuthStorage,
} from '../services/tokenStorage';
import { socketService } from '../services/socket';
import { deactivatePushTokenAsync } from '../services/notifications';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  // Restore authenticated session when app starts
  const restoreSession = useCallback(async () => {
    setIsLoading(true);
    try {
      const accessToken = await getAccessToken();
      const refreshToken = await getRefreshToken();

      if (!accessToken && !refreshToken) {
        setUser(null);
        setIsLoading(false);
        return;
      }

      // Check cached user data first for instant responsiveness
      const cachedUser = await getUserData();
      if (cachedUser) {
        setUser(cachedUser);
      }

      // Verify and fetch fresh user profile from backend
      try {
        const response = await authApi.getMe();
        if (response?.data?.user) {
          setUser(response.data.user);
          await setUserData(response.data.user);
        }
      } catch (meError) {
        // If /me failed and no valid session could be refreshed, clear
        if (!user && !cachedUser) {
          await clearAuthStorage();
          setUser(null);
        }
      }
    } catch (err) {
      console.warn('Failed to restore session:', err);
      await clearAuthStorage();
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    restoreSession().then(() => {
      // If session successfully restored, establish socket connection
      getAccessToken().then((token) => {
        if (token) {
          socketService.connect().catch(() => {});
        }
      });
    });

    // Register callback for when an unrecoverable 401 occurs
    setOnUnauthorized(() => {
      socketService.disconnect();
      setUser(null);
      clearAuthStorage();
    });
  }, [restoreSession]);

  const login = async (email, password) => {
    const response = await authApi.login({ email, password });
    const { user: loggedInUser, tokens } = response.data;

    await setTokens(tokens.accessToken, tokens.refreshToken);
    await setUserData(loggedInUser);
    setUser(loggedInUser);

    // Establish authenticated socket connection
    socketService.connect().catch(() => {});

    return loggedInUser;
  };

  const signup = async (name, email, password) => {
    const response = await authApi.signup({ name, email, password });
    const { user: newUser, tokens } = response.data;

    await setTokens(tokens.accessToken, tokens.refreshToken);
    await setUserData(newUser);
    setUser(newUser);

    // Establish authenticated socket connection
    socketService.connect().catch(() => {});

    return newUser;
  };

  const logout = async () => {
    socketService.disconnect();
    try {
      await deactivatePushTokenAsync().catch(() => {});
      const refreshToken = await getRefreshToken();
      if (refreshToken) {
        await authApi.logout(refreshToken).catch(() => {});
      }
    } catch (err) {
      console.warn('Error during backend logout:', err);
    } finally {
      await clearAuthStorage();
      setUser(null);
    }
  };

  const refreshUser = async () => {
    try {
      const response = await authApi.getMe();
      if (response?.data?.user) {
        setUser(response.data.user);
        await setUserData(response.data.user);
        return response.data.user;
      }
    } catch (err) {
      console.warn('Failed to refresh user:', err);
    }
    return user;
  };

  const changePassword = async (currentPassword, newPassword) => {
    const response = await authApi.changePassword({ currentPassword, newPassword });
    if (response?.data?.tokens) {
      const { accessToken, refreshToken } = response.data.tokens;
      await setTokens(accessToken, refreshToken);
    }
    if (response?.data?.user) {
      setUser(response.data.user);
      await setUserData(response.data.user);
    }
    return response;
  };

  const value = {
    user,
    isLoading,
    isAuthenticated: !!user,
    login,
    signup,
    logout,
    refreshUser,
    changePassword,
    restoreSession,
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

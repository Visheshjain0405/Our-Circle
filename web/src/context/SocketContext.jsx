import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useAuth } from './AuthContext';
import { socketService } from '../services/socket';

const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const { isAuthenticated, user } = useAuth();
  const [isConnected, setIsConnected] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState(new Set());
  const [typingUsers, setTypingUsers] = useState({}); // conversationId -> Array of { _id, name, avatar }
  const typingTimeouts = useRef(new Map());

  useEffect(() => {
    if (!isAuthenticated || !user) {
      socketService.disconnect();
      setIsConnected(false);
      setOnlineUserIds(new Set());
      setTypingUsers({});
      return;
    }

    const socket = socketService.connect();

    const onConnect = () => setIsConnected(true);
    const onDisconnect = () => setIsConnected(false);

    // Online presence tracking
    const onUserOnline = ({ userId }) => {
      if (userId) {
        setOnlineUserIds((prev) => new Set([...prev, userId.toString()]));
      }
    };

    const onUserOffline = ({ userId }) => {
      if (userId) {
        setOnlineUserIds((prev) => {
          const next = new Set(prev);
          next.delete(userId.toString());
          return next;
        });
      }
    };

    // Typing indicators
    const onTypingStart = ({ conversationId, user: typingUser }) => {
      if (!conversationId || !typingUser || typingUser._id === user._id) return;

      const cId = conversationId.toString();
      setTypingUsers((prev) => {
        const list = prev[cId] || [];
        if (!list.some((u) => u._id === typingUser._id)) {
          return { ...prev, [cId]: [...list, typingUser] };
        }
        return prev;
      });

      // Clear existing timeout for this user in this conversation
      const timeoutKey = `${cId}:${typingUser._id}`;
      if (typingTimeouts.current.has(timeoutKey)) {
        clearTimeout(typingTimeouts.current.get(timeoutKey));
      }

      // Auto-expire typing after 5 seconds if no stop is received
      const timer = setTimeout(() => {
        setTypingUsers((prev) => ({
          ...prev,
          [cId]: (prev[cId] || []).filter((u) => u._id !== typingUser._id),
        }));
        typingTimeouts.current.delete(timeoutKey);
      }, 5000);

      typingTimeouts.current.set(timeoutKey, timer);
    };

    const onTypingStop = ({ conversationId, user: typingUser }) => {
      if (!conversationId || !typingUser) return;
      const cId = conversationId.toString();

      const timeoutKey = `${cId}:${typingUser._id}`;
      if (typingTimeouts.current.has(timeoutKey)) {
        clearTimeout(typingTimeouts.current.get(timeoutKey));
        typingTimeouts.current.delete(timeoutKey);
      }

      setTypingUsers((prev) => ({
        ...prev,
        [cId]: (prev[cId] || []).filter((u) => u._id !== typingUser._id),
      }));
    };

    const unsubConnect = socketService.on('connect', onConnect);
    const unsubDisconnect = socketService.on('disconnect', onDisconnect);
    const unsubOnline = socketService.on('user_online', onUserOnline);
    const unsubOffline = socketService.on('user_offline', onUserOffline);
    const unsubTypingStart = socketService.on('typing_start', onTypingStart);
    const unsubTypingStop = socketService.on('typing_stop', onTypingStop);

    if (socket?.connected) {
      setIsConnected(true);
    }

    return () => {
      unsubConnect();
      unsubDisconnect();
      unsubOnline();
      unsubOffline();
      unsubTypingStart();
      unsubTypingStop();
    };
  }, [isAuthenticated, user]);

  const isUserOnline = (userId) => {
    if (!userId) return false;
    return onlineUserIds.has(userId.toString());
  };

  const value = {
    isConnected,
    onlineUserIds,
    isUserOnline,
    typingUsers,
    socketService,
  };

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

export function useSocket() {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error('useSocket must be used within a SocketProvider');
  }
  return context;
}

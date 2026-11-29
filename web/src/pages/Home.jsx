import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MessageCircle,
  Image as ImageIcon,
  Users,
  ChevronRight,
  Sparkles,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { dashboardService } from '../services/dashboard';
import { mediaService } from '../services/media';
import { Header } from '../components/layout/Header';
import { Avatar } from '../components/common/Avatar';
import { Button } from '../components/common/Button';

export function Home() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isUserOnline } = useSocket();

  const [data, setData] = useState(null);
  const [photoUrls, setPhotoUrls] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const fetchDashboard = useCallback(async (refreshing = false) => {
    if (refreshing) setIsRefreshing(true);
    else setIsLoading(true);
    setError(null);

    try {
      const res = await dashboardService.getDashboardData();
      setData(res);

      // Resolve private Backblaze B2 presigned download URLs for recent photos
      if (Array.isArray(res.recentPhotos) && res.recentPhotos.length > 0) {
        const urlMap = {};
        await Promise.all(
          res.recentPhotos.map(async (photo) => {
            if (photo.albumId && photo.objectKey) {
              const url = await mediaService.getGalleryDownloadUrl(
                photo.albumId,
                photo.objectKey
              );
              if (url) {
                urlMap[photo._id || photo.objectKey] = url;
              }
            }
          })
        );
        setPhotoUrls(urlMap);
      }
    } catch (err) {
      console.warn('[Home] Failed to load dashboard:', err.message);
      setError(err.message || 'Unable to load dashboard.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const members = data?.members || [];
  const onlineCount = members.filter((m) => isUserOnline(m._id) || m.isOnline).length;
  const stats = data?.stats || { totalPhotos: 0, totalAlbums: 0, totalMessages: 0 };
  const recentPhotos = data?.recentPhotos || [];
  const recentActivities = data?.recentActivities || [];

  return (
    <div className="flex-1 flex flex-col">
      <Header />

      <div className="flex-1 px-4 py-4 space-y-4">
        {/* Circle Members Card */}
        <section className="bg-white rounded-3xl p-5 shadow-soft border border-circle-border-subtle/70">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-circle-green animate-pulse" />
              <h2 className="text-sm font-bold text-circle-text-primary">Our Circle</h2>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-circle-primary-light text-circle-primary">
                {onlineCount} / {members.length || 4} online
              </span>
            </div>
            <button
              onClick={() => fetchDashboard(true)}
              className="text-circle-text-secondary hover:text-circle-primary p-1 rounded-full transition-colors"
              title="Refresh dashboard"
              disabled={isRefreshing}
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-circle-primary' : ''}`} />
            </button>
          </div>

          <div className="grid grid-cols-4 gap-2 text-center">
            {isLoading && members.length === 0
              ? Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex flex-col items-center gap-1.5 animate-pulse">
                    <div className="w-12 h-12 rounded-full bg-circle-border-subtle" />
                    <div className="w-10 h-3 rounded bg-circle-border-subtle" />
                  </div>
                ))
              : members.map((member) => {
                  const online = isUserOnline(member._id) || member.isOnline;
                  const isMe = member._id === user?._id;
                  return (
                    <div key={member._id} className="flex flex-col items-center">
                      <Avatar
                        src={member.avatar}
                        name={member.name}
                        size="lg"
                        showOnlineStatus
                        isOnline={online}
                      />
                      <span className="mt-1.5 text-xs font-semibold text-circle-text-primary truncate max-w-[70px]">
                        {isMe ? 'You' : member.name?.split(' ')[0]}
                      </span>
                      <span className="text-[10px] text-circle-text-secondary leading-none">
                        {online ? 'Online' : 'Offline'}
                      </span>
                    </div>
                  );
                })}
          </div>
        </section>

        {/* Quick Actions Card */}
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => navigate('/chat')}
            className="bg-white rounded-3xl p-4 shadow-soft border border-circle-border-subtle/70 text-left hover:border-circle-primary/30 active:scale-[0.98] transition-all group flex flex-col justify-between"
          >
            <div className="w-10 h-10 rounded-2xl bg-circle-primary-light text-circle-primary flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-circle-text-primary">Circle Chat</span>
                <ChevronRight className="w-4 h-4 text-circle-text-secondary group-hover:translate-x-0.5 transition-transform" />
              </div>
              <p className="text-xs text-circle-text-secondary mt-0.5">
                {stats.totalMessages ? `${stats.totalMessages} messages` : 'Chat with friends'}
              </p>
            </div>
          </button>

          <button
            onClick={() => navigate('/gallery')}
            className="bg-white rounded-3xl p-4 shadow-soft border border-circle-border-subtle/70 text-left hover:border-circle-primary/30 active:scale-[0.98] transition-all group flex flex-col justify-between"
          >
            <div className="w-10 h-10 rounded-2xl bg-circle-secondary-light text-circle-secondary flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
              <ImageIcon className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-circle-text-primary">Shared Gallery</span>
                <ChevronRight className="w-4 h-4 text-circle-text-secondary group-hover:translate-x-0.5 transition-transform" />
              </div>
              <p className="text-xs text-circle-text-secondary mt-0.5">
                {stats.totalPhotos ? `${stats.totalPhotos} photos` : '0 photos'}
              </p>
            </div>
          </button>
        </div>

        {/* Recent Memories / Photos Card */}
        <section className="bg-white rounded-3xl p-5 shadow-soft border border-circle-border-subtle/70">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-sm font-bold text-circle-text-primary flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-circle-yellow" />
              Recent Memories
            </h2>
            <button
              onClick={() => navigate('/gallery')}
              className="text-xs font-semibold text-circle-primary hover:underline"
            >
              See all
            </button>
          </div>

          {isLoading ? (
            <div className="grid grid-cols-3 gap-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="aspect-square rounded-2xl bg-circle-border-subtle animate-pulse" />
              ))}
            </div>
          ) : recentPhotos.length === 0 ? (
            <div className="py-8 text-center text-xs text-circle-text-secondary">
              No shared photos yet. Share your first memory!
              <div className="mt-3">
                <Button size="sm" variant="secondary" onClick={() => navigate('/gallery')}>
                  Open Gallery
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {recentPhotos.slice(0, 6).map((photo) => {
                const url = photoUrls[photo._id || photo.objectKey];
                return (
                  <div
                    key={photo._id || photo.objectKey}
                    onClick={() => navigate('/gallery')}
                    className="aspect-square rounded-2xl overflow-hidden bg-circle-background border border-circle-border-subtle/40 relative cursor-pointer group active:scale-95 transition-all"
                  >
                    {url ? (
                      <img
                        src={url}
                        alt={photo.filename || 'Memory'}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-circle-primary-light/50 text-circle-primary">
                        <ImageIcon className="w-5 h-5 opacity-60" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Activities */}
        {recentActivities.length > 0 && (
          <section className="bg-white rounded-3xl p-5 shadow-soft border border-circle-border-subtle/70">
            <h2 className="text-sm font-bold text-circle-text-primary mb-3 flex items-center gap-2">
              <Clock className="w-4 h-4 text-circle-primary" />
              Recent Activity
            </h2>

            <div className="space-y-3">
              {recentActivities.slice(0, 4).map((act, index) => (
                <div key={index} className="flex items-start gap-3 text-xs">
                  <Avatar name={act.userName || 'Member'} size="xs" />
                  <div className="flex-1">
                    <p className="text-circle-text-primary leading-tight font-medium">
                      <span className="font-semibold">{act.userName || 'Someone'}</span> {act.description}
                    </p>
                    {act.timestamp && (
                      <span className="text-[10px] text-circle-text-secondary mt-0.5 block">
                        {new Date(act.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

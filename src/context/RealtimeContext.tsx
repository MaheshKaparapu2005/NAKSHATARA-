import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { useRouter } from './RouterContext';
import { useToast } from '../components/ToastProvider';
import type {
  DirectMessage,
  NotificationItem,
  PresenceUser,
  RealtimeActivityItem,
} from '../../shared/types.ts';

interface TypingPayload {
  threadId: string;
  userId: string;
  name: string;
  isTyping: boolean;
}

interface RealtimeContextValue {
  presence: PresenceUser[];
  notifications: NotificationItem[];
  unreadCount: number;
  activities: RealtimeActivityItem[];
  pipelineRevision: number;
  proctorRevision: number;
  markAllNotificationsRead: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  subscribeMessage: (cb: (msg: DirectMessage) => void) => () => void;
  subscribeTyping: (cb: (ev: TypingPayload) => void) => () => void;
  subscribeProctorWarning: (cb: (ev: { sessionId: string; warning: { id: string; senderName: string; message: string; createdAt: string } }) => void) => () => void;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

export const RealtimeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token, user, apiFetch } = useAuth();
  const { path } = useRouter();
  const { notify } = useToast();

  const [presence, setPresence] = useState<PresenceUser[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [activities, setActivities] = useState<RealtimeActivityItem[]>([]);
  const [pipelineRevision, setPipelineRevision] = useState(0);
  const [proctorRevision, setProctorRevision] = useState(0);

  const connectionIdRef = useRef<string | null>(null);
  const msgListenersRef = useRef(new Set<(msg: DirectMessage) => void>());
  const typingListenersRef = useRef(new Set<(ev: TypingPayload) => void>());
  const proctorWarningListenersRef = useRef(
    new Set<(ev: { sessionId: string; warning: { id: string; senderName: string; message: string; createdAt: string } }) => void>()
  );
  const pathRef = useRef(path);
  pathRef.current = path;

  const loadInitial = useCallback(async () => {
    if (!token || !user) return;
    try {
      const [nRes, aRes] = await Promise.all([
        apiFetch<{ notifications: NotificationItem[] }>('/api/notifications'),
        apiFetch<{ activities: RealtimeActivityItem[]; presence: PresenceUser[] }>('/api/realtime/activity'),
      ]);
      setNotifications(nRes.notifications || []);
      setActivities(aRes.activities || []);
      if (aRes.presence?.length) setPresence(aRes.presence);
    } catch {
      // Ignore transient initial fetch issues while SSE connects
    }
  }, [apiFetch, token, user]);

  useEffect(() => {
    if (!token || !user) {
      setPresence([]);
      setNotifications([]);
      setActivities([]);
      connectionIdRef.current = null;
      return;
    }

    void loadInitial();

    const url = `/api/realtime/stream?token=${encodeURIComponent(token)}&path=${encodeURIComponent(pathRef.current)}`;
    const es = new EventSource(url);

    es.addEventListener('connected', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as { connectionId?: string };
        connectionIdRef.current = data.connectionId || null;
        if (connectionIdRef.current) {
          void fetch('/api/realtime/presence', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ connectionId: connectionIdRef.current, path: pathRef.current }),
          });
        }
      } catch {
        // ignore malformed event
      }
    });

    es.addEventListener('presence:updated', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as { users: PresenceUser[] };
        if (Array.isArray(data.users)) setPresence(data.users);
      } catch {
        // ignore
      }
    });

    es.addEventListener('notification:created', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as { notification: NotificationItem };
        const n = data.notification;
        if (!n) return;
        setNotifications((prev) => {
          if (prev.some((x) => x.id === n.id)) return prev;
          return [n, ...prev].slice(0, 30);
        });
        notify(n.title, 'info', n.message);
      } catch {
        // ignore
      }
    });

    es.addEventListener('activity:created', (event) => {
      try {
        const item = JSON.parse((event as MessageEvent).data) as RealtimeActivityItem;
        if (!item?.id) return;
        setActivities((prev) => {
          if (prev.some((x) => x.id === item.id)) return prev;
          return [item, ...prev].slice(0, 25);
        });
      } catch {
        // ignore
      }
    });

    es.addEventListener('pipeline:updated', () => {
      setPipelineRevision((r) => r + 1);
    });

    es.addEventListener('message:created', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as { message: DirectMessage };
        if (!data?.message) return;
        for (const cb of msgListenersRef.current) {
          cb(data.message);
        }
      } catch {
        // ignore
      }
    });

    es.addEventListener('typing:update', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as TypingPayload;
        if (!data?.threadId) return;
        for (const cb of typingListenersRef.current) {
          cb(data);
        }
      } catch {
        // ignore
      }
    });

    es.addEventListener('proctor:update', () => {
      setProctorRevision((r) => r + 1);
    });

    es.addEventListener('proctor:violation', () => {
      setProctorRevision((r) => r + 1);
    });

    es.addEventListener('proctor:warning', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as {
          sessionId: string;
          warning: { id: string; senderName: string; message: string; createdAt: string };
        };
        if (!data?.warning) return;
        for (const cb of proctorWarningListenersRef.current) {
          cb(data);
        }
      } catch {
        // ignore
      }
    });

    return () => {
      es.close();
      connectionIdRef.current = null;
    };
  }, [loadInitial, notify, token, user]);

  useEffect(() => {
    if (!token || !connectionIdRef.current) return;
    void fetch('/api/realtime/presence', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ connectionId: connectionIdRef.current, path }),
    });
  }, [path, token]);

  const markAllNotificationsRead = useCallback(async () => {
    if (!token) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      await apiFetch('/api/notifications/read', { method: 'POST', body: JSON.stringify({}) });
    } catch {
      // ignore
    }
  }, [apiFetch, token]);

  const markNotificationRead = useCallback(
    async (id: string) => {
      if (!token) return;
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      try {
        await apiFetch('/api/notifications/read', { method: 'POST', body: JSON.stringify({ id }) });
      } catch {
        // ignore
      }
    },
    [apiFetch, token]
  );

  const subscribeMessage = useCallback((cb: (msg: DirectMessage) => void) => {
    msgListenersRef.current.add(cb);
    return () => {
      msgListenersRef.current.delete(cb);
    };
  }, []);

  const subscribeTyping = useCallback((cb: (ev: TypingPayload) => void) => {
    typingListenersRef.current.add(cb);
    return () => {
      typingListenersRef.current.delete(cb);
    };
  }, []);

  const subscribeProctorWarning = useCallback(
    (cb: (ev: { sessionId: string; warning: { id: string; senderName: string; message: string; createdAt: string } }) => void) => {
      proctorWarningListenersRef.current.add(cb);
      return () => {
        proctorWarningListenersRef.current.delete(cb);
      };
    },
    []
  );

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <RealtimeContext.Provider
      value={{
        presence,
        notifications,
        unreadCount,
        activities,
        pipelineRevision,
        proctorRevision,
        markAllNotificationsRead,
        markNotificationRead,
        subscribeMessage,
        subscribeTyping,
        subscribeProctorWarning,
      }}
    >
      {children}
    </RealtimeContext.Provider>
  );
};

export function useRealtime() {
  const ctx = useContext(RealtimeContext);
  if (!ctx) throw new Error('useRealtime must be used inside RealtimeProvider');
  return ctx;
}

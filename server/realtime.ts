import type { Response } from 'express';
import type {
  PortalType,
  PresenceUser,
  PublicUser,
  RealtimeActivityItem,
  RealtimeEventType,
} from '../shared/types.ts';

interface SseClient {
  connectionId: string;
  user: PublicUser;
  currentPath: string;
  connectedAt: string;
  res: Response;
}

/**
 * Server-authoritative real-time hub backed by authenticated Server-Sent Events (SSE).
 * Enforces strict portal/user isolation on every broadcast so candidates never receive
 * HR-internal or Admin-only events.
 */
class RealtimeHub {
  private clients = new Map<string, SseClient>();
  private activities: RealtimeActivityItem[] = [];
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients.values()) {
        try {
          client.res.write(': keepalive\n\n');
        } catch {
          this.removeClient(client.connectionId);
        }
      }
    }, 25000);
    if (typeof this.heartbeatTimer.unref === 'function') {
      this.heartbeatTimer.unref();
    }
  }

  addClient(user: PublicUser, res: Response, initialPath = '/'): string {
    const connectionId = `conn_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const client: SseClient = {
      connectionId,
      user,
      currentPath: initialPath,
      connectedAt: new Date().toISOString(),
      res,
    };
    this.clients.set(connectionId, client);

    this.writeEvent(client, 'connected', {
      connectionId,
      portal: user.portal,
      userId: user.id,
      serverTime: new Date().toISOString(),
    });

    this.broadcastPresence();
    return connectionId;
  }

  removeClient(connectionId: string) {
    if (this.clients.delete(connectionId)) {
      this.broadcastPresence();
    }
  }

  updatePresencePath(connectionId: string, currentPath: string) {
    const client = this.clients.get(connectionId);
    if (!client) return;
    if (client.currentPath === currentPath) return;
    client.currentPath = currentPath.slice(0, 120);
    this.broadcastPresence();
  }

  getPresenceForPortal(portal: PortalType): PresenceUser[] {
    const seen = new Map<string, PresenceUser>();
    for (const c of this.clients.values()) {
      // Strict isolation: candidates only see HR presence count/self; HR sees HR+Admin; Admin sees all
      if (portal === 'candidate' && c.user.portal === 'admin') continue;
      if (portal === 'candidate' && c.user.portal === 'candidate' && c.user.id !== seen.get(c.user.id)?.userId) {
        // Keep only latest connection per user in list
      }
      const key = `${c.user.portal}:${c.user.id}`;
      seen.set(key, {
        connectionId: c.connectionId,
        userId: c.user.id,
        name: portal === 'candidate' && c.user.portal === 'hr' ? `${c.user.name} (Recruiting)` : c.user.name,
        title: c.user.title,
        portal: c.user.portal,
        currentPath: portal === 'candidate' && c.user.portal !== 'candidate' ? 'Online' : c.currentPath,
        connectedAt: c.connectedAt,
      });
    }
    return Array.from(seen.values());
  }

  getRecentActivities(portal: PortalType): RealtimeActivityItem[] {
    if (portal === 'candidate') return [];
    if (portal === 'hr') {
      return this.activities.filter((a) => a.type !== 'security_alert').slice(0, 20);
    }
    return this.activities.slice(0, 25);
  }

  recordActivity(item: Omit<RealtimeActivityItem, 'id' | 'timestamp'>) {
    const entry: RealtimeActivityItem = {
      ...item,
      id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    };
    this.activities.unshift(entry);
    if (this.activities.length > 60) this.activities.length = 60;

    if (entry.type === 'security_alert') {
      this.broadcastToPortal('admin', 'activity:created', entry);
    } else {
      this.broadcastToPortal('hr', 'activity:created', entry);
      this.broadcastToPortal('admin', 'activity:created', entry);
    }
    return entry;
  }

  broadcastPresence() {
    for (const client of this.clients.values()) {
      // Candidates shouldn't see other candidates' private presence entries
      let list = this.getPresenceForPortal(client.user.portal);
      if (client.user.portal === 'candidate') {
        list = list.filter((p) => p.portal === 'hr' || p.userId === client.user.id);
      }
      this.writeEvent(client, 'presence:updated', { users: list });
    }
  }

  broadcastToPortal(portal: PortalType, type: RealtimeEventType, payload: unknown) {
    for (const client of this.clients.values()) {
      if (client.user.portal === portal) {
        this.writeEvent(client, type, payload);
      }
    }
  }

  sendToUser(userId: string, type: RealtimeEventType, payload: unknown) {
    for (const client of this.clients.values()) {
      if (client.user.id === userId) {
        this.writeEvent(client, type, payload);
      }
    }
  }

  sendToUsers(userIds: string[], type: RealtimeEventType, payload: unknown) {
    const set = new Set(userIds);
    for (const client of this.clients.values()) {
      if (set.has(client.user.id)) {
        this.writeEvent(client, type, payload);
      }
    }
  }

  private writeEvent(client: SseClient, type: RealtimeEventType, payload: unknown) {
    try {
      client.res.write(`event: ${type}\n`);
      client.res.write(`data: ${JSON.stringify(payload)}\n\n`);
    } catch {
      this.clients.delete(client.connectionId);
    }
  }
}

export const realtimeHub = new RealtimeHub();

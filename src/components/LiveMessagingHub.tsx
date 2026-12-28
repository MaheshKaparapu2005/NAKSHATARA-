import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Hash, MessageSquare, Send, Shield, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { useToast } from './ToastProvider';
import type { ChatThread, DirectMessage } from '../../shared/types.ts';

interface LiveMessagingHubProps {
  portal: 'hr' | 'candidate';
}

export const LiveMessagingHub: React.FC<LiveMessagingHubProps> = ({ portal }) => {
  const { apiFetch, user } = useAuth();
  const { subscribeMessage, subscribeTyping, presence } = useRealtime();
  const { notify } = useToast();

  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState('');
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [typingUser, setTypingUser] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const lastTypingEmitRef = useRef(0);

  const loadThreads = useCallback(async () => {
    setLoadingThreads(true);
    try {
      const res = await apiFetch<{ threads: ChatThread[] }>('/api/messages/threads');
      setThreads(res.threads);
      if (!activeThreadId && res.threads[0]) {
        setActiveThreadId(res.threads[0].id);
      }
    } catch (err) {
      notify('Unable to load conversations', 'error', (err as Error).message);
    } finally {
      setLoadingThreads(false);
    }
  }, [activeThreadId, apiFetch, notify]);

  const loadMessages = useCallback(
    async (tid: string) => {
      if (!tid) return;
      try {
        const res = await apiFetch<{ messages: DirectMessage[] }>(`/api/messages/${encodeURIComponent(tid)}`);
        setMessages(res.messages);
        setThreads((prev) => prev.map((t) => (t.id === tid ? { ...t, unreadCount: 0 } : t)));
      } catch (err) {
        notify('Unable to load thread messages', 'error', (err as Error).message);
      }
    },
    [apiFetch, notify]
  );

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  useEffect(() => {
    if (activeThreadId) {
      void loadMessages(activeThreadId);
    }
  }, [activeThreadId, loadMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, typingUser]);

  useEffect(() => {
    const unsubMsg = subscribeMessage((msg) => {
      setThreads((prev) =>
        prev.map((t) => {
          if (t.id !== msg.threadId) return t;
          const isCurrent = t.id === activeThreadId;
          return {
            ...t,
            lastMessageAt: msg.createdAt,
            lastMessagePreview: msg.body,
            unreadCount: isCurrent || msg.senderId === user?.id ? 0 : t.unreadCount + 1,
          };
        })
      );
      if (msg.threadId === activeThreadId) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, msg];
        });
        setTypingUser(null);
      }
    });

    const unsubTyping = subscribeTyping((ev) => {
      if (ev.threadId !== activeThreadId || ev.userId === user?.id) return;
      if (ev.isTyping) {
        setTypingUser(ev.name);
        if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = window.setTimeout(() => setTypingUser(null), 3500);
      } else {
        setTypingUser(null);
      }
    });

    return () => {
      unsubMsg();
      unsubTyping();
      if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    };
  }, [activeThreadId, subscribeMessage, subscribeTyping, user?.id]);

  const emitTyping = (isTyping: boolean) => {
    if (!activeThreadId) return;
    const now = Date.now();
    if (isTyping && now - lastTypingEmitRef.current < 1800) return;
    lastTypingEmitRef.current = now;
    void apiFetch('/api/messages/typing', {
      method: 'POST',
      body: JSON.stringify({ threadId: activeThreadId, isTyping }),
    }).catch(() => {});
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !activeThreadId || sending) return;
    setSending(true);
    emitTyping(false);
    try {
      const res = await apiFetch<{ message: DirectMessage }>('/api/messages', {
        method: 'POST',
        body: JSON.stringify({ threadId: activeThreadId, body: text }),
      });
      setDraft('');
      setMessages((prev) => {
        if (prev.some((m) => m.id === res.message.id)) return prev;
        return [...prev, res.message];
      });
    } catch (err) {
      notify('Message failed to send', 'error', (err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const onlineCandidateIds = new Set(presence.filter((p) => p.portal === 'candidate').map((p) => p.userId));
  const hrOnlineCount = presence.filter((p) => p.portal === 'hr').length;

  return (
    <div className="bg-white rounded-2xl border border-[#DCE7EE] overflow-hidden grid grid-cols-1 lg:grid-cols-12 h-[620px] shadow-sm">
      {/* LEFT: Threads Sidebar */}
      <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[#E7F0F5] flex flex-col bg-[#F4F8FA]/60">
        <div className="px-4 py-3.5 border-b border-[#E7F0F5] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-[#063B47]">
              {portal === 'hr' ? 'Live Messaging Channels' : 'Recruiting Inbox'}
            </h2>
            <p className="text-[11px] text-[#526872]">Real-time bidirectional sync</p>
          </div>
          <span className="text-[10px] font-mono text-[#1E7E30] bg-[#39B54A]/12 border border-[#39B54A]/30 px-2 py-0.5 rounded">
            {portal === 'hr' ? `${presence.length} online` : hrOnlineCount > 0 ? 'HR Online' : 'Ready'}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#E7F0F5]">
          {loadingThreads ? (
            <p className="text-xs text-[#526872] p-4">Loading conversations...</p>
          ) : threads.length === 0 ? (
            <p className="text-xs text-[#526872] p-4">No active threads yet.</p>
          ) : (
            threads.map((t) => {
              const isSelected = t.id === activeThreadId;
              const isOnline =
                t.kind === 'candidate_direct' &&
                portal === 'hr' &&
                Boolean(t.candidateUserId && onlineCandidateIds.has(t.candidateUserId));
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveThreadId(t.id)}
                  className={`w-full text-left px-4 py-3 transition-colors space-y-1 ${
                    isSelected ? 'bg-[#E7F3F8] border-l-4 border-[#063B47]' : 'hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#063B47] truncate">
                      {t.kind === 'hr_team' ? (
                        <Hash className="w-3.5 h-3.5 text-[#0095D9] shrink-0" />
                      ) : (
                        <User className="w-3.5 h-3.5 text-[#39B54A] shrink-0" />
                      )}
                      {t.title}
                      {isOnline && <span className="w-2 h-2 rounded-full bg-[#39B54A] shrink-0" />}
                    </span>
                    {t.unreadCount > 0 && (
                      <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#E02D30] text-white text-[10px] font-bold font-mono flex items-center justify-center">
                        {t.unreadCount}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#526872] truncate">{t.lastMessagePreview || t.subtitle}</p>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* RIGHT: Active Thread Messages */}
      <section className="lg:col-span-8 flex flex-col bg-white">
        {!activeThread ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-2">
            <MessageSquare className="w-8 h-8 text-[#93AAB5]" />
            <p className="text-sm font-semibold text-[#063B47]">Select a conversation</p>
            <p className="text-xs text-[#526872]">Messages sync instantly across all active HR and Candidate sessions.</p>
          </div>
        ) : (
          <>
            <header className="px-5 py-3.5 border-b border-[#E7F0F5] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#063B47] truncate">{activeThread.title}</h3>
                <p className="text-xs text-[#526872] truncate">{activeThread.subtitle}</p>
              </div>
              {activeThread.kind === 'hr_team' && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#0D6472] bg-[#E7F3F8] px-2 py-1 rounded border border-[#0D6472]/25 shrink-0">
                  <Shield className="w-3 h-3" /> HR Internal
                </span>
              )}
            </header>

            <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#F4F8FA]/40">
              {messages.length === 0 ? (
                <p className="text-xs text-[#526872] text-center py-12">
                  No messages yet. Start the conversation below.
                </p>
              ) : (
                messages.map((m) => {
                  const isMine = m.senderId === user?.id;
                  return (
                    <div key={m.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[78%] rounded-2xl px-4 py-2.5 space-y-1 shadow-xs ${
                          isMine
                            ? 'bg-[#063B47] text-white rounded-br-sm'
                            : 'bg-white border border-[#DCE7EE] text-[#0C232B] rounded-bl-sm'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 text-[10px] opacity-80">
                          <span className="font-bold">
                            {isMine ? 'You' : m.senderName} · {m.senderPortal.toUpperCase()}
                          </span>
                          <span className="font-mono">
                            {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed whitespace-pre-wrap">{m.body}</p>
                      </div>
                    </div>
                  );
                })
              )}
              {typingUser && (
                <p className="text-[11px] italic text-[#0D6472]">{typingUser} is typing...</p>
              )}
              <div ref={endRef} />
            </div>

            <form onSubmit={handleSend} className="p-3.5 border-t border-[#E7F0F5] bg-white flex items-center gap-2">
              <input
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  emitTyping(e.target.value.trim().length > 0);
                }}
                placeholder={`Write a message to ${activeThread.title}...`}
                className="flex-1 rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-4 py-2.5 text-xs text-[#063B47] focus:outline-none focus:border-[#0D6472]"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-semibold disabled:opacity-45 transition-colors"
              >
                <Send className="w-3.5 h-3.5" /> Send
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
};

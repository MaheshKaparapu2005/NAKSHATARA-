import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Calendar,
  FileText,
  HelpCircle,
  MessageCircle,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { CandidateApplicationView } from '../../shared/types.ts';

interface SuggestedAction {
  label: string;
  path: string;
}

interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  intent?: 'status_check' | 'interview_schedule' | 'faq' | 'prep_tips' | 'job_discovery' | 'general';
  suggestedActions?: SuggestedAction[];
  quickReplies?: string[];
  error?: boolean;
}

interface CandidateAssistantBotProps {
  mode: 'full' | 'floating';
  applications: CandidateApplicationView[];
  interviews: {
    id: string;
    jobTitle: string;
    round: string;
    scheduledDate: string;
    scheduledTime: string;
    mode: string;
    status: string;
  }[];
  assessments: {
    id: string;
    title: string;
    jobTitle: string;
    dueDate: string;
    status: string;
  }[];
  onNavigate: (path: string) => void;
}

const STARTER_PROMPTS = [
  'Check my application status right now',
  'When is my next interview and how do I join?',
  'How do I reschedule an interview slot?',
  'Give me tailored prep tips for my upcoming round',
];

const INTENT_META: Record<NonNullable<AssistantMessage['intent']>, { label: string; cls: string }> = {
  status_check: { label: 'Live Status', cls: 'bg-[#0095D9]/12 text-[#00699B] border-[#0095D9]/30' },
  interview_schedule: { label: 'Interview Schedule', cls: 'bg-[#39B54A]/12 text-[#1E7E30] border-[#39B54A]/30' },
  faq: { label: 'Interview FAQ', cls: 'bg-[#0D6472]/12 text-[#0D6472] border-[#0D6472]/30' },
  prep_tips: { label: 'Prep Tips', cls: 'bg-[#F5C018]/18 text-[#8E6B00] border-[#F5C018]/45' },
  job_discovery: { label: 'Open Roles', cls: 'bg-[#063B47]/10 text-[#063B47] border-[#063B47]/25' },
  general: { label: 'Assistant', cls: 'bg-[#F3F8FB] text-[#526872] border-[#DCE7EE]' },
};

export const CandidateAssistantBot: React.FC<CandidateAssistantBotProps> = ({
  mode,
  applications,
  interviews,
  assessments,
  onNavigate,
}) => {
  const { apiFetch } = useAuth();
  const [open, setOpen] = useState(mode === 'full');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      intent: 'general',
      text: 'Hi! I’m your Nakshatara Recruitment Assistant. Ask me for real-time updates on your applications, your upcoming interview schedule and joining FAQs, or tailored preparation tips.',
      quickReplies: STARTER_PROMPTS.slice(0, 3),
    },
  ]);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open || mode === 'full') {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, loading, open, mode]);

  const sendQuestion = async (rawText: string) => {
    const question = rawText.trim();
    if (!question || loading) return;

    const userMsg: AssistantMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: question,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const res = await apiFetch<{
        answer: string;
        intent: AssistantMessage['intent'];
        suggestedActions: SuggestedAction[];
        quickReplies: string[];
      }>('/api/candidate/assistant', {
        method: 'POST',
        body: JSON.stringify({
          question,
          history: nextHistory
            .filter((m) => m.id !== 'welcome' && !m.error)
            .slice(-6)
            .map((m) => ({ role: m.role, text: m.text })),
        }),
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: res.answer,
          intent: res.intent,
          suggestedActions: res.suggestedActions,
          quickReplies: res.quickReplies,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          text: (err as Error).message || 'Unable to reach the Recruitment Assistant right now.',
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  const handleReset = () => {
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        intent: 'general',
        text: 'Conversation cleared. How can I help with your application status, interview schedule, or prep today?',
        quickReplies: STARTER_PROMPTS.slice(0, 3),
      },
    ]);
  };

  const upcomingInterviews = interviews.filter((i) => i.status === 'scheduled' || i.status === 'confirmed');
  const pendingAssessments = assessments.filter((a) => a.status !== 'submitted' && a.status !== 'evaluated');

  const chatBody = (
    <>
      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F4F8FA]/50">
        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col gap-1.5 ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
            {m.role === 'assistant' && m.intent && !m.error && (
              <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${INTENT_META[m.intent].cls}`}>
                {INTENT_META[m.intent].label}
              </span>
            )}
            <div
              className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap max-w-[90%] shadow-xs ${
                m.role === 'user'
                  ? 'bg-[#063B47] text-white rounded-br-sm'
                  : m.error
                    ? 'bg-[#E02D30]/10 border border-[#E02D30]/35 text-[#B21F22] rounded-bl-sm'
                    : 'bg-white border border-[#DCE7EE] text-[#0C232B] rounded-bl-sm'
              }`}
            >
              {m.text}
            </div>

            {m.suggestedActions && m.suggestedActions.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {m.suggestedActions.map((act) => (
                  <button
                    key={`${m.id}_${act.path}`}
                    type="button"
                    onClick={() => {
                      onNavigate(act.path);
                      if (mode === 'floating') setOpen(false);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#072D3C] hover:bg-[#0D6472] text-white text-[11px] font-semibold transition-colors"
                  >
                    {act.label} <ArrowRight className="w-3 h-3" />
                  </button>
                ))}
              </div>
            )}

            {m.quickReplies && m.quickReplies.length > 0 && m.id === messages[messages.length - 1]?.id && !loading && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {m.quickReplies.map((qr) => (
                  <button
                    key={qr}
                    type="button"
                    onClick={() => void sendQuestion(qr)}
                    className="px-2.5 py-1 rounded-full bg-white hover:bg-[#E7F3F8] border border-[#DCE7EE] text-[11px] text-[#0D6472] font-medium transition-colors"
                  >
                    {qr}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="flex items-center gap-2 text-xs text-[#0D6472] px-1">
            <Sparkles className="w-3.5 h-3.5 animate-pulse" /> Checking your live status &amp; drafting reply...
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      <form onSubmit={handleSubmit} className="p-3 bg-white border-t border-[#E7F0F5] flex items-center gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about status, interviews, FAQs, or prep..."
          className="flex-1 rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] px-3.5 py-2 text-xs text-[#063B47] focus:outline-none focus:border-[#0D6472]"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          aria-label="Send message"
          className="p-2 rounded-xl bg-[#063B47] hover:bg-[#0D6472] text-white disabled:opacity-45 transition-colors"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </>
  );

  if (mode === 'floating') {
    return (
      <div className="fixed bottom-5 right-5 z-40">
        {open ? (
          <div className="w-[360px] max-w-[92vw] h-[500px] max-h-[80vh] rounded-2xl bg-white border border-[#DCE7EE] shadow-2xl flex flex-col overflow-hidden">
            <header className="px-4 py-3 bg-[#063B47] text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-full bg-[#0095D9] flex items-center justify-center shrink-0">
                  <Bot className="w-4 h-4 text-white" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">AI Recruitment Assistant</p>
                  <p className="text-[10px] text-[#A6F2B1] truncate">Real-time status · FAQs · Prep</p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleReset}
                  title="Clear chat"
                  className="p-1.5 rounded-lg hover:bg-white/10 text-white/80"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Minimize assistant"
                  className="p-1.5 rounded-lg hover:bg-white/10 text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </header>
            {chatBody}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Open AI Recruitment Assistant"
            className="inline-flex items-center gap-2 px-4 py-3 rounded-full bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-bold shadow-xl border border-white/15 transition-transform hover:scale-[1.02]"
          >
            <MessageCircle className="w-4 h-4 text-[#F5C018]" />
            Ask AI Assistant
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* LEFT: Main Full-Page Assistant Chat */}
      <section className="xl:col-span-8 bg-white rounded-2xl border border-[#DCE7EE] flex flex-col h-[600px] overflow-hidden shadow-sm">
        <header className="px-5 py-3.5 bg-[#063B47] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#0095D9] flex items-center justify-center">
              <Bot className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-bold">NAKSHATARA AI Recruitment Assistant</h2>
              <p className="text-[11px] text-[#CBE4EE]">
                Live application status, interview schedule FAQs &amp; tailored prep — strictly private to your account.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold"
          >
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
        </header>
        {chatBody}
      </section>

      {/* RIGHT: Live Context Snapshot & Quick FAQs */}
      <aside className="xl:col-span-4 space-y-4">
        <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#063B47] inline-flex items-center gap-1.5">
            <FileText className="w-4 h-4 text-[#0095D9]" /> Live Account Snapshot
          </h3>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-[#F4F8FA] border border-[#E7F0F5] p-2.5">
              <p className="font-mono text-lg font-extrabold text-[#063B47]">{applications.length}</p>
              <p className="text-[10px] text-[#526872]">Applications</p>
            </div>
            <div className="rounded-xl bg-[#F4F8FA] border border-[#E7F0F5] p-2.5">
              <p className="font-mono text-lg font-extrabold text-[#39B54A]">{upcomingInterviews.length}</p>
              <p className="text-[10px] text-[#526872]">Interviews</p>
            </div>
            <div className="rounded-xl bg-[#F4F8FA] border border-[#E7F0F5] p-2.5">
              <p className="font-mono text-lg font-extrabold text-[#A67806]">{pendingAssessments.length}</p>
              <p className="text-[10px] text-[#526872]">Assessments</p>
            </div>
          </div>

          {upcomingInterviews[0] && (
            <div className="rounded-xl bg-[#E7F6EF]/75 border border-[#39B54A]/30 p-3 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#1E7E30] inline-flex items-center gap-1">
                <Calendar className="w-3 h-3" /> Next Interview
              </p>
              <p className="text-xs font-bold text-[#063B47]">{upcomingInterviews[0].jobTitle}</p>
              <p className="text-[11px] text-[#364F59]">
                {upcomingInterviews[0].round} · {upcomingInterviews[0].scheduledDate} at {upcomingInterviews[0].scheduledTime}
              </p>
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-[#DCE7EE] p-5 space-y-2.5">
          <h3 className="text-sm font-bold text-[#063B47] inline-flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-[#0D6472]" /> Quick Prompts
          </h3>
          <div className="space-y-1.5">
            {STARTER_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void sendQuestion(q)}
                className="w-full text-left px-3 py-2 rounded-xl bg-[#F4F8FA] hover:bg-[#E7F3F8] border border-[#E7F0F5] text-xs font-medium text-[#063B47] transition-colors flex items-center justify-between gap-2"
              >
                <span className="truncate">{q}</span>
                <ArrowRight className="w-3.5 h-3.5 text-[#0D6472] shrink-0" />
              </button>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
};

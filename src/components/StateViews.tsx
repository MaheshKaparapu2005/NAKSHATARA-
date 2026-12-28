import React from 'react';
import { AlertCircle, Lock, Inbox, RefreshCw } from 'lucide-react';

export const LoadingSkeleton: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading content">
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="glass-panel rounded-xl h-24 bg-white" />
      ))}
    </div>
    <div className="glass-panel rounded-2xl p-6 space-y-3 bg-white">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-9 rounded-lg bg-[#E7F3F8]" />
      ))}
    </div>
  </div>
);

export const ErrorState: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div className="glass-panel rounded-2xl p-8 text-center max-w-lg mx-auto my-8">
    <AlertCircle className="w-8 h-8 text-[#E94B3C] mx-auto" />
    <h3 className="text-base font-semibold text-[#063B47] mt-3">Unable to load data</h3>
    <p className="text-sm text-[#526872] mt-1.5">{message}</p>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-[#063B47] hover:bg-[#0D6472] text-white rounded-lg transition-colors"
      >
        <RefreshCw className="w-4 h-4" />
        Retry
      </button>
    )}
  </div>
);

export const EmptyState: React.FC<{ title: string; description: string; action?: React.ReactNode }> = ({
  title,
  description,
  action,
}) => (
  <div className="glass-panel rounded-2xl p-10 text-center">
    <Inbox className="w-8 h-8 text-[#526872]/70 mx-auto" />
    <h3 className="text-base font-semibold text-[#063B47] mt-3">{title}</h3>
    <p className="text-sm text-[#526872] mt-1.5 max-w-md mx-auto">{description}</p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);

export const PermissionDeniedState: React.FC<{ message?: string; action?: React.ReactNode }> = ({
  message = 'You do not have permission to access this portal or resource.',
  action,
}) => (
  <div className="min-h-[60vh] flex items-center justify-center px-4 bg-[#F3F8FB]">
    <div className="glass-panel rounded-2xl p-8 max-w-md w-full text-center border border-[#E94B3C]/30">
      <Lock className="w-9 h-9 text-[#E94B3C] mx-auto" />
      <h2 className="text-lg font-semibold text-[#063B47] mt-4">Access Restricted</h2>
      <p className="text-sm text-[#526872] mt-2 leading-relaxed">{message}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  </div>
);

export const StatusLabel: React.FC<{
  status: string;
  tone?: 'success' | 'warning' | 'error' | 'info' | 'muted';
}> = ({ status, tone = 'info' }) => {
  const colors = {
    success: 'text-[#1D8F59]',
    warning: 'text-[#A67806]',
    error: 'text-[#C93628]',
    info: 'text-[#0D6472]',
    muted: 'text-[#526872]',
  }[tone];
  return <span className={`font-semibold text-xs capitalize whitespace-nowrap ${colors}`}>{status.replace(/_/g, ' ')}</span>;
};

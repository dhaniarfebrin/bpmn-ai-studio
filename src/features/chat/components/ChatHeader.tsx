import { getProviderDisplayName } from '@/lib/providers';
import type { ProviderId } from '@/lib/providers';

interface ChatHeaderProps {
  isConfigured: boolean;
  provider: ProviderId;
}

export function ChatHeader({ isConfigured, provider }: ChatHeaderProps) {
  return (
    <div className="h-14 px-4 py-3 border-b border-slate-200 bg-white flex flex-col justify-center flex-shrink-0">
      <h2 className="text-sm font-semibold text-slate-900">AI Assistant</h2>
      {isConfigured ? (
        <p className="text-xs text-slate-500 mt-0.5">Using {getProviderDisplayName(provider)}</p>
      ) : (
        <p className="text-xs text-amber-600 mt-0.5">Configure API key to start</p>
      )}
    </div>
  );
}

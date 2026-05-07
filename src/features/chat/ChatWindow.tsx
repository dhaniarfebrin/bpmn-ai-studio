import { Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function ChatWindow() {
  return (
    <div className="flex flex-col h-full bg-white">
      {/* Header */}
      <div className="h-14 px-4 py-3 border-b border-slate-200 bg-white flex flex-col justify-center flex-shrink-0">
        <h2 className="text-sm font-semibold text-slate-900">AI Assistant</h2>
        <p className="text-xs text-slate-500 mt-0.5">Describe your BPMN diagram</p>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-white">
        {/* AI Message */}
        <div className="flex items-start gap-3">
          <div className="flex-1 border-l-2 border-indigo-600 pl-3">
            <p className="text-xs font-medium text-slate-600 mb-1">AI</p>
            <p className="text-sm text-slate-700 leading-relaxed">
              Hello! I'm your BPMN AI Assistant. Describe what process you'd like to diagram, and I'll generate a BPMN model for you.
            </p>
          </div>
        </div>

        {/* User Message */}
        <div className="flex justify-end">
          <div className="max-w-xs bg-indigo-100 rounded-lg px-3 py-2">
            <p className="text-xs font-medium text-indigo-900 mb-1 text-right">You</p>
            <p className="text-sm text-indigo-900">
              Create a simple approval workflow
            </p>
          </div>
        </div>

        {/* AI Response Message */}
        <div className="flex items-start gap-3">
          <div className="flex-1 border-l-2 border-indigo-600 pl-3">
            <p className="text-xs font-medium text-slate-600 mb-1">AI</p>
            <p className="text-sm text-slate-700 leading-relaxed">
              Great! I'll create a workflow with: Start → Submit Request → Manager Review → Approval → End. Let me generate the diagram...
            </p>
          </div>
        </div>
      </div>

      {/* Input Area */}
      <div className="h-20 border-t border-slate-200 p-3 bg-white flex-shrink-0">
        <div className="flex gap-2 h-full">
          <Input
            placeholder="Describe your BPMN diagram..."
            className="flex-1 bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-indigo-500"
          />
          <Button
            size="sm"
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 flex items-center gap-2"
          >
            <Send className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

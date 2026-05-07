import { Sparkles } from 'lucide-react';

export function BpmnCanvas() {
  return (
    <div className="relative h-full w-full bg-slate-50 bg-dot-pattern overflow-hidden flex flex-col items-center justify-center">
      {/* Placeholder Badge */}
      <div className="text-center">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-lg bg-indigo-100 mb-4">
          <Sparkles className="w-7 h-7 text-indigo-600" />
        </div>
        <h3 className="text-lg font-semibold text-slate-900 mb-2">Canvas Ready</h3>
        <p className="text-sm text-slate-500 max-w-xs">
          Describe a process in the chat to generate your BPMN diagram
        </p>
      </div>
    </div>
  );
}

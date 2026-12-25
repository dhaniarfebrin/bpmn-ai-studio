import { useState } from 'react';
import { Loader } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { RememberKeyField } from '@/components/RememberKeyField';
import { AiHowToKey, AiKeyField, AiKeyNotices, AiProviderFields } from '@/components/AiKeyFields';
import { useAiKeyForm } from '@/components/useAiKeyForm';
import { ChatgptConnect } from '@/components/ChatgptConnect';
import { isLocalBuild } from '@/lib/chatgpt/status';
import { getProviderDisplayName } from '@/lib/providers';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { useT } from '@/i18n';
import sampleXml from '@/lib/fixtures/sample.bpmn?raw';

interface ConnectAiDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onExploreSample?: () => void;
}

/** First run and "Add my AI key": the short key form. Language and diagnostics live in Settings. */
export function ConnectAiDialog({ open, onOpenChange, onExploreSample }: ConnectAiDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* The body mounts with the dialog, so closing drops unsaved state and reopening starts from the stored config. */}
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <ConnectAiBody onOpenChange={onOpenChange} onExploreSample={onExploreSample} />
      </DialogContent>
    </Dialog>
  );
}

function ConnectAiBody({
  onOpenChange,
  onExploreSample,
}: {
  onOpenChange: (open: boolean) => void;
  onExploreSample?: () => void;
}) {
  const t = useT();
  const form = useAiKeyForm(onOpenChange);
  const { importBpmnFile } = useBpmnModeler();
  const [sampleError, setSampleError] = useState<string | null>(null);

  const handleExploreSample = async () => {
    setSampleError(null);
    try {
      await importBpmnFile(sampleXml, 'sample.bpmn');
      onExploreSample?.();
      onOpenChange(false);
    } catch (error) {
      setSampleError(error instanceof Error ? error.message : t('settings.sampleFailed'));
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('connect.title')}</DialogTitle>
        <DialogDescription>
          {form.selectedProvider === 'router' ? t('settings.descRouter') : t('settings.descProvider')}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4 py-2">
        {isLocalBuild() && <ChatgptConnect onOpenChange={onOpenChange} />}
        <AiKeyNotices form={form} />
        <AiKeyField form={form} />
        <AiHowToKey form={form} />
        {form.providerOpen ? (
          <AiProviderFields form={form} />
        ) : (
          <p className="text-sm text-slate-700">
            {t('connect.provider', { provider: getProviderDisplayName(form.selectedProvider) })}{' · '}
            <button
              type="button"
              onClick={() => form.setProviderOpen(true)}
              className="font-medium text-indigo-600 hover:text-indigo-800"
            >
              {t('connect.change')}
            </button>
          </p>
        )}
        <RememberKeyField />
        {sampleError && (
          <p className="text-xs text-red-600" role="status">
            {sampleError}
          </p>
        )}
      </div>
      <DialogFooter className="gap-2 sm:flex-wrap sm:space-x-0">
        <Button
          variant="link"
          onClick={handleExploreSample}
          disabled={form.isFetching}
          className="h-auto p-0 text-slate-600"
        >
          {t('settings.exploreSample')}
        </Button>
        <div className="flex flex-1 flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={form.isFetching}>
            {t('common.cancel')}
          </Button>
          <Button onClick={form.handleSave} disabled={form.isSaveDisabled} className="flex items-center gap-2">
            {form.isFetching ? (
              <>
                <Loader className="w-4 h-4 animate-spin" />
                {t('settings.fetching')}
              </>
            ) : (
              t('connect.submit')
            )}
          </Button>
        </div>
      </DialogFooter>
    </>
  );
}

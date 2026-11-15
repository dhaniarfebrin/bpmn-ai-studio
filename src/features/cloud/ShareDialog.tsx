import { useState } from 'react';
import { Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { ApiClient } from '@/lib/cloud/apiClient';
import { useT } from '@/i18n';

interface ShareDialogProps {
  api: Pick<ApiClient, 'createShare' | 'revokeShare'>;
  /** The server-side id of the diagram this page shows. */
  cloudId: string;
  name: string;
  /** `toolbar` (default) is the compact editor button; `card` is the labelled button of a Home card. */
  trigger?: 'toolbar' | 'card';
}

type Link = { id: string; url: string };

/**
 * Create, copy and revoke a share link for the diagram on this page. The token is shown once (the
 * server keeps only its hash), so the link lives in this component's state and nowhere else.
 */
export function ShareDialog({ api, cloudId, name, trigger = 'toolbar' }: ShareDialogProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<Link | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const create = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const share = await api.createShare(cloudId);
      if (!share) setMessage(t('cloud.share.notSynced'));
      else setLink({ id: share.id, url: `${window.location.origin}/s/${share.token}` });
    } catch {
      setMessage(t('cloud.share.failed'));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!link) return;
    setBusy(true);
    setMessage(null);
    try {
      await api.revokeShare(link.id);
      setLink(null);
      setMessage(t('cloud.share.revoked'));
    } catch {
      setMessage(t('cloud.share.failed'));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
    } catch {
      setCopied(false); // the field stays selectable for a manual copy
    }
  };

  return (
    <>
      {trigger === 'card' ? (
        <Button variant="outline" size="sm" aria-label={t('home.shareNamed', { name })} onClick={() => setOpen(true)} data-testid="cloud-share">
          {t('cloud.share.open')}
        </Button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="fl-btn" title={t('cloud.share.open')} aria-label={t('cloud.share.open')} data-testid="cloud-share">
          <Share2 className="h-4 w-4 shrink-0" />
          <span className="hidden lg:inline">{t('cloud.share.open')}</span>
        </button>
      )}
      <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) { setCopied(false); setMessage(null); } }}>
        <DialogContent className="sm:max-w-md" data-testid="cloud-share-dialog">
          <DialogHeader>
            <DialogTitle>{t('cloud.share.title', { name })}</DialogTitle>
            <DialogDescription>{t('cloud.share.body')}</DialogDescription>
          </DialogHeader>
          {link && (
            <div className="space-y-2">
              <Input readOnly value={link.url} aria-label={t('cloud.share.linkLabel')} onFocus={(e) => e.currentTarget.select()} data-testid="cloud-share-link" />
              <p className="text-xs text-slate-500">{t('cloud.share.shownOnce')}</p>
            </div>
          )}
          {message && (
            <p role="status" className="text-sm" data-testid="cloud-share-message">
              {message}
            </p>
          )}
          <DialogFooter className="mt-2 flex gap-2 sm:justify-end">
            {link ? (
              <>
                <Button variant="outline" disabled={busy} onClick={() => void revoke()} data-testid="cloud-share-revoke">
                  {t('cloud.share.revoke')}
                </Button>
                <Button onClick={() => void copy()} data-testid="cloud-share-copy">
                  {copied ? t('cloud.share.copied') : t('cloud.share.copy')}
                </Button>
              </>
            ) : (
              <Button disabled={busy} onClick={() => void create()} data-testid="cloud-share-create">
                {busy ? t('cloud.share.creating') : t('cloud.share.create')}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

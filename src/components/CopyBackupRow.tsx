import { useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { Download, Upload, Trash2 } from 'lucide-react';
import { useSandglassStore } from '../store/useSandglassStore';
import { transferCopies } from '../platform/delivery';
import { offerCopyCleanup } from '../store/deliveryCopies';
import { retainedFiles, deliverySize } from '../domain/delivery';

import { t } from '../i18n';
export function CopyBackupRow({ buttonClass, Row }: { buttonClass: string; Row: ComponentType<{ label: string; hint?: string; children: ReactNode }> }) {
  const projects = useSandglassStore(s => s.projects);
  const files = useMemo(() => retainedFiles(projects.flatMap(p => p.deliverables)), [projects]);
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState('');
  const size = deliverySize([...files.values()].reduce((sum, f) => sum + f.size!, 0));
  async function transfer(restore: boolean) {
    setBusy(restore ? t('恢复中…') : t('备份中…'));
    setResult('');
    try {
      await useSandglassStore.getState().flushPersist(true);
      const failed = await transferCopies(restore);
      if (!failed) return;
      const count = files.size - failed.length;
      setResult((restore ? t('已恢复 ') : t('已备份到 Sandglass-Copies · ')) + count + t(' 份') +
        (failed.length ? '，' + failed.length + t(' 份失败。请检查来源、权限和空间后重试') : ''));
    } catch {
      setResult(t('无法处理副本，请检查目录与权限后重试'));
    } finally { setBusy(''); }
  }
  return <Row label={t('交付副本')} hint={t('清单引用 ') + files.size + t(' 份 · ') + size + t('。先恢复普通备份，再选择 Sandglass-Copies 恢复副本。清理前会再次确认')}>
    <div>
      <div className="flex flex-wrap gap-1">
        <button type="button" className={buttonClass} disabled={!!busy || !files.size} onClick={() => void transfer(false)}><Download size={13} />{t('备份副本')}</button>
        <button type="button" className={buttonClass} disabled={!!busy || !files.size} onClick={() => void transfer(true)}><Upload size={13} />{t('恢复副本')}</button>
        <button type="button" className={buttonClass} disabled={!!busy} onClick={() => void offerCopyCleanup(useSandglassStore.getState)}><Trash2 size={13} />{t('清理未引用副本')}</button>
      </div>
      {(busy || result) && <p role="status" className="mt-1 text-xs text-[var(--ink-muted)]">{busy || result}</p>}
    </div>
  </Row>;
}

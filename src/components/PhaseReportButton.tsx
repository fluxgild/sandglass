import { useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { Project } from '../domain/types';
import { useSandglassStore } from '../store/useSandglassStore';
import { buildProjectPhaseReportMarkdown } from '../utils/artifactExport';
import { Dialog } from './Dialog';
import { desktopBridge } from '../platform/desktop';

import { t } from '../i18n';
export function PhaseReportButton({ project, milestoneId, children, className, style, title }: {
  project: Project; milestoneId: string | null; children: ReactNode; className?: string; style?: React.CSSProperties; title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); button.current?.focus({ preventScroll: true }); };
  return <>
    <button ref={button} type="button" tabIndex={0} title={title} className={className} style={style} onClick={() => { setLinks(false); setOpen(true); }}>{children}</button>
    {open && <ReportContents project={project} milestoneId={milestoneId} links={links} changeLinks={setLinks} close={close}/>}
  </>;
}
function ReportContents({ project, milestoneId, links, changeLinks, close }: {
  project: Project; milestoneId: string | null; links: boolean; changeLinks: (v: boolean) => void; close: () => void;
}) {
  const tasks = useSandglassStore(s => s.tasks);
  const focusSessions = useSandglassStore(s => s.focusSessions);
  const notes = useSandglassStore(s => s.notes);
  const markdown = buildProjectPhaseReportMarkdown(project, tasks, focusSessions, milestoneId, notes, links);
  async function copy() {
    const { showToast } = useSandglassStore.getState();
    try {
      await navigator.clipboard.writeText(markdown);
      showToast(t('已复制结构化阶段汇报 Markdown 到剪贴板'));
    } catch {
      try {
        const file = milestoneId ? `stage-${milestoneId}.md` : `report-${project.id}.md`;
        if (!await desktopBridge.saveTextFile(file, markdown)) return;
        showToast(t('已导出阶段汇报'));
      } catch (err) {
        showToast(t('导出汇报失败：') + String(err));
        return;
      }
    }
    close();
  }
  const title = milestoneId ? t('阶段汇报') : t('项目汇报');
  return <Dialog open containFocus onClose={close} size="md" ariaLabel={title}>
    <header className="flex items-center justify-between px-5 pt-4"><h2 className="sg-section-title">{title}</h2>
      <button type="button" tabIndex={0} onClick={close} aria-label={t('关闭汇报')}><X size={16}/></button></header>
    <label className="flex items-center gap-2 px-5 py-3 text-xs"><input autoFocus type="checkbox" tabIndex={0} checked={links} onChange={e => changeLinks(e.target.checked)}/>{t('附上网页链接')}</label>
    <pre className="mx-5 min-h-0 overflow-y-auto whitespace-pre-wrap break-words rounded-[var(--radius-md)] bg-[var(--bg-elevated)] p-3 text-xs leading-relaxed">{markdown}</pre>
    <footer className="flex justify-end gap-3 px-5 py-3 text-xs"><button type="button" tabIndex={0} onClick={close}>{t('关闭')}</button>
      <button type="button" tabIndex={0} className="px-btn-primary rounded-[var(--radius-btn)] bg-[var(--accent)] px-3 py-1.5" onClick={() => void copy()}>{t('复制汇报')}</button></footer>
  </Dialog>;
}

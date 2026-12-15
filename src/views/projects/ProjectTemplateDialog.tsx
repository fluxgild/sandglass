import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { Dialog } from '../../components/Dialog';
import { ProjectTagChips } from '../../components/ProjectTagPicker';
import { DateField } from '../../components/DateField';
import { Select } from '../../components/Select';
import { projectDateError } from '../../domain/projectDates';
import { nextPhaseStart, phasesFromTemplate, templateDays } from '../../domain/projectTemplates';
import type { Project } from '../../domain/types';
import { useSandglassStore } from '../../store/useSandglassStore';
import { todayIso } from '../../utils/date';
import { PhaseDeadlineNotice } from './PhaseDeadlineNotice';

import { t as _t } from '../../i18n';
const fieldClass = 'h-9 w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--field-border)] bg-[var(--bg-field)] px-3 text-[13px] text-[var(--ink-primary)]';
const labelClass = 'mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]';

function Preview({ rows, appending }: { rows: ReturnType<typeof phasesFromTemplate>; appending: boolean }) {
  const count = rows.reduce((sum, p) => sum + (p.deliverables?.length ?? 0), 0);
  const date = (iso: string, relativeTo = rows[0].startDate) => (
    <time className="inline-block" dateTime={iso} title={iso}>{iso.slice(0, 4) === relativeTo.slice(0, 4) ? iso.slice(5) : iso}</time>
  );
  return (
    <section aria-label={_t('模板预览')}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-[13px] font-semibold">{appending ? _t('待追加') : _t('将创建')}</h3>
        <span className="text-xs text-[var(--ink-secondary)]">{rows.length} {_t('个阶段 ·')} {count} {_t('个交付物 · 0 项任务')}</span>
      </div>
      <table className="w-full table-fixed border-collapse text-left text-xs">
        <thead className="bg-[var(--badge-bg)] text-[var(--ink-muted)]">
          <tr>
            <th scope="col" className="w-1/2 px-2 py-1.5 font-medium sm:w-[27%]">{_t('阶段')}<span className="sm:hidden"> {_t('/ 起止')}</span></th>
            <th scope="col" className="hidden w-[28%] px-2 py-1.5 font-medium sm:table-cell">{_t('起止')}</th>
            <th scope="col" className="px-2 py-1.5 font-medium">{_t('交付物')}</th>
            <th scope="col" className="hidden w-[17%] py-1.5 pr-2 text-right font-medium sm:table-cell">{_t('交付日期')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-[var(--hairline)] align-top">
              <th scope="row" className="break-words px-2 py-2 text-left font-medium">
                {row.title}
                <span className="font-mono-num mt-1 block text-[11px] font-normal text-[var(--ink-secondary)] sm:hidden">{date(row.startDate)} – {date(row.date, row.startDate)}</span>
              </th>
              <td className="font-mono-num hidden px-2 py-2 text-[var(--ink-secondary)] sm:table-cell">
                {date(row.startDate)} – {date(row.date, row.startDate)}
              </td>
              <td className="break-words px-2 py-2">
                {row.deliverables?.join('、') || '—'}
                {!!row.deliverables?.length && <span className="mt-1 block text-[11px] text-[var(--ink-secondary)] sm:hidden">{date(row.date)} {_t('到期')}</span>}
              </td>
              <td className="font-mono-num hidden py-2 pr-2 text-right text-[var(--ink-secondary)] sm:table-cell">
                {row.deliverables?.length ? date(row.date) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

type Props = { project?: Project; onClose: () => void; onCreated?: (project: Project) => void };

export function ProjectTemplateDialog({ project, onClose, onCreated }: Props) {
  const templates = useSandglassStore((s) => s.settings.projectTemplates);
  const addProject = useSandglassStore((s) => s.addProject);
  const appendProjectTemplate = useSandglassStore((s) => s.appendProjectTemplate);
  const [title, setTitle] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [start, setStart] = useState(() => project ? nextPhaseStart(project.milestones) : todayIso());
  const [prefix, setPrefix] = useState('');
  const [deadline, setDeadline] = useState('');
  const [tag, setTag] = useState<string>();
  const [more, setMore] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const selector = useRef<HTMLButtonElement>(null);
  const appending = !!project;
  // macOS WebKit 默认跳过未显式加入 Tab 顺序的按钮。
  const buttonTabIndex = appending ? 0 : undefined;
  useLayoutEffect(() => {
    if (appending) selector.current?.focus();
  }, [appending]);
  const template = templates.find((t) => t.id === templateId);
  const needsStart = !!project || !!template;
  const startDate = start || (needsStart ? '' : todayIso());
  const rows = template && start ? phasesFromTemplate(template, start, prefix) : [];
  const groups = [...new Set(templates.map((t) => t.tag || _t('未分类')))];
  const options = groups.flatMap((group) => templates.filter((t) => (t.tag || _t('未分类')) === group).map((t) => ({
    value: t.id, label: t.name, group, hint: _t('{0} 段 · {1} 天', [t.phases.length, templateDays(t)]), disabled: !!project && !t.phases.length,
  })));
  const heading = project ? _t('从模板追加') : _t('新建项目');
  const dateError = projectDateError(startDate, deadline);
  const valid = project ? rows.length > 0 : title.trim() && !dateError;

  function keepTabInDialog(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== 'Tab') return;
    const controls = event.currentTarget.querySelectorAll<HTMLElement>('button:enabled, input:enabled');
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.target !== (event.shiftKey ? first : last)) return;
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || submitting) return;
    setSubmitting(true);
    try {
      if (project) {
        if (!await appendProjectTemplate(project.id, templateId, start, prefix)) return;
      } else {
        const created = await addProject({ title, tag, startDate, deadline: deadline || null, templateId: templateId || null });
        onCreated?.(created);
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  const startField = (
    <div className="min-w-0">
      <span className={labelClass}>{_t('起始日')}</span>
      <DateField label={_t('起始日')} required={needsStart} value={start} onChange={setStart} className="w-full" />
    </div>
  );

  return (
    <Dialog open onClose={onClose} ariaLabel={heading}>
      <form onSubmit={(e) => void submit(e)} onKeyDown={appending ? keepTabInDialog : undefined} className="flex min-h-0 flex-col scheme-light [[data-theme=dark]_&]:scheme-dark">
        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-5 sm:px-6">
          <div className="min-w-0">
            <h2 className="sg-section-title">{heading}</h2>
            {project && <p className="mt-1 break-words text-xs text-[var(--ink-muted)]">{project.title}</p>}
          </div>
          <button type="button" tabIndex={buttonTabIndex} aria-label={_t('关闭弹窗')} onClick={onClose} className="rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-hover)]"><X size={16} /></button>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
          {!project && (
            <label className="block">
              <span className={labelClass}>{_t('项目名称')}</span>
              <input autoFocus required value={title} placeholder={_t('例如 CRM 系统')} onChange={(e) => setTitle(e.target.value)} className={fieldClass} />
            </label>
          )}
          <div className={template && !project ? 'grid gap-3 sm:grid-cols-[3fr_2fr]' : ''}>
            <div className="min-w-0">
              <span className={labelClass}>{_t('阶段模板')}{!project && <span className="ml-1.5 font-normal text-[var(--ink-muted)]">{_t('可选')}</span>}</span>
              <Select ref={selector} tabIndex={buttonTabIndex} ariaLabel={_t('阶段模板')} value={templateId} onChange={(id) => {
                setTemplateId(id);
                if (id) setTag(undefined);
              }}
                placeholder={_t('选择模板')} options={[...(!project ? [{ value: '', label: _t('不用模板') }] : []), ...options]} className="h-9 w-full" />
            </div>
            {template && !project && startField}
          </div>
          {project && !templates.some((t) => t.phases.length) && <p className="text-xs text-[var(--ink-muted)]">{_t('请先在「设置 › 项目分类与模板」添加含阶段的模板')}</p>}
          {project && (
            <div className="grid grid-cols-2 gap-3">
              {startField}
              <label className="min-w-0">
                <span className={labelClass}>{_t('阶段名称前缀')} <span aria-hidden="true" className="font-normal text-[var(--ink-muted)]">{_t('可选')}</span></span>
                <input aria-label={_t('阶段名称前缀')} value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder={_t('例如 v1.1')} className={fieldClass} />
              </label>
            </div>
          )}
          {template && start && <>
            <Preview rows={rows} appending={!!project} />
            <PhaseDeadlineNotice end={rows[rows.length - 1]?.date} deadline={project?.deadline ?? deadline} />
          </>}
          {template && !start && <p className="text-xs text-[var(--ink-muted)]">{_t('填写起始日后可预览排期')}</p>}
          {!project && <div className="border-t border-[var(--hairline)] pt-2">
            <button type="button" aria-expanded={more} onClick={() => setMore(!more)}
              className="flex w-full items-center gap-2 rounded py-1.5 text-left text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]">
              <ChevronDown size={14} className={`transition-transform motion-reduce:transition-none ${more ? '' : '-rotate-90'}`} />
              <span>{_t('分类与日期')}</span>
              <span aria-hidden="true" className="ml-auto text-[var(--ink-muted)]">{(tag ?? template?.tag) || _t('未分类')} · {deadline || _t('无截止日')}</span>
            </button>
            {more && <div className="mt-3 space-y-3 pb-1">
              <div>
                <span className={labelClass}>{_t('项目分类')}</span>
                <div className="text-xs"><ProjectTagChips value={tag ?? template?.tag ?? ''} onChange={setTag} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {!template && startField}
                <div className="min-w-0">
                  <span className={labelClass}>{_t('项目截止日期')} <span aria-hidden="true" className="font-normal text-[var(--ink-muted)]">{_t('可留空')}</span></span>
                  <DateField label={_t('项目截止日期')} value={deadline} onChange={setDeadline} className="w-full" />
                </div>
              </div>
            </div>}
            {dateError && <p role="alert" className="mt-2 text-xs text-[var(--danger)]">{dateError}</p>}
          </div>}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--hairline)] bg-[var(--bg-elevated)] px-5 py-3 sm:px-6">
          <button type="button" tabIndex={buttonTabIndex} onClick={onClose} className="rounded-[var(--radius-btn)] px-3 py-2 text-xs hover:bg-[var(--bg-hover)]">{_t('取消')}</button>
          <button type="submit" tabIndex={buttonTabIndex} disabled={!valid || submitting}
            className="px-btn-primary rounded-[var(--radius-btn)] bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--on-accent)] disabled:opacity-40">
            {project ? _t('确认追加') : _t('创建项目')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

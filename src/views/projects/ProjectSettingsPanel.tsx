import { MarkdownField } from '../../components/MarkdownField';
import { pathHint } from '../../platform/system';
import { MaterialNameHint } from './MaterialNameHint';
import { MaterialChecks } from './MaterialChecks';
import { useLayoutEffect, useMemo, useState } from 'react';
import { FolderOpen, Link2, Trash2 } from 'lucide-react';
import { DateRangeField } from '../../components/DateField';
import { ProjectTagMenu } from '../../components/ProjectTagPicker';
import { projectDateError } from '../../domain/projectDates';
import { LinkKindPicker } from '../../components/ProjectLinkKind';
import type { Project, ProjectLink } from '../../domain/types';
import { desktopBridge } from '../../platform/desktop';
import { useSandglassStore } from '../../store/useSandglassStore';
import { COLOR_PRESETS } from './shared';
import { ResourceList } from './ResourceList';
import { DeliverableResources } from './DeliverableResources';
import { externalUrl, LINK_HINT, materialName, projectMaterials } from '../../domain/deliverables';

/** 「资料与设置」：名称、颜色、分类、日期、服务对象、说明；本地路径与外部链接；删除项目 */
import { t } from '../../i18n';
export function ProjectSettingsPanel({ project, focusSource }: { project: Project; focusSource?: { sourceId?: string } | null }) {
  useLayoutEffect(() => {
    if (focusSource?.sourceId) document.getElementById('project-material-' + focusSource.sourceId)?.focus();
  }, [focusSource]);
  const {
    updateProject,
    deleteProject,
    addProjectLink,
    addLocalResource,
    showToast,
  } = useSandglassStore();

  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkKind, setLinkKind] = useState<ProjectLink['kind']>('repo');
  const [pathLabel, setPathLabel] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [pathValue, setPathValue] = useState('');
  const [pathKind, setPathKind] = useState<'folder' | 'file'>('folder');
  const materials = useMemo(() => projectMaterials(project), [project]);
  const origin = useMemo(() => ({ label: t('资料与设置'), projectTarget: { kind: 'context' as const } }), []);
  const defaultName = pathValue.trim() ? materialName(pathKind, pathValue.trim()) : '';
  const [dateDraft, setDateDraft] = useState<{ startDate?: string; deadline?: string }>({});
  const startDate = dateDraft.startDate ?? project.startDate;
  const deadline = dateDraft.deadline ?? project.deadline ?? '';
  const dateError = projectDateError(startDate, deadline);

  function editDates(nextStart: string, nextDeadline: string) {
    if (projectDateError(nextStart, nextDeadline || null)) {
      setDateDraft({ startDate: nextStart, deadline: nextDeadline });
      return;
    }
    setDateDraft({});
    void updateProject(project.id, { startDate: nextStart, deadline: nextDeadline || null });
  }

  const handlePickNativePath = async (directory: boolean) => {
    const picked = await desktopBridge.pickLocalPath(directory);
    if (picked) {
      setPathValue(picked);
      setPathKind(directory ? 'folder' : 'file');
      setPathLabel(label => label?.trim() ? label : null);
    } else {
      showToast(t('浏览器预览模式下请直接粘贴本机路径；打包后的桌面端支持原生系统选择器'));
    }
  };

  return (
    <div className="grid grid-cols-1 gap-10 pt-2 xl:grid-cols-2">
      {/* Project Identity & Resume Context */}
      <div
        className="sg-l2"
      >
        <h3 className="sg-section-title mb-3.5">{t('项目信息与服务对象')}</h3>
        <div className="flex flex-col gap-3 text-xs">
          <div>
            <label className="mb-1 block font-medium" style={{ color: 'var(--ink-muted)' }}>
              {t('项目颜色')}
            </label>
            <div className="flex flex-wrap gap-2 py-1">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => void updateProject(project.id, { color: c })}
                  aria-label={t('改用颜色 {0}', [c])}
                  aria-pressed={project.color === c}
                  className="h-5 w-5 rounded-[var(--radius-sm)]"
                  style={{
                    background: c,
                    boxShadow:
                      project.color === c ? '0 0 0 2px var(--bg-surface), 0 0 0 4px var(--accent)' : 'none',
                  }}
                />
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium" style={{ color: 'var(--ink-muted)' }}>
              {t('项目名称')}
            </label>
            <input
              value={project.title}
              onChange={(e) => void updateProject(project.id, { title: e.target.value })}
              className="w-full rounded-[var(--radius-md)] px-3 py-2 text-sm font-semibold outline-none"
              style={{ background: 'var(--badge-bg)', color: 'var(--ink-primary)' }}
            />
          </div>
          <div>
            <span className="mb-1 block font-medium" style={{ color: 'var(--ink-muted)' }}>
              {t('分类')}
            </span>
            <div className="flex">
              <ProjectTagMenu projectId={project.id} tag={project.tag} />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium" style={{ color: 'var(--ink-muted)' }}>
              {t('服务对象 / 投稿目标（为谁做、交给谁）')}
            </label>
            <input
              value={project.stakeholder}
              onChange={(e) =>
                void updateProject(project.id, { stakeholder: e.target.value })
              }
              placeholder={t('例如：星辰制造企业（客户交付）/ NeurIPS 2026 投稿 / 课题组内部')}
              className="w-full rounded-[var(--radius-md)] px-3 py-2 text-xs outline-none"
              style={{ background: 'var(--badge-bg)', color: 'var(--ink-primary)' }}
            />
          </div>
          <div className="max-w-[440px]">
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className="font-medium text-[var(--ink-muted)]">
                {t('起止日期')} <span aria-hidden="true" className="font-normal">{t('截止可留空')}</span>
              </span>
              {(deadline || project.deadline) && <button type="button" aria-label={t('清除截止日')} onClick={() => editDates(startDate, '')}
                className="shrink-0 text-xs text-[var(--accent-ink)] hover:underline">{t('清除截止')}</button>}
            </div>
            <DateRangeField from={startDate} to={deadline} labels={[t('起始日期'), t('项目截止日期')]} endOptional onChange={editDates}
              invalid={!!dateError} describedBy={dateError ? 'project-date-error' : undefined} />
          </div>
          {dateError && <p data-unsaved id="project-date-error" role="alert" className="text-xs text-[var(--danger)]">{dateError}</p>}
          <div>
            <label className="mb-1 block font-medium" style={{ color: 'var(--ink-muted)' }}>
              {t('项目说明')}
            </label>
            <MarkdownField key={project.id} label={t('项目说明')} value={project.description}
              onChange={description => void updateProject(project.id, { description })} />
          </div>

          <div
            className="mt-4 flex items-center justify-between gap-3 rounded-[var(--radius-md)] px-3 py-2.5"
            style={{ border: '1px solid var(--danger-soft)' }}
          >
            <span style={{ color: 'var(--ink-muted)' }}>{t('删除项目后，关联任务保留为「无项目」')}</span>
            <button
              type="button"
              onClick={() => void deleteProject(project.id)}
              className="flex shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--danger-soft)]"
              style={{ color: 'var(--danger)' }}
            >
              <Trash2 size={13} />
              {t('删除项目')}
            </button>
          </div>
        </div>
      </div>

      {/* Local File/Folder Bindings + External Links */}
      <div className="flex flex-col gap-4">
        {/* Local Paths */}
        <div
          className="sg-l2 pb-5"
          style={{ borderBottom: '1px solid var(--hairline)' }}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="sg-section-title flex items-center gap-1.5">
              <FolderOpen size={15} style={{ color: 'var(--ink-muted)' }} />
              {t('绑定的本地目录与文件')}
            </h3>
            <div className="flex gap-1.5">
              <button type="button" className="sg-link mr-1 text-xs" onClick={() => setChecking(true)}>检查本地资料</button>
              {checking && <MaterialChecks projectId={project.id} onClose={() => setChecking(false)} />}
              <button
                type="button"
                onClick={() => void handlePickNativePath(true)}
                className="rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium hover:bg-[var(--bg-hover)]"
                style={{ background: 'var(--badge-bg)', color: 'var(--ink-secondary)' }}
              >
                {t('选目录')}
              </button>
              <button
                type="button"
                onClick={() => void handlePickNativePath(false)}
                className="rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium hover:bg-[var(--bg-hover)]"
                style={{ background: 'var(--badge-bg)', color: 'var(--ink-secondary)' }}
              >
                {t('选文件')}
              </button>
            </div>
          </div>

          <ResourceList project={project} kind="localPaths" />

          <form data-unsaved={!!(pathLabel?.trim() || pathValue.trim()) || undefined}
            onSubmit={(e) => {
              e.preventDefault();
              if (!pathValue.trim()) return;
              void addLocalResource(project.id, {
                label: pathLabel?.trim() || defaultName,
                path: pathValue,
                kind: pathKind,
              });
              setPathLabel(null);
              setPathValue('');
            }}
            className="grid grid-cols-1 gap-2 sm:grid-cols-[120px_minmax(0,1fr)_auto]"
          >
            <input
              value={pathLabel ?? defaultName}
              onChange={(e) => setPathLabel(e.target.value)}
              placeholder={t('名称（如代码仓）')}
              className="rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs outline-none"
              style={{ background: 'var(--badge-bg)', color: 'var(--ink-primary)' }}
            />
            <input
              value={pathValue}
              onChange={(e) => setPathValue(e.target.value)}
              placeholder={pathHint}
              className="font-mono-num rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs outline-none"
              style={{ background: 'var(--badge-bg)', color: 'var(--ink-primary)' }}
            />
            <button
              type="submit"
              className="px-btn-primary rounded-[var(--radius-sm)] px-3 py-1.5 text-xs font-semibold text-[var(--on-accent)]"
              style={{ background: 'var(--accent)' }}
            >
              {t('绑定')}
            </button>
            <MaterialNameHint draft={{ name: pathLabel ?? '', kind: pathKind, value: pathValue }} others={materials} onChoose={setPathLabel} />
          </form>
        </div>

        {project.deliverables.some(d => d.materialRefs.length > 0) && <section className="sg-l2 pb-5">
          <h3 className="sg-section-title mb-2">{t('交付材料')}</h3>
          <DeliverableResources project={project} origin={origin}/>
        </section>}

        {/* External Links */}
        <div
          className="sg-l2 pb-5"
          style={{ borderBottom: '1px solid var(--hairline)' }}
        >
          <h3 className="sg-section-title mb-3 flex items-center gap-1.5">
            <Link2 size={15} style={{ color: 'var(--ink-muted)' }} />
            {t('关联外部链接')}
          </h3>

          <ResourceList project={project} kind="links" />

          <form data-unsaved={!!(linkLabel.trim() || linkUrl.trim()) || undefined}
            onSubmit={(e) => {
              e.preventDefault();
              if (!linkUrl.trim()) return;
              if (!externalUrl(linkUrl)) { useSandglassStore.getState().showToast(LINK_HINT); return; }
              void addProjectLink(project.id, {
                label: linkLabel || linkUrl,
                url: linkUrl,
                kind: linkKind,
              });
              setLinkLabel('');
              setLinkUrl('');
            }}
            className="flex flex-col gap-2"
          >
            <LinkKindPicker value={linkKind} onChange={setLinkKind} />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[120px_minmax(0,1fr)_auto]">
              <input
                value={linkLabel}
                onChange={(e) => setLinkLabel(e.target.value)}
                placeholder={t('链接名称')}
                className="rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs outline-none"
                style={{ background: 'var(--badge-bg)', color: 'var(--ink-primary)' }}
              />
              <input
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://github.com/..."
                className="font-mono-num rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs outline-none"
                style={{ background: 'var(--badge-bg)', color: 'var(--ink-primary)' }}
              />
              <button
                type="submit"
                className="px-btn-primary rounded-[var(--radius-sm)] px-3 py-1.5 text-xs font-semibold text-[var(--on-accent)]"
                style={{ background: 'var(--accent)' }}
              >
                {t('添加')}
              </button>
            </div>
            <MaterialNameHint draft={{ name: linkLabel.trim() || linkUrl, kind: 'link', value: linkUrl }} others={materials} onChoose={setLinkLabel} />
          </form>
        </div>
      </div>
    </div>
  );
}

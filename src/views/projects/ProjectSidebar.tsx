import { useEffect, useRef, useState } from 'react';
import { ChevronRight, PanelLeftClose, PanelLeftOpen, PanelTop, Plus, FolderKanban } from 'lucide-react';
import type { ProjectHealthItem } from '../../domain/telemetry';
import { isoDateOfTs } from '../../utils/date';
import { ResizeHandle } from '../../components/ResizeHandle';
import { clampWidth, resolveSidebarDrag } from '../../utils/resizable';
import { PROJECT_SIDEBAR, PROJECT_SIDEBAR_DEFAULT } from './projectListPrefs';
import { SortableProjectRows, SwitcherRow } from './ProjectTabs';
import { EmptyState } from '../../components/EmptyState';

import { t } from '../../i18n';
export type ProjectListLayout = 'tabs' | 'sidebar';

const iconBtn =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-btn)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]';

/**
 * 竖排项目侧栏：项目上下排开，按住拖动排序；已归档的折叠在底部。
 * 右缘可拖动改宽度（双击恢复默认），往左拖到底或点按钮收起成窄条，窄条上点色点也能切换项目，
 * 从窄条右缘往外拖就展开。
 */
export function ProjectSidebar({
  open,
  archived,
  selectedId,
  width,
  collapsed,
  onSelect,
  onMove,
  onCreate,
  onWidthChange,
  onCollapsedChange,
  onLayoutChange,
}: {
  open: ProjectHealthItem[];
  archived: ProjectHealthItem[];
  selectedId: string | null;
  width: number;
  collapsed: boolean;
  onSelect: (id: string) => void;
  onMove: (activeId: string, overId: string) => void;
  onCreate: () => void;
  onWidthChange: (width: number) => void;
  onCollapsedChange: (collapsed: boolean) => void;
  onLayoutChange: (layout: ProjectListLayout) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const selectedArchived = archived.some((h) => h.project.id === selectedId);
  const [showArchived, setShowArchived] = useState(selectedArchived);
  // 拖动途中的预览只放在组件里，松手再存，避免每一帧都写偏好
  const [preview, setPreview] = useState<ReturnType<typeof resolveSidebarDrag> | null>(null);
  const shownCollapsed = preview ? preview.collapsed : collapsed;
  const shownWidth = shownCollapsed ? PROJECT_SIDEBAR.rail : preview && !preview.collapsed ? preview.width : width;

  // 选中的是已归档项目时，把归档区展开，选中项才看得见
  if (selectedArchived && !showArchived) setShowArchived(true);

  useEffect(() => {
    if (!selectedId || collapsed) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-prow="${CSS.escape(selectedId)}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [selectedId, collapsed]);

  const handle = (
    <ResizeHandle
      label={t('调整项目侧栏宽度')}
      value={shownWidth}
      min={PROJECT_SIDEBAR.min}
      max={PROJECT_SIDEBAR.max}
      title={shownCollapsed ? t('往右拖动展开项目侧栏') : t('拖动调整宽度，往左拖到底收起；双击恢复默认')}
      onDrag={(raw) => setPreview(resolveSidebarDrag(raw, PROJECT_SIDEBAR))}
      onDragEnd={(raw) => {
        setPreview(null);
        const next = resolveSidebarDrag(raw, PROJECT_SIDEBAR);
        if (next.collapsed !== collapsed) onCollapsedChange(next.collapsed);
        if (!next.collapsed && next.width !== width) onWidthChange(next.width);
      }}
      onReset={() => (collapsed ? onCollapsedChange(false) : onWidthChange(PROJECT_SIDEBAR_DEFAULT))}
      onStep={(d) => {
        if (collapsed) {
          if (d > 0) onCollapsedChange(false);
          return;
        }
        onWidthChange(clampWidth(width + d, PROJECT_SIDEBAR));
      }}
    />
  );

  // 主区滚动时侧栏停在顶部，列表自己内部滚动
  const frame = 'sticky top-1 flex h-[calc(100vh-5.25rem)] shrink-0 flex-col self-start';

  const railItems = selectedArchived ? [...open, ...archived.filter((h) => h.project.id === selectedId)] : open;

  // 收起和展开共用同一个外壳和拖动条：拖动途中在两种形态间切换时，拖动条不会被换掉
  return (
    <aside
      aria-label={shownCollapsed ? t('项目列表（已收起）') : t('项目列表')}
      className={`${frame} relative`}
      style={{ width: shownWidth, borderRight: '1px solid var(--hairline)' }}
    >
      {shownCollapsed ? (
        <div className="flex min-h-0 flex-1 flex-col items-center gap-1 pr-1.5" style={{ color: 'var(--ink-muted)' }}>
          <button type="button" onClick={() => onCollapsedChange(false)} title={t('展开项目侧栏')} aria-label={t('展开项目侧栏')} className={iconBtn}>
            <PanelLeftOpen size={15} />
          </button>
          <div className="flex min-h-0 flex-1 flex-col items-center gap-0.5 overflow-y-auto overscroll-contain pt-1">
            {railItems.map((h) => {
              const selected = h.project.id === selectedId;
              return (
                <button
                  key={h.project.id}
                  type="button"
                  onClick={() => onSelect(h.project.id)}
                  title={h.project.title}
                  aria-label={h.project.title}
                  aria-current={selected || undefined}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-btn)] hover:bg-[var(--bg-hover)]"
                  style={{ background: selected ? 'var(--bg-hover)' : undefined }}
                >
                  <span
                    className="rounded-[var(--radius-dot)]"
                    style={{
                      width: selected ? 10 : 8,
                      height: selected ? 10 : 8,
                      background: h.project.color,
                      opacity: h.project.status === 'done' ? 0.55 : 1,
                    }}
                  />
                </button>
              );
            })}
          </div>
          <button type="button" onClick={onCreate} title={t('新建项目')} aria-label={t('新建项目')} className={iconBtn}>
            <Plus size={15} />
          </button>
        </div>
      ) : (
        <>
          <div className="flex h-8 shrink-0 items-center gap-0.5 pl-2 pr-2" style={{ color: 'var(--ink-muted)' }}>
            <span className="flex-1 truncate text-xs font-medium">
              {t('项目')} <span className="font-mono-num">{open.length}</span>
            </span>
            <button type="button" onClick={onCreate} title={t('新建项目')} aria-label={t('新建项目')} className={iconBtn}>
              <Plus size={15} />
            </button>
            <button type="button" onClick={() => onLayoutChange('tabs')} title={t('改为横排标签')} aria-label={t('改为横排标签')} className={iconBtn}>
              <PanelTop size={15} />
            </button>
            <button type="button" onClick={() => onCollapsedChange(true)} title={t('收起项目侧栏')} aria-label={t('收起项目侧栏')} className={iconBtn}>
              <PanelLeftClose size={15} />
            </button>
          </div>

          <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2 pr-2">
            {open.length === 0 && <EmptyState icon={FolderKanban} className="px-2">{t('没有进行中的项目')}</EmptyState>}
            <SortableProjectRows items={open} selectedId={selectedId} onPick={onSelect} onMove={onMove} />

            {archived.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setShowArchived((v) => !v)}
                  aria-expanded={showArchived}
                  className="sg-menu-group mt-2 flex w-full items-center gap-1 pt-2 text-left hover:text-[var(--ink-secondary)]"
                  style={{ borderTop: '1px solid var(--hairline)' }}
                >
                  <ChevronRight size={12} className={`transition-transform duration-150 ${showArchived ? 'rotate-90' : ''}`} />
                  {t('已归档')} <span className="font-mono-num">{archived.length}</span>
                </button>
                {showArchived &&
                  archived.map((h) => (
                    <SwitcherRow
                      key={h.project.id}
                      h={h}
                      sortable={false}
                      selected={h.project.id === selectedId}
                      onPick={() => onSelect(h.project.id)}
                      meta={h.project.completedAt ? isoDateOfTs(h.project.completedAt) : ''}
                    />
                  ))}
              </>
            )}
          </div>
        </>
      )}
      {handle}
    </aside>
  );
}

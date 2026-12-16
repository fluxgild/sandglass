import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSeedSnapshot } from '../data/seed';
import type { Project } from '../domain/types';
import { desktopBridge } from '../platform/desktop';
import { checkBinding, compareProbe, type Probe } from '../platform/materialChecks';
import { useSandglassStore as store } from '../store/useSandglassStore';
import { MaterialChecks } from '../views/projects/MaterialChecks';
import { WordLayout } from '../views/projects/OfficeLayout';
import { MaterialPreview } from '../views/projects/MaterialPreview';
import { ResourceMenu } from '../views/projects/ProjectHeader';

const seed = createSeedSnapshot().projects[0];
const item = { id: 'm', path: '/研究/数据.xlsx', label: '数据', kind: 'file' as const };
const project: Project = { ...seed, title: '论文项目', localPaths: [item], links: [], deliverables: [
  { ...seed.deliverables[0], title: '统计表', materialRefs: [{ id: item.id, evidence: true }] },
] };
const other = { ...project, id: 'other', title: '另一项目', localPaths: [{ ...item, id: 'm2', path: '/投稿/数据.xlsx', deliverableOnly: true }] };
const initial: Probe = { source: 'a', stamp: { size: 23, modified: 3000 }, sha256: 'old' };
const newer = { ...initial, sha256: 'new' };
const invoke = vi.fn();
const slides = vi.hoisted(() => ({ postMessage: vi.fn(), terminate: vi.fn(), onmessage: null as Worker['onmessage'] }));
vi.mock('../views/projects/pptx.worker?worker&inline', () => ({
  default: class { constructor() { return slides; } },
}));
const target = { projectId: project.id, id: item.id, relative: '', root: item.path };
const check = () => checkBinding(project, item, new AbortController().signal);
const click = async (label: string) => fireEvent.click(await screen.findByText(label));

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  store.setState({ projects: [project, other], flushPersist: vi.fn(async () => {}), persist: vi.fn(async () => {}) });
  invoke.mockReset();
  Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: { invoke } });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
  store.setState(store.getInitialState(), true);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('基准只保存在本机，重名或换绑不误报，失败与重复检查不会消掉更新', async () => {
  invoke.mockResolvedValueOnce(initial).mockRejectedValueOnce('missing').mockRejectedValueOnce('denied')
    .mockResolvedValueOnce(newer).mockResolvedValueOnce(newer).mockResolvedValueOnce({ ...newer, source: 'b' });
  expect((await check()).label).toContain('已记录');
  expect(JSON.stringify(localStorage)).not.toContain('数据.xlsx');
  expect((await check()).status).toBe('missing');
  expect((await check()).status).toBe('unavailable');
  expect((await check()).status).toBe('updated');
  expect((await check()).status).toBe('updated');
  expect((await check()).status).toBe('ok');
  expect(store.getState().persist).not.toHaveBeenCalled();
});

it('区分只改时间、原件更新和未算内容摘要的大文件', () => {
  const timed = { ...initial, stamp: { size: 23, modified: 5000 } };
  expect(compareProbe(initial, timed).label).toMatch(/仅时间变化/);
  expect(compareProbe(initial, newer).label).toBe('内容已更新');
  expect(compareProbe({ ...initial, sha256: null }, { ...timed, sha256: null }).label).toMatch(/内容待核对/);
  expect(compareProbe(initial, { ...timed, stamp: { size: 25, modified: 3000 } }).status).toBe('updated');
});

it('没有本机基准时先核对同一绑定最近的交付摘要，不按重名匹配其他位置', async () => {
  const card = project.deliverables[0];
  const file = { id: item.id, name: item.label, kind: item.kind, value: item.path, sha256: 'old', ...initial.stamp };
  const record = { id: 'r', title: card.title, note: '', confirmedAt: 5, materials: [file], notes: [] };
  const records = [record, { ...record, id: 'r2', confirmedAt: 6, materials: [{ ...file, value: '/另一个位置', sha256: 'new' }] }];
  const saved = { ...project, deliverables: [{ ...card, records }] };
  invoke.mockResolvedValue(newer);
  expect((await checkBinding(saved, item, new AbortController().signal)).status).toBe('updated');
  expect(record.materials[0]).toEqual(file);
});

it('资料菜单打开才查，可切到全部项目，切回窗口自动核对，采用新基准后再检查', async () => {
  invoke.mockResolvedValueOnce(initial).mockResolvedValue(newer);
  render(<ResourceMenu project={project} onBind={vi.fn()} />);
  fireEvent.click(screen.getByTitle('本地路径和外部链接'));
  expect(invoke).not.toHaveBeenCalled();
  await click('检查本地资料');
  await screen.findByText(/已检查 1 项/);
  expect(invoke.mock.calls[0].slice(0, 2)).toEqual(['probe_material', { target }]);
  fireEvent.focus(window);
  await screen.findByText('内容已更新');
  await click('以此版为基准');
  await screen.findByText(/没有发现异常/);
  await click('全部项目');
  await screen.findByText(/已检查 2 项/);
  await click('查看全部');
  await screen.findByText(other.localPaths[0].path);
  expect(store.getState().projects[0]).toBe(project);
});

it('旧路径的文件变为同名目录时提示类型变化', async () => {
  const legacy = { ...item, kind: 'path' as const };
  invoke.mockResolvedValueOnce(initial).mockResolvedValue({ ...initial, stamp: null, sha256: null });
  const probe = () => checkBinding(project, legacy, new AbortController().signal);
  expect((await probe()).status).toBe('ok');
  expect((await probe()).status).toBe('changed');
});

it('旧路径首次识别为目录就能直接打开，并能识别后来换成的文件', async () => {
  const legacy = { ...item, kind: 'path' as const };
  store.setState({ projects: [{ ...project, localPaths: [legacy] }] });
  invoke.mockResolvedValueOnce({ ...initial, stamp: null, sha256: null })
    .mockResolvedValueOnce({ kind: 'opened' }).mockResolvedValue(initial);
  render(<MaterialChecks projectId={project.id} onClose={vi.fn()} />);
  await click('查看全部');
  await click('打开目录');
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
  expect(invoke.mock.calls[1][1].action).toBe('open');
  await click('重新检查');
  await screen.findByText('文件类型变化');
});

it('检查中切回窗口会合并复查，避免慢响应盖住后来保存的版本', async () => {
  let finish!: (value: Probe) => void;
  invoke.mockReturnValueOnce(new Promise<Probe>(r => { finish = r; })).mockResolvedValue(newer);
  render(<MaterialChecks projectId={project.id} onClose={vi.fn()} />);
  await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
  vi.useFakeTimers();
  try {
    fireEvent.focus(window);
    fireEvent.focus(window);
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(invoke).toHaveBeenCalledOnce();
    await act(async () => finish(initial));
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(screen.getByText('内容已更新')).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it('重新定位先列出受影响的项目与交付物，取消不写，确认保留原引用', async () => {
  invoke.mockRejectedValue('missing');
  const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  store.setState({ requestConfirm: confirm });
  vi.spyOn(desktopBridge, 'pickLocalPath').mockResolvedValue('/new.xlsx');
  render(<MaterialChecks projectId={project.id} onClose={vi.fn()} />);
  await click('重新定位');
  await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/论文项目.*new.xlsx.*统计表/) })));
  expect(store.getState().projects[0]).toBe(project);
  await click('重新定位');
  await waitFor(() => expect(store.getState().projects[0].localPaths[0]).toEqual({ ...item, path: '/new.xlsx' }));
  expect(store.getState().projects[0].deliverables).toBe(project.deliverables);
  expect(store.getState().projects[1]).toBe(other);
});

it('关闭窗口后晚到的结果不建立比对基准', async () => {
  let resolve!: (value: Probe) => void;
  invoke.mockReturnValueOnce(new Promise<Probe>(r => { resolve = r; }));
  const { unmount } = render(<MaterialChecks projectId={project.id} onClose={vi.fn()} />);
  await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
  unmount();
  await act(async () => resolve(initial));
  expect(localStorage.length).toBe(0);
});

it('切换工作表会回到第一页，公式和 HTML 保持只读文本', async () => {
  const rows: [number, string[]][] = Array.from({ length: 43 }, (_, i) => [i + 1, ['组 ' + i, '=1+2']]);
  render(<MaterialPreview selection={{ target, preview: { kind: 'table', truncated: true,
    sheets: [{ name: '初稿', rows }, { name: '合计', rows: [[8, ['<img src=x>']]] }] } }} onClose={vi.fn()} />);
  expect(screen.getAllByText('=1+2')).toHaveLength(40);
  fireEvent.click(screen.getByLabelText('下一页'));
  await waitFor(() => expect(screen.getByText('组 42')).toBeVisible());
  fireEvent.click(screen.getByLabelText('工作表'));
  await click('合计');
  expect(screen.getByText('<img src=x>')).toBeVisible();
  expect(document.querySelector('img')).toBeNull();
  expect(screen.getByText(/仅显示部分内容/)).toBeVisible();
});

it('幻灯片按顺序阅读，无文字页有提示，保留默认应用打开入口', async () => {
  invoke.mockRejectedValue('officeInvalid');
  render(<MaterialPreview selection={{ target: { ...target, root: '/test.pptx' }, preview: {
    kind: 'document', slides: true, revision: 'a', pages: [['结果'], []], truncated: false,
  } }} onClose={vi.fn()} />);
  await waitFor(() => expect(screen.getByText('结果')).toBeVisible());
  fireEvent.click(screen.getByLabelText('下一页'));
  expect(screen.getByText(/没有提取到文字/)).toBeVisible();
  expect(screen.getByText('用默认应用打开')).toBeVisible();
});

it('Word 多页共用的页眉图片只读取和转码一次', async () => {
  const data = readFileSync('scripts/fixtures/Office 样例/复核.docx');
  invoke.mockResolvedValue(Uint8Array.from(data).buffer);
  const convert = vi.spyOn(FileReader.prototype, 'readAsDataURL');
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const fail = vi.fn();
  render(<WordLayout target={target} revision="doc" zoom={1} fail={fail} />);
  const frame = screen.getByTitle('Word 排版预览') as HTMLIFrameElement;
  fireEvent.load(frame);
  await waitFor(() => {
    expect(fail).not.toHaveBeenCalled();
    expect(frame.contentDocument?.querySelectorAll('section.docx header img')).toHaveLength(2);
  });
  expect(convert).toHaveBeenCalledOnce();
});

it('Word 默认使用无脚本沙箱，切换纯文本可选取原文', async () => {
  invoke.mockReturnValue(new Promise(() => {}));
  render(<MaterialPreview selection={{ target: { ...target, root: '/test.docx' }, preview: {
    kind: 'document', slides: false, revision: 'word', pages: [['第一段']], truncated: false,
  } }} onClose={vi.fn()} />);
  const frame = await screen.findByTitle('Word 排版预览');
  expect(frame).toHaveAttribute('sandbox', 'allow-same-origin');
  expect(frame.getAttribute('srcdoc')).toContain("default-src 'none'");
  await click('纯文本');
  await waitFor(() => expect(screen.getByText('第一段')).toBeVisible());
  expect(frame).not.toBeInTheDocument();
});

it('排版使用核对过的同一份交付副本，变化时保留原文字并提示重开', async () => {
  const copy = { ...target, root: 'D:\\研究 汇报\\阶段.pptx', receipt: 'original', copy: true };
  invoke.mockRejectedValue('changed');
  render(<MaterialPreview selection={{ target: copy, preview: {
    kind: 'document', slides: true, revision: 'sha', pages: [['原结论']], truncated: false,
  } }} onClose={vi.fn()} />);
  await waitFor(() => expect(screen.getByText(/文件已变化/)).toBeVisible());
  expect(invoke.mock.calls[0].slice(0, 2)).toEqual(['material_content', { target: copy, page: 0, revision: 'sha' }]);
  expect(screen.getByText('原结论')).toBeVisible();
  expect(screen.getByText('另存副本')).toBeVisible();
});

it('超出预览量时不再装载整份演示，仍能翻页阅读文字', async () => {
  render(<MaterialPreview selection={{ target: { ...target, root: '/large.pptx' }, preview: {
    kind: 'document', slides: true, revision: 'large', pages: [['首页'], ['第二页']], truncated: true,
  } }} onClose={vi.fn()} />);
  await waitFor(() => expect(screen.getByText(/仅显示部分文字/)).toBeVisible());
  fireEvent.click(screen.getByLabelText('下一页'));
  expect(screen.getByText('第二页')).toBeVisible();
  expect(invoke).not.toHaveBeenCalled();
});

it('快速往返幻灯片只读取一次，不复用已释放的图片，关闭后释放线程', async () => {
  const revoke = vi.fn();
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn().mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:back');
    static revokeObjectURL = revoke;
  });
  invoke.mockResolvedValue(new ArrayBuffer(4));
  const { unmount } = render(<MaterialPreview selection={{ target: { ...target, root: '/slides.pptx' }, preview: {
    kind: 'document', slides: true, revision: 'pptx', pages: [['第一页'], ['第二页']], truncated: false,
  } }} onClose={vi.fn()} />);
  await waitFor(() => expect(slides.postMessage).toHaveBeenLastCalledWith(0));
  const respond = (page: number) => act(() => {
    slides.onmessage?.call(slides as unknown as Worker, new MessageEvent('message', { data: { page, count: 2, image: new Blob() } }));
  });
  respond(0);
  expect(screen.getByAltText('幻灯片第 1 页')).toHaveAttribute('src', 'blob:first');
  fireEvent.click(screen.getByLabelText('下一页'));
  expect(revoke).toHaveBeenCalledWith('blob:first');
  fireEvent.click(screen.getByLabelText('上一页'));
  respond(1);
  expect(screen.queryByRole('img')).toBeNull();
  respond(0);
  expect(screen.getByAltText('幻灯片第 1 页')).toHaveAttribute('src', 'blob:back');
  expect(invoke).toHaveBeenCalledOnce();
  unmount();
  expect(revoke).toHaveBeenCalledWith('blob:back');
  expect(slides.terminate).toHaveBeenCalledOnce();
});

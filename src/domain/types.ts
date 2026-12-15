import type { Locale } from '../i18n/types';
import type { ProjectTemplate } from './projectTemplates';
import type { NavPrefs } from './nav';
import { t } from '../i18n';
import { live } from '../i18n/live';
export type ThemeMode = 'system' | 'light' | 'dark';
export type MotifKey = 'sandglass' | 'tide' | 'meridian' | 'forest';
export type MotionMode = 'system' | 'full' | 'reduce';
export type SoundMode = 'off' | 'sand' | 'rain' | 'deep';
export type NavView = 'today' | 'projects' | 'tasks' | 'calendar' | 'telemetry' | 'notes' | 'due' | 'settings';

export type ProjectStatus = 'planned' | 'active' | 'blocked' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskBoardStatus = 'todo' | 'doing' | 'review' | 'done';
export type DeliverableStatus = 'not_started' | 'in_progress' | 'review' | 'delivered' | 'rework';
export type RecurrenceRule = 'none' | 'daily' | 'weekly' | 'monthly';
export type FocusMode = 'pomodoro' | 'stopwatch';
export type NoteTemplate = 'quick' | 'meeting' | 'experiment' | 'literature';
export type ReadingStatus = 'unread' | 'reading' | 'read';

export interface ProjectLink {
  id: string;
  label: string;
  url: string;
  kind: 'repo' | 'doc' | 'paper' | 'env' | 'other';
  /** 只从交付卡绑定时，最后一张卡解除引用就移除这条资料。 */
  deliverableOnly?: boolean;
}

export interface LocalResource {
  id: string;
  label: string;
  path: string;
  kind: 'folder' | 'file' | 'path'; // 旧交付物只存路径，未记录文件或文件夹类型
  deliverableOnly?: boolean;
}

export interface FileStamp { size: number; modified: number }
export interface DeliveryFile extends FileStamp { id: string; sha256: string; kept: boolean }
export interface DeliveryMaterial {
  id: string;
  name: string;
  kind: LocalResource['kind'] | 'link';
  value: string;
  size?: number;
  modified?: number;
  sha256?: string;
  kept?: boolean;
}
export interface DeliveryTrace {
  released: { id: string; title: string; projectId: string | null; projectTitle: string }[];
  sources: { projectId: string; projectTitle: string; cardId: string; title: string; recordId: string; taskId: string; taskTitle: string }[];
  returns: { at: number; note: string }[];
}

export interface DeliveryRecord {
  // 缺失表示旧版未记录。空数组表示当时确实没有条件。
  criteria?: Deliverable['criteria'];
  trace?: DeliveryTrace;
  id: string;
  title: string;
  confirmedAt: number | null; // 旧验收依据没有确认时刻
  note: string;
  materials: DeliveryMaterial[];
  notes: { id: string; title: string }[];
}

export interface Deliverable {
  records?: DeliveryRecord[];
  id: string;
  milestoneId: string | null;
  title: string;
  status: DeliverableStatus;
  targetDate: string | null;
  outcomeNote: string;
  materialRefs: { id: string; evidence: boolean }[];
  criteria: { id: string; title: string; checkedOn: string | null }[];
  statusHistory: { status: DeliverableStatus; date: string }[];
  updatedAt: number;
}

export interface Milestone {
  id: string;
  title: string;
  startDate: string; // YYYY-MM-DD
  date: string; // YYYY-MM-DD (phase target / end date)
  done: boolean;
  /** 阶段开始时写的目标、背景和范围 */
  goal: string;
  summary: string; // 阶段性总结与结论
}

export interface Project {
  id: string;
  title: string;
  description: string;
  stakeholder: string; // 作用企业 / 客户 / 课题组 / 投稿目标
  tag: string;
  color: string;
  status: ProjectStatus;
  startDate: string; // YYYY-MM-DD
  deadline: string | null;
  resumeNote: string; // 上次停手位置或切入上下文
  resumeTaskId: string | null; // 「接着做」打开的任务，写停手现场时带上
  resumeNoteId: string | null;
  resumeDeliverableId: string | null;
  /** 「阻塞」时必填的一句原因，首页和周报里会显示 */
  blockedReason: string;
  blockedFollowUpDate?: string | null;
  /** 标为「已完成」的时间；回到其他状态时清空 */
  completedAt: number | null;
  /** 重点项目：首页「需要注意」末尾列出推进中或阻塞的重点项目；最多 3 个，归档时自动取消 */
  pinned: boolean;
  links: ProjectLink[];
  localPaths: LocalResource[];
  deliverables: Deliverable[];
  milestones: Milestone[];
  createdAt: number;
  updatedAt: number;
}

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

/** 临时待办只有「今天」一栏；旧数据里的「以后」读取时并回今天（2.7.6 U6） */
export type PersonalTodoLane = 'today';

export type PersonalTodoAction =
  | { kind: 'add'; title: string }
  | { kind: 'complete'; taskId: string }
  | { kind: 'assign'; taskId: string; projectId: string; milestoneId: string | null };

export interface Task {
  id: string;
  title: string;
  notes: string;
  projectId: string | null;
  personalTodoLane?: PersonalTodoLane | null;
  milestoneId: string | null;
  deliverableId: string | null;
  boardStatus: TaskBoardStatus;
  done: boolean;
  isFocus: boolean;
  waitingOn?: { kind: 'task' | 'deliverable'; id: string; projectId: string } | null;
  waitingFor?: string | null;
  followUpDate?: string | null;
  priority: TaskPriority;
  dueDate: string | null;
  scheduledDate: string | null;
  scheduledStart: string | null; // HH:mm
  scheduledEnd: string | null; // HH:mm
  estimatedMinutes: number;
  actualMinutes: number;
  deferCount: number;
  subtasks: Subtask[];
  recurrence: RecurrenceRule;
  /** 重复任务的这一期已经生成过下一期：重开再完成不再生成 */
  spawnedNext?: boolean;
  isQuickWin: boolean;
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface FocusSession {
  id: string;
  taskId: string | null;
  projectId: string | null;
  taskTitle: string;
  mode: FocusMode;
  durationMinutes: number;
  distractions: number;
  distractionReasons: string[];
  startedAt: number;
  endedAt: number;
  /** 'manual' = 补记的时长（起止时间是估的）；没有这个字段 = 计时器实测 */
  source?: 'manual';
}

export interface DailyReview {
  date: string; // YYYY-MM-DD
  winNote: string;
  blockerNote: string;
  nextStepNote: string;
  /** 1..5；没选是 null */
  mood: number | null;
  emotions: string[];
  updatedAt: number;
}

export interface LiteratureMeta {
  authors: string;
  year: number | null;
  doi: string;
  url: string;
  readingStatus: ReadingStatus;
}

/** 笔记关联：指向同一项目里的某个阶段 / 任务 / 交付物 */
export type NoteRefKind = 'milestone' | 'task' | 'deliverable';
export interface NoteRef {
  kind: NoteRefKind;
  id: string;
  /** 笔记是否被这张交付卡选作验收证据。 */
  evidence?: boolean;
}

export interface NoteItem {
  id: string;
  title: string;
  content: string;
  projectId: string | null;
  template: NoteTemplate;
  /** 关联的阶段 / 任务 / 交付物（可多个；目标被删除后在展示时自动忽略） */
  refs: NoteRef[];
  literature?: LiteratureMeta | null;
  createdAt: number;
  updatedAt: number;
}

export interface StatusBarConfig {
  showFocusTimer: boolean;
  showTodayProgress: boolean;
  showNextEvent: boolean;
  showPinnedDdl: boolean;
  showTodayHours: boolean;
  density: 'compact' | 'standard' | 'icon';
  pinnedDdlProjectId: string | null;
}

export interface AppSettings {
  displayName: string;
  themeMode: ThemeMode;
  motif: MotifKey;
  motion: MotionMode;
  soundMode: SoundMode;
  /** 白噪音开关打开时恢复的音色（不随静音丢失） */
  preferredSound: Exclude<SoundMode, 'off'>;
  /** 白噪音音量 0–1 */
  soundVolume: number;
  dailyGoalHours: number;
  /** 首页形态：意境态 / 推进态（记住上次） */
  homeMode: 'calm' | 'detail';
  /** 是否已走过首次启动引导 */
  onboarded: boolean;
  pomodoroMinutes: number;
  /** 悬浮小条的时长单位：自动（不到 1 小时写分钟，之后写小时和分钟）、分钟、小时 */
  orbUnit: 'auto' | 'minutes' | 'hours';
  /** 系统通知总开关（也管专注结束的通知） */
  notificationsEnabled: boolean;
  reviewReminderEnabled: boolean;
  reviewReminderTime: string; // HH:MM
  deliverableReminderEnabled: boolean;
  deliverableReminderTime: string; // HH:MM
  deliverableLookaheadDays: number;
  closeToTray: boolean;
  /** 启动时静默检查新版本（至多每天一次） */
  autoCheckUpdates: boolean;
  /** 本地 Agent 接口（MCP）：默认关闭 */
  agentApiEnabled: boolean;
  autoLaunch: boolean;
  statusBar: StatusBarConfig;
  /** 项目分类（首页按它筛选），可在设置里增删改 */
  projectTags: string[];
  projectCatalogVersion: number;
  /** 新建项目时可选的阶段模板 */
  projectTemplates: ProjectTemplate[];
  /** 侧栏显示哪些页面、什么顺序 */
  nav: NavPrefs;
  /** 周报里带上本周的心情概况 */
  weeklyReportMood: boolean;
  /** 界面语言 */
  locale: Locale;
}

export const MAX_DELIVERABLE_LOOKAHEAD_DAYS = 365;
export const isDeliverableLookaheadDays = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_DELIVERABLE_LOOKAHEAD_DAYS;

export type GradeLetter = 'S' | 'A' | 'B' | 'C';

/** 一天的推进评级和算它用到的数字。今天的每次保存时更新，过了这天就不再变（日结） */
export interface DayGrade {
  date: string;
  /** null = 休息：没有安排、专注和推进，不评级 */
  grade: GradeLetter | null;
  /** 0–100 */
  score: number;
  focusMinutes: number;
  /** focusMinutes 里补记的部分 */
  manualMinutes: number;
  goalMinutes: number;
  /** 今天要做的项目任务（含今天完成的）和其中完成的项数 */
  planned: number;
  done: number;
  /** 按优先级折算：高 2、中 1、低 0.5；应做不足 3 按 3 */
  plannedWeight: number;
  doneWeight: number;
  progress: 0 | 0.5 | 1;
  /** 推进写在拆解里的那一条 */
  progressNote: string;
}

export type DueCategory = 'member' | 'subscription' | 'loan' | 'bill' | 'insurance' | 'document' | 'other';
export type DueCycle = 'none' | 'month' | 'quarter' | 'year' | 'days';
export type Currency = 'CNY' | 'USD' | 'HKD' | 'EUR' | 'GBP' | 'JPY';

/** 到期事项（F8）：会员、订阅、还款这类到某天前要处理的事。不属于项目，不进任务和评级 */
export interface DueItem {
  id: string;
  title: string;
  category: DueCategory;
  /** 下次到期日 */
  dueDate: string;
  /** 每月几号到期：按月滚动时月底的不会越滚越早 */
  anchorDay: number;
  cycle: DueCycle;
  /** cycle 为 days 时每几天一次 */
  everyDays: number;
  /** 提前几天提醒 */
  remindDays: number;
  /** 每一期的金额；null = 金额不固定 */
  amount: number | null;
  currency: Currency;
  autoRenew: boolean;
  url: string;
  note: string;
  /** 付款记录：手动点的记当天，自动续费的记到期日 */
  payments: Array<{ date: string; amount: number; currency?: Currency }>;
  /** 不再续或一次性事项处理完的日子；null = 还在管 */
  endedAt: string | null;
  createdAt: number;
}

export interface SandglassSnapshot {
  activity?: import('./activity').Activity[];
  projects: Project[];
  tasks: Task[];
  focusSessions: FocusSession[];
  dailyReviews: DailyReview[];
  dayGrades: DayGrade[];
  notes: NoteItem[];
  dueItems: DueItem[];
  settings: AppSettings;
}

/** 任务移动或移除后，仍能按本轮开始时的归属补写记录。 */
export type FocusTaskAtStart = Pick<Task, 'projectId' | 'title'>;

/**
 * 计时器唯一事实源（桌面端由 Rust 持有，浏览器预览由前端内存模拟）。
 * 已用时长 = accumulatedMs + (running ? now - resumedAt : 0)，按墙钟推算，不依赖前端定时器。
 */
export interface TimerSnapshot {
  /** 空闲时手动选的下一轮目标，开始或结束一轮后清除。 */
  targetSelected: boolean;
  /** 刚结束自由专注，空闲时沿用自由目标，直到另选、开始或重置。 */
  finishedFree: boolean;
  running: boolean;
  mode: FocusMode;
  taskId: string | null;
  taskAtStart?: FocusTaskAtStart;
  targetSeconds: number;
  accumulatedMs: number;
  resumedAt: number | null;
  startedAt: number | null;
  distractions: number;
  distractionReasons: string[];
  revision: number;
}

/** 一轮已结束（手动结束 / 倒计时到点 / 被新一轮顶替）的专注，由取走它的窗口负责写入记录 */
export interface CompletedFocus {
  id: string;
  taskId: string | null;
  /** 旧记录缺此字段。新记录中 projectId 为 null 表示任务开始时未归入项目。 */
  taskAtStart?: FocusTaskAtStart;
  mode: FocusMode;
  startedAt: number;
  endedAt: number;
  elapsedSeconds: number;
  distractions: number;
  distractionReasons: string[];
  auto: boolean;
}

/** 白噪音的名字：都是真实录音（BigSoundBank，CC0），键名沿用旧版以兼容已有设置 */
export const SOUND_LABEL: Record<SoundMode, string> = live(() => ({
  off: t('静音'),
  sand: t('溪流'),
  rain: t('雨声'),
  deep: t('海浪'),
}));
export const SOUND_OPTIONS: Array<{ key: SoundMode; label: string }> = live(() =>
  (['off', 'sand', 'rain', 'deep'] as const).map((key) => ({ key, label: SOUND_LABEL[key] })),
);

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = live(() => ({
  planned: t('规划中'),
  active: t('推进中'),
  blocked: t('阻塞等待'),
  done: t('已完成'),
}));

export const TASK_BOARD_LABEL: Record<TaskBoardStatus, string> = live(() => ({
  todo: t('待开始'),
  doing: t('进行中'),
  review: '待验收',
  done: t('已完成'),
}));

export const DELIVERABLE_STATUS_LABEL: Record<DeliverableStatus, string> = live(() => ({
  not_started: t('未启动'),
  in_progress: t('推进中'),
  review: '待验收',
  delivered: t('已交付'),
  rework: '需返工',
}));

export const LINK_KIND_LABEL: Record<ProjectLink['kind'], string> = live(() => ({
  repo: t('仓库'),
  doc: t('文档'),
  paper: t('论文'),
  env: t('环境'),
  other: t('链接'),
}));

export const NOTE_TEMPLATE_LABEL: Record<NoteTemplate, string> = live(() => ({
  quick: t('随手记'),
  meeting: t('会议纪要'),
  experiment: t('实验记录'),
  literature: t('文献书签'),
}));

export const READING_STATUS_LABEL: Record<ReadingStatus, string> = live(() => ({
  unread: t('待读'),
  reading: t('在读'),
  read: t('已读'),
}));

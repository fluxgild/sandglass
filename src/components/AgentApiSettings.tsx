import { isWindows } from '../platform/system';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, CircleAlert, Copy, LoaderCircle, Plug, RefreshCw } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useSandglassStore } from '../store/useSandglassStore';
import {
  checkAgentEnv,
  selfTestAgent,
  setupAgentClients,
  type AgentSetupAction,
  type AgentClientInfo,
  type AgentEnv,
  type AgentSelfTest,
} from '../platform/agentService';
import { isTauriRuntime } from '../data/repository';
import { manualSetupOnly, setupFor, setupPrompt } from '../platform/agentSetup';

import { t } from '../i18n';
function CopyButton({ text, label, className }: { text: string; label: string; className: string }) {
  const [feedback, setFeedback] = useState<'copied' | 'failed' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setFeedback('copied');
    } catch {
      setFeedback('failed');
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setFeedback(null), 2000);
  }

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-2">
      <button type="button" onClick={() => void copy()} className={className}>
        {feedback === 'copied' ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
        {label}
      </button>
      <span role="status" style={{ color: feedback === 'failed' ? 'var(--danger)' : 'var(--success)' }}>
        {feedback === 'copied' ? t('已复制') : feedback === 'failed' ? t('复制失败') : ''}
      </span>
    </div>
  );
}

function CopyLine({ label, text }: { label?: string; text: string }) {
  return (
    <div className="flex flex-col gap-1">
      {label && (
        <span className="text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
          {label}
        </span>
      )}
      <div className="flex items-start gap-2 rounded-[var(--radius-md)] px-3 py-2" style={{ background: 'var(--badge-bg)' }}>
        <code className="font-mono-num min-w-0 flex-1 whitespace-pre-wrap break-all text-[11.5px] leading-relaxed" style={{ color: 'var(--ink-primary)' }}>
          {text}
        </code>
        <CopyButton text={text} label={label ? t('复制{0}', [label]) : t('复制')} className="flex min-h-6 items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[11px] text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] motion-safe:transition motion-safe:active:scale-95" />
      </div>
    </div>
  );
}

function RegistrationDetails({ client, entry, bridge }: { client: AgentClientInfo['id']; entry: AgentClientInfo['registrations'][number]; bridge: string }) {
  const location = entry.project ? t('目录 {0}', [entry.project]) : t('用户范围');
  const section = entry.project === null ? entry.section : `projects[${JSON.stringify(entry.project)}].mcpServers`;
  const enablementPath = entry.enablementConfigPath ?? entry.configPath;
  let enablementHelp = t('请在助手中重新启用「{0}」，或检查 {1} 中的启用设置', [entry.name, enablementPath]);
  if (entry.section === 'disabledMcpServers') {
    enablementHelp = t('进入 {0}，在 Claude Code 的 /mcp 面板中启用「{1}」', [entry.project, entry.name]);
  } else if (client === 'gemini' && entry.enablementConfigPath) {
    enablementHelp = enablementPath === entry.configPath
      ? t('在 {0} 的 mcp.allowed 和 mcp.excluded 中检查「{1}」是否获准连接', [enablementPath, entry.name])
      : t('在 Gemini CLI 的 /mcp 面板中启用「{0}」。停用状态保存在 {1}', [entry.name, enablementPath]);
  }
  return (
    <div className="flex flex-col gap-1 break-words" style={{ color: 'var(--ink-muted)' }}>
      <span>「{entry.name}」 · {location} · {entry.otherWorkspace ? t('数据目录不同') : entry.stale ? t('旧路径') : entry.enabled ? t('已登记') : t('已停用')}</span>
      {entry.otherWorkspace && <span>{t('请在助手中核对登记的数据目录是否正确。')}</span>}
      {entry.stale && bridge && (
        <>
          <span>{t('在 {0} 的 {1} 中，将对应登记的桥接路径更新为下方路径', [entry.configPath, section])}</span>
          <CopyLine label={t('桥接文件路径')} text={bridge} />
        </>
      )}
      {!entry.enabled && <span>{enablementHelp}</span>}
    </div>
  );
}

const quiet = 'flex h-7 items-center gap-1.5 rounded-[var(--radius-btn)] px-2.5 text-xs font-medium hover:bg-[var(--bg-hover)] disabled:opacity-50 motion-safe:transition motion-safe:enabled:active:scale-95';
const primary = `${quiet} bg-[var(--accent-soft)] text-[var(--accent-ink)]`;

function ClientRow({ c, env, enabled, disabled, onChange }: {
  c: AgentClientInfo;
  env: AgentEnv;
  enabled: boolean;
  disabled: boolean;
  onChange: (action: AgentSetupAction, clients: AgentClientInfo[]) => void;
}) {
  const global = c.registrations.some((r) => r.project === null && r.enabled && !r.stale && !r.otherWorkspace);
  const otherWorkspace = c.registrations.some((r) => r.otherWorkspace);
  const issues = otherWorkspace || c.registrations.some((r) => r.stale || !r.enabled);
  const good = global && !issues;
  const warn = c.registered && !good;
  const [open, setOpen] = useState(warn);
  const reduceMotion = useReducedMotion();
  const manual = manualSetupOnly(c);
  const status = c.setupBlocker
    ? t('需要检查版本')
    : good
    ? t('已登记')
    : global
      ? t('部分登记需检查')
      : otherWorkspace ? t('指向其他工作台') : c.localOnly.length
        ? t('仅在 {0} 个目录登记', [c.localOnly.length])
        : c.stale
          ? t('登记指向旧位置')
          : c.registered
            ? t('登记已停用')
            : !c.installed
              ? t('未检测到')
              : c.setupNote
                ? manual ? t('手动接入') : t('需检查配置')
                : t('未登记');
  const tone = good ? 'var(--success)' : warn ? 'var(--warning)' : 'var(--ink-muted)';
  const setup = enabled && !c.registered ? setupFor(c, env) : null;
  const action = c.setupAction;
  const connect = action === 'connect';
  return (
    <div className="flex flex-col gap-1.5" style={{ opacity: c.installed || c.registered ? 1 : 0.6 }}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setOpen((v) => !v)} className="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-sm)] py-1 text-left hover:bg-[var(--bg-hover)] motion-safe:transition motion-safe:active:scale-[0.99]" aria-expanded={open}>
          <ChevronRight size={12} className="shrink-0 motion-safe:transition-transform" style={{ transform: open ? 'rotate(90deg)' : undefined, color: 'var(--ink-muted)' }} />
          <span className="flex-1 font-medium" style={{ color: 'var(--ink-primary)' }}>
            {c.name}
          </span>
          <span className="flex items-center gap-1 text-[11.5px]" style={{ color: tone }}>
            {good ? <Check size={12} /> : warn ? <CircleAlert size={12} /> : null}
            {status}
          </span>
        </button>
        {action && (enabled || !connect) && (
          <button
            type="button"
            aria-label={`${connect ? t('一键接入') : t('断开')} ${c.name}`}
            className={connect ? primary : `${quiet} text-[var(--ink-muted)] hover:text-[var(--danger)]`}
            disabled={disabled}
            onClick={() => onChange(action, [c])}
          >
            {connect ? t('一键接入') : t('断开')}
          </button>
        )}
      </div>
      {c.setupResult && (
        <span role="status" className="pl-5 text-[11.5px]" style={{ color: c.setupResult.ok ? 'var(--success)' : 'var(--danger)' }}>
          {c.name} · {c.setupResult.message}
        </span>
      )}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="flex flex-col gap-2 overflow-hidden pl-5 text-[11.5px]"
            initial={reduceMotion ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.16 }}
          >
            {c.registrations.map((entry) => (
              <RegistrationDetails key={JSON.stringify([entry.configPath, entry.project, entry.section, entry.name])} client={c.id} entry={entry} bridge={env.bridgePath} />
            ))}
            {c.setupBlocker && <span style={{ color: 'var(--warning)' }}>{c.setupBlocker}</span>}
            {c.setupNote && !c.setupBlocker && !c.setupResult && (!manual || !setup) && (
              <span style={{ color: 'var(--ink-secondary)' }}>{c.setupNote}</span>
            )}
            {c.installed && (!setup || c.setupNote) && <span className="break-all text-[var(--ink-muted)]">{t('用户配置 ·')} {c.configPath}</span>}
            {c.setupResult?.backupName && (
              <span className="break-all text-[var(--ink-muted)]">{t('如需恢复，请先退出助手，再用同目录的')} {c.setupResult.backupName} {t('还原配置文件')}</span>
            )}
            {global && c.id === 'workbuddy' && (
              <span style={{ color: 'var(--ink-muted)' }}>{t('如果 WorkBuddy 尚未连接，在自定义连接器中找到 sandglass，按界面提示点「信任」。')}</span>
            )}
            {!c.installed && <span style={{ color: 'var(--ink-muted)' }}>{t('打开或安装助手后，点「重新检测」。')}</span>}
            {enabled && c.installed && !c.registered && !c.setupAction && !c.setupBlocker && !setup && !c.commandPath && (c.id === 'claude-code' || c.id === 'codex' || c.id === 'opencode' || c.id === 'pi') && (
              <span style={{ color: 'var(--ink-muted)' }}>{t('检测到了用户配置。确认终端能运行该助手后，点「重新检测」。')}</span>
            )}
            {setup && (
              <>
                <span style={{ color: 'var(--ink-muted)' }}>{setup.hint}</span>
                <CopyLine text={setup.text} />
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** 设置页「本地 Agent（MCP）」打开后的说明：连接状态、本机检测、各助手的接入方式、测试连接 */
export function AgentApiDetails() {
  const enabled = useSandglassStore((s) => s.settings.agentApiEnabled);
  const access = useSandglassStore((s) => s.agentAccess);
  const [manage, setManage] = useState(false);
  if (!enabled && !manage) {
    return (
      <>
        {access?.error && <p role="status" className="pb-4 text-xs text-[var(--danger)]">{access.error}</p>}
        {isTauriRuntime() && (
          <button type="button" className={`${quiet} mb-3 text-[var(--ink-secondary)]`} onClick={() => setManage(true)}>
            {t('查看或断开助手登记')}
          </button>
        )}
      </>
    );
  }
  return <AgentPanel key={String(enabled)} enabled={enabled} onClose={() => setManage(false)} />;
}

function AgentPanel({ enabled, onClose }: { enabled: boolean; onClose: () => void }) {
  const access = useSandglassStore((s) => s.agentAccess);
  const requestConfirm = useSandglassStore((s) => s.requestConfirm);
  const busy = useSandglassStore((s) => s.agentAccessBusy);
  const configure = useSandglassStore((s) => s.configureAgentAccess);
  const [env, setEnv] = useState<AgentEnv | null>(null);
  const [checking, setChecking] = useState(false);
  const [test, setTest] = useState<AgentSelfTest | 'running' | null>(null);
  const [updating, setUpdating] = useState(false);
  const [failed, setFailed] = useState(false);
  const desktop = isTauriRuntime();
  const disabled = busy || checking || updating || test === 'running';

  const detect = useCallback(async () => {
    setChecking(true);
    setTest(null);
    setFailed(false);
    try {
      setEnv(await checkAgentEnv());
    } catch {
      setEnv(null);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (desktop) void detect();
  }, [desktop, detect]);

  async function change(action: AgentSetupAction, clients: AgentClientInfo[]) {
    try {
      if (action === 'disconnect' && !await requestConfirm({
        title: t('断开 {0} 的流沙登记？', [clients[0].name]),
        message: t('只移除流沙在此助手中创建的用户登记。其他助手和本地接口开关保持不变。请重启助手，让已有会话停止使用该登记。'),
        confirmLabel: t('断开'),
        cancelLabel: t('取消'),
        danger: true,
      })) return;
      setUpdating(true);
      setFailed(false);
      setTest(null);
      setEnv(await setupAgentClients(clients.map((c) => c.id), action));
    } catch {
      setFailed(true);
    } finally {
      setUpdating(false);
    }
  }

  const info = access?.info;
  const prompt = enabled && env && setupPrompt(env);
  const available = env?.clients.filter((c) => c.setupAction === 'connect') ?? [];

  return (
    <div className="flex flex-col gap-3 pb-4 pt-1 text-xs">
      {!enabled && (
        <div className="flex items-center justify-between gap-2 text-[var(--ink-secondary)]">
          {t('本地接口已关闭，助手无法读写流沙。已有登记仍保留在各助手中。')}
          <button type="button" className={quiet} onClick={onClose}>{t('收起')}</button>
        </div>
      )}
      {enabled && <p className="break-words" style={{ color: 'var(--ink-secondary)' }}>
        {info && t('接口已在本机 127.0.0.1:{0} 上监听，连接信息写在 {1}（只有你的账户能读，每次打开都会换新令牌）。', [info.port, info.configPath])}
        {desktop && isWindows && t(' Windows 离线读取建议使用 Node 22.13 以上的 LTS 版本，写入需要保持流沙运行。')}
        {!desktop && t('浏览器预览里没有本地接口；在桌面版里打开后才能连接。')}
        {desktop && !info && !access?.error && t('正在启动接口…')}
      </p>}
      {access?.error && (
        <div className="flex flex-wrap items-center gap-2 text-[var(--danger)]" role="status">
          <span>{access.error}</span>
          {enabled && !info && <button type="button" className={quiet} disabled={busy} onClick={() => void configure(true, true)}>{t('重试启动')}</button>}
        </div>
      )}

      {desktop ? (
        <div className="flex flex-col gap-2 rounded-[var(--radius-md)] p-3" style={{ border: '1px solid var(--hairline)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold" style={{ color: 'var(--ink-secondary)' }}>
              {t('本机的 AI 助手')}
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {enabled && available.length > 1 && (
                <button type="button" className={primary} disabled={disabled} onClick={() => void change('connect', available)}>
                  {t('接入全部可用助手（')}{available.length}）
                </button>
              )}
              <button type="button" onClick={() => void detect()} disabled={disabled} className={quiet} style={{ color: 'var(--ink-secondary)' }}>
                {checking ? <LoaderCircle size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                {t('重新检测')}
              </button>
            </div>
          </div>
          {updating && <span role="status" className="text-[var(--ink-muted)]">{t('正在更新助手登记…')}</span>}
          {failed && <span role="status" className="text-[var(--danger)]">{t('未能确认登记结果，请重新检测')}</span>}
          {!env ? (
            <span style={{ color: 'var(--ink-muted)' }}>{checking ? t('正在检测 Node 和已安装的助手…') : t('没检测到结果')}</span>
          ) : (
            <>
              <div className="flex items-center gap-2 break-all py-1" style={{ color: env.node.ok ? 'var(--ink-secondary)' : 'var(--warning)' }}>
                {env.node.ok ? <Check size={12} style={{ color: 'var(--success)' }} /> : <CircleAlert size={12} />}
                {env.node.ok
                  ? `Node ${env.node.version}（${env.node.path}）`
                  : env.node.version
                    ? t('Node {0} 太旧了，需要 18 或更高版本', [env.node.version])
                    : t('没找到 Node：MCP 桥要用 Node 18 或更高版本运行，先到 nodejs.org 装一个')}
              </div>
              {!env.bridgePath && <span style={{ color: 'var(--warning)' }}>{t('找不到 MCP 桥，请从完整的流沙桌面应用打开此设置。')}</span>}
              {enabled && (
                <span className="text-[var(--ink-muted)]">
                  {t('接入会在助手的用户配置中登记流沙。重启助手后，请按提示授权。修改已有文件前，流沙会在原目录保留备份。')}
                </span>
              )}
              {env.clients.map((c) => (
                <ClientRow key={c.id} c={c} env={env} enabled={enabled} disabled={disabled} onChange={change} />
              ))}
              {enabled && (
                <>
                  <div className="mt-1 flex flex-wrap items-center gap-2 pt-2" style={{ borderTop: '1px solid var(--hairline)' }}>
                    <button
                      type="button"
                      disabled={!info || !env.node.ok || !env.bridgePath || disabled}
                      onClick={() => {
                        setTest('running');
                        void selfTestAgent().then(setTest).catch(() => setTest({ ok: false, toolCount: 0, todoCount: null, millis: 0, error: t('无法启动测试，请重新检测') }));
                      }}
                      className={quiet}
                      style={{ background: 'var(--badge-bg)', color: 'var(--ink-primary)' }}
                    >
                      {test === 'running' ? <LoaderCircle size={12} className="animate-spin" /> : <Plug size={12} />}
                      {t('测试 MCP 桥')}
                    </button>
                    {test && test !== 'running' && (
                      <span role="status" style={{ color: test.ok ? 'var(--success)' : 'var(--danger)' }}>
                        {test.ok
                          ? t('桥接正常，{0} 个工具，读到今天要做 {1} 项（{2} 秒）', [test.toolCount, test.todoCount ?? 0, (test.millis / 1000).toFixed(1)])
                          : t('桥接失败，{0}', [test.error])}
                      </span>
                    )}
                    {prompt && <CopyButton text={prompt} label={t('复制配置提示词')} className={`${quiet} text-[var(--ink-secondary)]`} />}
                  </div>
                  <span style={{ color: 'var(--ink-muted)' }}>
                    {t('测试会用检测到的 Node 启动 MCP 桥，实时读取今天的待办。助手授权状态请在各助手中确认。')}
                  </span>
                </>
              )}
            </>
          )}
        </div>
      ) : null}

      {enabled && <p style={{ color: 'var(--ink-muted)' }}>
        {t(`接入后直接跟助手说就行：「看看我今天该先做什么」「论文那个拖了好几次的任务帮我拆一下」「阶段 2 超期了，帮我往后顺一周」「把这周的周报写成发给导师的一段话」。\n        助手能读写项目、阶段、任务、交付物、笔记和专注计时；改动前会先列方案给你确认，删除任务和把项目标为已完成要你在流沙里点确认。\n        流沙没开时只能读（读的是最近一次保存的数据）；关掉这个开关后，读和写都不提供。`)}
      </p>}
    </div>
  );
}

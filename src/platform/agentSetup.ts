import { isWindows } from './system';
import type { AgentClientInfo, AgentEnv } from './agentService';

import { t } from '../i18n';
function shellQuote(value: string): string {
  if (isWindows) return `'${value.replaceAll("'", "''")}'`;
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

export function manualSetupOnly(client: AgentClientInfo): boolean {
  return client.id === 'opencode' || client.id === 'workbuddy';
}

export function setupFor(client: AgentClientInfo, env: AgentEnv): { hint: string; text: string; language: 'sh' | 'powershell' | 'toml' | 'json' } | null {
  const { node, bridgePath, dataDir } = env;
  if (!client.installed || client.setupBlocker || !node.ok || !node.path || !bridgePath || !dataDir) return null;
  const bridgeArgs = [bridgePath, '--data-dir', dataDir];
  const bridgeCommand = [node.path, ...bridgeArgs].map(shellQuote).join(' ');
  const cli = (hint: string, args: string) => client.commandPath
    ? {
        hint: isWindows ? t('在 PowerShell 中执行。{0}', [hint]) : hint,
        text: `${isWindows ? '& ' : ''}${shellQuote(client.commandPath)} ${args} ${bridgeCommand}`,
        language: isWindows ? 'powershell' as const : 'sh' as const,
      }
    : null;
  const reference = client.setupNote && !manualSetupOnly(client);
  const json = (afterSave: string) => ({
    hint: reference ? t('以下配置仅供手动核对，请保留已有设置') : t('将登记合并到 {0}。{1}', [client.configPath, afterSave]),
    text: JSON.stringify({ mcpServers: { sandglass: { command: node.path, args: bridgeArgs } } }, null, 2),
    language: 'json' as const,
  });

  if (reference && client.id !== 'codex') return client.id === 'pi' ? null : json('');
  switch (client.id) {
    case 'claude-code': {
      if (!client.commandPath && client.setupAction === 'connect') return json(t('保存后重新打开 Claude Code'));
      const name = client.registrations.find((entry) => entry.project !== null && entry.enabled && !entry.stale)?.name ?? 'sandglass';
      return cli(t('在终端登记到 Claude Code 的用户范围'), `mcp add --scope user ${shellQuote(name)} --`);
    }
    case 'codex':
      if (reference || ((isWindows || client.setupAction === 'connect') && !client.commandPath)) {
        return {
          hint: reference ? t('以下配置仅供手动核对，请保留已有设置') : t('将下方配置合并到 {0}，保留其他设置', [client.configPath]),
          text: `[mcp_servers.sandglass]\ncommand = ${JSON.stringify(node.path)}\nargs = ${JSON.stringify(bridgeArgs)}`,
          language: 'toml',
        };
      }
      return cli(t('在终端登记到 Codex 的用户范围'), 'mcp add sandglass --');
    case 'opencode':
      return cli(t('OpenCode 2 使用下方命令。OpenCode 1 运行 opencode mcp add，选择全局登记和本地服务器，输入下方 Node 和桥接文件路径'), 'mcp add sandglass --global --');
    case 'pi':
      return cli(t('在终端登记到 Pi 的用户范围，已有会话可运行 /reload 后在 /mcp 查看'), 'mcp add sandglass --');
    case 'antigravity':
      return json(t('保存后在 MCP Servers → Manage MCP Servers 刷新或重新打开 Antigravity'));
    case 'workbuddy':
      return json(t('保存后在 WorkBuddy 的自定义连接器中查找 sandglass，按界面提示点「信任」'));
    case 'gemini':
    case 'claude-desktop':
    case 'cursor':
      return json(t('保存后重新打开助手'));
  }
}

export function setupPrompt(env: AgentEnv): string | null {
  const targets = env.clients.flatMap((client) => {
    if (client.registered || (client.setupNote && !manualSetupOnly(client))) return [];
    const setup = setupFor(client, env);
    if (!setup) return [];
    return [t(`### {0}\n用户配置：{1}\n{2}\n\`\`\`{3}\n{4}\n\`\`\``, [client.name, client.configPath, setup.hint, setup.language, setup.text])];
  });
  if (!targets.length) return null;

  return [
    t('请在本机为下列已检测到的 AI 助手接入流沙 Sandglass 的本地 MCP。请实际执行配置，并在最后逐个汇报结果。'),
    t(`Node：{0}\nMCP 桥：{1}`, [env.node.path, env.bridgePath]),
    t('1. 先核验 Node 可执行、MCP 桥存在，并重新确认每个助手已安装及其实际用户配置位置。如果缺少权限、助手或原生 MCP 支持，请跳过该项并说明。请保留现有的应用和依赖版本。'),
    t('2. 逐个在用户范围登记。执行命令前先检查版本和用户范围。对于 JSON，合并到顶层 mcpServers；文件不存在时可按该助手的规则创建。保留其他服务器、设置和目录范围登记。遇到无法解析的配置或同名的其他服务时，跳过并汇报。'),
    t('3. 已有流沙登记、旧路径、停用设置或目录范围登记时，请跳过并汇报。需要信任、启用或重启的项目，请告诉我在哪里操作。'),
    t('4. 核对登记结果。如果当前会话能调用流沙，可用只读工具 get_today 验证连通性；请汇报验证是否通过，无需粘贴任务内容或访问令牌。'),
    ...targets,
  ].join('\n\n');
}

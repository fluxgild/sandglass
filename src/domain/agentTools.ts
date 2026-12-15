/**
 * 本地 Agent（MCP）的工具清单与使用规则：MCP 桥（tools/list、initialize）和应用内的分发共用这一份。
 * 规则写在 AGENT_INSTRUCTIONS 里，关键的几条也写进对应工具的说明——有的客户端不读 instructions。
 */

import { EMOTIONS, MOOD_LABELS } from './dailyReview';

import { t as _t } from '../i18n';
export interface AgentTool {
  name: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  /** 写操作：需要流沙正在运行 */
  write: boolean;
}

const s = (description: string) => ({ type: 'string', description });
const n = (description: string) => ({ type: 'number', description });
const b = (description: string) => ({ type: 'boolean', description });
const e = (values: string[], description: string) => ({ type: 'string', enum: values, description });
const obj = (properties: Record<string, unknown>, required?: string[]) => ({ type: 'object' as const, properties, ...(required ? { required } : {}) });
const acceptance = {
  materials: { type: 'array', description: _t('完整材料列表；省略保留，[] 解除全部绑定。绑定已有资料只传 id，可带 evidence；修改原件时再传名称、类型和值。'),
    items: { ...obj({ id: s(_t('已有材料 id')), name: s(_t('材料名称')), kind: e(['link', 'file', 'folder', 'path'], _t('链接 / 文件 / 文件夹；旧本地路径可保留 path')),
      value: s(_t('http(s)、zotero、obsidian、vscode、cursor 的 :// 链接，或本机路径')), evidence: b(_t('是否用作验收证据')) }), anyOf: [{ required: ['id'] }, { required: ['name', 'kind', 'value'] }] } },
  criteria: { type: 'array', description: _t('完整验收条件；编辑时保留 id，[] 清空，省略保留。勾选日期由流沙记录。'),
    items: obj({ id: s(_t('已有条件 id')), title: s(_t('验收条件')), checked: b(_t('勾选或撤销，省略保留原值')) }, ['title']) },
  evidence_note_ids: { type: 'array', items: { type: 'string' }, description: _t('作为证据的本项目笔记 id；[] 取消证据，仍保留笔记关联') },
  confirm_incomplete: b(_t('仍有条件未勾选时，确认要交付才传 true')),
};

const RUNNING = _t('（需要流沙正在运行）');
const PAGE = {
  limit: n(_t('每个列表最多返回多少条，默认 50，范围 1–100')),
  offset: n(_t('每个列表的起始偏移，默认 0，后续页用对应列表的 paging.nextOffset')),
};

export const AGENT_TOOLS: AgentTool[] = [
  /* ---------- 读 ---------- */
  {
    name: 'list_projects',
    write: false,
    description:
      _t('列出项目：状态与阻塞原因、是否为重点项目、按阶段算的进度、当前阶段、超期的阶段、未完成 / 逾期任务数、截止日与剩余天数、停滞天数、累计专注、停手现场。默认不含已归档（已完成）的项目。'),
    inputSchema: obj({ include_archived: b(_t('是否包含已完成（已归档）的项目')) }),
  },
  {
    name: 'get_project',
    write: false,
    description: _t('项目概况、各阶段、交付物、未完成任务、最近 7 天完成的任务、笔记、链接与本地路径。列表按 limit / offset 分页，paging 含每个列表的总数和下一页偏移。'),
    inputSchema: obj({ project_id: s(_t('项目 id，或完整的项目名称')), ...PAGE }, ['project_id']),
  },
  {
    name: 'get_task',
    write: false,
    description: _t('一个任务的详情：备注、子步骤、所在阶段的起止与超期、支撑的交付物、顺延次数、相关笔记。'),
    inputSchema: obj({ task_id: s(_t('任务 id')) }, ['task_id']),
  },
  {
    name: 'get_today',
    write: false,
    description:
      _t('今天要做的任务（含逾期天数、顺延次数、子步骤进度、项目状态，今日主推标 todayPick）、临时待办、超期阶段、今天已完成的任务、今日专注分钟（含正在计时的这一轮）、当前计时与复盘。列表按 limit / offset 分页，paging 含总数和下一页偏移。'),
    inputSchema: obj(PAGE),
  },
  {
    name: 'list_deliverables',
    write: false,
    description: _t('未交付的交付物，按目标日期排序，含材料、验收条件及日期、证据笔记和状态记录。已交付的记录可从 get_project 获取。'),
    inputSchema: obj({ within_days: n(_t('只看今天起多少天内到期的')) }),
  },
  {
    name: 'focus_stats',
    write: false,
    description: _t('最近 N 天的专注统计：每天分钟数、按项目汇总、活跃天数、完成任务数。'),
    inputSchema: obj({ days: n(_t('天数，默认 7，最多 90')) }),
  },
  {
    name: 'search_notes',
    write: false,
    description: _t('按关键词（标题和正文）或项目找笔记，返回 id、标题、所属项目、更新日期和片段。不给关键词就按最近编辑排。'),
    inputSchema: obj({ query: s(_t('关键词')), project_id: s(_t('只看这个项目（id 或名称）')), limit: n(_t('最多返回几条，默认 20')) }),
  },
  {
    name: 'get_note',
    write: false,
    description: _t('读一篇笔记的全文与它关联的阶段 / 任务 / 交付物。'),
    inputSchema: obj({ note_id: s(_t('笔记 id')) }, ['note_id']),
  },
  {
    name: 'get_report',
    write: false,
    description:
      _t('取流沙按数据生成的汇报 Markdown：kind=week 是某一周的周报（默认本周），kind=project 是项目汇报（给 phase_id 就是阶段汇报）。用户要「写成能发给导师 / 客户的文字」时先取这个，只用里面的事实改写。'),
    inputSchema: obj(
      { kind: e(['week', 'project'], _t('周报或项目 / 阶段汇报')), week_start: s(_t('那一周里的任意一天 YYYY-MM-DD')), project_id: s(_t('项目 id 或名称')), phase_id: s(_t('阶段 id 或名称')), include_links: b(_t('项目或阶段汇报附上网页链接，默认只列名称')) },
      ['kind'],
    ),
  },

  /* ---------- 写：任务 ---------- */
  {
    name: 'add_task',
    write: true,
    description: _t('新建任务。不指定阶段时挂到项目的当前阶段{0}。', [RUNNING]),
    inputSchema: obj(
      {
        title: s(_t('任务标题')),
        project_id: s(_t('项目 id 或完整名称，可省略')),
        phase_id: s(_t('阶段 id 或阶段名称，可省略')),
        notes: s(_t('备注')),
        due_date: s(_t('截止日期 YYYY-MM-DD')),
        scheduled_date: s(_t('排在哪天做 YYYY-MM-DD')),
        priority: e(['low', 'medium', 'high'], _t('优先级')),
        estimated_minutes: n(_t('预估分钟数')),
      },
      ['title'],
    ),
  },
  {
    name: 'update_task',
    write: true,
    description:
      _t('改任务：只改给出的字段，传空字符串表示清空。截止日往后挪会记一次「顺延」；不急的任务宁可去掉截止日也别一直顺延。批量改日期前先把方案给用户确认{0}。', [RUNNING]),
    inputSchema: obj(
      {
        task_id: s(_t('任务 id')),
        title: s(_t('新标题')),
        notes: s(_t('备注（整段替换）')),
        due_date: s(_t('截止日期 YYYY-MM-DD；空字符串 = 去掉截止日')),
        scheduled_date: s(_t('排在哪天做 YYYY-MM-DD；空字符串 = 取消排期')),
        priority: e(['low', 'medium', 'high'], _t('优先级')),
        estimated_minutes: n(_t('预估分钟数')),
        board_status: e(['todo', 'doing', 'review'], _t('看板列：待开始 / 进行中 / 待验收任务（完成用 complete_task）')),
        phase_id: s(_t('移到同一项目的哪个阶段（id 或名称）')),
        waiting_on: { description: _t('等待的任务或交付物；传 null 时会同时清空在等什么和跟进日，只想保留文字时单独传 waiting_for'), anyOf: [
          obj({ kind: e(['task', 'deliverable'], _t('对象类型')), id: s(_t('对象 id')), project_id: s(_t('对象所属项目，同 ID 时必填')) }, ['kind', 'id']), { type: 'null' },
        ] },
        waiting_for: s(_t('在等什么；空字符串结束等待，并清空跟进日')),
        follow_up_date: s(_t('哪天再问 YYYY-MM-DD；过了这天提醒，空字符串清空')),
      },
      ['task_id'],
    ),
  },
  {
    name: 'complete_task',
    write: true,
    description: _t('把一个任务标为完成{0}。', [RUNNING]),
    inputSchema: obj({ task_id: s(_t('任务 id')) }, ['task_id']),
  },
  {
    name: 'delete_task',
    write: true,
    description: _t('删除任务：流沙会弹出确认框，用户点了「删除」才真的删。调用后立即返回，不要等待，也不要重复调用{0}。', [RUNNING]),
    inputSchema: obj({ task_id: s(_t('任务 id')) }, ['task_id']),
  },
  {
    name: 'add_subtasks',
    write: true,
    description:
      _t('给任务追加子步骤（1–8 条，和已有的重名会跳过）。拆任务时拆成 3–5 步：第一步 10 分钟内就能动手、不用先做决定或等别人；每步动词开头、做完有看得见的产出{0}。', [RUNNING]),
    inputSchema: obj({ task_id: s(_t('任务 id')), steps: { type: 'array', items: { type: 'string' }, description: _t('子步骤，按执行顺序') } }, ['task_id', 'steps']),
  },
  {
    name: 'log_unplanned',
    write: true,
    description: _t('补记一条计划外产出：直接记为今天已完成；给了 minutes 才计入专注时长，并标为补记{0}。', [RUNNING]),
    inputSchema: obj({ title: s(_t('做了什么')), project_id: s(_t('项目 id 或完整名称，可省略')), minutes: n(_t('花了多少分钟；省略时只记成果')) }, ['title']),
  },
  {
    name: 'write_review',
    write: true,
    description: _t('写当天（或指定日期）的复盘：收获、卡点、下一步、心情 1–5、情绪。只更新给出的字段{0}。', [RUNNING]),
    inputSchema: obj({
      date: s(_t('日期 YYYY-MM-DD，默认今天')), win: s(_t('今天的收获')), blocker: s(_t('卡点')), next_step: s(_t('下一步')),
      mood: n(_t('心情 1–5：{0}', [MOOD_LABELS.join(' / ')])),
      emotions: { type: 'array', items: e([...EMOTIONS], _t('情绪')), description: _t('当天的情绪，可多选；传入即替换，[] 清空') },
    }),
  },

  /* ---------- 写：项目 ---------- */
  {
    name: 'create_project',
    write: true,
    description: _t('新建项目。可以套用设置里的阶段模板（按名称或 id），阶段从开始日起首尾相接排开{0}。', [RUNNING]),
    inputSchema: obj(
      {
        title: s(_t('项目名称')),
        template: s(_t('项目模板名称或 id，可省略。按模板分类和起始日生成阶段及交付物，交付日为阶段尾日，不生成任务')),
        start_date: s(_t('开始日 YYYY-MM-DD，默认今天')),
        deadline: s(_t('截止日 YYYY-MM-DD')),
        tag: s(_t('分类，如 科研 / 开发')),
        description: s(_t('一句话说明')),
        stakeholder: s(_t('服务对象，如 导师 / 客户名')),
        status: e(['planned', 'active'], _t('规划中或推进中，默认推进中')),
      },
      ['title'],
    ),
  },
  {
    name: 'update_project',
    write: true,
    description:
      _t('改项目：名称、说明、服务对象、截止日、停手现场、状态、重点项目标记。切到 blocked 要写 blocked_reason，已阻塞时可单独改原因。切到 done 时，本次项目改动与归档都要等用户在流沙里确认。重点项目最多 3 个{0}。', [RUNNING]),
    inputSchema: obj(
      {
        project_id: s(_t('项目 id 或完整名称')),
        title: s(_t('新名称')),
        description: s(_t('说明')),
        stakeholder: s(_t('服务对象')),
        deadline: s(_t('截止日 YYYY-MM-DD；空字符串 = 去掉')),
        resume_note: s(_t('停手现场')),
        status: e(['planned', 'active', 'blocked', 'done'], _t('规划中 / 推进中 / 阻塞等待 / 已完成')),
        blocked_reason: s(_t('阻塞原因（切到 blocked 时必填）')),
        blocked_follow_up_date: s(_t('阻塞项目哪天再问 YYYY-MM-DD；空字符串清空')),
        pinned: b(_t('是否为重点项目')),
      },
      ['project_id'],
    ),
  },

  /* ---------- 写：阶段 ---------- */
  {
    name: 'add_phase',
    write: true,
    description: _t('给项目加一个阶段{0}。', [RUNNING]),
    inputSchema: obj(
      { project_id: s(_t('项目 id 或名称')), title: s(_t('阶段名称')), start_date: s(_t('开始日 YYYY-MM-DD')), end_date: s(_t('截止日 YYYY-MM-DD')), goal: s(_t('阶段目标、背景和范围，可省略')), summary: s(_t('阶段结论，可省略')) },
      ['project_id', 'title', 'start_date', 'end_date'],
    ),
  },
  {
    name: 'update_phase',
    write: true,
    description:
      _t('改阶段。推迟 end_date 默认级联后续未完成阶段，并在超出项目截止日时顺延项目；提前 end_date 默认只改这一段。done=true 收尾，默认把未完成任务移到改期后的下一个未完成阶段，也可指定未完成阶段或用 "stay" 保留。组合调整先按原顺序计算级联，再按最终顺序收尾。也能改名称、开始日、阶段目标和阶段结论。先把方案给用户确认{0}。', [RUNNING]),
    inputSchema: obj(
      {
        project_id: s(_t('项目 id 或名称')),
        phase_id: s(_t('阶段 id 或名称')),
        title: s(_t('新名称')),
        start_date: s(_t('开始日 YYYY-MM-DD')),
        end_date: s(_t('新的截止日 YYYY-MM-DD')),
        shift_later: b(_t('后面未完成的阶段是否一起移动，推迟截止时默认 true')),
        extend_deadline: b(_t('超出项目截止日时是否一并顺延，推迟截止时默认 true')),
        goal: s(_t('阶段目标、背景和范围')),
        summary: s(_t('阶段结论')),
        done: b(_t('true = 收尾标完成；false = 重新打开')),
        move_open_tasks_to: s(_t('收尾时剩下的任务移到哪个未完成阶段（id 或名称），"stay" = 留在原地；默认下一个没完成的阶段')),
      },
      ['project_id', 'phase_id'],
    ),
  },

  /* ---------- 写：交付物 ---------- */
  {
    name: 'add_deliverable',
    write: true,
    description: _t('给项目加交付物（要交出去的成果），默认挂在当前阶段{0}。', [RUNNING]),
    inputSchema: obj(
      {
        project_id: s(_t('项目 id 或名称')),
        title: s(_t('交付物名称')),
        phase_id: s(_t('挂在哪个阶段（id 或名称）')),
        status: e(['not_started', 'in_progress', 'review', 'delivered', 'rework'], _t('未启动 / 推进中 / 待验收 / 已交付 / 需返工')),
        target_date: s(_t('目标日期 YYYY-MM-DD')),
        outcome_note: s(_t('结果说明')),
        ...acceptance,
      },
      ['project_id', 'title'],
    ),
  },
  {
    name: 'update_deliverable',
    write: true,
    description: _t('修改交付物的状态、日期、结果说明、名称、所属阶段，以及材料、验收条件和证据{0}。', [RUNNING]),
    inputSchema: obj(
      {
        project_id: s(_t('项目 id 或名称')),
        deliverable_id: s(_t('优先使用交付物 id，也接受项目内唯一的名称，重名时请用 id')),
        title: s(_t('新名称')),
        status: e(['not_started', 'in_progress', 'review', 'delivered', 'rework'], _t('未启动 / 推进中 / 待验收 / 已交付 / 需返工')),
        target_date: s(_t('目标日期 YYYY-MM-DD；空字符串 = 去掉')),
        outcome_note: s(_t('结果说明')),
        ...acceptance,
        phase_id: s(_t('所属阶段（id 或名称）；空字符串 = 不挂阶段')),
      },
      ['project_id', 'deliverable_id'],
    ),
  },

  /* ---------- 写：笔记 ---------- */
  {
    name: 'write_note',
    write: true,
    description:
      _t('写笔记（Markdown）。给 note_id 就把 content 追加到末尾（也可以只改 title），不会覆盖原文；不给就新建，可以挂到项目并关联阶段 / 任务 / 交付物{0}。', [RUNNING]),
    inputSchema: obj({
      note_id: s(_t('要追加的笔记 id；不给 = 新建')),
      title: s(_t('标题；新建时不给就用正文第一行')),
      content: s(_t('Markdown 正文')),
      project_id: s(_t('所属项目（新建时）')),
      template: e(['quick', 'meeting', 'experiment', 'literature'], _t('随手记 / 会议纪要 / 实验记录 / 文献摘录（新建时，默认随手记）')),
      refs: { type: 'array', items: obj({ kind: e(['milestone', 'task', 'deliverable'], _t('阶段 / 任务 / 交付物')), id: s(_t('对象 id')) }, ['kind', 'id']), description: _t('关联对象（新建时，需要 project_id）') },
    }),
  },

  /* ---------- 写：专注 ---------- */
  {
    name: 'focus',
    write: true,
    description:
      _t('控制专注计时：start 开始一轮（可指定任务与分钟数；正在计时的那一轮会先保存）、pause 暂停、resume 继续、finish 结束并记录（mark_task_done=true 同时勾掉任务）{0}。', [RUNNING]),
    inputSchema: obj(
      { action: e(['start', 'pause', 'resume', 'finish'], _t('动作')), task_id: s(_t('start 时：专注哪个任务')), minutes: n(_t('start 时：番茄时长（分钟），默认用设置里的')), mark_task_done: b(_t('finish 时：是否同时完成任务')) },
      ['action'],
    ),
  },
];

export const AGENT_READ_METHODS = AGENT_TOOLS.filter((t) => !t.write).map((t) => t.name);
export const AGENT_WRITE_METHODS = AGENT_TOOLS.filter((t) => t.write).map((t) => t.name);

/** MCP initialize 时给助手的使用规则 */
export const AGENT_INSTRUCTIONS = [
  _t('流沙（Sandglass）是用户本机的多项目推进工作台。结构：项目 › 阶段（有起止日期）› 任务（可带子步骤）；交付物挂在阶段上；「今天要做」= 今日主推 + 逾期 + 今天截止 + 排在今天的未完成任务。'),
  _t('规则：'),
  _t('1. 先读后写。用 get_today / list_projects / get_project 拿到 id 再写，不要猜 id；读到的逾期天数、超期天数、顺延次数直接用，不用自己推算。'),
  _t('2. 改动前先把方案列给用户确认（尤其是批量改日期、阶段延期或收尾、改项目状态）；用户明确说「直接做」时可以省略。只动用户提到或同意的对象。'),
  _t('3. 拆任务：3–5 个子步骤，第一步 10 分钟内能动手、不用先做决定或等别人；每步动词开头，做完有看得见的产出。卡点其实是在等人或缺信息时，直接指出来。'),
  _t('4. 排计划：每天主线最多 3 件，按剩余时间留余量；阻塞项目的任务先别排；重点项目优先；不急的任务去掉截止日而不是一再顺延；顺延 3 次以上的先拆小。'),
  _t('5. 阶段超期：要么延期（update_phase 给 end_date），要么收尾（update_phase done=true，剩下的任务移到下一阶段），由用户决定。'),
  _t('6. 写汇报：先 get_report 取 Markdown，只用里面的事实，不编数字、不替用户承诺材料里没有的计划。'),
  _t('7. 停手现场（update_project 的 resume_note）：一两句话，先说停在哪、结论是什么，再说下次回来的第一个具体动作。'),
  _t('8. 删除任务、归档项目或修改跨项目共享的资料位置时，可能返回 pending；等用户在流沙处理确认框，不要重复提交。'),
  _t('写操作需要流沙正在运行并打开了「本地 Agent 接口」；流沙没开时只能读最近一次保存的数据。'),
].join('\n');

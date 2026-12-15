import { useState } from 'react';
import { bindingLabel, materialKey, materialNameKey, materialSource, type MaterialInput } from '../../domain/deliverables';

/** 名称可以重复，路径和网址按目标复用。只提示，不改磁盘文件或已有记录。 */
import { t } from '../../i18n';
export function MaterialNameHint({ draft, others, rows = [], onChoose }: {
  draft: MaterialInput; others: MaterialInput[]; rows?: MaterialInput[]; onChoose: (name: string) => void;
}) {
  const [kept, setKept] = useState('');
  const name = bindingLabel(draft);
  const value = draft.value.trim();
  if (!name && !value) return null;
  const peers = others.filter(m => m !== draft && (!draft.id || m.id !== draft.id) && (m.kind === 'link') === (draft.kind === 'link'));
  const target = value && materialKey(draft.kind, value);
  const same = target && [...rows, ...peers].find(m => m !== draft && m.value.trim() && materialKey(m.kind, m.value.trim()) === target);
  const style = 'col-span-full min-w-0 break-all text-xs text-[var(--ink-secondary)]';
  if (same) return <div role="status" aria-label={t('资料名称提示')} className={style}>
    {rows.includes(same) ? t('本次已选这份材料，请移除重复行或改选其他目标。') : <>{t('已绑定「')}{same.name}」 · {materialSource(same)}。{draft.id ? t('请换一个目标。') : t('沿用已有名称。')}</>}
  </div>;
  const matches = peers.filter(m => name && materialNameKey(bindingLabel(m)) === materialNameKey(name));
  if (!matches.length) return null;
  const identity = JSON.stringify([name, value, draft.kind, matches.map(m => [m.id, m.value])]);
  if (kept === identity) return null;
  const used = new Set(peers.map(m => materialNameKey(bindingLabel(m))));
  const base = name.replace(/（[0-9]+）$/, '') || name;
  let i = 2;
  used.add(materialNameKey(name));
  while (used.has(materialNameKey(base + '（' + i + '）'))) i++;
  const suggestion = base + '（' + i + '）';
  return <div role="status" aria-label={t('资料名称提示')} className={style}>
    <div>{t('项目里已有同名资料')}{matches.map((m, index) =>
      <div key={m.id ?? index} title={m.value}>{materialSource(m)}</div>)}</div>
    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
      <button type="button" className="sg-link" onClick={() => onChoose(suggestion)}>{t('采用「')}{suggestion}」</button>
      <button type="button" className="sg-link" onClick={() => setKept(identity)}>{t('保留同名')}</button>
    </div>
  </div>;
}

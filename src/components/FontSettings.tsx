import { useEffect, useId, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Check, ChevronDown, RotateCcw } from 'lucide-react';
import { DEFAULT_FONT, listSystemFonts, setFontPreference, useFontPreference, type FontFamily, type FontSize } from '../platform/fonts';
import { isImeKey } from '../utils/ime';
import { AnchoredPopover } from './AnchoredPopover';
import { Segmented } from './Segmented';

import { t } from '../i18n';
const system = { family: '', label: t('系统默认') };

function FontPicker({ value, onChange }: { value: string; onChange: (family: string) => void }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [fonts, setFonts] = useState<FontFamily[] | null>(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(-1);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setFonts(null);
    setQuery('');
    setIndex(-1);
    void listSystemFonts().then(items => { if (!cancelled) setFonts(items); });
    return () => { cancelled = true; };
  }, [open]);

  const selected = fonts?.find(f => f.family === value);
  const missing = value && fonts && fonts.length > 0 && !selected;
  const current = missing ? '' : value;
  const label = selected?.label ?? (current || system.label);
  const term = query.trim().toLowerCase();
  const options = open ? [system, ...(fonts ?? [])].filter(f =>
    f.label.toLowerCase().includes(term) || f.family.toLowerCase().includes(term)) : [];
  const active = index < 0 ? Math.max(0, options.findIndex(f => f.family === current)) : index;
  const status = !fonts ? t('正在读取字体…') : !fonts.length ? t('暂时无法读取本机字体')
    : !options.length ? t('没有匹配的字体') : missing ? t('原字体已不可用，已使用系统默认字体') : '';

  useEffect(() => {
    if (open) document.getElementById(listId + active)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, listId, active, term, fonts]);

  function close() {
    setOpen(false);
    anchor.current?.focus({ preventScroll: true });
  }
  function choose(font: FontFamily) {
    onChange(font.family);
    close();
  }

  return <>
    <button ref={anchor} type="button" aria-label={t('界面字体')} aria-haspopup="dialog" aria-expanded={open}
      title={label} onClick={() => setOpen(!open)} style={{ fontFamily: 'var(--font-sans)' }}
      className="flex h-8 w-52 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--field-border)] bg-[var(--bg-field)] px-2.5 text-left text-xs hover:border-[var(--field-border-hover)]">
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <ChevronDown size={13} aria-hidden className="opacity-60" />
    </button>
    <AnchoredPopover anchor={anchor} open={open} onClose={close} width={280} label={t('选择界面字体')}>
      <div style={{ fontFamily: 'var(--font-sans)' }}>
        <input autoFocus role="combobox" aria-label={t('搜索本机字体')} placeholder={t('搜索本机字体')} value={query}
          aria-expanded aria-autocomplete="list" aria-controls={listId}
          aria-activedescendant={options[active] ? listId + active : undefined}
          className="mb-1.5 w-full rounded-[var(--radius-sm)] px-2 py-1.5 text-xs outline-none"
          onChange={e => { setQuery(e.target.value); setIndex(0); }}
          onKeyDown={e => {
            if (isImeKey(e.nativeEvent)) return;
            if (e.key === 'Tab') return close();
            if (!options.length) return;
            if (e.key === 'Enter') choose(options[active]);
            else if (e.key === 'ArrowDown') setIndex((active + 1) % options.length);
            else if (e.key === 'ArrowUp') setIndex((active + options.length - 1) % options.length);
            else return;
            e.preventDefault();
          }} />
        <div role="listbox" id={listId} aria-label={t('本机字体')} className="max-h-[204px] overflow-y-auto overscroll-contain">
          {options.map((font, i) => (
            <div role="option" id={listId + i} key={font.family} aria-selected={font.family === current}
              data-active={i === active || undefined} className="sg-menu-item cursor-pointer hover:bg-[var(--bg-hover)]"
              onClick={() => choose(font)}>
              <span className="flex-1 truncate" title={font.family}>{font.label}</span>
              {font.label !== font.family && font.family && <span className="max-w-1/2 truncate text-[11px] text-[var(--ink-muted)]">{font.family}</span>}
              {font.family === current && <Check size={13} aria-hidden />}
            </div>
          ))}
        </div>
        {status && <p role="status" className="px-2 py-1.5 text-xs text-[var(--ink-muted)]">{status}</p>}
      </div>
    </AnchoredPopover>
  </>;
}

export function FontSettings({ Row, buttonClass }: {
  Row: ComponentType<{ label: string; hint?: string; children: ReactNode }>;
  buttonClass: string;
}) {
  const { family, size } = useFontPreference();
  return <>
    <Row label={t('界面字体')} hint={t('仅在本机生效')}>
      <FontPicker value={family} onChange={family => setFontPreference({ family, size })} />
    </Row>
    <Row label={t('字号')}>
      <Segmented<FontSize> label={t('字号')} value={size} onChange={size => setFontPreference({ family, size })}
        options={[{ key: 'small', label: '小' }, { key: 'standard', label: t('标准') }, { key: 'larger', label: t('较大') }, { key: 'large', label: '大' }]} />
    </Row>
    <div className="sg-row flex flex-wrap items-center justify-between gap-2 py-3">
      <p aria-label={t('字体预览')} className="text-[13px]">{t('整理今天的笔记 · Focus 25 min')}</p>
      <button type="button" className={buttonClass + ' disabled:cursor-default disabled:opacity-50'} onClick={() => setFontPreference(DEFAULT_FONT)}
        style={{ fontFamily: 'var(--font-sans)' }} disabled={!family && size === 'standard'}>
        <RotateCcw size={13} aria-hidden />{t('恢复默认字体')}
      </button>
    </div>
  </>;
}

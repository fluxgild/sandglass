import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';

import { t as _t } from '../i18n';
export interface SelectOption<V extends string = string> {
  value: V;
  label: string;
  /** 选项前的小圆点（项目色、状态色） */
  dot?: string;
  icon?: ReactNode;
  /** 右侧的弱化说明（日期、百分比） */
  hint?: string;
  /** 分组标题：与上一项不同时插入一行组名 */
  group?: string;
  /** 选中后按钮上的文字和配色 */
  tone?: { fg: string; bg: string };
  disabled?: boolean;
}

export type SelectVariant = 'field' | 'pill' | 'chip' | 'ghost';

interface SelectProps<V extends string> {
  value: V;
  options: SelectOption<V>[];
  onChange: (value: V) => void;
  ariaLabel: string;
  /** field：表单字段；pill：带底色的胶囊（状态）；chip：紧凑小标签（列表里的状态）；ghost：只有文字 */
  variant?: SelectVariant;
  /** 按钮上的文字，默认取选中项的 label */
  display?: ReactNode;
  placeholder?: string;
  title?: string;
  disabled?: boolean;
  className?: string;
  tabIndex?: number;
  style?: CSSProperties;
  /** 菜单宽度，默认与按钮同宽（至少 180px） */
  menuWidth?: number;
  align?: 'start' | 'end';
}

const MENU_MAX_HEIGHT = 320;

function SelectInner<V extends string>(
  {
    value,
    options,
    onChange,
    ariaLabel,
    variant = 'field',
    display,
    placeholder = _t('请选择'),
    title,
    disabled,
    tabIndex,
    className = '',
    style,
    menuWidth,
    align = 'start',
  }: SelectProps<V>,
  forwardedRef: React.ForwardedRef<HTMLButtonElement>,
) {
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean; maxHeight: number } | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const selected = options.find((o) => o.value === value);

  const setTrigger = useCallback(
    (el: HTMLButtonElement | null) => {
      triggerRef.current = el;
      if (typeof forwardedRef === 'function') forwardedRef(el);
      else if (forwardedRef) forwardedRef.current = el;
    },
    [forwardedRef],
  );

  const place = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const width = Math.max(menuWidth ?? r.width, 180);
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const want = Math.min(MENU_MAX_HEIGHT, options.length * 34 + 12);
    const up = below < want && above > below;
    const maxHeight = Math.max(120, Math.min(MENU_MAX_HEIGHT, up ? above - 6 : below - 6));
    let left = align === 'end' ? r.right - width : r.left;
    left = Math.min(Math.max(8, left), window.innerWidth - width - 8);
    setPos({ left, top: up ? r.top - 6 : r.bottom + 6, width, up, maxHeight });
  }, [align, menuWidth, options.length]);

  const openMenu = () => {
    if (disabled) return;
    // 模态 <dialog> 在顶层渲染：菜单挂进同一个 dialog，否则会被压在下面
    setHost(triggerRef.current?.closest('dialog') ?? document.body);
    place();
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  const choose = (i: number) => {
    const o = options[i];
    if (!o || o.disabled) return;
    close();
    if (o.value !== value) onChange(o.value);
  };

  useLayoutEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (listRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      close(false);
    };
    const onScroll = (e: Event) => {
      if (listRef.current?.contains(e.target as Node)) return;
      close(false);
    };
    const onResize = () => close(false);
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  useEffect(() => {
    if (!open || active < 0) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const step = (from: number, dir: 1 | -1) => {
    for (let i = 1; i <= options.length; i += 1) {
      const next = (from + dir * i + options.length) % options.length;
      if (!options[next].disabled) return next;
    }
    return from;
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => step(i, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => step(i, -1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(step(-1, 1));
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(step(options.length, -1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(active);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      close(false);
    }
  };

  const tone = selected?.tone;
  const base =
    'inline-flex min-w-0 max-w-full items-center gap-1.5 whitespace-nowrap text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)] disabled:cursor-not-allowed disabled:opacity-50';
  const variantClass: Record<SelectVariant, string> = {
    field: 'h-8 rounded-[var(--radius-md)] border px-2.5 text-xs hover:border-[var(--field-border-hover)]',
    pill: 'h-8 rounded-[var(--radius-btn)] px-2.5 text-xs font-medium hover:brightness-[0.97]',
    chip: 'h-[22px] rounded-[var(--radius-sm)] px-1.5 text-[11px] font-semibold hover:brightness-[0.96]',
    ghost: 'h-7 rounded-[var(--radius-sm)] px-1.5 text-xs font-semibold hover:bg-[var(--bg-hover)]',
  };
  const variantStyle: Record<SelectVariant, CSSProperties> = {
    field: { background: 'var(--bg-field)', borderColor: open ? 'var(--accent)' : 'var(--field-border)', color: 'var(--ink-primary)' },
    pill: { background: tone?.bg ?? 'var(--badge-bg)', color: tone?.fg ?? 'var(--ink-primary)' },
    chip: { background: tone?.bg ?? 'var(--badge-bg)', color: tone?.fg ?? 'var(--ink-secondary)' },
    ghost: { color: 'var(--ink-primary)' },
  };

  let lastGroup: string | undefined;

  return (
    <>
      <button
        ref={setTrigger}
        type="button"
        role="combobox"
        tabIndex={tabIndex}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        title={title}
        disabled={disabled}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKeyDown}
        className={`${base} ${variantClass[variant]} ${className}`}
        style={{ ...variantStyle[variant], ...style }}
      >
        {(display == null && selected?.icon) || (selected?.dot && variant !== 'chip' && (
          <span className="h-2 w-2 shrink-0 rounded-[var(--radius-dot)]" style={{ background: selected.dot }} />
        ))}
        <span className={`min-w-0 flex-1 truncate ${selected ? '' : 'text-[var(--ink-muted)]'}`}>
          {display ?? selected?.label ?? placeholder}
        </span>
        <ChevronDown
          size={variant === 'chip' ? 11 : 13}
          aria-hidden="true"
          className={`shrink-0 opacity-60 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {host &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={listRef}
                id={listId}
                role="listbox"
                aria-label={ariaLabel}
                initial={{ opacity: 0, y: pos.up ? 4 : -4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: pos.up ? 3 : -3, scale: 0.98, transition: { duration: 0.1 } }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                className="sg-menu fixed z-[90] overflow-y-auto overscroll-contain p-1"
                style={{
                  left: pos.left,
                  width: pos.width,
                  maxHeight: pos.maxHeight,
                  ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }),
                  transformOrigin: pos.up ? 'bottom' : 'top',
                }}
                onKeyDown={onKeyDown}
              >
                {options.map((o, i) => {
                  const header = o.group && o.group !== lastGroup ? o.group : null;
                  lastGroup = o.group;
                  const isSel = o.value === value;
                  return (
                    <div key={`${o.value}-${i}`}>
                      {header && (
                        <div className={`sg-menu-group ${i > 0 ? 'mt-1 border-t pt-2' : 'pt-1'}`}>{header}</div>
                      )}
                      <div
                        id={`${listId}-${i}`}
                        data-index={i}
                        role="option"
                        aria-selected={isSel}
                        aria-disabled={o.disabled || undefined}
                        onPointerMove={() => !o.disabled && setActive(i)}
                        onClick={() => choose(i)}
                        className={`sg-menu-item ${o.disabled ? 'opacity-40' : 'cursor-pointer'}`}
                        data-active={i === active || undefined}
                      >
                        {o.icon ?? (o.dot ? (
                          <span className="h-2 w-2 shrink-0 rounded-[var(--radius-dot)]" style={{ background: o.dot }} />
                        ) : null)}
                        <span className={`min-w-0 flex-1 truncate ${isSel ? 'font-semibold' : ''}`}>{o.label}</span>
                        {o.hint && <span title={o.hint} className="font-mono-num max-w-[62%] shrink-0 whitespace-normal break-all text-[11px] text-[var(--ink-muted)]">{o.hint}</span>}
                        <Check
                          size={13}
                          aria-hidden="true"
                          className="shrink-0"
                          style={{ color: 'var(--accent)', opacity: isSel ? 1 : 0 }}
                        />
                      </div>
                    </div>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          host,
        )}
    </>
  );
}

/**
 * 全应用统一的下拉选择：替代原生 <select>，跟随主题的表面、圆角与强调色。
 * 键盘：↑↓ 移动、Enter / 空格选中、Esc 关闭；菜单挂到 body（或所在的模态 dialog），不会被滚动容器裁掉。
 */
export const Select = forwardRef(SelectInner) as <V extends string>(
  props: SelectProps<V> & { ref?: React.Ref<HTMLButtonElement> },
) => ReturnType<typeof SelectInner>;

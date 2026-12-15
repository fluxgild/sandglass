import { advanceAutoRenew, formatMoney, nextDueDate, rollAutoRenew, settleDueItem } from '../domain/dueItems';
import { uid } from '../domain/taskPatch';
import type { DueItem } from '../domain/types';
import { todayIso } from '../utils/date';
import type { DueActions, GetStore, SetStore } from './types';

/** 到期事项（F8）：只在主窗口改，菜单栏只看 */
import { t } from '../i18n';
export function createDueActions(set: SetStore, get: GetStore): DueActions {
  const change = (id: string, fn: (item: DueItem) => DueItem) => {
    set((s) => ({ dueItems: s.dueItems.map((i) => (i.id === id ? fn(i) : i)) }));
    void get().persist();
  };
  const dayOf = (date: string) => Number(date.slice(8));

  return {
    addDueItem: (input) => {
      const item: DueItem = { ...input, id: uid('due'), anchorDay: dayOf(input.dueDate), payments: [], endedAt: null, createdAt: Date.now() };
      set((s) => ({ dueItems: [...s.dueItems, item] }));
      void get().persist();
    },

    updateDueItem: (id, input) =>
      change(id, (item) => ({
        ...item,
        ...input,
        anchorDay: input.dueDate === item.dueDate ? item.anchorDay : dayOf(input.dueDate),
        payments: item.currency === input.currency ? item.payments : item.payments.map((p) => ({ ...p, currency: p.currency ?? item.currency })),
      })),

    settleDueItem: (id, amount) => {
      const item = get().dueItems.find((i) => i.id === id);
      if (!item) return;
      const paid = amount === undefined ? item.amount : amount;
      change(id, (i) => settleDueItem(i, todayIso(), paid));
      const next = nextDueDate(item);
      get().showToast(next
        ? t('「{0}」下次 {1} 到期{2}', [item.title, next.slice(5), paid === null ? '' : `，记了 ${formatMoney(paid, item.currency)}`])
        : t('「{0}」已处理', [item.title]));
    },

    endDueItem: (id) => {
      const item = get().dueItems.find((i) => i.id === id);
      if (!item || item.endedAt) return;
      const today = todayIso();
      change(id, (i) => ({ ...advanceAutoRenew(i, today), endedAt: today }));
      get().showToast(t('「{0}」不再续，移到了已结束', [item.title]));
    },
    restoreDueItem: (id) => change(id, (item) => advanceAutoRenew({ ...item, endedAt: null }, todayIso(), item.endedAt ?? undefined)),

    deleteDueItem: async (id) => {
      const item = get().dueItems.find((i) => i.id === id);
      if (!item) return false;
      const ok = await get().requestConfirm({
        title: t('删除「{0}」？', [item.title]),
        message: item.payments.length ? t('它的 {0} 笔付款记录也会一起删掉。不想再管可以点「不再续」，记录会留着。', [item.payments.length]) : t('删除后找不回来。'),
        confirmLabel: t('删除'),
        danger: true,
      });
      if (!ok) return false;
      set((s) => ({ dueItems: s.dueItems.filter((i) => i.id !== id) }));
      void get().persist();
      return true;
    },

    deleteDuePayment: (id, index) => change(id, (item) => ({ ...item, payments: item.payments.filter((_, i) => i !== index) })),

    rollDueItems: () => {
      const items = get().dueItems;
      const next = rollAutoRenew(items, todayIso());
      if (next === items) return;
      set({ dueItems: next });
      void get().persist();
    },
  };
}

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, ChevronDown, type LucideIcon } from 'lucide-react';
import { PageActionButton } from '../../components/PageHeaderSlots';

/** 页头「导出」：本页唯一的主操作，点开选导出什么 */
import { t } from '../../i18n';
export function ReviewExportMenu({ items }: { items: { icon: LucideIcon; label: string; run: () => void }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="relative"
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      <PageActionButton
        icon={Download}
        label={t('导出')}
        expanded={open}
        onClick={() => setOpen((v) => !v)}
        trailing={<ChevronDown size={12} className={`transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />}
      />
      <AnimatePresence>
        {open && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
            <motion.div
              role="menu"
              aria-label={t('导出')}
              initial={{ opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -3, scale: 0.98, transition: { duration: 0.1 } }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="sg-menu absolute right-0 top-9 z-40 w-[230px] origin-top-right p-1"
            >
              {items.map(({ icon: Icon, label, run }) => (
                <button
                  key={label}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    run();
                  }}
                  className="sg-menu-item flex w-full items-center gap-2 text-left"
                >
                  <Icon size={13} />
                  {label}
                </button>
              ))}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

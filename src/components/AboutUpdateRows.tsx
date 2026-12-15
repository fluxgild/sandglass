import { useState } from 'react';
import { ChangelogDialog } from './ChangelogDialog';
import { desktopBridge } from '../platform/desktop';

import { t } from '../i18n';
const REPO = 'https://github.com/Zhong0118/sandglass';

export function AboutLinks({ className }: { className: string }) {
  // 使用指南在侧边栏和 ⌘K 里，这里不再重复
  const [changelogOpen, setChangelogOpen] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-1">
      <button type="button" onClick={() => setChangelogOpen(true)} className={className}>
        {t('更新日志')}
      </button>
      <ChangelogDialog open={changelogOpen} onClose={() => setChangelogOpen(false)} />
      <button type="button" onClick={() => void desktopBridge.openExternal(`${REPO}/issues/new`)} className={className}>
        {t('反馈问题')}
      </button>
    </div>
  );
}


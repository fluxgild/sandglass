import type { MotifKey, SoundMode } from './types';

/**
 * 主题语汇。功能性标签保持一眼能懂（数字就在旁边），只在动词、引导语与反馈里体现主题气质。
 */
import { t } from '../i18n';
import { live } from '../i18n/live';
export interface MotifCopy {
  key: MotifKey;
  name: string;
  english: string;
  /** 设置页主题卡说明 */
  subtitle: string;
  /** 首页意境态的一句引导 */
  kicker: string;
  /** 首页三项摘要的标签 */
  statHours: string;
  statStreak: string;
  /** 状态栏「完成 x/y」里的动词 */
  statusVerb: string;
  /** 复盘页「今日完成」 */
  progressVerb: string;
  /** 今日小结卡标题 */
  artifactTitle: string;
  /** 全屏专注层标签 */
  chamberKicker: string;
  /** 完成任务时的主题化反馈 */
  completeToast: string;
  /** 意境态 → 推进态按钮 */
  expandLabel: string;
  /** 推进态 → 意境态按钮 */
  calmLabel: string;
  /** 该主题推荐的白噪音 */
  defaultSound: Exclude<SoundMode, 'off'>;
  /** 推荐外观：星轨深色优先 */
  preferredAppearance: 'light' | 'dark';
  /** 托盘菜单 */
  tray: { show: string; hyperfocus: string; review: string; quit: string; tooltip: string };
  /** 导出小结卡底部签名 */
  exportFooter: string;
  exportTagline: string;
}

export const MOTIFS: Record<MotifKey, MotifCopy> = live(() => ({
  sandglass: {
    key: 'sandglass',
    name: t('流沙'),
    english: 'Sandglass',
    subtitle: t('暖砂纸感 · 落沙沉降 · 宋体标题'),
    kicker: t('沉 下 来 ， 一 粒 一 粒 落 定'),
    statHours: t('今日沉淀'),
    statStreak: t('连续落沙'),
    statusVerb: t('落定'),
    progressVerb: t('今日落定'),
    artifactTitle: t('今日沙层'),
    chamberKicker: t('沙 正 在 落'),
    completeToast: t('落定一粒，已计入今日沉淀'),
    expandLabel: t('推进视图'),
    calmLabel: t('意境'),
    defaultSound: 'sand',
    preferredAppearance: 'light',
    tray: {
      show: t('打开流沙工作台'),
      hyperfocus: t('进入沉浸专注'),
      review: t('查看今日沙层'),
      quit: t('退出流沙'),
      tooltip: t('流沙 · Sandglass'),
    },
    exportFooter: t('SANDGLASS · 本地生成'),
    exportTagline: t('每一次专注，都在为长期目标叠上一层真实的沙。'),
  },
  tide: {
    key: 'tide',
    name: t('潮汐'),
    english: 'Tide',
    subtitle: t('海玻璃青 · 呼吸水波 · 圆体'),
    kicker: t('让注意力随潮水回流'),
    statHours: t('今日水位'),
    statStreak: t('连续潮汐'),
    statusVerb: t('回流'),
    progressVerb: t('今日回流'),
    artifactTitle: t('今日潮汐记录'),
    chamberKicker: t('潮 水 正 在 上 涨'),
    completeToast: t('一圈涟漪，今日水位上涨'),
    expandLabel: t('推进视图'),
    calmLabel: t('回到水面'),
    defaultSound: 'rain',
    preferredAppearance: 'light',
    tray: {
      show: t('打开潮汐工作台'),
      hyperfocus: t('潜入专注'),
      review: t('查看今日潮汐记录'),
      quit: t('退出潮汐'),
      tooltip: t('潮汐 · Tide'),
    },
    exportFooter: t('TIDE · 本地生成'),
    exportTagline: t('专注像潮水，一次次回流，水位就慢慢涨上来。'),
  },
  forest: {
    key: 'forest',
    name: t('松林'),
    english: 'Forest',
    subtitle: t('苔绿 · 风过松梢 · 林间日光'),
    kicker: t('风 过 松 梢'),
    statHours: t('今日专注'),
    statStreak: t('连续天数'),
    statusVerb: '完成',
    progressVerb: t('今日完成'),
    artifactTitle: t('今日林间手记'),
    chamberKicker: t('松 林 深 处'),
    completeToast: t('已完成，记入今日手记'),
    expandLabel: t('推进视图'),
    calmLabel: t('意境'),
    defaultSound: 'rain',
    preferredAppearance: 'light',
    tray: {
      show: t('打开松林工作台'),
      hyperfocus: t('进入全屏专注'),
      review: t('查看今日手记'),
      quit: t('退出流沙'),
      tooltip: t('松林 · Forest'),
    },
    exportFooter: 'FOREST · SANDGLASS',
    exportTagline: t('日光穿过松林，留下今天的足迹。'),
  },
  meridian: {
    key: 'meridian',
    name: t('星轨'),
    english: 'Meridian',
    subtitle: t('夜空靛 · 卫星即项目 · 等宽刻度'),
    kicker: t('CALIBRATE · 回到当前相位'),
    statHours: t('今日航程'),
    statStreak: t('连续周天'),
    statusVerb: t('入轨'),
    progressVerb: t('今日入轨'),
    artifactTitle: t('今日航迹'),
    chamberKicker: 'ON ORBIT',
    completeToast: t('卫星点亮，已入轨'),
    expandLabel: t('推进视图'),
    calmLabel: t('星图'),
    defaultSound: 'deep',
    preferredAppearance: 'dark',
    tray: {
      show: t('打开星轨工作台'),
      hyperfocus: t('进入轨道专注'),
      review: t('查看今日航迹'),
      quit: t('退出星轨'),
      tooltip: t('星轨 · Meridian'),
    },
    exportFooter: 'MERIDIAN · LOCAL BUILD',
    exportTagline: t('每一个项目都是一颗卫星，稳定的投入让它保持在轨。'),
  },
}));

export const MOTIF_LIST: MotifCopy[] = live(() => [MOTIFS.sandglass, MOTIFS.tide, MOTIFS.meridian, MOTIFS.forest]);

/** 沙层卡标题：「今日沙层」换成「当日 / 本周 / 本月沙层」，潮汐、航迹同理 */
export const layerTitle = (m: MotifCopy, when: string) => m.artifactTitle.replace(/^今日/, when);

import { t } from '../i18n';
export function projectDateError(startDate: string, deadline: string | null) {
  if (!startDate) return t('请填写项目起始日');
  if (deadline && deadline < startDate) return t('项目截止日期须等于或晚于起始日');
  return null;
}

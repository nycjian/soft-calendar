import { CalendarEvent, Language } from '../types';

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  return next;
}

export function addMonths(date: Date, months: number): Date {
  const targetYear = date.getFullYear();
  const targetMonth = date.getMonth() + months;
  const firstOfTarget = new Date(targetYear, targetMonth, 1);
  const daysInTarget = new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth() + 1,
    0
  ).getDate();
  const clampedDay = Math.min(date.getDate(), daysInTarget);
  return new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth(), clampedDay);
}

export function getMondayOfWeek(date: Date): Date {
  const day = date.getDay(); // 0=Sun, 1=Mon...
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(date, diff);
}

export interface DayCell {
  date: Date;
  key: string;
  dayNum: number;
  inCurrentMonth: boolean;
  isWeekend: boolean;
  isToday: boolean;
}

/**
 * 返回选中日期所在月的完整网格（周一为首列，5 或 6 行）
 * 同时返回选中日期所在行索引，便于 Week <-> Month 平滑动画
 */
export function buildMonthGrid(selectedDate: Date, todayKey: string): {
  rows: DayCell[][];
  selectedRowIndex: number;
} {
  const year = selectedDate.getFullYear();
  const month = selectedDate.getMonth();
  const firstOfMonth = new Date(year, month, 1);
  const lastOfMonth = new Date(year, month + 1, 0);

  const gridStart = getMondayOfWeek(firstOfMonth);
  const lastDayOfWeek = lastOfMonth.getDay(); // 0=Sun
  const trailingDays = lastDayOfWeek === 0 ? 0 : 7 - lastDayOfWeek;
  const gridEnd = addDays(lastOfMonth, trailingDays);

  const rows: DayCell[][] = [];
  let cursor = new Date(gridStart);
  const selectedKey = toDateKey(selectedDate);
  let selectedRowIndex = 0;

  while (cursor <= gridEnd) {
    const week: DayCell[] = [];
    for (let i = 0; i < 7; i++) {
      const cellDate = new Date(cursor);
      const key = toDateKey(cellDate);
      if (key === selectedKey) {
        selectedRowIndex = rows.length;
      }
      week.push({
        date: cellDate,
        key,
        dayNum: cellDate.getDate(),
        inCurrentMonth: cellDate.getMonth() === month,
        isWeekend: i >= 5,
        isToday: key === todayKey,
      });
      cursor = addDays(cursor, 1);
    }
    rows.push(week);
  }

  return { rows, selectedRowIndex };
}

const EN_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const ZH_WEEKDAYS = [
  '星期日',
  '星期一',
  '星期二',
  '星期三',
  '星期四',
  '星期五',
  '星期六',
];

const EN_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function formatWeekday(date: Date, lang: Language): string {
  return lang === 'zh' ? ZH_WEEKDAYS[date.getDay()] : EN_WEEKDAYS[date.getDay()];
}

export function formatMonthYear(date: Date, lang: Language): string {
  if (lang === 'zh') {
    return `${date.getFullYear()}年${date.getMonth() + 1}月`;
  }
  return `${EN_MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

export const WEEKDAY_HEADERS: Record<Language, string[]> = {
  en: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
  zh: ['一', '二', '三', '四', '五', '六', '日'],
};

const LUNAR_DAY_NAMES = [
  '',
  '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
];

const lunarFormatter = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
  month: 'long',
  day: 'numeric',
});

export function getLunarInfo(date: Date): { monthText: string; dayText: string; shortText: string } {
  try {
    const parts = lunarFormatter.formatToParts(date);
    const monthPart = parts.find((p) => p.type === 'month')?.value || '';
    const dayRaw = parts.find((p) => p.type === 'day')?.value || '';
    const dayNum = parseInt(dayRaw, 10);
    const dayText = !Number.isNaN(dayNum) && LUNAR_DAY_NAMES[dayNum] ? LUNAR_DAY_NAMES[dayNum] : dayRaw;
    const shortText = dayNum === 1 ? monthPart : dayText;
    return {
      monthText: monthPart,
      dayText,
      shortText,
    };
  } catch {
    return { monthText: '', dayText: '', shortText: '' };
  }
}

export function createDefaultEvents(today: Date): CalendarEvent[] {
  const todayKey = toDateKey(today);
  const plus2Key = toDateKey(addDays(today, 2));
  const minus2Key = toDateKey(addDays(today, -2));

  return [
    {
      id: 'seed-1',
      date: todayKey,
      time: '18:00',
      title: 'Evening review',
      meta: 'Home',
      remind: true,
    },
    {
      id: 'seed-2',
      date: todayKey,
      time: '20:30',
      title: 'Read & unwind',
      meta: '45m',
      remind: false,
    },
    {
      id: 'seed-3',
      date: minus2Key,
      time: '09:30',
      title: 'Design sync',
      meta: '1h',
      remind: false,
    },
    {
      id: 'seed-4',
      date: plus2Key,
      time: '23:30',
      title: 'New Year countdown',
      meta: 'Rooftop',
      remind: true,
    },
  ];
}

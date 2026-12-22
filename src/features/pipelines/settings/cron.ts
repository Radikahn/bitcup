/**
 * Pipeline schedules use Quartz cron: seconds, minutes, hours, day of month, month, day of
 * week (1 is Sunday) and an optional year, always in UTC.
 */
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

const isNumber = (field: string) => /^\d+$/.test(field);
const clock = (hour: string, minute: string) => `${hour.padStart(2, '0')}:${minute.padStart(2, '0')} UTC`;
const dayName = (token: string) => DAYS[isNumber(token) ? Number(token) - 1 : SHORT.indexOf(token.toUpperCase())];
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

function weekdays(field: string): string | null {
  if (/^(MON-FRI|2-6)$/i.test(field)) return 'Weekdays';
  const names = field.split(',').map(dayName);
  if (names.some((n) => !n)) return null;
  return names.length === 1 ? `Every ${names[0]}` : `Every ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Plain words for the shapes people actually use; anything else is shown as written. */
export function describeCron(pattern: string): string {
  const raw = `Cron: ${pattern}`;
  const fields = pattern.trim().split(/\s+/);
  if (fields.length < 6 || fields.length > 7) return raw;
  const [second, minute, hour, day, month, weekday, year] = fields;
  if (second !== '0' || month !== '*' || (year && year !== '*')) return raw;
  const anyDay = (day === '*' || day === '?') && (weekday === '*' || weekday === '?');

  const everyMinutes = /^(?:0|\*)\/(\d+)$/.exec(minute);
  if (everyMinutes && hour === '*' && anyDay) return `Every ${everyMinutes[1]} minutes`;
  if (!isNumber(minute)) return raw;

  if (anyDay) {
    if (hour === '*') return `Every hour at :${minute.padStart(2, '0')}`;
    const everyHours = /^(\d+|\*)\/(\d+)$/.exec(hour);
    if (everyHours) return `Every ${everyHours[2]} hours at :${minute.padStart(2, '0')}`;
  }
  if (!isNumber(hour)) return raw;
  if (anyDay) return `Every day at ${clock(hour, minute)}`;
  if (day === '?' || day === '*') {
    const days = weekdays(weekday);
    return days ? `${days} at ${clock(hour, minute)}` : raw;
  }
  if (isNumber(day) && (weekday === '?' || weekday === '*')) return `Monthly on the ${ordinal(Number(day))} at ${clock(hour, minute)}`;
  return raw;
}

export type Frequency = 'hourly' | 'daily' | 'weekly' | 'monthly';

export interface Timing {
  frequency: Frequency;
  hour: number;
  minute: number;
  /** 1 is Sunday. */
  weekday: number;
  day: number;
}

export function buildCron({ frequency, hour, minute, weekday, day }: Timing): string {
  if (frequency === 'hourly') return `0 ${minute} * * * ? *`;
  if (frequency === 'daily') return `0 ${minute} ${hour} * * ? *`;
  if (frequency === 'weekly') return `0 ${minute} ${hour} ? * ${SHORT[weekday - 1]} *`;
  return `0 ${minute} ${hour} ${day} * ? *`;
}

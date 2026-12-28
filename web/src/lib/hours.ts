/**
 * Open, closed, and how long until it changes - computed from the business's own hours.
 *
 * The clock is the business's, not the phone's: a customer reading the page from another timezone
 * still sees the shop's opening time. The status is computed once from a single `now`, so the clock
 * and the countdown can never disagree, and nothing is rendered until the hours are known - a page
 * that guesses "open" and then corrects itself is worse than one that says nothing for a moment.
 */
export interface DayHours {
  day: number;
  open: string;
  close: string;
  closed?: boolean;
}

export interface ShopStatus {
  open: boolean;
  word: 'OPEN' | 'CLOSED';
  /** "11:22:38 PM" in the shop's timezone. */
  clock: string;
  /** "Opens tomorrow at 7:00 AM", or "Closes today at 11:00 PM". */
  next: string;
  /** "7 h 37 m" until that happens, or empty when it is unknown. */
  remaining: string;
  /** The clock time of the next change: "6:00 AM". */
  nextAt: string;
  /** Which day that is, in words: "today", "tomorrow" or a weekday. */
  nextWhen: string;
  /** 0-1 through today's open window; 0 when shut. */
  progress: number;
  todayOpen: string;
  todayClose: string;
}

const MINUTES_IN_DAY = 24 * 60;

function toMinutes(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

function label(minutes: number): string {
  const m = ((minutes % MINUTES_IN_DAY) + MINUTES_IN_DAY) % MINUTES_IN_DAY;
  const h24 = Math.floor(m / 60);
  const period = h24 < 12 ? 'AM' : 'PM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m % 60).padStart(2, '0')} ${period}`;
}

function untilText(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 1) return 'under a minute';
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} m`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} m`;
}

/** The shop's local day and time, whatever the phone's own timezone is. */
function localNow(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const dayIndex = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  const hour = Number(get('hour')) % 24;
  const minute = Number(get('minute'));
  const second = Number(get('second'));
  return { dayIndex, minutes: hour * 60 + minute + second / 60, hour, minute, second };
}

function clockText(hour: number, minute: number, second: number): string {
  const period = hour < 12 ? 'AM' : 'PM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')} ${period}`;
}

const DAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Null when there are no hours to read. The page then says nothing at all about being open, which is
 * the only honest answer: guessing would send a customer to a shut shop.
 */
export function statusAt(
  hours: DayHours[] | null | undefined,
  now: Date,
  timeZone = 'Asia/Kolkata',
): ShopStatus | null {
  if (!hours || hours.length === 0) return null;
  const { dayIndex, minutes, hour, minute, second } = localNow(now, timeZone);
  const clock = clockText(hour, minute, second);
  const today = hours.find((h) => h.day === dayIndex) ?? null;
  const openMinutes = today && !today.closed ? toMinutes(today.open) : null;
  const closeMinutes = today && !today.closed ? toMinutes(today.close) : null;
  const todayOpen = openMinutes === null ? '' : label(openMinutes);
  const todayClose = closeMinutes === null ? '' : label(closeMinutes);

  // A window that ends after midnight (18:00 - 01:00) is still open at 00:30.
  if (openMinutes !== null && closeMinutes !== null) {
    const overnight = closeMinutes <= openMinutes;
    const isOpen = overnight
      ? minutes >= openMinutes || minutes < closeMinutes
      : minutes >= openMinutes && minutes < closeMinutes;
    if (isOpen) {
      const span = overnight ? MINUTES_IN_DAY - openMinutes + closeMinutes : closeMinutes - openMinutes;
      const elapsed = overnight
        ? (minutes >= openMinutes ? minutes - openMinutes : MINUTES_IN_DAY - openMinutes + minutes)
        : minutes - openMinutes;
      const remaining = overnight && minutes >= openMinutes
        ? MINUTES_IN_DAY - minutes + closeMinutes
        : closeMinutes - minutes;
      return {
        open: true,
        word: 'OPEN',
        clock,
        next: `Closes ${minutes < closeMinutes || overnight ? 'today' : 'tomorrow'} at ${label(closeMinutes)}`,
        nextAt: label(closeMinutes),
        nextWhen: minutes < closeMinutes || overnight ? 'today' : 'tomorrow',
        remaining: untilText(remaining),
        progress: span > 0 ? Math.min(1, Math.max(0, elapsed / span)) : 0,
        todayOpen,
        todayClose,
      };
    }
  }

  // Shut. The next opening may be later today, or on a later day if today is closed or already done.
  if (openMinutes !== null && minutes < openMinutes) {
    return {
      open: false,
      word: 'CLOSED',
      clock,
      next: `Opens today at ${todayOpen}`,
      nextAt: label(openMinutes),
      nextWhen: 'today',
      remaining: untilText(openMinutes - minutes),
      progress: 0,
      todayOpen,
      todayClose,
    };
  }
  for (let ahead = 1; ahead <= 7; ahead++) {
    const day = hours.find((h) => h.day === (dayIndex + ahead) % 7);
    if (!day || day.closed) continue;
    const opens = toMinutes(day.open);
    const remaining = ahead * MINUTES_IN_DAY - minutes + opens;
    return {
      open: false,
      word: 'CLOSED',
      clock,
      next: `Opens ${ahead === 1 ? 'tomorrow' : DAY_NAME[day.day]} at ${label(opens)}`,
      nextAt: label(opens),
      nextWhen: ahead === 1 ? 'tomorrow' : DAY_NAME[day.day],
      remaining: untilText(remaining),
      progress: 0,
      todayOpen,
      todayClose,
    };
  }
  return {
    open: false, word: 'CLOSED', clock, next: 'Hours are not listed', remaining: '',
    nextAt: '', nextWhen: '', progress: 0, todayOpen, todayClose,
  };
}

export interface HoursGroup {
  /** "Monday", or "Monday to Sunday" when the days are consecutive and identical. */
  label: string;
  /** "12:00 – 23:30", or "Closed". */
  text: string;
  /** Whether today falls inside this group. */
  today: boolean;
}

/**
 * A week where nothing changes is one line, not seven. Consecutive days that open and close at the
 * same time collapse into a single row, so a normal shop reads "Monday to Sunday 12:00 – 23:30" and
 * only a genuine exception (a closed Sunday, a shorter Saturday) gets a row of its own.
 */
export function groupHours(
  hours: DayHours[] | null | undefined,
  order: number[],
  dayNames: string[],
  today: number,
): HoursGroup[] {
  if (!hours || hours.length === 0) return [];
  const byDay = new Map<number, DayHours>();
  for (const h of hours ?? []) byDay.set(h.day, h);
  const rows: { days: number[]; text: string }[] = [];
  for (const day of order) {
    const h = byDay.get(day);
    const text = !h || h.closed ? 'Closed' : `${h.open} – ${h.close}`;
    const last = rows[rows.length - 1];
    if (last && last.text === text) last.days.push(day);
    else rows.push({ days: [day], text });
  }
  return rows.map((row) => {
    const first = row.days[0];
    const final = row.days[row.days.length - 1];
    return {
      label: row.days.length === 1 ? dayNames[first] : `${dayNames[first]} to ${dayNames[final]}`,
      text: row.text,
      today: row.days.includes(today),
    };
  });
}

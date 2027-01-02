// The daily time limit. Pure rules: no DOM, no clock of its own, so they can be tested.
//
// A limit record is { minutes, chosen, day, used, extra }:
//   minutes  the daily limit, or 0 for no limit
//   chosen   true once a parent has picked the limit; until then the default applies, so a
//            change to the default reaches devices that never picked one
//   day      the day `used` and `extra` belong to, as 'YYYY-MM-DD' in the device's own time
//   used     seconds the game was open and in use that day
//   extra    seconds of extra time a parent has added that day
// Rounds, score screens and time spent using the menus all count. The limit is kept on this device
// only; the game has no accounts, so two devices each keep their own count.

export const LIMIT_CHOICES = [0, 10, 15, 20, 30, 45]; // minutes; 0 means no limit
export const DEFAULT_MINUTES = 15;
export const EXTRA_MINUTES = 10; // what the "more time today" button adds

// The day a Date falls on, in the device's own time zone, so a new day starts at midnight there.
export function dayKey(date) {
  const two = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

const seconds = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

// Turns whatever was saved (or nothing) into a good record for `today`. A new day starts at zero.
export function cleanLimit(saved, today) {
  const s = saved && typeof saved === 'object' ? saved : {};
  const chosen = s.chosen === true && LIMIT_CHOICES.includes(s.minutes);
  const minutes = chosen ? s.minutes : DEFAULT_MINUTES;
  if (s.day !== today) return { minutes, chosen, day: today, used: 0, extra: 0 };
  return { minutes, chosen, day: today, used: seconds(s.used), extra: seconds(s.extra) };
}

// Seconds of play left today, or Infinity when there is no limit.
export function secondsLeft(limit) {
  if (!limit.minutes) return Infinity;
  return Math.max(0, limit.minutes * 60 + limit.extra - limit.used);
}

export const isOver = (limit) => secondsLeft(limit) <= 0;

// Counts `dt` seconds of play. One call never adds more than a second, so a paused or
// sleeping device does not use up the day in one jump.
export function addPlay(limit, dt) {
  limit.used += Math.min(1, seconds(dt));
}

export function setMinutes(limit, minutes) {
  if (LIMIT_CHOICES.includes(minutes)) { limit.minutes = minutes; limit.chosen = true; }
}

// A parent adds more time for today. It is measured from now: if the limit ran out a while
// ago, the player still gets the whole extra time.
export function addExtra(limit) {
  if (!limit.minutes) return;
  const over = Math.max(0, limit.used - (limit.minutes * 60 + limit.extra));
  limit.extra += over + EXTRA_MINUTES * 60;
}

// Whole minutes played today, for showing to a parent.
export const minutesUsed = (limit) => Math.floor(limit.used / 60);

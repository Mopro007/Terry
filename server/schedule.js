/** Clock times in the user's time zone, without a date library. */

function parts(date, timeZone) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  })
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, Number(x.value)]))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
}

/** The last moment, at or before now, when the weekly run was due. */
export function lastDue({ runDay, runTime, timezone }, now = new Date()) {
  const seconds = Math.floor(now.getTime() / 1000) * 1000
  const offset = parts(new Date(seconds), timezone) - seconds
  const local = new Date(seconds + offset)
  const [hour, minute] = runTime.split(':').map(Number)
  const due = new Date(local)
  due.setUTCHours(hour, minute, 0, 0)
  due.setUTCDate(due.getUTCDate() - ((local.getUTCDay() - runDay + 7) % 7))
  if (due > local) due.setUTCDate(due.getUTCDate() - 7)
  const guess = due.getTime() - offset
  // The clock may have changed since then (summer time).
  return new Date(due.getTime() - (parts(new Date(guess), timezone) - guess))
}

/** The free server sleeps between 01:00 and 07:00, so a run at that time would start late. */
export const validRunTime = (time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time) && (time >= '07:00' || time <= '01:00')

import { config } from './config.js';
import { findFreeSlot } from './freeSlotFinder.js';
import { isMultiDayEvent } from './classify.js';

const QUARTER_MS = 15 * 60000;
const NOON = 12;

function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function isWeekend(date) {
  return date.getDay() === 0 || date.getDay() === 6;
}

function sameDay(a, b) {
  return a.toDateString() === b.toDateString();
}

/** Uren (begin, eind) waarbinnen gezocht wordt: de hele werkdag, of alleen de ochtend / middag. */
function windowHours(part) {
  if (part === 'morning') return [config.freeSlotWindowStartHour, NOON];
  if (part === 'afternoon') return [NOON, config.freeSlotWindowEndHour];
  return [config.freeSlotWindowStartHour, config.freeSlotWindowEndHour];
}

/**
 * Zoekt het eerste vrije moment van `durationMinutes` voor een nieuwe
 * afspraak, zodat je bij bv. "call Lars" niet zelf een tijd hoeft te kiezen.
 *
 * - Zonder `day`: vandaag vanaf het eerstvolgende kwartier, anders de volgende
 *   werkdag. Met `day` (bv. na "morgen"): vanaf die dag.
 * - `part` 'morning' (08–12) of 'afternoon' (12–18) beperkt het zoeken tot dat
 *   deel van de dag; zonder `part` geldt het hele werkvenster.
 * - Weekenddagen worden overgeslagen, behalve als je die dag zelf noemt.
 * - Elke afspraak in `events` (alle zichtbare agenda's, geen hele-dag-items)
 *   telt als bezet: automatisch inplannen zet nooit iets tijdens een andere
 *   afspraak — dubbel inplannen doe je alleen zelf, bewust.
 *
 * Geeft de starttijd (Date) terug, of null als er binnen
 * `freeSlotMaxDaysAhead` werkdagen niets vrij is.
 */
export function suggestSlot({ events, durationMinutes, day = null, part = null, now = new Date() }) {
  const durationMs = durationMinutes * 60000;
  const [startHour, endHour] = windowHours(part);
  const firstDay = startOfDay(day || now);
  const earliestToday = new Date(Math.ceil((now.getTime() + 60000) / QUARTER_MS) * QUARTER_MS);

  let checkedDays = 0;
  for (let i = 0; checkedDays < config.freeSlotMaxDaysAhead && i < config.freeSlotMaxDaysAhead * 3; i += 1) {
    const current = addDays(firstDay, i);
    const isNamedDay = Boolean(day) && i === 0;
    if (isWeekend(current) && !isNamedDay) continue;
    checkedDays += 1;

    const windowStart = new Date(current);
    windowStart.setHours(startHour, 0, 0, 0);
    const windowEnd = new Date(current);
    windowEnd.setHours(endHour, 0, 0, 0);
    const from = sameDay(current, now) && earliestToday > windowStart ? earliestToday : windowStart;
    if (from >= windowEnd) continue;

    const dayStart = startOfDay(current);
    const dayEnd = addDays(dayStart, 1);
    const busy = events
      .filter((event) => !event.isAllDay && !isMultiDayEvent(event))
      .map((event) => ({ start: new Date(event.start), end: new Date(event.end) }))
      .filter((interval) => interval.start < dayEnd && interval.end > dayStart);

    const slot = findFreeSlot(busy, from, windowEnd, durationMs);
    if (slot) return slot;
  }
  return null;
}

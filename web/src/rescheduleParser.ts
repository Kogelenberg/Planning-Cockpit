/**
 * Herkent een verzet-instructie in vrije tekst (de notitie), zodat je niet per se
 * de knoppen hoeft te gebruiken — typ je "30 minuten vertraagd" of "over 2 uur
 * terugbellen", dan verzet de cockpit de afspraak automatisch mee.
 *
 * Dit is bewust een kleine, voorspelbare regex-matcher en geen echte taalherkenning:
 * hij mist soms een ongebruikelijke formulering, maar geeft dan simpelweg niets terug
 * (de knoppen in het detailpaneel blijven altijd werken als achtervang).
 */

export interface ParsedReschedule {
  /** Absolute doeltijd (ISO), al berekend t.o.v. het juiste ankerpunt. */
  targetStart: Date;
  reason: string;
}

const UNIT_MINUTES: Record<string, number> = {
  min: 1,
  minuut: 1,
  minuten: 1,
  uur: 60,
  uren: 60,
  u: 60,
  dag: 1440,
  dagen: 1440,
  week: 10080,
  weken: 10080,
};

const UNIT_PATTERN = 'min(?:uut|uten)?|uur|uren|u\\b|dag(?:en)?|we(?:e)?k(?:en)?';

function unitToMinutes(rawUnit: string): number {
  const key = rawUnit.toLowerCase().replace(/\.$/, '');
  return UNIT_MINUTES[key] ?? UNIT_MINUTES[key.replace(/^u$/, 'uur')] ?? 60;
}

const WORD_NUMBERS: Record<string, number> = {
  een: 1,
  twee: 2,
  drie: 3,
  vier: 4,
  vijf: 5,
  zes: 6,
  zeven: 7,
  acht: 8,
  negen: 9,
  tien: 10,
  elf: 11,
  twaalf: 12,
};

/**
 * Zet veelgebruikte Nederlandse getal-woorden en tijdsuitdrukkingen om naar
 * cijfers, zodat "over een uur" of "een kwartier vertraagd" hetzelfde werken
 * als "over 1 uur" / "15 minuten vertraagd".
 */
function normalizeDutchNumbers(text: string): string {
  let result = text
    .replace(/\banderhalf\s?uur\b/gi, '90 minuten')
    .replace(/\b(?:een\s+)?half\s?uur\b/gi, '30 minuten')
    .replace(/\b(?:een\s+)?kwartier\b/gi, '15 minuten');

  result = result.replace(/\b(een|twee|drie|vier|vijf|zes|zeven|acht|negen|tien|elf|twaalf)\b/gi, (match) => {
    const n = WORD_NUMBERS[match.toLowerCase()];
    return n ? String(n) : match;
  });

  return result;
}

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Zelfde kloktijd, `days` kalenderdagen later (klopt ook rond zomer-/wintertijd). */
function shiftDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

/** Rondt af op 5 minuten, zodat "over 2 uur" geen 16:37:22 wordt. */
function roundTo5(date: Date): Date {
  const step = 5 * 60000;
  return new Date(Math.round(date.getTime() / step) * step);
}

/**
 * Welke dag de notitie noemt: "morgen" en "overmorgen" gerekend vanaf vandaag,
 * "de dag erna" en "volgende week" vanaf de geplande dag (maar nooit eerder dan
 * morgen). Geeft het begin van die dag, of null.
 */
function dayFromWords(t: string, currentStart: Date, now: Date): { day: Date; label: string } | null {
  const today = startOfDay(now);
  const eventDay = startOfDay(currentStart);
  const anchor = eventDay < today ? today : eventDay;
  if (/\bovermorgen\b/.test(t)) return { day: shiftDays(today, 2), label: 'overmorgen' };
  if (/\bmorgen\b/.test(t)) return { day: shiftDays(today, 1), label: 'morgen' };
  if (/\bvolgende\s+week\b/.test(t)) return { day: shiftDays(anchor, 7), label: 'volgende week' };
  if (/\b(?:de\s+)?dag\s+(?:erna|erop)\b|\bvolgende\s+dag\b/.test(t)) {
    const next = shiftDays(anchor, 1);
    return { day: next, label: 'de dag erna' };
  }
  return null;
}

/** "om 15:00", "naar 9.30", "om 15 uur", "om 3" (1 tot en met 6 = middag). */
function clockFromText(t: string): { hours: number; minutes: number } | null {
  let m = t.match(/\b(?:om|naar)\s+(\d{1,2})[:.](\d{2})\b/);
  if (m) {
    const hours = Number(m[1]);
    const minutes = Number(m[2]);
    return hours < 24 && minutes < 60 ? { hours, minutes } : null;
  }
  m = t.match(/\b(?:om|naar)\s+(\d{1,2})(?:\s*uur)?\b(?![:.]\d)/);
  if (m) {
    let hours = Number(m[1]);
    if (hours >= 1 && hours <= 6) hours += 12;
    return hours < 24 ? { hours, minutes: 0 } : null;
  }
  return null;
}

export function parseRescheduleInstruction(
  text: string,
  currentStart: Date,
  now: Date
): ParsedReschedule | null {
  const t = normalizeDutchNumbers(text).toLowerCase();
  const pad = (n: number) => String(n).padStart(2, '0');

  const clock = clockFromText(t);
  const dayWord = dayFromWords(t, currentStart, now);

  // 1. Een kloktijd, eventueel met een dag erbij: "morgen om 9:30", "om 15:00".
  //    Zonder dag: op de geplande dag (of vandaag, als die al voorbij is).
  if (clock) {
    const base = dayWord
      ? dayWord.day
      : startOfDay(currentStart) < startOfDay(now)
        ? startOfDay(now)
        : startOfDay(currentStart);
    const target = new Date(base);
    target.setHours(clock.hours, clock.minutes, 0, 0);
    const time = `${pad(clock.hours)}:${pad(clock.minutes)}`;
    return {
      targetStart: target,
      reason: dayWord ? `Verzet naar ${dayWord.label} ${time} (uit notitie)` : `Verzet naar ${time} (uit notitie)`,
    };
  }

  // 2. Vertraagd/uitgesteld t.o.v. de huidige geplande tijd: "30 minuten vertraagd",
  //    "vertraagd met 2 uur", "1 dag uitgesteld"
  const delayMatch =
    t.match(new RegExp(`\\b(\\d+)\\s*(${UNIT_PATTERN})\\s+(vertraagd|later|uitgesteld)\\b`)) ||
    t.match(new RegExp(`\\b(?:vertraagd|uitgesteld)\\s+met\\s+(\\d+)\\s*(${UNIT_PATTERN})\\b`));
  if (delayMatch) {
    const amount = Number(delayMatch[1]);
    const perUnit = unitToMinutes(delayMatch[2]);
    const target =
      perUnit >= 1440
        ? shiftDays(currentStart, (amount * perUnit) / 1440)
        : new Date(currentStart.getTime() + amount * perUnit * 60000);
    return { targetStart: target, reason: `${amount} ${delayMatch[2]} later gezet (uit notitie)` };
  }

  // 3. Relatief t.o.v. nu: "over 2 uur", "over 3 dagen"
  const nowMatch = t.match(new RegExp(`\\bover\\s+(\\d+)\\s*(${UNIT_PATTERN})\\b`));
  if (nowMatch) {
    const amount = Number(nowMatch[1]);
    const perUnit = unitToMinutes(nowMatch[2]);
    const target =
      perUnit >= 1440
        ? shiftDays(currentStart < now ? now : currentStart, (amount * perUnit) / 1440)
        : new Date(now.getTime() + amount * perUnit * 60000);
    return { targetStart: roundTo5(target), reason: `Verzet: over ${amount} ${nowMatch[2]} (uit notitie)` };
  }

  // 4. Alleen een dag: zelfde kloktijd op die dag.
  if (dayWord) {
    const target = new Date(dayWord.day);
    target.setHours(currentStart.getHours(), currentStart.getMinutes(), 0, 0);
    return { targetStart: target, reason: `Verzet naar ${dayWord.label} (uit notitie)` };
  }

  return null;
}

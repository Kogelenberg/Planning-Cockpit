import { useEffect, useRef, useState } from 'react';
import { createEvent, fetchNewEventHint } from '../api';
import { parseNewEventInput } from '../createEventParser';
import { addDays, dateAtMinutes, formatDuration, formatMinutes, minutesOfDay, startOfDay } from '../eventUtils';
import { DatePicker } from './DatePicker';
import { TimeRangeSlider } from './TimeRangeSlider';

const STEP = 5;
const END_OF_DAY = 24 * 60;

type Part = 'morning' | 'afternoon';

const dayFormatter = new Intl.DateTimeFormat('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });

function roundTo5(minutes: number): number {
  return Math.round(minutes / STEP) * STEP;
}

function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Eerstvolgend kwartier vanaf nu; na 22:00 morgenochtend 09:00. */
function initialSlot(now: Date): { day: Date; startMin: number } {
  const rounded = Math.ceil((minutesOfDay(now) + 1) / 15) * 15;
  if (rounded > 22 * 60) return { day: addDays(startOfDay(now), 1), startMin: 9 * 60 };
  return { day: startOfDay(now), startMin: Math.max(rounded, 7 * 60) };
}

interface InterpretedText {
  title: string;
  hasTime: boolean;
  day?: Date;
  startMin?: number;
  part?: Part;
}

const TOMORROW = /\bmorgen\b/i;
const TODAY = /\bvandaag\b/i;
const MORNING_WORDS = /(?:'s\s*)?\b(?:ochtends?|voormiddag|morgens)\b/i;
const AFTERNOON_WORDS = /(?:'s\s*)?\b(?:middags?|namiddag)\b/i;

/**
 * Leest de getypte tekst:
 * - "call met Lars om 17:00" geeft titel + dag + tijd (die dan in de kalender
 *   en op de tijdbalk verschijnen);
 * - zonder tijd kunnen "vandaag"/"morgen" de dag bepalen en "ochtend"/"middag"
 *   het deel van de dag — bij een call zoekt de cockpit dan zelf het eerste
 *   vrije moment binnen die wensen;
 * - de rest is de titel.
 */
function interpretText(raw: string, now: Date): InterpretedText {
  const parsed = parseNewEventInput(raw, now);
  if (parsed) {
    return {
      title: parsed.title,
      hasTime: true,
      day: startOfDay(parsed.targetStart),
      startMin: Math.min(roundTo5(minutesOfDay(parsed.targetStart)), END_OF_DAY - STEP),
    };
  }

  let rest = raw;
  let day: Date | undefined;
  let part: Part | undefined;
  if (TOMORROW.test(rest)) {
    day = addDays(startOfDay(now), 1);
    rest = rest.replace(TOMORROW, ' ');
  } else if (TODAY.test(rest)) {
    day = startOfDay(now);
    rest = rest.replace(TODAY, ' ');
  }
  if (MORNING_WORDS.test(rest)) {
    part = 'morning';
    rest = rest.replace(MORNING_WORDS, ' ');
  } else if (AFTERNOON_WORDS.test(rest)) {
    part = 'afternoon';
    rest = rest.replace(AFTERNOON_WORDS, ' ');
  }
  return { title: rest.replace(/\s+/g, ' ').trim(), hasTime: false, day, part };
}

export function AddEventModal({ now, onClose }: { now: Date; onClose: () => void }) {
  const [initial] = useState(() => initialSlot(now));
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [wishes, setWishes] = useState<{ day?: Date; part?: Part; hasTime: boolean }>({ hasTime: false });
  const [day, setDay] = useState(initial.day);
  const [startMin, setStartMin] = useState(initial.startMin);
  const [endMin, setEndMin] = useState(initial.startMin + 60);
  const [defaultDuration, setDefaultDuration] = useState(60);
  const [slotTouched, setSlotTouched] = useState(false);
  const [durationTouched, setDurationTouched] = useState(false);
  const [autoPlanned, setAutoPlanned] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [submitRequested, setSubmitRequested] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // De effecten hieronder draaien met een korte vertraging; die lezen de
  // actuele waarden hier uit i.p.v. uit een verouderde closure.
  const latest = useRef({ startMin, endMin, slotTouched, durationTouched });
  latest.current = { startMin, endMin, slotTouched, durationTouched };

  const wishedDayKey = wishes.day ? dayKey(wishes.day) : '';

  // Vraagt de server (zodra je even stopt met typen) om de standaardduur voor
  // deze titel en — bij een call zonder opgegeven tijd — het eerste vrije
  // moment. Zo hoef je bij "call Lars" zelf geen tijd te kiezen: er wordt
  // meteen een kwartier gereserveerd, en je kunt het nog aanpassen. Heb je al
  // zelf een dag of tijd aangeklikt, dan blijft dat staan.
  useEffect(() => {
    if (!title) {
      setIsResolving(false);
      setAutoPlanned(false);
      return;
    }
    let cancelled = false;
    setIsResolving(true);
    const timer = window.setTimeout(async () => {
      const hint = await fetchNewEventHint({ title, day: wishedDayKey || undefined, part: wishes.part });
      if (cancelled) return;
      setIsResolving(false);
      if (!hint) return;
      setDefaultDuration(hint.durationMinutes);
      const current = latest.current;
      const duration = current.durationTouched ? current.endMin - current.startMin : hint.durationMinutes;
      if (hint.isCall && hint.start && !wishes.hasTime && !current.slotTouched) {
        const slot = new Date(hint.start);
        const slotStart = minutesOfDay(slot);
        setDay(startOfDay(slot));
        setStartMin(slotStart);
        setEndMin(Math.min(END_OF_DAY, slotStart + duration));
        setAutoPlanned(true);
      } else {
        setAutoPlanned(false);
        if (!current.durationTouched) setEndMin(Math.min(END_OF_DAY, current.startMin + hint.durationMinutes));
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [title, wishedDayKey, wishes.part, wishes.hasTime, slotTouched]);

  function handleTextChange(value: string) {
    setText(value);
    setMessage(null);
    const interpreted = interpretText(value, now);
    setTitle(interpreted.title);
    setWishes({ day: interpreted.day, part: interpreted.part, hasTime: interpreted.hasTime });
    if (interpreted.day) setDay(interpreted.day);
    if (interpreted.startMin !== undefined) {
      const duration = durationTouched ? endMin - startMin : defaultDuration;
      setStartMin(interpreted.startMin);
      setEndMin(Math.min(END_OF_DAY, interpreted.startMin + duration));
    }
  }

  function handleDayChange(next: Date) {
    setDay(next);
    setSlotTouched(true);
    setAutoPlanned(false);
    setMessage(null);
  }

  function handleRangeChange(nextStart: number, nextEnd: number) {
    if (nextEnd - nextStart !== endMin - startMin) setDurationTouched(true);
    setStartMin(nextStart);
    setEndMin(nextEnd);
    setSlotTouched(true);
    setAutoPlanned(false);
    setMessage(null);
  }

  const start = dateAtMinutes(day, startMin);
  const canSubmit = title.length > 0 && !isSaving && !isResolving;

  async function submit() {
    if (!title) {
      setMessage('Vul eerst een titel in.');
      return;
    }
    if (start.getTime() < now.getTime() - 60000) {
      setMessage('Deze tijd ligt al in het verleden — kies een tijd vanaf nu.');
      return;
    }
    setIsSaving(true);
    setMessage(null);
    const result = await createEvent({
      title,
      targetStart: start.toISOString(),
      durationMinutes: endMin - startMin,
    });
    setIsSaving(false);
    if (result.ok) {
      onClose();
    } else {
      setMessage(result.error || 'Aanmaken in Fantastical is mislukt.');
    }
  }

  // Enter terwijl de cockpit nog een tijd zoekt: wacht even en voeg dan toe,
  // zodat je nooit per ongeluk op een nog niet gekozen tijd belandt.
  useEffect(() => {
    if (submitRequested && !isResolving) {
      setSubmitRequested(false);
      submit();
    }
  }, [submitRequested, isResolving]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (isResolving) setSubmitRequested(true);
      else submit();
    }
  }

  return (
    <div className="detail-overlay" onClick={onClose}>
      <aside className="detail-panel" onClick={(e) => e.stopPropagation()}>
        <button className="detail-close" onClick={onClose} aria-label="Sluiten">
          ✕
        </button>
        <h2 className="detail-title">Afspraak toevoegen</h2>
        <p className="detail-hint">
          Typ alleen "call Lars" en er wordt vanzelf het eerstvolgende vrije kwartier voor gereserveerd. Wil je
          liever in de ochtend of middag, typ dan "call Lars middag" of "call Lars morgen ochtend". Of typ zelf een
          tijd ("call Lars om 17:00"). Daarna kun je dag en tijd altijd nog aanklikken.
        </p>
        <div className="detail-section" style={{ borderTop: 'none', paddingTop: 0 }}>
          <input
            autoFocus
            className="add-event-input"
            placeholder="call Lars"
            value={text}
            onChange={(e) => handleTextChange(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isSaving}
          />
          {autoPlanned && !slotTouched && (
            <p className="detail-auto-message">
              Automatisch ingepland op het eerste vrije moment — pas het hieronder aan als je dat wilt.
            </p>
          )}
        </div>

        <div className="detail-section">
          <span className="detail-label">Dag</span>
          <DatePicker value={day} minDate={startOfDay(now)} onChange={handleDayChange} disabled={isSaving} />
        </div>

        <div className="detail-section">
          <span className="detail-label">Van – tot</span>
          <TimeRangeSlider startMin={startMin} endMin={endMin} onChange={handleRangeChange} disabled={isSaving} />
        </div>

        <div className="detail-section">
          {title && (
            <p className="detail-hint add-event-summary">
              "{title}" · {dayFormatter.format(day)}, {formatMinutes(startMin)} ({formatDuration(endMin - startMin)})
            </p>
          )}
          <button className="note-apply-button" onClick={submit} disabled={!canSubmit}>
            {isSaving ? 'Bezig met toevoegen...' : isResolving ? 'Tijd zoeken...' : 'Toevoegen'}
          </button>
          {message && <p className="detail-auto-message">{message}</p>}
        </div>
      </aside>
    </div>
  );
}

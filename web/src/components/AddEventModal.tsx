import { useEffect, useRef, useState } from 'react';
import { createEvent, fetchNewEventHint } from '../api';
import { matchDay, parseNewEventInput } from '../createEventParser';
import { useOverlayClose } from './useOverlayClose';
import { addDays, dateAtMinutes, formatDuration, formatMinutes, minutesOfDay, startOfDay } from '../eventUtils';
import { DatePicker } from './DatePicker';
import { StartTimeInput } from './StartTimeInput';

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
  const dayMatch = matchDay(rest, now);
  if (dayMatch) {
    day = dayMatch.day;
    part = dayMatch.part;
    rest = rest.replace(dayMatch.full, ' ');
  } else if (TODAY.test(rest)) {
    day = startOfDay(now);
    rest = rest.replace(TODAY, ' ');
  }
  if (part) {
    // al bepaald door bv. "morgenochtend"
  } else if (MORNING_WORDS.test(rest)) {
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
  // De duur komt altijd automatisch van de titel (bellen = kwartier, enz.);
  // je typt alleen een begintijd.
  const [duration, setDuration] = useState(60);
  const [slotTouched, setSlotTouched] = useState(false);
  const [autoPlanned, setAutoPlanned] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [submitRequested, setSubmitRequested] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // De effecten hieronder draaien met een korte vertraging; die lezen de
  // actuele waarden hier uit i.p.v. uit een verouderde closure.
  const latest = useRef({ slotTouched });
  latest.current = { slotTouched };
  const lastTyped = useRef('|');
  const overlay = useOverlayClose(onClose);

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
      setDuration(hint.durationMinutes);
      if (hint.isCall && hint.start && !wishes.hasTime && !latest.current.slotTouched) {
        const slot = new Date(hint.start);
        setDay(startOfDay(slot));
        setStartMin(minutesOfDay(slot));
        setAutoPlanned(true);
      } else {
        setAutoPlanned(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [title, wishedDayKey, wishes.part, wishes.hasTime]);

  function handleTextChange(value: string) {
    setText(value);
    setMessage(null);
    const interpreted = interpretText(value, now);
    setTitle(interpreted.title);
    setWishes({ day: interpreted.day, part: interpreted.part, hasTime: interpreted.hasTime });
    // Een zelf gekozen dag/tijd blijft staan als je alleen de titel bijwerkt;
    // alleen een (nieuw) getypte dag of tijd overschrijft die.
    const typedDay = interpreted.day ? dayKey(interpreted.day) : '';
    const typedKey = `${typedDay}|${interpreted.startMin ?? ''}`;
    if (!slotTouched || typedKey !== lastTyped.current) {
      if (interpreted.day) setDay(interpreted.day);
      if (interpreted.startMin !== undefined) setStartMin(interpreted.startMin);
      if (typedKey !== lastTyped.current && (interpreted.day || interpreted.startMin !== undefined)) setSlotTouched(false);
    }
    lastTyped.current = typedKey;
  }

  function handleDayChange(next: Date) {
    setDay(next);
    setSlotTouched(true);
    setAutoPlanned(false);
    setMessage(null);
  }

  function handleStartChange(next: number) {
    setStartMin(next);
    setSlotTouched(true);
    setAutoPlanned(false);
    setMessage(null);
  }

  const start = dateAtMinutes(day, startMin);
  const endMin = Math.min(END_OF_DAY, startMin + duration);
  const canSubmit = title.length > 0 && !isSaving && !isResolving;

  async function submit() {
    if (!title) {
      setMessage('Vul eerst een titel in.');
      return;
    }
    if (start.getTime() < now.getTime() - 60000) {
      setMessage('Deze tijd is al voorbij — kies een latere tijd of een andere dag.');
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
    <div className="detail-overlay" {...overlay}>
      <aside className="detail-panel" role="dialog" aria-modal="true" aria-label="Afspraak toevoegen">
        <button className="detail-close" onClick={onClose} aria-label="Sluiten">
          ✕
        </button>
        <h2 className="detail-title">Afspraak toevoegen</h2>
        <p className="detail-hint">
          Typ alleen "call Lars" en er wordt vanzelf het eerstvolgende vrije kwartier voor gereserveerd. Wil je
          liever in de ochtend of middag, typ dan "call Lars middag" of "call Lars morgen ochtend". Of typ zelf een
          tijd ("call Lars om 17:00" of "call Lars morgen om 10"). Dag en tijd kun je hieronder nog aanpassen.
        </p>
        <div className="detail-section detail-section-first">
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
          <label className="detail-label" htmlFor="add-event-start">
            Begintijd
          </label>
          <StartTimeInput
            id="add-event-start"
            value={startMin}
            onChange={handleStartChange}
            onEnter={() => (isResolving ? setSubmitRequested(true) : submit())}
            onInvalidEnter={() => setMessage('Dat is geen geldige tijd — typ bijvoorbeeld 14:30.')}
            disabled={isSaving}
          />
          <p className="detail-hint">
            Typ de tijd, bijvoorbeeld 14:30, en druk op Enter. De duur ({formatDuration(duration)}) volgt vanzelf.
          </p>
          {message && <p className="detail-auto-message detail-error-message">{message}</p>}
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
        </div>
      </aside>
    </div>
  );
}

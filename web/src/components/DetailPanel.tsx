import { useEffect, useRef, useState } from 'react';
import type { CalendarEvent } from '../types';
import { saveNote, rescheduleEvent, clearReschedule } from '../api';
import { formatTime } from '../dateUtils';
import { addDays, dateAtMinutes, displayTitle, formatMinutes, isDone, minutesOfDay, startOfDay } from '../eventUtils';
import { parseRescheduleInstruction } from '../rescheduleParser';
import { TypeBadge } from './TypeBadge';
import { DatePicker } from './DatePicker';
import { StartTimeInput } from './StartTimeInput';
import { DoneCheck } from './DoneCheck';
import { useOverlayClose } from './useOverlayClose';

const dayTimeFormatter = new Intl.DateTimeFormat('nl-NL', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});

const shortDayFormatter = new Intl.DateTimeFormat('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' });
const pickedDayFormatter = new Intl.DateTimeFormat('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });

function formatDurationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  return `${minutes / 60} uur`;
}

function isToday(date: Date, now: Date): boolean {
  return date.toDateString() === now.toDateString();
}

// Schuift de afspraak op t.o.v. zijn eigen (huidige) geplande tijd — dus
// "+1 uur" betekent altijd "1 uur later dan nu gepland staat", ongeacht op
// welk moment je op de knop drukt.
const PRESETS: { label: string; deltaMinutes: number }[] = [
  { label: '30 min', deltaMinutes: 30 },
  { label: '1 uur', deltaMinutes: 60 },
  { label: '2 uur', deltaMinutes: 120 },
  { label: '3 uur', deltaMinutes: 180 },
  { label: '4 uur', deltaMinutes: 240 },
  { label: '5 uur', deltaMinutes: 300 },
];

// Zelfde kloktijd, een of twee dagen later — één klik, zonder tekst te typen.
const DAY_PRESETS: { label: string; days: number }[] = [
  { label: 'Morgen', days: 1 },
  { label: 'Overmorgen', days: 2 },
];

interface PickedSlot {
  day: Date;
  startMin: number;
}

/** Start op de eigen dag en tijd van de afspraak; ligt die dag al achter ons, dan op vandaag. */
function slotFromEvent(event: CalendarEvent, now: Date): PickedSlot {
  const start = new Date(event.start);
  const day = startOfDay(start) < startOfDay(now) ? startOfDay(now) : startOfDay(start);
  return { day, startMin: minutesOfDay(start) };
}

/** "di 8 dec 03:00 – wo 9 dec 04:00" voor een afspraak over meerdere dagen. */
function formatSpan(event: CalendarEvent): string {
  const start = new Date(event.start);
  const end = new Date(event.end);
  return `${shortDayFormatter.format(start)} ${formatTime(event.start)} – ${shortDayFormatter.format(end)} ${formatTime(event.end)}`;
}

export function DetailPanel({
  event,
  now,
  checkable,
  onToggleDone,
  onClose,
}: {
  event: CalendarEvent | null;
  now: Date;
  checkable: boolean;
  onToggleDone: (event: CalendarEvent) => void;
  onClose: () => void;
}) {
  const [note, setNote] = useState('');
  const [picked, setPicked] = useState<PickedSlot | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [noteMessage, setNoteMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const saveTimer = useRef<number | null>(null);
  // Wijst steeds naar de nieuwste "verzet naar gekozen dag + tijd"-actie, zodat
  // de Enter-luisteraar hieronder nooit met een verouderde stand werkt.
  const submitRef = useRef<() => void>(() => {});
  const panelRef = useRef<HTMLElement | null>(null);
  const overlay = useOverlayClose(onClose);

  // Enter doet overal in dit paneel hetzelfde als de knop "Zet op ... om ...":
  // ook nadat je op een dag in de kalender hebt geklikt (dan staat de cursor niet
  // meer in het tijdveld; in Safari krijgt een knop na een klik zelfs geen focus).
  // Niet bij het notitieveld (heeft een eigen Enter) en niet op knoppen die zelf
  // iets doen (Sluiten, +1 uur, Morgen, ...) — alleen de dag-knoppen van de kalender.
  useEffect(() => {
    if (!event) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing) return;
      const target = e.target as HTMLElement | null;
      // Alleen toetsen die in dit paneel gebeuren (of nergens in het bijzonder).
      if (target && target !== document.body && !panelRef.current?.contains(target)) return;
      if (target?.closest('textarea')) return;
      if (target?.closest('button') && !target.closest('.datepicker-grid')) return;
      e.preventDefault();
      submitRef.current();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [event?.id]);

  useEffect(() => {
    setNote(event?.note ?? '');
    setPicked(event && !event.isAllDay ? slotFromEvent(event, new Date()) : null);
    // Focus in het paneel, zodat toetsen (Enter, Escape) hier terechtkomen.
    if (event) window.setTimeout(() => panelRef.current?.focus(), 0);
    setMessage(null);
    setNoteMessage(null);
    setIsSaving(false);
  }, [event?.id]);

  if (!event) return null;

  const done = isDone(event);
  const title = displayTitle(event.title);

  // De notitie blijft puur lokaal (Fantastical heeft geen notitieveld om naar
  // te schrijven) — dus dit slaat alleen op, zonder iets in de echte agenda
  // te veranderen. Verzetten gebeurt alleen nog via een expliciete actie
  // hieronder (knop of Enter), nooit automatisch terwijl je typt: dat zou nu
  // een écht schrijfmoment in Fantastical zijn, niet meer een onschuldige
  // lokale weergave-truc.
  function handleNoteChange(value: string) {
    setNote(value);
    setNoteMessage(null);
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveNote(event!.id, value);
    }, 500);
  }

  async function runReschedule(targetStart: Date, reason: string, durationMinutes?: number) {
    if (isSaving) return;
    if (targetStart.getTime() < Date.now() - 60000) {
      setMessage(
        `${formatTime(targetStart.toISOString())} op ${pickedDayFormatter.format(targetStart)} is al voorbij — kies een latere tijd, of een andere dag (bijvoorbeeld Morgen).`
      );
      return;
    }
    setIsSaving(true);
    setMessage(null);
    const result = await rescheduleEvent(event!.id, { targetStart: targetStart.toISOString(), reason, durationMinutes });
    setIsSaving(false);
    if (result.ok) {
      onClose();
    } else {
      setMessage(result.error || 'Wijzigen in Fantastical is mislukt.');
    }
  }

  // Expliciete knop/Enter: forceert het verzetten op basis van de huidige
  // notitietekst, slaat de notitie meteen op (niet pas na de debounce).
  async function handleApplyNoteReschedule() {
    if (isSaving) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveNote(event!.id, note);
    const parsed = event!.isAllDay ? null : parseRescheduleInstruction(note, new Date(event!.start), new Date());
    if (parsed) {
      await runReschedule(parsed.targetStart, parsed.reason);
    } else {
      setNoteMessage('Notitie opgeslagen. Er stond geen tijd of dag in om de afspraak naar te verzetten.');
    }
  }

  function handleNoteKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleApplyNoteReschedule();
    }
  }

  function handlePreset(deltaMinutes: number) {
    const target = new Date(new Date(event!.start).getTime() + deltaMinutes * 60000);
    runReschedule(target, `${formatDurationLabel(deltaMinutes)} later gezet`);
  }

  // Morgen/Overmorgen slaan direct op (anders dan een dag in de kalender
  // kiezen): echt morgen/overmorgen vanaf vandaag, op de getypte begintijd.
  function handleDayPreset(label: string, days: number) {
    if (!picked) return;
    const target = dateAtMinutes(addDays(startOfDay(now), days), picked.startMin);
    runReschedule(target, `Naar ${label.toLowerCase()} verzet`);
  }

  function handlePickedSubmit() {
    if (!picked || isSaving || event!.isAllDay) return;
    const target = dateAtMinutes(picked.day, picked.startMin);
    // Niets veranderd (bv. Enter direct na het openen): niets naar Fantastical sturen.
    if (target.getTime() === new Date(event!.start).getTime()) {
      onClose();
      return;
    }
    if (target.getTime() < now.getTime() - 60000) {
      setMessage(
        `${formatMinutes(picked.startMin)} op ${pickedDayFormatter.format(picked.day)} is al voorbij — kies een latere tijd, of een andere dag (bijvoorbeeld Morgen).`
      );
      return;
    }
    runReschedule(target, 'Handmatig verzet');
  }

  submitRef.current = handlePickedSubmit;

  async function handleUndo() {
    setIsSaving(true);
    setMessage(null);
    const result = await clearReschedule(event!.id);
    setIsSaving(false);
    if (result.ok) {
      onClose();
    } else {
      setMessage(result.error || 'Terugzetten in Fantastical is mislukt.');
    }
  }

  return (
    <div className="detail-overlay" {...overlay}>
      <aside
        className="detail-panel"
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <button className="detail-close" onClick={onClose} aria-label="Sluiten">
          ✕
        </button>
        <TypeBadge type={event.type} />
        <h2 className="detail-title">{title}</h2>
        <p className="detail-time">
          {event.multiDay
            ? formatSpan(event)
            : event.isAllDay
            ? 'Hele dag'
            : isToday(new Date(event.start), now)
              ? `${formatTime(event.start)} – ${formatTime(event.end)}`
              : `${shortDayFormatter.format(new Date(event.start))}, ${formatTime(event.start)} – ${formatTime(event.end)}`}
        </p>
        <p className="detail-calendar">{event.calendarName}</p>
        {event.location && <p className="detail-location">{event.location}</p>}

        {checkable && (
          <div className="detail-done-row">
            <DoneCheck done={done} onToggle={() => onToggleDone(event)} title={title} />
            <button type="button" className="detail-done-label" onClick={() => onToggleDone(event)}>
              {done ? 'Afgerond' : 'Markeer als afgerond'}
            </button>
          </div>
        )}

        {event.rescheduled && (
          <div className="detail-rescheduled">
            <span className="detail-rescheduled-label">Verzet</span>
            <p>
              Oorspronkelijk gepland op {event.originalStart && dayTimeFormatter.format(new Date(event.originalStart))}
              {event.rescheduleReason ? ` — ${event.rescheduleReason}` : ''}
            </p>
            <button className="detail-undo" onClick={handleUndo} disabled={isSaving}>
              Zet terug naar oorspronkelijke tijd
            </button>
          </div>
        )}

        <div className="detail-section">
          <label className="detail-label" htmlFor="detail-note">
            Notitie
          </label>
          <textarea
            id="detail-note"
            className="detail-note"
            placeholder="Bijv. niet opgenomen, terugbellen over 2 uur..."
            value={note}
            onChange={(e) => handleNoteChange(e.target.value)}
            onKeyDown={handleNoteKeyDown}
            rows={3}
          />
          <button className="note-apply-button" onClick={handleApplyNoteReschedule} disabled={!note.trim() || isSaving}>
            Verzet volgens notitie
          </button>
          {noteMessage && <p className="detail-auto-message">{noteMessage}</p>}
        </div>

        {!event.isAllDay && picked && (
          <div className="detail-section">
            <span className="detail-label">Verzet deze afspraak</span>
            <p className="detail-hint">Dit wijzigt de tijd ook echt in Fantastical zelf.</p>
            <div className="reschedule-presets">
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  className="reschedule-chip"
                  onClick={() => handlePreset(preset.deltaMinutes)}
                  disabled={isSaving}
                >
                  +{preset.label}
                </button>
              ))}
              {DAY_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  className="reschedule-chip"
                  onClick={() => handleDayPreset(preset.label, preset.days)}
                  disabled={isSaving}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <label className="detail-label" htmlFor="reschedule-start">
              Begintijd
            </label>
            <StartTimeInput
              id="reschedule-start"
              value={picked.startMin}
              onChange={(startMin) => setPicked({ ...picked, startMin })}
              onEnter={handlePickedSubmit}
              onInvalidEnter={() => setMessage('Dat is geen geldige tijd — typ bijvoorbeeld 14:30.')}
              disabled={isSaving}
            />
            <p className="detail-hint">
              Typ de tijd, bijvoorbeeld 14:30, en druk op Enter. De duur van de afspraak blijft gelijk.
            </p>
            {isSaving && <p className="detail-auto-message">Bezig met wijzigen in Fantastical...</p>}
            {message && <p className="detail-auto-message detail-error-message">{message}</p>}
            <DatePicker
              value={picked.day}
              minDate={startOfDay(now)}
              onChange={(day) => setPicked({ ...picked, day })}
              disabled={isSaving}
              hideQuick
            />
            <button className="reschedule-custom-submit" onClick={handlePickedSubmit} disabled={isSaving}>
              Zet op {pickedDayFormatter.format(picked.day)} om {formatMinutes(picked.startMin)}
            </button>
          </div>
        )}
        {event.multiDay && (
          <p className="detail-hint">
            Deze afspraak loopt over meerdere dagen. Klopt dat niet, pas hem dan aan in Fantastical.
          </p>
        )}
        {(event.isAllDay || !picked) && message && <p className="detail-auto-message">{message}</p>}
      </aside>
    </div>
  );
}

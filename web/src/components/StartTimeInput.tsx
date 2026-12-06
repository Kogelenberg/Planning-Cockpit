import { useEffect, useState } from 'react';
import { formatMinutes } from '../eventUtils';

/**
 * Leest een getypte begintijd als minuten sinds middernacht. Begrijpt onder
 * meer "14:30", "14.30", "1430", "930", "14", "9u30" en "9 uur". Geeft `null`
 * als het geen geldige tijd is.
 */
export function parseTimeText(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, '');
  let hours: number;
  let minutes: number;

  let m = t.match(/^(\d{1,2})[:.u](\d{2})(?:uur)?$/);
  if (m) {
    hours = Number(m[1]);
    minutes = Number(m[2]);
  } else if ((m = t.match(/^(\d{1,2})(\d{2})$/))) {
    hours = Number(m[1]);
    minutes = Number(m[2]);
  } else if ((m = t.match(/^(\d{1,2})(?:u|uur)?$/))) {
    hours = Number(m[1]);
    minutes = 0;
  } else {
    return null;
  }

  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * Tekstveld voor alleen een begintijd (geen slider). Typ bijvoorbeeld "14:30";
 * de waarde wordt pas doorgegeven als het een geldige tijd is, en bij het
 * verlaten van het veld netjes als HH:MM teruggezet.
 */
export function StartTimeInput({
  value,
  onChange,
  disabled,
  id,
  onEnter,
  onInvalidEnter,
}: {
  value: number;
  onChange: (minutes: number) => void;
  disabled?: boolean;
  id?: string;
  /** Wordt aangeroepen bij Enter, als de getypte tijd geldig is. */
  onEnter?: () => void;
  /** Wordt aangeroepen bij Enter als de getypte tekst geen geldige tijd is. */
  onInvalidEnter?: () => void;
}) {
  const [text, setText] = useState(() => formatMinutes(value));

  // Verandert de tijd van buitenaf (bv. door een getypte titel), dan volgt het veld.
  useEffect(() => {
    if (parseTimeText(text) !== value) setText(formatMinutes(value));
  }, [value]);

  const invalid = text.trim() !== '' && parseTimeText(text) === null;

  return (
    <input
      id={id}
      className={`start-time-input ${invalid ? 'is-invalid' : ''}`}
      type="text"
      inputMode="numeric"
      placeholder="14:30"
      aria-label="Begintijd"
      aria-invalid={invalid}
      value={text}
      disabled={disabled}
      onChange={(e) => {
        setText(e.target.value);
        const parsed = parseTimeText(e.target.value);
        if (parsed !== null) onChange(parsed);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || !onEnter) return;
        e.preventDefault();
        if (parseTimeText(text) !== null) onEnter();
        else onInvalidEnter?.();
      }}
      onBlur={() => setText(formatMinutes(value))}
    />
  );
}

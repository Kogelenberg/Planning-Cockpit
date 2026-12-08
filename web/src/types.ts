export type EventType = 'call' | 'external' | 'internal';
export type CalendarCategory = 'work' | 'personal';

export interface CalendarEvent {
  id: string;
  title: string;
  start: string; // ISO 8601 — effectieve tijd (na eventuele lokale verzet-actie)
  end: string; // ISO 8601
  calendarId: string;
  calendarName: string;
  isAllDay: boolean;
  // Alleen op het scherm: een getimede afspraak van meer dan 12 uur, die we
  // als 'hele dag' tonen (zie App.tsx).
  multiDay?: boolean;
  location?: string;
  type: EventType;
  note?: string;
  rescheduled?: boolean;
  rescheduleReason?: string;
  originalStart?: string; // alleen aanwezig als rescheduled true is
  originalEnd?: string;
}

export interface CalendarMeta {
  id: string;
  name: string;
  category: CalendarCategory;
  writable: boolean;
}

export interface DashboardState {
  events: CalendarEvent[];
  calendars: CalendarMeta[];
  source: 'mcp' | 'ics' | null;
  timezone: string;
  lastUpdated: string | null;
  lastError: string | null;
}

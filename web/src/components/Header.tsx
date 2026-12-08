import { formatClock, formatDate } from '../dateUtils';
import { SyncStatus } from './SyncStatus';

export function Header({
  now,
  onAddEvent,
  lastUpdated,
  hasError,
  connected,
}: {
  now: Date;
  onAddEvent: () => void;
  lastUpdated: string | null;
  hasError: boolean;
  connected: boolean;
}) {
  return (
    <header className="header">
      <div className="header-time">
        <div className="header-clock">{formatClock(now)}</div>
        <div className="header-meta">
          <span className="header-date">{formatDate(now)}</span>
          <SyncStatus lastUpdated={lastUpdated} hasError={hasError} connected={connected} now={now} />
        </div>
      </div>
      <button className="header-add-button" onClick={onAddEvent} title="Afspraak toevoegen" aria-label="Afspraak toevoegen">
        +
      </button>
    </header>
  );
}

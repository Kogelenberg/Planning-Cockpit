import { formatClock, formatDate, greeting } from '../dateUtils';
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
      <div className="header-greeting">
        <h1>{greeting(now)}</h1>
        <p className="header-date">{formatDate(now)}</p>
      </div>
      <div className="header-right">
        <div className="header-time">
          <div className="header-clock">{formatClock(now)}</div>
          <SyncStatus lastUpdated={lastUpdated} hasError={hasError} connected={connected} now={now} />
        </div>
        <button className="header-add-button" onClick={onAddEvent} title="Afspraak toevoegen" aria-label="Afspraak toevoegen">
          +
        </button>
      </div>
    </header>
  );
}

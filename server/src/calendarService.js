import { queryCalendars, queryCalendarItems, resetMcpConnection } from './mcpClient.js';
import { normalizeCalendarItem } from './normalize.js';
import { classifyEvent } from './classify.js';
import { fetchIcsFallback } from './icsFallback.js';
import { config } from './config.js';

function categorize(calendarName) {
  const name = (calendarName || '').trim().toLowerCase();
  if (config.calendarCategories.work.some((n) => n.toLowerCase() === name)) return 'work';
  if (config.calendarCategories.personal.some((n) => n.toLowerCase() === name)) return 'personal';
  return 'personal';
}

function isAllowedCalendarName(name) {
  const normalized = (name || '').trim().toLowerCase();
  return config.allowedCalendarNames.some((allowed) => allowed.toLowerCase() === normalized);
}

/**
 * Harde toegangspoort: alles wat hier niet doorheen komt, bestaat voor de rest
 * van de app niet — geen "verborgen maar wel opgehaald", écht nooit in het
 * geheugen of op schijf. Wordt toegepast op zowel de MCP- als de ICS-route,
 * zodat de beperking niet per ophaalpad apart onderhouden hoeft te worden.
 */
function applyCalendarAllowlist({ events, calendars, source, timezone }) {
  const allowedCalendars = calendars.filter((cal) => isAllowedCalendarName(cal.name));
  const allowedIds = new Set(allowedCalendars.map((cal) => cal.id));
  const allowedEvents = events.filter((event) => allowedIds.has(event.calendarId));
  return { events: allowedEvents, calendars: allowedCalendars, source, timezone };
}

function windowWhenString() {
  const now = new Date();
  const start = new Date(now);
  start.setDate(start.getDate() - config.fetchWindowDaysBack);
  const end = new Date(now);
  end.setDate(end.getDate() + config.fetchWindowDaysForward);
  // Lokale datum, niet UTC: anders schuift het venster tussen 00:00 en 02:00 een dag op.
  const fmt = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${fmt(start)} to ${fmt(end)}`;
}

async function fetchViaMcp() {
  // Fantastical's queryCalendarItems met een lege zoekterm mist structureel
  // sommige afspraken, en een zoekterm van één spatie mist weer titels van één
  // woord zonder spatie — dus we vragen allebei op en voegen samen op id.
  //
  // Belangrijk: deze drie aanroepen (agenda's ophalen + twee keer afspraken
  // zoeken) gebeuren NA ELKAAR, niet gelijktijdig via Promise.all. Bevestigd:
  // het aanmaken van een afspraak (één aanroep tegelijk) werkt betrouwbaar,
  // terwijl het ophalen (meerdere aanroepen tegelijk over dezelfde
  // verbinding) steevast vastliep met "XPC connection was invalidated".
  // Fantastical's eigen MCP-server lijkt geen gelijktijdige aanvragen over
  // één verbinding te verdragen, ook niet als het er maar twee of drie zijn.
  const when = windowWhenString();
  const calendars = await queryCalendars();
  const itemsResponseEmpty = await queryCalendarItems({ query: '', when });
  const itemsResponseSpace = await queryCalendarItems({ query: ' ', when });

  const calendarNameById = new Map(calendars.map((cal) => [cal.id, cal.title]));
  const itemsEmpty = Array.isArray(itemsResponseEmpty) ? itemsResponseEmpty : itemsResponseEmpty.items || [];
  const itemsSpace = Array.isArray(itemsResponseSpace) ? itemsResponseSpace : itemsResponseSpace.items || [];
  const itemById = new Map();
  for (const item of [...itemsEmpty, ...itemsSpace]) {
    itemById.set(item.id, item);
  }
  const sampleResponse = itemsResponseEmpty;
  const rawItems = Array.from(itemById.values());

  const events = rawItems.map((raw) => {
    const normalized = normalizeCalendarItem(raw, calendarNameById);
    normalized.type = classifyEvent(normalized.title, normalized.location, config);
    return normalized;
  });

  return {
    events,
    calendars: calendars.map((cal) => ({
      id: cal.id,
      name: cal.title,
      category: categorize(cal.title),
      // Fantastical's eigen isWritable-vlag (bv. false voor een gedeelde/
      // geabonneerde agenda zoals "Hogeschool Utrecht") — bepaalt welke
      // agenda's als doel voor een nieuwe afspraak aangeboden worden.
      writable: Boolean(cal.isWritable),
    })),
    source: 'mcp',
    timezone: (sampleResponse && !Array.isArray(sampleResponse) && sampleResponse.timezone) || 'Europe/Amsterdam',
  };
}

/** Haalt de actuele agenda-status op: MCP eerst, met ICS als enige fallback-route. */
export async function fetchCalendarState() {
  let result;
  try {
    result = await fetchViaMcp();
  } catch (mcpError) {
    await resetMcpConnection();
    if (!config.icsFeedUrl) {
      throw mcpError;
    }
    try {
      result = await fetchIcsFallback();
    } catch (icsError) {
      throw new Error(
        `MCP-verbinding mislukt (${mcpError.message}) en ICS-fallback mislukte ook (${icsError.message})`
      );
    }
  }
  return applyCalendarAllowlist(result);
}

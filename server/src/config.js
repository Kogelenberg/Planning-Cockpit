import path from 'node:path';
import fs from 'node:fs';

const rootDir = path.resolve(import.meta.dirname, '..', '..');

const defaultFantasticalPath = path.join(
  process.env.HOME || '',
  'Library/Application Support/Claude/Claude Extensions/ant.dir.gh.flexibits.fantastical-mcp/server/FantasticalMCP.app/Contents/MacOS/FantasticalMCP'
);

/**
 * Komma-gescheiden lijst uit een env-var, of de fallback als die niet gezet is.
 * Bestaat zodat dezelfde codebase (bv. op een andere Mac, met haar eigen
 * agenda-namen) zonder code-wijziging werkt — alleen via env-vars, die je
 * lokaal in `.env.local` zet (nooit in git, zie .gitignore).
 */
function parseList(envVar, fallback) {
  if (!envVar) return fallback;
  return envVar
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export const config = {
  port: Number(process.env.PORT) || 4173,
  // Was 3 minuten; nu dertig seconden zodat een rechtstreeks in Fantastical
  // gemaakte afspraak vrijwel meteen in de cockpit verschijnt in plaats van
  // pas na een paar minuten. Override via env: POLL_INTERVAL_MS.
  pollIntervalMs: Number(process.env.POLL_INTERVAL_MS) || 30 * 1000,
  dataFile: path.join(rootDir, 'data', 'cache.json'),

  // Pad naar de lokale Fantastical MCP-server (macOS Claude Extension bundle).
  // Kan overschreven worden via FANTASTICAL_MCP_PATH als de extensie ergens anders staat.
  fantasticalMcpPath: process.env.FANTASTICAL_MCP_PATH || defaultFantasticalPath,

  // Alleen gebruikt als de directe MCP-verbinding structureel faalt.
  // Zet ICS_FEED_URL (webcal/https-link naar een .ics feed) om deze fallback te activeren.
  icsFeedUrl: process.env.ICS_FEED_URL || null,

  // We vragen een ruimer venster op dan "vandaag" omdat Fantastical's "when"-parameter
  // vaag natuurlijke taal is en niet betrouwbaar strak filtert (zie server/README).
  // De echte "vandaag"-filtering gebeurt client-side op basis van start/eind-tijdstippen.
  // Ruim vooruit (5 weken) omdat een verzet-actie nu een echte Fantastical-wijziging
  // is: die moet ook weken later nog gewoon terug opgehaald kunnen worden.
  // 4 dagen terug, zodat de inhaalronde van het automatisch verplaatsen ook na een
  // lang weekend (vrijdag dicht, dinsdag open) nog bij de gemiste afspraken kan.
  fetchWindowDaysBack: 4,
  fetchWindowDaysForward: 7,

  // Harde toegangsbeperking: alleen agenda's op deze lijst worden ooit
  // opgehaald, getoond of gewijzigd — alles daarbuiten (bv. "Familie") komt
  // nooit in de events/calendars van de app terecht, ongeacht wat er verder
  // in de code gebeurt. Matching op exacte agendanaam (hoofdletterongevoelig).
  // Dit is bewust een allowlist, geen blocklist: nieuw toegevoegde agenda's
  // in Fantastical zijn standaard NIET zichtbaar totdat ze hier expliciet
  // bij staan.
  // Override via env: ALLOWED_CALENDAR_NAMES="Agenda A,Agenda B" (komma-gescheiden).
  allowedCalendarNames: parseList(process.env.ALLOWED_CALENDAR_NAMES, ['Privé', 'School', 'Hogeschool Utrecht']),

  // Indeling van agenda's in Werk / Privé voor de knoppen bovenaan het dashboard.
  // Matching op exacte agendanaam (hoofdletterongevoelig). Alleen relevant voor
  // agenda's die de allowlist hierboven al gepasseerd zijn.
  // Override via env: WORK_CALENDAR_NAMES / PERSONAL_CALENDAR_NAMES (komma-gescheiden).
  calendarCategories: {
    work: parseList(process.env.WORK_CALENDAR_NAMES, ['School', 'Hogeschool Utrecht']),
    personal: parseList(process.env.PERSONAL_CALENDAR_NAMES, ['Privé']),
  },

  // Agenda waarin de "+"-knop nieuwe afspraken aanmaakt. Moet op de allowlist
  // hierboven staan; wordt ook expliciet gecontroleerd bij het aanmaken zelf.
  // Override via env: DEFAULT_NEW_EVENT_CALENDAR_NAME.
  defaultNewEventCalendarName: process.env.DEFAULT_NEW_EVENT_CALENDAR_NAME || 'Privé',

  // Standaardduur (in minuten) voor nieuw aangemaakte afspraken via de
  // "+"-knop. Elke afspraak die als "call" herkend wordt (zie callKeywords
  // hierboven: bellen, telefoon, call, belafspraak, tb, of een videolink als
  // locatie) is standaard 15 minuten. Andere afspraken krijgen Fantastical's
  // eigen gebruikelijke uur, tenzij longCallKeywords hieronder matcht.
  defaultCallDurationMinutes: 15,
  defaultEventDurationMinutes: 60,

  // Trefwoorden voor een langer gesprek (teams-gesprek, interview,
  // acquisitiegesprek): dan is het 1,5 uur, en dat wint van de 15-minuten-
  // standaard hierboven. Deze trefwoorden gelden ook los van de call-
  // classificatie, bv. een titel met "acq" erin telt hier ook als een lang
  // gesprek, ook als hij verder als "extern" of "intern" geclassificeerd
  // wordt.
  longCallKeywords: ['teams gesprek', 'interview', 'acq', 'acquisitie'],
  longCallDurationMinutes: 90,

  // Trefwoorden die interview/acq/bezoek-achtige afspraken herkennen voor de
  // automatische voorbereidings- en uitwerk-blokken (zie companionScheduler.js).
  // Los van longCallKeywords hierboven (die bepaalt alleen de eigen duur van
  // zo'n afspraak zelf) — een fysiek bezoek heeft bijvoorbeeld geen vaste
  // 1,5 uur nodig, maar wel dezelfde voorbereiden/uitwerken-automatisering.
  autoCompanionKeywords: ['interview', 'acq', 'acquisitie', 'bezoek'],

  // "Voorbereiden en link Teams sturen": automatisch een blok direct vóór
  // elke interview/acq/bezoek-afspraak, dat er precies tegenaan plakt.
  prepReminderMinutes: 30,
  prepReminderTitle: 'Voorbereiden en link Teams sturen',

  // "Uitwerken ...": één blok per dag om followUpHour, met een duur die
  // meegroeit met het aantal interview/acq/bezoek-afspraken die dag —
  // 1 afspraak = followUpBaseDurationMinutes, elke extra afspraak die dag
  // +followUpExtraDurationMinutes (dus 2 = 1,5 uur, 3 = 2 uur, ...).
  followUpHour: 17,
  followUpBaseDurationMinutes: 60,
  followUpExtraDurationMinutes: 30,
  followUpTitlePrefix: 'Uitwerken',

  // "Eerste gesprek (naam)"-afspraken zijn tussen kandidaat en klant — degene
  // die deze agenda beheert is er zelf niet bij, dus dit blokkeert niets
  // (zit bewust niet in longCallKeywords/autoCompanionKeywords hierboven).
  // Wel komt er direct ná zo'n afspraak automatisch een "Terugbellen
  // [naam]"-reminder bij, zodat het terugbellen zelf niet vergeten wordt.
  firstConversationKeyword: 'eerste gesprek',
  followUpCallTitle: 'Terugbellen',
  followUpCallDurationMinutes: 15,

  // Afvinken: een afgeronde afspraak krijgt dit teken voor de titel in
  // Fantastical zelf (zo zie je het overal waar die agenda staat).
  doneMark: '✓',

  // Een afspraak die automatisch naar een andere dag is verplaatst (niet
  // afgevinkt) krijgt dit teken voor de titel, in Fantastical en in de cockpit.
  movedMark: '↻',

  // Niet afgevinkte afspraken (calls, peptalks, terugbellen, uitwerken — zie
  // isAutoMovableEvent in classify.js) worden vanaf dit uur (24-uurs, lokale
  // tijd) automatisch naar de eerste vrije plek de volgende werkdag verplaatst.
  // Eindigt zo'n afspraak pas na dit uur, dan wordt hij pas
  // autoMoveGraceMinutes na zijn einde verplaatst, zodat je hem nog kunt afvinken.
  // Override via env: AUTO_MOVE_HOUR. Zet AUTO_MOVE_ENABLED=false om het helemaal uit te zetten.
  autoMoveEnabled: process.env.AUTO_MOVE_ENABLED !== 'false',
  autoMoveHour: Number(process.env.AUTO_MOVE_HOUR) || 18,
  autoMoveGraceMinutes: 30,
  // Inhaalronde: was de Mac om 18:00 dicht (of de cockpit uit), dan worden niet
  // afgevinkte afspraken van de afgelopen dagen alsnog verplaatst, zodra de
  // cockpit weer draait — naar de eerste vrije plek vanaf nu.
  autoMoveCatchUpDays: 4,
  // De stand moet vers zijn (max zoveel ms oud) voordat er iets verplaatst wordt,
  // zodat na het wakker worden niet op een verouderde agenda wordt gehandeld.
  autoMoveMaxStateAgeMs: 90 * 1000,

  // Venster (lokale uren) waarbinnen een vrije plek gezocht wordt — buiten dit
  // venster (bv. midden in de nacht) wordt nooit een plek voorgesteld.
  freeSlotWindowStartHour: Number(process.env.FREE_SLOT_WINDOW_START_HOUR) || 8,
  freeSlotWindowEndHour: Number(process.env.FREE_SLOT_WINDOW_END_HOUR) || 18,

  // Hoeveel werkdagen vooruit maximaal gezocht wordt als een dag volledig vol
  // zit, voordat het opgeeft (en de afspraak blijft staan voor een volgende poging).
  freeSlotMaxDaysAhead: 5,

  // Aanpasbare trefwoordenlijsten voor de bel/extern/intern-classificatie.
  // Matching is case-insensitive substring-match op de titel.
  callKeywords: [
    'bellen',
    'bel',
    '(bel)',
    'telefoon',
    'telefonisch',
    'call',
    'inbellen',
    'belafspraak',
    'peptalk',
    'pep talk',
    'tb',
  ],
  externalKeywords: [
    'bij ',
    'op locatie',
    'kantoor',
    'bezoek',
    'klant',
    'customer',
    'site visit',
  ],
  // Locaties die op een videogesprek wijzen worden behandeld als "Bellen":
  // Fantastical levert geen telefoonnummerveld, dit is de dichtstbijzijnde
  // beschikbare vervangende indicator voor "op afstand, niet fysiek".
  videoLinkPatterns: [
    'meet.google.com',
    'zoom.us',
    'teams.microsoft.com',
    'teams.live.com',
    'webex.com',
    'whereby.com',
  ],

  // Sommige adressen staan (zonder apart locatieveld) in de titel geplakt, bv.
  // "13.45 Rb Retina Traaij 42, 3971 GP Driebergen". Een Nederlandse postcode
  // in de titel is dan ook een signaal voor "extern".
  postalCodePattern: /\b\d{4}\s?[a-z]{2}\b/i,
};

export function ensureDataDir() {
  fs.mkdirSync(path.dirname(config.dataFile), { recursive: true });
}

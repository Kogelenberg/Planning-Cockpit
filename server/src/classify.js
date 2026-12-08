/**
 * Test of `keyword` in `normalizedText` voorkomt. Korte, kale trefwoorden
 * (zoals "tb", "acq", "bel" of "call", 4 letters of minder) moeten een los
 * woord zijn, anders zou "bel" ook in "Isabel" en "call" in "Callantsoog"
 * matchen. Langere trefwoorden (en trefwoorden met eigen spaties/haakjes,
 * zoals "(bel)") matchen gewoon als stukje tekst, zodat "bellen" ook
 * "terugbellen" vindt.
 */
export function matchesKeyword(normalizedText, keyword) {
  const normalizedKeyword = keyword.toLowerCase();
  if (normalizedKeyword.length <= 4 && /^[a-z]+$/.test(normalizedKeyword)) {
    return new RegExp(`\\b${normalizedKeyword}\\b`).test(normalizedText);
  }
  return normalizedText.includes(normalizedKeyword);
}

/**
 * Classificeert een agenda-item in 'call' (telefonisch), 'external' (fysiek/extern)
 * of 'internal' (overig/intern), puur op basis van titel + locatie-tekst.
 * Volgorde is opzettelijk: een expliciet bel-signaal wint van een locatie-signaal.
 */
export function classifyEvent(title, location, config) {
  const normalizedTitle = (title || '').toLowerCase();
  const normalizedLocation = (location || '').toLowerCase();

  const hasCallKeyword = config.callKeywords.some((keyword) => matchesKeyword(normalizedTitle, keyword));
  const isVideoLink = config.videoLinkPatterns.some((pattern) =>
    normalizedLocation.includes(pattern.toLowerCase())
  );
  const hasPhysicalLocation = Boolean(location) && !isVideoLink;
  const hasExternalKeyword = config.externalKeywords.some((keyword) =>
    normalizedTitle.includes(keyword.toLowerCase())
  );
  const hasPostalCodeInTitle = config.postalCodePattern?.test(title || '');

  if (hasCallKeyword || isVideoLink) {
    return 'call';
  }
  if (hasPhysicalLocation || hasExternalKeyword || hasPostalCodeInTitle) {
    return 'external';
  }
  return 'internal';
}

/**
 * Bepaalt de standaardduur (in minuten) op basis van trefwoorden in de
 * titel: een lang gesprek (teams gesprek, interview, acq) duurt 1,5 uur.
 * Geeft `null` als dat niet matcht, zodat de aanroeper dan terugvalt op de
 * gewone call/overig-standaard (defaultCallDurationMinutes — inmiddels ook
 * 15 minuten, zie config.js — of defaultEventDurationMinutes), gebaseerd op
 * classifyEvent's type. Zo is er nu precies één plek (callKeywords in
 * config.js) die bepaalt wat een "belletje" is, voor zowel de classificatie
 * als de duur.
 */
export function classifyDurationMinutes(title, config) {
  const normalizedTitle = (title || '').toLowerCase();
  const hasLongKeyword = config.longCallKeywords.some((keyword) => matchesKeyword(normalizedTitle, keyword));
  return hasLongKeyword ? config.longCallDurationMinutes : null;
}

/**
 * Of een afspraak meetelt als "bezet" bij het conflictcheck voor nieuwe of
 * verzette afspraken: alleen een vaste afspraak met iemand anders die aan de
 * titel te herkennen is als teams-gesprek/interview/acq/bezoek
 * (longCallKeywords + autoCompanionKeywords). Al het andere — een belletje,
 * een "search" of ander werk dat je zelf thuis doet — mag je dubbel inplannen,
 * zodat je er zelf een belletje tussendoor kunt zetten. Ook de hulp-blokken
 * die de cockpit zelf aanmaakt ("Uitwerken interview, acq", "Voorbereiden en
 * link Teams sturen", "Terugbellen ...") tellen niet als bezet, al staat er
 * een van die trefwoorden in hun titel. Een hele dag durend item telt nooit
 * als bezet.
 */
export function isBusyBlockingEvent(event, config) {
  if (!event || event.isAllDay || isMultiDayEvent(event)) return false;
  if (isGeneratedBlockTitle(event.title, config)) return false;
  const bare = stripLeadingMarks(event.title, config).toLowerCase();
  const blockingKeywords = [...config.longCallKeywords, ...(config.autoCompanionKeywords || [])];
  return blockingKeywords.some((keyword) => matchesKeyword(bare, keyword));
}

/**
 * Of de titel van een hulp-blok is dat de cockpit zelf aanmaakt ("Uitwerken
 * ...", "Voorbereiden en link Teams sturen", "Terugbellen ..."). Zulke titels
 * bevatten vaak een trefwoord als "interview" of "acq", maar zijn zelf nooit
 * een vaste afspraak en nooit een aanleiding voor nieuwe hulp-blokken.
 */
export function isGeneratedBlockTitle(title, config) {
  const bare = stripLeadingMarks(title, config).toLowerCase();
  return [config.followUpTitlePrefix, config.prepReminderTitle, config.followUpCallTitle].some((prefix) =>
    bare.startsWith(prefix.toLowerCase())
  );
}

/** Titel zonder het afvink-teken ("✓ Call met Anne" -> "Call met Anne"). */
export function stripDoneMark(title, config) {
  const mark = config.doneMark;
  const text = title || '';
  if (!text.startsWith(mark)) return text;
  return text.slice(mark.length).trimStart();
}

/** Titel zonder voorloop-tekens (✓ en/of ↻), in welke volgorde ze ook staan — voor het herkennen van het soort afspraak. */
export function stripLeadingMarks(title, config) {
  let text = title || '';
  for (;;) {
    if (text.startsWith(config.doneMark)) text = text.slice(config.doneMark.length).trimStart();
    else if (text.startsWith(config.movedMark)) text = text.slice(config.movedMark.length).trimStart();
    else return text;
  }
}

/** Zet het verplaatst-teken voor de titel (na een eventueel ✓). Verandert niets als het er al staat. */
export function withMovedMark(title, config) {
  const done = isDoneTitle(title, config);
  const rest = stripDoneMark(title, config);
  if (rest.startsWith(config.movedMark)) return title;
  return `${done ? `${config.doneMark} ` : ''}${config.movedMark} ${rest}`;
}

/** Haalt het verplaatst-teken weg (bv. als een verplaatsing ongedaan gemaakt wordt). */
export function stripMovedMark(title, config) {
  const done = isDoneTitle(title, config);
  let rest = stripDoneMark(title, config);
  if (rest.startsWith(config.movedMark)) rest = rest.slice(config.movedMark.length).trimStart();
  return done ? `${config.doneMark} ${rest}` : rest;
}

/**
 * Een getimede afspraak van meer dan 12 uur (bv. per ongeluk over meerdere
 * dagen getrokken in Fantastical). Die telt niet als bezet en wordt nooit
 * automatisch verplaatst, anders blokkeert hij hele dagen.
 */
export function isMultiDayEvent(event) {
  if (!event || event.isAllDay) return false;
  return new Date(event.end).getTime() - new Date(event.start).getTime() > 12 * 60 * 60 * 1000;
}

export function isDoneTitle(title, config) {
  return (title || '').startsWith(config.doneMark);
}

/** Zet het afvink-teken voor de titel (of haalt het weg). Verandert niets als het al klopt. */
export function withDoneMark(title, done, config) {
  const bare = stripDoneMark(title, config);
  return done ? `${config.doneMark} ${bare}` : bare;
}

/**
 * Of een niet-afgevinkte afspraak 's avonds automatisch naar de volgende dag
 * mag: alleen losse, flexibele dingen — een belafspraak/peptalk/terugbellen
 * (herkend aan de titel, dus een gewone vergadering met een videolink telt
 * niet mee) en een "Uitwerken ..."-blok. Vaste afspraken met iemand anders
 * (interview, acq, bezoek, eerste gesprek, teams-gesprek) blijven altijd
 * staan, net als het "Voorbereiden"-blok dat aan zo'n vaste afspraak vastzit.
 * Een hele dag durend item verplaatst nooit.
 */
export function isAutoMovableEvent(event, config) {
  if (!event || event.isAllDay || isMultiDayEvent(event)) return false;
  const bare = stripLeadingMarks(event.title, config).toLowerCase();

  if (bare.startsWith(config.followUpTitlePrefix.toLowerCase())) return true;
  if (bare.startsWith(config.prepReminderTitle.toLowerCase())) return false;
  if (isBusyBlockingEvent({ ...event, title: bare }, config)) return false;
  if (matchesKeyword(bare, config.firstConversationKeyword)) return false;
  return config.callKeywords.some((keyword) => matchesKeyword(bare, keyword));
}

import { setSuccessState, setErrorState, getRawEvents, getState } from './eventStore.js';
import { fetchCalendarState } from './calendarService.js';
import { broadcast } from './sse.js';
import { runCompanionScheduler } from './companionScheduler.js';

let lastPollAt = 0;
let pollSeq = 0;
let appliedSeq = 0;
let lastLogged = '';

export function getLastPollAt() {
  return lastPollAt;
}

/** Haalt de agenda opnieuw op, past annotaties toe en broadcast het resultaat. Gooit nooit. */
export async function pollOnce() {
  lastPollAt = Date.now();
  const seq = ++pollSeq;
  try {
    const result = await fetchCalendarState();
    // Een trage, oudere ophaalronde mag een nieuwere (bv. net na afvinken) niet overschrijven.
    if (seq < appliedSeq) return getState();
    appliedSeq = seq;
    const state = setSuccessState(result);
    broadcast('state', state);
    // Alleen loggen als er iets verandert, anders groeit het logbestand elke 30 seconden.
    const summary = `${result.events.length} items (bron: ${result.source})`;
    if (summary !== lastLogged) {
      console.log(`[${new Date().toISOString()}] Agenda bijgewerkt: ${summary}`);
      lastLogged = summary;
    }
    // Bewust niet awaiten: dit kan meerdere MCP-schrijfacties na elkaar doen
    // (per interview/acq/bezoek/eerste-gesprek), en mag pollOnce() se eigen
    // aanroeper (bv. de "+"-knop, die hierop wacht voor een snelle response)
    // niet vertragen. Verschijnt dus pas op de eerstvolgende ophaalronde.
    runCompanionScheduler(getRawEvents()).catch((err) => {
      console.error(`[${new Date().toISOString()}] companionScheduler-ronde mislukt:`, err.message);
    });
    return state;
  } catch (err) {
    lastLogged = '';
    if (seq < appliedSeq) return getState();
    const state = setErrorState(err.message);
    broadcast('state', state);
    console.error(`[${new Date().toISOString()}] Ophalen agenda mislukt:`, err.message);
    return state;
  }
}

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { config, ensureDataDir } from './config.js';

/**
 * Voorkomt dat er per ongeluk meerdere achtergrondprocessen tegelijk draaien.
 * Dat gebeurde eerder echt: elke herstart liet het oude proces per ongeluk
 * doorlopen, en meerdere processen die onafhankelijk van elkaar naar dezelfde
 * data/*.json-bestanden schreven, overschreven elkaars wijzigingen willekeurig
 * (een net opgeslagen notitie of verzet-actie kon zo weer verdwijnen).
 */
const PID_FILE = path.join(path.dirname(config.dataFile), 'server.pid');

/** Leeft dit proces én is het echt de cockpit? (Na een herstart van de Mac
 * kan een oud pid-nummer bij een heel ander programma horen.) */
function isCockpitProcess(pid) {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    const command = execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf-8' });
    return command.includes('src/index.js');
  } catch {
    return false;
  }
}

function claimPidFile() {
  // 'wx' faalt als het bestand al bestaat: zo kunnen twee gelijktijdige starts
  // nooit allebei doorgaan.
  fs.writeFileSync(PID_FILE, String(process.pid), { flag: 'wx' });
}

export function ensureSingleInstance() {
  ensureDataDir();

  try {
    claimPidFile();
  } catch {
    const existingPid = Number(fs.readFileSync(PID_FILE, 'utf-8').trim());
    if (existingPid && existingPid !== process.pid && isCockpitProcess(existingPid)) {
      console.error(
        `Er draait al een Cockpit-proces (pid ${existingPid}). Sluit dat eerst af (bv. \`kill ${existingPid}\`) voordat je een nieuwe start.`
      );
      process.exit(1);
    }
    // Verouderd bestand (proces bestaat niet meer): weghalen en opnieuw claimen.
    fs.rmSync(PID_FILE, { force: true });
    try {
      claimPidFile();
    } catch {
      console.error('Er start op dit moment al een ander Cockpit-proces.');
      process.exit(1);
    }
  }

  const cleanup = () => {
    try {
      if (fs.existsSync(PID_FILE) && fs.readFileSync(PID_FILE, 'utf-8').trim() === String(process.pid)) {
        fs.unlinkSync(PID_FILE);
      }
    } catch {
      // Best effort.
    }
  };

  process.on('exit', cleanup);
  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });
}

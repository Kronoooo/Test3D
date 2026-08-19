// Stockage minimal par fichier JSON — pas de base de données, cohérent avec l'échelle de ce
// projet (voir docs/backend.md). Écriture ATOMIQUE (fichier temporaire + rename, jamais
// d'écriture directe sur le fichier final) et écritures SÉRIALISÉES sur un même dataDir (une
// file d'attente de promesses) pour éviter qu'une corruption survienne si deux requêtes POST
// arrivent en même temps.
import { promises as fs } from 'node:fs';
import path from 'node:path';

export function createFileStore(dataDir) {
  let writeQueue = Promise.resolve(); // sérialise toutes les écritures sur CE dataDir

  async function readJSON(filename, fallback) {
    try {
      const raw = await fs.readFile(path.join(dataDir, filename), 'utf-8');
      return JSON.parse(raw);
    } catch {
      // fichier absent (premier lancement) ou corrompu : repli silencieux, jamais d'exception
      // propagée à l'appelant (même philosophie que localStorage côté client, voir CLAUDE.md).
      return fallback;
    }
  }

  function writeJSONAtomic(filename, data) {
    const target = path.join(dataDir, filename);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    writeQueue = writeQueue.then(async () => {
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8');
      await fs.rename(tmp, target); // rename = atomique sur un même filesystem
    });
    return writeQueue;
  }

  return { readJSON, writeJSONAtomic };
}

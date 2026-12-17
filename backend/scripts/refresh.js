/**
 * Rafraichissement quotidien des donnees OMEGA.
 *
 *   npm run refresh        (depuis le dossier backend)
 *
 * Interroge OMEGA une fois pour toutes (clusters, VMs, SI, relations « FAIT
 * TOURNER », details, zones fonctionnelles) et ecrit l'instantane lu par le
 * serveur. Si OMEGA est indisponible ou si trop d'appels echouent, l'ancien
 * instantane est conserve et le script se termine avec un code d'erreur (1).
 *
 * A lancer par un planificateur (cron / timer systemd sur la VM Linux).
 */
import { config } from '../src/config.js';
import { buildSnapshot } from '../src/snapshotBuilder.js';
import { writeSnapshot } from '../src/snapshotStore.js';

const log = (message) => console.log(`${new Date().toISOString()} ${message}`);

try {
  log(`[refresh] Debut (source : ${config.omega.mock ? 'MOCK' : config.omega.apiRoot}).`);
  const snapshot = await buildSnapshot({ log });
  await writeSnapshot(snapshot);

  const { counts, calls, errors, durationMs } = snapshot.meta;
  log(
    `[refresh] Termine en ${Math.round(durationMs / 1000)} s : ` +
      `${counts.clusters} clusters, ${counts.vms} VMs, ${counts.instances} instances, ${counts.sis} SI ` +
      `(${calls} appels, ${errors} erreurs).`
  );
  log(`[refresh] Instantane ecrit : ${config.snapshot.path}`);
  process.exit(0);
} catch (err) {
  // « fetch failed » seul est peu parlant : on ajoute la cause reseau (ex. ECONNREFUSED).
  const cause = err.cause?.code || err.cause?.message;
  console.error(
    `${new Date().toISOString()} [refresh] ECHEC : ${err.message}${cause ? ` (${cause})` : ''}`
  );
  console.error('[refresh] L\'instantane precedent est conserve.');
  process.exit(1);
}

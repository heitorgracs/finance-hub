import path from 'node:path';
import { createBackup, restoreBackup } from './backup.ts';
import { closeDb, loadStateWithMeta } from './db.ts';

const [action, file] = process.argv.slice(2);

try {
  if (action === 'create') {
    console.log(`Backup criado: ${createBackup('manual', { manual: true })}`);
  } else if (action === 'restore' && file) {
    const { previous } = restoreBackup(file);
    const { state, mode } = loadStateWithMeta();
    console.log(`Restaurado: ${path.basename(file)} (${state.transactions.length} transações, modo ${mode})`);
    console.log(`Dados anteriores guardados em: ${previous}`);
    console.log('Recarregue a página do app para ver os dados restaurados.');
  } else {
    console.log('Uso: npm run backup | npm run backup:restore -- <arquivo.db>');
    process.exitCode = 1;
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  closeDb();
}

import path from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { createBackup, restoreBackup } from './backup.ts';
import { closeDb, hasDatabaseFile, hasVaultFile, loadStateWithMeta } from './db.ts';
import { unlock } from './lock.ts';

/** Asks in the terminal without showing what is typed. */
function askPassword(): Promise<string> {
  process.stdout.write('Senha do app: ');
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const terminal = createInterface({ input: process.stdin, output: silent, terminal: process.stdin.isTTY });
  return new Promise((resolve) =>
    terminal.question('', (answer) => {
      terminal.close();
      process.stdout.write('\n');
      resolve(answer);
    })
  );
}

const [action, file] = process.argv.slice(2);

try {
  if (action === 'create' && !hasDatabaseFile()) {
    console.log('Ainda não há dados para guardar.');
  } else if (action === 'create') {
    console.log(`Backup criado: ${createBackup('manual', { manual: true })}`);
  } else if (action === 'restore' && file) {
    if (hasVaultFile()) {
      console.log('Feche o app antes de continuar.');
      await unlock(await askPassword());
    }
    const { previous } = restoreBackup(file);
    const { state, mode } = loadStateWithMeta();
    console.log(`Restaurado: ${path.basename(file)} (${state.transactions.length} transações, modo ${mode})`);
    console.log(`Dados anteriores guardados em: ${previous}`);
    console.log('Abra o app de novo para ver os dados restaurados.');
  } else {
    console.log('Uso: npm run backup | npm run backup:restore -- <arquivo>');
    process.exitCode = 1;
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  closeDb();
}

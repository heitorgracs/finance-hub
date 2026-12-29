import { getPaidFrom } from '../cofrinhoPayments';
import { isUserSet } from '../ownTransfers';
import { evaluateRulesForTransaction } from '../rulesEngine';
import type { FinanceState, Transaction } from '../types';

export interface OriginFact {
  label: string;
  text: string;
}

/**
 * Where a transaction came from and why it is classified as it is. Only what the data proves:
 * when nothing recorded explains a bucket or a tag, nothing is said about it.
 */
export function getTransactionOrigin(state: FinanceState, tx: Transaction): OriginFact[] {
  const facts: OriginFact[] = [];
  const say = (label: string, text: string) => facts.push({ label, text });

  say(
    'Origem',
    tx.splitParentId
      ? 'Parte de um lançamento dividido'
      : tx.recurrenceId
        ? 'Recorrência'
        : tx.pluggyTransactionId
          ? 'Banco, pela Pluggy'
          : 'Lançado à mão'
  );
  const paidFrom = getPaidFrom(state, tx);
  if (paidFrom) say('Pago direto do', `cofrinho ${paidFrom}`);
  const { pluggyOriginal } = tx;
  if (pluggyOriginal && pluggyOriginal.description !== tx.description) say('No banco', pluggyOriginal.description);

  if (tx.transferPairId) {
    const pair = state.transactions.find((t) => t.id === tx.transferPairId);
    const account = pair && state.accounts.find((a) => a.id === pair.accountId);
    if (account) say(tx.type === 'INCOME' ? 'Saiu de' : 'Entrou em', account.name);
  }

  const { matchedRule: rule } = evaluateRulesForTransaction(tx, state.rules, state.buckets);
  const { action } = rule ?? {};
  const byRule = `Regra ${rule?.name}`;
  if (tx.bucketId) {
    if (isUserSet(tx, 'bucketId')) say('Meta', 'Escolhida por você');
    else if (action?.setBucketId === tx.bucketId) say('Meta', byRule);
  }
  if (tx.tagIds.length > 0) {
    if (isUserSet(tx, 'tagIds')) say('Tag', 'Escolhida por você');
    else if (action?.addTagId && tx.tagIds.includes(action.addTagId)) say('Tag', byRule);
  }
  if (tx.isInternalTransfer) {
    if (isUserSet(tx, 'isInternalTransfer')) say('Transferência', 'Marcada por você');
    else if (action?.markInternalTransfer) say('Transferência', byRule);
  }
  return facts;
}

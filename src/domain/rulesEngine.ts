import type { BudgetBucket, ClassificationRule, Transaction } from './types';

export interface RuleMatchResult {
  transactionId: string;
  ruleId: string;
  ruleName: string;
  changed: boolean;
}

export interface ApplyRulesResult {
  transactions: Transaction[];
  updatedCount: number;
  matches: RuleMatchResult[];
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Supports pipe-separated keywords (e.g. "ifood|rappi|uber eats") with accent-insensitive matching.
 */
function matchesDescriptionPattern(description: string, pattern: string): boolean {
  const normalizedDesc = normalizeText(description);
  const terms = pattern
    .split('|')
    .map((part) => normalizeText(part))
    .filter(Boolean);

  if (terms.length === 0) return true;
  return terms.some((term) => normalizedDesc.includes(term));
}

export function doesRuleMatchTransaction(
  rule: ClassificationRule,
  tx: Transaction
): boolean {
  if (!rule.enabled) return false;

  const { match } = rule;

  if (match.descriptionContains && match.descriptionContains.trim().length > 0) {
    if (!matchesDescriptionPattern(tx.description, match.descriptionContains)) {
      return false;
    }
  }

  if (match.accountId && tx.accountId !== match.accountId) {
    return false;
  }

  if (match.transactionType && tx.type !== match.transactionType) {
    return false;
  }

  if (typeof match.minAmount === 'number' && !Number.isNaN(match.minAmount)) {
    if (tx.amount < match.minAmount) return false;
  }

  if (typeof match.maxAmount === 'number' && !Number.isNaN(match.maxAmount)) {
    if (tx.amount > match.maxAmount) return false;
  }

  return true;
}

export interface EvaluatedTransactionResult {
  transaction: Transaction;
  matchedRule: ClassificationRule | null;
  changed: boolean;
}

/**
 * Evaluates rules in deterministic priority order (lowest priority number first, tie-broken by rule id).
 * First matching enabled rule applies its actions to the transaction.
 *
 * Fields in `tx.userSetFields` are never changed, and INCOME never receives a bucket.
 * With `buckets`, cashFlowCategory follows the kind of the bucket the rule sets.
 */
export function evaluateRulesForTransaction(
  tx: Transaction,
  rules: ClassificationRule[],
  buckets?: BudgetBucket[]
): EvaluatedTransactionResult {
  const sortedRules = [...rules]
    .filter((r) => r.enabled)
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));

  const matchedRule = sortedRules.find((rule) => doesRuleMatchTransaction(rule, tx)) ?? null;

  if (!matchedRule) {
    return {
      transaction: tx,
      matchedRule: null,
      changed: false,
    };
  }

  const { action } = matchedRule;
  let nextBucketId = tx.bucketId;
  let nextTagIds = tx.tagIds;
  let nextIsInternal = tx.isInternalTransfer;
  let nextIsHidden = tx.isHiddenFromReports;
  let nextCashFlowCategory = tx.cashFlowCategory;
  let changed = false;

  const locked = new Set(tx.userSetFields ?? []);

  if (
    action.setBucketId !== undefined &&
    action.setBucketId !== tx.bucketId &&
    !locked.has('bucketId') &&
    !(tx.type === 'INCOME' && action.setBucketId !== null)
  ) {
    nextBucketId = action.setBucketId;
    changed = true;
  }

  if (action.addTagId && !tx.tagIds.includes(action.addTagId) && !locked.has('tagIds')) {
    nextTagIds = [...tx.tagIds, action.addTagId];
    changed = true;
  }

  if (
    typeof action.markInternalTransfer === 'boolean' &&
    action.markInternalTransfer !== tx.isInternalTransfer &&
    !locked.has('isInternalTransfer')
  ) {
    nextIsInternal = action.markInternalTransfer;
    changed = true;
  }

  if (
    typeof action.markHidden === 'boolean' &&
    action.markHidden !== tx.isHiddenFromReports &&
    !locked.has('isHiddenFromReports')
  ) {
    nextIsHidden = action.markHidden;
    changed = true;
  }

  // The category decides whether money counts as internal, invested or spent, so it must
  // not undo a bucket or an internal flag chosen by the user.
  const requested = action.setCashFlowCategory;
  const categoryLocked =
    requested === 'INTERNAL' ? locked.has('isInternalTransfer') : locked.has('bucketId');
  if (requested !== undefined && !categoryLocked) {
    nextCashFlowCategory = requested;
  }
  const ruleBucket =
    action.setBucketId && nextBucketId === action.setBucketId && !locked.has('bucketId')
      ? buckets?.find((b) => b.id === nextBucketId)
      : undefined;
  if (ruleBucket && tx.type === 'EXPENSE' && !nextIsInternal) {
    if (ruleBucket.kind === 'INVESTMENT') nextCashFlowCategory = 'APORTE';
    else if (nextCashFlowCategory === 'APORTE') nextCashFlowCategory = 'CONSUMPTION';
  }
  if (nextCashFlowCategory !== tx.cashFlowCategory) changed = true;

  if (!changed) {
    return {
      transaction: tx,
      matchedRule,
      changed: false,
    };
  }

  return {
    transaction: {
      ...tx,
      bucketId: nextBucketId,
      tagIds: nextTagIds,
      isInternalTransfer: nextIsInternal,
      isHiddenFromReports: nextIsHidden,
      cashFlowCategory: nextCashFlowCategory,
    },
    matchedRule,
    changed: true,
  };
}

/**
 * Applies all enabled classification rules across a batch of transactions.
 */
export function applyRulesToTransactions(
  transactions: Transaction[],
  rules: ClassificationRule[],
  buckets?: BudgetBucket[]
): ApplyRulesResult {
  const matches: RuleMatchResult[] = [];
  let updatedCount = 0;

  const nextTransactions = transactions.map((tx) => {
    const result = evaluateRulesForTransaction(tx, rules, buckets);
    if (result.matchedRule) {
      matches.push({
        transactionId: tx.id,
        ruleId: result.matchedRule.id,
        ruleName: result.matchedRule.name,
        changed: result.changed,
      });
    }
    if (result.changed) {
      updatedCount += 1;
    }
    return result.transaction;
  });

  return {
    transactions: nextTransactions,
    updatedCount,
    matches,
  };
}

import React from 'react';
import type { FinancialAccount } from '../../domain/types';
import { cn } from '../../utils/format';

export interface ResolvedInstitution {
  institution: string;
  accountLabel: string;
  logoSrc: string | null;
  color: string;
  monogram: string;
  /** Brand color too dark to use as text over the dark theme: filled tile, white monogram. */
  solid?: boolean;
}

function getMonogram(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'FH';
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function stripNoise(value: string): string {
  return value
    .replace(/\bmeu\s*pluggy\b/gi, '')
    .replace(/\(?\s*conta\s+pr[eé]-?paga\s*\)?/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s—–-]+|[\s—–-]+$/g, '')
    .trim();
}

export function resolveInstitutionDisplay(
  rawInstitutionName: string,
  rawAccountName?: string,
  accountType?: FinancialAccount['type'],
  accentColor?: string
): ResolvedInstitution {
  const combined = `${rawInstitutionName ?? ''} ${rawAccountName ?? ''}`.toLowerCase();

  let institution = stripNoise(rawInstitutionName || '');
  let logoSrc: string | null = null;
  let color = accentColor || 'var(--flow-other)';
  // The institution decides first: an account name may mention another bank
  const isCaixa =
    /\bcaixa\b/i.test(rawInstitutionName ?? '') || /\bcaixa econ[oô]mica\b/i.test(combined);

  if (isCaixa) {
    institution = 'Caixa';
    color = '#005CA9';
  } else if (combined.includes('mercado pago') || combined.includes('mercadopago')) {
    institution = 'Mercado Pago';
    logoSrc = '/logos/mercado-pago.png';
    color = '#009EE3';
  } else if (/\brico\b/.test(combined)) {
    institution = 'Rico';
    logoSrc = '/logos/rico.png';
    color = '#FF5500';
  } else if (/\bxp\b/.test(combined)) {
    institution = 'XP';
    color = '#D4AF37';
  } else {
    if (!institution) {
      institution = stripNoise(rawAccountName || '') || 'Instituição';
    }
    const lower = institution.toLowerCase();
    if (!accentColor) {
      if (lower.includes('nubank')) color = '#820AD1';
      else if (lower.includes('inter')) color = '#FF7A00';
      else if (lower.includes('btg')) color = '#1E3A5F';
      else if (lower.includes('itaú') || lower.includes('itau')) color = '#EC7000';
      else if (lower.includes('bradesco')) color = '#CC092F';
      else if (lower.includes('santander')) color = '#EC0000';
      else if (lower.includes('banco do brasil')) color = '#EAB308';
      else if (lower.includes('c6')) color = '#525866';
    }
  }

  let accountLabel = stripNoise(rawAccountName || '');
  if (
    institution === 'Rico' &&
    (!accountLabel || /\bxp\b/i.test(accountLabel))
  ) {
    accountLabel =
      accountType === 'CREDIT_CARD'
        ? 'Cartão Rico'
        : accountLabel.replace(/\bxp\b/gi, 'Rico').trim() || 'Conta Rico';
  }

  if (institution === 'XP' && (!accountLabel || /^xp$/i.test(accountLabel))) {
    accountLabel = accountType === 'CREDIT_CARD' ? 'Cartão XP' : 'Conta XP';
  }

  if (isCaixa && (!accountLabel || /^caixa\b/i.test(accountLabel))) {
    accountLabel = accountType === 'CREDIT_CARD' ? 'Cartão Caixa' : 'Conta Caixa';
  }

  if (institution === 'Mercado Pago') {
    if (accountType === 'CREDIT_CARD') {
      accountLabel = 'Cartão Mercado Pago';
    } else if (!accountLabel || accountLabel.toLowerCase() === 'mercado pago') {
      accountLabel = 'Mercado Pago';
    }
  }

  if (!accountLabel) {
    accountLabel =
      accountType === 'CREDIT_CARD' ? `Cartão ${institution}` : institution;
  }

  return {
    institution,
    accountLabel,
    logoSrc,
    color,
    monogram: isCaixa ? 'CX' : getMonogram(institution),
    ...(isCaixa ? { solid: true } : {}),
  };
}

export interface InstitutionBadgeProps {
  name: string;
  accountName?: string;
  accountType?: FinancialAccount['type'];
  color?: string;
  size?: 'xs' | 'sm' | 'md';
  showLabel?: boolean;
  subtitle?: string;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<InstitutionBadgeProps['size']>, string> = {
  xs: 'h-6 w-6 rounded-[7px] text-xs',
  sm: 'h-8 w-8 rounded-[9px] text-xs',
  md: 'h-10 w-10 rounded-[10px] text-xs',
};

export function InstitutionBadge({
  name,
  accountName,
  accountType,
  color,
  size = 'md',
  showLabel = false,
  subtitle,
  className,
}: InstitutionBadgeProps) {
  const resolved = resolveInstitutionDisplay(name, accountName, accountType, color);

  const iconEl = resolved.logoSrc ? (
    <div
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden border border-[var(--border-default)] bg-white select-none',
        SIZE_CLASSES[size],
        !showLabel && className
      )}
    >
      <img
        src={resolved.logoSrc}
        alt={resolved.institution}
        className="h-full w-full object-cover"
        loading="lazy"
      />
    </div>
  ) : (
    <div
      style={
        resolved.solid
          ? { backgroundColor: resolved.color, borderColor: resolved.color, color: '#FFFFFF' }
          : {
              backgroundColor: `color-mix(in srgb, ${resolved.color} 16%, transparent)`,
              borderColor: `color-mix(in srgb, ${resolved.color} 34%, transparent)`,
              // Pulled towards the ink so dark brands stay readable over the dark theme
              color: `color-mix(in srgb, ${resolved.color} 55%, var(--text-primary))`,
            }
      }
      className={cn(
        'inline-flex shrink-0 items-center justify-center border font-mono-num font-semibold tracking-tight select-none',
        SIZE_CLASSES[size],
        !showLabel && className
      )}
      aria-hidden="true"
    >
      {resolved.monogram}
    </div>
  );

  if (!showLabel) {
    return iconEl;
  }

  const displayPrimary =
    accountType === 'CREDIT_CARD' && resolved.institution === 'Mercado Pago'
      ? 'Cartão Mercado Pago'
      : resolved.institution;

  const displaySecondary =
    subtitle !== undefined
      ? subtitle
      : resolved.accountLabel !== displayPrimary
        ? resolved.accountLabel
        : undefined;

  return (
    <div className={cn('inline-flex min-w-0 items-center gap-2', className)}>
      {iconEl}
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-xs font-medium text-[var(--text-primary)]">
          {displayPrimary}
        </span>
        {displaySecondary && (
          <span className="truncate text-xs text-[var(--text-tertiary)]">
            {displaySecondary}
          </span>
        )}
      </div>
    </div>
  );
}

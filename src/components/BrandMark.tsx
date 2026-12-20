'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useClientBrand } from '@/src/hooks/useSession';

/**
 * Castello Development's logos (castello branch), served from `public/brand/`.
 * They replace the logo uploaded to the backend (`/branding`).
 */
const CASTELLO_LOGOS = {
  /** The shield alone, for square spaces such as printed receipts. */
  mark: '/brand/castello-mark.png',
  /** The shield with "Castello Development", for the header and full pages. */
  wordmark: '/brand/castello-logo.png',
} as const;

const CASTELLO_NAME = 'Castello Development';

type BrandMarkProps = {
  /** Classes for the logo image. */
  className?: string;
  /** Classes for the name, shown if the logo can't be loaded. */
  textClassName?: string;
  /** The shield alone (default) or the shield with the name. */
  variant?: keyof typeof CASTELLO_LOGOS;
};

/** Castello Development's logo, or the client's name if it can't be loaded. */
export default function BrandMark({ className, textClassName, variant = 'mark' }: BrandMarkProps) {
  const t = useTranslations('common');
  const { name } = useClientBrand();
  const [logoFailed, setLogoFailed] = useState(false);

  if (!logoFailed) {
    // A plain image: the print layouts need it in the page as it is, without
    // next/image's wrapper and lazy loading.
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={CASTELLO_LOGOS[variant]}
        alt={CASTELLO_NAME}
        className={className}
        onError={() => setLogoFailed(true)}
      />
    );
  }

  return <span className={textClassName}>{name ?? t('appName')}</span>;
}

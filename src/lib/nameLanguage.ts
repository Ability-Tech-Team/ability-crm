/**
 * A definition's English and Arabic names, each in its own language (QA
 * CRM-015): the English list shows `en_name`, the Arabic interface `ar_name`.
 * Besides the language's letters, a name may hold digits, spaces, and common
 * punctuation (`- & . , ' ( ) /`, and `،` in Arabic), with at least one letter.
 * Anything else, such as the other language's letters or a tag, is refused.
 */
export type NameLanguage = 'en' | 'ar';

const PUNCTUATION = String.raw` \-&.,'()/`;

const NAME_PATTERNS: Record<NameLanguage, RegExp> = {
  en: new RegExp(String.raw`^(?=.*[A-Za-z])[A-Za-z0-9${PUNCTUATION}]+$`),
  // Letters (ء to غ, ـ to ي), diacritics (to U+065F), Arabic-Indic digits,
  // and the Arabic comma.
  ar: new RegExp(
    String.raw`^(?=.*[ء-ي])[ء-غـ-ٟ٠-٩،0-9${PUNCTUATION}]+$`,
  ),
};

/** Whether a name is in its language. An empty one passes: `required` checks that. */
export function isNameInLanguage(value: string, language: NameLanguage): boolean {
  const name = value.trim();
  return !name || NAME_PATTERNS[language].test(name);
}

/** The `form` message for a name in the wrong language. */
export const NAME_LANGUAGE_MESSAGE_KEYS: Record<NameLanguage, string> = {
  en: 'enNameLanguage',
  ar: 'arNameLanguage',
};

/** The input attributes that let each name type in its own direction. */
export function nameInputAttributes(language: NameLanguage) {
  return { lang: language, dir: language === 'ar' ? 'rtl' : 'ltr' } as const;
}

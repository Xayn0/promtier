// The languages "Your language" mode offers, kept as data (like examples.ts).
//
// `lang` and `dir` go straight onto the text boxes:
// - lang="de" tells the browser the text is German, so spellcheck uses a German dictionary
//   (and screen readers pronounce it as German).
// - dir="ltr" / dir="rtl" sets the writing direction. Arabic is right-to-left, so its box gets
//   dir="rtl": the text starts at the right edge and the cursor moves leftwards.
//
// Adding Arabic later takes four things:
// 1. Here: set `available: true` on the Arabic entry (and give it a placeholder and label).
// 2. index.html: load the Arabic font (the --font-arabic token in index.css names it).
// 3. api/schemas.py `Language` and frontend/src/types.ts `Language`: add 'ar' to both, and
//    LANGUAGE_NAMES in api/engine.py.
// 4. api/prompts/translate.md: make sure the translate prompt covers Arabic.
// The layout already uses logical CSS properties (see index.css), so it mirrors on its own.

import type { Language } from '../types.ts'

interface LanguageBase {
  name: string // in English, for labels
  nativeName: string // in the language itself
  dir: 'ltr' | 'rtl'
}

// Either usable now (with everything the input needs), or listed as "coming soon". The
// `available` flag tells TypeScript which one it is, so only real API languages get sent.
export type LanguageOption =
  | (LanguageBase & { available: true; code: Language; inputLabel: string; placeholder: string })
  | (LanguageBase & { available: false; code: string })

export const LANGUAGES: LanguageOption[] = [
  {
    code: 'de',
    name: 'German',
    nativeName: 'Deutsch',
    dir: 'ltr',
    available: true,
    inputLabel: 'Describe what you want, in German',
    placeholder: 'z. B. Schreib eine freundliche E-Mail an meinen Vermieter wegen der kaputten Heizung.',
  },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', dir: 'rtl', available: false },
]

export const DEFAULT_LANGUAGE = 'de' satisfies Language

// The English preview is always left-to-right English.
export const ENGLISH = { lang: 'en', dir: 'ltr' } as const

// English as a choice in Hybrid's language switch (English needs no translation).
export const ENGLISH_OPTION = {
  code: 'en',
  name: 'English',
  nativeName: 'English',
  dir: 'ltr',
  available: true,
} as const

export function languageByCode(code: Language) {
  return LANGUAGES.find((l): l is Extract<LanguageOption, { available: true }> => l.available && l.code === code)!
}

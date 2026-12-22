import { UI_TRANSLATIONS } from './uiTranslations.ts';
import { createContext, useContext } from 'react';

export type VowLanguage = { code: string; name: string; nativeName: string };

export const VOW_LANGUAGES: VowLanguage[] = [
  { code: 'af', name: 'Afrikaans', nativeName: 'Afrikaans' },
  { code: 'ak', name: 'Akan', nativeName: 'Akan' },
  { code: 'sq', name: 'Albanian', nativeName: 'Shqip' },
  { code: 'am', name: 'Amharic', nativeName: 'አማርኛ' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  { code: 'hy', name: 'Armenian', nativeName: 'Հայերեն' },
  { code: 'as', name: 'Assamese', nativeName: 'অসমীয়া' },
  { code: 'ay', name: 'Aymara', nativeName: 'Aymar aru' },
  { code: 'az', name: 'Azerbaijani', nativeName: 'Azərbaycanca' },
  { code: 'eu', name: 'Basque', nativeName: 'Euskara' },
  { code: 'be', name: 'Belarusian', nativeName: 'Беларуская' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা' },
  { code: 'bs', name: 'Bosnian', nativeName: 'Bosanski' },
  { code: 'bg', name: 'Bulgarian', nativeName: 'Български' },
  { code: 'my', name: 'Burmese', nativeName: 'မြန်မာ' },
  { code: 'ca', name: 'Catalan', nativeName: 'Català' },
  { code: 'ceb', name: 'Cebuano', nativeName: 'Cebuano' },
  { code: 'zh', name: 'Chinese', nativeName: '中文' },
  { code: 'co', name: 'Corsican', nativeName: 'Corsu' },
  { code: 'hr', name: 'Croatian', nativeName: 'Hrvatski' },
  { code: 'cs', name: 'Czech', nativeName: 'Čeština' },
  { code: 'da', name: 'Danish', nativeName: 'Dansk' },
  { code: 'dv', name: 'Divehi', nativeName: 'ދިވެހި' },
  { code: 'nl', name: 'Dutch', nativeName: 'Nederlands' },
  { code: 'dz', name: 'Dzongkha', nativeName: 'རྫོང་ཁ' },
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'eo', name: 'Esperanto', nativeName: 'Esperanto' },
  { code: 'et', name: 'Estonian', nativeName: 'Eesti' },
  { code: 'ee', name: 'Ewe', nativeName: 'Eʋegbe' },
  { code: 'fo', name: 'Faroese', nativeName: 'Føroyskt' },
  { code: 'fj', name: 'Fijian', nativeName: 'Vosa Vakaviti' },
  { code: 'fi', name: 'Finnish', nativeName: 'Suomi' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'fy', name: 'Frisian', nativeName: 'Frysk' },
  { code: 'ff', name: 'Fulah', nativeName: 'Fulfulde' },
  { code: 'gl', name: 'Galician', nativeName: 'Galego' },
  { code: 'lg', name: 'Ganda', nativeName: 'Luganda' },
  { code: 'ka', name: 'Georgian', nativeName: 'ქართული' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'el', name: 'Greek', nativeName: 'Ελληνικά' },
  { code: 'gn', name: 'Guarani', nativeName: 'Guaraní' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી' },
  { code: 'ht', name: 'Haitian Creole', nativeName: 'Kreyòl Ayisyen' },
  { code: 'ha', name: 'Hausa', nativeName: 'Hausa' },
  { code: 'haw', name: 'Hawaiian', nativeName: 'ʻŌlelo Hawaiʻi' },
  { code: 'he', name: 'Hebrew', nativeName: 'עברית' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'hu', name: 'Hungarian', nativeName: 'Magyar' },
  { code: 'is', name: 'Icelandic', nativeName: 'Íslenska' },
  { code: 'ig', name: 'Igbo', nativeName: 'Igbo' },
  { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  { code: 'ia', name: 'Interlingua', nativeName: 'Interlingua' },
  { code: 'ga', name: 'Irish', nativeName: 'Gaeilge' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語' },
  { code: 'jv', name: 'Javanese', nativeName: 'Basa Jawa' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  { code: 'kk', name: 'Kazakh', nativeName: 'Қазақша' },
  { code: 'km', name: 'Khmer', nativeName: 'ខ្មែរ' },
  { code: 'rw', name: 'Kinyarwanda', nativeName: 'Kinyarwanda' },
  { code: 'ko', name: 'Korean', nativeName: '한국어' },
  { code: 'ku', name: 'Kurdish', nativeName: 'Kurdî' },
  { code: 'ky', name: 'Kyrgyz', nativeName: 'Кыргызча' },
  { code: 'lo', name: 'Lao', nativeName: 'ລາວ' },
  { code: 'la', name: 'Latin', nativeName: 'Latina' },
  { code: 'lv', name: 'Latvian', nativeName: 'Latviešu' },
  { code: 'ln', name: 'Lingala', nativeName: 'Lingála' },
  { code: 'lt', name: 'Lithuanian', nativeName: 'Lietuvių' },
  { code: 'lb', name: 'Luxembourgish', nativeName: 'Lëtzebuergesch' },
  { code: 'mk', name: 'Macedonian', nativeName: 'Македонски' },
  { code: 'mg', name: 'Malagasy', nativeName: 'Malagasy' },
  { code: 'ms', name: 'Malay', nativeName: 'Bahasa Melayu' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം' },
  { code: 'mt', name: 'Maltese', nativeName: 'Malti' },
  { code: 'mi', name: 'Māori', nativeName: 'Māori' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी' },
  { code: 'mn', name: 'Mongolian', nativeName: 'Монгол' },
  { code: 'ne', name: 'Nepali', nativeName: 'नेपाली' },
  { code: 'no', name: 'Norwegian', nativeName: 'Norsk' },
  { code: 'ny', name: 'Nyanja', nativeName: 'Chichewa' },
  { code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ' },
  { code: 'om', name: 'Oromo', nativeName: 'Afaan Oromoo' },
  { code: 'ps', name: 'Pashto', nativeName: 'پښتو' },
  { code: 'fa', name: 'Persian', nativeName: 'فارسی' },
  { code: 'pl', name: 'Polish', nativeName: 'Polski' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ' },
  { code: 'qu', name: 'Quechua', nativeName: 'Runa Simi' },
  { code: 'ro', name: 'Romanian', nativeName: 'Română' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  { code: 'sm', name: 'Samoan', nativeName: 'Gagana Samoa' },
  { code: 'sa', name: 'Sanskrit', nativeName: 'संस्कृतम्' },
  { code: 'gd', name: 'Scottish Gaelic', nativeName: 'Gàidhlig' },
  { code: 'sr', name: 'Serbian', nativeName: 'Српски' },
  { code: 'sn', name: 'Shona', nativeName: 'ChiShona' },
  { code: 'sd', name: 'Sindhi', nativeName: 'سنڌي' },
  { code: 'si', name: 'Sinhala', nativeName: 'සිංහල' },
  { code: 'sk', name: 'Slovak', nativeName: 'Slovenčina' },
  { code: 'sl', name: 'Slovenian', nativeName: 'Slovenščina' },
  { code: 'so', name: 'Somali', nativeName: 'Soomaali' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'su', name: 'Sundanese', nativeName: 'Basa Sunda' },
  { code: 'sw', name: 'Swahili', nativeName: 'Kiswahili' },
  { code: 'sv', name: 'Swedish', nativeName: 'Svenska' },
  { code: 'tl', name: 'Tagalog', nativeName: 'Tagalog' },
  { code: 'tg', name: 'Tajik', nativeName: 'Тоҷикӣ' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்' },
  { code: 'tt', name: 'Tatar', nativeName: 'Татарча' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు' },
  { code: 'th', name: 'Thai', nativeName: 'ไทย' },
  { code: 'bo', name: 'Tibetan', nativeName: 'བོད་ཡིག' },
  { code: 'ti', name: 'Tigrinya', nativeName: 'ትግርኛ' },
  { code: 'to', name: 'Tongan', nativeName: 'Lea Faka-Tonga' },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
  { code: 'tk', name: 'Turkmen', nativeName: 'Türkmençe' },
  { code: 'uk', name: 'Ukrainian', nativeName: 'Українська' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو' },
  { code: 'ug', name: 'Uyghur', nativeName: 'ئۇيغۇرچە' },
  { code: 'uz', name: 'Uzbek', nativeName: 'Oʻzbek' },
  { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { code: 'cy', name: 'Welsh', nativeName: 'Cymraeg' },
  { code: 'wo', name: 'Wolof', nativeName: 'Wolof' },
  { code: 'xh', name: 'Xhosa', nativeName: 'isiXhosa' },
  { code: 'yi', name: 'Yiddish', nativeName: 'ייִדיש' },
  { code: 'yo', name: 'Yoruba', nativeName: 'Yorùbá' },
  { code: 'zu', name: 'Zulu', nativeName: 'isiZulu' },
];

export const LANGUAGE_STORAGE_KEY = 'vow:language';
export const languageName = (code: string) => VOW_LANGUAGES.find((language) => language.code === code)?.name || code;
export const LanguageContext = createContext<string>('en');
export function useLanguage(): SupportedLanguage { return normalizeSupportedLanguage(useContext(LanguageContext)); }


export type SupportedLanguage = 'en' | 'sw' | 'fr' | 'ar' | 'es';

export const SUPPORTED_VOW_LANGUAGES: VowLanguage[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'sw', name: 'Swahili', nativeName: 'Kiswahili' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
];

const SUPPORTED_LANGUAGE_CODES = new Set<string>(SUPPORTED_VOW_LANGUAGES.map((item) => item.code));
const UI_TRANSLATION_CATALOG = UI_TRANSLATIONS as Record<SupportedLanguage, Record<string, string>>;
let activeLanguage: SupportedLanguage = 'en';

export function isSupportedLanguage(value: unknown): value is SupportedLanguage {
  return typeof value === 'string' && SUPPORTED_LANGUAGE_CODES.has(value);
}

export function normalizeSupportedLanguage(value: unknown): SupportedLanguage {
  return isSupportedLanguage(value) ? value : 'en';
}

export function getStoredLanguage(): SupportedLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    return normalizeSupportedLanguage(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return 'en';
  }
}

export function getLanguageDirection(language: string): 'rtl' | 'ltr' {
  return language === 'ar' ? 'rtl' : 'ltr';
}

export function getIntlLocale(language: SupportedLanguage = activeLanguage): string {
  const locales: Record<SupportedLanguage, string> = {
    en: 'en-GB',
    sw: 'sw-TZ',
    fr: 'fr-FR',
    ar: 'ar',
    es: 'es-ES',
  };
  return locales[language];
}

export function setActiveLanguage(language: SupportedLanguage): void {
  activeLanguage = language;
}

export function getActiveLanguage(): SupportedLanguage {
  return activeLanguage;
}

function normalizeUiText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function translateUiText(language: SupportedLanguage, value: string): string {
  if (language === 'en') return value;
  const key = normalizeUiText(value);
  return UI_TRANSLATION_CATALOG[language]?.[key] || value;
}

type TranslationSnapshot = { source: string; rendered: string };
const translatedTextNodes = new WeakMap<Text, TranslationSnapshot>();
const translatedAttributes = new WeakMap<Element, Map<string, TranslationSnapshot>>();
const TRANSLATABLE_ATTRIBUTES = ['aria-label', 'aria-description', 'placeholder', 'title', 'alt', 'label'] as const;
const SKIPPED_TRANSLATION_ELEMENTS = 'script,style,svg,pre,code,[contenteditable="true"],[data-i18n-ignore]';
const SKIPPED_TRANSLATION_TEXT_ELEMENTS = 'script,style,svg,textarea,input,pre,code,[contenteditable="true"],[data-i18n-ignore]';

function preserveTextSpacing(source: string, translated: string): string {
  const leading = source.match(/^\s*/)?.[0] || '';
  const trailing = source.match(/\s*$/)?.[0] || '';
  return leading + translated + trailing;
}

/**
 * Translate the existing React-rendered interface without changing user data.
 * Source text is retained in WeakMaps so language changes and React updates
 * always translate from the original English copy, never from a prior translation.
 */
export function installUiLocalization(root: HTMLElement, language: SupportedLanguage): () => void {
  const translateTextNode = (node: Text) => {
    const parent = node.parentElement;
    if (!parent || parent.closest(SKIPPED_TRANSLATION_TEXT_ELEMENTS)) return;
    const current = node.nodeValue || '';
    const previous = translatedTextNodes.get(node);
    const source = previous && current === previous.rendered ? previous.source : current;
    const key = normalizeUiText(source);
    if (!key) return;
    const translated = UI_TRANSLATION_CATALOG[language]?.[key] || key;
    const rendered = preserveTextSpacing(source, translated);
    translatedTextNodes.set(node, { source, rendered });
    if (rendered !== current) node.nodeValue = rendered;
  };

  const translateElementAttributes = (element: Element) => {
    if (element.matches(SKIPPED_TRANSLATION_ELEMENTS)) return;
    let snapshots = translatedAttributes.get(element);
    if (!snapshots) {
      snapshots = new Map<string, TranslationSnapshot>();
      translatedAttributes.set(element, snapshots);
    }
    for (const attribute of TRANSLATABLE_ATTRIBUTES) {
      const current = element.getAttribute(attribute);
      if (current === null) continue;
      const previous = snapshots.get(attribute);
      const source = previous && current === previous.rendered ? previous.source : current;
      const key = normalizeUiText(source);
      if (!key) continue;
      const rendered = UI_TRANSLATION_CATALOG[language]?.[key] || source;
      snapshots.set(attribute, { source, rendered });
      if (rendered !== current) element.setAttribute(attribute, rendered);
    }
  };

  const translateTree = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      translateTextNode(node as Text);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    if (element.matches(SKIPPED_TRANSLATION_ELEMENTS)) return;
    translateElementAttributes(element);
    if (element.matches('input,textarea')) return;
    for (const child of Array.from(element.childNodes)) translateTree(child);
  };

  translateTree(root);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'characterData') {
        if (record.target.nodeType === Node.TEXT_NODE) translateTextNode(record.target as Text);
      } else if (record.type === 'attributes' && record.target.nodeType === Node.ELEMENT_NODE) {
        translateElementAttributes(record.target as Element);
      } else if (record.type === 'childList') {
        for (const node of Array.from(record.addedNodes)) translateTree(node);
      }
    }
  });
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [...TRANSLATABLE_ATTRIBUTES],
  });
  return () => observer.disconnect();
}

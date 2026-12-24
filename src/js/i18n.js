// === I18N MODULE ===
// Locale resolution, message lookup and DOM translation.
// Catalog: src/i18n/config.json + src/i18n/<locale>.json. The build embeds
// both as I18N_CONFIG / I18N_MESSAGES; the source dev mode fetches them.
// Precedence: ?lang= > localStorage 'app:locale' > navigator.language >
// defaultLocale (declarative, currently pt-BR).

const I18N_STORAGE_KEY = STORAGE_NAMESPACE + 'locale';
const I18N_SYSTEM_PREF = 'system';
const I18N_PLURAL_CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other'];

let _i18nMessages = null;
let _i18nConfig = null;
let _currentLocale = null;
let _currentLocalePref = I18N_SYSTEM_PREF;
let _i18nInitialized = false;

function getI18nMessages() {
  if (!_i18nMessages) {
    let injected = null;
    if (typeof I18N_MESSAGES !== 'undefined' && I18N_MESSAGES) injected = I18N_MESSAGES;
    else if (typeof window !== 'undefined' && window.I18N_MESSAGES) injected = window.I18N_MESSAGES;
    _i18nMessages = injected || {};
  }
  return _i18nMessages;
}

function getI18nConfig() {
  if (!_i18nConfig) {
    let injected = null;
    if (typeof I18N_CONFIG !== 'undefined' && I18N_CONFIG) injected = I18N_CONFIG;
    else if (typeof window !== 'undefined' && window.I18N_CONFIG) injected = window.I18N_CONFIG;
    _i18nConfig = injected || {
      defaultLocale: 'pt-BR',
      locales: Object.keys(getI18nMessages()),
    };
  }
  return _i18nConfig;
}

function getI18nLocales() {
  const config = getI18nConfig();
  if (Array.isArray(config.locales) && config.locales.length > 0) return config.locales.slice();
  return Object.keys(getI18nMessages());
}

function normalizeSupportedLocale(value, locales = getI18nLocales()) {
  if (typeof value !== 'string') return null;
  const lower = value.toLowerCase();
  return locales.find((locale) => locale.toLowerCase() === lower) || null;
}

function normalizeLocalePref(value, locales = getI18nLocales()) {
  if (value === I18N_SYSTEM_PREF) return I18N_SYSTEM_PREF;
  return normalizeSupportedLocale(value, locales) || I18N_SYSTEM_PREF;
}

function getDefaultLocale() {
  const locales = getI18nLocales();
  const config = getI18nConfig();
  return normalizeSupportedLocale(config.defaultLocale, locales) || locales[0] || 'pt-BR';
}

function readLocalePref() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return I18N_SYSTEM_PREF;
    return normalizeLocalePref(localStorage.getItem(I18N_STORAGE_KEY));
  } catch {
    return I18N_SYSTEM_PREF;
  }
}

function saveLocalePref(pref) {
  const normalized = normalizeLocalePref(pref);
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return false;
    localStorage.setItem(I18N_STORAGE_KEY, normalized);
    return true;
  } catch {
    return false;
  }
}

function readLangParam(search) {
  let query = search;
  if (query === undefined) {
    if (typeof location !== 'undefined' && location && typeof location.search === 'string') {
      query = location.search;
    } else {
      return { present: false, value: null };
    }
  }
  if (typeof query !== 'string') return { present: false, value: null };
  const match = /(?:^|[?&])lang=([^&#]*)/.exec(query);
  if (!match) return { present: false, value: null };
  let value = match[1].replace(/\+/g, ' ');
  try {
    value = decodeURIComponent(value);
  } catch {
    // keep the raw value; it will simply fail the locale lookup
  }
  return { present: true, value };
}

function matchBrowserLocale(language, locales = getI18nLocales()) {
  if (typeof language !== 'string' || !language) return null;
  const exact = normalizeSupportedLocale(language, locales);
  if (exact) return exact;
  const primary = language.toLowerCase().split('-')[0];
  return locales.find((locale) => locale.toLowerCase().split('-')[0] === primary) || null;
}

// Pure resolution for a page load: URL > stored preference > browser > default.
// Any explicit ?lang=, valid or not, resolves without consulting the rest.
function resolveLocale(options = {}) {
  const locales = Array.isArray(options.locales) ? options.locales : getI18nLocales();
  const requestedDefault = options.defaultLocale !== undefined
    ? options.defaultLocale
    : getDefaultLocale();
  const defaultLocale = normalizeSupportedLocale(requestedDefault, locales) || locales[0] || 'pt-BR';

  const langParam = readLangParam(options.search);
  if (langParam.present) {
    return normalizeSupportedLocale(langParam.value, locales) || defaultLocale;
  }

  const rawPref = options.pref !== undefined ? options.pref : readLocalePref();
  const pref = normalizeLocalePref(rawPref, locales);
  if (pref !== I18N_SYSTEM_PREF) return pref;

  const browserLanguage = options.browserLanguage !== undefined
    ? options.browserLanguage
    : (typeof navigator !== 'undefined' && navigator ? navigator.language : '');
  return matchBrowserLocale(browserLanguage, locales) || defaultLocale;
}

function getCurrentLocale() {
  return _currentLocale || getDefaultLocale();
}

function lookupI18nRaw(messages, locale, key) {
  if (!messages || !locale || typeof key !== 'string') return undefined;
  let value = messages[locale];
  const parts = key.split('.');
  for (const part of parts) {
    if (value === null || typeof value !== 'object' || !Object.prototype.hasOwnProperty.call(value, part)) {
      return undefined;
    }
    value = value[part];
  }
  return value;
}

// Values may be plain strings, plural objects (one/other/...) or gender
// variants (male/female). params.count drives Intl.PluralRules; params.gender
// picks an explicit variant.
function selectMessageVariant(value, params, locale) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return null;

  if (params && typeof params.gender === 'string' && typeof value[params.gender] === 'string') {
    return value[params.gender];
  }

  const hasPlural = I18N_PLURAL_CATEGORIES.some((category) => typeof value[category] === 'string');
  if (hasPlural) {
    let category = 'other';
    const rawCount = params && params.count !== undefined ? Number(params.count) : NaN;
    if (Number.isFinite(rawCount) && typeof Intl !== 'undefined' && typeof Intl.PluralRules === 'function') {
      try {
        category = new Intl.PluralRules(locale || getCurrentLocale()).select(rawCount);
      } catch {
        category = 'other';
      }
    }
    if (typeof value[category] === 'string') return value[category];
    if (typeof value.other === 'string') return value.other;
  }
  return null;
}

function interpolateI18n(template, params) {
  if (!params || typeof template !== 'string') return template;
  return template.replace(/\{(\w+)\}/g, (match, name) => {
    if (!Object.prototype.hasOwnProperty.call(params, name)) return match;
    const value = params[name];
    return value === undefined || value === null ? match : String(value);
  });
}

function resolveI18nMessage(key, params) {
  const messages = getI18nMessages();
  const locale = getCurrentLocale();
  const defaultLocale = getDefaultLocale();
  const chain = locale === defaultLocale ? [locale] : [locale, defaultLocale];
  for (const candidate of chain) {
    const raw = lookupI18nRaw(messages, candidate, key);
    const text = selectMessageVariant(raw, params, candidate);
    if (typeof text === 'string') return interpolateI18n(text, params);
  }
  return key;
}

function t(key, params = {}) {
  return resolveI18nMessage(key, params);
}

// Resolves a message key, falling back to literal text when the catalog is not
// available (e.g. boot failed before initI18n loaded it).
function tOr(key, fallback, params = {}) {
  if (hasI18nMessage(key)) return t(key, params);
  return interpolateI18n(fallback !== undefined ? fallback : key, params);
}

function hasI18nMessage(key) {
  const messages = getI18nMessages();
  const locale = getCurrentLocale();
  const defaultLocale = getDefaultLocale();
  return lookupI18nRaw(messages, locale, key) !== undefined
    || lookupI18nRaw(messages, defaultLocale, key) !== undefined;
}

// Translates a domain error (err.code + optional err.params); unknown errors
// keep their original message for debugging.
function translateError(err) {
  if (err && typeof err.code === 'string') {
    const key = `errors.${err.code}`;
    if (hasI18nMessage(key)) return t(key, err.params || {});
  }
  return err && err.message ? err.message : String(err);
}

// ---- DOM application ----

function applyI18nAttributes(el) {
  const spec = el.getAttribute ? el.getAttribute('data-i18n-attr') : null;
  if (!spec) return;
  spec.split(';').forEach((entry) => {
    const sep = entry.indexOf(':');
    if (sep <= 0) return;
    const attr = entry.slice(0, sep).trim();
    const key = entry.slice(sep + 1).trim();
    if (attr && key) el.setAttribute(attr, t(key));
  });
}

function applyTranslations() {
  if (typeof document === 'undefined' || !document) return;
  if (document.documentElement) document.documentElement.lang = getCurrentLocale();
  if (typeof document.querySelectorAll !== 'function') return;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.getAttribute('data-i18n'));
  });
  document.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    applyI18nAttributes(el);
  });
}

function syncLanguageUi() {
  if (typeof document === 'undefined' || !document || typeof document.getElementById !== 'function') return;
  const control = document.getElementById('language-switch');
  if (control) control.hidden = false;
  const prefs = [I18N_SYSTEM_PREF, ...getI18nLocales()];
  for (const pref of prefs) {
    const input = document.getElementById(`locale-${pref}`);
    if (input) input.checked = pref === _currentLocalePref;
  }
}

function resolveLocaleForPref(pref) {
  const normalized = normalizeLocalePref(pref);
  if (normalized !== I18N_SYSTEM_PREF) return normalized;
  const browserLanguage = typeof navigator !== 'undefined' && navigator ? navigator.language : '';
  return matchBrowserLocale(browserLanguage) || getDefaultLocale();
}

// Live switch from the header: the explicit choice applies immediately,
// persists, updates the static DOM and re-renders the current screen without
// reloading (the unlocked vault session stays in memory).
function setLocalePref(pref, { persist = false } = {}) {
  _currentLocalePref = normalizeLocalePref(pref);
  _currentLocale = resolveLocaleForPref(_currentLocalePref);
  if (persist) saveLocalePref(_currentLocalePref);
  try {
    applyTranslations();
    syncLanguageUi();
    if (typeof renderApp === 'function') renderApp();
  } catch (err) {
    if (typeof reportUnexpectedError === 'function') reportUnexpectedError(err, 'render');
    else throw err;
  }
  return _currentLocale;
}

async function loadI18nCatalog() {
  if (Object.keys(getI18nMessages()).length > 0) return;
  if (typeof fetch !== 'function') return;
  const configResponse = await fetch('i18n/config.json');
  if (!configResponse.ok) throw new Error('i18n: failed to load config');
  const config = await configResponse.json();
  const messages = {};
  for (const locale of config.locales || []) {
    const response = await fetch(`i18n/${locale}.json`);
    if (!response.ok) throw new Error(`i18n: failed to load ${locale}`);
    messages[locale] = await response.json();
  }
  _i18nConfig = config;
  _i18nMessages = messages;
}

async function initI18n() {
  await loadI18nCatalog();
  _currentLocalePref = readLocalePref();
  _currentLocale = resolveLocale();
  applyTranslations();
  syncLanguageUi();

  if (!_i18nInitialized && typeof document !== 'undefined' && document) {
    _i18nInitialized = true;
    const prefs = [I18N_SYSTEM_PREF, ...getI18nLocales()];
    for (const pref of prefs) {
      const input = typeof document.getElementById === 'function'
        ? document.getElementById(`locale-${pref}`)
        : null;
      if (!input || typeof input.addEventListener !== 'function') continue;
      input.addEventListener('change', () => {
        if (!input.checked) return;
        try {
          setLocalePref(pref, { persist: true });
        } catch (err) {
          if (typeof reportUnexpectedError === 'function') reportUnexpectedError(err, 'render');
        }
      });
    }
  }
  return _currentLocale;
}

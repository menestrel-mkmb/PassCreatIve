// Demo-only seeder, inlined in dist/vault/demo.html before the theme boot script.
// Writes the initial template under the demo namespace only when no demo vault
// exists. ?reset=1 clears demo_app:* keys and reseeds; ?lang= selects which
// localized template to seed on a fresh/reset demo.
(function () {
  var NS = window.__PASSCREATIVE_STORAGE_NAMESPACE__ || 'app:';
  var VAULT_PREFIX = NS + 'v:';
  var TEMPLATE = window.__PASSCREATIVE_DEMO_TEMPLATE__ || {};

  function demoKeys() {
    var keys = [];
    for (var i = 0; i < localStorage.length; i++) {
      var key = localStorage.key(i);
      if (key && key.indexOf(NS) === 0) keys.push(key);
    }
    return keys;
  }

  function hasVaultData() {
    return demoKeys().some(function (key) {
      return key.indexOf(VAULT_PREFIX) === 0;
    });
  }

  function readParams() {
    var params = {};
    String(location.search || '').replace(/^\?/, '').split('&').forEach(function (pair) {
      if (!pair) return;
      var parts = pair.split('=');
      var key = decodeURIComponent(parts[0] || '');
      var value = decodeURIComponent((parts[1] || '').replace(/\+/g, ' '));
      params[key] = value;
    });
    return params;
  }

  function resolveLocale(params) {
    var requested = String(params.lang || '').toLowerCase();
    var locales = Object.keys(TEMPLATE);
    for (var i = 0; i < locales.length; i++) {
      if (locales[i].toLowerCase() === requested) return locales[i];
    }
    return locales.indexOf('pt-BR') >= 0 ? 'pt-BR' : (locales[0] || 'pt-BR');
  }

  function seedVaults(locale) {
    (TEMPLATE[locale] || []).forEach(function (vault) {
      localStorage.setItem(VAULT_PREFIX + vault.id + ':meta', vault.meta);
      localStorage.setItem(VAULT_PREFIX + vault.id + ':phases_obf', vault.phases_obf);
      localStorage.setItem(VAULT_PREFIX + vault.id + ':salt', vault.salt);
      localStorage.setItem(VAULT_PREFIX + vault.id + ':vault', vault.vault);
    });
  }

  function seedDefaults(locale) {
    if (localStorage.getItem(NS + 'theme') === null) localStorage.setItem(NS + 'theme', 'dark');
    if (localStorage.getItem(NS + 'locale') === null) localStorage.setItem(NS + 'locale', locale);
  }

  var params = readParams();
  var locale = resolveLocale(params);
  if (params.reset !== undefined) {
    demoKeys().forEach(function (key) {
      localStorage.removeItem(key);
    });
  }
  if (!hasVaultData()) seedVaults(locale);
  seedDefaults(locale);
})();

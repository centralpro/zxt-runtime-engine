// Run with: node --test tests/theme.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { join } = require('node:path');
const source = readFileSync(join(__dirname, '../static/js/daynight.js'), 'utf8');
function boot({ saved = null, dark = false, blocked = false } = {}) {
  const events = {}, handlers = {};
  const media = { matches: dark, addEventListener: (_, fn) => { handlers.system = fn; } };
  const control = { value: '', addEventListener: (_, fn) => { handlers.select = fn; } };
  const root = { dataset: {} };
  const store = new Map(saved ? [['zxt:theme', saved]] : []);
  runInNewContext(source, {
    document: { documentElement: root, querySelectorAll: selector => selector === '[data-theme-select]' ? [control] : [] },
    window: { matchMedia: () => media, dispatchEvent: () => {}, addEventListener: (name, fn) => { events[name] = fn; } },
    localStorage: { getItem: key => { if (blocked) throw Error(); return store.get(key); }, setItem: (key, value) => { if (blocked) throw Error(); store.set(key, value); } },
    CustomEvent: class {},
  });
  return { root, control, media, store, events, handlers };
}
test('system preference follows OS changes', () => {
  const env = boot({ dark: true });
  assert.equal(env.root.dataset.theme, 'night');
  env.media.matches = false; env.handlers.system();
  assert.equal(env.root.dataset.theme, 'day');
});
test('explicit preference survives OS changes and is saved for later pages', () => {
  const env = boot({ saved: 'day', dark: true });
  assert.equal(env.root.dataset.theme, 'day');
  env.control.value = 'night'; env.handlers.select();
  assert.equal(env.store.get('zxt:theme'), 'night');
  env.media.matches = false; env.handlers.system();
  assert.equal(env.root.dataset.theme, 'night');
  assert.equal(boot({ saved: env.store.get('zxt:theme') }).root.dataset.theme, 'night');
});
test('blocked storage still permits manual switching', () => {
  const env = boot({ blocked: true });
  env.control.value = 'night'; env.handlers.select();
  assert.equal(env.root.dataset.theme, 'night');
});
test('cross-tab changes and clearing storage synchronize theme', () => {
  const env = boot();
  env.events.storage({ key: 'zxt:theme', newValue: 'night' });
  assert.equal(env.control.value, 'night');
  assert.equal(env.root.dataset.theme, 'night');
  env.events.storage({ key: null, newValue: null });
  assert.equal(env.control.value, 'system');
  assert.equal(env.root.dataset.theme, 'day');
});
test('invalid preference falls back to system', () => {
  assert.equal(boot({ saved: 'invalid', dark: true }).root.dataset.theme, 'night');
});

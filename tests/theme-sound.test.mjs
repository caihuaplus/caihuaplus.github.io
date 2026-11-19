import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const layout = fs.readFileSync(new URL('../src/layouts/BaseLayout.astro', import.meta.url), 'utf8');
const scripts = [...layout.matchAll(/<script is:inline>([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length, 2);
const themeScript = scripts[1][1];

function page({ desktop = true, audioFails = false, storedTheme = 'light' } = {}) {
  const handlers = new Map();
  const button = { dataset: {}, addEventListener(type, fn) {
    const list = handlers.get(type) ?? [];
    list.push(fn);
    handlers.set(type, list);
  } };
  const sounds = [];
  const saved = [];
  const root = { dataset: { theme: storedTheme }, animate() {} };
  let transitions = 0;
  class AudioMock {
    constructor(src) {
      if (audioFails === 'load') throw new Error('audio unavailable');
      this.src = src;
      this.plays = 0;
      this.pauses = 0;
      sounds.push(this);
    }
    load() {}
    pause() { this.pauses++; }
    play() {
      this.plays++;
      return audioFails === 'play' ? Promise.reject(new Error('play blocked')) : Promise.resolve();
    }
  }
  const context = {
    document: {
      documentElement: root,
      querySelector: (selector) => selector === '#theme-toggle' ? button : null,
    },
    Audio: AudioMock,
    matchMedia: (query) => ({ matches: query.includes('min-width') ? desktop : false }),
    localStorage: { setItem: (...args) => saved.push(args) },
    Math,
  };
  const run = () => vm.runInNewContext(themeScript, context);
  const click = () => handlers.get('click')?.forEach(fn => fn());
  return { run, click, button, sounds, saved, root, handlers,
    enableTransitions() {
      context.document.startViewTransition = (apply) => {
        transitions++;
        apply();
        return { ready: Promise.resolve() };
      };
    },
    get transitions() { return transitions; },
  };
}

test('desktop click plays once in both directions while preserving the existing theme transition', async () => {
  const p = page();
  p.enableTransitions();
  p.run();
  assert.equal(p.sounds.length, 5);
  assert.ok(p.sounds.every(audio => audio.preload === 'auto' && audio.volume === 0.25));
  assert.equal(p.sounds.reduce((sum, audio) => sum + audio.plays, 0), 0);

  p.click();
  assert.equal(p.root.dataset.theme, 'dark');
  assert.equal(p.sounds.reduce((sum, audio) => sum + audio.plays, 0), 1);
  p.click();
  assert.equal(p.root.dataset.theme, 'light');
  assert.equal(p.sounds.reduce((sum, audio) => sum + audio.plays, 0), 2);
  assert.equal(p.sounds.reduce((sum, audio) => sum + audio.pauses, 0), 1);
  assert.equal(p.transitions, 2);
  assert.deepEqual(p.saved, [['blog-theme', 'dark'], ['blog-theme', 'light']]);
  await Promise.resolve();
});

test('re-running on the same page does not bind a second click handler; a new page works', () => {
  const p = page({ storedTheme: 'dark' });
  p.run();
  p.run();
  assert.equal(p.handlers.get('click')?.length, 1);
  assert.equal(p.sounds.reduce((sum, audio) => sum + audio.plays, 0), 0);
  p.click();
  assert.equal(p.root.dataset.theme, 'light');
  assert.equal(p.sounds.reduce((sum, audio) => sum + audio.plays, 0), 1);

  const nextPage = page({ storedTheme: 'light' });
  nextPage.run();
  nextPage.click();
  assert.equal(nextPage.root.dataset.theme, 'dark');
  assert.equal(nextPage.sounds.reduce((sum, audio) => sum + audio.plays, 0), 1);
});

test('narrow screens and audio failures never prevent theme changes', async () => {
  for (const option of [{ desktop: false }, { audioFails: 'load' }, { audioFails: 'play' }]) {
    const p = page(option);
    p.run();
    p.click();
    assert.equal(p.root.dataset.theme, 'dark');
    assert.deepEqual(p.saved, [['blog-theme', 'dark']]);
    if (!option.desktop && !option.audioFails) assert.equal(p.sounds.length, 0);
    await Promise.resolve();
  }
});

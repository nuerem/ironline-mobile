import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LoadingScreen } from '../../src/ui/LoadingScreen.js';

test('loading progress moves the spark with a compositor transform', () => {
  const spark = { style: {} };
  const root = {
    classList: { add() {} },
    setAttribute() {},
    querySelector: (selector) => selector === '.ls-spark' ? spark : null,
  };
  const loading = new LoadingScreen(root);
  loading.setProgress(0.42);
  assert.equal(spark.style.transform, 'translate3d(42.00%, 0, 0)');
  assert.equal(spark.style.left, undefined);
});

test('loading keyframes and spark transition avoid layout properties', () => {
  const css = readFileSync(new URL('../../src/ui/loading.css', import.meta.url), 'utf8');
  const spark = css.match(/#loading\.ls \.ls-bar \.ls-spark \{([^}]*)\}/)?.[1];
  const title = css.split('\n').find((line) => line.includes('@keyframes ls-title-in'));
  assert(spark && title);
  assert(!/transition:\s*left/.test(spark));
  assert(/transition:\s*transform/.test(spark));
  assert(!/letter-spacing/.test(title));
});

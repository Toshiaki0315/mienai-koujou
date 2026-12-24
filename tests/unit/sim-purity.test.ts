// src/sim/ を画面から切り離しておくための見張り。
// 種からの再現と、あとで別の描画（PixiJS など）に載せ替えることの両方がこれに頼っている。

import { expect, test } from 'vitest';

const files = import.meta.glob<string>('../../src/sim/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const SCREEN_OR_CLOCK =
  /\b(document|window|localStorage|requestAnimationFrame|setTimeout|setInterval|performance|Date|Math\.random)\b/g;

test.each(Object.entries(files))('%s は画面、時計、Math.random を使わない', (path, source) => {
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  expect(code.match(SCREEN_OR_CLOCK) ?? []).toEqual([]);

  const here = new URL(path, 'file:///tests/unit/');
  const outside = [...code.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)]
    .map((m) => m[1]!)
    .filter((to) => !to.startsWith('.') || !new URL(to, here).pathname.startsWith('/src/sim/'));
  expect(outside).toEqual([]);
});

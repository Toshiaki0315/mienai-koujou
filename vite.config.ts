import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// npm run build で、ダブルクリックで開ける dist/index.html を 1 枚だけ作る。
export default defineConfig({
  plugins: [viteSingleFile()],
  // 1枚にまとめるので、分割したファイルを先読みする処理（fetch を使う）はいらない。
  build: { modulePreload: { polyfill: false } },
  // 合格テストは 1 件で数百ゲームを回すので、制限時間を長めにとる。
  test: { environment: 'node', testTimeout: 60_000 },
});

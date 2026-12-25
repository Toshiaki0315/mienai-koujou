// 配布物が、1枚の HTML だけで動く形になっているかを確かめる。npm run build の最後に走る。
// Mac アプリも公開ページも dist/index.html だけを使うので、ほかのファイルに頼ると、気づかないまま動かなくなる。

import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dist = resolve(process.argv[2] ?? 'dist');
const problems = [];

const others = readdirSync(dist, { recursive: true }).filter((name) => name !== 'index.html');
if (others.length) problems.push(`index.html のほかにファイルがあります: ${others.join('、')}`);

const html = readFileSync(`${dist}/index.html`, 'utf8');
const refuse = (pattern, what) => {
  const found = [...new Set([...html.matchAll(pattern)].map((m) => m[0].slice(0, 80)))];
  if (found.length) problems.push(`${what}: ${found.join('、')}`);
};
// SVG の名前空間は、読み込み先ではない
refuse(/https?:\/\/(?!www\.w3\.org\/)[^\s"'`)]*/g, '外の URL があります');
refuse(/<(?:script|link|img|iframe|source|audio|video)\b[^>]*\s(?:src|href)=(?!["']?data:)[^>]*>/gi, '別のファイルを読み込んでいます');
refuse(/@import\b[^;]*|url\((?!["']?(?:data:|#))[^)]*\)/g, 'CSS が別のファイルを読み込んでいます');
refuse(/\bfetch\(|\bXMLHttpRequest\b|\bimport\(|\bnew (?:Worker|WebSocket|EventSource)\b/g, 'file:// では使えない読み込みがあります');
if (!/<script\b/.test(html) || !/<style\b/.test(html))
  problems.push('スクリプトかスタイルが、HTML に埋め込まれていません');

if (problems.length) {
  console.error(`配布物に問題があります（${dist}）\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('配布物は、index.html 1枚だけで動く形です');

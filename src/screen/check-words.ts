// 近くで確かめてわかったことを、ことばにする（SPEC.md 4.4、7.1、7.4）。
// 伝えるのは、止まっているか、いつから、誰に聞きたいか、表情だけ。信頼という数値があることは見せない。

import type { CheckReport } from '../sim/types';
import type { helpAround } from './script';
import { momentLabel, san } from './words';

const FACE_WORDS: Readonly<Record<CheckReport['trustLevel'], string>> = {
  high: 'ほっとした顔で、話してくれます。',
  mid: 'いつもどおりの顔です。',
  low: '表情がかたく、ことばは少なめです。',
};

/**
 * help は、そのとき画面に見えている助け合い。
 * 記録は1時間ごとなので、助けに行く前や解けたあとに押したときは、見えている様子に合わせる
 */
export function describeCheck(
  report: CheckReport,
  help: ReturnType<typeof helpAround>,
): string[] {
  const { activity, block, trustLevel } = report;
  const face = FACE_WORDS[trustLevel];
  const stuck = (opening: string) => [
    opening,
    `${momentLabel(block!.since)}からです。`,
    `${san(block!.needs)}に聞きたいことがあるようです。`,
  ];

  if (activity === 'done') return ['自分の分は、もう全部終わっています。', face];
  if (help?.phase === 'during' && help.role === 'owner')
    return [`${san(help.partner)}と一緒に、困りごとを解いているところです。`, face];
  if (help?.phase === 'after' && help.role === 'owner')
    return ['困りごとが、たったいま解けたところです。', face];
  if (help?.phase === 'during') {
    const helping = `${san(help.partner)}の困りごとを、一緒に解いているところです。`;
    return block ? [helping, ...stuck('自分の仕事は止まっています。'), face] : [helping, face];
  }
  return block ? [...stuck('手が止まっています。'), face] : ['手は止まっていません。', face];
}

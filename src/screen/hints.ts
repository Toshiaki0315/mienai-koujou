// 答え合わせに出す手がかり。こういうときには、この場が向いている（SPEC.md 7.6）。
// 良い置き場所そのものは教えない。夕方の足あとから見つけてもらう。

import type { ToolId } from '../sim/types';
import type { PublicTools } from './public-day';
import { CAUSES, LONG_GAP_HOURS, type Cause, type WeekReview } from './review';
import { TOOL_NAME } from './words';

/** 手がかりを出す場面。見えなかった理由と、場が増えすぎて手間がかかっているとき */
export type Situation = Cause | 'duplicate';

export interface Hint {
  /** 向いている場。やめたり、まとめたりする手がかりなら null */
  tool: ToolId | null;
  title: string;
  text: string;
}

const use = (tool: ToolId, text: string): Hint => ({ tool, title: TOOL_NAME[tool], text });

/** 先に書いたものほど、第2週に足したときの効き目が大きい */
export const HINTS: Readonly<Record<Situation, { when: string; hints: readonly Hint[] }>> = {
  no_place: {
    when: '困りごとを出す場がないとき',
    hints: [
      use('kanban', '書いたことが、前を通った人に伝わります。みんなが通る場所ほど効きます'),
      use('standup', '毎朝、全員が一度に聞けます'),
    ],
  },
  unnoticed: {
    when: '止まっていることに、本人もまだ気づいていないとき',
    hints: [
      use('standup', '集まって話すと、止まっていたことに自分で気づけます'),
      use('progress', '予定と比べて書くので、すぐに気づけます。人には伝わらないので、ほかの場と組み合わせます'),
    ],
  },
  unheard: {
    when: 'あんどんを鳴らしても、ほかの部署まで聞こえていないとき',
    hints: [
      use('standup', '全員が一度に聞くので、部署をまたいで伝わります'),
      { tool: null, title: 'あんどんを、部署の外へ動かす', text: '通り道で鳴らせば、工場のどこにいても聞こえます' },
    ],
  },
  ignored: {
    when: '知らせが埋もれているとき',
    hints: [
      use('kanban', '書いたことが残るので、あとから通った人にも伝わります'),
      use('standup', '全員がその場で聞くので、埋もれません'),
    ],
  },
  confused: {
    when: 'ボードごとに、書いてあることが違うとき',
    hints: [
      { tool: null, title: 'かんばんを1枚にまとめる', text: 'どれを見ればよいか、迷わなくなります' },
    ],
  },
  elsewhere: {
    when: 'かんばんが何枚もあり、片方にだけ書いてあるとき',
    hints: [
      { tool: null, title: 'かんばんを1枚にまとめる', text: '書く所と見る所が同じになり、抜け落ちにくくなります' },
    ],
  },
  stale: {
    when: 'ボードの更新や、見る習慣が止まっているとき',
    hints: [
      use('standup', 'かんばんの前で開くので、毎朝、札が新しくなります'),
      use('evening', 'かんばんの前で開くので、1日の終わりに札が新しくなります'),
    ],
  },
  no_chance: {
    when: '伝わる機会が、まだないとき',
    hints: [
      use('kanban', 'みんなが通る場所にあるほど、早く伝わります。夕方の足あとが手がかりです'),
      use('standup', '毎朝、全員が一度に聞く機会ができます'),
    ],
  },
  unsaid: {
    when: '困っていても、順調に見えるとき',
    hints: [
      use('kanban', '声に出さなくても、書けば伝わります'),
      use('standup', 'かんばんの前で開くと、言い出しにくいことも話に出やすくなります。まわりを気にせず話せる部屋なら、なおさらです'),
    ],
  },
  duplicate: {
    when: '同じことを、いくつもの場に書いているとき',
    hints: [
      { tool: null, title: '役目の重なる場をやめる', text: '書く手間が減り、そのぶん作業に戻れます' },
    ],
  },
};

/** どの場が、どんなときに向いているか。朝に並ぶ順 */
export const TOOL_GUIDE: readonly { tool: ToolId; good: string; careful: string }[] = [
  {
    tool: 'kanban',
    good: '困りごとや進みを、書いて残したいとき',
    careful:
      '必要な人が通らない場所では伝わらない。会がないと、だんだん更新されなくなる。何枚もあると、片方にだけ書かれて抜け落ちる',
  },
  {
    tool: 'andon',
    good: '困ったことを、その場ですぐに知らせたいとき',
    careful:
      '部署の中で鳴らしても、ほかの部署までは聞こえない。聞こえた人の手は、鳴るたびに止まる。増やすと、気に留められなくなる',
  },
  {
    tool: 'standup',
    good: '毎朝、全員に一度に伝えたいとき',
    careful: '全員の手が止まる。かんばんがないと、言い出しにくいことは話に出にくい',
  },
  {
    tool: 'evening',
    good: 'その日の困りごとを、その日のうちに出したいとき',
    careful: '全員の手が止まる。一日の終わりは、少し言い出しにくい',
  },
  {
    tool: 'chat',
    good: '離れている人に、声に出さずに知らせたいとき',
    careful: '毎日追う時間がかかる。日がたつほど、読まれなくなる',
  },
  {
    tool: 'progress',
    good: '止まったことに、自分で早く気づきたいとき',
    careful: '人には伝わらない。遅れが残って、気まずくなることがある',
  },
  {
    tool: 'retro',
    good: '1週間を終えて、次に何を変えるか迷っているとき',
    careful:
      '開けるのは金曜だけ。全員の手が1時間止まり、その朝はほかの場を変えられない。話に出るのは、みんなから見えていることだけ',
  },
];

/** 理由として取り上げる数 */
const MAX_CAUSES = 2;

/** その週に起きたことに合う場面。見えなかった時間が長かった順に、場が増えすぎた手間を続ける */
export function situationsOf({
  hidden,
  overhead,
}: Pick<WeekReview, 'hidden' | 'overhead'>): Situation[] {
  const causes: Situation[] = CAUSES.filter((c) => hidden[c] >= LONG_GAP_HOURS)
    .sort((a, b) => hidden[b] - hidden[a])
    .slice(0, MAX_CAUSES);
  // 「1枚にまとめる」という手がかりは、1回だけ出す
  const splits = causes.includes('confused') || causes.includes('elsewhere');
  if (overhead.confusion > 0 && !splits) causes.push('confused');
  if (overhead.duplicate > 0) causes.push('duplicate');
  return causes;
}

/** いま置いてある場か */
export function isInUse(tools: PublicTools, tool: ToolId): boolean {
  const now = tools[tool];
  return typeof now === 'boolean' ? now : now.length > 0;
}

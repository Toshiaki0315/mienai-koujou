// 画面に出すことば。人と場所の名前、時刻、詰まりの内容（SPEC.md 3章、7.8）

import { BALANCE, DEPT, isHeardByAll, isSpotTool } from '../sim/balance';
import type {
  ConcernId,
  DeptId,
  HabitTool,
  MemberId,
  Moment,
  Mood,
  MorningAction,
  RetroNote,
  SpotId,
  ToolId,
} from '../sim/types';

export const MEMBER_NAME: Readonly<Record<MemberId, string>> = {
  sato: '佐藤',
  takahashi: '高橋',
  tanaka: '田中',
  ito: '伊藤',
  suzuki: '鈴木',
  watanabe: '渡辺',
};

export const DEPT_NAME: Readonly<Record<DeptId, string>> = {
  line: '製造',
  it: '情シス',
  qa: '品質保証',
};

export const SPOT_NAME: Readonly<Record<SpotId, string>> = {
  entrance: '入口',
  corridor: '通路',
  tea: '給茶機',
  line: '製造ライン脇',
  itdesk: '情シス席脇',
  lab: '検査室脇',
  meeting: '会議室',
};

export const TOOL_NAME: Readonly<Record<ToolId, string>> = {
  kanban: 'かんばん',
  andon: 'あんどん',
  standup: '朝会',
  evening: '夕会',
  chat: 'チャット',
  progress: '進み具合表',
  retro: 'ふりかえり',
};

/** ニコニコカレンダーに貼る顔 */
export const MOOD_NAME: Readonly<Record<Mood, string>> = {
  good: 'いい調子',
  fair: 'ふつう',
  bad: 'しんどい',
};

/** そこで鳴らしたあんどんが、どこまで聞こえるか。short は、床の上のボタンに重ねる */
export const rangeWords = (spot: SpotId): { short: string; long: string } =>
  isHeardByAll(spot)
    ? { short: '工場じゅう', long: '工場のどこにいても聞こえます' }
    : { short: 'そばだけ', long: 'そこにいる人と、そこで開く会に集まった人にだけ伝わります' };

/** 場所のない場を、始めるときとやめるときのことば */
export const HABIT_VERB: Readonly<Record<HabitTool, { start: string; stop: string }>> = {
  standup: { start: '始める', stop: 'やめる' },
  evening: { start: '始める', stop: 'やめる' },
  chat: { start: '始める', stop: 'やめる' },
  progress: { start: '付ける', stop: 'やめる' },
};

const WEEKDAYS = ['月', '火', '水', '木', '金'];
/** 12時台は昼休みなので飛ばす */
export const CLOCK_HOURS = [9, 10, 11, 13, 14, 15, 16, 17];

/** 会で、別のボードにもう書いた人が言うことば */
export const ELSEWHERE = '別のボードに書きました';

export const san = (member: MemberId) => `${MEMBER_NAME[member]}さん`;
export const weekdayOf = (day: number) => WEEKDAYS[(day - 1) % WEEKDAYS.length]!;
/** 第何週か */
export const weekOf = (day: number) => Math.ceil(day / BALANCE.daysPerWeek);
/** 週の呼び方。week は期の中で何週目か。続けて遊ぶと、前の期から通しで数える */
export const weekName = (term: number, week: number) =>
  `第${(term - 1) * weekOf(BALANCE.days) + week}週`;
export const hourLabel = (tick: number) => `${CLOCK_HOURS[tick]}時台`;
export const momentLabel = ({ day, tick }: Moment) => `${weekdayOf(day)}曜 ${hourLabel(tick)}`;

/** 朝の操作を、これからすることとして言うことばと、したこととして記録に残すことば */
function actionWords(action: MorningAction): { will: string; did: string } | null {
  if (action.type === 'none') return null;
  if (action.type === 'hold')
    return { will: '今日の17時台に、ふりかえりを開きます', did: 'ふりかえりを開くことにした' };
  const name = TOOL_NAME[action.tool];
  const words = (stem: string, will: string, did: string) => ({
    will: `${stem}${will}`,
    did: `${stem}${did}`,
  });
  if (action.type === 'add')
    return words(`${SPOT_NAME[action.spot]}に、${name}をもう1つ`, '置きます', '置いた');
  if (action.type === 'move') {
    const which = action.from ? `${SPOT_NAME[action.from]}の${name}` : name;
    return words(`${which}を${SPOT_NAME[action.spot]}へ`, '動かします', '動かした');
  }
  if ('spot' in action) return words(`${name}を${SPOT_NAME[action.spot]}に`, '置きます', '置いた');
  if (isSpotTool(action.tool)) {
    const which = 'from' in action && action.from ? `${SPOT_NAME[action.from]}の${name}` : name;
    return words(`${which}を`, '外します', '外した');
  }
  if (action.type === 'remove') return words(`${name}を`, 'やめます', 'やめた');
  return action.tool === 'progress'
    ? words(`${name}を`, '付け始めます', '付け始めた')
    : words(`${name}を`, '始めます', '始めた');
}

/** 朝の操作を記録に残すことば。何もしなければ null */
export const actionLabel = (action: MorningAction): string | null =>
  actionWords(action)?.did ?? null;

/** 始める前に、選んだ操作を確かめることば。何もしなければ null */
export const actionPlan = (action: MorningAction): string | null =>
  actionWords(action)?.will ?? null;

/** ふりかえりで挙がる課題。about は、話に出てくる人 */
const CONCERN_WORDS: Readonly<Record<ConcernId, (about: string) => string>> = {
  boards_differ: () => 'ボードごとに書いてあることが違って、迷いました',
  noisy: () => '知らせのたびに手が止まって、なかなか作業に戻れません',
  board_unseen: () => '席を立って歩くときに、かんばんの前を通らない人がいて、書き足されたことに気づけていません',
  andon_unheard: () => 'あんどんを鳴らしても、聞きたい相手まで、なかなか届きません',
  no_place: () => '困ったときに、それを出す場がありませんでした',
  silent: () => '困っていても、なかなか言い出せませんでした',
  unnoticed: () => '作業が止まっていることに、自分でもしばらく気づきませんでした',
  long_wait: () => '困ってから助けてもらえるまでが、長く感じます',
  late_news: (about) => `${about}が前から困っていたと、助けに行って初めて知りました`,
  busy: () => '同じことをいくつもの場に出していて、手間がかかります',
  board_stale: () => '札が何日も前のままで、今のようすがわかりません',
  many_boards: () => 'ボードが何枚もあって、どこに書けばよいか迷います',
  out_of_sight: () => 'ほかの人が今どうしているか、席からはわかりません',
};

/** 今ある場を、どう変えたいか */
const CHANGE_WORDS = {
  move: { kanban: 'もっと通りかかる場所へ', andon: 'もっと聞こえる場所へ' },
  reduce: { kanban: '1枚にまとめる', andon: '数を減らす', chat: 'やめてみる' },
} as const;

/** ふりかえりで考えたこと。wish は、導入したい場か、変えたい場。課題が出なければ null */
export function retroWords({ concern, about, wish }: RetroNote): {
  issue: string;
  wish: { label: string; text: string } | null;
} {
  if (!concern) return { issue: '今は、とくに気になることはありません', wish: null };
  const issue = CONCERN_WORDS[concern](about ? san(about) : '');
  if (!wish)
    return { issue, wish: { label: '導入したいツール', text: '今ある場のほかには、思いつきません' } };
  const name = TOOL_NAME[wish.tool];
  if (wish.how === 'start') return { issue, wish: { label: '導入したいツール', text: name } };
  const change = (CHANGE_WORDS[wish.how] as Partial<Record<ToolId, string>>)[wish.tool];
  return { issue, wish: { label: '見直したいツール', text: `${name}（${change}）` } };
}

/** 詰まりの内容と、聞きたい相手 */
export interface Issue {
  text: string;
  askTo: MemberId;
}

/** 困っている人の部署と、解ける人の部署ごとに分ける */
const ISSUE_TEXTS: Readonly<Record<DeptId, Partial<Record<DeptId, readonly string[]>>>> = {
  line: {
    it: [
      '検査結果を現場の端末に出す方法がわからない',
      'カメラ用のLANを引いてよい場所がわからない',
      '古い端末をネットワークにつないでよいかわからない',
      '現場の端末が、検査の画面を開くと固まる',
      'バーコードを読んでも、品番が出てこない',
      '止めた端末のデータが残っているかわからない',
    ],
    qa: [
      'どの傷までを良品にするか決められない',
      '不良品の見本が足りない',
      '抜き取り検査を続けるかどうかわからない',
      '検査に回す部品の順番がわからない',
      '再検査の品をどこに分ければよいかわからない',
      '照明を変えたあとの合格ラインがわからない',
    ],
  },
  it: {
    line: [
      'ラインを止めてよい時間帯がわからない',
      '設備の信号がどの端子から出るかわからない',
      '端末を置いてよい場所がわからない',
      '電源をどこから取ってよいかわからない',
      '夜のあいだに機械が動いているかわからない',
      '部品の番号の付け方がわからない',
    ],
    qa: [
      '検査データを何年残せばよいかわからない',
      'どの版の判定基準が正しいかわからない',
      '検査票のどの項目が必須かわからない',
      '画像に何を一緒に残せばよいかわからない',
      '不合格の知らせを誰に送ればよいかわからない',
      '判定をやり直した記録の残し方がわからない',
    ],
  },
  qa: {
    line: [
      'カメラを付けられる高さがわからない',
      '品種の切り替え手順がわからない',
      '夜勤で誰が検査しているかわからない',
      '部品がカメラの前で止まる時間がわからない',
      '油の付いた部品が、いつ流れるかわからない',
      '検査台をどこまで動かしてよいかわからない',
    ],
    it: [
      '画像の保存先に入れない',
      '過去の検査記録の取り出し方がわからない',
      '検査結果の自動集計が動かない',
      '新しい画面で、判定を直す方法がわからない',
      '検査の画面に入る権限がない',
      'カメラの画像が、途中から保存されていない',
    ],
  },
};

/** 続けて遊ぶとき、次の期で使い始める内容をずらす数。1期で、組ごとに平均3件が起きる */
const ISSUES_PER_TERM = 3;

/** 詰まりの id ごとに内容を割り当てる。部署の組ごとに、上から順に使う。期が変わったら、続きから使う */
export function assignIssues(
  blocks: readonly { id: string; owner: MemberId; needs: MemberId }[],
  term = 1,
): ReadonlyMap<string, Issue> {
  const skipped = (term - 1) * ISSUES_PER_TERM;
  const used = new Map<string, number>();
  return new Map(
    blocks.map(({ id, owner, needs }) => {
      const pair = `${DEPT[owner]}-${DEPT[needs]}`;
      const nth = used.get(pair) ?? 0;
      used.set(pair, nth + 1);
      const texts = ISSUE_TEXTS[DEPT[owner]][DEPT[needs]] ?? [];
      return [id, { text: texts[(skipped + nth) % texts.length]!, askTo: needs }];
    }),
  );
}

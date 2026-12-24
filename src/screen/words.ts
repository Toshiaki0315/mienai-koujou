// 画面に出すことば。人と場所の名前、時刻、詰まりの内容（SPEC.md 3章、7.8）

import type { HabitTool, MemberId, Moment, MorningAction, SpotId, ToolId } from '../sim/types';

export const MEMBER_NAME: Readonly<Record<MemberId, string>> = {
  sato: '佐藤',
  tanaka: '田中',
  suzuki: '鈴木',
};

export const MEMBER_ROLE: Readonly<Record<MemberId, string>> = {
  sato: '製造',
  tanaka: '情シス',
  suzuki: '品質保証',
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
};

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

export const san = (member: MemberId) => `${MEMBER_NAME[member]}さん`;
export const weekdayOf = (day: number) => WEEKDAYS[(day - 1) % WEEKDAYS.length]!;
export const hourLabel = (tick: number) => `${CLOCK_HOURS[tick]}時台`;
export const momentLabel = ({ day, tick }: Moment) => `${weekdayOf(day)}曜 ${hourLabel(tick)}`;

/** 朝の操作を、これからすることとして言うことばと、したこととして記録に残すことば */
function actionWords(action: MorningAction): { will: string; did: string } | null {
  if (action.type === 'none') return null;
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
  if (action.tool === 'kanban' || action.tool === 'andon') {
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

/** 詰まりの内容と、聞きたい相手 */
export interface Issue {
  text: string;
  askTo: MemberId;
}

const ISSUE_TEXTS: Readonly<Record<MemberId, Partial<Record<MemberId, readonly string[]>>>> = {
  sato: {
    tanaka: [
      '検査結果を現場の端末に出す方法がわからない',
      'カメラ用のLANを引いてよい場所がわからない',
      '古い端末をネットワークにつないでよいかわからない',
    ],
    suzuki: [
      'どの傷までを良品にするか決められない',
      '不良品の見本が足りない',
      '抜き取り検査を続けるかどうかわからない',
    ],
  },
  tanaka: {
    sato: [
      'ラインを止めてよい時間帯がわからない',
      '設備の信号がどの端子から出るかわからない',
      '端末を置いてよい場所がわからない',
    ],
    suzuki: [
      '検査データを何年残せばよいかわからない',
      'どの版の判定基準が正しいかわからない',
      '検査票のどの項目が必須かわからない',
    ],
  },
  suzuki: {
    sato: [
      'カメラを付けられる高さがわからない',
      '品種の切り替え手順がわからない',
      '夜勤で誰が検査しているかわからない',
    ],
    tanaka: [
      '画像の保存先に入れない',
      '過去の検査記録の取り出し方がわからない',
      '検査結果の自動集計が動かない',
    ],
  },
};

/** 詰まりの id ごとに内容を割り当てる。owner と needs の組ごとに、上から順に使う */
export function assignIssues(
  blocks: readonly { id: string; owner: MemberId; needs: MemberId }[],
): ReadonlyMap<string, Issue> {
  const used = new Map<string, number>();
  return new Map(
    blocks.map(({ id, owner, needs }) => {
      const pair = `${owner}-${needs}`;
      const nth = used.get(pair) ?? 0;
      used.set(pair, nth + 1);
      const texts = ISSUE_TEXTS[owner][needs] ?? [];
      return [id, { text: texts[nth % texts.length]!, askTo: needs }];
    }),
  );
}

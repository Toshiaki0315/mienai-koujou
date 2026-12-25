// 床の横に出す欄。場の一覧、かんばんの札、今日の記録

import { BALANCE, isSpotTool, MEMBERS } from '../sim/balance';
import type { MemberId, MorningAction, SpotId, SpotTool, ToolId } from '../sim/types';
import { setWho } from './colors';
import { button, el } from './dom';
import type { BoardView } from './evening';
import {
  isSamePick,
  needsSpot,
  pickKey,
  picksFor,
  VERB_LABEL,
  type Choosing,
  type Pick,
} from './morning';
import type { HeldRetro, Lamp, PublicCard, PublicTools } from './public-day';
import type { RecordLine } from './script';
import {
  HABIT_VERB,
  hourLabel,
  MEMBER_NAME,
  momentLabel,
  rangeWords,
  retroWords,
  san,
  SPOT_NAME,
  TOOL_NAME,
  weekdayOf,
  weekOf,
} from './words';

/**
 * 場ごとの説明。note はひとことで、how と cost は押すと開く。
 * 仕組みと手間だけを伝える。使いすぎると何が起きるかは、遊んで気づいてもらい、答え合わせで振り返る
 */
const TOOLS: readonly { id: ToolId; note: string; how: string; cost: string }[] = [
  {
    id: 'kanban',
    note: '全員の札を貼るボード',
    how: '前に来た人が、自分の札を書き、ほかの人の札を見ます',
    cost: '毎日、札を書き直す時間がかかります。動かした日は、探す時間もかかります',
  },
  {
    id: 'andon',
    note: '困ったら、鳴らして知らせる灯り',
    how: '困った人が、そばにいるときに鳴らします。入口、通路、給茶機なら、工場のどこにいても聞こえます。部署の中や会議室では、そこにいる人と、そこで開く会に集まった人にだけ伝わります。灯りは、解けるまでついています',
    cost: '鳴るたびに、気づいた人の手が止まります。動かした日は、探す時間もかかります',
  },
  {
    id: 'standup',
    note: '毎朝9時台に、集まって話す',
    how: 'かんばんがあれば、先に置いた1枚の前で開きます。なければ会議室で開きます',
    cost: '毎朝、全員の手が止まります。集まる場所が遠い人ほど、長くかかります',
  },
  {
    id: 'evening',
    note: '毎日16時台に、集まって話す',
    how: '開く場所は、朝会と同じ決まりです',
    cost: '毎日、全員の手が止まります。集まる場所が遠い人ほど、長くかかります',
  },
  {
    id: 'chat',
    note: '席から、困りごとを書き込める',
    how: '声に出さずに書けて、離れた場所でも読めます',
    cost: '書き込みに気づくと、手が止まります。毎日、流れを追う時間もかかります',
  },
  {
    id: 'progress',
    note: '予定と今の進みを、各自が書く表',
    how: '自分の席で付けます。ほかの人に見せるものではありません',
    cost: '毎日、表を付ける時間がかかります',
  },
  {
    id: 'retro',
    note: '課題と導入したいツールを、全員で考える',
    how: '金曜の17時台に、全員が会議室に集まって話し合います。話に出るのは、それぞれの人から見えていることです',
    cost: '全員の手が、1時間止まります',
  },
];

/** 場所を選ばない場が、いつどこにあるか */
function whenAndWhere(tools: PublicTools, tool: Exclude<ToolId, SpotTool>): string {
  const [spot] = tools.kanban;
  const meetingAt = spot ? `${SPOT_NAME[spot]}のかんばん前` : SPOT_NAME.meeting;
  return {
    standup: `毎朝、${meetingAt}`,
    evening: `毎夕、${meetingAt}`,
    chat: '各自の端末',
    progress: '各自の席',
    retro: `今日の17時台、${SPOT_NAME.meeting}`,
  }[tool];
}

export function section(title: string, body: HTMLElement): HTMLElement {
  const node = el('section');
  node.append(el('h2', '', title), body);
  return node;
}

/** そこのあんどんを鳴らして、まだ解けていない人。灯りがついていなければ空 */
function litBy(lamps: readonly Lamp[], spot: SpotId): string {
  const people = lamps.filter((l) => l.spot === spot).map((l) => san(l.member));
  return people.length ? `${people.join('と')}の灯りがついたまま` : '';
}

/** 昼と夕方に見せる、置いてある場。lamps は、灯りがついたままのあんどん */
export function toolList(tools: PublicTools, lamps: readonly Lamp[]): HTMLElement {
  const placed = TOOLS.flatMap(({ id }) => {
    if (isSpotTool(id)) {
      const places = tools[id].map((spot) => {
        if (id !== 'andon') return SPOT_NAME[spot];
        const lit = litBy(lamps, spot);
        return `${SPOT_NAME[spot]}：${rangeWords(spot).short}に聞こえる${lit && `。${lit}`}`;
      });
      return places.length ? [`${TOOL_NAME[id]}（${places.join('、')}）`] : [];
    }
    return tools[id] ? [`${TOOL_NAME[id]}（${whenAndWhere(tools, id)}）`] : [];
  });
  const list = el('ul', 'places');
  list.append(...(placed.length ? placed : ['まだ何も置いていません']).map((t) => el('li', '', t)));
  return list;
}

/** ふりかえりで考えたこと。金曜の夕方と、次の週の朝に出しておく。today は、見ている日 */
export function retroSummary({ day, note }: HeldRetro, today: number): HTMLElement {
  const { issue, wish } = retroWords(note);
  const root = el('section', 'retro-note');
  const list = el('dl');
  const row = (label: string, text: string) =>
    list.append(el('dt', '', label), el('dd', '', text));
  row('課題', issue);
  if (wish) row(wish.label, wish.text);
  root.append(el('h2', '', `${day === today ? '今日' : '先週'}のふりかえりで、みんなで考えたこと`), list);
  return root;
}

export interface Chooser extends Choosing {
  /** 灯りがついたままのあんどん */
  lamps: readonly Lamp[];
  /** 場所を選んでいる途中のボタン */
  picking: Pick | null;
  /** まだ操作を足せるか */
  hasRoom: boolean;
  /** 説明を開いてある場。一覧を作り直しても、開いたままにする */
  opened: Set<ToolId>;
  onChoose(pick: Pick): void;
  /** 場所の行に触れているあいだ、床の上のその場所を示す。離れたら null */
  onPoint(spot: SpotId | null): void;
}

/** 朝に見せる、場ごとの操作。置いてある場と、これから足せる場に分ける。できない操作のボタンは出さない */
export function toolChooser(chooser: Chooser): HTMLElement {
  const { tools } = chooser;
  const isPlaced = ({ id }: { id: ToolId }) => (isSpotTool(id) ? tools[id].length > 0 : tools[id]);
  const root = el('div', 'tool-groups');
  const group = (title: string, members: typeof TOOLS) => {
    const list = el('ul', 'tools');
    list.append(...members.map((tool) => toolItem(tool, chooser)));
    root.append(el('h3', '', title), members.length ? list : el('p', 'note', 'まだ何も置いていません'));
  };
  group('置いてある場', TOOLS.filter(isPlaced));
  group('追加できる場', TOOLS.filter((tool) => !isPlaced(tool)));
  return root;
}

function toolItem(
  { id, note, how, cost }: (typeof TOOLS)[number],
  { day, tools, lamps, chosen, picking, hasRoom, opened, onChoose, onPoint }: Chooser,
): HTMLElement {
  const verbButton = (pick: Pick) => {
    const { tool, verb, from } = pick;
    const label = isSpotTool(tool) || tool === 'retro'
      ? VERB_LABEL[verb]
      : HABIT_VERB[tool][verb === 'remove' ? 'stop' : 'start'];
    const node = button(label, () => onChoose(pick));
    const where = from ? `${SPOT_NAME[from]}の` : '';
    node.setAttribute('aria-label', `${where}${TOOL_NAME[tool]}を${label}`);
    node.dataset.pick = pickKey(pick);
    // 押したまま場所を選ぶボタンだけに付ける。ほかのボタンは、押せばその場で決まる
    if (needsSpot(pick)) node.setAttribute('aria-pressed', String(isSamePick(picking, pick)));
    node.disabled = !hasRoom;
    return node;
  };
  /** 操作のボタン。いま何もできなければ、そのわけを書く */
  const verbs = (picks: readonly Pick[], why = '') => {
    const node = el('div', 'verbs');
    node.append(...picks.map(verbButton));
    if (!picks.length && why) node.append(el('small', '', why));
    return node;
  };

  const picks = picksFor({ day, tools, chosen }, id);
  const name = el('p', 'tool-name');
  name.append(el('b', '', TOOL_NAME[id]));
  const about = el('details', 'tool-note');
  about.append(el('summary', '', note), el('p', '', how), el('p', '', `手間：${cost}`));
  about.open = opened.has(id);
  about.addEventListener('toggle', () => (about.open ? opened.add(id) : opened.delete(id)));
  const item = el('li');
  if (!isSpotTool(id)) {
    if (tools[id]) name.append(el('span', '', whenAndWhere(tools, id)));
    const why =
      id === 'retro'
        ? tools.retro
          ? '今日だけ'
          : '金曜に開けます'
        : tools[id]
          ? '今朝から'
          : '今朝でやめます';
    item.append(name, verbs(picks, why), about);
    if (id === 'retro' && day === BALANCE.days)
      item.append(el('p', 'note', '最後の金曜なので、考えたことを試せるのは、この工場で続けるときだけです'));
    return item;
  }

  item.append(name, verbs(picks.filter((p) => !p.from)), about);
  for (const spot of tools[id]) {
    const row = el('div', 'placed');
    // 床の上の場を押したときに、ここへ移れるようにする
    row.dataset.spot = spot;
    row.tabIndex = -1;
    const place = el('span', '', SPOT_NAME[spot]);
    if (id === 'andon') place.append(el('small', '', rangeWords(spot).long));
    const lit = id === 'andon' && litBy(lamps, spot);
    if (lit) place.append(el('small', 'lit', lit));
    row.append(place, verbs(picks.filter((p) => p.from === spot), '今朝置きます'));
    for (const type of ['pointerenter', 'focusin']) row.addEventListener(type, () => onPoint(spot));
    for (const type of ['pointerleave', 'focusout']) row.addEventListener(type, () => onPoint(null));
    item.append(row);
  }
  return item;
}

/**
 * ボードごとの札。更新から時間がたった札ほど、色あせて見せる。
 * isBrief なら、まだ誰も書いていないボードを1行にまとめる
 */
export function boardSections(boards: readonly BoardView[], isBrief: boolean): HTMLElement[] {
  return boards.map(({ spot, cards, fades }) => {
    const title = boards.length > 1 ? `かんばん（${SPOT_NAME[spot]}）` : 'かんばん';
    if (isBrief && MEMBERS.every((m) => !cards[m]))
      return section(title, el('p', 'note', 'まだ、誰も書いていません'));
    const list = el('ul', 'card-list');
    list.append(...MEMBERS.map((m) => cardItem(m, cards[m], fades[m])));
    return section(title, list);
  });
}

function cardItem(member: MemberId, card: PublicCard | null, fade: number): HTMLElement {
  const item = el('li', `card ${card?.status ?? 'blank'}`);
  setWho(item, member);
  item.style.setProperty('--fade', `${Math.round(fade * 100)}%`);
  const head = el('p', 'card-head');
  head.append(el('b', '', MEMBER_NAME[member]));
  if (card) {
    head.append(
      el('span', 'status', card.status === 'ok' ? '順調' : '止まり'),
      el('span', 'done', `${card.cardsDone}/${BALANCE.cardsPerMember}枚`),
    );
  }
  item.append(head);
  if (card?.issue)
    item.append(el('p', 'issue', `${card.issue.text}（聞きたい相手：${san(card.issue.askTo)}）`));
  item.append(
    el('p', 'updated', card ? `${momentLabel(card.updatedAt)}に更新` : 'まだ書かれていません'),
  );
  return item;
}

export function recordItem(line: RecordLine): HTMLElement {
  const item = el('li', line.selfRun ? 'self-run' : '');
  const text = el('span', 'what', line.text);
  if (line.selfRun) text.prepend(el('b', 'badge', '自走'));
  item.append(el('span', 'when', line.tick === null ? '朝' : hourLabel(line.tick)), text);
  return item;
}

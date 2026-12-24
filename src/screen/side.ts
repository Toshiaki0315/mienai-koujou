// 床の横に出す欄。場の一覧、かんばんの札、今日の記録

import { BALANCE, MEMBERS } from '../sim/balance';
import type { MemberId, ToolId } from '../sim/types';
import { button, el } from './dom';
import type { BoardView } from './evening';
import { MEMBER_COLOR } from './floor';
import { isSamePick, isSpotTool, picksFor, VERB_LABEL, type Pick } from './morning';
import type { PublicCard, PublicTools } from './public-day';
import type { RecordLine } from './script';
import {
  HABIT_VERB,
  hourLabel,
  MEMBER_NAME,
  momentLabel,
  san,
  SPOT_NAME,
  TOOL_NAME,
} from './words';

const TOOLS: readonly { id: ToolId; note: string }[] = [
  { id: 'kanban', note: '3人の札を貼るボード。前にいる人が書き、見ます' },
  { id: 'andon', note: '困った人が鳴らすと、みんなに聞こえます' },
  { id: 'standup', note: '毎朝9時台に、3人で集まって話します' },
  { id: 'evening', note: '毎日16時台に、3人で集まって話します' },
  { id: 'chat', note: 'どこにいても、困りごとを書き込めます' },
  { id: 'progress', note: '予定と今の進みを、各自が席で書きます' },
];

/** 場所のない場が、いつどこにあるか */
const HABIT_PLACE = { standup: '毎朝', evening: '毎夕', chat: '各自の端末', progress: '各自の席' };

export function section(title: string, body: HTMLElement): HTMLElement {
  const node = el('section');
  node.append(el('h2', '', title), body);
  return node;
}

/** 昼と夕方に見せる、置いてある場 */
export function toolList(tools: PublicTools): HTMLElement {
  const placed = TOOLS.flatMap(({ id }) => {
    if (isSpotTool(id))
      return tools[id].length
        ? [`${TOOL_NAME[id]}（${tools[id].map((spot) => SPOT_NAME[spot]).join('、')}）`]
        : [];
    return tools[id] ? [`${TOOL_NAME[id]}（${HABIT_PLACE[id]}）`] : [];
  });
  const list = el('ul', 'places');
  list.append(...(placed.length ? placed : ['まだ何も置いていません']).map((t) => el('li', '', t)));
  return list;
}

/** 朝に見せる、場ごとの操作。できない操作のボタンは出さない */
export function toolChooser(
  tools: PublicTools,
  chosen: Pick | null,
  onChoose: (pick: Pick) => void,
): HTMLElement {
  const verbButton = (pick: Pick) => {
    const { tool, verb, from } = pick;
    const label = isSpotTool(tool)
      ? VERB_LABEL[verb]
      : HABIT_VERB[tool][verb === 'remove' ? 'stop' : 'start'];
    const node = button(label, () => onChoose(pick));
    const where = from ? `${SPOT_NAME[from]}の` : '';
    node.setAttribute('aria-label', `${where}${TOOL_NAME[tool]}を${label}`);
    node.setAttribute('aria-pressed', String(isSamePick(chosen, pick)));
    return node;
  };
  const verbs = (picks: readonly Pick[]) => {
    const node = el('div', 'verbs');
    node.append(...picks.map(verbButton));
    return node;
  };

  const list = el('ul', 'tools');
  for (const { id, note } of TOOLS) {
    const item = el('li');
    const name = el('p', 'tool-name');
    name.append(el('b', '', TOOL_NAME[id]));
    if (!isSpotTool(id) && tools[id]) name.append(el('span', '', HABIT_PLACE[id]));
    const picks = picksFor(tools, id);
    item.append(name, verbs(picks.filter((p) => !p.from)), el('p', 'note', note));
    if (isSpotTool(id))
      for (const [nth, spot] of tools[id].entries()) {
        const where = el('p', 'placed', SPOT_NAME[spot]);
        // 会を開くのは1枚目の前だけ。2枚以上あるときに、どれかがわかるようにする
        const hasMeeting = tools.standup || tools.evening;
        if (id === 'kanban' && nth === 0 && tools.kanban.length > 1 && hasMeeting)
          where.append(el('small', '', '会はこの前で開きます'));
        item.append(where, verbs(picks.filter((p) => p.from === spot)));
      }
    list.append(item);
  }
  return list;
}

/** ボードごとの札。更新から時間がたった札ほど、色あせて見せる */
export function boardSections(boards: readonly BoardView[]): HTMLElement[] {
  return boards.map(({ spot, cards, fades }) => {
    const list = el('ul', boards.length > 1 ? 'card-list many' : 'card-list');
    list.append(...MEMBERS.map((m) => cardItem(m, cards[m], fades[m])));
    const title = boards.length > 1 ? `かんばん（${SPOT_NAME[spot]}）` : 'かんばん';
    return section(title, list);
  });
}

function cardItem(member: MemberId, card: PublicCard | null, fade: number): HTMLElement {
  const item = el('li', `card ${card?.status ?? 'blank'}`);
  item.style.setProperty('--who', MEMBER_COLOR[member]);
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

// 床の横に出す欄。場の一覧、かんばんの札、今日の記録

import { BALANCE, MEMBERS } from '../sim/balance';
import type { MemberId, ToolId } from '../sim/types';
import { button, el } from './dom';
import { MEMBER_COLOR } from './floor';
import { VERB_LABEL, verbsFor, type Verb } from './morning';
import type { PublicBoard, PublicCard, PublicTools } from './public-day';
import type { RecordLine } from './script';
import { hourLabel, MEMBER_NAME, momentLabel, san, SPOT_NAME, TOOL_NAME } from './words';

const TOOLS: readonly { id: ToolId; note: string }[] = [
  { id: 'kanban', note: '3人の札を貼るボード。前にいる人が書き、見ます' },
  { id: 'standup', note: '毎朝、3人で集まって話します' },
  { id: 'andon', note: '困った人が鳴らすと、全員に聞こえます' },
];

export function section(title: string, body: HTMLElement): HTMLElement {
  const node = el('section');
  node.append(el('h2', '', title), body);
  return node;
}

const placeLabel = (tools: PublicTools, tool: ToolId): string | null => {
  if (tool === 'standup') return tools.standup ? '毎朝' : null;
  const spot = tools[tool];
  return spot && SPOT_NAME[spot];
};

/** 昼と夕方に見せる、置いてある場 */
export function toolList(tools: PublicTools): HTMLElement {
  const placed = TOOLS.flatMap(({ id }) => {
    const where = placeLabel(tools, id);
    return where ? [`${TOOL_NAME[id]}（${where}）`] : [];
  });
  const list = el('ul', 'places');
  list.append(...(placed.length ? placed : ['まだ何も置いていません']).map((t) => el('li', '', t)));
  return list;
}

/** 朝に見せる、場ごとの操作。できない操作のボタンは出さない */
export function toolChooser(
  tools: PublicTools,
  chosen: { tool: ToolId; verb: Verb } | null,
  onChoose: (tool: ToolId, verb: Verb) => void,
): HTMLElement {
  const list = el('ul', 'tools');
  for (const { id, note } of TOOLS) {
    const item = el('li');
    const name = el('p', 'tool-name');
    name.append(el('b', '', TOOL_NAME[id]), el('span', '', placeLabel(tools, id) ?? ''));
    const verbs = el('div', 'verbs');
    for (const verb of verbsFor(tools, id)) {
      const label =
        id === 'standup' ? (verb === 'place' ? '始める' : 'やめる') : VERB_LABEL[verb];
      const node = button(label, () => onChoose(id, verb));
      node.setAttribute('aria-label', `${TOOL_NAME[id]}を${label}`);
      node.setAttribute('aria-pressed', String(chosen?.tool === id && chosen.verb === verb));
      verbs.append(node);
    }
    item.append(name, verbs, el('p', 'note', note));
    list.append(item);
  }
  return list;
}

/** 3人の札。更新から時間がたった札ほど、色あせて見せる */
export function cardList(board: PublicBoard, fades: Record<MemberId, number>): HTMLElement {
  const list = el('ul', 'card-list');
  list.append(...MEMBERS.map((m) => cardItem(m, board[m], fades[m])));
  return list;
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

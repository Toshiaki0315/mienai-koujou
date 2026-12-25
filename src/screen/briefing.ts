// 工場の課題と、2週目の出来事を伝えることば（SPEC.md 7.3）。
// 伝えるのは、困っている様子だけ。どの場をどうすればよいかは言わない

import { BALANCE } from '../sim/balance';
import type { ChallengeId, SpotId } from '../sim/types';
import { el, primaryButton } from './dom';
import type { PublicIncident, PublicSituation } from './public-day';
import { san, SPOT_NAME, weekdayOf, weekName } from './words';

interface Words {
  title: string;
  story: string;
}

export const CHALLENGE: Readonly<Record<ChallengeId, Words>> = {
  empty: {
    title: '困りごとを出す場がない',
    story: 'かんばんも、朝会もありません。誰かが止まっていても、まわりには伝わっていません。',
  },
  unread: {
    title: 'かんばんを、誰も見ていない',
    story:
      '会議室に、かんばんが1枚あります。でも、前を通る人がほとんどいません。何も書かれないままです。',
  },
  scattered: {
    title: 'かんばんが、3か所に散らばっている',
    story:
      '入口、通路、給茶機に、1枚ずつあります。どれに書き、どれを見ればよいのか、人によって違います。',
  },
  noisy: {
    title: '知らせが、鳴りすぎている',
    story:
      '入口、通路、給茶機に、あんどんがあります。どれも工場じゅうに聞こえるので、鳴るたびに手が止まり、だんだん誰も顔を上げなくなりました。',
  },
  quiet: {
    title: '悪い知らせを、言い出しにくい',
    story: '朝会は毎朝開いています。でも、全員が「順調です」と言って終わる日が続いています。',
  },
};

/** 続けて遊ぶ2期目からの課題。場を整えたあとで、また起きたこととして伝える */
export const NEXT_CHALLENGE: Readonly<Record<ChallengeId, Words>> = {
  empty: {
    title: '困りごとを出す場が、まだない',
    story: '新しい仕事が届きました。困ったときに伝える場は、まだありません。',
  },
  unread: {
    title: 'かんばんが、見られなくなってきた',
    story:
      '工場の配置が変わり、みんながよく通る場所も変わりました。かんばんを見る習慣も、薄れてきています。',
  },
  scattered: {
    title: 'かんばんが、あちこちに増えた',
    story:
      '見やすくしようと、かんばんが増えました。入口にも、通路にも、給茶機にもあります。どれに書き、どれを見ればよいのか、人によって違います。',
  },
  noisy: {
    title: '知らせが、鳴りすぎている',
    story:
      '困ったらすぐ知らせようと、あんどんが増えました。入口にも、通路にも、給茶機にもあります。どれも工場じゅうに聞こえるので、鳴るたびに手が止まります。',
  },
  quiet: {
    title: '悪い知らせを、言い出しにくくなった',
    story:
      '新しい仕事が始まり、みんなの様子が少し硬くなりました。困っていても、「順調です」と言ってしまいそうです。',
  },
};

export const challengeWords = (challenge: ChallengeId, term: number): Words =>
  (term === 1 ? CHALLENGE : NEXT_CHALLENGE)[challenge];

const { hiddenLimit, andonLimit } = BALANCE.challenge;

/** 解決のめやす */
export const goalSentence = (challenge: ChallengeId, term: number): string =>
  challenge === 'noisy'
    ? `${weekName(term, 2)}の「見えなかった時間」を${hiddenLimit}時間以下に、あんどんで手が止まる時間を${andonLimit}時間以下にできれば、解決です`
    : `${weekName(term, 2)}の「見えなかった時間」を、合わせて${hiddenLimit}時間以下にできれば、解決です`;

/** 共用の場所が使えなくなったわけ */
const DETOUR: Readonly<Partial<Record<SpotId, string>>> = {
  entrance: '入口の前で工事が始まりました',
  corridor: '通路が、資材の仮置き場になりました',
  tea: '給茶機が故障しました',
};

function incidentWords(incident: PublicIncident): { title: string; story: string } {
  switch (incident.type) {
    case 'detour':
      return {
        title: DETOUR[incident.spot] ?? '',
        story: `しばらく、${SPOT_NAME[incident.spot]}の前を通る人はいなくなりそうです。`,
      };
    case 'trip':
      return {
        title: `${san(incident.member)}が、${weekdayOf(incident.until)}曜まで出張します`,
        story: 'そのあいだ、工場にはいません。自分の仕事は、出張先で進めます。',
      };
    case 'novelty':
      return {
        title: '新しい品種が加わりました',
        story: '慣れない作業が増えます。止まっていても、自分ではすぐに気づけないかもしれません。',
      };
  }
}

/** はじめの画面に出す、工場の課題 */
export function challengeCard(challenge: ChallengeId, term: number): HTMLElement {
  const { title, story } = challengeWords(challenge, term);
  const node = el('section', 'challenge-card');
  node.append(
    el('p', 'kicker', term === 1 ? 'この工場の課題' : `第${term}期の課題`),
    el('h2', '', title),
    el('p', '', story),
    el('p', 'note', goalSentence(challenge, term)),
  );
  return node;
}

/** 床の横に、いつも出しておく事情 */
export function situationNotes({ term, challenge, incident }: PublicSituation): HTMLElement[] {
  const line = (label: string, text: string) => {
    const node = el('p');
    node.append(el('b', '', label), text);
    return node;
  };
  const task = line('課題', challengeWords(challenge, term).title);
  return incident ? [task, line('今週', incidentWords(incident).title)] : [task];
}

/** 出来事が起きた朝に、1回だけ知らせる。読み終えたら onClose を呼ぶ */
export function announceIncident(
  parent: HTMLElement,
  incident: PublicIncident,
  term: number,
  onClose: () => void,
): void {
  const { title, story } = incidentWords(incident);
  const dialog = el('dialog', 'check incident');
  const heading = el('h2', '', title);
  heading.id = 'incident-title';
  dialog.setAttribute('aria-labelledby', heading.id);
  const buttons = el('div', 'buttons');
  buttons.append(primaryButton('わかりました', () => dialog.close()));
  dialog.append(el('p', 'kicker', `${weekName(term, 2)}の知らせ`), heading, el('p', '', story), buttons);
  dialog.addEventListener('close', () => {
    dialog.remove();
    onClose();
  });
  parent.append(dialog);
  dialog.showModal();
}

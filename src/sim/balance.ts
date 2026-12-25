// ゲームの数値はすべてここに置く。意味と使いどころは SPEC.md 4章。
// 変えたら npm run accept で、遊び方ごとの差が残っているか確かめる。

import type { DeptId, MemberId, SpotId, SpotTool, ToolId } from './types';

/** 部署ごとに2人ずつ並べる */
export const MEMBERS: readonly MemberId[] = [
  'sato',
  'takahashi',
  'tanaka',
  'ito',
  'suzuki',
  'watanabe',
];

export const DEPT: Readonly<Record<MemberId, DeptId>> = {
  sato: 'line',
  takahashi: 'line',
  tanaka: 'it',
  ito: 'it',
  suzuki: 'qa',
  watanabe: 'qa',
};

/** 並べた名前のそれぞれに、値を作る */
export const recordOf = <K extends string, T>(keys: readonly K[], make: (key: K) => T) =>
  Object.fromEntries(keys.map((key) => [key, make(key)])) as Record<K, T>;

export const forEachMember = <T>(make: (member: MemberId) => T) => recordOf(MEMBERS, make);

/** 場所に置く場か。ほかの場は、始めるか、やめるかだけ */
export const isSpotTool = (tool: ToolId): tool is SpotTool => tool === 'kanban' || tool === 'andon';

/** 誰もが通りうる共用の場所 */
export const SHARED_SPOTS: readonly SpotId[] = ['entrance', 'corridor', 'tea'];

/** そこであんどんを鳴らせば、工場のどこにいても聞こえるか。部署の中や会議室の音は、外まで届かない */
export const isHeardByAll = (spot: SpotId): boolean => SHARED_SPOTS.includes(spot);

/** 席の横にある場所。同じ部署の2人は、同じ場所のそばに座る */
const DEPT_SPOT: Readonly<Record<DeptId, SpotId>> = { line: 'line', it: 'itdesk', qa: 'lab' };
export const OWN_SPOT = forEachMember((m) => DEPT_SPOT[DEPT[m]]);

export const BALANCE = {
  // 期間（時間の単位は 1 時間 = 1 tick）
  days: 10,
  daysPerWeek: 5,
  ticksPerDay: 8,

  /** 1日の朝にできる操作の数 */
  morningLimit: 1,

  // 仕事の量
  cardsPerMember: 3,
  cardHours: { min: 13, max: 16 },
  blocksPerMember: 3,
  /** 詰まりが起きる位置。カードの 20% から 80% のあいだ */
  blockPosition: { min: 0.2, max: 0.8 },
  /** 誰の助けもなく自力で解くまでの時間 */
  selfSolveHours: 28,
  /** 解ける人が来てから解けるまでの時間。2人とも手が止まる */
  helpHours: 2,

  // 人ごとの違い
  /** 口に出しやすさ。朝会（ボードなし）とあんどんで使う */
  openness: { sato: 0.5, takahashi: 0.6, tanaka: 0.9, ito: 0.7, suzuki: 0.8, watanabe: 0.9 },
  /** 自分の詰まりに気づくまでの時間 */
  noticeHours: { sato: 1, takahashi: 2, tanaka: 1, ito: 2, suzuki: 3, watanabe: 1 },

  // 人の動き
  /** 席を離れて歩く時間。10時の休憩、昼休み明け、15時の休憩、帰りぎわ */
  walkTicks: [1, 3, 5, 7],
  passChance: { habit: 0.9, notHabit: 0.1, meeting: 0.05, othersDesk: 0.05 },
  /** 全員は通らない共用の場所を、ふだん通る人数。多いほうになる確率は manyChance */
  habitPeople: { few: 2, many: 4, manyChance: 0.5 },
  /** 席を立つしぐさの出やすさ */
  standUpChance: { stuck: 0.5, other: 0.12 },

  // 信頼（0 から 100）
  trust: {
    min: 0,
    max: 100,
    start: 55,
    high: 60,
    mid: 40,
    helped: 6,
    helper: 3,
    /** 夕方の時点で longStuckHours 以上止まっていた日 */
    longStuck: -3,
    longStuckHours: 8,
  },
  /** 詰まりを隠さず出す確率 */
  honesty: { high: 1, mid: 0.9, low: 0.15 },

  // 場ごとの効き目と手間（手間は 1 人あたりの時間）
  kanban: {
    freshStart: 0.9,
    freshAfterMove: 0.6,
    freshUp: 0.05,
    freshDown: -0.1,
    freshMin: 0.2,
    freshMax: 0.95,
    updateHours: 0.25,
  },
  /**
   * 会議室で開く会。まわりを気にせず話せるので、言い出せない確率がこの倍になる。
   * 口に出しやすさ（openness）は人によるので、変わらない
   */
  meetingRoom: { quietRate: 0.25 },
  standup: { baseHours: 0.25, hoursPerIssue: 0.25, maxHours: 0.75, gatherHours: 0.25 },
  andon: { interruptHours: 0.25, annoyedFromNthRing: 2, annoyedTrust: -4 },
  /** 夕会を開く時間（16時台）。長さの決まり方は朝会と同じ。一日の終わりは、少し言い出しにくい */
  evening: { tick: 6, tellChance: 0.8 },
  /** ふりかえり。金曜の17時台に会議室で開き、全員で課題と導入したい場を考える */
  retro: {
    tick: 7,
    hours: 1,
    trust: 5,
    /** 今日を入れて何日前までのことを話すか。1週間ぶん */
    lookBackDays: 5,
    /** 口に出しやすさがこれ以上の人は、書く場より話す場を先に思いつく */
    talkative: 0.7,
    /** 助けが来るまでが長い、知るのが遅いと感じる時間 */
    lateHours: 4,
    /** 自分で気づくのが遅れたと感じる時間 */
    unnoticedHours: 3,
    /** 手が止まると感じる、知らせの回数 */
    noisyTimes: 2,
    /** かんばんの前を通らないと言えるだけの、歩いた回数 */
    walksToTell: 3,
    /** 札が古いと感じる日数と、その枚数 */
    staleDays: 2,
    staleCards: 2,
  },
  chat: {
    /** 書き込みに気づく確率。毎日下がっていく */
    attentionStart: 0.9,
    attentionDown: -0.1,
    attentionMin: 0.3,
    /** 書き込みに気づいて手が止まる時間 */
    interruptHours: 0.25,
    /** 毎日、流れを追う時間 */
    readHours: 0.25,
  },
  /** 進み具合表。付けていれば、止まったことに自分ですぐ気づく */
  progress: {
    writeHours: 0.25,
    /** 夕方に止まったままの人は、遅れが表に残って気まずくなる */
    behindTrust: -3,
  },

  // 場が増えすぎたとき
  /** 知らせに気づく確率。あんどんとチャットを合わせて1つ、2つ、3つ、4つ以上のとき */
  noticeChance: [1, 0.7, 0.5, 0.35],
  /** 食い違う札を見た人の、確かめる手間と、赤い札を信じる確率 */
  confusion: { hours: 0.25, believeChance: 0.5 },
  /**
   * 別のボードに書いた困りごとを、もう書いたからと、ここには出さずに済ませる確率。
   * ボードの前を通ったときと、1枚目の前で開く会で使う
   */
  writtenElsewhere: { skipChance: 0.9 },
  /**
   * 二重に書く手間。伝える場の種類（会、かんばん、あんどん、チャット）が from つある日から、
   * 1つ増えるごとに moreHours ずつ増える。朝会と夕会は、合わせて1種類と数える
   */
  duplicate: { from: 3, hours: 0.5, moreHours: 0.25 },
  /** ボードかあんどんを動かした日の、探す手間 */
  moveHours: 0.5,

  // 近くで確かめる（1日1人まで）
  check: { hours: 0.5, watchedWithinDays: 2, watchedTrust: -12 },

  /** ニコニコカレンダー。気づいている困りごとで、1日にこれだけ止まっていれば「しんどい」 */
  mood: { badHours: 4 },

  // 工場の課題と、2週目の出来事
  challenge: {
    /** 誰も見ていないかんばんの鮮度 */
    unreadFreshness: 0.3,
    /** 悪い知らせを言い出しにくい工場の、はじめの信頼。長く止まる日が2日あると、言い出せなくなる */
    quietTrust: 43,
    /** 課題や出来事のある工場で、カードが短くなる時間。立て直しと対応にかかる分 */
    lighterHours: 1,
    /** 解決のめやす。第2週の、見えなかった時間の合計 */
    hiddenLimit: 20,
    /** 知らせが鳴りすぎる工場では、第2週にあんどんで手が止まる時間も減らす */
    andonLimit: 1,
  },
  /** 続けて遊ぶとき、次の期の始まりに、信頼が戻るところ。これより低い人だけが上がる */
  nextTerm: { trustAtLeast: 50 },
  incident: {
    day: 6,
    /** 出張の日数 */
    tripDays: 2,
    /** 新しい品種が加わってから、自分の詰まりに気づくまでに余計にかかる時間 */
    noveltyHours: 4,
    /** 出来事に合わせて場を直しても、S に届く日数 */
    responseDays: 2,
  },

  // 評価
  rank: { selfRunForA: 0.5, cardsForC: 15 },
} as const;

/** 週の終わりの日。ふりかえりを開けて、夕方には答え合わせがある */
export const isFriday = (day: number) => day % BALANCE.daysPerWeek === 0;

/** 全員のカードの枚数 */
export const TOTAL_CARDS = MEMBERS.length * BALANCE.cardsPerMember;

// シミュレーションと画面のあいだの約束。画面と合格テストはこの型だけを頼りにする。
// 項目を足すのは自由。名前や意味を変えるときは SPEC.md も直す。

export type MemberId = 'sato' | 'tanaka' | 'suzuki';

/** 置ける「場」。standup は朝会のこと */
export type ToolId = 'kanban' | 'standup' | 'andon';

/** 場を置ける場所。entrance / corridor / tea は共用、line / itdesk / lab は各自の席の横 */
export type SpotId = 'entrance' | 'corridor' | 'tea' | 'line' | 'itdesk' | 'lab' | 'meeting';

/** 朝の操作。1日に1つだけ */
export type MorningAction =
  | { type: 'none' }
  | { type: 'place'; tool: 'kanban' | 'andon'; spot: SpotId }
  | { type: 'place'; tool: 'standup' }
  | { type: 'move'; tool: 'kanban' | 'andon'; spot: SpotId }
  | { type: 'remove'; tool: ToolId };

/** day は 1 から 10、tick は 0（9時台）から 7（17時台） */
export interface Moment {
  day: number;
  tick: number;
}

/** help は助ける側と助けられる側の両方。done は自分のカードを全部終えた状態 */
export type Activity = 'work' | 'stuck' | 'help' | 'done';

/** 詰まりが「解ける人」に伝わっていない理由。判定は SPEC.md 5章 */
export type HiddenCause = 'no_place' | 'unnoticed' | 'no_chance' | 'stale' | 'unsaid';

/** 信頼の3段階。画面では表情だけで伝える */
export type TrustLevel = 'high' | 'mid' | 'low';

/** 場に使った時間の内訳 */
export type OverheadKind =
  | 'standup' // 朝会そのもの
  | 'gather' // 朝会の場所まで集まる
  | 'kanban' // ボードの更新
  | 'duplicate' // 場が3つあるときの二重記入
  | 'andon' // あんどんで手が止まる
  | 'move' // 動かした場を探す
  | 'check'; // 近くで確かめられて手が止まる

export interface Block {
  id: string;
  /** 止まっている人 */
  owner: MemberId;
  /** 解き方を知っている人 */
  needs: MemberId;
  status: 'future' | 'open' | 'solved';
  startedAt: Moment | null;
  solvedAt: Moment | null;
  solvedBy: 'help' | 'alone' | null;

  // ここから下はシミュレーションの内部用。昼の画面では使わない
  /** 何枚目のカードで起きるか。0 から */
  card: number;
  /** そのカードを何時間進めたところで起きるか */
  at: number;
  /** 止まった時間。助け合いの最中と、借りを消化しているあいだは増えない */
  stuckHours: number;
  /** 本人が気づいているか */
  noticed: boolean;
  /** あんどんを鳴らしたか。鳴らすのは1件につき1回まで */
  rung: boolean;
  /** 本人が気づいたうえで、最後に「順調」とした、またはあんどんを鳴らさなかった */
  unsaid: boolean;
  /** 札が赤くなってから、解ける人がボードの前にいながら見なかった */
  overlooked: boolean;
  /** 気づいている本人が、ボードの前にいながら更新しなかった */
  notUpdated: boolean;
}

/** ボードの札。書かれたままの内容なので、実態と違うことがある */
export interface BoardCard {
  status: 'ok' | 'stuck';
  /** 書いた時点で終わっていたカードの枚数 */
  cardsDone: number;
  /** 札に書いた詰まり。「順調」と書いたら null */
  blockId: string | null;
  updatedAt: Moment;
}

/** 起きたこと。プレイヤーに見せてよいものは SPEC.md 7章の表に従う */
export type SimEvent =
  | { type: 'block_started'; blockId: string; owner: MemberId }
  | { type: 'said_at_standup'; blockId: string; owner: MemberId }
  | ({ type: 'card_updated'; member: MemberId } & Omit<BoardCard, 'updatedAt'>)
  | { type: 'andon_rung'; blockId: string; owner: MemberId }
  | { type: 'help_started'; blockId: string; owner: MemberId; helper: MemberId }
  | { type: 'solved'; blockId: string; owner: MemberId; by: 'help' | 'alone' }
  | { type: 'card_done'; member: MemberId; card: number };

export interface HiddenBlock {
  blockId: string;
  owner: MemberId;
  needs: MemberId;
  cause: HiddenCause;
  /** 札には「止まり」と書いてあったか。同じ理由でも、答え合わせで出すことばが変わる */
  onBoard: boolean;
}

export interface TickLog {
  members: Record<
    MemberId,
    {
      activity: Activity;
      /** 席を立ったか。止まっている人ほど多い */
      stoodUp: boolean;
      /** この時間に前を通った場所。自分の席の横は含めない */
      passed: SpotId[];
      /** この時間の信頼。近くで確かめたときの表情にだけ使う（SPEC.md 7.1） */
      trustLevel: TrustLevel;
    }
  >;
  /** この時間に、解ける人がまだ知らない詰まり */
  hidden: HiddenBlock[];
  events: SimEvent[];
}

export interface DayLog {
  day: number;
  action: MorningAction;
  /** 近くで確かめた相手。確かめなければ null */
  check: { member: MemberId; tick: number } | null;
  /** 8時間ぶん */
  ticks: TickLog[];
  /** 3人の合計時間 */
  overhead: Record<OverheadKind, number>;
}

export interface GameState {
  seed: number;
  /** 次に始まる日。1 から 10。11 なら終了 */
  day: number;
  tools: {
    kanban: {
      spot: SpotId;
      /** 鮮度。ボードの前にいるときに、更新したり見たりする確率 */
      freshness: number;
      /** まだ一度も書いていなければ null */
      cards: Record<MemberId, BoardCard | null>;
    } | null;
    standup: boolean;
    andon: { spot: SpotId } | null;
  };
  members: Record<MemberId, MemberState>;
  blocks: Block[];
  history: DayLog[];
  /** 進行中の助け合い。日をまたぐことがある */
  helps: Help[];
  /** 乱数の状態 */
  rng: number;
}

export interface MemberState {
  cardsDone: number;
  trust: number;

  // ここから下はシミュレーションの内部用。昼の画面では使わない
  /** カード5枚それぞれにかかる時間 */
  cardHours: number[];
  /** 今のカードを進めた時間 */
  progress: number;
  /** 借り。以後の作業時間から差し引く */
  debt: number;
  /** ふだん通る共用の場所 */
  habits: SpotId[];
  /** 知っている詰まりの id。助けに行くかどうかは、これだけで決める */
  knows: string[];
}

export interface Help {
  blockId: string;
  owner: MemberId;
  helper: MemberId;
  /** 解けるまでの残り時間 */
  hoursLeft: number;
}

/** 近くで確かめてわかること */
export interface CheckReport {
  member: MemberId;
  activity: Activity;
  trustLevel: TrustLevel;
  block: { since: Moment; needs: MemberId } | null;
}

export interface GameResult {
  /** 0 から 15 */
  cardsDone: number;
  onTime: boolean;
  /** 自走度。0 から 1 */
  selfRunRate: number;
  rank: 'S' | 'A' | 'B' | 'C' | 'D';
  /** 朝の操作か確認をした日 */
  operatedDays: number[];
}

// シミュレーションと画面のあいだの約束。画面と合格テストはこの型だけを頼りにする。
// 項目を足すのは自由。名前や意味を変えるときは SPEC.md も直す。

/** 部署。製造、情報システム、品質保証 */
export type DeptId = 'line' | 'it' | 'qa';

/** 各部署に2人ずつ */
export type MemberId = 'sato' | 'takahashi' | 'tanaka' | 'ito' | 'suzuki' | 'watanabe';

/** 場所に置く場。何か所にも置ける */
export type SpotTool = 'kanban' | 'andon';
/** 場所のない場。朝会、夕会、チャット、進み具合表。始めるか、やめるかだけ */
export type HabitTool = 'standup' | 'evening' | 'chat' | 'progress';
/** 置ける「場」。ふりかえりは、金曜にだけ開ける。開いた日に1回だけ行う */
export type ToolId = SpotTool | HabitTool | 'retro';

/** 場を置ける場所。entrance / corridor / tea は共用、line / itdesk / lab は各部署の席の横 */
export type SpotId = 'entrance' | 'corridor' | 'tea' | 'line' | 'itdesk' | 'lab' | 'meeting';

/** 朝の操作。1日にできる数は、GameState の morningLimit まで */
export type MorningAction =
  | { type: 'none' }
  | { type: 'place'; tool: SpotTool; spot: SpotId }
  | { type: 'place'; tool: HabitTool }
  /** 2つめからは place ではなく add。同じ種類の場がすでにあるときだけできる */
  | { type: 'add'; tool: SpotTool; spot: SpotId }
  /** from は今ある場所。2つ以上あるときは、どれのことかを必ず示す */
  | { type: 'move'; tool: SpotTool; spot: SpotId; from?: SpotId }
  | { type: 'remove'; tool: SpotTool | HabitTool; from?: SpotId }
  /** 今日の終わりに、会議室でふりかえりを開く。金曜だけ */
  | { type: 'hold'; tool: 'retro' };

/** day は 1 から 10、tick は 0（9時台）から 7（17時台） */
export interface Moment {
  day: number;
  tick: number;
}

/** help は助ける側と助けられる側の両方。done は自分のカードを全部終えた状態 */
export type Activity = 'work' | 'stuck' | 'help' | 'done';

/** 詰まりが「解ける人」に伝わっていない理由。判定は SPEC.md 5章 */
export type HiddenCause = 'no_place' | 'unnoticed' | 'no_chance' | 'stale' | 'unsaid';

/**
 * 本人が出したのに、伝わらなかったこと。HiddenCause に重ねて記録する。
 * unheard は、あんどんの音が、解ける人のいる所まで届かなかった。
 * ignored は、知らせが埋もれて気に留めてもらえなかった。confused は、ボードごとに札が食い違って迷った。
 * elsewhere は、解ける人がボードを見たが、書いてあるのは別のボードだった
 */
export type Overload = 'unheard' | 'ignored' | 'confused' | 'elsewhere';

/** 信頼の3段階。画面では表情だけで伝える */
export type TrustLevel = 'high' | 'mid' | 'low';

/** ニコニコカレンダーに貼る顔。いい調子、ふつう、しんどい */
export type Mood = 'good' | 'fair' | 'bad';

/**
 * 工場の課題。はじめに、どんなことで困っているか（SPEC.md 4.8）。
 * empty は、困りごとを出す場がない。unread は、かんばんを誰も見ていない。scattered は、かんばんが何枚もある。
 * noisy は、知らせが鳴りすぎる。quiet は、悪い知らせを言い出しにくい
 */
export type ChallengeId = 'empty' | 'unread' | 'scattered' | 'noisy' | 'quiet';

/** 2週目の月曜の朝に起きること（SPEC.md 4.9） */
export type Incident =
  /** 全員が通っていた from に、人が来なくなる。代わりに to を通る */
  | { type: 'detour'; from: SpotId; to: SpotId }
  /** member が until の日まで出張する。工場には、いない */
  | { type: 'trip'; member: MemberId; until: number }
  /** 新しい品種が加わり、止まっていることに、自分では気づきにくくなる */
  | { type: 'novelty' };

/** 工場ごとの事情。はじめに置いてある場と、2週目の出来事 */
export interface Factory {
  challenge: ChallengeId;
  /** 置いた順 */
  kanban: SpotId[];
  andon: SpotId[];
  standup: boolean;
  evening: boolean;
  chat: boolean;
  progress: boolean;
  incident: Incident | null;
}

/** 場に使った時間の内訳 */
export type OverheadKind =
  | 'standup' // 朝会そのもの
  | 'gather' // 朝会や夕会の場所まで集まる
  | 'kanban' // ボードの更新
  | 'duplicate' // 場が3つ以上あるときの二重記入
  | 'evening' // 夕会そのもの
  | 'retro' // ふりかえり
  | 'chat' // チャットを追う、書き込みで手が止まる
  | 'progress' // 進み具合表を付ける
  | 'confusion' // ボードの食い違いを確かめる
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
  /** 本人が気づいた時刻。助けに来た人に「いつから困っていたか」を話すときに使う */
  noticedAt: Moment | null;
  /** あんどんを鳴らして、解ける人が気づいたか。気づかれたら、同じ詰まりではもう鳴らさない */
  rung: boolean;
  /** この詰まりで鳴らして、灯りがついたままのあんどんの場所。解けたら消える */
  lamps: SpotId[];
  /** 本人が、どこかの場で一度でも伝えたか。伝えたことは、誰も気づかなくても消えない */
  told: boolean;
  /** 本人が気づいたうえで、まだ一度も伝えられずにいる。「順調」としたか、鳴らすか書き込むかをためらった */
  unsaid: boolean;
  /** 札が赤くなってから、解ける人がボードの前にいながら見なかった */
  overlooked: boolean;
  /** 気づいている本人が、ボードの前にいながら更新しなかった */
  notUpdated: boolean;
  /** 解ける人に、あんどんの音が届かなかったか、知らせを気に留めてもらえなかったか、ボードのことで行き違った。最後に起きたもの */
  overload: Overload | null;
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

export interface Board {
  spot: SpotId;
  /** この場所に置いた日。動かしたら、その日になる */
  placedOn: number;
  /** 鮮度。ボードの前にいるときに、更新したり見たりする確率 */
  freshness: number;
  /** まだ一度も書いていなければ null */
  cards: Record<MemberId, BoardCard | null>;
}

/** 詰まりを、どこで知ったか。かんばんとあんどんなら、どこのものかも残す */
export type HeardFrom =
  | { by: 'kanban' | 'andon'; spot: SpotId }
  | { by: 'standup' | 'evening' | 'chat' };

/** ふりかえりで話に出る、気になっていること（SPEC.md 4.6） */
export type ConcernId =
  | 'boards_differ' // ボードごとに違うことが書いてあって、迷った
  | 'noisy' // 知らせに何度も手を止められた
  | 'board_unseen' // かんばんの前を通らない
  | 'andon_unheard' // あんどんを鳴らしても、聞きたい相手まで届かない
  | 'no_place' // 困ったのに、出す場がなかった
  | 'silent' // 困っているのに、言い出せなかった
  | 'unnoticed' // 止まっていることに、自分でも気づくのが遅れた
  | 'long_wait' // 困ってから、助けが来るまで長かった
  | 'late_news' // 助けに行って、相手が前から困っていたと知った
  | 'busy' // 同じことを、いくつもの場に出している
  | 'board_stale' // 見た札が、古いままだった
  | 'many_boards' // ボードが何枚もあって、どこに書けばよいか迷う
  | 'out_of_sight'; // ほかの人のことが、席からはわからない

/** 入れたい場。move は今あるかんばんを動かす、reduce は数を減らす */
export interface Wish {
  tool: SpotTool | HabitTool;
  how: 'start' | 'move' | 'reduce';
}

/**
 * ふりかえりで、全員で考えたこと。気になることが出なければ、どれも null。
 * 気になることはあっても、今ある場のほかに思いつかなければ、wish だけが null
 */
export interface RetroNote {
  /** 課題 */
  concern: ConcernId | null;
  /** 話に出てくる人 */
  about: MemberId | null;
  /** 導入したい場か、変えたい場 */
  wish: Wish | null;
}

/** 起きたこと。プレイヤーに見せてよいものは SPEC.md 7章の表に従う */
export type SimEvent =
  | { type: 'block_started'; blockId: string; owner: MemberId }
  /** 本人が、止まっていることに気づいた */
  | { type: 'noticed'; blockId: string; owner: MemberId }
  /** member が、ほかの人の詰まりを初めて知った */
  | ({ type: 'learned'; blockId: string; member: MemberId } & HeardFrom)
  | { type: 'said_at_standup'; blockId: string; owner: MemberId }
  | { type: 'said_at_evening'; blockId: string; owner: MemberId }
  /** 会で、別のボードにもう書いたので、中身は話さなかった */
  | { type: 'said_elsewhere'; blockId: string; owner: MemberId }
  | ({ type: 'card_updated'; member: MemberId; spot: SpotId } & Omit<BoardCard, 'updatedAt'>)
  /** interrupted は、気づいて手を止めた人。もう知っている困りごとでも、手は止まる */
  | { type: 'andon_rung'; blockId: string; owner: MemberId; spot: SpotId; interrupted: MemberId[] }
  /** 鳴らした人の困りごとが解けて、あんどんの灯りが消えた */
  | { type: 'andon_off'; blockId: string; owner: MemberId }
  | { type: 'chat_posted'; blockId: string; owner: MemberId; interrupted: MemberId[] }
  /** member が、about さんの札がボードごとに違うのを見て迷った。spot は、違いに気づいたボード */
  | { type: 'puzzled'; member: MemberId; about: MemberId; spot: SpotId }
  /** ふりかえりを開き、全員で課題と導入したい場を考えた */
  | { type: 'retro_held'; note: RetroNote }
  /** troubledSince は、助けに行った人が相手から聞いた、いつから困っていたか */
  | {
      type: 'help_started';
      blockId: string;
      owner: MemberId;
      helper: MemberId;
      troubledSince: Moment;
    }
  /** どちらかが出張して離れ、前の日からの助け合いが途切れた */
  | { type: 'help_cut_off'; blockId: string; owner: MemberId; helper: MemberId }
  | { type: 'solved'; blockId: string; owner: MemberId; by: 'help' | 'alone' }
  | { type: 'card_done'; member: MemberId; card: number };

export interface HiddenBlock {
  blockId: string;
  owner: MemberId;
  needs: MemberId;
  cause: HiddenCause;
  /** 本人が出したのに伝わらなかったのなら、その中身 */
  overload: Overload | null;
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
  /** この時間が終わったときに、全員に残っている仕事の時間。答え合わせで初めて見せる */
  workLeft: number;
  events: SimEvent[];
}

export interface DayLog {
  day: number;
  /** 朝の操作。した順。何もしなければ空 */
  actions: MorningAction[];
  /** 近くで確かめた相手。確かめなければ null */
  check: { member: MemberId; tick: number } | null;
  /** 8時間ぶん */
  ticks: TickLog[];
  /** 全員の合計時間 */
  overhead: Record<OverheadKind, number>;
  /** 夕方に、各自が貼った顔。本人が選んだものなので、実態と違うことがある。出張中なら null */
  moods: Record<MemberId, Mood | null>;
}

export interface GameState {
  seed: number;
  /** 何期目か。1期は2週間。続けて遊ぶたびに1つ増える */
  term: number;
  /**
   * 前の期の、最後の1週間の記録。1期目なら空。月曜の朝に、先週のこととして見せるためと、
   * 確かめられたことや、ふりかえりで話したことを、メンバーが期をまたいで覚えているため
   */
  earlier: readonly DayLog[];
  factory: Factory;
  /** その期の、次に始まる日。1 から 10。11 なら終了 */
  day: number;
  /** 1日の朝にできる操作の数 */
  morningLimit: number;
  tools: {
    /** 置いた順。朝会と夕会は、1枚目の前で開く */
    kanban: Board[];
    andon: { spot: SpotId }[];
    standup: boolean;
    evening: boolean;
    /** attention は、書き込みに気づく確率。日がたつほど下がる */
    chat: { attention: number } | null;
    progress: boolean;
    /** 今日、ふりかえりを開くか。1日が終わると false に戻る */
    retro: boolean;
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
  /** カードそれぞれにかかる時間 */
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
  /** 0 から 18 */
  cardsDone: number;
  onTime: boolean;
  /** 自走度。0 から 1 */
  selfRunRate: number;
  rank: 'S' | 'A' | 'B' | 'C' | 'D';
  /** 朝の操作か確認をした日 */
  operatedDays: number[];
}

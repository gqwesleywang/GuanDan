/**
 * 满级掼蛋核心类型定义（零 DOM / 零 React 依赖）。
 */

export type Seat = 0 | 1 | 2 | 3;
export type Team = 0 | 1;

/** 花色：0=♠黑桃, 1=♥红桃, 2=♣梅花, 3=♦方块, 4=王 */
export type Suit = 0 | 1 | 2 | 3 | 4;

/** 牌点：2..10, 11=J, 12=Q, 13=K, 14=A, 15=小王, 16=大王 */
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16;
export type LevelRank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

/** 两副扑克 108 张牌的唯一编码：0..107 */
export type CardId = number;

export type ComboType =
  | 'single'
  | 'pair'
  | 'triple'
  | 'fullHouse'
  | 'straight'
  | 'tube'
  | 'plate'
  | 'bomb'
  | 'straightFlush'
  | 'kingBomb';

/** 逢人配（红桃级牌）在组合中替代的目标牌点与花色 */
export interface WildBinding {
  cardId: CardId;
  asRank: Rank;
  asSuit: Suit;
}

export interface Combo {
  type: ComboType;
  cards: CardId[];
  /** 同类牌型比较值（单/对/三/三带二/炸弹按 rankPower；顺子/同花顺/连对/钢板按最小自然点 1..13；天王炸=99） */
  mainPower: number;
  /** 炸弹等级：0=非炸弹, 1=4炸, 2=5炸, 3=同花顺, 4=6炸, 5=7炸, 6=8炸, 7=9炸, 8=10炸, 9=天王炸 */
  bombTier: number;
  length: number;
  wildBindings: WildBinding[];
  /** 按规则第八条规范化排列的展示顺序（顺子/连对/钢板左小右大，三带对三张在左对子在右，逢人配居替位） */
  displayOrder: CardId[];
}

export type AiDifficulty = 'easy' | 'normal' | 'hard' | 'master';
export type MatchMode = 'classicA' | 'fastFour';

export interface GameConfig {
  mode: MatchMode;
  startLevel: LevelRank;
  tributeEnabled: boolean;
  /** 打 A 连续未过多少次退回打 2（0 表示永不退回） */
  maxAFailBeforeReset: number;
  /** 计副制总局数（仅 mode === 'fastFour' 生效） */
  maxRounds: number;
}

export type Phase = 'tribute' | 'returnTribute' | 'playing' | 'roundOver' | 'matchOver';

export interface TributePair {
  from: Seat;
  to: Seat | null;
  tributeCard: CardId | null;
  returnCard: CardId | null;
}

export interface TributeState {
  kind: 'single' | 'double';
  pairs: TributePair[];
  pendingTribute: Seat[];
  pendingReturn: Seat[];
  antiTributeSeats: Seat[];
  /** 上一局第一名与第二名（双贡配对用） */
  prevFirst: Seat;
  prevSecond: Seat;
}

export interface TrickPlay {
  seat: Seat;
  combo: Combo;
}

export interface RoundSummary {
  round: number;
  finishOrder: [Seat, Seat, Seat, Seat];
  winningTeam: Team;
  levelGain: 1 | 2 | 3;
  isDoubleDown: boolean;
  passedA: boolean;
  failedA: boolean;
  aResetToTwo: boolean;
  prevLevels: [LevelRank, LevelRank];
  nextLevels: [LevelRank, LevelRank];
  nextDeclarerTeam: Team;
}

export interface GameState {
  seed: number;
  round: number;
  config: GameConfig;
  teamLevels: [LevelRank, LevelRank];
  declarerTeam: Team;
  levelRank: LevelRank;
  aFailCounts: [number, number];
  phase: Phase;
  hands: [CardId[], CardId[], CardId[], CardId[]];
  turn: Seat;
  leader: Seat;
  lastPlay: TrickPlay | null;
  /** 当前一圈各家最近表态（用于桌面展示，新圈清空） */
  tablePlays: [Combo | 'pass' | null, Combo | 'pass' | null, Combo | 'pass' | null, Combo | 'pass' | null];
  passedSeats: Seat[];
  finishOrder: Seat[];
  tribute: TributeState | null;
  /** 首副牌翻出定先手的牌张（规则第七条） */
  flipCard: CardId | null;
  roundSummary: RoundSummary | null;
  matchWinner: Team | null;
  playedCards: CardId[];
  playedCount: number;
  step: number;
}

export type Action =
  | { t: 'tribute'; seat: Seat; card: CardId }
  | { t: 'returnTribute'; seat: Seat; card: CardId }
  | { t: 'play'; seat: Seat; cards: CardId[]; comboType?: ComboType; mainPower?: number }
  | { t: 'pass'; seat: Seat };

export type GameEvent =
  | {
      t: 'deal';
      round: number;
      levelRank: LevelRank;
      declarerTeam: Team;
      firstSeat: Seat;
      flipCard: CardId | null;
    }
  | { t: 'antiTribute'; seats: Seat[]; leader: Seat }
  | { t: 'tribute'; from: Seat; card: CardId }
  | { t: 'tributeAssigned'; pairs: { from: Seat; to: Seat; card: CardId }[] }
  | { t: 'returnTribute'; from: Seat; to: Seat; card: CardId }
  | { t: 'play'; seat: Seat; combo: Combo; remaining: number }
  | { t: 'pass'; seat: Seat }
  | { t: 'report'; seat: Seat; remaining: number }
  | { t: 'finish'; seat: Seat; place: 1 | 2 | 3 | 4 }
  | { t: 'trickClear'; nextLeader: Seat; catchWind: boolean }
  | { t: 'roundOver'; summary: RoundSummary }
  | { t: 'matchOver'; winner: Team; summary: RoundSummary };

/**
 * 本副 / 全场结算弹窗（紧凑翠玉鎏金领奖台，零冗余说明）。
 */

import { teamOf } from '../../engine/cards.ts';
import { PLACE_LABEL, RANK_LABEL } from '../../engine/config.ts';
import type { GameState, Seat } from '../../engine/types.ts';
import { PlayingCard } from './PlayingCard.tsx';

interface SettlementModalProps {
  state: GameState;
  mySeat: Seat;
  seatNames?: readonly string[];
  canControl: boolean;
  onNextRound: () => void;
  onNewMatch: () => void;
  onBackLobby: () => void;
}

const DEFAULT_NAMES = ['本家', '下家', '队友', '上家'] as const;

export function SettlementModal({
  state,
  mySeat,
  seatNames,
  canControl,
  onNextRound,
  onNewMatch,
  onBackLobby,
}: SettlementModalProps) {
  const sum = state.roundSummary;
  if (sum === null) return null;

  const myTeam = teamOf(mySeat);
  const myTeamWon = sum.winningTeam === myTeam;
  const isMatchOver = state.phase === 'matchOver';
  const matchWon = state.matchWinner === myTeam;

  const headline = isMatchOver
    ? matchWon
      ? sum.passedA
        ? '过 A 夺冠'
        : '全场获胜'
      : '本场惜败'
    : myTeamWon
      ? sum.failedA
        ? sum.aResetToTwo
          ? '打 A 退回 2'
          : '打 A 未过'
        : sum.isDoubleDown
          ? `双上 +${sum.levelGain} 级`
          : `胜 +${sum.levelGain} 级`
      : sum.isDoubleDown
        ? '双下'
        : '本副惜败';

  const winPrev = RANK_LABEL[sum.prevLevels[sum.winningTeam]];
  const winNext = RANK_LABEL[sum.nextLevels[sum.winningTeam]];

  return (
    <div className="modal-backdrop is-settlement-backdrop" data-testid="settlement-modal">
      <div className="modal-card settle-card" role="dialog" aria-modal="true" aria-label="牌局结算">
        <div className={`settle-banner ${myTeamWon ? 'is-win' : 'is-lose'}`}>
          <h2>{headline}</h2>
          <div className="settle-level-jump">
            <span>{sum.winningTeam === myTeam ? '己方' : '对方'}</span>
            <strong>{winPrev}</strong>
            <span className="jump-arrow">→</span>
            <strong className="is-next">{winNext}</strong>
          </div>
        </div>

        <div className="settle-rows">
          {sum.finishOrder.map((seat, idx) => {
            const place = (idx + 1) as 1 | 2 | 3 | 4;
            const rel = (((seat - mySeat) + 4) % 4) as 0 | 1 | 2 | 3;
            const isAlly = teamOf(seat) === myTeam;
            const remCards = state.hands[seat];
            return (
              <div
                key={seat}
                className={`settle-row${isAlly ? ' is-ally' : ' is-opp'}${seat === mySeat ? ' is-me' : ''}`}
              >
                <span className={`place-medal is-p${place}`}>{PLACE_LABEL[place]}</span>
                <span className="settle-name">{seatNames?.[seat] ?? DEFAULT_NAMES[rel]}</span>
                <div className="settle-rem-cards">
                  {remCards.length === 0 ? (
                    <span className="cleared-tag">已出完</span>
                  ) : (
                    <>
                      {remCards.slice(0, 8).map((id) => (
                        <PlayingCard key={id} cardId={id} levelRank={state.levelRank} size="xs" />
                      ))}
                      {remCards.length > 8 ? (
                        <span className="more-cnt">+{remCards.length - 8}</span>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="modal-actions">
          {canControl ? (
            isMatchOver ? (
              <button
                type="button"
                className="gd-btn is-play"
                data-testid="btn-new-match"
                onClick={onNewMatch}
              >
                再来一场
              </button>
            ) : (
              <button
                type="button"
                className="gd-btn is-play"
                data-testid="btn-next-round"
                onClick={onNextRound}
              >
                下一副
              </button>
            )
          ) : (
            <span className="wait-chip">等待房主</span>
          )}
          <button
            type="button"
            className="gd-btn is-pass"
            data-testid="btn-settle-lobby"
            onClick={onBackLobby}
          >
            大厅
          </button>
        </div>
      </div>
    </div>
  );
}

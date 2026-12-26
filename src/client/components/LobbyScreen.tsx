/**
 * 首页大厅与联机房间候座（零副标题、零长段说明，靠图形化十字牌桌选座与状态徽章直觉表达）。
 */

import { useState } from 'react';
import {
  AI_DIFFICULTIES,
  AI_DIFFICULTY_LABEL,
  MATCH_MODE_LABEL,
} from '../../engine/config.ts';
import type { AiDifficulty, MatchMode, Seat } from '../../engine/types.ts';
import type { AiSpeed, RoomSnapshot, RoomSummary } from '../../shared/lanProtocol.ts';
import type { LanConnectionStatus, LanInfo } from '../net/lanClient.ts';
import { LobbyCrestLogo } from './BrandLogo.tsx';

interface LobbyScreenProps {
  playerName: string;
  onChangePlayerName: (name: string) => void;
  matchMode: MatchMode;
  onChangeMatchMode: (mode: MatchMode) => void;
  aiDifficulty: AiDifficulty;
  onChangeAiDifficulty: (diff: AiDifficulty) => void;
  connStatus: LanConnectionStatus;
  rooms: readonly RoomSummary[];
  lanInfo: LanInfo | null;
  snapshot: RoomSnapshot | null;
  lanError: string | null;
  onClearLanError: () => void;
  onSoloStart: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onToggleReady: (ready: boolean) => void;
  onSwitchSeat: (seat: Seat) => void;
  onToggleSeatAi: (seat: Seat, enabled: boolean) => void;
  onChangeRoomSpeed: (speed: AiSpeed) => void;
  onChangeRoomDifficulty: (diff: AiDifficulty) => void;
  onChangeRoomMode: (mode: MatchMode) => void;
  onStartMatch: () => void;
  onRefreshRooms: () => void;
  onOpenLeaderboard: () => void;
}

const MATCH_MODES: readonly MatchMode[] = ['classicA', 'fastFour'];
const SPEEDS: readonly { id: AiSpeed; label: string }[] = [
  { id: 'slow', label: '慢' },
  { id: 'normal', label: '中' },
  { id: 'fast', label: '快' },
];

export function LobbyScreen({
  playerName,
  onChangePlayerName,
  matchMode,
  onChangeMatchMode,
  aiDifficulty,
  onChangeAiDifficulty,
  connStatus,
  rooms,
  lanInfo,
  snapshot,
  lanError,
  onClearLanError,
  onSoloStart,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onToggleReady,
  onSwitchSeat,
  onToggleSeatAi,
  onChangeRoomSpeed,
  onChangeRoomDifficulty,
  onChangeRoomMode,
  onStartMatch,
  onRefreshRooms,
  onOpenLeaderboard,
}: LobbyScreenProps) {
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);

  const shareUrl =
    lanInfo && lanInfo.urls.length > 0
      ? lanInfo.urls[0]!
      : typeof window !== 'undefined'
        ? window.location.origin
        : '';

  const copyShare = (): void => {
    if (!shareUrl || typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard.writeText(shareUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  /* ---------------- 联机房间候座（十字对坐图，同色即搭档） ---------------- */
  if (snapshot !== null && snapshot.phase === 'lobby') {
    const isHost = snapshot.mySeat === snapshot.hostSeat;
    const myInfo = snapshot.seats[snapshot.mySeat];
    const unready = snapshot.seats.some((s) => s.mode === 'human' && !s.isHost && !s.ready);
    const canStart = isHost && !unready;

    // 十字方位：上=2(北·红/金队), 下=0(南·金队), 左=3(西·青队), 右=1(东·青队)
    const crossOrder: readonly { seat: Seat; pos: string; teamCls: string }[] = [
      { seat: 2, pos: 'is-top', teamCls: 'is-ally' },
      { seat: 3, pos: 'is-left', teamCls: 'is-opp' },
      { seat: 1, pos: 'is-right', teamCls: 'is-opp' },
      { seat: 0, pos: 'is-bottom', teamCls: 'is-ally' },
    ];

    return (
      <div className="lobby-wrap" data-testid="room-lobby">
        <div className="lobby-card is-room">
          <div className="lobby-room-top">
            <div className="lobby-room-id">
              <span className="room-code-badge">#{snapshot.code}</span>
              <span className="room-mode-tag">{MATCH_MODE_LABEL[snapshot.matchMode]}</span>
            </div>
            <div className="lobby-room-top-right">
              {shareUrl ? (
                <button type="button" className="mini-pill" onClick={copyShare}>
                  {copied ? '已复制' : shareUrl.replace(/^https?:\/\//, '')}
                </button>
              ) : null}
              <button
                type="button"
                className="mini-pill is-ghost"
                data-testid="leave-room"
                onClick={onLeaveRoom}
              >
                离开
              </button>
            </div>
          </div>

          <div className="cross-table" data-testid="cross-table">
            <div className="cross-axis-v" aria-hidden="true" />
            <div className="cross-axis-h" aria-hidden="true" />
            <div className="cross-center-badge" aria-hidden="true">
              对家同队
            </div>

            {crossOrder.map(({ seat, pos, teamCls }) => {
              const s = snapshot.seats[seat];
              const isMe = s.seat === snapshot.mySeat;
              return (
                <div
                  key={seat}
                  data-testid={`lobby-seat-${seat}`}
                  className={`cross-seat ${pos} ${teamCls}${isMe ? ' is-me' : ''}${s.mode === 'empty' ? ' is-empty' : ''}`}
                >
                  <div className="cross-seat-top">
                    <span className={`seat-team-dot ${teamCls}`} />
                    <span className="cross-seat-name">{s.name}</span>
                    {s.isHost ? <span className="seat-tag is-gold">房主</span> : null}
                    {s.mode === 'human' && !s.isHost ? (
                      <span className={`seat-tag ${s.ready ? 'is-ok' : 'is-warn'}`}>
                        {s.ready ? '就绪' : '待准备'}
                      </span>
                    ) : null}
                    {s.mode === 'ai' ? <span className="seat-tag is-bot">电脑</span> : null}
                  </div>
                  <div className="cross-seat-ops">
                    {s.mode !== 'human' ? (
                      <button
                        type="button"
                        className="tiny-btn"
                        data-testid={`switch-seat-${seat}`}
                        onClick={() => onSwitchSeat(seat)}
                      >
                        入座
                      </button>
                    ) : null}
                    {isHost && s.mode !== 'human' ? (
                      <button
                        type="button"
                        className="tiny-btn is-muted"
                        onClick={() => onToggleSeatAi(seat, s.mode !== 'ai')}
                      >
                        {s.mode === 'ai' ? '空位' : '电脑'}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          {isHost ? (
            <div className="lobby-opts-bar">
              <div className="pill-group" role="radiogroup" aria-label="赛制">
                {MATCH_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={snapshot.matchMode === m}
                    className={`seg-pill${snapshot.matchMode === m ? ' is-active' : ''}`}
                    onClick={() => onChangeRoomMode(m)}
                  >
                    {MATCH_MODE_LABEL[m]}
                  </button>
                ))}
              </div>
              <div className="pill-group" role="radiogroup" aria-label="电脑难度">
                {AI_DIFFICULTIES.map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={snapshot.aiDifficulty === d}
                    className={`seg-pill${snapshot.aiDifficulty === d ? ' is-active' : ''}`}
                    onClick={() => onChangeRoomDifficulty(d)}
                  >
                    {AI_DIFFICULTY_LABEL[d]}
                  </button>
                ))}
              </div>
              <div className="pill-group" role="radiogroup" aria-label="速度">
                {SPEEDS.map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    role="radio"
                    aria-checked={snapshot.aiSpeed === sp.id}
                    className={`seg-pill${snapshot.aiSpeed === sp.id ? ' is-active' : ''}`}
                    onClick={() => onChangeRoomSpeed(sp.id)}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {lanError ? (
            <div className="lobby-err" role="alert">
              <span>{lanError}</span>
              <button type="button" onClick={onClearLanError}>
                ✕
              </button>
            </div>
          ) : null}

          <div className="lobby-room-cta">
            {isHost ? (
              <button
                type="button"
                className="gd-btn is-play is-wide"
                data-testid="start-match"
                disabled={!canStart}
                onClick={onStartMatch}
              >
                开始牌局
              </button>
            ) : (
              <button
                type="button"
                className={`gd-btn is-wide ${myInfo.ready ? 'is-hint' : 'is-play'}`}
                data-testid="toggle-ready"
                onClick={() => onToggleReady(!myInfo.ready)}
              >
                {myInfo.ready ? '已就绪' : '准备'}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  /* ---------------- 首页大厅 ---------------- */
  const openRooms = rooms.filter((r) => r.phase === 'lobby');
  const online = connStatus === 'connected';

  return (
    <div className="lobby-wrap" data-testid="home-lobby">
      <div className="lobby-card is-home">
        {/* 卡片内嵌金丝装饰线条（顶部、底部与四角渐隐金丝） */}
        <span className="lobby-wire is-top" aria-hidden="true" />
        <span className="lobby-wire is-bottom" aria-hidden="true" />
        <span className="lobby-wire-corner is-tl" aria-hidden="true" />
        <span className="lobby-wire-corner is-tr" aria-hidden="true" />
        <span className="lobby-wire-corner is-bl" aria-hidden="true" />
        <span className="lobby-wire-corner is-br" aria-hidden="true" />

        {/* 右上角积分榜单入口 */}
        <button
          type="button"
          className="lobby-rank-btn"
          data-testid="open-leaderboard"
          onClick={onOpenLeaderboard}
        >
          <span className="lobby-rank-gem" aria-hidden="true" />
          积分榜单
        </button>

        {/* 1. 居中 3× 双鹤海浪圆形主 Logo */}
        <div className="lobby-hero-crest">
          <LobbyCrestLogo className="lobby-crest-svg" />
        </div>

        {/* 2. 赛制与难度分两行居中排布 */}
        <div className="lobby-config-rows">
          <div className="pill-group" role="radiogroup" aria-label="赛制">
            {MATCH_MODES.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={matchMode === m}
                data-testid={`mode-${m}`}
                className={`seg-pill${matchMode === m ? ' is-active' : ''}`}
                onClick={() => onChangeMatchMode(m)}
              >
                {MATCH_MODE_LABEL[m]}
              </button>
            ))}
          </div>

          <div className="pill-group" role="radiogroup" aria-label="电脑难度">
            {AI_DIFFICULTIES.map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={aiDifficulty === d}
                data-testid={`diff-${d}`}
                className={`seg-pill${aiDifficulty === d ? ' is-active' : ''}`}
                onClick={() => onChangeAiDifficulty(d)}
              >
                {AI_DIFFICULTY_LABEL[d]}
              </button>
            ))}
          </div>
        </div>

        {/* 3. 单人开局主按钮 */}
        <div className="lobby-solo-row">
          <button
            type="button"
            className="gd-btn is-play is-hero lobby-solo-btn"
            data-testid="solo-start"
            onClick={onSoloStart}
          >
            单人开局
          </button>
        </div>

        {/* 金丝分隔线：将联机功能区与上方单人区清晰隔开 */}
        <div className="lobby-gold-divider" aria-hidden="true">
          <span className="lobby-gold-divider-gem" />
        </div>

        {lanError ? (
          <div className="lobby-err" role="alert">
            <span>{lanError}</span>
            <button type="button" onClick={onClearLanError}>
              ✕
            </button>
          </div>
        ) : null}

        {/* 4. 联机功能区：联机在线 + 用户名 + 创建房间 / 房号 / 加入 / 刷新 + 房间列表 */}
        <div className="lobby-lan-section">
          <div className="lobby-lan-bar">
            <span className={`conn-dot is-${connStatus}`} data-testid="lan-conn-status">
              <i />
              {online ? '联机在线' : connStatus === 'connecting' ? '连接中' : '单机'}
            </span>
            <input
              type="text"
              className="name-input"
              data-testid="player-name-input"
              aria-label="昵称"
              maxLength={14}
              placeholder="昵称"
              value={playerName}
              onChange={(e) => onChangePlayerName(e.target.value)}
            />
          </div>

          <div className="lobby-lan-actions">
            <button
              type="button"
              className="gd-btn is-hint is-compact lobby-create-btn"
              data-testid="create-room"
              disabled={!online}
              onClick={onCreateRoom}
            >
              创建房间
            </button>
            <form
              className="join-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (joinCode.trim()) onJoinRoom(joinCode.trim());
              }}
            >
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                className="code-input"
                data-testid="join-code-input"
                aria-label="房间号"
                placeholder="房号"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
              />
              <button
                type="submit"
                className="gd-btn is-gold is-compact"
                data-testid="join-code-btn"
                disabled={!online || joinCode.trim().length === 0}
              >
                加入
              </button>
              <button
                type="button"
                className="icon-btn"
                disabled={!online}
                aria-label="刷新房间"
                title="刷新房间"
                onClick={onRefreshRooms}
              >
                ↻
              </button>
            </form>
          </div>

          {openRooms.length > 0 ? (
            <div className="room-list" data-testid="room-list">
              {openRooms.map((r) => (
                <div key={r.id} className="room-row" data-testid={`room-item-${r.code}`}>
                  <div className="room-row-info">
                    <strong>#{r.code}</strong>
                    <span>{r.hostName}</span>
                    <span className="room-row-tag">{MATCH_MODE_LABEL[r.matchMode]}</span>
                    <span className="room-row-cnt">{r.humanCount}/4</span>
                  </div>
                  <button
                    type="button"
                    className="tiny-btn is-accent"
                    disabled={r.humanCount >= 4}
                    onClick={() => onJoinRoom(r.code)}
                  >
                    {r.humanCount >= 4 ? '满' : '加入'}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="room-list is-empty" data-testid="room-list" />
          )}
        </div>
      </div>
    </div>
  );
}

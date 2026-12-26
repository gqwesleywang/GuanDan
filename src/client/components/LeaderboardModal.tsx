/**
 * 黑金排行榜弹窗：周榜（ISO 周自动轮换）+ 积分总榜。
 * 顶部与底部装饰条采用敦煌/故宫彩绘掐丝卷草祥云宝相花纹饰。
 */

import { useEffect, useState } from 'react';
import { getIsoWeekKey } from '../../shared/leaderboard.ts';
import type { LeaderboardResponse, PlayerStanding } from '../../shared/leaderboard.ts';
import { fetchLeaderboard } from '../statsClient.ts';

interface LeaderboardModalProps {
  currentPlayerName: string;
  onClose: () => void;
}

type BoardTab = 'weekly' | 'allTime';

/** 敦煌/故宫彩绘掐丝卷草祥云宝相花顶部装饰条（对称拱形冠饰） */
function LeaderboardCrestBar() {
  const halfScroll = (
    <>
      {/* 外拱祥云彩带（朱砂 + 金线掐丝） */}
      <path
        d="M230 56 C192 48 158 56 122 62 C88 67 60 58 38 66 C26 70 15 64 18 54 C22 44 36 44 42 52 C46 57 38 62 32 58"
        fill="none"
        stroke="#f2d184"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M230 56 C192 48 158 56 122 62 C88 67 60 58 38 66 C26 70 15 64 18 54 C22 44 36 44 42 52"
        fill="none"
        stroke="#c9493a"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      {/* 主卷草云翼（石青绿底 + 金线勾边） */}
      <path
        d="M204 42 C186 24 162 20 144 30 C132 36 124 46 112 48 C96 50 86 38 70 40 C56 42 48 52 54 60 C62 68 82 64 96 58 C114 50 132 56 154 52 C176 48 192 46 204 42 Z"
        fill="url(#lb-celadon)"
        stroke="#f2d184"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* 内层朱红卷草瓣 */}
      <path
        d="M196 44 C180 30 160 28 146 37 C134 44 124 52 108 53 C92 54 84 46 72 47 C64 48 60 54 66 57 C78 62 94 56 112 52 C136 47 166 52 196 44 Z"
        fill="url(#lb-vermilion)"
        stroke="#121318"
        strokeWidth="0.95"
        strokeLinejoin="round"
      />
      {/* 赭金如意卷云头 */}
      <path
        d="M188 38 C178 24 160 22 148 31 C140 37 146 46 156 43 C162 41 162 34 156 33"
        fill="url(#lb-ochre)"
        stroke="#f2d184"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      {/* 藏青蓝如意小云朵 */}
      <path
        d="M138 34 C126 24 106 26 98 37 C93 44 101 50 110 47 C118 44 126 42 138 34 Z"
        fill="url(#lb-lapis)"
        stroke="#f2d184"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      {/* 侧翼小宝相花结 */}
      <g transform="translate(110 38)">
        <circle cx="0" cy="0" r="8.5" fill="#121318" stroke="#f2d184" strokeWidth="1.2" />
        <path
          d="M0 -7 C3 -5 4 -2 0 0 C-4 -2 -3 -5 0 -7 Z M7 0 C5 3 2 4 0 0 C2 -4 5 -3 7 0 Z M0 7 C-3 5 -4 2 0 0 C4 2 3 5 0 7 Z M-7 0 C-5 -3 -2 -4 0 0 C-2 4 -5 3 -7 0 Z"
          fill="#e8b354"
          stroke="#121318"
          strokeWidth="0.55"
        />
        <circle cx="0" cy="0" r="2.6" fill="#d45242" stroke="#f5ebd6" strokeWidth="0.7" />
      </g>
      {/* 尾端卷草金蔓与珍珠点 */}
      <path
        d="M84 42 C72 34 56 36 48 45 C42 52 50 58 58 54"
        fill="none"
        stroke="#f5ebd6"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <circle cx="68" cy="49" r="2" fill="#f2d184" />
      <circle cx="164" cy="40" r="2.2" fill="#f5ebd6" />
      <circle cx="182" cy="48" r="1.8" fill="#f2d184" />
    </>
  );

  return (
    <div className="lb-ornament-top" aria-hidden="true">
      <svg className="lb-crest-svg" viewBox="0 0 460 76" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="lb-gold" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fae5ab" />
            <stop offset="50%" stopColor="#daa94f" />
            <stop offset="100%" stopColor="#a67424" />
          </linearGradient>
          <linearGradient id="lb-vermilion" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#e36650" />
            <stop offset="55%" stopColor="#c44234" />
            <stop offset="100%" stopColor="#7c2119" />
          </linearGradient>
          <linearGradient id="lb-celadon" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#85c4ab" />
            <stop offset="55%" stopColor="#4f8f78" />
            <stop offset="100%" stopColor="#295446" />
          </linearGradient>
          <linearGradient id="lb-ochre" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#f6d586" />
            <stop offset="60%" stopColor="#d99738" />
            <stop offset="100%" stopColor="#945a18" />
          </linearGradient>
          <linearGradient id="lb-lapis" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#6b92c4" />
            <stop offset="55%" stopColor="#35598c" />
            <stop offset="100%" stopColor="#1b3154" />
          </linearGradient>
        </defs>

        {/* 左翼 */}
        <g>{halfScroll}</g>
        {/* 右翼（严格镜像对称） */}
        <g transform="translate(460 0) scale(-1 1)">{halfScroll}</g>

        {/* 中央宝相花主冠（多层矿彩花瓣 + 金丝掐边） */}
        <g transform="translate(230 34)">
          <path
            d="M0 -28 C12 -20 22 -14 28 -2 C32 6 24 18 14 21 C8 23 4 28 0 30 C-4 28 -8 23 -14 21 C-24 18 -32 6 -28 -2 C-22 -14 -12 -20 0 -28 Z"
            fill="#101116"
            stroke="url(#lb-gold)"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M0 -24 C8 -15 10 -6 0 2 C-10 -6 -8 -15 0 -24 Z"
            fill="url(#lb-celadon)"
            stroke="#f2d184"
            strokeWidth="1.2"
          />
          <path
            d="M-22 -2 C-14 -12 -4 -10 0 2 C-10 8 -18 6 -22 -2 Z"
            fill="url(#lb-celadon)"
            stroke="#f2d184"
            strokeWidth="1.2"
          />
          <path
            d="M22 -2 C14 -12 4 -10 0 2 C10 8 18 6 22 -2 Z"
            fill="url(#lb-celadon)"
            stroke="#f2d184"
            strokeWidth="1.2"
          />
          <path
            d="M0 -18 C6 -11 7 -4 0 2 C-7 -4 -6 -11 0 -18 Z"
            fill="url(#lb-vermilion)"
            stroke="#f5ebd6"
            strokeWidth="0.9"
          />
          <path
            d="M-16 2 C-10 -6 -3 -5 0 3 C-6 10 -14 9 -16 2 Z"
            fill="url(#lb-vermilion)"
            stroke="#f5ebd6"
            strokeWidth="0.9"
          />
          <path
            d="M16 2 C10 -6 3 -5 0 3 C6 10 14 9 16 2 Z"
            fill="url(#lb-vermilion)"
            stroke="#f5ebd6"
            strokeWidth="0.9"
          />
          <path
            d="M-12 12 C-6 6 6 6 12 12 C8 19 4 21 0 24 C-4 21 -8 19 -12 12 Z"
            fill="url(#lb-ochre)"
            stroke="#121318"
            strokeWidth="0.9"
          />
          <circle cx="0" cy="4" r="6.5" fill="url(#lb-gold)" stroke="#121318" strokeWidth="1" />
          <circle cx="0" cy="4" r="3.4" fill="#c44234" stroke="#f5ebd6" strokeWidth="0.8" />
          <circle cx="0" cy="4" r="1.3" fill="#fae5ab" />
        </g>
      </svg>
    </div>
  );
}

/** 底部彩绘祥云卷草收边条 */
function LeaderboardFooterFlourish() {
  return (
    <div className="lb-ornament-bottom" aria-hidden="true">
      <svg className="lb-footer-svg" viewBox="0 0 360 26" preserveAspectRatio="xMidYMid meet">
        <path
          d="M180 13 C152 4 128 20 96 15 C68 10 46 18 22 13 M180 13 C208 4 232 20 264 15 C292 10 314 18 338 13"
          fill="none"
          stroke="#e5b85c"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M180 13 C158 8 138 18 114 13 M180 13 C202 8 222 18 246 13"
          fill="none"
          stroke="#5ea088"
          strokeWidth="2.2"
          strokeLinecap="round"
          opacity="0.85"
        />
        <path
          d="M180 4 L189 13 L180 22 L171 13 Z"
          fill="#c9493a"
          stroke="#f2d184"
          strokeWidth="1.3"
        />
        <circle cx="180" cy="13" r="2.6" fill="#fae5ab" />
        <circle cx="96" cy="15" r="2.2" fill="#e8b354" />
        <circle cx="264" cy="15" r="2.2" fill="#e8b354" />
        <circle cx="22" cy="13" r="1.8" fill="#7bb8a0" />
        <circle cx="338" cy="13" r="1.8" fill="#7bb8a0" />
      </svg>
    </div>
  );
}

export function LeaderboardModal({ currentPlayerName, onClose }: LeaderboardModalProps) {
  const [tab, setTab] = useState<BoardTab>('weekly');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<LeaderboardResponse>(() => ({
    weekKey: getIsoWeekKey(),
    weekly: [],
    allTime: [],
  }));

  const refresh = (): void => {
    setLoading(true);
    void fetchLeaderboard().then((res) => {
      setData(res);
      setLoading(false);
    });
  };

  useEffect(() => {
    let active = true;
    void fetchLeaderboard().then((res) => {
      if (!active) return;
      setData(res);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const rows: readonly PlayerStanding[] = tab === 'weekly' ? data.weekly : data.allTime;

  return (
    <div
      className="modal-backdrop is-lounge-backdrop"
      role="dialog"
      aria-modal="true"
      data-testid="leaderboard-modal"
      onClick={onClose}
    >
      <div className="modal-card is-wide-modal is-lb-ornate" onClick={(e) => e.stopPropagation()}>
        <LeaderboardCrestBar />
        <div className="modal-head">
          <div className="lb-head-left">
            <h2>竞技榜</h2>
            <span className="lvl-room-chip">{data.weekKey}</span>
          </div>
          <div className="lb-head-right">
            <button type="button" className="icon-btn" aria-label="刷新榜单" onClick={refresh}>
              ↻
            </button>
            <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
              ✕
            </button>
          </div>
        </div>

        <div className="lb-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'weekly'}
            data-testid="lb-tab-weekly"
            className={`seg-pill${tab === 'weekly' ? ' is-active' : ''}`}
            onClick={() => setTab('weekly')}
          >
            本周周榜
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'allTime'}
            data-testid="lb-tab-alltime"
            className={`seg-pill${tab === 'allTime' ? ' is-active' : ''}`}
            onClick={() => setTab('allTime')}
          >
            积分总榜
          </button>
        </div>

        <div className="lb-table-wrap">
          {loading ? (
            <div className="lb-empty">加载中…</div>
          ) : rows.length === 0 ? (
            <div className="lb-empty">暂无战绩，完成一局即可上榜</div>
          ) : (
            <table className="lb-table">
              <thead>
                <tr>
                  <th>名次</th>
                  <th>牌手</th>
                  <th>积分</th>
                  <th>胜率</th>
                  <th>双上</th>
                  <th>过A</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p, idx) => {
                  const rank = idx + 1;
                  const winRate = p.rounds > 0 ? Math.round((p.wins / p.rounds) * 100) : 0;
                  const isMe = p.playerName === currentPlayerName;
                  return (
                    <tr key={p.playerName} className={isMe ? 'is-me' : undefined}>
                      <td>
                        <span className={`lb-rank is-r${rank <= 3 ? rank : 'n'}`}>{rank}</span>
                      </td>
                      <td className="lb-name">{p.playerName}</td>
                      <td className="lb-pts">{p.points}</td>
                      <td className="lb-num">
                        {winRate}% <em>({p.wins}/{p.rounds})</em>
                      </td>
                      <td className="lb-num">{p.doubleUps}</td>
                      <td className="lb-num">{p.passedA}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <LeaderboardFooterFlourish />
      </div>
    </div>
  );
}

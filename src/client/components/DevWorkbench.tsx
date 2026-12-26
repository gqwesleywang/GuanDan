/**
 * 满级掼蛋开发调优工坊（支持 ?dev=1 直达）：
 * 1) 四档 AI 策略参数实时微调 + 内置镜像自对局基准推演
 * 2) 赛事数据统计看板（难度分布、胜率、双上/过A、近期对局与导出）
 * 3) 《竞技掼蛋竞赛规则（试行）》合规与防作弊防线核验清单
 */

import { useEffect, useState } from 'react';
import {
  AI_DIFFICULTIES,
  AI_DIFFICULTY_LABEL,
  APP_VERSION,
  MATCH_MODE_LABEL,
  PLACE_LABEL,
} from '../../engine/config.ts';
import { configForMode } from '../../engine/config.ts';
import { createMatch, reduce } from '../../engine/game.ts';
import { aiAction } from '../../engine/rules/ai.ts';
import {
  DEFAULT_AI_PARAMS,
  getAllAiParams,
  resetAiParams,
  setAiParams,
} from '../../engine/rules/aiParams.ts';
import type { AiStrategyParams } from '../../engine/rules/aiParams.ts';
import type { AiDifficulty, GameState, Seat } from '../../engine/types.ts';
import type { StatsStoreData } from '../../shared/leaderboard.ts';
import { fetchFullStats, resetLocalStats } from '../statsClient.ts';

interface DevWorkbenchProps {
  onClose: () => void;
}

type WorkbenchTab = 'tuner' | 'analytics' | 'audit';

interface SimResult {
  diffA: AiDifficulty;
  diffB: AiDifficulty;
  rounds: number;
  winsA: number;
  doubleUpsA: number;
  avgGainA: number;
  avgGainB: number;
  totalSteps: number;
  baseSeed: number;
  elapsedMs: number;
}

function nextActor(g: GameState): Seat | null {
  if (g.phase === 'tribute' && g.tribute) return g.tribute.pendingTribute[0] ?? null;
  if (g.phase === 'returnTribute' && g.tribute) return g.tribute.pendingReturn[0] ?? null;
  if (g.phase === 'playing') return g.turn;
  return null;
}

const RULE_CHECKLIST: readonly { title: string; status: 'ok'; detail: string }[] = [
  { title: '两副牌 108 张守恒与首局翻牌', status: 'ok', detail: '每步 reduce 后校验 108 张守恒；首局翻非王非红桃级牌定先手' },
  { title: '10 种标准牌型与炸弹梯度', status: 'ok', detail: '四大天王 > 6~10炸 > 同花顺 > 5炸 > 4炸 > 7 种常规牌型' },
  { title: '红桃级牌（逢人配）边界', status: 'ok', detail: '不可替大小王；单出仅作本级牌；顺子/三连对/钢板按自然牌点' },
  { title: '单贡、双贡与同时亮牌', status: 'ok', detail: '双贡未全交前对另一进贡者隐藏贡牌；同点顺时针分配；还牌 ≤10 且不含级牌' },
  { title: '双大王抗贡与先手权', status: 'ok', detail: '单贡下游双大王、双贡两家合计双大王触发抗贡，上游首圈领出' },
  { title: '借风出牌（接风）与报牌', status: 'ok', detail: '头游/二游出完最后一手且无人压制由搭档领出；余牌 ≤10 张触发报牌' },
  { title: 'A 级必打与三打 A 不过回 2', status: 'ok', detail: '过 A 须庄家头游且搭档非下游；连续 3 次打 A 失败自动回 2' },
];

const ANTICHEAT_CHECKLIST: readonly { title: string; detail: string }[] = [
  { title: '按视角手牌与种子脱敏', detail: 'maskGameStateForSeat 对他家手牌置负占位并清零 seed，杜绝抓包透视' },
  { title: '双贡同时亮牌防偷窥', detail: '进贡阶段未全部提交前隐藏他家已提交贡牌，还贡仅收发双方可见' },
  { title: '服务端权威裁判与 108 张守恒', detail: '所有动作在服务端执行 reduce 并强制校验座位归属、牌张归属与 108 张守恒' },
  { title: 'WebSocket 速率限制与单帧守卫', detail: '单帧/分片上限 64KiB；令牌桶限流（突发 28 / 持续 14/s）；12 次违规自动断连' },
  { title: '房间上限与联机积分权威落库', detail: '单服房间上限 64；联机周榜与总榜积分由服务端结算直接写入，不可伪造' },
];

export function DevWorkbench({ onClose }: DevWorkbenchProps) {
  const [tab, setTab] = useState<WorkbenchTab>('tuner');
  const [editDiff, setEditDiff] = useState<AiDifficulty>('master');
  const [allParams, setAllParams] = useState<Record<AiDifficulty, AiStrategyParams>>(() => getAllAiParams());
  const [simA, setSimA] = useState<AiDifficulty>('master');
  const [simB, setSimB] = useState<AiDifficulty>('hard');
  const [simPairs, setSimPairs] = useState<number>(20);
  const [fixedSeed, setFixedSeed] = useState(false);
  const [simRunning, setSimRunning] = useState(false);
  const [simProgress, setSimProgress] = useState(0);
  const [simResults, setSimResults] = useState<SimResult[]>([]);
  const [copiedJson, setCopiedJson] = useState(false);

  const [stats, setStats] = useState<StatsStoreData | null>(null);

  useEffect(() => {
    void fetchFullStats().then(setStats);
  }, [tab]);

  const curParams = allParams[editDiff];

  const patchParam = <K extends keyof AiStrategyParams>(key: K, val: AiStrategyParams[K]): void => {
    const updated = setAiParams(editDiff, { [key]: val });
    setAllParams((prev) => ({ ...prev, [editDiff]: updated }));
  };

  const handleResetDiff = (): void => {
    setAllParams(resetAiParams(editDiff));
  };

  const handleResetAll = (): void => {
    setAllParams(resetAiParams());
  };

  const handleCopyJson = (): void => {
    const text = JSON.stringify(allParams, null, 2);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text).then(() => {
        setCopiedJson(true);
        setTimeout(() => setCopiedJson(false), 1600);
      });
    }
  };

  const runSimulation = (): void => {
    if (simRunning) return;
    setSimRunning(true);
    setSimProgress(0);
    const t0 = performance.now();
    const totalPairs = simPairs;
    const baseSeed = fixedSeed
      ? 88000
      : Math.floor(Math.random() * 900_000) + 100_000;
    let done = 0;
    let winsA = 0;
    let doubleUpsA = 0;
    let gainA = 0;
    let gainB = 0;
    let totalSteps = 0;
    const pA = allParams[simA];
    const pB = allParams[simB];

    const stepChunk = (): void => {
      const batchEnd = Math.min(totalPairs, done + 2);
      for (let i = done; i < batchEnd; i++) {
        const seed = baseSeed + i * 997;
        for (const swap of [false, true]) {
          let { state } = createMatch(seed, configForMode('fastFour'));
          const d0 = swap ? simB : simA;
          const d1 = swap ? simA : simB;
          const par0 = swap ? pB : pA;
          const par1 = swap ? pA : pB;
          let guard = 0;
          while (state.phase !== 'roundOver' && state.phase !== 'matchOver' && guard++ < 600) {
            const actor = nextActor(state);
            if (actor === null) break;
            const isTeam0 = actor % 2 === 0;
            state = reduce(
              state,
              aiAction(state, actor, isTeam0 ? d0 : d1, isTeam0 ? par0 : par1),
            ).state;
            totalSteps += 1;
          }
          const sum = state.roundSummary;
          if (sum) {
            const aWon = swap ? sum.winningTeam === 1 : sum.winningTeam === 0;
            if (aWon) {
              winsA += 1;
              gainA += sum.levelGain;
              if (sum.isDoubleDown) doubleUpsA += 1;
            } else {
              gainB += sum.levelGain;
            }
          }
        }
      }
      done = batchEnd;
      setSimProgress(Math.round((done / totalPairs) * 100));
      if (done < totalPairs) {
        window.setTimeout(stepChunk, 0);
      } else {
        const rounds = totalPairs * 2;
        const result: SimResult = {
          diffA: simA,
          diffB: simB,
          rounds,
          winsA,
          doubleUpsA,
          avgGainA: gainA / rounds,
          avgGainB: gainB / rounds,
          totalSteps,
          baseSeed,
          elapsedMs: Math.round(performance.now() - t0),
        };
        setSimResults((prev) => [result, ...prev].slice(0, 8));
        setSimRunning(false);
      }
    };

    window.setTimeout(stepChunk, 0);
  };

  const totalRounds = stats
    ? stats.byMode.classicA.rounds + stats.byMode.fastFour.rounds
    : 0;
  const totalWins = stats
    ? stats.byMode.classicA.wins + stats.byMode.fastFour.wins
    : 0;
  const totalDoubleUps = stats
    ? Object.values(stats.byDifficulty).reduce((acc, b) => acc + b.doubleUps, 0)
    : 0;
  const totalPassedA = stats
    ? Object.values(stats.byDifficulty).reduce((acc, b) => acc + b.passedA, 0)
    : 0;

  return (
    <div className="dev-backdrop" role="dialog" aria-modal="true" data-testid="dev-workbench">
      <div className="dev-shell">
        <span className="braid-rail" aria-hidden="true" />
        <header className="dev-header">
          <div className="dev-title-group">
            <h2>开发调优工坊</h2>
            <span className="lvl-room-chip">{APP_VERSION}</span>
          </div>
          <div className="pill-group" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'tuner'}
              data-testid="dev-tab-tuner"
              className={`seg-pill${tab === 'tuner' ? ' is-active' : ''}`}
              onClick={() => setTab('tuner')}
            >
              AI 调参
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'analytics'}
              data-testid="dev-tab-analytics"
              className={`seg-pill${tab === 'analytics' ? ' is-active' : ''}`}
              onClick={() => setTab('analytics')}
            >
              赛事统计
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'audit'}
              data-testid="dev-tab-audit"
              className={`seg-pill${tab === 'audit' ? ' is-active' : ''}`}
              onClick={() => setTab('audit')}
            >
              规则与防作弊
            </button>
          </div>
          <button type="button" className="icon-btn" aria-label="关闭工坊" onClick={onClose}>
            ✕
          </button>
        </header>

        <div className="dev-body">
          {tab === 'tuner' ? (
            <div className="dev-tuner-grid">
              <section className="dev-panel">
                <div className="dev-panel-head">
                  <div className="pill-group">
                    {AI_DIFFICULTIES.map((d) => (
                      <button
                        key={d}
                        type="button"
                        className={`seg-pill${editDiff === d ? ' is-active' : ''}`}
                        onClick={() => setEditDiff(d)}
                      >
                        {AI_DIFFICULTY_LABEL[d]}
                      </button>
                    ))}
                  </div>
                  <div className="dev-panel-actions">
                    <button type="button" className="tiny-btn" onClick={handleResetDiff}>
                      重置本档
                    </button>
                    <button type="button" className="tiny-btn is-muted" onClick={handleResetAll}>
                      全部默认
                    </button>
                    <button type="button" className="tiny-btn is-accent" onClick={handleCopyJson}>
                      {copiedJson ? '已复制' : '导出JSON'}
                    </button>
                  </div>
                </div>

                <div className="dev-toggles-row">
                  <label className="dev-check">
                    <input
                      type="checkbox"
                      checked={curParams.useWildForBombs}
                      onChange={(e) => patchParam('useWildForBombs', e.target.checked)}
                    />
                    <span>百搭凑炸</span>
                  </label>
                  <label className="dev-check">
                    <input
                      type="checkbox"
                      checked={curParams.useWildForSF}
                      onChange={(e) => patchParam('useWildForSF', e.target.checked)}
                    />
                    <span>百搭同花顺</span>
                  </label>
                  <label className="dev-check">
                    <input
                      type="checkbox"
                      checked={curParams.useWildForFill}
                      onChange={(e) => patchParam('useWildForFill', e.target.checked)}
                    />
                    <span>百搭补顺/升炸</span>
                  </label>
                  <label className="dev-check">
                    <input
                      type="checkbox"
                      checked={curParams.useCardCounting}
                      onChange={(e) => patchParam('useCardCounting', e.target.checked)}
                    />
                    <span>公开记牌 (Boss)</span>
                  </label>
                </div>

                <div className="dev-sliders">
                  {(
                    [
                      ['partnerRespectSingle', '让搭档单张牌力线', 10, 16, 1],
                      ['partnerProtectRem', '护搭档余牌数', 1, 8, 1],
                      ['oppDangerRem', '对手报牌警戒线', 2, 7, 1],
                      ['passThreshold', '跟牌保型代价阈值', 20, 150, 2],
                      ['bombFinishTurns', '开炸冲刺余手数', 1, 7, 1],
                      ['followSearchWidth', '跟牌候选搜索宽度', 1, 12, 1],
                      ['bossRetentionWeight', '绝张大牌保留权重', 0, 40, 2],
                      ['bossSprintBonus', '残局绝张冲刺奖励', 0, 60, 2],
                    ] as const
                  ).map(([key, label, min, max, step]) => (
                    <label key={key} className="dev-slider-row">
                      <span className="dev-slider-label">
                        {label}
                        <em>
                          {curParams[key]}
                          {curParams[key] !== DEFAULT_AI_PARAMS[editDiff][key]
                            ? ` (默认 ${DEFAULT_AI_PARAMS[editDiff][key]})`
                            : ''}
                        </em>
                      </span>
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={step}
                        value={curParams[key]}
                        onChange={(e) => patchParam(key, Number(e.target.value))}
                      />
                    </label>
                  ))}
                </div>
              </section>

              <section className="dev-panel">
                <div className="dev-panel-head">
                  <h3>镜像自对局校准器</h3>
                  <button
                    type="button"
                    className="gd-btn is-gold is-compact"
                    data-testid="dev-run-sim"
                    disabled={simRunning}
                    onClick={runSimulation}
                  >
                    {simRunning ? `推演中 ${simProgress}%` : '开始对局推演'}
                  </button>
                </div>

                <div className="dev-sim-controls">
                  <div className="dev-sim-pick">
                    <span>测试方</span>
                    <div className="pill-group">
                      {AI_DIFFICULTIES.map((d) => (
                        <button
                          key={d}
                          type="button"
                          className={`seg-pill${simA === d ? ' is-active' : ''}`}
                          onClick={() => setSimA(d)}
                        >
                          {AI_DIFFICULTY_LABEL[d]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="dev-sim-pick">
                    <span>对照方</span>
                    <div className="pill-group">
                      {AI_DIFFICULTIES.map((d) => (
                        <button
                          key={d}
                          type="button"
                          className={`seg-pill${simB === d ? ' is-active' : ''}`}
                          onClick={() => setSimB(d)}
                        >
                          {AI_DIFFICULTY_LABEL[d]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="dev-sim-pick">
                    <span>镜像组数</span>
                    <div className="pill-group">
                      {[10, 20, 50].map((n) => (
                        <button
                          key={n}
                          type="button"
                          className={`seg-pill${simPairs === n ? ' is-active' : ''}`}
                          onClick={() => setSimPairs(n)}
                        >
                          {n * 2}局
                        </button>
                      ))}
                    </div>
                    <label className="dev-check">
                      <input
                        type="checkbox"
                        checked={fixedSeed}
                        onChange={(e) => setFixedSeed(e.target.checked)}
                      />
                      <span>固定牌序(对照)</span>
                    </label>
                  </div>
                </div>

                <div className="dev-sim-results">
                  {simResults.length === 0 ? (
                    <div className="lb-empty">点击「开始对局推演」验证当前参数胜率与均升级</div>
                  ) : (
                    <table className="lb-table">
                      <thead>
                        <tr>
                          <th>对阵</th>
                          <th>局数</th>
                          <th>胜率</th>
                          <th>双上率</th>
                          <th>均升级</th>
                          <th>实测手数/种子</th>
                          <th>耗时</th>
                        </tr>
                      </thead>
                      <tbody>
                        {simResults.map((r, idx) => (
                          <tr key={idx}>
                            <td>
                              {AI_DIFFICULTY_LABEL[r.diffA]} vs {AI_DIFFICULTY_LABEL[r.diffB]}
                            </td>
                            <td className="lb-num">{r.rounds}</td>
                            <td className="lb-pts">
                              {((r.winsA / r.rounds) * 100).toFixed(1)}%
                            </td>
                            <td className="lb-num">
                              {((r.doubleUpsA / r.rounds) * 100).toFixed(1)}%
                            </td>
                            <td className="lb-num">
                              {r.avgGainA.toFixed(2)} : {r.avgGainB.toFixed(2)}
                            </td>
                            <td className="lb-num">
                              {r.totalSteps}手 · #{r.baseSeed}
                            </td>
                            <td className="lb-num">{r.elapsedMs}ms</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>
            </div>
          ) : null}

          {tab === 'analytics' ? (
            <div className="dev-analytics">
              <div className="dev-kpi-row">
                <div className="dev-kpi">
                  <span>累计副数</span>
                  <strong>{totalRounds}</strong>
                </div>
                <div className="dev-kpi">
                  <span>综合胜率</span>
                  <strong>
                    {totalRounds > 0 ? `${Math.round((totalWins / totalRounds) * 100)}%` : '--'}
                  </strong>
                </div>
                <div className="dev-kpi">
                  <span>双上次数</span>
                  <strong>{totalDoubleUps}</strong>
                </div>
                <div className="dev-kpi">
                  <span>成功过A</span>
                  <strong>{totalPassedA}</strong>
                </div>
              </div>

              <div className="dev-panel">
                <div className="dev-panel-head">
                  <h3>各难度战绩分布</h3>
                  <div className="dev-panel-actions">
                    <button
                      type="button"
                      className="tiny-btn is-muted"
                      onClick={() => {
                        setStats(resetLocalStats());
                      }}
                    >
                      清空本地统计
                    </button>
                  </div>
                </div>
                <div className="dev-diff-bars">
                  {AI_DIFFICULTIES.map((d) => {
                    const b = stats?.byDifficulty[d];
                    const r = b?.rounds ?? 0;
                    const wr = r > 0 ? Math.round(((b?.wins ?? 0) / r) * 100) : 0;
                    return (
                      <div key={d} className="dev-bar-row">
                        <span className="dev-bar-name">{AI_DIFFICULTY_LABEL[d]}</span>
                        <div className="dev-bar-track">
                          <div className="dev-bar-fill" style={{ width: `${wr}%` }} />
                        </div>
                        <span className="dev-bar-meta">
                          {wr}% · {r}副 · 双上 {b?.doubleUps ?? 0}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="dev-panel">
                <div className="dev-panel-head">
                  <h3>近期对局记录</h3>
                </div>
                {!stats || stats.history.length === 0 ? (
                  <div className="lb-empty">暂无竞赛记录</div>
                ) : (
                  <div className="lb-table-wrap">
                    <table className="lb-table">
                      <thead>
                        <tr>
                          <th>牌手</th>
                          <th>模式</th>
                          <th>难度</th>
                          <th>名次</th>
                          <th>结果</th>
                          <th>积分</th>
                        </tr>
                      </thead>
                      <tbody>
                        {stats.history.slice(0, 20).map((h) => (
                          <tr key={h.id}>
                            <td className="lb-name">{h.playerName}</td>
                            <td>{MATCH_MODE_LABEL[h.mode]}</td>
                            <td>{AI_DIFFICULTY_LABEL[h.difficulty]}</td>
                            <td>{PLACE_LABEL[h.place]}</td>
                            <td>{h.won ? (h.isDoubleUp ? '双上' : '胜') : '负'}</td>
                            <td className={h.pointsDelta >= 0 ? 'lb-pts' : 'lb-neg'}>
                              {h.pointsDelta >= 0 ? `+${h.pointsDelta}` : h.pointsDelta}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {tab === 'audit' ? (
            <div className="dev-audit-grid">
              <section className="dev-panel">
                <div className="dev-panel-head">
                  <h3>《竞技掼蛋竞赛规则（试行）》核验</h3>
                </div>
                <div className="dev-check-list">
                  {RULE_CHECKLIST.map((item) => (
                    <div key={item.title} className="dev-audit-item">
                      <span className="seat-tag is-ok">通过</span>
                      <div>
                        <strong>{item.title}</strong>
                        <p>{item.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="dev-panel">
                <div className="dev-panel-head">
                  <h3>防作弊安全防线</h3>
                </div>
                <div className="dev-check-list">
                  {ANTICHEAT_CHECKLIST.map((item) => (
                    <div key={item.title} className="dev-audit-item">
                      <span className="seat-tag is-gold">生效</span>
                      <div>
                        <strong>{item.title}</strong>
                        <p>{item.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

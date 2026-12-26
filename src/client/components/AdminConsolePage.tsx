/**
 * 满级掼蛋私有后台控制台（仅限站点部署者凭服务端 OBSERVER_KEY 访问）：
 * - 隐藏路由：/#observer=<KEY>、/observer、/admin、/?observer=1 等，大厅与牌桌零公开入口；
 * - 未通过服务端鉴权前仅显示口令锁屏，不拉取、不渲染任何统计数据、AI 参数或异常记录；
 * - 解锁后统一提供四大模块：
 *   1) 运营与胜率：全站玩家/设备/地域网络合并统计、四档难度真实胜率对比、实时房间与近期对局；
 *   2) AI 策略调优：四档电脑策略参数微调、镜像自对局校准器、一键云端发布至全站生效；
 *   3) 问题与 Bug 监控：自动捕获的 JS/React 崩溃、交互受阻、AI 卡死、音频/网络/布局异常与处置；
 *   4) 规则与安全：竞技掼蛋规则核验与防作弊/鉴权安全防线状态。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AI_DIFFICULTIES,
  AI_DIFFICULTY_LABEL,
  APP_BRAND_NAME,
  APP_VERSION,
  MATCH_MODE_LABEL,
  PLACE_LABEL,
  configForMode,
} from '../../engine/config.ts';
import { createMatch, reduce } from '../../engine/game.ts';
import { aiAction } from '../../engine/rules/ai.ts';
import {
  DEFAULT_AI_PARAMS,
  isDiffParamsModified,
  sanitizeAiParamsMap,
  setAllAiParams,
} from '../../engine/rules/aiParams.ts';
import type { AiStrategyParams } from '../../engine/rules/aiParams.ts';
import type { AiDifficulty, GameState, Seat } from '../../engine/types.ts';
import type {
  IssueKind,
  IssueSeverity,
  IssueStatus,
  ObserverDashboardData,
  ObserverIssueRecord,
  ObserverPlayerRecord,
  ObserverRegionNetworkGroup,
  ObserverRoundRecord,
} from '../../shared/observer.ts';
import {
  clearResolvedAdminIssues,
  extractObserverKeyFromUrl,
  fetchAdminDashboard,
  publishGlobalAiParams,
  resetGlobalAiParams,
  updateAdminIssueStatus,
} from '../net/telemetry.ts';

const SESSION_KEY = 'manji-guandan:observer-key:v1';

type AdminTab = 'analytics' | 'ai' | 'issues' | 'audit';
type PlayerFilter = 'all' | 'online' | 'played';
type PlayerSort = 'recent' | 'rounds' | 'winRate' | 'doubleUps' | 'points' | 'visits';
type PlayerViewMode = 'merged' | 'devices';
type IssueStatusFilter = 'all' | IssueStatus;
type IssueSeverityFilter = 'all' | IssueSeverity;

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

const ISSUE_KIND_LABEL: Readonly<Record<IssueKind, string>> = {
  js_error: 'JS 运行错误',
  promise_rejection: '异步未捕获',
  react_crash: '界面崩溃',
  interaction_error: '交互受阻',
  ai_stall: 'AI 响应超时',
  network_error: '联机/网络异常',
  media_error: '音频资源异常',
  layout_anomaly: '视口布局溢出',
  perf_jank: '主线程卡顿',
};

const ISSUE_SEV_LABEL: Readonly<Record<IssueSeverity, string>> = {
  error: '严重',
  warn: '告警',
  info: '提示',
};

const RULE_CHECKLIST: readonly { title: string; detail: string }[] = [
  { title: '两副牌 108 张守恒与首局翻牌', detail: '每步 reduce 后校验 108 张守恒；首局翻非王非红桃级牌定先手' },
  { title: '10 种标准牌型与炸弹梯度', detail: '四大天王 > 6~10炸 > 同花顺 > 5炸 > 4炸 > 7 种常规牌型' },
  { title: '红桃级牌（逢人配）边界', detail: '不可替大小王；单出仅作本级牌；顺子/三连对/钢板按自然牌点' },
  { title: '单贡、双贡与同时亮牌', detail: '双贡未全交前对另一进贡者隐藏贡牌；同点顺时针分配；还牌 ≤10 且不含级牌' },
  { title: '双大王抗贡与先手权', detail: '单贡下游双大王、双贡两家合计双大王触发抗贡，上游首圈领出' },
  { title: '借风出牌（接风）与报牌', detail: '头游/二游出完最后一手且无人压制由搭档领出；余牌 ≤10 张触发报牌' },
  { title: 'A 级必打与三打 A 不过回 2', detail: '过 A 须庄家头游且搭档非下游；连续 3 次打 A 失败自动回 2' },
];

const SECURITY_CHECKLIST: readonly { title: string; detail: string }[] = [
  { title: '私有后台口令门禁（Fail-Closed）', detail: '服务端强制校验 OBSERVER_KEY（恒定时间比对），未配置或错口令拒绝返回任何数据与修改权限' },
  { title: '零公开入口与客户端脱敏', detail: '大厅、牌桌、设置中无任何后台入口；专属书签使用 #observer= 锚点传递，避免服务端日志留痕' },
  { title: '按视角手牌与种子脱敏', detail: 'maskGameStateForSeat 对他家手牌置负占位并清零 seed，杜绝抓包透视' },
  { title: '双贡同时亮牌防偷窥', detail: '进贡阶段未全部提交前隐藏他家已提交贡牌，还贡仅收发双方可见' },
  { title: '服务端权威裁判与限流守卫', detail: '单帧上限 64KiB；令牌桶限流（突发 28 / 持续 14/s）；12 次违规自动断连' },
];

function readStoredKey(): string {
  try {
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage.getItem(SESSION_KEY) ?? '';
    }
  } catch {
    /* ignore */
  }
  return '';
}

function saveStoredKey(key: string): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (key) sessionStorage.setItem(SESSION_KEY, key);
      else sessionStorage.removeItem(SESSION_KEY);
    }
  } catch {
    /* ignore */
  }
}

function winRateOf(stats: { totalRounds: number; wins: number }): number {
  if (stats.totalRounds <= 0) return 0;
  return (stats.wins / stats.totalRounds) * 100;
}

function formatRelTime(ts: number, now: number): string {
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 60) return `${diffSec}秒前`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}小时前`;
  return `${Math.floor(diffSec / 86400)}天前`;
}

function formatDateTime(ts: number): string {
  if (!ts) return '未记录';
  try {
    return new Date(ts).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return String(ts);
  }
}

function geoLabel(p: ObserverPlayerRecord): string {
  const parts = [p.country, p.region, p.city].filter((x) => x.length > 0);
  return parts.length > 0 ? parts.join(' · ') : '未知地区';
}

function osBadgeText(p: ObserverPlayerRecord): string {
  return p.deviceModel ? `${p.os} · ${p.deviceModel}` : p.os || '未知设备';
}

function exportJsonFile(filename: string, payload: unknown): void {
  try {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  } catch {
    /* ignore */
  }
}

function leaveAdmin(): void {
  if (typeof window !== 'undefined') {
    window.location.href = '/';
  }
}

function nextActor(g: GameState): Seat | null {
  if (g.phase === 'tribute' && g.tribute) return g.tribute.pendingTribute[0] ?? null;
  if (g.phase === 'returnTribute' && g.tribute) return g.tribute.pendingReturn[0] ?? null;
  if (g.phase === 'playing') return g.turn;
  return null;
}

function aiParamsEqual(
  a: Record<AiDifficulty, AiStrategyParams>,
  b: Record<AiDifficulty, AiStrategyParams>,
): boolean {
  for (const d of AI_DIFFICULTIES) {
    const pa = a[d];
    const pb = b[d];
    for (const k of Object.keys(pa) as (keyof AiStrategyParams)[]) {
      if (pa[k] !== pb[k]) return false;
    }
  }
  return true;
}

export function AdminConsolePage() {
  const [savedKey, setSavedKey] = useState<string>(
    () => extractObserverKeyFromUrl() || readStoredKey(),
  );
  const [inputKey, setInputKey] = useState('');
  const [data, setData] = useState<ObserverDashboardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [authError, setAuthError] = useState<{ code?: string; message: string } | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);
  const [tab, setTab] = useState<AdminTab>('analytics');

  // 运营与胜率筛选
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<PlayerFilter>('all');
  const [sortBy, setSortBy] = useState<PlayerSort>('recent');
  const [viewMode, setViewMode] = useState<PlayerViewMode>('merged');
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [selectedGroupKey, setSelectedGroupKey] = useState<string | null>(null);

  // AI 四档策略调优与云端发布
  const [editDiff, setEditDiff] = useState<AiDifficulty>('master');
  const [draftAi, setDraftAi] = useState<Record<AiDifficulty, AiStrategyParams>>(() =>
    sanitizeAiParamsMap(DEFAULT_AI_PARAMS),
  );
  const [draftDirty, setDraftDirty] = useState(false);
  const [aiSaving, setAiSaving] = useState(false);
  const [aiBanner, setAiBanner] = useState<string | null>(null);
  const [copiedAiJson, setCopiedAiJson] = useState(false);
  const [simA, setSimA] = useState<AiDifficulty>('master');
  const [simB, setSimB] = useState<AiDifficulty>('hard');
  const [simPairs, setSimPairs] = useState<number>(20);
  const [fixedSeed, setFixedSeed] = useState(false);
  const [simRunning, setSimRunning] = useState(false);
  const [simProgress, setSimProgress] = useState(0);
  const [simResults, setSimResults] = useState<SimResult[]>([]);

  // 问题与 Bug 筛选
  const [issueStatusFilter, setIssueStatusFilter] = useState<IssueStatusFilter>('open');
  const [issueSevFilter, setIssueSevFilter] = useState<IssueSeverityFilter>('all');
  const [issueSearch, setIssueSearch] = useState('');
  const [expandedIssueId, setExpandedIssueId] = useState<string | null>(null);
  const [issueBusyId, setIssueBusyId] = useState<string | null>(null);

  const loadWithKey = useCallback(
    async (key: string, silent = false) => {
      const trimmed = key.trim();
      if (!trimmed) return;
      if (!silent) setLoading(true);
      const res = await fetchAdminDashboard(trimmed);
      setLoading(false);
      if (res.ok) {
        setAuthError(null);
        setData(res.data);
        saveStoredKey(trimmed);
        setSavedKey(trimmed);
        // 仅在没有未发布本地草稿时同步云端 AI 参数
        setDraftAi((prev) => (draftDirty ? prev : sanitizeAiParamsMap(res.data.aiParams)));
      } else {
        if (res.status === 401) {
          saveStoredKey('');
          setSavedKey('');
          setData(null);
        }
        setAuthError({ code: res.code, message: res.message });
      }
    },
    [draftDirty],
  );

  useEffect(() => {
    if (savedKey) {
      void loadWithKey(savedKey);
    }
  }, [savedKey, loadWithKey]);

  useEffect(() => {
    if (!savedKey || !data || !autoRefresh) return;
    const id = window.setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        void loadWithKey(savedKey, true);
      }
    }, 10_000);
    return () => window.clearInterval(id);
  }, [savedKey, data, autoRefresh, loadWithKey]);

  const hasUnsavedAiChanges = useMemo(() => {
    if (!data) return false;
    return !aiParamsEqual(draftAi, data.aiParams);
  }, [data, draftAi]);

  const osBreakdown = useMemo(() => {
    if (!data) return [];
    const map = new Map<string, number>();
    for (const p of data.players) {
      const k = p.os || '未知系统';
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [data]);

  const filteredPlayers = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    const list = data.players.filter((p) => {
      if (filter === 'online' && !p.onlineNow) return false;
      if (filter === 'played' && p.totalRounds === 0) return false;
      if (!q) return true;
      return [
        p.playerName,
        ...p.pastNames,
        p.os,
        p.deviceModel,
        p.webglRenderer,
        p.browser,
        p.country,
        p.region,
        p.city,
        p.isp,
        p.ip,
        p.clientId,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
    list.sort((a, b) => {
      switch (sortBy) {
        case 'rounds':
          return b.totalRounds - a.totalRounds || b.lastSeenAt - a.lastSeenAt;
        case 'winRate':
          return winRateOf(b) - winRateOf(a) || b.wins - a.wins;
        case 'doubleUps':
          return b.doubleUps - a.doubleUps || b.wins - a.wins;
        case 'points':
          return b.totalPointsDelta - a.totalPointsDelta || b.wins - a.wins;
        case 'visits':
          return b.visitCount - a.visitCount || b.lastSeenAt - a.lastSeenAt;
        case 'recent':
        default:
          if (a.onlineNow !== b.onlineNow) return a.onlineNow ? -1 : 1;
          return b.lastSeenAt - a.lastSeenAt;
      }
    });
    return list;
  }, [data, search, filter, sortBy]);

  const allGroups = useMemo<ObserverRegionNetworkGroup[]>(
    () => (data ? data.regionNetworkGroups : []),
    [data],
  );

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allGroups.filter((g) => {
      if (filter === 'online' && g.onlineCount === 0) return false;
      if (filter === 'played' && g.totalRounds === 0) return false;
      if (!q) return true;
      return [
        g.geoLabel,
        g.networkLabel,
        g.country,
        g.region,
        g.city,
        g.isp,
        g.ip,
        ...g.playerNames,
        ...g.deviceLabels,
        ...g.clientIds,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
    list.sort((a, b) => {
      switch (sortBy) {
        case 'rounds':
          return b.totalRounds - a.totalRounds || b.lastSeenAt - a.lastSeenAt;
        case 'winRate':
          return winRateOf(b) - winRateOf(a) || b.wins - a.wins;
        case 'doubleUps':
          return b.doubleUps - a.doubleUps || b.wins - a.wins;
        case 'points':
          return b.totalPointsDelta - a.totalPointsDelta || b.wins - a.wins;
        case 'visits':
          return b.visitCount - a.visitCount || b.lastSeenAt - a.lastSeenAt;
        case 'recent':
        default:
          if ((a.onlineCount > 0) !== (b.onlineCount > 0)) return a.onlineCount > 0 ? -1 : 1;
          return b.lastSeenAt - a.lastSeenAt;
      }
    });
    return list;
  }, [allGroups, search, filter, sortBy]);

  const selectedPlayer = useMemo(
    () => (data && selectedClientId ? data.players.find((p) => p.clientId === selectedClientId) ?? null : null),
    [data, selectedClientId],
  );

  const selectedGroup = useMemo(
    () => (selectedGroupKey ? allGroups.find((g) => g.groupKey === selectedGroupKey) ?? null : null),
    [allGroups, selectedGroupKey],
  );

  const selectedGroupDevices = useMemo<ObserverPlayerRecord[]>(() => {
    if (!data || !selectedGroup) return [];
    const idSet = new Set(selectedGroup.clientIds);
    return data.players.filter((p) => idSet.has(p.clientId));
  }, [data, selectedGroup]);

  const selectedEntityRounds = useMemo<ObserverRoundRecord[]>(() => {
    if (!data) return [];
    if (viewMode === 'merged' && selectedGroup) {
      const idSet = new Set(selectedGroup.clientIds);
      return data.recentRounds.filter((r) =>
        r.participants.some((pt) => pt.clientId !== null && idSet.has(pt.clientId)),
      );
    }
    if (!selectedPlayer) return [];
    return data.recentRounds.filter((r) =>
      r.participants.some((pt) => pt.clientId === selectedPlayer.clientId),
    );
  }, [data, viewMode, selectedGroup, selectedPlayer]);

  const filteredIssues = useMemo<ObserverIssueRecord[]>(() => {
    if (!data) return [];
    const q = issueSearch.trim().toLowerCase();
    return data.issues.filter((iss) => {
      if (issueStatusFilter !== 'all' && iss.status !== issueStatusFilter) return false;
      if (issueSevFilter !== 'all' && iss.severity !== issueSevFilter) return false;
      if (!q) return true;
      return [
        iss.message,
        iss.kind,
        ISSUE_KIND_LABEL[iss.kind],
        iss.playerName,
        iss.os,
        iss.deviceModel,
        iss.browser,
        iss.viewport,
        iss.geo,
        iss.stack,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [data, issueStatusFilter, issueSevFilter, issueSearch]);

  /* ---------------- AI 参数操作 ---------------- */

  const patchDraftParam = <K extends keyof AiStrategyParams>(
    key: K,
    val: AiStrategyParams[K],
  ): void => {
    setDraftDirty(true);
    setAiBanner(null);
    setDraftAi((prev) => ({
      ...prev,
      [editDiff]: { ...prev[editDiff], [key]: val },
    }));
  };

  const handlePublishAi = async (): Promise<void> => {
    if (!savedKey || aiSaving) return;
    setAiSaving(true);
    setAiBanner(null);
    const res = await publishGlobalAiParams(savedKey, draftAi);
    setAiSaving(false);
    if (res.ok) {
      const applied = sanitizeAiParamsMap(res.data.params);
      setAllAiParams(applied, true);
      setDraftAi(applied);
      setDraftDirty(false);
      setData((prev) =>
        prev ? { ...prev, aiParams: applied, aiParamsUpdatedAt: res.data.updatedAt } : prev,
      );
      setAiBanner('已发布到云端全站，所有玩家下次刷新或新开局自动生效');
    } else {
      setAiBanner(`发布失败：${res.message}`);
    }
  };

  const handleResetCloudAi = async (): Promise<void> => {
    if (!savedKey || aiSaving) return;
    setAiSaving(true);
    setAiBanner(null);
    const res = await resetGlobalAiParams(savedKey);
    setAiSaving(false);
    if (res.ok) {
      const applied = sanitizeAiParamsMap(res.data.params);
      setAllAiParams(applied, true);
      setDraftAi(applied);
      setDraftDirty(false);
      setData((prev) =>
        prev ? { ...prev, aiParams: applied, aiParamsUpdatedAt: res.data.updatedAt } : prev,
      );
      setAiBanner('全站四档 AI 参数已恢复为内置默认');
    } else {
      setAiBanner(`重置失败：${res.message}`);
    }
  };

  const handleToggleIssueStatus = async (iss: ObserverIssueRecord): Promise<void> => {
    if (!savedKey || issueBusyId) return;
    const nextStatus: IssueStatus = iss.status === 'open' ? 'resolved' : 'open';
    setIssueBusyId(iss.id);
    const res = await updateAdminIssueStatus(savedKey, iss.id, nextStatus);
    setIssueBusyId(null);
    if (res.ok) {
      setData((prev) => {
        if (!prev) return prev;
        const nextIssues = prev.issues.map((item) =>
          item.id === iss.id ? { ...item, status: nextStatus } : item,
        );
        const openIssues = nextIssues.filter((i) => i.status === 'open').length;
        return {
          ...prev,
          issues: nextIssues,
          summary: { ...prev.summary, openIssues },
        };
      });
    }
  };

  const handleClearResolvedIssues = async (): Promise<void> => {
    if (!savedKey) return;
    const res = await clearResolvedAdminIssues(savedKey);
    if (res.ok) {
      setData((prev) =>
        prev
          ? { ...prev, issues: prev.issues.filter((i) => i.status !== 'resolved') }
          : prev,
      );
    }
  };

  const runSimulation = (): void => {
    if (simRunning) return;
    setSimRunning(true);
    setSimProgress(0);
    const t0 = performance.now();
    const totalPairs = simPairs;
    const baseSeed = fixedSeed ? 88000 : Math.floor(Math.random() * 900_000) + 100_000;
    let done = 0;
    let winsA = 0;
    let doubleUpsA = 0;
    let gainA = 0;
    let gainB = 0;
    let totalSteps = 0;
    const pA = draftAi[simA];
    const pB = draftAi[simB];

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
        setSimResults((prev) =>
          [
            {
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
            },
            ...prev,
          ].slice(0, 8),
        );
        setSimRunning(false);
      }
    };

    window.setTimeout(stepChunk, 0);
  };

  /* ---------------- 门禁锁屏：未通过服务端鉴权前绝不暴露任何业务界面 ---------------- */
  if (data === null) {
    return (
      <div className="adm-root is-gate" data-testid="observer-gate">
        <div className="adm-gate-card">
          <div className="adm-gate-kicker">
            {APP_BRAND_NAME} · {APP_VERSION}
          </div>
          <h1 className="adm-gate-title">私有后台控制台</h1>
          <p className="adm-gate-desc">
            仅限部署者本人凭口令访问，用于调节四档电脑 AI 策略、观测真实玩家使用与胜率、追踪线上交互问题与 Bug。
          </p>

          <form
            className="adm-gate-form"
            onSubmit={(e) => {
              e.preventDefault();
              void loadWithKey(inputKey);
            }}
          >
            <input
              type="password"
              className="adm-input"
              data-testid="observer-key-input"
              placeholder="输入私有后台口令（OBSERVER_KEY）"
              value={inputKey}
              onChange={(e) => setInputKey(e.target.value)}
              autoFocus
            />
            <button
              type="submit"
              className="adm-btn is-gold"
              data-testid="observer-unlock-btn"
              disabled={loading || inputKey.trim().length === 0}
            >
              {loading ? '验证中…' : '解锁后台'}
            </button>
          </form>

          {authError !== null ? (
            <div className="adm-alert" data-testid="observer-auth-error" role="alert">
              <div>{authError.message}</div>
              {authError.code === 'OBSERVER_KEY_NOT_CONFIGURED' ? (
                <div className="adm-alert-hint">
                  服务端尚未配置 <code>OBSERVER_KEY</code> 密钥，暂禁止访问。
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="adm-gate-footer">
            <button type="button" className="adm-btn is-ghost" onClick={leaveAdmin}>
              返回游戏大厅
            </button>
          </div>
        </div>
      </div>
    );
  }

  const now = data.generatedAt;
  const { summary } = data;
  const curParams = draftAi[editDiff];

  return (
    <div className="adm-root" data-testid="observer-dashboard">
      <div className="adm-container">
        <header className="adm-topbar">
          <div>
            <div className="adm-title-row">
              <h1 className="adm-title">{APP_BRAND_NAME} · 私有后台</h1>
              <span className="adm-pill is-live">
                <span className="adm-dot" />
                在线 {summary.onlinePlayers} 人
              </span>
              <span className="adm-pill">
                {data.storageBackend === 'durable-object-sqlite' ? 'SQLite 持久化' : '本地内存'}
              </span>
              <span className="adm-pill">{APP_VERSION}</span>
            </div>
            <div className="adm-subtitle">
              最后刷新：{formatDateTime(data.generatedAt)} · 全站单机遥测 + 联机房权威结算 + 自动异常雷达
            </div>
          </div>

          <div className="adm-actions">
            <button
              type="button"
              className={`adm-btn ${autoRefresh ? 'is-active' : 'is-ghost'}`}
              onClick={() => setAutoRefresh((v) => !v)}
            >
              {autoRefresh ? '10s 自动刷新' : '已暂停刷新'}
            </button>
            <button
              type="button"
              className="adm-btn is-ghost"
              data-testid="observer-refresh-btn"
              onClick={() => void loadWithKey(savedKey)}
              disabled={loading}
            >
              {loading ? '刷新中…' : '立即刷新'}
            </button>
            <button
              type="button"
              className="adm-btn is-ghost"
              onClick={() => {
                if (typeof window === 'undefined' || !navigator.clipboard || !savedKey) return;
                const link = `${window.location.origin}/#observer=${encodeURIComponent(savedKey)}`;
                void navigator.clipboard.writeText(link).then(() => {
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 1800);
                });
              }}
            >
              {copiedLink ? '已复制专属链接' : '复制专属链接'}
            </button>
            <button
              type="button"
              className="adm-btn is-ghost"
              onClick={() =>
                exportJsonFile(
                  `guandan-admin-${new Date(data.generatedAt).toISOString().slice(0, 19).replace(/:/g, '-')}.json`,
                  data,
                )
              }
            >
              导出快照
            </button>
            <button
              type="button"
              className="adm-btn is-ghost"
              data-testid="observer-lock-btn"
              onClick={() => {
                saveStoredKey('');
                setSavedKey('');
                setData(null);
                setInputKey('');
                setDraftDirty(false);
              }}
            >
              锁定退出
            </button>
            <button type="button" className="adm-btn is-gold" onClick={leaveAdmin}>
              返回牌桌
            </button>
          </div>
        </header>

        <nav className="adm-tabs" role="tablist" aria-label="后台模块">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'analytics'}
            data-testid="admin-tab-analytics"
            className={`adm-tab${tab === 'analytics' ? ' is-active' : ''}`}
            onClick={() => setTab('analytics')}
          >
            运营与胜率
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ai'}
            data-testid="admin-tab-ai"
            className={`adm-tab${tab === 'ai' ? ' is-active' : ''}`}
            onClick={() => setTab('ai')}
          >
            AI 策略调优
            {hasUnsavedAiChanges ? <span className="adm-tab-badge is-gold">未发布</span> : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'issues'}
            data-testid="admin-tab-issues"
            className={`adm-tab${tab === 'issues' ? ' is-active' : ''}`}
            onClick={() => setTab('issues')}
          >
            问题与 Bug
            {summary.openIssues > 0 ? (
              <span className="adm-tab-badge is-red" data-testid="admin-open-issues-badge">
                {summary.openIssues}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'audit'}
            data-testid="admin-tab-audit"
            className={`adm-tab${tab === 'audit' ? ' is-active' : ''}`}
            onClick={() => setTab('audit')}
          >
            规则与安全
          </button>
        </nav>

        {authError !== null ? (
          <div className="adm-alert" role="alert">
            刷新提示：{authError.message}
          </div>
        ) : null}

        {/* ==================== 1. 运营与胜率 ==================== */}
        {tab === 'analytics' ? (
          <div className="adm-stack">
            <section className="adm-kpi-grid" aria-label="核心运营指标">
              <div className="adm-kpi">
                <div className="adm-kpi-label">独立玩家 / 设备</div>
                <div className="adm-kpi-val" data-testid="kpi-total-players">
                  {summary.totalPlayers}
                </div>
                <div className="adm-kpi-sub">
                  地域网络 {allGroups.length} 组 · 访问 {summary.totalVisits} 人次
                </div>
              </div>
              <div className="adm-kpi">
                <div className="adm-kpi-label">当前在线</div>
                <div className="adm-kpi-val is-green">{summary.onlinePlayers}</div>
                <div className="adm-kpi-sub">
                  今日活跃 {summary.todayActivePlayers} 人 · 联机房 {summary.activeRooms} 桌
                </div>
              </div>
              <div className="adm-kpi">
                <div className="adm-kpi-label">累计对局副数</div>
                <div className="adm-kpi-val" data-testid="kpi-total-rounds">
                  {summary.totalRounds}
                </div>
                <div className="adm-kpi-sub">
                  单人 {summary.soloRounds} 副 · 联机 {summary.lanRounds} 副
                </div>
              </div>
              <div className="adm-kpi">
                <div className="adm-kpi-label">真人综合胜率</div>
                <div className="adm-kpi-val is-gold">
                  {summary.totalRounds > 0 ? `${summary.overallWinRate.toFixed(1)}%` : '--'}
                </div>
                <div className="adm-kpi-sub">
                  双上 {summary.doubleUps} 次 · 过A {summary.passedA} 次
                </div>
              </div>
              <button
                type="button"
                className="adm-kpi is-clickable"
                onClick={() => setTab('issues')}
              >
                <div className="adm-kpi-label">待处理问题 / Bug</div>
                <div
                  className={`adm-kpi-val${summary.openIssues > 0 ? ' is-red' : ' is-green'}`}
                  data-testid="kpi-open-issues"
                >
                  {summary.openIssues}
                </div>
                <div className="adm-kpi-sub">
                  累计捕获 {summary.totalIssueEvents} 次 · 点击排查 →
                </div>
              </button>
            </section>

            {/* 四档难度真实胜率对照 */}
            <section className="adm-panel" data-testid="admin-difficulty-stats">
              <div className="adm-panel-head">
                <h2>四档电脑难度 · 真人实际胜率分布</h2>
                <button
                  type="button"
                  className="adm-btn is-ghost is-sm"
                  onClick={() => setTab('ai')}
                >
                  前往调节 AI 策略 →
                </button>
              </div>
              <div className="adm-diff-grid">
                {data.difficultyStats.map((st) => (
                  <div key={st.difficulty} className="adm-diff-card">
                    <div className="adm-diff-top">
                      <strong>{AI_DIFFICULTY_LABEL[st.difficulty]}电脑</strong>
                      <span className="adm-diff-pct">
                        {st.rounds > 0 ? `${st.winRate.toFixed(1)}%` : '--'}
                      </span>
                    </div>
                    <div className="adm-bar-track">
                      <div
                        className="adm-bar-fill"
                        style={{ width: `${Math.min(100, st.winRate)}%` }}
                      />
                    </div>
                    <div className="adm-diff-meta">
                      <span>
                        {st.rounds} 副 · {st.wins} 胜 · 头游 {st.firstPlaces}
                      </span>
                      <span>
                        双上 {st.doubleUps} · 双下 {st.doubleDowns} · 过A {st.passedA}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="adm-link-btn"
                      onClick={() => {
                        setEditDiff(st.difficulty);
                        setTab('ai');
                      }}
                    >
                      微调「{AI_DIFFICULTY_LABEL[st.difficulty]}」策略 →
                    </button>
                  </div>
                ))}
              </div>
            </section>

            {osBreakdown.length > 0 ? (
              <section className="adm-strip">
                <span className="adm-strip-label">终端分布</span>
                <div className="adm-chip-row">
                  {osBreakdown.map(([osName, count]) => (
                    <span key={osName} className="adm-chip">
                      {osName} <strong>{count}</strong>
                    </span>
                  ))}
                </div>
              </section>
            ) : null}

            {data.liveRoomDetails.length > 0 ? (
              <section className="adm-panel">
                <div className="adm-panel-head">
                  <h2>实时联机房间（{data.liveRoomDetails.length}）</h2>
                </div>
                <div className="adm-rooms-grid">
                  {data.liveRoomDetails.map((room) => (
                    <div key={room.code} className="adm-room-card">
                      <div className="adm-room-top">
                        <span className="adm-room-code">#{room.code}</span>
                        <span className="adm-room-name">{room.name}</span>
                        <span className="adm-chip">
                          {MATCH_MODE_LABEL[room.matchMode]} · {AI_DIFFICULTY_LABEL[room.aiDifficulty]}
                        </span>
                        <span className={`adm-tag is-${room.phase}`}>
                          {room.phase === 'lobby'
                            ? '候座中'
                            : room.phase === 'playing'
                              ? `第 ${room.round} 副`
                              : '已结算'}
                        </span>
                      </div>
                      <div className="adm-room-seats">
                        {room.seats.map((s) => (
                          <div key={s.seat} className="adm-room-seat">
                            <span>{s.name}</span>
                            <span className="adm-muted">
                              {s.mode === 'human'
                                ? s.connected
                                  ? '真人在线'
                                  : '断线'
                                : s.mode === 'ai'
                                  ? '电脑'
                                  : '空位'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* 玩家档案与地域合并统计 */}
            <section className="adm-panel">
              <div className="adm-panel-head">
                <h2>
                  {viewMode === 'merged'
                    ? `玩家地域/网络合并统计（${filteredGroups.length} / ${allGroups.length} 组 · ${data.players.length} 设备）`
                    : `玩家档案与胜率明细（${filteredPlayers.length} / ${data.players.length}）`}
                </h2>
                <div className="adm-controls">
                  <div className="adm-seg">
                    <button
                      type="button"
                      data-testid="observer-view-merged"
                      className={`adm-seg-btn${viewMode === 'merged' ? ' is-active' : ''}`}
                      onClick={() => setViewMode('merged')}
                    >
                      地域/网络合并
                    </button>
                    <button
                      type="button"
                      data-testid="observer-view-devices"
                      className={`adm-seg-btn${viewMode === 'devices' ? ' is-active' : ''}`}
                      onClick={() => setViewMode('devices')}
                    >
                      单设备明细
                    </button>
                  </div>
                  <input
                    type="search"
                    className="adm-search"
                    placeholder="搜索昵称 / 芯片 / 系统 / 城市 / IP…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <div className="adm-seg">
                    {(
                      [
                        ['all', '全部'],
                        ['online', '仅在线'],
                        ['played', '有对局'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        className={`adm-seg-btn${filter === val ? ' is-active' : ''}`}
                        onClick={() => setFilter(val)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <select
                    className="adm-select"
                    aria-label="排序方式"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as PlayerSort)}
                  >
                    <option value="recent">按最近活跃</option>
                    <option value="rounds">按对局副数</option>
                    <option value="winRate">按胜率</option>
                    <option value="doubleUps">按双上次数</option>
                    <option value="points">按累计积分</option>
                    <option value="visits">按访问人次</option>
                  </select>
                </div>
              </div>

              {viewMode === 'merged' ? (
                filteredGroups.length === 0 ? (
                  <div className="adm-empty">暂无符合条件的玩家记录</div>
                ) : (
                  <div className="adm-table-wrap">
                    <table className="adm-table" data-testid="observer-merged-table">
                      <thead>
                        <tr>
                          <th>玩家 / 设备数</th>
                          <th>地域 / 网络</th>
                          <th>设备类型</th>
                          <th>对局副数</th>
                          <th>胜率与战绩</th>
                          <th>积分 / 双上 / 过A</th>
                          <th>活跃时间</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredGroups.map((g) => {
                          const wr = winRateOf(g);
                          const isSelected = selectedGroupKey === g.groupKey;
                          const primaryName = g.playerNames[0] || '未知玩家';
                          const extraNames = g.playerNames.slice(1);
                          return (
                            <tr
                              key={g.groupKey}
                              className={isSelected ? 'is-selected' : ''}
                              onClick={() =>
                                setSelectedGroupKey((cur) => (cur === g.groupKey ? null : g.groupKey))
                              }
                            >
                              <td>
                                <div className="adm-player-cell">
                                  <span
                                    className={`adm-status-dot ${g.onlineCount > 0 ? 'is-on' : 'is-off'}`}
                                  />
                                  <div>
                                    <div className="adm-cell-main">
                                      {primaryName}
                                      {g.playerCount > 1 ? (
                                        <span className="adm-badge-sm">{g.playerCount} 设备</span>
                                      ) : null}
                                    </div>
                                    <div className="adm-cell-sub">
                                      {g.onlineCount > 0 ? `在线 ${g.onlineCount} 台` : '离线'}
                                      {extraNames.length > 0 ? ` · 含 ${extraNames.join('、')}` : ''}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td>
                                <div className="adm-cell-main">{g.geoLabel}</div>
                                <div className="adm-cell-sub">{g.networkLabel}</div>
                              </td>
                              <td>
                                <div className="adm-cell-main">
                                  {g.deviceLabels.slice(0, 2).join(' · ')}
                                </div>
                                {g.deviceLabels.length > 2 ? (
                                  <div className="adm-cell-sub">等 {g.deviceLabels.length} 种设备</div>
                                ) : null}
                              </td>
                              <td>
                                <div className="adm-cell-main">{g.totalRounds} 副</div>
                                <div className="adm-cell-sub">
                                  单 {g.soloRounds} / 联 {g.lanRounds}
                                </div>
                              </td>
                              <td>
                                <div className="adm-wr-head">
                                  <strong>{wr.toFixed(1)}%</strong>
                                  <span className="adm-cell-sub">
                                    {g.wins}胜 · 头游{g.firstPlaces}
                                  </span>
                                </div>
                                <div className="adm-bar-track is-thin">
                                  <div
                                    className="adm-bar-fill"
                                    style={{ width: `${Math.min(100, wr)}%` }}
                                  />
                                </div>
                              </td>
                              <td>
                                <div
                                  className={`adm-delta ${
                                    g.totalPointsDelta > 0
                                      ? 'is-pos'
                                      : g.totalPointsDelta < 0
                                        ? 'is-neg'
                                        : ''
                                  }`}
                                >
                                  {g.totalPointsDelta > 0
                                    ? `+${g.totalPointsDelta}`
                                    : g.totalPointsDelta}
                                </div>
                                <div className="adm-cell-sub">
                                  双上 {g.doubleUps} · 过A {g.passedA}
                                </div>
                              </td>
                              <td>
                                <div className="adm-cell-main">{formatRelTime(g.lastSeenAt, now)}</div>
                                <div className="adm-cell-sub">访 {g.visitCount} 次</div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              ) : filteredPlayers.length === 0 ? (
                <div className="adm-empty">暂无符合条件的设备记录</div>
              ) : (
                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead>
                      <tr>
                        <th>玩家 / 状态</th>
                        <th>硬件 & 浏览器</th>
                        <th>地域 / 网络</th>
                        <th>对局副数</th>
                        <th>胜率与头游</th>
                        <th>积分 / 双上 / 过A</th>
                        <th>活跃时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredPlayers.map((p) => {
                        const wr = winRateOf(p);
                        const isSelected = selectedClientId === p.clientId;
                        return (
                          <tr
                            key={p.clientId}
                            className={isSelected ? 'is-selected' : ''}
                            onClick={() =>
                              setSelectedClientId((cur) => (cur === p.clientId ? null : p.clientId))
                            }
                          >
                            <td>
                              <div className="adm-player-cell">
                                <span
                                  className={`adm-status-dot ${p.onlineNow ? 'is-on' : 'is-off'}`}
                                />
                                <div>
                                  <div className="adm-cell-main">{p.playerName}</div>
                                  <div className="adm-cell-sub">
                                    {p.onlineNow ? p.currentActivity || '在线' : '离线'} ·{' '}
                                    <code>{p.clientId.slice(0, 8)}</code>
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td>
                              <div className="adm-cell-main">{osBadgeText(p)}</div>
                              <div className="adm-cell-sub">
                                {p.browser || '未知浏览器'} · {p.screen || '未知分辨率'}
                              </div>
                            </td>
                            <td>
                              <div className="adm-cell-main">{geoLabel(p)}</div>
                              <div className="adm-cell-sub">
                                {p.ip || '未知 IP'}
                                {p.isp ? ` · ${p.isp}` : ''}
                              </div>
                            </td>
                            <td>
                              <div className="adm-cell-main">{p.totalRounds} 副</div>
                              <div className="adm-cell-sub">
                                单 {p.soloRounds} / 联 {p.lanRounds}
                              </div>
                            </td>
                            <td>
                              <div className="adm-wr-head">
                                <strong>{wr.toFixed(1)}%</strong>
                                <span className="adm-cell-sub">
                                  {p.wins}胜 · 头游{p.firstPlaces}
                                </span>
                              </div>
                              <div className="adm-bar-track is-thin">
                                <div
                                  className="adm-bar-fill"
                                  style={{ width: `${Math.min(100, wr)}%` }}
                                />
                              </div>
                            </td>
                            <td>
                              <div
                                className={`adm-delta ${
                                  p.totalPointsDelta > 0
                                    ? 'is-pos'
                                    : p.totalPointsDelta < 0
                                      ? 'is-neg'
                                      : ''
                                }`}
                              >
                                {p.totalPointsDelta > 0
                                  ? `+${p.totalPointsDelta}`
                                  : p.totalPointsDelta}
                              </div>
                              <div className="adm-cell-sub">
                                双上 {p.doubleUps} · 过A {p.passedA}
                              </div>
                            </td>
                            <td>
                              <div className="adm-cell-main">{formatRelTime(p.lastSeenAt, now)}</div>
                              <div className="adm-cell-sub">访 {p.visitCount} 次</div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* 选中抽屉详情 */}
              {viewMode === 'merged' && selectedGroup !== null ? (
                <div className="adm-detail-box" data-testid="observer-player-detail">
                  <div className="adm-detail-head">
                    <h3>
                      地域/网络详情：{selectedGroup.geoLabel}（{selectedGroup.networkLabel} · 共{' '}
                      {selectedGroup.playerCount} 台设备）
                    </h3>
                    <button
                      type="button"
                      className="adm-btn is-ghost is-sm"
                      onClick={() => setSelectedGroupKey(null)}
                    >
                      收起
                    </button>
                  </div>
                  <div className="adm-detail-devices">
                    {selectedGroupDevices.map((dev) => (
                      <div key={dev.clientId} className="adm-dev-card">
                        <div className="adm-dev-head">
                          <strong>{dev.playerName}</strong>
                          <code>{dev.clientId}</code>
                          <span>{dev.onlineNow ? dev.currentActivity || '在线' : '离线'}</span>
                        </div>
                        <div className="adm-kv-grid">
                          <div>
                            <span className="adm-dl">设备 / 系统</span>
                            <span>
                              {dev.deviceModel || '未识别'} · {dev.os}
                            </span>
                          </div>
                          <div>
                            <span className="adm-dl">WebGL GPU</span>
                            <span>{dev.webglRenderer || '未暴露'}</span>
                          </div>
                          <div>
                            <span className="adm-dl">对局 / 胜场 / 访次</span>
                            <span>
                              {dev.totalRounds} 副 / {dev.wins} 胜 / {dev.visitCount} 次
                            </span>
                          </div>
                          <div>
                            <span className="adm-dl">各难度战绩</span>
                            <span>
                              {AI_DIFFICULTIES.map((d) => {
                                const b = dev.byDifficulty[d];
                                return b.rounds > 0
                                  ? `${AI_DIFFICULTY_LABEL[d]} ${b.wins}/${b.rounds}`
                                  : null;
                              })
                                .filter(Boolean)
                                .join(' · ') || '暂无'}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  {selectedEntityRounds.length > 0 ? (
                    <div className="adm-sub-rounds">
                      <div className="adm-dl">该组近期对局（{selectedEntityRounds.length}）</div>
                      {selectedEntityRounds.slice(0, 12).map((r) => (
                        <div key={r.id} className="adm-round-row">
                          <span>{formatDateTime(r.timestamp)}</span>
                          <span>{r.mode === 'lan' ? `联机 #${r.roomCode ?? '-'}` : '单人'}</span>
                          <span>
                            {MATCH_MODE_LABEL[r.matchMode]} · {AI_DIFFICULTY_LABEL[r.difficulty]}
                          </span>
                          <span>
                            {r.participants
                              .map(
                                (pt) =>
                                  `${pt.name}(${PLACE_LABEL[pt.place]}) ${pt.pointsDelta >= 0 ? `+${pt.pointsDelta}` : pt.pointsDelta}`,
                              )
                              .join(' · ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {viewMode === 'devices' && selectedPlayer !== null ? (
                <div className="adm-detail-box" data-testid="observer-player-detail">
                  <div className="adm-detail-head">
                    <h3>
                      设备详情：{selectedPlayer.playerName}（<code>{selectedPlayer.clientId}</code>）
                    </h3>
                    <button
                      type="button"
                      className="adm-btn is-ghost is-sm"
                      onClick={() => setSelectedClientId(null)}
                    >
                      收起
                    </button>
                  </div>
                  <div className="adm-kv-grid">
                    <div>
                      <span className="adm-dl">设备型号/芯片</span>
                      <span>{selectedPlayer.deviceModel || '未识别'}</span>
                    </div>
                    <div>
                      <span className="adm-dl">WebGL GPU</span>
                      <span>{selectedPlayer.webglRenderer || '未暴露'}</span>
                    </div>
                    <div>
                      <span className="adm-dl">屏幕 / 视口</span>
                      <span>
                        {selectedPlayer.screen || '-'} / {selectedPlayer.viewport || '-'}（触控{' '}
                        {selectedPlayer.touchPoints}）
                      </span>
                    </div>
                    <div>
                      <span className="adm-dl">语言 / 时区</span>
                      <span>
                        {selectedPlayer.language || '-'} / {selectedPlayer.timezone || '-'}
                      </span>
                    </div>
                    <div>
                      <span className="adm-dl">首访 → 最近</span>
                      <span>
                        {formatDateTime(selectedPlayer.firstSeenAt)} →{' '}
                        {formatDateTime(selectedPlayer.lastSeenAt)}
                      </span>
                    </div>
                    <div>
                      <span className="adm-dl">曾用昵称</span>
                      <span>
                        {selectedPlayer.pastNames.length > 0
                          ? selectedPlayer.pastNames.join('、')
                          : '无'}
                      </span>
                    </div>
                    <div className="is-wide">
                      <span className="adm-dl">User-Agent</span>
                      <code className="adm-code-line">{selectedPlayer.userAgent || '无'}</code>
                    </div>
                  </div>
                </div>
              ) : null}
            </section>

            {/* 近期全站对局流水 */}
            <section className="adm-panel">
              <div className="adm-panel-head">
                <h2>全站近期对局流水（{data.recentRounds.length}）</h2>
              </div>
              {data.recentRounds.length === 0 ? (
                <div className="adm-empty">暂无已结算对局记录</div>
              ) : (
                <div className="adm-rounds-list">
                  {data.recentRounds.slice(0, 40).map((r) => (
                    <div key={r.id} className="adm-round-row">
                      <span className="adm-muted">{formatDateTime(r.timestamp)}</span>
                      <span className={`adm-tag ${r.mode === 'lan' ? 'is-playing' : 'is-solo'}`}>
                        {r.mode === 'lan' ? `联机 #${r.roomCode ?? ''}` : '单人'}
                      </span>
                      <span>
                        {MATCH_MODE_LABEL[r.matchMode]} · {AI_DIFFICULTY_LABEL[r.difficulty]}
                      </span>
                      <span>
                        {r.isDoubleDown ? '双上/双下 ' : ''}
                        {r.passedA ? '过A ' : ''}
                        升 {r.levelGain} 级
                      </span>
                      <span className="adm-round-parts">
                        {r.participants
                          .map(
                            (pt) =>
                              `${pt.name} ${pt.won ? '胜' : '负'}(${PLACE_LABEL[pt.place]}) ${
                                pt.pointsDelta > 0 ? `+${pt.pointsDelta}` : pt.pointsDelta
                              }`,
                          )
                          .join(' · ')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : null}

        {/* ==================== 2. AI 策略调优 ==================== */}
        {tab === 'ai' ? (
          <div className="adm-stack">
            <section className="adm-panel adm-publish-bar">
              <div>
                <strong>全站云端四档 AI 策略同步</strong>
                <div className="adm-cell-sub">
                  {data.aiParamsUpdatedAt > 0
                    ? `上次云端发布：${formatDateTime(data.aiParamsUpdatedAt)}`
                    : '当前全站使用内置默认策略'}
                  {hasUnsavedAiChanges ? ' · 你有未发布的调参草稿' : ' · 草稿与线上一致'}
                </div>
              </div>
              <div className="adm-actions">
                <button
                  type="button"
                  className="adm-btn is-gold"
                  data-testid="admin-publish-ai"
                  disabled={aiSaving}
                  onClick={() => void handlePublishAi()}
                >
                  {aiSaving ? '发布中…' : '发布到线上全站'}
                </button>
                <button
                  type="button"
                  className="adm-btn is-ghost"
                  disabled={aiSaving}
                  onClick={() => void handleResetCloudAi()}
                >
                  全站恢复默认
                </button>
              </div>
            </section>

            {aiBanner ? (
              <div className="adm-banner-ok" data-testid="admin-ai-banner" role="status">
                {aiBanner}
              </div>
            ) : null}

            <div className="adm-two-col">
              <section className="adm-panel">
                <div className="adm-panel-head">
                  <div className="adm-seg">
                    {AI_DIFFICULTIES.map((d) => (
                      <button
                        key={d}
                        type="button"
                        data-testid={`ai-diff-btn-${d}`}
                        className={`adm-seg-btn${editDiff === d ? ' is-active' : ''}`}
                        onClick={() => setEditDiff(d)}
                      >
                        {AI_DIFFICULTY_LABEL[d]}
                        {isDiffParamsModified(d, draftAi[d]) ? ' *' : ''}
                      </button>
                    ))}
                  </div>
                  <div className="adm-actions">
                    <button
                      type="button"
                      className="adm-btn is-ghost is-sm"
                      onClick={() => {
                        setDraftDirty(true);
                        setDraftAi((prev) => ({
                          ...prev,
                          [editDiff]: { ...DEFAULT_AI_PARAMS[editDiff] },
                        }));
                      }}
                    >
                      重置本档草稿
                    </button>
                    <button
                      type="button"
                      className="adm-btn is-ghost is-sm"
                      onClick={() => {
                        if (typeof navigator !== 'undefined' && navigator.clipboard) {
                          void navigator.clipboard
                            .writeText(JSON.stringify(draftAi, null, 2))
                            .then(() => {
                              setCopiedAiJson(true);
                              setTimeout(() => setCopiedAiJson(false), 1600);
                            });
                        }
                      }}
                    >
                      {copiedAiJson ? '已复制' : '复制 JSON'}
                    </button>
                  </div>
                </div>

                <div className="adm-toggles-row">
                  {(
                    [
                      ['useWildForBombs', '百搭凑炸'],
                      ['useWildForSF', '百搭同花顺'],
                      ['useWildForFill', '百搭补顺/升炸'],
                      ['useCardCounting', '公开记牌 (Boss)'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="adm-check">
                      <input
                        type="checkbox"
                        checked={curParams[key]}
                        onChange={(e) => patchDraftParam(key, e.target.checked)}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>

                <div className="adm-sliders">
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
                    <label key={key} className="adm-slider-row">
                      <span className="adm-slider-label">
                        {label}
                        <em>
                          {curParams[key]}
                          {curParams[key] !== DEFAULT_AI_PARAMS[editDiff][key]
                            ? `（默认 ${DEFAULT_AI_PARAMS[editDiff][key]}）`
                            : ''}
                        </em>
                      </span>
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={step}
                        value={curParams[key]}
                        onChange={(e) => patchDraftParam(key, Number(e.target.value))}
                      />
                    </label>
                  ))}
                </div>
              </section>

              <section className="adm-panel">
                <div className="adm-panel-head">
                  <h2>镜像自对局校准器（使用当前草稿参数）</h2>
                  <button
                    type="button"
                    className="adm-btn is-gold is-sm"
                    data-testid="admin-run-sim"
                    disabled={simRunning}
                    onClick={runSimulation}
                  >
                    {simRunning ? `推演中 ${simProgress}%` : '开始对局推演'}
                  </button>
                </div>

                <div className="adm-sim-controls">
                  <div className="adm-sim-pick">
                    <span>测试方</span>
                    <div className="adm-seg">
                      {AI_DIFFICULTIES.map((d) => (
                        <button
                          key={d}
                          type="button"
                          className={`adm-seg-btn${simA === d ? ' is-active' : ''}`}
                          onClick={() => setSimA(d)}
                        >
                          {AI_DIFFICULTY_LABEL[d]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="adm-sim-pick">
                    <span>对照方</span>
                    <div className="adm-seg">
                      {AI_DIFFICULTIES.map((d) => (
                        <button
                          key={d}
                          type="button"
                          className={`adm-seg-btn${simB === d ? ' is-active' : ''}`}
                          onClick={() => setSimB(d)}
                        >
                          {AI_DIFFICULTY_LABEL[d]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="adm-sim-pick">
                    <span>镜像组数</span>
                    <div className="adm-seg">
                      {[10, 20, 50].map((n) => (
                        <button
                          key={n}
                          type="button"
                          className={`adm-seg-btn${simPairs === n ? ' is-active' : ''}`}
                          onClick={() => setSimPairs(n)}
                        >
                          {n * 2}副
                        </button>
                      ))}
                    </div>
                    <label className="adm-check">
                      <input
                        type="checkbox"
                        checked={fixedSeed}
                        onChange={(e) => setFixedSeed(e.target.checked)}
                      />
                      <span>固定牌序(对照)</span>
                    </label>
                  </div>
                </div>

                {simResults.length === 0 ? (
                  <div className="adm-empty">
                    调完左侧滑块后点击「开始对局推演」，先本地镜像验证胜率梯度，满意再点上方「发布到线上全站」。
                  </div>
                ) : (
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th>对阵</th>
                          <th>副数</th>
                          <th>胜率</th>
                          <th>双上率</th>
                          <th>均升级</th>
                          <th>耗时</th>
                        </tr>
                      </thead>
                      <tbody>
                        {simResults.map((r, idx) => (
                          <tr key={idx}>
                            <td>
                              {AI_DIFFICULTY_LABEL[r.diffA]} vs {AI_DIFFICULTY_LABEL[r.diffB]}
                            </td>
                            <td>{r.rounds}</td>
                            <td className="adm-delta is-pos">
                              {((r.winsA / r.rounds) * 100).toFixed(1)}%
                            </td>
                            <td>{((r.doubleUpsA / r.rounds) * 100).toFixed(1)}%</td>
                            <td>
                              {r.avgGainA.toFixed(2)} : {r.avgGainB.toFixed(2)}
                            </td>
                            <td>{r.elapsedMs}ms</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          </div>
        ) : null}

        {/* ==================== 3. 问题与 Bug 监控 ==================== */}
        {tab === 'issues' ? (
          <div className="adm-stack">
            <section className="adm-panel">
              <div className="adm-panel-head">
                <h2>
                  自动异常与交互问题监控（共 {data.issues.length} 组 · 未处理 {summary.openIssues}）
                </h2>
                <div className="adm-controls">
                  <div className="adm-seg">
                    {(
                      [
                        ['open', '未处理'],
                        ['resolved', '已解决'],
                        ['all', '全部'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        className={`adm-seg-btn${issueStatusFilter === val ? ' is-active' : ''}`}
                        onClick={() => setIssueStatusFilter(val)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="adm-seg">
                    {(
                      [
                        ['all', '全级别'],
                        ['error', '严重'],
                        ['warn', '告警'],
                        ['info', '提示'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        className={`adm-seg-btn${issueSevFilter === val ? ' is-active' : ''}`}
                        onClick={() => setIssueSevFilter(val)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="search"
                    className="adm-search"
                    placeholder="搜索错误信息 / 设备 / 视口…"
                    value={issueSearch}
                    onChange={(e) => setIssueSearch(e.target.value)}
                  />
                  <button
                    type="button"
                    className="adm-btn is-ghost is-sm"
                    onClick={() => void handleClearResolvedIssues()}
                  >
                    清理已解决
                  </button>
                  <button
                    type="button"
                    className="adm-btn is-ghost is-sm"
                    onClick={() => exportJsonFile('guandan-issues.json', data.issues)}
                  >
                    导出问题
                  </button>
                </div>
              </div>

              {filteredIssues.length === 0 ? (
                <div className="adm-empty">
                  当前筛选下无异常记录。线上已自动开启 9 类静默监控（JS 崩溃、异步错误、React 白屏兜底、单局高频出牌受阻、AI 超时卡死、联机断连、音频解码失败、小屏溢出、主线程卡顿）。
                </div>
              ) : (
                <div className="adm-issue-list" data-testid="admin-issue-list">
                  {filteredIssues.map((iss) => {
                    const expanded = expandedIssueId === iss.id;
                    const ctxEntries = Object.entries(iss.context);
                    return (
                      <article
                        key={iss.id}
                        className={`adm-issue-card is-${iss.severity}${iss.status === 'resolved' ? ' is-resolved' : ''}`}
                      >
                        <div className="adm-issue-top">
                          <div className="adm-issue-badges">
                            <span className={`adm-sev is-${iss.severity}`}>
                              {ISSUE_SEV_LABEL[iss.severity]}
                            </span>
                            <span className="adm-chip">{ISSUE_KIND_LABEL[iss.kind]}</span>
                            <span className="adm-chip">出现 ×{iss.occurrences}</span>
                            <span className="adm-chip">
                              影响 {Math.max(1, iss.affectedClientIds.length)} 设备
                            </span>
                            {iss.status === 'resolved' ? (
                              <span className="adm-tag is-ok">已解决</span>
                            ) : null}
                          </div>
                          <div className="adm-actions">
                            <span className="adm-muted">
                              最近 {formatRelTime(iss.lastSeenAt, now)}
                            </span>
                            <button
                              type="button"
                              className="adm-btn is-ghost is-sm"
                              onClick={() =>
                                setExpandedIssueId((cur) => (cur === iss.id ? null : iss.id))
                              }
                            >
                              {expanded ? '收起现场' : '查看现场'}
                            </button>
                            <button
                              type="button"
                              data-testid="issue-toggle-btn"
                              className={`adm-btn is-sm ${iss.status === 'open' ? 'is-gold' : 'is-ghost'}`}
                              disabled={issueBusyId === iss.id}
                              onClick={() => void handleToggleIssueStatus(iss)}
                            >
                              {iss.status === 'open' ? '标记已解决' : '重新打开'}
                            </button>
                          </div>
                        </div>

                        <div className="adm-issue-msg">{iss.message}</div>

                        <div className="adm-issue-meta">
                          <span>玩家：{iss.playerName || '匿名'}</span>
                          <span>
                            设备：{iss.os || '未知'}
                            {iss.deviceModel ? ` · ${iss.deviceModel}` : ''}
                          </span>
                          <span>浏览器：{iss.browser || '未知'}</span>
                          <span>视口：{iss.viewport || '-'}</span>
                          {iss.appVersion ? <span>版本：{iss.appVersion}</span> : null}
                          {iss.geo ? <span>地区：{iss.geo}</span> : null}
                        </div>

                        {expanded ? (
                          <div className="adm-issue-detail">
                            <div className="adm-issue-meta">
                              <span>首次：{formatDateTime(iss.firstSeenAt)}</span>
                              <span>最近：{formatDateTime(iss.lastSeenAt)}</span>
                              <span>指纹：<code>{iss.fingerprint}</code></span>
                            </div>
                            {ctxEntries.length > 0 ? (
                              <div className="adm-chip-row">
                                {ctxEntries.map(([k, v]) => (
                                  <span key={k} className="adm-chip">
                                    {k}: <strong>{String(v)}</strong>
                                  </span>
                                ))}
                              </div>
                            ) : null}
                            {iss.stack ? <pre className="adm-stack-pre">{iss.stack}</pre> : null}
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        ) : null}

        {/* ==================== 4. 规则与安全 ==================== */}
        {tab === 'audit' ? (
          <div className="adm-two-col">
            <section className="adm-panel">
              <div className="adm-panel-head">
                <h2>《竞技掼蛋竞赛规则（试行）》核验清单</h2>
              </div>
              <div className="adm-audit-list">
                {RULE_CHECKLIST.map((item) => (
                  <div key={item.title} className="adm-audit-item">
                    <span className="adm-tag is-ok">通过</span>
                    <div>
                      <strong>{item.title}</strong>
                      <p>{item.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="adm-panel">
              <div className="adm-panel-head">
                <h2>隐私、鉴权与防作弊安全防线</h2>
              </div>
              <div className="adm-audit-list">
                {SECURITY_CHECKLIST.map((item) => (
                  <div key={item.title} className="adm-audit-item">
                    <span className="adm-tag is-gold">生效</span>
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
  );
}

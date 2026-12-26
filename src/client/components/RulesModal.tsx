/**
 * 对局规则弹窗（一屏精要布局：准确涵盖赛制、行牌、牌点、逢人配、炸弹阶梯、常规牌型与升级进贡）。
 */

import { useEffect } from 'react';

export function RulesModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      data-testid="rules-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card rules-card" role="dialog" aria-modal="true" aria-label="对局规则">
        <div className="modal-head">
          <h2>对局规则</h2>
          <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="rules-bento">
          {/* 1. 基本玩法与赛制 */}
          <section className="rule-card">
            <h3 className="rule-card-title">基础与赛制</h3>
            <p className="rule-desc">
              两副牌 108 张，4 人对家组队（每人 27 张），从 <strong>2</strong> 打起；按出完顺序分头游至下游，同队包揽头二游（双下）即刻结束本副。
            </p>
            <div className="rule-tags">
              <span className="is-gold">经典过A：打A须头游且搭档非下游，连败3次打回2</span>
              <span>四副快赛：打满4副比级数，先过A提前胜</span>
            </div>
          </section>

          {/* 2. 发牌与行牌 */}
          <section className="rule-card">
            <h3 className="rule-card-title">行牌与接风</h3>
            <p className="rule-desc">
              首副翻出 1 张非王非百搭牌，抓到者先出；之后由进贡给头游者先出（抗贡则由上副头游先出）。
            </p>
            <p className="rule-desc">
              逆时针出牌，须出更大同牌型或炸弹压制；余牌 <strong>≤10 张</strong>自动报牌。出完最后一手且无人压制时，由搭档<strong>接风</strong>领出。
            </p>
          </section>

          {/* 3. 牌点与逢人配 */}
          <section className="rule-card">
            <h3 className="rule-card-title">牌点与逢人配</h3>
            <div className="rule-chain">
              <em className="is-hot">大王</em>
              <i>›</i>
              <em>小王</em>
              <i>›</i>
              <em className="is-gold">级牌</em>
              <i>›</i>
              <em>A</em>
              <i>›</i>
              <em>K…2</em>
            </div>
            <p className="rule-desc">
              <strong className="is-gold-txt">♥级牌（逢人配）</strong>可替大小王外任意牌，单出仅作级牌。顺子、三连对、钢板中级牌按自然点数计，A 可作 1（A2345）或 14（10JQKA）。
            </p>
          </section>

          {/* 4. 炸弹阶梯 */}
          <section className="rule-card">
            <h3 className="rule-card-title">炸弹压制阶梯</h3>
            <div className="rule-chain">
              <em className="is-hot">四大天王</em>
              <i>›</i>
              <em className="is-gold">6~10炸</em>
              <i>›</i>
              <em className="is-sf">同花顺</em>
              <i>›</i>
              <em>5炸</em>
              <i>›</i>
              <em>4炸</em>
            </div>
            <p className="rule-desc">
              炸弹可压制一切常规牌型；四大天王为 2 大王 + 2 小王；同张数炸弹比牌点，同花顺（5 张同花连续）比起始点。
            </p>
          </section>

          {/* 5. 常规牌型 */}
          <section className="rule-card">
            <h3 className="rule-card-title">七种常规牌型</h3>
            <div className="rule-tags">
              <span>单张</span>
              <span>对子</span>
              <span>三同张</span>
              <span>三带二（含双王对）</span>
              <span>顺子（5张）</span>
              <span>三连对（6张）</span>
              <span>钢板（2连三张）</span>
            </div>
            <p className="rule-desc">
              常规牌型须同型且主牌点更大方可压制（三带二比三张，顺子/三连对/钢板比起始点）。
            </p>
          </section>

          {/* 6. 升级、进贡与抗贡 */}
          <section className="rule-card">
            <h3 className="rule-card-title">升级与进抗贡</h3>
            <div className="rule-tags">
              <span className="is-gold">头+二 · +3级 · 双贡</span>
              <span>头+三 · +2级 · 单贡</span>
              <span>头+四 · +1级 · 单贡</span>
              <span className="is-hot">双大王 · 抗贡</span>
            </div>
            <p className="rule-desc">
              败方进贡除 ♥级牌外最大牌（双贡头游拿大、同点顺时针），胜方还 1 张 ≤10 非级牌（无则还最小牌）；进贡方合计握 2 张大王即抗贡免进。
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

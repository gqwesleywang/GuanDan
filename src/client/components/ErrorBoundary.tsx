/**
 * 全局渲染错误边界：防止意外异常导致白屏，同时自动上报堆栈至私有后台问题监控。
 */

import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { reportClientIssue } from '../net/telemetry.ts';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportClientIssue({
      kind: 'react_crash',
      severity: 'error',
      message: error.message || 'React 渲染异常',
      stack: [error.stack, info.componentStack].filter(Boolean).join('\n').slice(0, 2400),
      context: { componentCrash: true },
    });
  }

  render(): ReactNode {
    if (this.state.error === null) return this.props.children;
    return (
      <div className="err-boundary-wrap" data-testid="error-boundary">
        <div className="err-boundary-card">
          <h2>牌桌遇到意外波动</h2>
          <p>{this.state.error.message || '界面状态出现异常，已自动记录现场以便排查。'}</p>
          <div className="err-boundary-actions">
            <button
              type="button"
              className="gd-btn is-gold is-compact"
              onClick={() => this.setState({ error: null })}
            >
              尝试恢复
            </button>
            <button
              type="button"
              className="gd-btn is-compact"
              onClick={() => window.location.reload()}
            >
              重新载入
            </button>
          </div>
        </div>
      </div>
    );
  }
}

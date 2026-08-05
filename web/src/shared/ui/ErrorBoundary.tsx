import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * 全站 Error Boundary（docs/19 P1-3）：任何组件渲染异常不再白屏，
 * 降级为错误卡片 + 重试（重试通过 key 重置子树重新挂载）。
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // 上报到控制台便于定位；后续可接上报服务
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  private reset = () => this.setState({ error: null });

  render() {
    if (this.state.error) {
      return (
        <div style={{ display: 'flex', minHeight: '60vh', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <div style={{ textAlign: 'center', maxWidth: 420 }}>
            <div style={{ fontSize: 28, marginBottom: 8 }}>⚠️</div>
            <h3 style={{ margin: '0 0 8px' }}>页面出错了</h3>
            <p style={{ color: 'var(--muted, #8a8f98)', margin: '0 0 4px', fontSize: 13 }}>
              {this.state.error.message || '发生未知错误'}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={this.reset}
              style={{ marginTop: 12 }}
            >
              重试
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

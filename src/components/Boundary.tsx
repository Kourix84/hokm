import { Component, type ReactNode } from 'react';
import { bootDone } from '@/boot';
import { tNow } from '@/i18n';
import { clearSolo, leave } from '@/session/controller';

/** Catches rendering errors. The 3D scene falls back to the 2D table, everything else to a calm screen. */
export class Boundary extends Component<{ children: ReactNode; onError?: () => void }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    console.error(error);
    if (this.props.onError) this.props.onError();
    else bootDone();
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.onError) return null;
    return (
      <div className="sheet-wrap">
        <div className="panel sheet narrow" role="alert">
          <div className="sheet-body">
            <h2>{tNow('crashTitle')}</h2>
            <p>{tNow('crashText')}</p>
            <button type="button" className="btn primary wide" onClick={() => location.reload()}>{tNow('reload')}</button>
            <button type="button" className="btn wide" onClick={() => { leave(); this.setState({ failed: false }); }}>{tNow('returnHome')}</button>
            <button type="button" className="btn wide" onClick={() => { clearSolo(); location.reload(); }}>{tNow('resetSave')}</button>
          </div>
        </div>
      </div>
    );
  }
}

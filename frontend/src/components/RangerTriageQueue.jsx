import React, { useMemo, useState } from 'react';
import {
  ShieldAlert,
  Bell,
  CheckCircle2,
  Send,
  Clock,
  MapPin,
  ArrowRight,
  Radio
} from 'lucide-react';
import { formatDate } from '../utils/formatters.jsx';

const THREAT_WEIGHT = { high: 3, medium: 2, low: 1 };
const TRIAGE_WEIGHT = { open: 3, acknowledged: 2, dispatched: 2, resolved: 1 };

export function RangerTriageQueue({
  events,
  alertsConfig,
  alertLog = [],
  onTriageUpdate,
  onTestAlert,
  onToggleMockMode,
  onInspectEvent
}) {
  const [threatFilter, setThreatFilter] = useState('all'); // 'all' | 'high' | 'medium'
  const [showResolved, setShowResolved] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [testingAlert, setTestingAlert] = useState(false);

  const sortedQueue = useMemo(() => {
    return [...(events || [])]
      .filter((ev) => {
        if (threatFilter !== 'all' && ev.threatLevel !== threatFilter) return false;
        if (!showResolved && (ev.triageStatus || 'open') === 'resolved') return false;
        return true;
      })
      .sort((a, b) => {
        const tDiff = (THREAT_WEIGHT[b.threatLevel] || 0) - (THREAT_WEIGHT[a.threatLevel] || 0);
        if (tDiff !== 0) return tDiff;
        const trDiff = (TRIAGE_WEIGHT[b.triageStatus || 'open'] || 0) - (TRIAGE_WEIGHT[a.triageStatus || 'open'] || 0);
        if (trDiff !== 0) return trDiff;
        return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
      });
  }, [events, threatFilter, showResolved]);

  async function handleTriage(id, status) {
    setBusyId(id);
    try {
      await onTriageUpdate(id, status);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRunTestAlert() {
    setTestingAlert(true);
    try {
      await onTestAlert();
    } finally {
      setTestingAlert(false);
    }
  }

  return (
    <section className="triage-panel">
      {/* Alerting Engine Banner */}
      <div className="alert-engine-bar">
        <div className="alert-engine-info">
          <div className="alert-engine-title">
            <Bell size={16} className="text-rose-400" />
            <strong>Intruder and threat alerts</strong>
            <span className={`mode-pill ${alertsConfig?.mockMode !== false ? 'mock' : 'live'}`}>
              {alertsConfig?.mockMode !== false ? 'Mock Demo Mode' : 'Live Mode'}
            </span>
          </div>
          <p className="alert-engine-sub">
            Channels: Telegram ({alertsConfig?.telegram?.enabled ? (alertsConfig?.telegram?.configured ? 'Configured' : 'Mock/Unconfigured') : 'Off'}) ·{' '}
            Email ({alertsConfig?.email?.enabled ? (alertsConfig?.email?.configured ? 'Configured' : 'Mock/Unconfigured') : 'Off'}) ·{' '}
            Retries: {alertsConfig?.retry?.maxRetries ?? 3}x exponential backoff
          </p>
        </div>
        <div className="alert-engine-actions">
          {onToggleMockMode && (
            <button
              type="button"
              onClick={() => onToggleMockMode(!(alertsConfig?.mockMode !== false))}
              className="profile-btn"
            >
              Switch to {alertsConfig?.mockMode !== false ? 'Live' : 'Mock'}
            </button>
          )}
          <button
            type="button"
            disabled={testingAlert}
            onClick={handleRunTestAlert}
            className="profile-btn confirm"
          >
            <Send size={13} /> {testingAlert ? 'Dispatching...' : 'Send Test High-Threat Alert'}
          </button>
        </div>
      </div>

      {/* Triage Queue Filter Controls */}
      <div className="triage-controls">
        <div className="triage-filter-group">
          {['all', 'high', 'medium'].map((lvl) => (
            <button
              key={lvl}
              type="button"
              className={`triage-chip ${threatFilter === lvl ? 'active' : ''}`}
              onClick={() => setThreatFilter(lvl)}
            >
              {lvl === 'all' ? 'All Threats' : `${lvl.toUpperCase()} Threat`}
            </button>
          ))}
        </div>
        <label className="triage-checkbox">
          <input
            type="checkbox"
            checked={showResolved}
            onChange={(e) => setShowResolved(e.target.checked)}
          />
          Show resolved incidents
        </label>
      </div>

      {/* Prioritized Queue Cards */}
      {sortedQueue.length === 0 ? (
        <div className="empty-state">
          <CheckCircle2 size={36} />
          <h3>Triage queue clear</h3>
          <p>No active incidents match the selected threat filter.</p>
        </div>
      ) : (
        <div className="triage-list">
          {sortedQueue.map((ev, idx) => {
            const triageState = ev.triageStatus || 'open';
            const dispatches = ev.alertDispatches || [];
            const lastDispatch = dispatches[dispatches.length - 1];
            const isBusy = busyId === ev._id;
            const speciesLabel = ev.animalIdentity?.species || ev.detections?.map((d) => d.species || d.label).join(' + ') || 'Activity';

            return (
              <article key={ev._id} className={`triage-card threat-${ev.threatLevel}`}>
                <div className="triage-rank">#{idx + 1}</div>
                <div className="triage-body">
                  <div className="triage-head">
                    <div>
                      <span className={`pill ${ev.threatLevel}`}>
                        {ev.threatLevel === 'high' && <ShieldAlert size={11} className="inline mr-1" />}
                        {ev.threatLevel} threat
                      </span>
                      <span className={`triage-status-badge status-${triageState}`}>
                        {triageState}
                      </span>
                      <h4>{speciesLabel} · {ev.location}</h4>
                      {ev.threatReasons?.map(reason => <p key={reason.kind} className="triage-rule"><strong>{reason.label}</strong> · {reason.summary}</p>)}
                    </div>
                    <button
                      type="button"
                      onClick={() => onInspectEvent(ev._id)}
                      className="profile-btn"
                    >
                      Inspect <ArrowRight size={12} />
                    </button>
                  </div>

                  <div className="triage-meta">
                    <span><Clock size={12} /> {formatDate(ev.timestamp)}</span>
                    {ev.gps && (
                      <span><MapPin size={12} /> {ev.gps.lat.toFixed(4)}, {ev.gps.lng.toFixed(4)}</span>
                    )}
                    {lastDispatch && (
                      <span className="dispatch-pill">
                        <Radio size={12} />
                        Alerted via {lastDispatch.dispatches?.map((d) => `${d.channel} (${d.mode})`).join(', ')}
                      </span>
                    )}
                  </div>

                  <div className="triage-actions">
                    <button
                      type="button"
                      disabled={isBusy || triageState === 'acknowledged'}
                      onClick={() => handleTriage(ev._id, 'acknowledged')}
                      className="profile-btn"
                    >
                      Acknowledge
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || triageState === 'dispatched'}
                      onClick={() => handleTriage(ev._id, 'dispatched')}
                      className="profile-btn merge"
                    >
                      Dispatch Ranger
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || triageState === 'resolved'}
                      onClick={() => handleTriage(ev._id, 'resolved')}
                      className="profile-btn confirm"
                    >
                      Resolve
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Recent Alert Dispatch Audit Log */}
      {alertLog.length > 0 && (
        <div className="alert-log-box">
          <h4>Recent Alert Dispatch Log</h4>
          <ul>
            {alertLog.slice(0, 6).map((item, i) => (
              <li key={`${item.eventId}-${i}`}>
                <strong>{item.threatLevel?.toUpperCase()}</strong> · {item.location} ·{' '}
                {item.dispatches?.map((d) => `${d.channel}: ${d.ok ? 'OK' : d.error} (${d.mode}, ${d.attempts}x)`).join(' | ')}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

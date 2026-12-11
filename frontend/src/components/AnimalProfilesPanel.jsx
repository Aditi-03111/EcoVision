import React, { useMemo, useState } from 'react';
import { BadgeCheck, GitMerge, Scissors, HelpCircle, Check, Tag, Clock } from 'lucide-react';
import { formatDate } from '../utils/formatters.jsx';

export function AnimalProfilesPanel({
  animals,
  events,
  onConfirmCandidate,
  onMergeProfiles,
  onSplitProfile
}) {
  const [mergeTargets, setMergeTargets] = useState({});
  const [splitOpenId, setSplitOpenId] = useState(null);
  const [splitSelectedEvents, setSplitSelectedEvents] = useState([]);
  const [splitNewId, setSplitNewId] = useState('');
  const [busyIdentity, setBusyIdentity] = useState(null);

  const eventsByIdentity = useMemo(() => {
    const map = {};
    for (const ev of events || []) {
      const ids = new Set();
      if (ev.animalIdentity?.identity) ids.add(ev.animalIdentity.identity);
      for (const det of ev.detections || []) {
        if (det.reid?.identity) ids.add(det.reid.identity);
      }
      for (const id of ids) {
        if (!map[id]) map[id] = [];
        map[id].push(ev);
      }
    }
    return map;
  }, [events]);

  const candidates = useMemo(
    () => (animals || []).filter((a) => a.profileStatus === 'candidate'),
    [animals]
  );
  const confirmed = useMemo(
    () => (animals || []).filter((a) => a.profileStatus !== 'candidate' && a.profileStatus !== 'merged'),
    [animals]
  );

  function toggleSplitEvent(eventId) {
    setSplitSelectedEvents((prev) =>
      prev.includes(eventId) ? prev.filter((id) => id !== eventId) : [...prev, eventId]
    );
  }

  async function handleConfirm(identity) {
    setBusyIdentity(identity);
    try {
      await onConfirmCandidate(identity);
    } finally {
      setBusyIdentity(null);
    }
  }

  async function handleMerge(sourceIdentity, candidatesList) {
    const targetIdentity = mergeTargets[sourceIdentity] || candidatesList[0]?.identity;
    if (!targetIdentity) return;
    setBusyIdentity(sourceIdentity);
    try {
      await onMergeProfiles(sourceIdentity, targetIdentity);
    } finally {
      setBusyIdentity(null);
    }
  }

  async function handleSplitSubmit(sourceIdentity) {
    if (splitSelectedEvents.length === 0) return;
    setBusyIdentity(sourceIdentity);
    try {
      await onSplitProfile({
        sourceIdentity,
        eventIds: splitSelectedEvents,
        newIdentity: splitNewId.trim() || undefined
      });
      setSplitOpenId(null);
      setSplitSelectedEvents([]);
      setSplitNewId('');
    } finally {
      setBusyIdentity(null);
    }
  }

  function renderProfileCard(animal) {
    const isCandidate = animal.profileStatus === 'candidate';
    const linkedEvents = eventsByIdentity[animal.identity] || [];
    const sameSpeciesTargets = (animals || []).filter(
      (other) =>
        other.identity !== animal.identity &&
        other.profileStatus !== 'merged' &&
        other.species?.toLowerCase() === animal.species?.toLowerCase()
    );
    const isBusy = busyIdentity === animal.identity;
    const isSplitOpen = splitOpenId === animal.identity;

    return (
      <article
        key={animal.identity}
        className={`profile-card ${isCandidate ? 'profile-candidate' : 'profile-confirmed'}`}
      >
        <div className="profile-card-head">
          <div>
            <div className="profile-id-row">
              <span className="virtual-id-pill">
                <Tag size={12} />
                <strong>{animal.identity}</strong>
              </span>
              <span className={`profile-status-pill ${isCandidate ? 'candidate' : 'confirmed'}`}>
                {isCandidate ? <HelpCircle size={12} /> : <BadgeCheck size={12} />}
                {isCandidate ? 'Candidate · Pending Review' : 'Confirmed Profile'}
              </span>
            </div>
            <h3>{animal.species}</h3>
          </div>
          <div className="profile-metrics">
            <span>{animal.sightingCount || 1} sightings</span>
            <small>{animal.embeddingModel === 'Exact media match' ? 'Same-file matching' : animal.embeddingModel || 'Legacy profile'}</small>
          </div>
        </div>

        <div className="profile-meta">
          <span><Clock size={13} /> Last seen: {formatDate(animal.lastSeen)}</span>
          <span>Linked events: {linkedEvents.length}</span>
          {animal.candidateMatch && (
            <span className="candidate-hint">
              Closest match: {animal.candidateMatch.bestIdentity} ({Math.round(animal.candidateMatch.similarity * 100)}%)
            </span>
          )}
        </div>

        {animal.notes && animal.notes.length > 0 && (
          <p className="event-note">{animal.notes[animal.notes.length - 1]}</p>
        )}

        <div className="profile-actions">
          {isCandidate && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleConfirm(animal.identity)}
              className="profile-btn confirm"
            >
              <Check size={14} /> Confirm New Individual
            </button>
          )}

          {sameSpeciesTargets.length > 0 && (
            <div className="merge-controls">
              <select
                aria-label={`Merge ${animal.identity} into`}
                value={mergeTargets[animal.identity] || sameSpeciesTargets[0].identity}
                onChange={(e) => setMergeTargets((prev) => ({ ...prev, [animal.identity]: e.target.value }))}
              >
                {sameSpeciesTargets.map((t) => (
                  <option key={t.identity} value={t.identity}>
                    {t.identity} ({t.profileStatus === 'candidate' ? 'Candidate' : 'Confirmed'})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleMerge(animal.identity, sameSpeciesTargets)}
                className="profile-btn merge"
              >
                <GitMerge size={14} /> Merge Into
              </button>
            </div>
          )}

          {linkedEvents.length > 0 && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setSplitOpenId(isSplitOpen ? null : animal.identity);
                setSplitSelectedEvents([]);
                setSplitNewId('');
              }}
              className="profile-btn split"
            >
              <Scissors size={14} /> {isSplitOpen ? 'Cancel Split' : 'Split Events'}
            </button>
          )}
        </div>

        {isSplitOpen && (
          <div className="split-drawer">
            <p className="split-help">Select event(s) that belong to a distinct individual:</p>
            <div className="split-events-list">
              {linkedEvents.map((ev) => (
                <label key={ev._id} className="split-event-item">
                  <input
                    type="checkbox"
                    checked={splitSelectedEvents.includes(ev._id)}
                    onChange={() => toggleSplitEvent(ev._id)}
                  />
                  <span>{ev.originalName} · {ev.location} · {formatDate(ev.timestamp)}</span>
                </label>
              ))}
            </div>
            <div className="split-submit-row">
              <input
                type="text"
                placeholder="Optional new ID (auto if blank)"
                value={splitNewId}
                onChange={(e) => setSplitNewId(e.target.value)}
              />
              <button
                type="button"
                disabled={isBusy || splitSelectedEvents.length === 0}
                onClick={() => handleSplitSubmit(animal.identity)}
                className="profile-btn confirm"
              >
                Create Split Profile ({splitSelectedEvents.length})
              </button>
            </div>
          </div>
        )}
      </article>
    );
  }

  return (
    <section className="profiles-panel">
      <div className="profiles-summary-bar">
        <span><strong>{candidates.length}</strong> Candidate Profile(s) Pending Review</span>
        <span><strong>{confirmed.length}</strong> Confirmed Animal Profile(s)</span>
      </div>

      {candidates.length > 0 && (
        <div className="profiles-section">
          <h3 className="profiles-section-title">Unknown / Candidate Individuals (Pending Review)</h3>
          <div className="profiles-grid">
            {candidates.map(renderProfileCard)}
          </div>
        </div>
      )}

      <div className="profiles-section">
        <h3 className="profiles-section-title">Registered Wildlife Profiles</h3>
        {confirmed.length === 0 ? (
          <p className="empty-profiles-note">No confirmed animal profiles yet.</p>
        ) : (
          <div className="profiles-grid">
            {confirmed.map(renderProfileCard)}
          </div>
        )}
      </div>
    </section>
  );
}

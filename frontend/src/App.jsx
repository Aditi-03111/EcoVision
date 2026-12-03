import React, { useEffect, useMemo, useState } from 'react';
import { LandingPage } from './components/LandingPage.jsx';
import { Sidebar } from './components/Sidebar.jsx';
import { Header } from './components/Header.jsx';
import { SummaryStats } from './components/SummaryStats.jsx';
import { EventList } from './components/EventList.jsx';
import { AnimalProfilesPanel } from './components/AnimalProfilesPanel.jsx';
import { RangerTriageQueue } from './components/RangerTriageQueue.jsx';
import { HotspotMapPanel } from './components/HotspotMapPanel.jsx';
import { EvaluationPanel } from './components/EvaluationPanel.jsx';
import { NotificationToast } from './components/NotificationToast.jsx';
import { nowLocal } from './utils/formatters.jsx';
import './styles.css';

const API = import.meta.env.VITE_API_URL || '';

export function App() {
  const [currentView, setCurrentView] = useState('landing'); // 'landing' | 'app'
  const [workspaceTab, setWorkspaceTab] = useState('events'); // 'events' | 'profiles'
  const [events, setEvents] = useState([]);
  const [animals, setAnimals] = useState([]);
  const [alertsConfig, setAlertsConfig] = useState(null);
  const [alertLog, setAlertLog] = useState([]);
  const [evaluation, setEvaluation] = useState(null);
  const [goldExportResult, setGoldExportResult] = useState(null);
  const [summary, setSummary] = useState({ total: 0, highThreat: 0, pending: 0, knownAnimals: 0 });
  const [form, setForm] = useState({ location: 'North Ridge Camera 04', timestamp: nowLocal(), lat: '', lng: '' });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('all');
  const [notification, setNotification] = useState(null);
  const [highlightedEventId, setHighlightedEventId] = useState(null);

  async function refresh() {
    try {
      const [eventRes, summaryRes, animalsRes, alertsCfgRes, alertLogRes, evalRes] = await Promise.all([
        fetch(`${API}/api/events`),
        fetch(`${API}/api/summary`),
        fetch(`${API}/api/animals`),
        fetch(`${API}/api/config/alerts`),
        fetch(`${API}/api/alerts/log`),
        fetch(`${API}/api/evaluation`)
      ]);
      setEvents(await eventRes.json());
      setSummary(await summaryRes.json());
      if (animalsRes.ok) setAnimals(await animalsRes.json());
      if (alertsCfgRes.ok) setAlertsConfig(await alertsCfgRes.json());
      if (alertLogRes.ok) setAlertLog(await alertLogRes.json());
      if (evalRes.ok) setEvaluation(await evalRes.json());
    } catch (err) {
      console.error('Failed to refresh events:', err);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  const visibleEvents = useMemo(() => {
    if (filter === 'all') return events;
    return events.filter((event) => event.reviewStatus === filter || event.threatLevel === filter);
  }, [events, filter]);

  async function handleUpload(event) {
    if (event?.preventDefault) event.preventDefault();
    if (!file) return;
    setBusy(true);
    try {
      const body = new FormData();
      body.append('image', file);
      body.append('location', form.location || 'East Gate Camera 02');
      if (form.lat !== '' && form.lat !== undefined) body.append('lat', String(form.lat));
      if (form.lng !== '' && form.lng !== undefined) body.append('lng', String(form.lng));
      
      let isoTimestamp = new Date().toISOString();
      if (form.timestamp) {
        const parsed = new Date(form.timestamp);
        if (!isNaN(parsed.getTime())) {
          isoTimestamp = parsed.toISOString();
        }
      }
      body.append('timestamp', isoTimestamp);

      const response = await fetch(`${API}/api/upload`, { method: 'POST', body });
      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || `Upload failed with status ${response.status}`);
      }
      
      const createdEvent = await response.json();
      setFile(null);
      setFilter('all'); // Clear any filter so the newly uploaded event is visible
      
      // Immediately inject into local state so user sees output instantly
      setEvents((prev) => [createdEvent, ...prev.filter((e) => e._id !== createdEvent._id)]);
      setHighlightedEventId(createdEvent._id);
      
      // Update summary counter immediately
      setSummary((prev) => ({
        ...prev,
        total: (prev.total || 0) + 1,
        pending: (prev.pending || 0) + 1,
        highThreat: (prev.highThreat || 0) + (createdEvent.threatLevel === 'high' ? 1 : 0),
        mediumThreat: (prev.mediumThreat || 0) + (createdEvent.threatLevel === 'medium' ? 1 : 0),
        knownAnimals: (prev.knownAnimals || 0) + (createdEvent.identityStatus === 'known' ? 1 : 0)
      }));

      // Trigger animal recognition alert toast notification
      const identity = createdEvent.animalIdentity;
      const primaryDet = createdEvent.detections?.[0];
      const speciesName = identity?.species || primaryDet?.species || (primaryDet?.label === 'human' ? 'Human Activity' : primaryDet?.label === 'vehicle' ? 'Vehicle Intrusion' : 'Wildlife Activity');
      const virtualId = identity?.identity || primaryDet?.reid?.identity || 'Unassigned / New Record';
      const matchScore = identity?.similarity ? Math.round(identity.similarity * 100) : (primaryDet?.reid?.similarity ? Math.round(primaryDet.reid.similarity * 100) : 95);
      const vidTimestamp = primaryDet?.videoTimestamp ?? createdEvent.detections?.find(d => d.videoTimestamp !== undefined)?.videoTimestamp;

      setNotification({
        id: createdEvent._id,
        species: speciesName,
        virtualId: virtualId,
        matchScore: matchScore,
        threat: createdEvent.threatLevel || 'low',
        location: createdEvent.location,
        timestamp: createdEvent.timestamp,
        mediaType: createdEvent.mediaType || 'image',
        videoTimestamp: vidTimestamp
      });

      // Smooth scroll to the new card
      setTimeout(() => {
        const el = document.getElementById(`event-${createdEvent._id}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 150);

      // Background sync with server
      await refresh();
    } catch (err) {
      console.error('Upload error:', err);
      alert(`Upload failed: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function updateStatus(id, reviewStatus) {
    try {
      await fetch(`${API}/api/events/${id}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewStatus })
      });
      await refresh();
    } catch (err) {
      console.error('Status update error:', err);
    }
  }

  async function deleteEvent(id) {
    if (!window.confirm('Delete this detection event?')) return;
    try {
      const res = await fetch(`${API}/api/events/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete event');
      setEvents((prev) => prev.filter((event) => event._id !== id));
      await refresh();
    } catch (err) {
      console.error('Delete error:', err);
      alert('Could not delete event: ' + err.message);
    }
  }

  const candidateCount = useMemo(
    () => animals.filter((a) => a.profileStatus === 'candidate').length,
    [animals]
  );

  const triageOpenCount = useMemo(
    () => events.filter((e) => e.threatLevel === 'high' && (e.triageStatus || 'open') !== 'resolved').length,
    [events]
  );

  async function handleTriageUpdate(id, triageStatus) {
    const res = await fetch(`${API}/api/events/${id}/triage`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ triageStatus })
    });
    if (res.ok) await refresh();
  }

  async function handleTestAlert() {
    await fetch(`${API}/api/alerts/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ location: form.location })
    });
    await refresh();
  }

  async function handleToggleMockMode(mockMode) {
    await fetch(`${API}/api/config/alerts`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mockMode })
    });
    await refresh();
  }

  async function handleExportGoldDataset() {
    const res = await fetch(`${API}/api/export/gold-dataset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cropImages: true })
    });
    if (res.ok) {
      setGoldExportResult(await res.json());
    }
  }

  function jumpToEvent(id) {
    setWorkspaceTab('events');
    setFilter('all');
    setHighlightedEventId(id);
    setTimeout(() => {
      const el = document.getElementById(`event-${id}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
  }

  async function handleConfirmCandidate(identity) {
    const res = await fetch(`${API}/api/animals/${encodeURIComponent(identity)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileStatus: 'confirmed' })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err.error || 'Failed to confirm candidate profile');
      return;
    }
    await refresh();
  }

  async function handleMergeProfiles(sourceIdentity, targetIdentity) {
    const res = await fetch(`${API}/api/animals/merge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceIdentity, targetIdentity })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err.error || 'Failed to merge profiles');
      return;
    }
    await refresh();
  }

  async function handleSplitProfile(payload) {
    const res = await fetch(`${API}/api/animals/split`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err.error || 'Failed to split profile');
      return;
    }
    await refresh();
  }

  if (currentView === 'landing') {
    return (
      <LandingPage onOpenApp={() => setCurrentView('app')} />
    );
  }

  return (
    <main className="app-shell">
      <NotificationToast
        notification={notification}
        onClose={() => setNotification(null)}
        onJumpToEvent={(id) => {
          setHighlightedEventId(id);
          const el = document.getElementById(`event-${id}`);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }}
      />

      <Sidebar
        form={form}
        setForm={setForm}
        file={file}
        setFile={setFile}
        busy={busy}
        onUpload={handleUpload}
        onBackToLanding={() => setCurrentView('landing')}
      />

      <section className="workspace">
        <Header
          filter={filter}
          onFilterChange={setFilter}
          activeTab={workspaceTab}
          onTabChange={setWorkspaceTab}
          candidateCount={candidateCount}
          triageOpenCount={triageOpenCount}
        />
        <SummaryStats summary={summary} />
        {workspaceTab === 'triage' ? (
          <RangerTriageQueue
            events={events}
            alertsConfig={alertsConfig}
            alertLog={alertLog}
            onTriageUpdate={handleTriageUpdate}
            onTestAlert={handleTestAlert}
            onToggleMockMode={handleToggleMockMode}
            onInspectEvent={jumpToEvent}
          />
        ) : workspaceTab === 'heatmap' ? (
          <HotspotMapPanel
            events={events}
            onInspectEvent={jumpToEvent}
          />
        ) : workspaceTab === 'profiles' ? (
          <AnimalProfilesPanel
            animals={animals}
            events={events}
            onConfirmCandidate={handleConfirmCandidate}
            onMergeProfiles={handleMergeProfiles}
            onSplitProfile={handleSplitProfile}
          />
        ) : workspaceTab === 'evaluation' ? (
          <EvaluationPanel
            evaluation={evaluation}
            goldExportResult={goldExportResult}
            onExportGoldDataset={handleExportGoldDataset}
            onRefreshEvaluation={refresh}
          />
        ) : (
          <EventList
            events={visibleEvents}
            onStatusUpdate={updateStatus}
            onDelete={deleteEvent}
            highlightedId={highlightedEventId}
          />
        )}
      </section>
    </main>
  );
}

export default App;

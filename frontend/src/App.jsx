import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LandingPage } from './components/LandingPage.jsx';
import { ObservationDialog, Sidebar } from './components/Sidebar.jsx';
import { Header } from './components/Header.jsx';
import { SummaryStats } from './components/SummaryStats.jsx';
import { EventList } from './components/EventList.jsx';
import { AnimalProfilesPanel } from './components/AnimalProfilesPanel.jsx';
import { RangerTriageQueue } from './components/RangerTriageQueue.jsx';
import { HotspotMapPanel } from './components/HotspotMapPanel.jsx';
import { EvaluationPanel } from './components/EvaluationPanel.jsx';
import { NotificationToast } from './components/NotificationToast.jsx';
import { LiveScanner } from './components/LiveScanner.jsx';
import { nowLocal } from './utils/formatters.jsx';
import { appendDeviceCoordinates } from './utils/geolocation.js';
import './styles.css';
import './dashboard.css';

const API = import.meta.env.VITE_API_URL || '';
const linkedRoom = new URLSearchParams(window.location.search).get('scanner');
const phoneRoom = /^[a-f0-9]{24}$/.test(linkedRoom ?? '') ? linkedRoom : null;

export function App() {
  const [currentView, setCurrentView] = useState(phoneRoom ? 'app' : 'landing');
  const [workspaceTab, setWorkspaceTab] = useState(phoneRoom ? 'scanner' : 'events');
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
  const [search, setSearch] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [notification, setNotification] = useState(null);
  const notifiedIntruders = useRef(new Set());
  const [highlightedEventId, setHighlightedEventId] = useState(null);
  const refreshVersion = useRef(0);

  function presentNotification(next) {
    if (next.intruder) {
      const seen = notifiedIntruders.current;
      if (seen.has(next.id)) return;
      seen.add(next.id);
      if (seen.size > 100) seen.delete(seen.values().next().value);
    }
    setNotification((current) => current?.intruder && !next.intruder ? current : next);
  }

  async function refresh() {
    const version = ++refreshVersion.current;
    try {
      const [eventList, eventSummary, animalList, alertsSettings, alerts, metrics] = await Promise.all([
        fetch(`${API}/api/events`),
        fetch(`${API}/api/summary`),
        fetch(`${API}/api/animals`),
        fetch(`${API}/api/config/alerts`),
        fetch(`${API}/api/alerts/log`),
        fetch(`${API}/api/evaluation`)
      ].map(async (request) => {
        const response = await request;
        return response.ok ? response.json() : null;
      }));
      if (version !== refreshVersion.current) return;
      if (eventList) setEvents(eventList);
      if (eventSummary) setSummary(eventSummary);
      if (animalList) setAnimals(animalList);
      if (alertsSettings) setAlertsConfig(alertsSettings);
      if (alerts) setAlertLog(alerts);
      if (metrics) setEvaluation(metrics);
    } catch (err) {
      console.error('Failed to refresh events:', err);
    }
  }

  useEffect(() => {
    refresh();
    if (typeof EventSource === 'undefined') return undefined;
    const updates = new EventSource(`${API}/api/events/stream`);
    let pending;
    const scheduleRefresh = () => {
      clearTimeout(pending);
      pending = setTimeout(refresh, 100);
    };
    const onEventChange = (message) => {
      scheduleRefresh();
      const { notification: next } = JSON.parse(message.data);
      if (next) presentNotification(next);
    };
    updates.onopen = scheduleRefresh;
    updates.addEventListener('event-change', onEventChange);
    return () => {
      clearTimeout(pending);
      updates.close();
    };
  }, []);

  const visibleEvents = useMemo(() => {
    const query = search.trim().toLowerCase();
    return events.filter((event) => {
      const matchesFilter = filter === 'all' || event.reviewStatus === filter || event.threatLevel === filter;
      return matchesFilter && (!query || [
        event._id, event.location, event.originalName, event.animalIdentity?.identity, event.animalIdentity?.species,
        ...(event.detections ?? []).flatMap(({ species, label }) => [species, label])
      ].some((value) => value?.toLowerCase().includes(query)));
    });
  }, [events, filter, search]);

  async function handleUpload(event) {
    if (event?.preventDefault) event.preventDefault();
    if (!file) return;
    setBusy(true);
    try {
      const body = new FormData();
      body.append('image', file);
      if (form.runModel) body.append('runModel', 'true');
      body.append('location', form.location || 'East Gate Camera 02');
      if (form.gpsSource === 'device_gps') {
        appendDeviceCoordinates(body, { lat: form.lat, lng: form.lng, accuracy: form.gpsAccuracy });
      } else {
        if (form.lat !== '') body.append('lat', String(form.lat));
        if (form.lng !== '') body.append('lng', String(form.lng));
      }
      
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
      setUploadOpen(false);
      setForm((previous) => ({
        ...previous,
        runModel: false,
        ...(previous.gpsSource === 'device_gps' && { lat: '', lng: '', gpsSource: undefined, gpsAccuracy: undefined })
      }));
      
      // Immediately inject into local state so user sees output instantly
      setEvents((prev) => [createdEvent, ...prev.filter((e) => e._id !== createdEvent._id)]);
      if (!phoneRoom) jumpToEvent(createdEvent._id);
      
      // Trigger animal recognition alert toast notification
      const identity = createdEvent.animalIdentity;
      const primaryDet = createdEvent.detections?.[0];
      const person = createdEvent.detections?.find(({ label }) => label === 'human');
      const mode = createdEvent.inferenceMetadata?.inferenceMode ?? 'model';
      const reason = createdEvent.threatReasons?.[0]?.label;
      const intruder = Boolean(person || reason) && (mode === 'model' || mode === 'sample_annotation');
      const speciesName = identity?.species || (primaryDet?.label === 'human' ? 'Person' : primaryDet?.species || primaryDet?.label || 'No detections');
      const virtualId = identity?.identity || primaryDet?.reid?.identity || 'Unassigned / New Record';
      const similarity = identity?.similarity ?? primaryDet?.reid?.similarity;
      const matchScore = Number.isFinite(similarity) ? Math.round(similarity * 100) : null;
      const vidTimestamp = primaryDet?.videoTimestamp ?? createdEvent.detections?.find(d => d.videoTimestamp !== undefined)?.videoTimestamp;

      presentNotification({
        id: createdEvent._id,
        intruder,
        reason,
        preview: mode === 'sample_annotation',
        species: speciesName,
        virtualId: virtualId,
        matchScore: matchScore,
        threat: createdEvent.threatLevel || 'low',
        location: createdEvent.location,
        timestamp: createdEvent.timestamp,
        mediaType: createdEvent.mediaType || 'image',
        videoTimestamp: intruder ? person.videoTimestamp : vidTimestamp
      });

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
    setSearch('');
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
    <main className={phoneRoom ? 'app-shell scanner-phone' : 'app-shell'}>
      <NotificationToast
        notification={notification}
        onClose={() => setNotification(null)}
        onJumpToEvent={jumpToEvent}
      />

      <Sidebar
        activeTab={workspaceTab}
        onTabChange={setWorkspaceTab}
        candidateCount={candidateCount}
        triageOpenCount={triageOpenCount}
        phoneRoom={phoneRoom}
        onBackToLanding={() => setCurrentView('landing')}
      />

      <ObservationDialog
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        form={form}
        setForm={setForm}
        file={file}
        setFile={setFile}
        busy={busy}
        onUpload={handleUpload}
      />

      <section className="workspace">
        <Header
          activeTab={workspaceTab}
          onNewObservation={() => setUploadOpen(true)}
          phoneRoom={phoneRoom}
        />
        {workspaceTab === 'events' && <SummaryStats summary={summary} />}
        <LiveScanner api={API} form={form} visible={workspaceTab === 'scanner'} phoneRoom={phoneRoom} />
        {workspaceTab === 'scanner' ? null : workspaceTab === 'triage' ? (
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
            animals={animals}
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
            total={events.length}
            filter={filter}
            onFilterChange={setFilter}
            search={search}
            onSearchChange={setSearch}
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

import React from 'react';
import { Activity, Binoculars, ChartNoAxesColumnIncreasing, Map, Plus, ScanLine, ShieldAlert } from 'lucide-react';

export const WORKSPACE_VIEWS = [
  { id: 'events', label: 'Events Feed', title: 'Detection events', detail: 'Review detections from live scans and camera-trap uploads.', icon: Activity },
  { id: 'triage', label: 'Triage Queue', title: 'Ranger triage', detail: 'Prioritize incidents and track ranger response.', icon: ShieldAlert },
  { id: 'heatmap', label: 'Hot-Spot Map', title: 'Hot-spot map', detail: 'Explore sightings and alerts by camera location.', icon: Map },
  { id: 'scanner', label: 'Live Scanner', title: 'Live scanner', detail: 'Pair a phone to watch its camera and label detections as they arrive.', icon: ScanLine },
  { id: 'profiles', label: 'Animal Profiles', title: 'Animal profiles', detail: 'Review repeat sightings and reconcile animal identities.', icon: Binoculars },
  { id: 'evaluation', label: 'Evaluation', title: 'Model evaluation', detail: 'Inspect model performance and export reviewed detections.', icon: ChartNoAxesColumnIncreasing }
];

export function Header({ activeTab, onNewObservation, phoneRoom }) {
  const view = WORKSPACE_VIEWS.find(({ id }) => id === activeTab) ?? WORKSPACE_VIEWS[0];
  return (
    <header className="dashboard-header">
      <div>
        <h1>{phoneRoom && activeTab === 'scanner' ? 'Phone scanner' : view.title}</h1>
        <p>{phoneRoom && activeTab === 'scanner' ? 'Share this camera with the paired dashboard.' : view.detail}</p>
      </div>
      <button className="dashboard-primary" type="button" onClick={onNewObservation}>
        <Plus size={17} />
        {phoneRoom ? 'Capture or upload' : 'New observation'}
      </button>
    </header>
  );
}

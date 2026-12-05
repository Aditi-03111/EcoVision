import React from 'react';
import { AlertTriangle, BadgeCheck, Camera, Clock3 } from 'lucide-react';

const METRICS = [
  { key: 'total', label: 'Total events', icon: Camera, tone: 'sage' },
  { key: 'highThreat', label: 'High threat', icon: AlertTriangle, tone: 'red' },
  { key: 'pending', label: 'Pending review', icon: Clock3, tone: 'amber' },
  { key: 'knownAnimals', label: 'Known-animal sightings', icon: BadgeCheck, tone: 'blue' }
];

export function SummaryStats({ summary }) {
  return (
    <section className="dashboard-stats" aria-label="Observation summary">
      {METRICS.map(({ key, label, icon: Icon, tone }) => (
        <div className={`dashboard-metric ${tone}`} key={key}>
          <span className="dashboard-metric-icon"><Icon size={18} aria-hidden="true" /></span>
          <div><span>{label}</span><strong>{summary[key] ?? 0}</strong></div>
        </div>
      ))}
    </section>
  );
}

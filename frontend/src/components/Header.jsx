import React from 'react';

const FILTER_ITEMS = [
  { id: 'all', label: 'All' },
  { id: 'high', label: 'High Threat' },
  { id: 'pending', label: 'Pending' },
  { id: 'reviewed', label: 'Reviewed' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'rejected', label: 'Rejected' }
];

export function Header({
  filter,
  onFilterChange,
  activeTab = 'events',
  onTabChange,
  candidateCount = 0,
  triageOpenCount = 0
}) {
  const titleMap = {
    events: 'Detection Events',
    triage: 'Ranger Triage Queue',
    heatmap: 'Threat Hot-Spot Map',
    profiles: 'Re-ID Animal Profiles',
    evaluation: 'Model Evaluation & Gold Export'
  };

  return (
    <header className="topbar">
      <div>
        <p className="eyebrow">Endangered Species Intelligence</p>
        <div className="workspace-title-row">
          <h2>{titleMap[activeTab] || 'Detection Events'}</h2>
          {onTabChange && (
            <div className="workspace-tabs" role="tablist" aria-label="Workspace view">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'events'}
                className={activeTab === 'events' ? 'active' : ''}
                onClick={() => onTabChange('events')}
              >
                Events Feed
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'triage'}
                className={activeTab === 'triage' ? 'active' : ''}
                onClick={() => onTabChange('triage')}
              >
                Triage Queue {triageOpenCount > 0 ? `(${triageOpenCount})` : ''}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'heatmap'}
                className={activeTab === 'heatmap' ? 'active' : ''}
                onClick={() => onTabChange('heatmap')}
              >
                Hot-Spot Map
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'profiles'}
                className={activeTab === 'profiles' ? 'active' : ''}
                onClick={() => onTabChange('profiles')}
              >
                Animal Profiles {candidateCount > 0 ? `(${candidateCount})` : ''}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'evaluation'}
                className={activeTab === 'evaluation' ? 'active' : ''}
                onClick={() => onTabChange('evaluation')}
              >
                Evaluation
              </button>
            </div>
          )}
        </div>
      </div>
      {activeTab === 'events' && (
        <div className="filters" role="tablist">
          {FILTER_ITEMS.map((item) => (
            <button
              key={item.id}
              role="tab"
              aria-selected={filter === item.id}
              className={filter === item.id ? 'active' : ''}
              onClick={() => onFilterChange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </header>
  );
}

import React from 'react';
import { Camera, Search } from 'lucide-react';
import { EventCard } from './EventCard.jsx';

const FILTERS = [
  ['all', 'All events'], ['high', 'High threat'], ['pending', 'Pending'], ['reviewed', 'Reviewed'],
  ['confirmed', 'Confirmed'], ['rejected', 'False positives']
];

export function EventList({ events, total, filter, onFilterChange, search, onSearchChange, onStatusUpdate, onDelete, highlightedId }) {
  return (
    <section className="observation-list" aria-label="Observations">
      <div className="observation-toolbar">
        <div><h2>Observations</h2><p>{events.length} of {total} events</p></div>
        <label className="observation-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" value={search} placeholder="Species, camera or ID" aria-label="Search observations" onChange={(event) => onSearchChange(event.target.value)} />
        </label>
      </div>
      <div className="observation-filters" aria-label="Filter observations">
        {FILTERS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => onFilterChange(id)}>{label}</button>
        ))}
      </div>
      {events.length ? (
        <div className="observation-results">
          {events.map((event) => (
            <EventCard key={event._id} event={event} onStatus={onStatusUpdate} onDelete={onDelete} isHighlighted={highlightedId === event._id} />
          ))}
        </div>
      ) : (
        <div className="dashboard-empty">
          <Camera size={28} />
          <h3>{total ? 'No matching observations' : 'No observations yet'}</h3>
          <p>{total ? 'Try a different search or filter.' : 'Start a live scan or add a camera-trap photo or video.'}</p>
        </div>
      )}
    </section>
  );
}

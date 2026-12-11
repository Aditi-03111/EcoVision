import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Clock, Crosshair, MapPin } from 'lucide-react';
import { formatDate } from '../utils/formatters.jsx';
import { corridorWarnings, movementCorridors } from '../utils/movementCorridors.js';

const TIME_BUCKETS = [
  { id: 'all', label: 'All Hours' },
  { id: 'dawn', label: 'Dawn (05–08h)' },
  { id: 'day', label: 'Day (08–17h)' },
  { id: 'dusk', label: 'Dusk (17–20h)' },
  { id: 'night', label: 'Night (20–05h)' }
];

export function getTimeOfDayBucket(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'day';
  const hour = date.getHours();
  if (hour >= 5 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 17) return 'day';
  if (hour >= 17 && hour < 20) return 'dusk';
  return 'night';
}

function createCanvasHeatmapLayer(points) {
  const HeatLayer = L.Layer.extend({
    onAdd(map) {
      this._map = map;
      const canvas = L.DomUtil.create('canvas', 'ecovision-heatmap-canvas');
      canvas.style.position = 'absolute';
      canvas.style.pointerEvents = 'none';
      canvas.style.zIndex = '350';
      this._canvas = canvas;
      map.getPanes().overlayPane.appendChild(canvas);
      map.on('moveend zoomend resize', this._redraw, this);
      this._redraw();
    },
    onRemove(map) {
      map.off('moveend zoomend resize', this._redraw, this);
      if (this._canvas && this._canvas.parentNode) {
        this._canvas.parentNode.removeChild(this._canvas);
      }
      this._map = null;
    },
    setPoints(nextPoints) {
      this._points = nextPoints;
      this._redraw();
    },
    _redraw() {
      if (!this._map || !this._canvas) return;
      const size = this._map.getSize();
      const topLeft = this._map.containerPointToLayerPoint([0, 0]);
      L.DomUtil.setPosition(this._canvas, topLeft);
      this._canvas.width = size.x;
      this._canvas.height = size.y;

      const ctx = this._canvas.getContext('2d');
      ctx.clearRect(0, 0, size.x, size.y);

      for (const pt of this._points || []) {
        const containerPt = this._map.latLngToContainerPoint([pt.lat, pt.lng]);
        const radius = pt.threatLevel === 'high' ? 52 : pt.threatLevel === 'medium' ? 36 : 24;
        const grad = ctx.createRadialGradient(
          containerPt.x,
          containerPt.y,
          2,
          containerPt.x,
          containerPt.y,
          radius
        );
        if (pt.threatLevel === 'high') {
          grad.addColorStop(0, 'rgba(142, 63, 49, 0.72)');
          grad.addColorStop(0.45, 'rgba(181, 102, 70, 0.42)');
          grad.addColorStop(1, 'rgba(142, 63, 49, 0)');
        } else if (pt.threatLevel === 'medium') {
          grad.addColorStop(0, 'rgba(164, 124, 49, 0.55)');
          grad.addColorStop(0.5, 'rgba(164, 124, 49, 0.22)');
          grad.addColorStop(1, 'rgba(164, 124, 49, 0)');
        } else {
          grad.addColorStop(0, 'rgba(85, 95, 67, 0.4)');
          grad.addColorStop(1, 'rgba(85, 95, 67, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(containerPt.x, containerPt.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });

  const layer = new HeatLayer();
  layer._points = points;
  return layer;
}

const MAP_CENTER = [29.534, 78.774];
const DEMO_PROFILE = { identity: 'TGR-DEMO', species: 'Tiger', profileStatus: 'confirmed' };
const DEMO_SIGHTINGS = [
  { _id: 'demo-corridor-start', location: 'Demo North Camera', timestamp: '2026-12-10T18:00:00Z', gps: { lat: 29.540, lng: 78.765 }, animalIdentity: DEMO_PROFILE },
  { _id: 'demo-corridor-end', location: 'Demo Waterhole Camera', timestamp: '2026-12-10T18:14:00Z', gps: { lat: 29.551, lng: 78.788 }, animalIdentity: DEMO_PROFILE },
  { _id: 'demo-corridor-access', location: 'Demo East Trail Camera', timestamp: '2026-12-10T18:09:00Z', gps: { lat: 29.546, lng: 78.775 }, detections: [{ label: 'vehicle' }] }
];
const [DEMO_CORRIDOR] = movementCorridors(DEMO_SIGHTINGS, [DEMO_PROFILE]);
const THREAT_LEVELS = ['low', 'medium', 'high'];
const THREAT_COLORS = { low: '#555f43', medium: '#a47c31', high: '#8e3f31' };
const LOCATION_SOURCES = {
  device_gps: 'Device GPS',
  explicit: 'Entered coordinates',
  sector_registry: 'Assigned camera sector coordinates',
  inferred: 'Estimated coordinates'
};

function formatCoordinates({ lat, lng }) {
  return `${lat.toFixed(6)}°, ${lng.toFixed(6)}°`;
}

function describeCoordinates({ source, accuracy }) {
  const description = LOCATION_SOURCES[source] ?? 'Saved coordinates';
  return Number.isFinite(accuracy) ? `${description} · about ±${accuracy} m` : description;
}

function createCoordinateGrid() {
  const grid = L.gridLayer({ zIndex: 0, className: 'hotspot-coordinate-grid' });
  grid.createTile = (coords) => {
    const tile = document.createElement('div');
    tile.className = 'hotspot-coordinate-tile';
    const size = grid.getTileSize();
    const { lat, lng } = L.CRS.EPSG3857.pointToLatLng(L.point(coords.x * size.x, coords.y * size.y), coords.z);
    const label = document.createElement('span');
    label.textContent = `${lat.toFixed(3)}°, ${lng.toFixed(3)}°`;
    tile.appendChild(label);
    return tile;
  };
  return grid;
}

function hasCoordinates({ gps }) {
  return Number.isFinite(gps?.lat) && Math.abs(gps.lat) <= 90 &&
    Number.isFinite(gps?.lng) && Math.abs(gps.lng) <= 180;
}

function groupCameraLocations(events) {
  const sites = new Map();
  for (const event of events) {
    const { lat, lng, source, sector, accuracy } = event.gps;
    const point = L.latLng(lat, lng);
    const exact = sites.get(`${lat},${lng}`);
    const nearby = source === 'device_gps' && [...sites.values()].find((site) =>
      site.source === 'device_gps' && point.distanceTo([site.lat, site.lng]) <= 25);
    const site = exact || nearby || {
      id: `${lat},${lng}`, lat, lng, source, accuracy, name: sector || event.location || 'Camera location',
      threatLevel: 'low', events: []
    };
    site.events.push(event);
    if (THREAT_LEVELS.indexOf(event.threatLevel) > THREAT_LEVELS.indexOf(site.threatLevel)) {
      site.threatLevel = event.threatLevel;
    }
    sites.set(site.id, site);
  }
  return [...sites.values()];
}

function fitLocations(map, sites) {
  if (sites.length) map.fitBounds(sites.map(({ lat, lng }) => [lat, lng]), { padding: [34, 34], maxZoom: 13, animate: false });
}

function eventLabel(event) {
  const species = (event.detections ?? []).map(({ label, species }) => label === 'human' ? 'Person' : species || label);
  return [...new Set(species)].join(' + ') || 'Activity';
}

export function HotspotMapPanel({ events, animals = [], onInspectEvent }) {
  const mapContainerRef = useRef(null);
  const layersRef = useRef(null);
  const fittedSites = useRef('');
  const [timeFilter, setTimeFilter] = useState('all');
  const [highThreatOnly, setHighThreatOnly] = useState(false);
  const [selectedSiteId, setSelectedSiteId] = useState(null);
  const [basemapStatus, setBasemapStatus] = useState('loading');
  const [corridorId, setCorridorId] = useState('');
  const corridors = useMemo(() => movementCorridors(events ?? [], animals), [events, animals]);
  const demoCorridor = corridorId === DEMO_PROFILE.identity;
  const corridor = demoCorridor ? DEMO_CORRIDOR : corridors.find(({ id }) => id === corridorId);
  const warnings = useMemo(() => corridorWarnings(corridor, demoCorridor ? DEMO_SIGHTINGS : events ?? []), [corridor, demoCorridor, events]);

  const allMappedEvents = useMemo(() =>
    (events ?? []).filter((event) => event.detections?.length && hasCoordinates(event)), [events]);

  const mappedEvents = useMemo(() => allMappedEvents.filter((event) => (
    (!highThreatOnly || event.threatLevel === 'high') &&
    (timeFilter === 'all' || getTimeOfDayBucket(event.timestamp) === timeFilter)
  )), [allMappedEvents, highThreatOnly, timeFilter]);
  const sites = useMemo(() => groupCameraLocations(mappedEvents), [mappedEvents]);
  const selectedSite = sites.find(({ id }) => id === selectedSiteId) ?? sites[0];

  useEffect(() => {
    const map = L.map(mapContainerRef.current, { center: MAP_CENTER, zoom: 12, scrollWheelZoom: false });
    const grid = createCoordinateGrid().addTo(map);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      maxZoom: 19,
      zIndex: 1
    });
    let hasTiles = false;
    const waiting = setTimeout(() => {
      if (!hasTiles) setBasemapStatus('grid');
    }, 3500);
    tiles.on('loading', () => { hasTiles = false; });
    tiles.on('tileload', () => {
      hasTiles = true;
      setBasemapStatus('online');
    });
    tiles.on('load', () => setBasemapStatus(hasTiles ? 'online' : 'grid'));
    tiles.addTo(map);

    const heat = createCanvasHeatmapLayer([]).addTo(map);
    const trails = L.layerGroup().addTo(map);
    const markers = L.layerGroup().addTo(map);
    layersRef.current = { map, heat, trails, markers };
    fittedSites.current = '';

    const resize = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    resize.observe(mapContainerRef.current);
    return () => {
      clearTimeout(waiting);
      resize.disconnect();
      tiles.off();
      grid.remove();
      map.remove();
      layersRef.current = null;
    };
  }, []);

  useEffect(() => {
    const { map, heat, markers } = layersRef.current;
    markers.clearLayers();
    heat.setPoints(sites);

    for (const site of sites) {
      const { lat, lng, threatLevel, events: siteEvents } = site;
      const marker = L.circleMarker([lat, lng], {
        radius: Math.min(14, 7 + Math.sqrt(siteEvents.length - 1)),
        color: '#ffffff',
        weight: 2,
        fillColor: THREAT_COLORS[threatLevel],
        fillOpacity: 0.94
      });
      const label = document.createElement('span');
      label.textContent = `${site.name} · ${siteEvents.length} ${siteEvents.length === 1 ? 'observation' : 'observations'}`;
      marker.bindTooltip(label, { direction: 'top' });
      const popup = document.createElement('div');
      popup.className = 'hotspot-marker-popup';
      const summary = document.createElement('strong');
      summary.textContent = label.textContent;
      const coordinates = document.createElement('span');
      coordinates.textContent = formatCoordinates(site);
      const description = document.createElement('small');
      description.textContent = describeCoordinates(site);
      const inspect = document.createElement('button');
      inspect.type = 'button';
      inspect.textContent = 'View latest observation';
      inspect.onclick = () => onInspectEvent?.(siteEvents[0]._id);
      popup.append(summary, coordinates, description, inspect);
      marker.bindPopup(popup);
      marker.on('click', () => {
        selectSite(site);
        marker.openPopup();
      });
      marker.on('dblclick', () => onInspectEvent?.(siteEvents[0]._id));
      marker.addTo(markers);
    }

    const boundsKey = sites.map(({ id }) => id).sort().join('|');
    if (boundsKey !== fittedSites.current) {
      fittedSites.current = boundsKey;
      if (!corridorId) fitLocations(map, sites);
    }
  }, [sites, onInspectEvent, corridorId]);

  useEffect(() => {
    const { trails } = layersRef.current;
    trails.clearLayers();
    if (!corridor) return;
    for (const segment of corridor.segments) {
      L.polyline(segment.map(({ gps }) => [gps.lat, gps.lng]), {
        color: '#244d66', weight: 5, dashArray: '8 7', interactive: false
      }).addTo(trails);
    }
    for (const point of corridor.points) {
      const label = document.createElement('span');
      label.textContent = `${point.location} · ${formatDate(point.timestamp)}`;
      const marker = L.circleMarker([point.gps.lat, point.gps.lng], {
        radius: 7, color: '#fcfaf5', fillColor: '#244d66', fillOpacity: 1, weight: 2
      }).bindTooltip(label).addTo(trails);
      if (!demoCorridor) marker.on('click', () => onInspectEvent?.(point._id));
    }
    for (const { event, priority } of warnings) {
      L.circleMarker([event.gps.lat, event.gps.lng], {
        radius: 13, color: priority ? '#9d3f35' : '#957030', weight: 3, fill: false, interactive: false
      }).addTo(trails);
    }
  }, [corridor, demoCorridor, onInspectEvent, warnings]);

  function selectSite(site) {
    setSelectedSiteId(site.id);
    const map = layersRef.current?.map;
    if (!map) return;
    map.closePopup();
    map.setView([site.lat, site.lng], Math.max(map.getZoom(), 17), { animate: false });
  }

  return (
    <section className="hotspot-panel">
      <div className="hotspot-toolbar">
        <div className="hotspot-title">
          <MapPin size={16} />
          <strong>Observation map</strong>
          <span className="hotspot-count">{mappedEvents.length} {mappedEvents.length === 1 ? 'observation' : 'observations'} · {sites.length} {sites.length === 1 ? 'location' : 'locations'}</span>
        </div>
        <div className="hotspot-filters">
          <label className="triage-checkbox">
            <input type="checkbox" checked={highThreatOnly} onChange={(event) => setHighThreatOnly(event.target.checked)} />
            High threat only
          </label>
          <div className="time-filter-pills" role="group" aria-label="Time of day filter">
            <Clock size={13} />
            {TIME_BUCKETS.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={timeFilter === id} className={`triage-chip ${timeFilter === id ? 'active' : ''}`} onClick={() => setTimeFilter(id)}>{label}</button>
            ))}
          </div>
        </div>
      </div>

      <section className="corridor-panel" aria-label="Animal movement corridors">
        <header>
          <label>Movement corridor
            <select value={corridor?.id || ''} onChange={(event) => {
              const id = event.target.value;
              setCorridorId(id);
              const { map } = layersRef.current;
              map.closePopup();
              const route = id === DEMO_PROFILE.identity ? DEMO_CORRIDOR : corridors.find(item => item.id === id);
              fitLocations(map, route ? route.points.map(point => point.gps) : sites);
            }}>
              <option value="">{corridors.length ? 'Select a confirmed virtual ID' : 'No confirmed routes yet'}</option>
              {corridors.map(({ id, species }) => <option key={id} value={id}>{id} · {species}</option>)}
              <option value={DEMO_PROFILE.identity}>TGR-DEMO · Simulated exercise</option>
            </select>
          </label>
          <p>{demoCorridor ? 'Simulated sightings and access warning for the demo.' : corridors.length ? 'Dashed lines connect recorded camera sightings. Marker filters apply to observation dots.' : 'A route needs sightings linked to one confirmed virtual ID at different camera locations within 24 hours.'}</p>
        </header>
        {corridor && <div className="corridor-details">
          <div>
            <h3>Sighting timeline</h3>
            <ol>{corridor.points.map(point => <li key={point._id}>
              {demoCorridor ? <span>{point.location} · {formatDate(point.timestamp)}</span> : <button type="button" className="dashboard-secondary" onClick={() => onInspectEvent?.(point._id)}>{point.location} · {formatDate(point.timestamp)}</button>}
            </li>)}</ol>
          </div>
          <div>
            <h3>Corridor proximity warnings</h3>
            <p>Person or vehicle sightings within 1.5 km of the drawn line and 30 min of either recorded sighting.</p>
            {warnings.length ? <ul>{warnings.map(({ event, access, meters, minutes, priority }) => <li key={event._id}>
              <strong>{priority ? 'Priority review' : 'Review'}</strong> · {access.label === 'human' ? 'Person' : 'Vehicle'} at {event.location} · {Math.round(meters)} m · {minutes} min apart
              {!demoCorridor && <button type="button" className="dashboard-secondary" onClick={() => onInspectEvent?.(event._id)}>Open sighting</button>}
            </li>)}</ul> : <p>No matching sightings along this corridor.</p>}
          </div>
        </div>}
      </section>

      <div className={`hotspot-map-layout${selectedSite ? ' has-sites' : ''}`}>
        <div className="leaflet-map-frame">
          <div ref={mapContainerRef} className="leaflet-map-canvas" aria-label="Map of camera locations" />
          {!sites.length && !corridor && (
            <div className="hotspot-empty">
              <strong>{allMappedEvents.length ? 'No observations match these filters' : 'No detections with a location yet'}</strong>
              {allMappedEvents.length > 0
                ? <button className="dashboard-secondary" type="button" onClick={() => { setHighThreatOnly(false); setTimeFilter('all'); }}>Show all observations</button>
                : <p>Add an observation with a camera location or GPS coordinates.</p>}
            </div>
          )}
          {basemapStatus === 'grid' && (
            <span className="hotspot-basemap-status" role="status">Street map unavailable · Coordinate grid</span>
          )}
        </div>

        {selectedSite && (
          <aside className="hotspot-sites" aria-label="Mapped camera locations">
            <div className="hotspot-site-heading">
              <h3>Camera locations</h3>
              <button className="dashboard-secondary" type="button" onClick={() => {
                const { map } = layersRef.current;
                map.closePopup();
                fitLocations(map, sites);
              }}>Fit all</button>
            </div>
            <div className="hotspot-site-list">
              {sites.map((site) => (
                <button key={site.id} type="button" aria-pressed={site.id === selectedSite.id} onClick={() => selectSite(site)}>
                  <span className={`hotspot-site-dot ${site.threatLevel}`} />
                  <span>{site.name}{site.source === 'device_gps' && <small>{site.lat.toFixed(4)}°, {site.lng.toFixed(4)}°</small>}</span>
                  <strong aria-label={`${site.events.length} observations`}>{site.events.length}</strong>
                </button>
              ))}
            </div>
            <p className="hotspot-coordinates"><Crosshair size={14} /> {formatCoordinates(selectedSite)}
              <small>{describeCoordinates(selectedSite)}</small>
            </p>
            <ul className="hotspot-site-events" aria-label={`Observations at ${selectedSite.name}`}>
              {selectedSite.events.map((event) => (
                <li key={event._id}>
                  <button type="button" onClick={() => onInspectEvent?.(event._id)}>
                    <span><strong>{eventLabel(event)}</strong><small>{Number.isFinite(Date.parse(event.timestamp)) ? formatDate(event.timestamp) : 'Unknown time'}</small></span>
                    <span className={`dashboard-threat ${event.threatLevel}`}>{event.threatLevel}</span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>

      <div className="hotspot-legend">
        <span><i className="dot high" /> High threat</span>
        <span><i className="dot medium" /> Medium threat</span>
        <span><i className="dot low" /> Low threat</span>
        <span className="legend-tip"><MapPin size={12} /> Select a marker to zoom in and see its coordinates.</span>
      </div>
    </section>
  );
}

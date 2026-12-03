import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Flame, Clock, MapPin } from 'lucide-react';
import { formatDate } from '../utils/formatters.jsx';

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
          grad.addColorStop(0, 'rgba(239, 68, 68, 0.72)');
          grad.addColorStop(0.45, 'rgba(249, 115, 22, 0.42)');
          grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
        } else if (pt.threatLevel === 'medium') {
          grad.addColorStop(0, 'rgba(245, 158, 11, 0.55)');
          grad.addColorStop(0.5, 'rgba(245, 158, 11, 0.22)');
          grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
        } else {
          grad.addColorStop(0, 'rgba(16, 185, 129, 0.4)');
          grad.addColorStop(1, 'rgba(16, 185, 129, 0)');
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

export function HotspotMapPanel({ events, onInspectEvent }) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markersLayerRef = useRef(null);
  const heatLayerRef = useRef(null);

  const [timeFilter, setTimeFilter] = useState('all');
  const [highThreatOnly, setHighThreatOnly] = useState(true);

  const geoEvents = useMemo(() => {
    return (events || []).filter((ev) => {
      if (!ev.gps || typeof ev.gps.lat !== 'number' || typeof ev.gps.lng !== 'number') return false;
      if (highThreatOnly && ev.threatLevel !== 'high') return false;
      if (timeFilter !== 'all' && getTimeOfDayBucket(ev.timestamp) !== timeFilter) return false;
      return true;
    });
  }, [events, highThreatOnly, timeFilter]);

  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [29.534, 78.774],
      zoom: 12,
      zoomControl: true
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      maxZoom: 19
    }).addTo(map);

    const markersGroup = L.layerGroup().addTo(map);
    const heatLayer = createCanvasHeatmapLayer([]);
    heatLayer.addTo(map);

    mapInstanceRef.current = map;
    markersLayerRef.current = markersGroup;
    heatLayerRef.current = heatLayer;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
      heatLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersGroup = markersLayerRef.current;
    const heatLayer = heatLayerRef.current;
    if (!map || !markersGroup || !heatLayer) return;

    markersGroup.clearLayers();
    const heatPoints = geoEvents.map((ev) => ({
      lat: ev.gps.lat,
      lng: ev.gps.lng,
      threatLevel: ev.threatLevel
    }));
    heatLayer.setPoints(heatPoints);

    const bounds = [];
    for (const ev of geoEvents) {
      const color = ev.threatLevel === 'high' ? '#ef4444' : ev.threatLevel === 'medium' ? '#f59e0b' : '#10b981';
      const marker = L.circleMarker([ev.gps.lat, ev.gps.lng], {
        radius: ev.threatLevel === 'high' ? 8 : 6,
        color: '#ffffff',
        weight: 1.5,
        fillColor: color,
        fillOpacity: 0.92
      });

      const species = ev.animalIdentity?.species || ev.detections?.[0]?.species || 'Activity';
      marker.bindPopup(
        `<div style="min-width:170px;color:#0f172a">
          <strong>${ev.threatLevel.toUpperCase()} THREAT</strong><br/>
          <span>${species} @ ${ev.location}</span><br/>
          <small>${formatDate(ev.timestamp)}</small><br/>
          <small>GPS: ${ev.gps.lat.toFixed(4)}, ${ev.gps.lng.toFixed(4)}</small>
        </div>`
      );
      marker.on('dblclick', () => onInspectEvent && onInspectEvent(ev._id));
      marker.addTo(markersGroup);
      bounds.push([ev.gps.lat, ev.gps.lng]);
    }

    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 13 });
    }
  }, [geoEvents, onInspectEvent]);

  return (
    <section className="hotspot-panel">
      <div className="hotspot-toolbar">
        <div className="hotspot-title">
          <Flame size={16} className="text-rose-400" />
          <strong>Poaching Hot-Spot Heatmap</strong>
          <span className="hotspot-count">{geoEvents.length} mapped event(s)</span>
        </div>

        <div className="hotspot-filters">
          <label className="triage-checkbox">
            <input
              type="checkbox"
              checked={highThreatOnly}
              onChange={(e) => setHighThreatOnly(e.target.checked)}
            />
            High Threat Only
          </label>
          <div className="time-filter-pills" role="group" aria-label="Time of day filter">
            <Clock size={13} className="text-neutral-400" />
            {TIME_BUCKETS.map((bucket) => (
              <button
                key={bucket.id}
                type="button"
                className={`triage-chip ${timeFilter === bucket.id ? 'active' : ''}`}
                onClick={() => setTimeFilter(bucket.id)}
              >
                {bucket.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="leaflet-map-frame">
        <div ref={mapContainerRef} className="leaflet-map-canvas" />
      </div>

      <div className="hotspot-legend">
        <span><i className="dot high" /> High Threat Hot-Spot</span>
        <span><i className="dot medium" /> Medium Threat</span>
        <span><i className="dot low" /> Wildlife Sighting</span>
        <span className="legend-tip"><MapPin size={12} /> Click marker for details · Double-click to inspect event</span>
      </div>
    </section>
  );
}

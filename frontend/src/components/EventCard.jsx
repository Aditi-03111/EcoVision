import React, { useState } from 'react';
import { Camera, Check, ChevronDown, Clock3, Film, ImageOff, MapPin, Play, Trash2, X } from 'lucide-react';
import { formatDate, iconFor } from '../utils/formatters.jsx';

const percent = (value) => Number.isFinite(value) ? `${Math.round(value * 100)}%` : '—';
const readable = (value) => value?.replaceAll('_', ' ');
const detectionName = ({ label, species }) => label === 'human' ? 'Person' : species || label;

export function EventCard({ event, onStatus, onDelete, isHighlighted }) {
  const [playing, setPlaying] = useState(false);
  const [missingImage, setMissingImage] = useState(false);
  const detections = event.detections ?? [];
  const identity = event.animalIdentity;
  const metadata = event.inferenceMetadata;
  const mode = metadata?.inferenceMode || 'model';
  const verifiedSample = mode === 'sample_annotation';
  const modeLabel = verifiedSample ? 'Verified sample' : mode === 'fallback' && !detections.length ? 'Detector unavailable' : readable(mode);
  const isSeeded = event._id.startsWith('seed-event-');
  const isVideo = event.mediaType === 'video' || Boolean(event.videoPath);
  const videoTimestamp = detections.find(({ videoTimestamp: offset }) => Number.isFinite(offset))?.videoTimestamp;
  const detailedDetections = detections.filter(({ reid, videoTimestamp: offset }) => reid?.identity || Number.isFinite(offset));
  const title = identity?.species || (detections.length ? detectionName(detections[0]) : 'No detections');
  const gps = event.gps;
  const coordinates = Number.isFinite(gps?.lat) && Number.isFinite(gps?.lng)
    ? `${gps.lat.toFixed(6)}, ${gps.lng.toFixed(6)}`
    : null;

  return (
    <article id={`event-${event._id}`} className={`observation-card ${isHighlighted ? 'is-highlighted' : ''}`}>
      <div className="evidence-preview">
        {playing ? (
          <>
            <video src={event.videoPath} controls autoPlay playsInline onLoadedMetadata={(load) => {
              if (Number.isFinite(videoTimestamp)) load.currentTarget.currentTime = videoTimestamp;
            }} />
            <button type="button" className="evidence-action" onClick={() => setPlaying(false)}>Show keyframe</button>
          </>
        ) : (
          <>
            {event.imagePath && !missingImage ? (
              <div className="evidence-frame">
                <img src={event.imagePath} alt={`Observation at ${event.location}`} loading="lazy" onError={() => setMissingImage(true)} />
                {detections.filter(({ bbox }) => bbox).map((detection) => (
                  <div key={detection.id} className={`bbox ${detection.label}`} style={{
                    left: `${detection.bbox.x}%`, top: `${detection.bbox.y}%`,
                    width: `${detection.bbox.width}%`, height: `${detection.bbox.height}%`
                  }}>
                    <span className="bbox-label">{detectionName(detection)}{Number.isFinite(detection.confidence) && ` ${percent(detection.confidence)}`}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="evidence-empty"><ImageOff size={24} />Preview unavailable</div>
            )}
            <span className="evidence-type">
              {isVideo ? <Film size={13} /> : <Camera size={13} />}
              {event.originalName === 'live-frame.jpg' ? 'Live scan' : isVideo ? 'Video keyframe' : 'Photo'}
            </span>
            {event.videoPath && (
              <button type="button" className="evidence-action" onClick={() => setPlaying(true)}><Play size={14} /> Play clip</button>
            )}
          </>
        )}
      </div>

      <div className="observation-card-body">
        <div className="observation-card-heading">
          <div>
            <h3>{title}</h3>
            <p><MapPin size={14} />{event.location}</p>
          </div>
          <span className={`dashboard-threat ${event.threatLevel}`}>{event.threatLevel} threat</span>
        </div>
        <div className="observation-time">
          <span><Clock3 size={14} />{formatDate(event.timestamp)}</span>
          {Number.isFinite(videoTimestamp) && <span><Film size={14} />At {videoTimestamp.toFixed(1)}s</span>}
        </div>

        <div className="observation-detections" aria-label="Detected objects">
          {detections.map((detection) => (
            <span key={detection.id} className={`object-chip ${detection.label}`}>
              {iconFor(detection.label)} {detectionName(detection)}
              {Number.isFinite(detection.confidence) && <strong>{percent(detection.confidence)}</strong>}
            </span>
          ))}
        </div>
        {identity && (
          <p className="observation-identity">
            <strong>Virtual ID {identity.identity}</strong>
            {Number.isFinite(identity.similarity) && <span>{percent(identity.similarity)} identity match</span>}
            <span>{identity.profileStatus === 'candidate' || identity.status === 'uncertain' ? 'Candidate' : readable(identity.status)}</span>
          </p>
        )}
        {(isSeeded || mode !== 'model') && (
          <p className="observation-mode">{isSeeded ? 'Seeded example' : modeLabel}</p>
        )}

        <div className="observation-review">
          <details className="observation-details">
            <summary>Output details <ChevronDown size={14} /></summary>
            <dl>
              <dt>Source file</dt><dd>{event.originalName || '—'}</dd>
              <dt>Detector</dt><dd>{metadata?.modelVersion || '—'}</dd>
              <dt>Inference</dt><dd>{isSeeded ? 'Seeded example' : modeLabel}</dd>
              {detections.some(({ reid }) => reid?.embeddingModel === 'Exact media match') && <><dt>Identity method</dt><dd>Same-file matching and ranger review</dd></>}
              {Number.isFinite(metadata?.confidenceThreshold) && <><dt>Threshold</dt><dd>{percent(metadata.confidenceThreshold)}</dd></>}
              {Number.isFinite(metadata?.processingTimeMs) && <><dt>Inference time</dt><dd>{Math.round(metadata.processingTimeMs)} ms{metadata.device && ` · ${metadata.device}`}</dd></>}
              {event.preprocessing?.method && <><dt>Preprocessing</dt><dd>{event.preprocessing.method}</dd></>}
              {Number.isFinite(event.preprocessing?.contrastScore) && <><dt>Contrast score</dt><dd>{percent(event.preprocessing.contrastScore)}</dd></>}
              {coordinates && <><dt>Coordinates</dt><dd>{coordinates}{gps.source && ` · ${gps.source === 'device_gps' ? 'Device GPS' : readable(gps.source)}`}{Number.isFinite(gps.accuracy) && ` · about ±${gps.accuracy} m`}</dd></>}
              {gps === null && <><dt>Coordinates</dt><dd>Location unavailable</dd></>}
              {detailedDetections.length > 0 && <>
                <dt>Objects</dt>
                <dd><ul>{detailedDetections.map((detection) => (
                  <li key={detection.id}>
                    {detectionName(detection)}
                    {Number.isFinite(detection.videoTimestamp) && ` · at ${detection.videoTimestamp.toFixed(1)}s`}
                    {detection.reid?.identity && ` · ${detection.reid.identity}`}
                    {Number.isFinite(detection.reid?.similarity) && ` · ${percent(detection.reid.similarity)} identity match`}
                  </li>
                ))}</ul></dd>
              </>}
              {event.notes?.length > 0 && <><dt>Notes</dt><dd>{event.notes.join(' · ')}</dd></>}
            </dl>
          </details>
          <div className="observation-review-actions">
            <select value={event.reviewStatus} aria-label="Update review status" onChange={(change) => onStatus(event._id, change.target.value)}>
              <option value="pending">Pending review</option>
              <option value="reviewed">Reviewed</option>
              <option value="confirmed">Confirmed</option>
              <option value="rejected">False positive</option>
            </select>
            <button className="dashboard-icon" type="button" aria-label="Confirm observation" title="Confirm observation" onClick={() => onStatus(event._id, 'confirmed')}><Check size={16} /></button>
            <button className="dashboard-icon" type="button" aria-label="Reject false positive" title="Reject false positive" onClick={() => onStatus(event._id, 'rejected')}><X size={16} /></button>
            {onDelete && <button className="dashboard-icon destructive" type="button" aria-label="Delete event" title="Delete event" onClick={() => onDelete(event._id)}><Trash2 size={16} /></button>}
          </div>
        </div>
      </div>
    </article>
  );
}

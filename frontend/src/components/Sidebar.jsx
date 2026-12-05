import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Camera, Clapperboard, PawPrint, Upload, X } from 'lucide-react';
import { WORKSPACE_VIEWS } from './Header.jsx';

const SAMPLES = [
  { name: 'Tiger clip', file: 'siberian_tiger_clip.mp4', location: 'North Ridge Trail 01' },
  { name: 'Bear clip', file: 'black_bear_trail_camera.mp4', location: 'South Trail' }
];

export function Sidebar({ activeTab, onTabChange, onBackToLanding, candidateCount, triageOpenCount, phoneRoom }) {
  const counts = { triage: triageOpenCount, profiles: candidateCount };
  const views = phoneRoom ? WORKSPACE_VIEWS.filter(({ id }) => id === 'scanner' || id === 'events') : WORKSPACE_VIEWS;
  return (
    <aside className="dashboard-sidebar">
      <button className="dashboard-brand" type="button" onClick={onBackToLanding} aria-label="EcoVision home">
        <span className="dashboard-brand-mark"><PawPrint size={21} /></span>
        <span><strong>EcoVision</strong><small>Wildlife monitoring</small></span>
      </button>
        <nav className="dashboard-nav" aria-label="Dashboard">
          {views.map(({ id, label, icon: Icon }) => (
            <button
              type="button" key={id} onClick={() => onTabChange(id)}
              aria-current={activeTab === id ? 'page' : undefined}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{label}</span>
              {counts[id] > 0 && <small aria-label={`${counts[id]} pending`}>{counts[id]}</small>}
            </button>
          ))}
        </nav>
      {!phoneRoom && (
        <button type="button" onClick={onBackToLanding} className="dashboard-home">
          <ArrowLeft size={16} /> Back to home
        </button>
      )}
    </aside>
  );
}

export function ObservationDialog({ open, onClose, form, setForm, file, setFile, busy, onUpload }) {
  const dialog = useRef(null);
  const [sampleError, setSampleError] = useState('');
  const [loadingSample, setLoadingSample] = useState(false);
  const isVideoFile = file && (file.type.startsWith('video/') || /\.(mp4|mov|avi|webm|mkv|m4v)$/i.test(file.name));

  useEffect(() => {
    const element = dialog.current;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  function updateField(event) {
    const { name, value } = event.target;
    setForm((previous) => ({ ...previous, [name]: value }));
  }

  function chooseFile(event) {
    const selected = event.target.files[0];
    if (selected) {
      setFile(selected);
      setSampleError('');
    }
    event.target.value = '';
  }

  async function loadSample({ file: filename, location }) {
    setSampleError('');
    setLoadingSample(true);
    try {
      const response = await fetch(`/sample_videos/${filename}`);
      if (!response.ok) throw new Error('Sample media is unavailable.');
      const blob = await response.blob();
      setFile(new File([blob], filename, { type: blob.type || 'video/mp4' }));
      setForm((previous) => ({ ...previous, location, lat: '', lng: '' }));
    } catch {
      setSampleError('Could not load this sample. Choose a file or try again.');
    } finally {
      setLoadingSample(false);
    }
  }

  return (
    <dialog ref={dialog} className="observation-dialog" aria-labelledby="observation-title" onClose={onClose}>
      <form className="observation-form" onSubmit={onUpload}>
        <div className="observation-heading">
          <div>
            <h2 id="observation-title">New observation</h2>
            <p>Capture a photo or upload camera-trap media for analysis.</p>
          </div>
          <button className="dashboard-icon" type="button" aria-label="Close observation" onClick={onClose}><X size={20} /></button>
        </div>

        <div className="observation-pickers">
          <label className="observation-picker">
            <Upload size={21} />
            <strong>Choose file</strong>
            <small>Photo or video</small>
            <input type="file" accept="image/*,video/*,.mp4,.mov,.avi,.webm" onChange={chooseFile} />
          </label>
          <label className="observation-picker">
            <Camera size={21} />
            <strong>Take photo</strong>
            <small>Phone camera</small>
            <input type="file" accept="image/*" capture="environment" onChange={chooseFile} />
          </label>
        </div>

        {file && (
          <div className="observation-file">
            {isVideoFile ? <Clapperboard size={17} /> : <Camera size={17} />}
            <span><strong>{file.name}</strong><small>{(file.size / (1024 * 1024)).toFixed(1)} MB</small></span>
            <button className="dashboard-icon" aria-label="Remove selected file" type="button" onClick={() => setFile(null)}><X size={16} /></button>
          </div>
        )}
        <div className="observation-samples">
          <span>Demo clips</span>
          {SAMPLES.map((sample) => (
            <button type="button" key={sample.file} onClick={() => loadSample(sample)} disabled={busy || loadingSample}>{sample.name}</button>
          ))}
        </div>
        {sampleError && <p role="alert" className="observation-error">{sampleError}</p>}

        <div className="observation-fields">
          <label>Camera location<input autoComplete="off" name="location" value={form.location} onChange={updateField} placeholder="East Gate Camera 02" /></label>
          <label>Observation time<input type="datetime-local" name="timestamp" value={form.timestamp} onChange={updateField} /></label>
          <div className="observation-coordinates">
            <label>Latitude <small>optional</small><input type="number" step="any" name="lat" value={form.lat} onChange={updateField} placeholder="29.5412" /></label>
            <label>Longitude <small>optional</small><input type="number" step="any" name="lng" value={form.lng} onChange={updateField} placeholder="78.7985" /></label>
          </div>
        </div>
        <div className="observation-footer">
          <button type="button" className="dashboard-secondary" onClick={onClose}>{file ? 'Close' : 'Done'}</button>
          <button type="submit" className="dashboard-primary" disabled={!file || busy || loadingSample}>
            {busy ? 'Analyzing…' : isVideoFile ? 'Analyze video' : 'Analyze image'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

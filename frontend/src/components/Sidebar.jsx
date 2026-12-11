import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Camera, Clapperboard, Crosshair, PawPrint, Upload, X } from 'lucide-react';
import { WORKSPACE_VIEWS } from './Header.jsx';
import { coordinatesFromPosition, getDeviceGeolocation, positionOptions } from '../utils/geolocation.js';

const SAMPLES = [
  { name: 'Tiger photo', path: '/sample_images/tiger_portrait.jpg', location: 'North Ridge Trail 01' },
  { name: 'Tiger clip', path: '/sample_videos/siberian_tiger_clip.mp4', location: 'North Ridge Trail 01' },
  { name: 'Bear clip', path: '/sample_videos/black_bear_trail_camera.mp4', location: 'South Trail' },
  { name: 'Leopard', path: '/sample_images/leopard_on_log.jpg', location: 'North Ridge Trail 01' },
  { name: 'Lions', path: '/sample_images/lion_and_cub.jpg', location: 'South Trail' },
  { name: 'Rhino', path: '/sample_images/greater_one_horned_rhino.jpg', location: 'Rhino demo' },
  { name: 'Elephant', path: '/sample_images/elephant_on_savannah.jpg', location: 'North Waterhole 04' },
  { name: 'Zebra', path: '/sample_videos/zebra_on_savannah.jpg', location: 'South Trail' },
  { name: 'People', path: '/sample_images/hikers_on_trail.jpg', location: 'East Gate Camera 02' },
  { name: 'Vehicle', path: '/sample_images/car_on_dirt_road.jpg', location: 'Perimeter Road Track 05' },
  { name: 'Clouds', path: '/sample_videos/orange_clouds.jpg', location: 'Demo camera' }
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
  const locationRequest = useRef(0);
  const [sampleError, setSampleError] = useState('');
  const [loadingSample, setLoadingSample] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const isVideoFile = file && (file.type.startsWith('video/') || /\.(mp4|mov|avi|webm|mkv|m4v)$/i.test(file.name));

  useEffect(() => {
    const element = dialog.current;
    if (open && !element.open) element.showModal();
    if (!open) {
      locationRequest.current += 1;
      setLocating(false);
      setLocationError('');
      if (element.open) element.close();
    }
  }, [open]);

  function updateField(event) {
    const { name, value } = event.target;
    const editingCoordinates = name === 'lat' || name === 'lng';
    if (editingCoordinates) {
      locationRequest.current += 1;
      setLocating(false);
      setLocationError('');
    }
    setForm((previous) => ({
      ...previous,
      [name]: value,
      ...(editingCoordinates && { gpsSource: undefined, gpsAccuracy: undefined })
    }));
  }

  function useCurrentLocation() {
    const geolocation = getDeviceGeolocation();
    if (!geolocation) {
      setLocationError('Open EcoVision over HTTPS to use location, or enter coordinates below.');
      return;
    }
    const request = ++locationRequest.current;
    setLocating(true);
    setLocationError('');
    geolocation.getCurrentPosition((position) => {
      if (locationRequest.current !== request) return;
      const { lat, lng, accuracy } = coordinatesFromPosition(position);
      setForm((previous) => ({
        ...previous,
        location: 'Current location',
        lat: lat.toFixed(6),
        lng: lng.toFixed(6),
        gpsSource: 'device_gps',
        gpsAccuracy: accuracy
      }));
      setLocating(false);
    }, (error) => {
      if (locationRequest.current !== request) return;
      setLocating(false);
      setLocationError(error.code === 1
        ? 'Location permission denied. You can enter coordinates below.'
        : 'Could not get your location. Try again or enter coordinates below.');
    }, positionOptions);
  }

  function chooseFile(event) {
    const selected = event.target.files[0];
    if (selected) {
      setFile(selected);
      setSampleError('');
    }
    event.target.value = '';
  }

  async function loadSample({ path, location }) {
    setSampleError('');
    setLoadingSample(true);
    locationRequest.current += 1;
    setLocating(false);
    setLocationError('');
    try {
      const response = await fetch(path);
      if (!response.ok) throw new Error('Sample media is unavailable.');
      const blob = await response.blob();
      setFile(new File([blob], path.split('/').at(-1), { type: blob.type }));
      setForm((previous) => ({ ...previous, location, lat: '', lng: '', gpsSource: undefined, gpsAccuracy: undefined }));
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
            <strong>Upload photo</strong>
            <small>From device</small>
            <input type="file" accept="image/*" onChange={chooseFile} />
          </label>
          <label className="observation-picker">
            <Camera size={21} />
            <strong>Take photo</strong>
            <small>Phone camera</small>
            <input type="file" accept="image/*" capture="environment" onChange={chooseFile} />
          </label>
          <label className="observation-picker">
            <Clapperboard size={21} />
            <strong>Insert video</strong>
            <small>From device</small>
            <input type="file" accept="video/*,.mp4,.mov,.avi,.webm" onChange={chooseFile} />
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
          <span>Demo samples</span>
          {SAMPLES.map((sample) => (
            <button type="button" key={sample.path} onClick={() => loadSample(sample)} disabled={busy || loadingSample}>{sample.name}</button>
          ))}
        </div>
        {sampleError && <p role="alert" className="observation-error">{sampleError}</p>}
        {file && (
          <label className="triage-checkbox">
            <input type="checkbox" checked={Boolean(form.runModel)} onChange={(event) => {
              const runModel = event.target.checked;
              setForm((previous) => ({ ...previous, runModel }));
            }} />
            Run model on bundled samples
          </label>
        )}

        <div className="observation-fields">
          <label>Camera location<input autoComplete="off" name="location" value={form.location} onChange={updateField} placeholder="East Gate Camera 02" /></label>
          <label>Observation time<input type="datetime-local" name="timestamp" value={form.timestamp} onChange={updateField} /></label>
          <div className="observation-location-tools">
            <button className="dashboard-secondary" type="button" disabled={locating || busy || loadingSample} onClick={useCurrentLocation}>
              <Crosshair size={15} /> {locating ? 'Getting location…' : 'Use current location'}
            </button>
            {form.gpsSource === 'device_gps' && <span role="status">Device GPS added · about ±{Math.round(form.gpsAccuracy)} m</span>}
          </div>
          {locationError && <p role="alert" className="observation-error">{locationError}</p>}
          <div className="observation-coordinates">
            <label>Latitude <small>optional</small><input type="number" step="any" name="lat" value={form.lat} onChange={updateField} placeholder="29.5412" /></label>
            <label>Longitude <small>optional</small><input type="number" step="any" name="lng" value={form.lng} onChange={updateField} placeholder="78.7985" /></label>
          </div>
        </div>
        <div className="observation-footer">
          <button type="button" className="dashboard-secondary" onClick={onClose}>{file ? 'Close' : 'Done'}</button>
          <button type="submit" className="dashboard-primary" disabled={!file || busy || loadingSample || locating}>
            {busy ? 'Analyzing…' : isVideoFile ? 'Analyze video' : 'Analyze image'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

import React from 'react';
import { PawPrint, Upload, ArrowLeft, Video, Image, Film } from 'lucide-react';

export function Sidebar({ form, setForm, file, setFile, busy, onUpload, onBackToLanding }) {
  const isVideoFile = file && /\.(mp4|mov|avi|webm|mkv|m4v)$/i.test(file.name);

  async function loadSampleMedia(fileName, defaultLocation) {
    try {
      const res = await fetch(`/sample_videos/${fileName}`);
      const blob = await res.blob();
      const loadedFile = new File([blob], fileName, { type: blob.type || (fileName.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg') });
      setFile(loadedFile);
      if (defaultLocation) {
        setForm((prev) => ({
          ...prev,
          location: defaultLocation,
          lat: '',
          lng: ''
        }));
      }
    } catch (err) {
      console.error('Failed to load sample file:', err);
    }
  }

  return (
    <aside className="sidebar">
      {onBackToLanding && (
        <button
          onClick={onBackToLanding}
          className="flex items-center gap-2 text-xs font-medium text-emerald-300 hover:text-white transition-colors bg-white/5 hover:bg-white/10 px-3 py-2 rounded-xl w-fit"
        >
          <ArrowLeft size={14} />
          Back to EcoVision Landing Page
        </button>
      )}

      <div className="brand">
        <div className="brand-mark"><PawPrint size={24} /></div>
        <div>
          <h1>EcoVision</h1>
          <p>Wildlife monitoring command center</p>
        </div>
      </div>

      <form className="upload-panel" onSubmit={onUpload}>
        <label>
          Camera-trap media (Photo or Video clip)
          <span className={`file-input ${file ? 'has-file' : ''}`}>
            {isVideoFile ? <Film size={18} className="text-blue-400" /> : <Upload size={18} className="text-emerald-400" />}
            <span className="file-name-text">
              {file ? file.name : 'Upload photo or video'}
            </span>
            <input
              type="file"
              accept="image/*,video/*,.mp4,.mov,.avi,.webm"
              onChange={(e) => setFile(e.target.files[0] || null)}
            />
          </span>
          {file && (
            <span className="file-info-badge">
              {isVideoFile ? '🎬 Video Stream' : '📷 High-Res Image'} · {(file.size / (1024 * 1024)).toFixed(1)} MB
            </span>
          )}
        </label>

        <label>
          Camera location / sector
          <input
            value={form.location}
            onChange={(e) => setForm({ ...form, location: e.target.value })}
            placeholder="e.g. East Gate Camera 02"
          />
        </label>

        <label>
          Observation timestamp
          <input
            type="datetime-local"
            value={form.timestamp}
            onChange={(e) => setForm({ ...form, timestamp: e.target.value })}
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label>
            Latitude (optional)
            <input
              type="number"
              step="any"
              placeholder="29.5412"
              value={form.lat ?? ''}
              onChange={(e) => setForm({ ...form, lat: e.target.value })}
            />
          </label>
          <label>
            Longitude (optional)
            <input
              type="number"
              step="any"
              placeholder="78.7985"
              value={form.lng ?? ''}
              onChange={(e) => setForm({ ...form, lng: e.target.value })}
            />
          </label>
        </div>

        {/* Quick Sample Presets */}
        <div className="pt-1 pb-1">
          <span className="text-[11px] font-semibold text-neutral-400 block mb-2">
            Try Demo Samples (from sample_videos/):
          </span>
          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => loadSampleMedia('tiger_trail_camera.jpg', 'East Gate Camera 02')}
              className="px-2 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-left text-neutral-300 hover:text-emerald-300 transition-colors flex items-center gap-1.5"
            >
              <span>🐯</span> Tiger Trail
            </button>
            <button
              type="button"
              onClick={() => loadSampleMedia('human_intruder_forest.jpg', 'Restricted Zone B Camera 07')}
              className="px-2 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-left text-neutral-300 hover:text-rose-300 transition-colors flex items-center gap-1.5"
            >
              <span>🚨</span> Intruder Poach
            </button>
            <button
              type="button"
              onClick={() => loadSampleMedia('poaching_vehicle_night.jpg', 'Perimeter Road Track 05')}
              className="px-2 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-left text-neutral-300 hover:text-amber-300 transition-colors flex items-center gap-1.5"
            >
              <span>🚙</span> Vehicle Track
            </button>
            <button
              type="button"
              onClick={() => loadSampleMedia('elephant_waterhole.jpg', 'North Waterhole 04')}
              className="px-2 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-left text-neutral-300 hover:text-blue-300 transition-colors flex items-center gap-1.5"
            >
              <span>🐘</span> Elephant Herd
            </button>
            <button
              type="button"
              onClick={() => loadSampleMedia('siberian_tiger_clip.mp4', 'North Ridge Trail 01')}
              className="col-span-2 px-2 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-left text-neutral-300 hover:text-emerald-300 transition-colors flex items-center gap-1.5"
            >
              <span>🎬</span> Tiger Video Stream (MP4)
            </button>
          </div>
        </div>

        {file && !busy && (
          <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] flex items-center justify-between">
            <span className="truncate pr-2">Ready: <strong>{file.name}</strong></span>
            <button
              type="button"
              onClick={() => setFile(null)}
              className="text-neutral-400 hover:text-white text-[10px] uppercase font-bold tracking-wider"
            >
              Clear
            </button>
          </div>
        )}

        <button className="primary" disabled={!file || busy}>
          {isVideoFile ? <Video size={18} /> : <Upload size={18} />}
          {busy ? (isVideoFile ? 'Analyzing video frames...' : 'Running YOLO & ReID...') : (isVideoFile ? 'Analyze Video Clip' : 'Analyze Image')}
        </button>
      </form>

      <div className="pipeline">
        <span>OpenCV CLAHE</span>
        <span>YOLOv8 Multi-Object</span>
        <span>Siamese ReID Virtual ID</span>
        <span>Real-Time Alert Radar</span>
      </div>
    </aside>
  );
}

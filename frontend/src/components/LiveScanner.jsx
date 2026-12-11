import React, { useEffect, useRef, useState } from 'react';
import { Camera, Copy, Radio, VideoOff } from 'lucide-react';
import { appendDeviceCoordinates, coordinatesFromPosition, getDeviceGeolocation, positionOptions } from '../utils/geolocation.js';
import { connectScannerPeer } from '../utils/scannerPeer.js';
import { addScannerMovement } from '../utils/scannerMovement.js';

function newRoom() {
  const room = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) =>
    byte.toString(16).padStart(2, '0')).join('');
  try {
    const savedRoom = sessionStorage.getItem('ecovision-scanner-session');
    if (/^[a-f0-9]{24}$/.test(savedRoom ?? '')) return savedRoom;
    sessionStorage.setItem('ecovision-scanner-session', room);
  } catch {
    // The link still works for this page when browser storage is disabled.
  }
  return room;
}

export function LiveScanner({ api, form, visible, phoneRoom }) {
  const [room] = useState(() => phoneRoom || newRoom());
  const [camera, setCamera] = useState(null);
  const [remoteVideo, setRemoteVideo] = useState(null);
  const [detections, setDetections] = useState([]);
  const [connection, setConnection] = useState('');
  const [scanStatus, setScanStatus] = useState('');
  const [gpsStatus, setGpsStatus] = useState('');
  const [starting, setStarting] = useState(false);
  const [watching, setWatching] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const [zonePoints, setZonePoints] = useState([]);
  const [zoneDraft, setZoneDraft] = useState(null);
  const [zoneStatus, setZoneStatus] = useState('');
  const [savingZone, setSavingZone] = useState(false);
  const video = useRef(null);
  const peer = useRef(null);
  const mounted = useRef(false);
  const formRef = useRef(form);
  const coordinatesRef = useRef();
  const canCapture = window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia);
  const phoneLinkIsHttps = window.location.protocol === 'https:';
  const cameraLink = new URL(window.location.href);
  cameraLink.search = new URLSearchParams({ scanner: room });
  cameraLink.hash = '';

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    formRef.current = form;
  }, [form]);

  useEffect(() => {
    if (!visible || phoneRoom) return;
    const controller = new AbortController();
    fetch(`${api}/api/scanner/${room}/zone`, { signal: controller.signal })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Could not load the zone.')))
      .then(({ points }) => setZonePoints(points))
      .catch(error => { if (!controller.signal.aborted) setZoneStatus(error.message); });
    return () => controller.abort();
  }, [api, room, visible, phoneRoom]);

  useEffect(() => {
    if (!camera && !watching) return undefined;
    if (!window.RTCPeerConnection) {
      setConnection('Live sharing is unavailable in this browser.');
      return undefined;
    }
    const session = connectScannerPeer({
      api,
      room,
      camera,
      onStatus: setConnection,
      onVideo: camera ? () => {} : setRemoteVideo,
      onDetections: camera ? () => {} : setDetections,
      onReplaced: () => {
        if (camera) {
          setCamera(null);
          setDetections([]);
          setScanStatus('');
        } else {
          setWatching(false);
        }
        setConnection('Live session moved to another tab.');
      }
    });
    peer.current = session;
    return () => {
      peer.current = null;
      session.close();
    };
  }, [api, camera, room, watching]);

  useEffect(() => {
    const element = video.current;
    if (element) element.srcObject = camera || remoteVideo;
  }, [camera, remoteVideo, visible]);

  useEffect(() => {
    if (!camera) return undefined;
    const geolocation = getDeviceGeolocation();
    let active = true;

    function unavailable(message) {
      if (!active) return;
      coordinatesRef.current = null;
      setGpsStatus(message);
    }

    if (!geolocation) {
      unavailable('Phone GPS unavailable. Enter coordinates to add a map pin.');
      return undefined;
    }

    coordinatesRef.current = undefined;
    setGpsStatus('Getting phone GPS…');
    const timeout = setTimeout(() => unavailable('No GPS fix yet. Scans can be saved without a map pin.'), 12_000);
    const watchId = geolocation.watchPosition((position) => {
      if (!active) return;
      clearTimeout(timeout);
      const coordinates = coordinatesFromPosition(position);
      coordinatesRef.current = coordinates;
      setGpsStatus(`Phone GPS active · about ±${Math.round(coordinates.accuracy)} m`);
    }, (error) => {
      clearTimeout(timeout);
      unavailable(error.code === 1
        ? 'Location permission denied. Enter coordinates to add a map pin.'
        : 'Phone GPS unavailable. Enter coordinates to add a map pin.');
    }, positionOptions);

    return () => {
      active = false;
      clearTimeout(timeout);
      geolocation.clearWatch(watchId);
    };
  }, [camera]);

  useEffect(() => {
    if (!camera) return undefined;
    const controller = new AbortController();
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    let nextScan;
    let clearBoxes;
    let lastScan;

    async function scan() {
      try {
        const element = video.current;
        if (!element?.videoWidth) return;
        const coordinates = coordinatesRef.current;
        const location = formRef.current;
        const manualGps = location.gpsSource !== 'device_gps' && location.lat !== '' && location.lng !== '';
        if (coordinates === undefined && !manualGps) return;
        const capturedAt = new Date().toISOString();
        const scale = Math.min(1, 640 / Math.max(element.videoWidth, element.videoHeight));
        canvas.width = Math.round(element.videoWidth * scale);
        canvas.height = Math.round(element.videoHeight * scale);
        context.drawImage(element, 0, 0, canvas.width, canvas.height);
        const image = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
        if (!image || controller.signal.aborted) return;

        const body = new FormData();
        body.append('image', image, 'live-frame.jpg');
        body.append('timestamp', capturedAt);
        if (coordinates) {
          body.append('location', 'Phone GPS');
          appendDeviceCoordinates(body, coordinates);
        } else if (manualGps) {
          body.append('location', location.location);
          body.append('lat', location.lat);
          body.append('lng', location.lng);
        } else {
          body.append('location', 'Live phone scan');
          body.append('gpsSource', 'unavailable');
        }
        const response = await fetch(`${api}/api/scanner/${room}/frame`, {
          method: 'POST', body, signal: controller.signal
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'The frame could not be scanned.');
        if (controller.signal.aborted) return;
        const timestamp = Date.parse(capturedAt);
        const previous = lastScan && timestamp - lastScan.timestamp <= 7_000 ? lastScan.detections : [];
        const nextDetections = addScannerMovement(result.detections, previous);
        lastScan = { timestamp, detections: result.detections };
        setDetections(nextDetections);
        peer.current?.update(nextDetections);
        setScanStatus(result.eventId ? 'Detection saved to Events Feed.' : '');
        clearTimeout(clearBoxes);
        clearBoxes = setTimeout(() => {
          setDetections([]);
          peer.current?.update([]);
        }, 2_500);
      } catch (error) {
        if (!controller.signal.aborted) {
          lastScan = undefined;
          setScanStatus(error.message);
          setDetections([]);
          peer.current?.update([]);
        }
      } finally {
        if (!controller.signal.aborted) nextScan = setTimeout(scan, 1_000);
      }
    }

    nextScan = setTimeout(scan, 300);
    return () => {
      controller.abort();
      clearTimeout(nextScan);
      clearTimeout(clearBoxes);
      camera.getTracks().forEach((track) => track.stop());
    };
  }, [api, camera, room]);

  async function startCamera() {
    setStarting(true);
    setScanStatus('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      if (mounted.current) setCamera(stream);
      else stream.getTracks().forEach((track) => track.stop());
    } catch (error) {
      if (mounted.current) setScanStatus(`Camera unavailable: ${error.message}`);
    } finally {
      if (mounted.current) setStarting(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(cameraLink.href);
      setCopyStatus('Link copied.');
    } catch {
      setCopyStatus('Select and copy the link above.');
    }
  }

  async function saveZone(points) {
    setSavingZone(true);
    setZoneStatus('');
    try {
      const response = await fetch(`${api}/api/scanner/${room}/zone`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ points })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save the zone.');
      setZonePoints(result.points);
      setZoneDraft(null);
      setZoneStatus(points.length ? 'Restricted zone armed for this camera session.' : 'Restricted zone cleared.');
    } catch (error) {
      setZoneStatus(error.message);
    } finally {
      setSavingZone(false);
    }
  }

  const stream = camera || remoteVideo;
  if (!visible && !stream) return null;
  const status = connection || (phoneRoom ? 'Camera off' : 'Preview off');
  const pairingCode = room.slice(-6).toUpperCase();

  return (
    <section className={`dashboard-scanner ${visible ? '' : 'scanner-compact'}`} aria-label={phoneRoom ? 'Live Scanner' : 'Live View'}>
      <div className="scanner-panel-heading">
        <h2><Radio size={18} /> {phoneRoom ? 'Phone camera' : 'Live View'}</h2>
        <span className={`scanner-status ${stream ? 'is-live' : ''}`} role="status">{status}</span>
      </div>
      <div className={`scanner-panel-body ${!visible ? 'preview-only' : ''}`}>
        <div className={`scanner-stage ${stream ? 'has-video' : ''}`}>
          {stream ? (
            <div className="scanner-video">
              <video ref={video} autoPlay playsInline muted aria-label="Live phone camera" />
              {detections.map(({ bbox, label, species, confidence }, index) => (
                <div key={index} className={`bbox ${label}`} style={{
                  left: `${bbox.x}%`, top: `${bbox.y}%`,
                  width: `${bbox.width}%`, height: `${bbox.height}%`
                }}>
                  <span className="bbox-label">{label === 'human' ? 'Person' : species || label} {Math.round(confidence * 100)}%</span>
                </div>
              ))}
              {!phoneRoom && (zoneDraft || zonePoints.length > 0) && (
                <svg className={`scanner-zone${zoneDraft ? ' is-editing' : ''}`} viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Restricted-zone boundary"
                  onClick={zoneDraft ? (event) => {
                    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
                    const point = [Number(((event.clientX - left) * 100 / width).toFixed(2)), Number(((event.clientY - top) * 100 / height).toFixed(2))];
                    setZoneDraft(previous => previous.length < 12 ? [...previous, point] : previous);
                  } : undefined}>
                  <polygon points={(zoneDraft || zonePoints).map(point => point.join(',')).join(' ')} vectorEffect="non-scaling-stroke" />
                  {zoneDraft?.map(([x, y], index) => <circle key={index} cx={x} cy={y} r="0.8" />)}
                </svg>
              )}
            </div>
          ) : (
            <div className="scanner-placeholder">
              <span><VideoOff size={25} /></span>
              <strong>{!phoneRoom && watching ? 'Waiting for phone camera' : 'Camera preview'}</strong>
              <p>{phoneRoom ? 'Start the camera to see your feed here.' : watching ? 'Open the pairing link on your phone and tap Start camera.' : 'Your phone’s live video will appear here.'}</p>
            </div>
          )}
        </div>
        {visible && <div className="scanner-controls">
          <div>
            <h3>{phoneRoom ? 'Share camera' : 'Pair your phone'}</h3>
            <p>{phoneRoom ? 'Check that this code matches the one on the Mac.' : 'Start Live View on the Mac, then open this link on your phone and tap Start camera.'}</p>
          </div>
          <div className="scanner-pair-code">Pairing code <strong>{pairingCode}</strong></div>
          {phoneRoom ? (
            canCapture ? (
            <button className="dashboard-primary" type="button" disabled={starting} onClick={camera ? () => {
              setCamera(null);
              setDetections([]);
              setScanStatus('');
              setConnection('');
            } : startCamera}>
              <Camera size={16} />
              {camera ? 'Stop camera' : starting ? 'Opening camera…' : 'Start camera'}
            </button>
            ) : <p>Use HTTPS for live video, or use Take photo under Capture or upload.</p>
          ) : (
            <>
              <label className="scanner-link-field">
                Phone link
                <input readOnly value={cameraLink.href} aria-label="Phone scanner link" onFocus={(event) => event.target.select()} />
              </label>
              {!phoneLinkIsHttps && <p>Open the dashboard over HTTPS to use the phone camera.</p>}
              <div className="scanner-control-actions">
                <button className="dashboard-primary" type="button" onClick={() => {
                  setWatching(!watching);
                  setConnection(watching ? '' : 'Waiting for phone');
                }}>{watching ? 'Stop Live View' : 'Start Live View'}</button>
                <button className="dashboard-secondary" type="button" onClick={copyLink}><Copy size={15} /> Copy link</button>
              </div>
              {copyStatus && <p role="status">{copyStatus}</p>}
              {(remoteVideo || zonePoints.length > 0) && <div className="scanner-zone-controls">
                <h3>Restricted zone</h3>
                <p>{zoneDraft ? 'Click 3–12 points around the restricted area in the video.' : 'Keep the camera fixed while the zone is armed.'}</p>
                <div className="scanner-control-actions">
                  {zoneDraft ? <>
                    <button className="dashboard-primary" type="button" disabled={zoneDraft.length < 3 || savingZone || !remoteVideo} onClick={() => saveZone(zoneDraft)}>Arm zone</button>
                    <button className="dashboard-secondary" type="button" disabled={!zoneDraft.length || savingZone} onClick={() => setZoneDraft(zoneDraft.slice(0, -1))}>Undo point</button>
                    <button className="dashboard-secondary" type="button" disabled={savingZone} onClick={() => setZoneDraft(null)}>Cancel</button>
                  </> : <>
                    <button className="dashboard-secondary" type="button" disabled={!remoteVideo || savingZone} onClick={() => { setZoneStatus(''); setZoneDraft([]); }}>{zonePoints.length ? 'Redraw zone' : 'Draw zone'}</button>
                    {zonePoints.length > 0 && <button className="dashboard-secondary" type="button" disabled={savingZone} onClick={() => saveZone([])}>Clear zone</button>}
                  </>}
                </div>
              </div>}
              {zoneStatus && <p role="status">{zoneStatus}</p>}
            </>
          )}
          {phoneRoom && <p role="status">{camera ? gpsStatus : 'Allow location access to map where you scan.'}</p>}
          {scanStatus && <p role="status">{scanStatus}</p>}
          {detections.length > 0 && (
            <div className="scanner-detections" aria-label="Live detections">
              {detections.map(({ label, species, confidence, reid, shiftedInFrame }, index) => (
                <span key={index}>{label === 'human' ? 'Person' : species || label}<strong>{Math.round(confidence * 100)}%</strong>
                  {reid?.identity && <small>Virtual ID {reid.identity}</small>}
                  {shiftedInFrame && <small title="The animal’s box shifted between scans. Camera movement can also shift the box.">Position changed in frame</small>}
                </span>
              ))}
            </div>
          )}
        </div>}
      </div>
    </section>
  );
}

function gatherDescription(peer) {
  if (peer.iceGatheringState === 'complete') return Promise.resolve(peer.localDescription.sdp);

  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timeout);
      peer.removeEventListener('icegatheringstatechange', onState);
      resolve(peer.localDescription?.sdp);
    };
    const onState = () => {
      if (peer.iceGatheringState === 'complete') finish();
    };
    const timeout = setTimeout(finish, 2_000);
    peer.addEventListener('icegatheringstatechange', onState);
  });
}

export function connectScannerPeer({ api, room, camera, onVideo, onDetections, onStatus, onReplaced }) {
  const url = `${api}/api/scanner/${room}/signals`;
  const role = camera ? 'camera' : 'viewer';
  const signals = new EventSource(`${url}?role=${role}`);
  let peer;
  let data;
  let negotiationTimeout;
  let closed = false;

  async function send(type, sdp) {
    if (closed || signals.readyState !== EventSource.OPEN) return;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, sdp })
    });
    if (!response.ok) throw new Error('Could not connect to the other screen.');
  }

  function closePeer() {
    clearTimeout(negotiationTimeout);
    const previous = peer;
    peer = null;
    data = null;
    previous?.close();
    onVideo(null);
    onDetections([]);
  }

  function waiting() {
    onStatus(camera ? 'Waiting for laptop' : 'Waiting for phone');
  }

  function createPeer() {
    closePeer();
    const connection = new RTCPeerConnection();
    peer = connection;
    onStatus('Connecting…');
    negotiationTimeout = setTimeout(() => {
      if (connection !== peer || closed) return;
      closePeer();
      onStatus('Retrying connection…');
      announce();
    }, 12_000);
    connection.onconnectionstatechange = () => {
      if (connection !== peer || closed) return;
      if (connection.connectionState === 'connected') {
        clearTimeout(negotiationTimeout);
        onStatus('Connected');
      }
      if (['failed', 'disconnected'].includes(connection.connectionState)) {
        closePeer();
        onStatus('Connection lost. Keep both devices on the same Wi-Fi.');
      }
    };
    return connection;
  }

  function reportError(error) {
    if (!closed) onStatus(error.message);
  }

  function announce() {
    return send(camera ? 'ready' : 'watch').catch(reportError);
  }

  signals.onopen = () => {
    if (!peer) waiting();
    announce();
  };
  signals.onerror = () => {
    if (peer?.connectionState !== 'connected') onStatus('Waiting for the scanner server…');
  };
  signals.addEventListener('signal', async (event) => {
    if (closed) return;
    try {
      const { type, sdp } = JSON.parse(event.data);
      if (type === 'replaced') {
        close();
        onReplaced();
        return;
      }
      if (type === 'left') {
        closePeer();
        waiting();
      }
      if (!camera && type === 'ready' && !peer) await announce();
      if (camera && type === 'watch' && !peer) {
        const connection = createPeer();
        for (const track of camera.getVideoTracks()) connection.addTrack(track, camera);
        data = connection.createDataChannel('detections');
        await connection.setLocalDescription(await connection.createOffer());
        const description = await gatherDescription(connection);
        if (connection === peer) await send('offer', description);
      }
      if (!camera && type === 'offer') {
        const connection = createPeer();
        connection.ontrack = ({ streams }) => {
          if (connection === peer) onVideo(streams[0]);
        };
        connection.ondatachannel = ({ channel }) => {
          channel.onmessage = ({ data: message }) => {
            if (connection === peer) onDetections(JSON.parse(message));
          };
        };
        await connection.setRemoteDescription({ type, sdp });
        await connection.setLocalDescription(await connection.createAnswer());
        const description = await gatherDescription(connection);
        if (connection === peer) await send('answer', description);
      }
      if (camera && type === 'answer' && peer?.signalingState === 'have-local-offer') {
        await peer.setRemoteDescription({ type, sdp });
      }
    } catch (error) {
      reportError(error);
    }
  });

  const retry = setInterval(() => {
    if (!peer) announce();
  }, 5_000);

  function close() {
    closed = true;
    clearInterval(retry);
    signals.close();
    closePeer();
  }

  return {
    update(detections) {
      if (data?.readyState === 'open') data.send(JSON.stringify(detections));
    },
    close
  };
}

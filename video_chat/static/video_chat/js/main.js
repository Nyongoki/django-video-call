let localStream;
let remoteStream;
let peerConnection;
let socket;
let isInitiator = false;

const statusDiv = document.getElementById('status');
const nextBtn = document.getElementById('nextBtn');
const localVideo = document.getElementById('localVideo');
const remoteVideo = document.getElementById('remoteVideo');
const muteMicBtn = document.getElementById('muteMicBtn');
const toggleCamBtn = document.getElementById('toggleCamBtn');
const audioMeterFill = document.getElementById('audioMeter');
const micSelect = document.getElementById('micSelect');

let isMicMuted = false;
let isCamStopped = false;

async function getDevices() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter(device => device.kind === 'audioinput');
    micSelect.innerHTML = '';
    audioInputs.forEach(device => {
        const option = document.createElement('option');
        option.value = device.deviceId;
        option.text = device.label || `Microphone ${micSelect.length + 1}`;
        micSelect.appendChild(option);
    });
}

micSelect.onchange = async () => {
    const deviceId = micSelect.value;
    const constraints = {
        video: true,
        audio: {
            deviceId: deviceId ? { exact: deviceId } : undefined,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
        }
    };
    
    // Stop old tracks
    localStream.getTracks().forEach(track => track.stop());
    
    // Get new stream
    try {
        localStream = await navigator.mediaDevices.getUserMedia(constraints);
        localVideo.srcObject = localStream;
        setupAudioMeter(localStream);
        
        // Update peer connection if it exists
        if (peerConnection) {
            const audioTrack = localStream.getAudioTracks()[0];
            const sender = peerConnection.getSenders().find(s => s.track.kind === 'audio');
            if (sender) {
                sender.replaceTrack(audioTrack);
            }
        }
    } catch (e) {
        console.error('Error switching microphone', e);
    }
};

function setupAudioMeter(stream) {
    const audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const analyser = audioContext.createAnalyser();
    const microphone = audioContext.createMediaStreamSource(stream);
    const javascriptNode = audioContext.createScriptProcessor(2048, 1, 1);

    analyser.smoothingTimeConstant = 0.8;
    analyser.fftSize = 1024;

    microphone.connect(analyser);
    analyser.connect(javascriptNode);
    // REMOVED: javascriptNode.connect(audioContext.destination); 
    // This was causing the screeching by playing your mic back to you.

    javascriptNode.onaudioprocess = () => {
        const array = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(array);
        let values = 0;

        const length = array.length;
        for (let i = 0; i < length; i++) {
            values += (array[i]);
        }

        const average = values / length;
        if (!isMicMuted) {
            audioMeterFill.style.width = Math.min(100, (average * 2)) + '%';
        } else {
            audioMeterFill.style.width = '0%';
        }
    };
}

function sendStatusUpdate() {
    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({
            type: 'peer_status',
            isMicMuted: isMicMuted,
            isCamStopped: isCamStopped
        }));
    }
}

muteMicBtn.onclick = () => {
    isMicMuted = !isMicMuted;
    localStream.getAudioTracks().forEach(track => track.enabled = !isMicMuted);
    muteMicBtn.innerText = isMicMuted ? 'Unmute Mic' : 'Mute Mic';
    sendStatusUpdate();
};

toggleCamBtn.onclick = () => {
    isCamStopped = !isCamStopped;
    localStream.getVideoTracks().forEach(track => track.enabled = !isCamStopped);
    toggleCamBtn.innerText = isCamStopped ? 'Start Video' : 'Stop Video';
    document.getElementById('localVideoOverlay').style.display = isCamStopped ? 'flex' : 'none';
    sendStatusUpdate();
};

const configuration = {
    iceServers: [
        {
            urls: 'stun:stun.l.google.com:19302'
        }
    ]
};

async function init() {
    try {
        localStream = await navigator.mediaDevices.getUserMedia({ 
            video: true, 
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true
            } 
        });
        localVideo.srcObject = localStream;
        setupAudioMeter(localStream);
        await getDevices();
        connectWebSocket();
    } catch (e) {
        console.error('Error accessing media devices.', e);
        statusDiv.innerText = 'Error: Could not access camera/microphone.';
    }
}

function connectWebSocket() {
    const wsScheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const wsPath = `${wsScheme}://${window.location.host}/ws/video/`;
    
    socket = new WebSocket(wsPath);

    socket.onopen = () => {
        statusDiv.innerText = 'Searching for a partner...';
    };

    socket.onmessage = async (e) => {
        const data = JSON.parse(e.data);

        if (data.type === 'matched') {
            statusDiv.innerText = 'Partner found! Connecting...';
            isInitiator = data.is_initiator;
            nextBtn.disabled = false;
            createPeerConnection();
            if (isInitiator) {
                const offer = await peerConnection.createOffer();
                await peerConnection.setLocalDescription(offer);
                socket.send(JSON.stringify({ type: 'offer', offer: offer }));
            }
        } else if (data.type === 'offer') {
            await peerConnection.setRemoteDescription(new RTCSessionDescription(data.offer));
            const answer = await peerConnection.createAnswer();
            await peerConnection.setLocalDescription(answer);
            socket.send(JSON.stringify({ type: 'answer', answer: answer }));
        } else if (data.type === 'answer') {
            await peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer));
        } else if (data.type === 'candidate') {
            try {
                await peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate));
            } catch (e) {
                console.error('Error adding received ice candidate', e);
            }
        } else if (data.type === 'peer_status') {
            const remoteVideoOverlay = document.getElementById('remoteVideoOverlay');
            remoteVideoOverlay.style.display = data.isCamStopped ? 'flex' : 'none';
            // You could also show a mic muted icon if desired
        } else if (data.type === 'peer_disconnected') {
            statusDiv.innerText = 'Partner disconnected. Searching for a new one...';
            handlePeerDisconnect();
        }
    };

    socket.onclose = () => {
        statusDiv.innerText = 'Disconnected from server.';
        nextBtn.disabled = true;
    };
}

function createPeerConnection() {
    peerConnection = new RTCPeerConnection(configuration);

    peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
            socket.send(JSON.stringify({ type: 'candidate', candidate: event.candidate }));
        }
    };

    peerConnection.ontrack = (event) => {
        if (!remoteStream) {
            remoteStream = new MediaStream();
            remoteVideo.srcObject = remoteStream;
        }
        event.streams[0].getTracks().forEach(track => {
            remoteStream.addTrack(track);
        });
    };

    localStream.getTracks().forEach(track => {
        peerConnection.addTrack(track, localStream);
    });

    peerConnection.onconnectionstatechange = (event) => {
        if (peerConnection.connectionState === 'connected') {
            statusDiv.innerText = 'Connected!';
        }
    };
}

function handlePeerDisconnect() {
    if (peerConnection) {
        peerConnection.close();
        peerConnection = null;
    }
    remoteVideo.srcObject = null;
    remoteStream = null;
    // The consumer logic handles re-matching or we can reload
    window.location.reload(); 
}

nextBtn.onclick = () => {
    window.location.reload();
};

init();

import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  Users,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { AvatarFrame } from './AvatarFrame';
import type { AvatarFrameId, CallSignalData } from '../types/xzchat';

export interface ActiveCallSession {
  callId: string;
  peerId: string; // For 1:1 = target user ID; for group = groupId
  peerName: string;
  peerAvatarFrame?: AvatarFrameId;
  kind: 'voice' | 'video';
  direction: 'outgoing' | 'incoming';
  remoteOfferSdp?: string;
  isGroup?: boolean;
  groupId?: string;
  memberIds?: string[];
  memberNames?: Record<string, string>;
  fromId?: string; // Initial caller ID when incoming group call
}

interface CallOverlayProps {
  call: ActiveCallSession | null;
  currentUserId: string;
  currentUserName: string;
  currentUserFrame?: AvatarFrameId;
  iceServers?: RTCIceServer[];
  incomingSignal: { fromId: string; signal: CallSignalData } | null;
  onSignalConsumed: () => void;
  onSendSignal: (payload: {
    targetId: string;
    groupId?: string;
    callId: string;
    kind: 'voice' | 'video';
    signalType: CallSignalData['signalType'];
    sdp?: string;
    candidate?: CallSignalData['candidate'];
  }) => Promise<void>;
  onEnd: (statusNote?: string) => void;
  lang: 'id' | 'en';
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

function buildRtcConfig(extra?: RTCIceServer[]): RTCConfiguration {
  const validExtra = Array.isArray(extra)
    ? extra.filter((s) => s && (typeof s.urls === 'string' || Array.isArray(s.urls)))
    : [];
  return {
    iceCandidatePoolSize: 8,
    iceTransportPolicy: 'all',
    iceServers: [...validExtra, ...DEFAULT_ICE_SERVERS],
  };
}

/**
 * Waits briefly for ICE gathering to finish so host/srflx/relay candidates
 * are bundled directly inside the SDP offer/answer (single round-trip over HTTP polling!).
 */
function waitForIceGatheringComplete(pc: RTCPeerConnection, timeoutMs = 1500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', onState);
      window.clearTimeout(timer);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    pc.addEventListener('icegatheringstatechange', onState);
    const timer = window.setTimeout(finish, timeoutMs);
  });
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function playMediaSafe(el: HTMLMediaElement | null) {
  if (!el) return;
  try {
    const p = el.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        // Autoplay restriction handled by user gesture / next click
      });
    }
  } catch {
    // ignore
  }
}

interface RemoteVideoTileProps {
  stream?: MediaStream;
  name: string;
  frame?: AvatarFrameId;
  subtitle?: string;
  showVideo: boolean;
}

const RemoteVideoTile: React.FC<RemoteVideoTileProps> = ({
  stream,
  name,
  frame,
  subtitle,
  showVideo,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [hasLiveVideo, setHasLiveVideo] = useState(false);

  useEffect(() => {
    const updateTrackState = () => {
      const vidTracks = stream
        ? stream.getVideoTracks().filter((t) => t.readyState === 'live' && !t.muted)
        : [];
      const fallbackVidTracks = stream
        ? stream.getVideoTracks().filter((t) => t.readyState === 'live')
        : [];
      setHasLiveVideo(showVideo && (vidTracks.length > 0 || fallbackVidTracks.length > 0));
    };

    if (audioRef.current) {
      if (audioRef.current.srcObject !== (stream || null)) {
        audioRef.current.srcObject = stream || null;
      }
      if (stream) playMediaSafe(audioRef.current);
    }
    if (videoRef.current) {
      if (videoRef.current.srcObject !== (stream || null)) {
        videoRef.current.srcObject = stream || null;
      }
      if (stream) playMediaSafe(videoRef.current);
    }

    updateTrackState();
    if (!stream) return;

    const handleTrackChange = () => {
      updateTrackState();
      if (audioRef.current) playMediaSafe(audioRef.current);
      if (videoRef.current) playMediaSafe(videoRef.current);
    };

    stream.addEventListener('addtrack', handleTrackChange);
    stream.addEventListener('removetrack', handleTrackChange);
    stream.getTracks().forEach((t) => {
      t.addEventListener('unmute', handleTrackChange);
      t.addEventListener('mute', handleTrackChange);
      t.addEventListener('ended', handleTrackChange);
    });

    return () => {
      stream.removeEventListener('addtrack', handleTrackChange);
      stream.removeEventListener('removetrack', handleTrackChange);
      stream.getTracks().forEach((t) => {
        t.removeEventListener('unmute', handleTrackChange);
        t.removeEventListener('mute', handleTrackChange);
        t.removeEventListener('ended', handleTrackChange);
      });
    };
  }, [stream, showVideo]);

  return (
    <div className="relative w-full h-full min-h-[200px] rounded-[24px] overflow-hidden bg-gradient-to-br from-[#06382c] via-[#042420] to-[#082f49] border border-white/20 shadow-2xl flex items-center justify-center">
      <audio ref={audioRef} autoPlay playsInline />
      {showVideo && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
            hasLiveVideo ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {!hasLiveVideo && (
        <div className="relative z-10 flex flex-col items-center gap-5 p-6 text-center">
          <div className="relative flex items-center justify-center p-4">
            <div className="absolute inset-0 rounded-full bg-emerald-400/15 animate-ping" />
            <AvatarFrame frameId={frame} size={92}>
              <div className="w-[92px] h-[92px] rounded-full bg-gradient-to-br from-[#0a8a62] to-[#0284c7] flex items-center justify-center text-3xl font-extrabold text-white shadow-xl border-2 border-white/35">
                {(name[0] || '?').toUpperCase()}
              </div>
            </AvatarFrame>
          </div>
          <div>
            <div className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">{name}</div>
            {subtitle && (
              <div className="text-xs sm:text-sm text-emerald-100/85 font-semibold mt-1">{subtitle}</div>
            )}
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute left-3 bottom-3 z-20 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/20 text-white text-[12px] font-bold">
        <span className={`w-2 h-2 rounded-full ${stream ? 'bg-emerald-400' : 'bg-amber-300 animate-pulse'}`} />
        <span className="truncate max-w-[160px]">{name}</span>
      </div>
    </div>
  );
};

export const CallOverlay: React.FC<CallOverlayProps> = ({
  call,
  currentUserId,
  currentUserName,
  currentUserFrame,
  iceServers,
  incomingSignal,
  onSignalConsumed,
  onSendSignal,
  onEnd,
  lang,
}) => {
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const pendingIceMapRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const localDescriptionSentRef = useRef<Set<string>>(new Set());
  const queuedOutgoingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const latestOfferSdpRef = useRef<string | undefined>(undefined);
  const lastSentAnswerRef = useRef<{ targetId: string; sdp: string } | null>(null);
  const offerRetryTimerRef = useRef<number | null>(null);
  const answerRetryTimerRef = useRef<number | null>(null);
  const iceRestartAttemptedRef = useRef<Set<string>>(new Set());
  const disconnectTimersRef = useRef<Map<string, number>>(new Map());
  const sessionTokenRef = useRef(0);
  const signalChainRef = useRef<Promise<void>>(Promise.resolve());
  const activeCallRef = useRef<ActiveCallSession | null>(null);
  const statusRef = useRef<'ringing' | 'calling' | 'ringing_remote' | 'connecting' | 'connected'>('calling');
  const ringTimerRef = useRef<number | null>(null);
  const ringCtxRef = useRef<AudioContext | null>(null);
  const onSendSignalRef = useRef(onSendSignal);
  const onEndRef = useRef(onEnd);
  const iceServersRef = useRef(iceServers);

  useEffect(() => {
    activeCallRef.current = call;
    if (call?.remoteOfferSdp) latestOfferSdpRef.current = call.remoteOfferSdp;
  }, [call]);
  useEffect(() => {
    onSendSignalRef.current = onSendSignal;
  }, [onSendSignal]);
  useEffect(() => {
    onEndRef.current = onEnd;
  }, [onEnd]);
  useEffect(() => {
    iceServersRef.current = iceServers;
  }, [iceServers]);

  const [status, setStatusState] = useState<'ringing' | 'calling' | 'ringing_remote' | 'connecting' | 'connected'>('calling');
  const setStatus = (s: 'ringing' | 'calling' | 'ringing_remote' | 'connecting' | 'connected') => {
    statusRef.current = s;
    setStatusState(s);
  };
  const [elapsed, setElapsed] = useState(0);
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [mediaError, setMediaError] = useState('');
  const [listenOnly, setListenOnly] = useState(false);
  const [slowNotice, setSlowNotice] = useState('');
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [localReady, setLocalReady] = useState(false);

  const stopRingtone = () => {
    if (ringTimerRef.current !== null) {
      window.clearInterval(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    if (ringCtxRef.current) {
      void ringCtxRef.current.close().catch(() => {});
      ringCtxRef.current = null;
    }
  };

  const clearDisconnectTimer = (peerId: string) => {
    const t = disconnectTimersRef.current.get(peerId);
    if (t !== undefined) {
      window.clearTimeout(t);
      disconnectTimersRef.current.delete(peerId);
    }
  };

  const cleanupAll = () => {
    sessionTokenRef.current += 1;
    stopRingtone();
    if (offerRetryTimerRef.current !== null) {
      window.clearTimeout(offerRetryTimerRef.current);
      offerRetryTimerRef.current = null;
    }
    if (answerRetryTimerRef.current !== null) {
      window.clearTimeout(answerRetryTimerRef.current);
      answerRetryTimerRef.current = null;
    }
    disconnectTimersRef.current.forEach((t) => window.clearTimeout(t));
    disconnectTimersRef.current.clear();
    pcsRef.current.forEach((pc) => {
      try {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.close();
      } catch {
        // ignore
      }
    });
    pcsRef.current.clear();
    remoteStreamsRef.current.clear();
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      localStreamRef.current = null;
    }
    pendingIceMapRef.current.clear();
    localDescriptionSentRef.current.clear();
    queuedOutgoingIceRef.current.clear();
    latestOfferSdpRef.current = undefined;
    lastSentAnswerRef.current = null;
    iceRestartAttemptedRef.current.clear();
    setRemoteStreams({});
    setLocalReady(false);
    setListenOnly(false);
    setSlowNotice('');
    setAudioBlocked(false);
  };

  const unlockRemoteAudio = () => {
    setAudioBlocked(false);
    document.querySelectorAll('[data-xz-call-media="true"] audio, [data-xz-call-media="true"] video').forEach((el) => {
      playMediaSafe(el as HTMLMediaElement);
    });
  };

  const ensureLocalMedia = async (
    kind: 'voice' | 'video',
    facingMode: 'user' | 'environment'
  ): Promise<MediaStream | null> => {
    if (localStreamRef.current) return localStreamRef.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      setListenOnly(true);
      setMediaError(
        lang === 'en'
          ? 'Browser microphone/camera unavailable (use HTTPS). Switched to listen-only mode.'
          : 'Mikrofon/kamera tidak tersedia di halaman ini (gunakan HTTPS). Mode dengar saja aktif.'
      );
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: kind === 'video' ? { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } } : false,
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
        playMediaSafe(localVideoRef.current);
      }
      setLocalReady(true);
      setListenOnly(false);
      setMediaError('');
      return stream;
    } catch {
      if (kind === 'video') {
        try {
          const audioStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: false,
          });
          localStreamRef.current = audioStream;
          setCamOff(true);
          setLocalReady(true);
          setListenOnly(false);
          setMediaError(
            lang === 'en'
              ? 'Camera unavailable — connected with audio only.'
              : 'Kamera tidak tersedia — tersambung dengan suara saja.'
          );
          return audioStream;
        } catch {
          // fall through to listen-only mode
        }
      }
      setListenOnly(true);
      setCamOff(kind === 'video');
      setMediaError(
        lang === 'en'
          ? 'Microphone/camera blocked — connected in listen-only mode. Allow permission in browser settings.'
          : 'Mikrofon/kamera diblokir — tersambung mode dengar saja. Izinkan akses di pengaturan browser.'
      );
      return null;
    }
  };

  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      playMediaSafe(localVideoRef.current);
    }
  }, [localReady, call?.kind, status, camOff]);

  const flushBufferedIce = async (peerId: string, pc: RTCPeerConnection) => {
    const buffered = pendingIceMapRef.current.get(peerId) || [];
    pendingIceMapRef.current.delete(peerId);
    for (const ice of buffered) {
      try {
        await pc.addIceCandidate(ice);
      } catch {
        // ignore stale candidate
      }
    }
  };

  const attachLocalTracksOrRecvOnly = (
    pc: RTCPeerConnection,
    kind: 'voice' | 'video',
    stream: MediaStream | null
  ) => {
    if (stream && stream.getTracks().length > 0) {
      const hasAudio = stream.getAudioTracks().length > 0;
      const hasVideo = stream.getVideoTracks().length > 0;
      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });
      if (!hasAudio) {
        try {
          pc.addTransceiver('audio', { direction: 'recvonly' });
        } catch {
          // ignore
        }
      }
      if (kind === 'video' && !hasVideo) {
        try {
          pc.addTransceiver('video', { direction: 'recvonly' });
        } catch {
          // ignore
        }
      }
      return;
    }
    try {
      pc.addTransceiver('audio', { direction: 'recvonly' });
      if (kind === 'video') {
        pc.addTransceiver('video', { direction: 'recvonly' });
      }
    } catch {
      // ignore
    }
  };

  const attemptIceRestart = async (activeCall: ActiveCallSession, remotePeerId: string, pc: RTCPeerConnection) => {
    if (iceRestartAttemptedRef.current.has(remotePeerId)) return false;
    iceRestartAttemptedRef.current.add(remotePeerId);
    try {
      setSlowNotice(
        lang === 'en'
          ? 'Reconnecting encrypted path…'
          : 'Mencoba menyambungkan ulang jalur terenkripsi…'
      );
      const offer = await pc.createOffer({ iceRestart: true });
      await pc.setLocalDescription(offer);
      await onSendSignalRef.current({
        targetId: remotePeerId,
        ...(activeCall.isGroup && activeCall.groupId ? { groupId: activeCall.groupId } : {}),
        callId: activeCall.callId,
        kind: activeCall.kind,
        signalType: 'offer',
        sdp: offer.sdp,
      });
      return true;
    } catch {
      return false;
    }
  };

  const createPeerConnection = (
    activeCall: ActiveCallSession,
    remotePeerId: string,
    stream: MediaStream | null,
    myToken: number
  ) => {
    const existing = pcsRef.current.get(remotePeerId);
    if (existing) {
      try {
        existing.close();
      } catch {
        // ignore
      }
    }
    clearDisconnectTimer(remotePeerId);
    const pc = new RTCPeerConnection(buildRtcConfig(iceServersRef.current));
    pcsRef.current.set(remotePeerId, pc);

    attachLocalTracksOrRecvOnly(pc, activeCall.kind, stream);

    const sendIcePayload = (cand: RTCIceCandidateInit) => {
      if (!cand.candidate) return;
      void onSendSignalRef.current({
        targetId: remotePeerId,
        ...(activeCall.isGroup && activeCall.groupId ? { groupId: activeCall.groupId } : {}),
        callId: activeCall.callId,
        kind: activeCall.kind,
        signalType: 'ice',
        candidate: {
          candidate: cand.candidate,
          sdpMid: cand.sdpMid ?? null,
          sdpMLineIndex: cand.sdpMLineIndex ?? null,
        },
      }).catch(() => {});
    };

    pc.onicecandidate = (evt) => {
      if (sessionTokenRef.current !== myToken || !evt.candidate) return;
      const candInit: RTCIceCandidateInit = {
        candidate: evt.candidate.candidate,
        sdpMid: evt.candidate.sdpMid,
        sdpMLineIndex: evt.candidate.sdpMLineIndex,
      };
      // Hold trickle ICE until our SDP offer/answer POST has finished so candidates never race ahead!
      if (!localDescriptionSentRef.current.has(remotePeerId)) {
        const list = queuedOutgoingIceRef.current.get(remotePeerId) || [];
        if (list.length < 24) {
          list.push(candInit);
          queuedOutgoingIceRef.current.set(remotePeerId, list);
        }
        return;
      }
      sendIcePayload(candInit);
    };

    pc.ontrack = (evt) => {
      if (sessionTokenRef.current !== myToken) return;
      let merged = remoteStreamsRef.current.get(remotePeerId);
      if (evt.streams && evt.streams[0]) {
        merged = evt.streams[0];
        if (!merged.getTracks().some((t) => t.id === evt.track.id)) {
          merged.addTrack(evt.track);
        }
      } else {
        if (!merged) merged = new MediaStream();
        if (!merged.getTracks().some((t) => t.id === evt.track.id)) {
          merged.addTrack(evt.track);
        }
      }
      remoteStreamsRef.current.set(remotePeerId, merged);
      setRemoteStreams((prev) => ({ ...prev, [remotePeerId]: merged! }));
      // Do NOT mark 'connected' here — ontrack fires during setRemoteDescription(offer)
      // BEFORE ICE actually connects, which falsely showed 1 side connected while the other wasn't!
    };

    const handleHealthy = () => {
      if (sessionTokenRef.current !== myToken) return;
      clearDisconnectTimer(remotePeerId);
      if (offerRetryTimerRef.current !== null) {
        window.clearTimeout(offerRetryTimerRef.current);
        offerRetryTimerRef.current = null;
      }
      if (answerRetryTimerRef.current !== null) {
        window.clearTimeout(answerRetryTimerRef.current);
        answerRetryTimerRef.current = null;
      }
      setStatus('connected');
      setSlowNotice('');
      iceRestartAttemptedRef.current.delete(remotePeerId);
      unlockRemoteAudio();
    };

    const handleDropOrFail = (immediateFail: boolean) => {
      if (sessionTokenRef.current !== myToken) return;
      const runFail = () => {
        if (sessionTokenRef.current !== myToken) return;
        const curr = pcsRef.current.get(remotePeerId);
        if (!curr) return;
        if (curr.iceConnectionState === 'connected' || curr.iceConnectionState === 'completed') return;
        if (activeCall.direction === 'outgoing' && !iceRestartAttemptedRef.current.has(remotePeerId)) {
          void attemptIceRestart(activeCall, remotePeerId, curr).then((ok) => {
            if (!ok && !activeCall.isGroup && sessionTokenRef.current === myToken) {
              cleanupAll();
              onEndRef.current(
                lang === 'en'
                  ? 'Connection failed. Check network/firewall.'
                  : 'Koneksi panggilan gagal. Periksa jaringan Anda.'
              );
            }
          });
          return;
        }
        pcsRef.current.delete(remotePeerId);
        remoteStreamsRef.current.delete(remotePeerId);
        setRemoteStreams((prev) => {
          const next = { ...prev };
          delete next[remotePeerId];
          return next;
        });
        if (!activeCall.isGroup) {
          cleanupAll();
          onEndRef.current(
            lang === 'en'
              ? 'Call disconnected due to network limits.'
              : 'Panggilan terputus karena koneksi jaringan.'
          );
        }
      };

      if (immediateFail) {
        runFail();
      } else {
        clearDisconnectTimer(remotePeerId);
        const timer = window.setTimeout(runFail, 7500);
        disconnectTimersRef.current.set(remotePeerId, timer);
      }
    };

    pc.oniceconnectionstatechange = () => {
      const s = pc.iceConnectionState;
      if (s === 'connected' || s === 'completed') handleHealthy();
      else if (s === 'failed') handleDropOrFail(true);
      else if (s === 'disconnected') handleDropOrFail(false);
    };

    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'connected') handleHealthy();
      else if (s === 'failed') handleDropOrFail(true);
      else if (s === 'disconnected') handleDropOrFail(false);
      else if (s === 'closed' && sessionTokenRef.current === myToken && !activeCall.isGroup) {
        pcsRef.current.delete(remotePeerId);
      }
    };

    return pc;
  };

  // Start outgoing call or display incoming ringing UI (safe under React StrictMode)
  useEffect(() => {
    if (!call) {
      cleanupAll();
      setElapsed(0);
      setMuted(false);
      setCamOff(false);
      setMediaError('');
      return;
    }

    const myToken = ++sessionTokenRef.current;
    let cancelled = false;
    setElapsed(0);
    setSlowNotice('');
    setMediaError('');

    if (call.direction === 'incoming') {
      setStatus('ringing');
      return () => {
        cancelled = true;
        if (sessionTokenRef.current === myToken) {
          cleanupAll();
        }
      };
    }

    setStatus('calling');
    void (async () => {
      const stream = await ensureLocalMedia(call.kind, facing);
      if (cancelled || sessionTokenRef.current !== myToken) {
        if (stream && sessionTokenRef.current !== myToken) {
          stream.getTracks().forEach((t) => t.stop());
        }
        return;
      }

      const targets = call.isGroup
        ? (call.memberIds || []).filter((id) => id !== currentUserId && id !== '0')
        : [call.peerId];

      if (targets.length === 0) {
        setMediaError(
          lang === 'en' ? 'No other members available in this group.' : 'Belum ada anggota lain di grup ini.'
        );
        return;
      }

      let sentCount = 0;
      let lastSendErr = '';
      const sentOffers: Array<{ tid: string; sdp: string }> = [];
      for (const tid of targets) {
        if (cancelled || sessionTokenRef.current !== myToken) return;
        try {
          const pc = createPeerConnection(call, tid, stream, myToken);
          const offer = await pc.createOffer();
          if (cancelled || sessionTokenRef.current !== myToken) {
            pc.close();
            return;
          }
          await pc.setLocalDescription(offer);
          // Bundle ICE candidates directly into the SDP for instant single-round-trip connect!
          await waitForIceGatheringComplete(pc, 1500);
          if (cancelled || sessionTokenRef.current !== myToken) {
            pc.close();
            return;
          }
          const finalSdp = pc.localDescription?.sdp || offer.sdp || '';
          await onSendSignalRef.current({
            targetId: tid,
            ...(call.isGroup && call.groupId ? { groupId: call.groupId } : {}),
            callId: call.callId,
            kind: call.kind,
            signalType: 'offer',
            sdp: finalSdp,
          });
          localDescriptionSentRef.current.add(tid);
          sentOffers.push({ tid, sdp: finalSdp });
          // Flush any late candidates generated right after SDP POST
          const queued = queuedOutgoingIceRef.current.get(tid) || [];
          queuedOutgoingIceRef.current.delete(tid);
          for (const cand of queued.slice(-8)) {
            if (!cand.candidate || finalSdp.includes(cand.candidate)) continue;
            void onSendSignalRef.current({
              targetId: tid,
              ...(call.isGroup && call.groupId ? { groupId: call.groupId } : {}),
              callId: call.callId,
              kind: call.kind,
              signalType: 'ice',
              candidate: {
                candidate: cand.candidate,
                sdpMid: cand.sdpMid ?? null,
                sdpMLineIndex: cand.sdpMLineIndex ?? null,
              },
            }).catch(() => {});
          }
          sentCount++;
        } catch (err) {
          lastSendErr = err instanceof Error ? err.message : '';
        }
      }
      // Retry offer up to 2 times while still waiting for ringing ACK (self-heals dropped poll)
      if (sentOffers.length > 0 && !cancelled && sessionTokenRef.current === myToken) {
        const scheduleOfferRetry = (attempt: number) => {
          if (attempt > 2) return;
          offerRetryTimerRef.current = window.setTimeout(() => {
            if (sessionTokenRef.current !== myToken || statusRef.current !== 'calling') return;
            for (const item of sentOffers) {
              void onSendSignalRef.current({
                targetId: item.tid,
                ...(call.isGroup && call.groupId ? { groupId: call.groupId } : {}),
                callId: call.callId,
                kind: call.kind,
                signalType: 'offer',
                sdp: item.sdp,
              }).catch(() => {});
            }
            scheduleOfferRetry(attempt + 1);
          }, 2800);
        };
        scheduleOfferRetry(1);
      }
      if (sentCount === 0 && !cancelled && sessionTokenRef.current === myToken) {
        cleanupAll();
        onEndRef.current(
          lastSendErr ||
            (lang === 'en'
              ? 'Could not reach recipient. Try again.'
              : 'Gagal menghubungi penerima. Coba lagi.')
        );
      }
    })();

    return () => {
      cancelled = true;
      if (sessionTokenRef.current === myToken) {
        cleanupAll();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call?.callId]);

  // Subtle Web Audio ringtone (incoming) & ringback tone (outgoing)
  useEffect(() => {
    stopRingtone();
    if (!call) return;
    if (status !== 'ringing' && status !== 'calling' && status !== 'ringing_remote') return;
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      ringCtxRef.current = ctx;
      const beep = () => {
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(status === 'ringing' ? 520 : 440, now);
        if (status === 'ringing') {
          osc.frequency.setValueAtTime(660, now + 0.16);
        }
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(status === 'ringing' ? 0.08 : 0.035, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.4);
      };
      beep();
      ringTimerRef.current = window.setInterval(beep, status === 'ringing' ? 1800 : 2800);
    } catch {
      // autoplay policy may block until interaction
    }
    return () => stopRingtone();
  }, [call?.callId, status]);

  // Auto-timeout unanswered outgoing calls after 45s
  useEffect(() => {
    if (!call || (status !== 'calling' && status !== 'ringing_remote')) return;
    const timeoutId = window.setTimeout(() => {
      if (statusRef.current === 'calling' || statusRef.current === 'ringing_remote') {
        const targets = call.isGroup
          ? (call.memberIds || []).filter((id) => id !== currentUserId && id !== '0')
          : [call.peerId];
        for (const tid of targets) {
          void onSendSignalRef.current({
            targetId: tid,
            ...(call.isGroup && call.groupId ? { groupId: call.groupId } : {}),
            callId: call.callId,
            kind: call.kind,
            signalType: 'hangup',
          }).catch(() => {});
        }
        cleanupAll();
        onEndRef.current(lang === 'en' ? 'No answer.' : 'Tidak ada jawaban.');
      }
    }, 45_000);
    return () => window.clearTimeout(timeoutId);
  }, [call?.callId, status, currentUserId, lang]);

  // Helpful notice when ICE negotiation takes >10s (common on strict Wi-Fi/mobile NAT)
  useEffect(() => {
    if (!call || status !== 'connecting') return;
    const id = window.setTimeout(() => {
      if (statusRef.current === 'connecting') {
        setSlowNotice(
          lang === 'en'
            ? 'Negotiating across networks… This may take a moment behind strict Wi-Fi/4G firewalls.'
            : 'Menghubungkan lintas jaringan… Jika memakai Wi-Fi/data berbeda yang ketat, koneksi bisa butuh beberapa detik lebih lama.'
        );
      }
    }, 10_000);
    return () => window.clearTimeout(id);
  }, [call?.callId, status, lang]);

  // Serialized FIFO handler for remote WebRTC signaling (prevents race inside setRemoteDescription/ICE)
  useEffect(() => {
    if (!call || !incomingSignal) return;
    const { fromId, signal } = incomingSignal;
    const myToken = sessionTokenRef.current;

    signalChainRef.current = signalChainRef.current
      .catch(() => {})
      .then(async () => {
        try {
          const activeCall = activeCallRef.current;
          if (!activeCall || sessionTokenRef.current !== myToken) return;
          if (signal.callId !== activeCall.callId || (!activeCall.isGroup && fromId !== activeCall.peerId)) {
            return;
          }

          if (signal.signalType === 'ringing') {
            if (offerRetryTimerRef.current !== null) {
              window.clearTimeout(offerRetryTimerRef.current);
              offerRetryTimerRef.current = null;
            }
            if (statusRef.current === 'calling') {
              setStatus('ringing_remote');
            }
            return;
          }

          if (signal.signalType === 'reject' || signal.signalType === 'hangup') {
            if (activeCall.isGroup) {
              clearDisconnectTimer(fromId);
              const pc = pcsRef.current.get(fromId);
              if (pc) {
                try {
                  pc.close();
                } catch {
                  // ignore
                }
                pcsRef.current.delete(fromId);
              }
              remoteStreamsRef.current.delete(fromId);
              setRemoteStreams((prev) => {
                const next = { ...prev };
                delete next[fromId];
                return next;
              });
              return;
            }
            cleanupAll();
            onEndRef.current(
              signal.signalType === 'reject'
                ? lang === 'en'
                  ? 'Call declined.'
                  : 'Panggilan ditolak.'
                : lang === 'en'
                  ? 'Call ended.'
                  : 'Panggilan selesai.'
            );
            return;
          }

          if (signal.signalType === 'offer' && signal.sdp) {
            if (statusRef.current === 'ringing') {
              // Update latest offer SDP from caller retry without disturbing the ringing UI
              latestOfferSdpRef.current = signal.sdp;
              return;
            }
            // If we already answered this caller and got a retry offer, avoid corrupting WebRTC state.
            const cachedAns = lastSentAnswerRef.current;
            if (
              activeCall.direction === 'incoming' &&
              cachedAns &&
              cachedAns.targetId === fromId
            ) {
              if (statusRef.current === 'connecting') {
                void onSendSignalRef.current({
                  targetId: fromId,
                  ...(activeCall.isGroup && activeCall.groupId ? { groupId: activeCall.groupId } : {}),
                  callId: activeCall.callId,
                  kind: activeCall.kind,
                  signalType: 'answer',
                  sdp: cachedAns.sdp,
                }).catch(() => {});
                return;
              }
              if (statusRef.current === 'connected' && signal.sdp === latestOfferSdpRef.current) {
                return;
              }
            }
            latestOfferSdpRef.current = signal.sdp;
            // Handle mid-call renegotiation / ICE restart or group mesh join
            let pc = pcsRef.current.get(fromId);
            if (!pc || pc.signalingState === 'closed') {
              const stream = await ensureLocalMedia(activeCall.kind, facing);
              if (sessionTokenRef.current !== myToken) return;
              pc = createPeerConnection(activeCall, fromId, stream, myToken);
            }
            await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
            await flushBufferedIce(fromId, pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await waitForIceGatheringComplete(pc, 1200);
            if (sessionTokenRef.current !== myToken) return;
            const finalAns = pc.localDescription?.sdp || answer.sdp || '';
            lastSentAnswerRef.current = { targetId: fromId, sdp: finalAns };
            await onSendSignalRef.current({
              targetId: fromId,
              ...(activeCall.isGroup && activeCall.groupId ? { groupId: activeCall.groupId } : {}),
              callId: activeCall.callId,
              kind: activeCall.kind,
              signalType: 'answer',
              sdp: finalAns,
            });
            return;
          }

          const pc = pcsRef.current.get(fromId);
          if (signal.signalType === 'answer' && pc && signal.sdp) {
            if (pc.signalingState === 'have-local-offer') {
              await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
              if (statusRef.current !== 'connected') setStatus('connecting');
              await flushBufferedIce(fromId, pc);
              if (
                pc.iceConnectionState === 'connected' ||
                pc.iceConnectionState === 'completed' ||
                pc.connectionState === 'connected'
              ) {
                setStatus('connected');
                setSlowNotice('');
                unlockRemoteAudio();
              }
            }
          } else if (signal.signalType === 'ice' && signal.candidate?.candidate) {
            const init: RTCIceCandidateInit = {
              candidate: signal.candidate.candidate,
              sdpMid: signal.candidate.sdpMid ?? undefined,
              sdpMLineIndex: signal.candidate.sdpMLineIndex ?? undefined,
            };
            if (pc && pc.remoteDescription) {
              await pc.addIceCandidate(init).catch(() => {});
            } else {
              const list = pendingIceMapRef.current.get(fromId) || [];
              if (list.length < 60) {
                list.push(init);
                pendingIceMapRef.current.set(fromId, list);
              }
            }
          }
        } catch {
          // ignore transient malformed signal
        } finally {
          onSignalConsumed();
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingSignal, call?.callId]);

  // Call duration timer
  useEffect(() => {
    if (status !== 'connected') return;
    const id = window.setInterval(() => setElapsed((prev) => prev + 1), 1000);
    return () => window.clearInterval(id);
  }, [status]);

  if (!call) return null;

  const acceptIncoming = async () => {
    const offerSdp = latestOfferSdpRef.current || call.remoteOfferSdp;
    if (!offerSdp) return;
    const myToken = sessionTokenRef.current;
    stopRingtone();
    setStatus('connecting');
    const stream = await ensureLocalMedia(call.kind, facing);
    if (sessionTokenRef.current !== myToken) {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const remoteTarget = call.isGroup ? call.fromId || call.peerId : call.peerId;
    const pc = createPeerConnection(call, remoteTarget, stream, myToken);
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
      await flushBufferedIce(remoteTarget, pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      // Embed gathered ICE candidates directly into the answer SDP for instant P2P connect!
      await waitForIceGatheringComplete(pc, 1500);
      if (sessionTokenRef.current !== myToken) {
        pc.close();
        return;
      }
      const finalAnswerSdp = pc.localDescription?.sdp || answer.sdp || '';
      lastSentAnswerRef.current = { targetId: remoteTarget, sdp: finalAnswerSdp };
      await onSendSignalRef.current({
        targetId: remoteTarget,
        ...(call.isGroup && call.groupId ? { groupId: call.groupId } : {}),
        callId: call.callId,
        kind: call.kind,
        signalType: 'answer',
        sdp: finalAnswerSdp,
      });
      localDescriptionSentRef.current.add(remoteTarget);
      await flushBufferedIce(remoteTarget, pc);
      const queued = queuedOutgoingIceRef.current.get(remoteTarget) || [];
      queuedOutgoingIceRef.current.delete(remoteTarget);
      for (const cand of queued.slice(-8)) {
        if (!cand.candidate || finalAnswerSdp.includes(cand.candidate)) continue;
        void onSendSignalRef.current({
          targetId: remoteTarget,
          ...(call.isGroup && call.groupId ? { groupId: call.groupId } : {}),
          callId: call.callId,
          kind: call.kind,
          signalType: 'ice',
          candidate: {
            candidate: cand.candidate,
            sdpMid: cand.sdpMid ?? null,
            sdpMLineIndex: cand.sdpMLineIndex ?? null,
          },
        }).catch(() => {});
      }
      // Retry answer up to 3 times while still in 'connecting' so caller never misses it!
      if (answerRetryTimerRef.current !== null) {
        window.clearTimeout(answerRetryTimerRef.current);
      }
      const scheduleAnswerRetry = (attempt: number) => {
        if (attempt > 3) return;
        answerRetryTimerRef.current = window.setTimeout(() => {
          if (sessionTokenRef.current !== myToken || statusRef.current !== 'connecting') return;
          void onSendSignalRef.current({
            targetId: remoteTarget,
            ...(call.isGroup && call.groupId ? { groupId: call.groupId } : {}),
            callId: call.callId,
            kind: call.kind,
            signalType: 'answer',
            sdp: finalAnswerSdp,
          }).catch(() => {});
          scheduleAnswerRetry(attempt + 1);
        }, 2400);
      };
      scheduleAnswerRetry(1);
      unlockRemoteAudio();
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : '';
      cleanupAll();
      onEndRef.current(
        msg || (lang === 'en' ? 'Failed to accept call.' : 'Gagal menerima panggilan.')
      );
    }
  };

  const hangupOrReject = () => {
    const sigType = status === 'ringing' ? 'reject' : 'hangup';
    const sendEndWithRetry = (
      payload: {
        targetId: string;
        groupId?: string;
        callId: string;
        kind: 'voice' | 'video';
        signalType: 'hangup' | 'reject';
      },
      attempt = 0
    ) => {
      void onSendSignalRef.current(payload).catch(() => {
        if (attempt < 1) {
          window.setTimeout(() => sendEndWithRetry(payload, attempt + 1), 300);
        }
      });
    };
    if (call.isGroup) {
      const targets = new Set<string>([
        ...(call.memberIds || []).filter((id) => id !== currentUserId && id !== '0'),
        ...Array.from(pcsRef.current.keys()),
      ]);
      if (call.fromId && call.fromId !== currentUserId) targets.add(call.fromId);
      targets.forEach((tid) => {
        sendEndWithRetry({
          targetId: tid,
          ...(call.groupId ? { groupId: call.groupId } : {}),
          callId: call.callId,
          kind: call.kind,
          signalType: sigType,
        });
      });
    } else {
      sendEndWithRetry({
        targetId: call.peerId,
        callId: call.callId,
        kind: call.kind,
        signalType: sigType,
      });
    }
    cleanupAll();
    onEndRef.current(
      sigType === 'reject'
        ? lang === 'en'
          ? 'Call declined.'
          : 'Panggilan ditolak.'
        : lang === 'en'
          ? 'Call ended.'
          : 'Panggilan selesai.'
    );
  };

  const toggleMute = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !muted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMuted(next);
  };

  const toggleCam = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !camOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setCamOff(next);
  };

  const flipCamera = async () => {
    const nextFacing = facing === 'user' ? 'environment' : 'user';
    setFacing(nextFacing);
    const oldStream = localStreamRef.current;
    if (!oldStream || call.kind !== 'video') return;
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
        audio: false,
      });
      const newTrack = nextStream.getVideoTracks()[0];
      if (!newTrack) return;
      for (const pc of pcsRef.current.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) await sender.replaceTrack(newTrack).catch(() => {});
      }
      oldStream.getVideoTracks().forEach((t) => {
        t.stop();
        oldStream.removeTrack(t);
      });
      oldStream.addTrack(newTrack);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = oldStream;
        playMediaSafe(localVideoRef.current);
      }
    } catch {
      // ignore if single-camera desktop
    }
  };

  const statusText =
    status === 'ringing'
      ? lang === 'en'
        ? call.isGroup
          ? `Incoming group ${call.kind} call…`
          : call.kind === 'video'
            ? 'Incoming video call…'
            : 'Incoming voice call…'
        : call.isGroup
          ? `Panggilan ${call.kind === 'video' ? 'video' : 'suara'} grup masuk…`
          : call.kind === 'video'
            ? 'Panggilan video masuk…'
            : 'Panggilan suara masuk…'
      : status === 'calling'
        ? lang === 'en'
          ? 'Calling…'
          : 'Memanggil…'
        : status === 'ringing_remote'
          ? lang === 'en'
            ? 'Ringing…'
            : 'Berdering…'
          : status === 'connecting'
            ? lang === 'en'
              ? 'Connecting encrypted stream…'
              : 'Menyambungkan saluran terenkripsi…'
            : formatDuration(elapsed);

  const remoteEntries = Object.entries(remoteStreams);
  const groupMemberTargets = call.isGroup
    ? Array.from(
        new Set([
          ...Object.keys(remoteStreams),
          ...(call.memberIds || []).filter((id) => id !== currentUserId && id !== '0').slice(0, 5),
        ])
      )
    : [];
  const totalVideoTiles = call.isGroup ? 1 + Math.max(1, groupMemberTargets.length) : 2;
  const gridColsClass =
    totalVideoTiles <= 2
      ? 'grid-cols-1 md:grid-cols-2'
      : totalVideoTiles <= 4
        ? 'grid-cols-1 sm:grid-cols-2'
        : 'grid-cols-2 lg:grid-cols-3';

  return (
    <div
      data-xz-call-media="true"
      className="fixed inset-0 z-[120] bg-[#041d17]/97 backdrop-blur-xl flex flex-col justify-between p-4 sm:p-6 gap-4 text-white select-none"
      role="dialog"
      aria-modal="true"
      aria-label={call.kind === 'video' ? 'Video Call' : 'Voice Call'}
      onClick={() => {
        if (status === 'connected') unlockRemoteAudio();
      }}
    >
      {/* Top Bar: P2P Badge + Group/Call Title + Live Timer */}
      <div className="relative z-30 flex flex-col items-center gap-2 pt-1 shrink-0">
        <div className="inline-flex items-center gap-2 text-[11px] font-bold tracking-wider uppercase px-3.5 py-1.5 rounded-full bg-[#062a24]/90 backdrop-blur-md border border-emerald-300/35 text-emerald-100 shadow-lg">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
          <span>{lang === 'en' ? 'P2P Encrypted (DTLS-SRTP)' : 'Terenkripsi P2P (DTLS-SRTP)'}</span>
        </div>
        <div className="flex items-center gap-2 text-center">
          {call.isGroup && <Users className="w-4 h-4 text-cyan-300" />}
          <span className="text-[15px] sm:text-[17px] font-extrabold text-white">{call.peerName}</span>
          <span className="text-[12.5px] font-semibold text-emerald-200/85">· {statusText}</span>
        </div>
        {mediaError && (
          <div className="mt-1 max-w-md text-xs bg-amber-500/20 border border-amber-300/40 text-amber-100 px-3.5 py-2 rounded-xl text-center">
            {mediaError}
          </div>
        )}
        {slowNotice && (
          <div className="mt-0.5 max-w-md text-[11.5px] bg-sky-500/20 border border-sky-300/35 text-sky-100 px-3.5 py-1.5 rounded-xl text-center">
            {slowNotice}
          </div>
        )}
        {audioBlocked && (
          <button
            type="button"
            onClick={unlockRemoteAudio}
            className="mt-1 inline-flex items-center gap-1.5 text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-white px-3.5 py-1.5 rounded-full shadow cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>{lang === 'en' ? 'Tap to enable audio' : 'Ketuk untuk aktifkan suara'}</span>
          </button>
        )}
      </div>

      {/* Center Stage: BALANCED Video Grid OR Balanced Voice Participant Grid */}
      {call.kind === 'video' ? (
        <div className={`relative z-20 flex-1 min-h-0 w-full max-w-[1280px] mx-auto grid gap-3 sm:gap-4 ${gridColsClass}`}>
          {/* Local Camera Tile — Equal 50/50 size with peer */}
          <div className="relative w-full h-full min-h-[200px] rounded-[24px] overflow-hidden bg-gradient-to-br from-[#06382c] to-[#082f49] border border-emerald-300/30 shadow-2xl flex items-center justify-center">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className={`absolute inset-0 w-full h-full object-cover scale-x-[-1] transition-opacity duration-200 ${
                !camOff && localReady ? 'opacity-100' : 'opacity-0'
              }`}
            />
            {(camOff || !localReady) && (
              <div className="relative z-10 flex flex-col items-center gap-4 p-6 text-center">
                <AvatarFrame frameId={currentUserFrame} size={86}>
                  <div className="w-[86px] h-[86px] rounded-full bg-gradient-to-br from-[#059669] to-[#0284c7] flex items-center justify-center text-3xl font-extrabold text-white border-2 border-white/40">
                    {(currentUserName[0] || '?').toUpperCase()}
                  </div>
                </AvatarFrame>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/80">
                  {camOff ? <VideoOff className="w-4 h-4" /> : null}
                  <span>
                    {listenOnly
                      ? lang === 'en'
                        ? 'Listen-only mode'
                        : 'Mode dengar saja'
                      : camOff
                        ? lang === 'en'
                          ? 'Camera off'
                          : 'Kamera dimatikan'
                        : status === 'ringing'
                          ? lang === 'en'
                            ? 'Answer to start camera'
                            : 'Angkat untuk menyalakan kamera'
                          : lang === 'en'
                            ? 'Opening camera…'
                            : 'Membuka kamera…'}
                  </span>
                </div>
              </div>
            )}
            <div className="pointer-events-none absolute left-3 bottom-3 z-20 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/20 text-white text-[12px] font-bold">
              <span className="w-2 h-2 rounded-full bg-cyan-300" />
              <span>{lang === 'en' ? `${currentUserName} (You)` : `${currentUserName} (Anda)`}</span>
            </div>
          </div>

          {/* Remote Peer Tile(s) — Equal 50/50 size */}
          {call.isGroup ? (
            groupMemberTargets.length > 0 ? (
              groupMemberTargets.map((mid) => (
                <RemoteVideoTile
                  key={mid}
                  stream={remoteStreams[mid]}
                  name={call.memberNames?.[mid] || `ID ${mid}`}
                  subtitle={remoteStreams[mid] ? undefined : statusText}
                  showVideo
                />
              ))
            ) : (
              <RemoteVideoTile
                name={call.peerName}
                subtitle={statusText}
                showVideo={false}
              />
            )
          ) : (
            <RemoteVideoTile
              stream={remoteEntries[0]?.[1]}
              name={call.peerName}
              frame={call.peerAvatarFrame}
              subtitle={statusText}
              showVideo
            />
          )}
        </div>
      ) : (
        /* Voice Call Stage (Balanced for both 1:1 & Group) */
        <div className="relative z-20 flex-1 min-h-0 w-full max-w-[960px] mx-auto flex items-center justify-center">
          {remoteEntries.map(([rid, stream]) => (
            <audio
              key={rid}
              autoPlay
              playsInline
              ref={(el) => {
                if (el && el.srcObject !== stream) {
                  el.srcObject = stream;
                  playMediaSafe(el);
                }
              }}
            />
          ))}
          {call.isGroup ? (
            <div className="w-full grid grid-cols-2 sm:grid-cols-3 gap-4 sm:gap-6">
              <div className="rounded-[24px] bg-white/8 border border-emerald-300/25 p-5 flex flex-col items-center gap-4">
                <AvatarFrame frameId={currentUserFrame} size={74}>
                  <div className="w-[74px] h-[74px] rounded-full bg-gradient-to-br from-[#059669] to-[#0284c7] flex items-center justify-center text-2xl font-extrabold text-white border-2 border-white/35">
                    {(currentUserName[0] || '?').toUpperCase()}
                  </div>
                </AvatarFrame>
                <div className="text-center">
                  <div className="text-sm font-extrabold truncate max-w-[140px]">
                    {lang === 'en' ? 'You' : 'Anda'}
                  </div>
                  <div className="text-[11px] text-emerald-200/80">
                    {listenOnly ? (lang === 'en' ? 'Listen only' : 'Dengar saja') : muted ? 'Mute' : 'Aktif'}
                  </div>
                </div>
              </div>
              {groupMemberTargets.map((mid) => {
                const connected = Boolean(remoteStreams[mid]);
                return (
                  <div
                    key={mid}
                    className={`rounded-[24px] border p-5 flex flex-col items-center gap-4 ${
                      connected ? 'bg-emerald-500/15 border-emerald-300/45' : 'bg-white/6 border-white/15'
                    }`}
                  >
                    <div className="relative p-2">
                      {!connected && <div className="absolute inset-0 rounded-full bg-emerald-400/15 animate-ping" />}
                      <div className="w-[74px] h-[74px] rounded-full bg-gradient-to-br from-[#0284c7] to-[#059669] flex items-center justify-center text-2xl font-extrabold text-white border-2 border-white/30">
                        {((call.memberNames?.[mid] || mid)[0] || '?').toUpperCase()}
                      </div>
                    </div>
                    <div className="text-center">
                      <div className="text-sm font-extrabold truncate max-w-[140px]">
                        {call.memberNames?.[mid] || `ID ${mid}`}
                      </div>
                      <div className="text-[11px] text-emerald-200/80">
                        {connected ? (lang === 'en' ? 'Connected' : 'Terhubung') : statusText}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-10 py-6">
              <div className="relative flex items-center justify-center p-6">
                {status !== 'connected' && (
                  <div className="absolute inset-0 rounded-full bg-emerald-400/18 animate-ping" />
                )}
                <AvatarFrame frameId={call.peerAvatarFrame} size={112}>
                  <div className="w-[112px] h-[112px] rounded-full bg-gradient-to-br from-[#0a8a62] to-[#0284c7] flex items-center justify-center text-4xl font-extrabold text-white shadow-xl border-2 border-white/35">
                    {(call.peerName[0] || '?').toUpperCase()}
                  </div>
                </AvatarFrame>
              </div>
              <div className="text-center pt-1">
                <div className="text-2xl sm:text-3xl font-extrabold tracking-tight">{call.peerName}</div>
                <div className="text-sm text-emerald-100/85 font-semibold mt-1.5">{statusText}</div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom Controls Dock */}
      <div className="relative z-30 flex items-center justify-center gap-3.5 sm:gap-4 pb-2 shrink-0">
        {status === 'ringing' ? (
          <>
            <button
              type="button"
              onClick={hangupOrReject}
              aria-label={lang === 'en' ? 'Decline call' : 'Tolak panggilan'}
              className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center shadow-xl transition cursor-pointer"
            >
              <PhoneOff className="w-7 h-7" />
            </button>
            <button
              type="button"
              onClick={() => void acceptIncoming()}
              aria-label={lang === 'en' ? 'Accept call' : 'Angkat panggilan'}
              className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-400 flex items-center justify-center shadow-xl transition cursor-pointer"
            >
              {call.kind === 'video' ? <Video className="w-7 h-7" /> : <Phone className="w-7 h-7" />}
            </button>
          </>
        ) : (
          <div className="inline-flex items-center gap-3 sm:gap-4 px-5 py-3 rounded-full bg-black/45 backdrop-blur-xl border border-white/15 shadow-2xl">
            <button
              type="button"
              onClick={toggleMute}
              disabled={listenOnly}
              aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
              className={`w-12 h-12 sm:w-13 sm:h-13 rounded-full flex items-center justify-center border transition cursor-pointer disabled:opacity-40 ${
                muted ? 'bg-white text-slate-900 border-white' : 'bg-white/15 hover:bg-white/25 text-white border-white/25'
              }`}
            >
              {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            {call.kind === 'video' && (
              <>
                <button
                  type="button"
                  onClick={toggleCam}
                  disabled={listenOnly}
                  aria-label={camOff ? 'Turn camera on' : 'Turn camera off'}
                  className={`w-12 h-12 sm:w-13 sm:h-13 rounded-full flex items-center justify-center border transition cursor-pointer disabled:opacity-40 ${
                    camOff ? 'bg-white text-slate-900 border-white' : 'bg-white/15 hover:bg-white/25 text-white border-white/25'
                  }`}
                >
                  {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                </button>
                <button
                  type="button"
                  onClick={() => void flipCamera()}
                  disabled={listenOnly}
                  aria-label="Flip camera"
                  className="w-12 h-12 sm:w-13 sm:h-13 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/25 flex items-center justify-center transition cursor-pointer disabled:opacity-40"
                >
                  <RefreshCw className="w-5 h-5" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={hangupOrReject}
              aria-label={lang === 'en' ? 'End call' : 'Akhiri panggilan'}
              className="w-14 h-14 sm:w-15 sm:h-15 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center shadow-xl transition cursor-pointer"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

/**
 * useLiveVoice — Gemini Live API audio bridge
 *
 * Connects to the backend /ws/live/{caseId} WebSocket which proxies to
 * Gemini Live API. Handles:
 *   - Mic capture → PCM16 → base64 → WS send
 *   - WS receive → PCM16 audio → AudioContext playback
 *   - Structured JSON event routing (grid_update, phase_change, etc.)
 */

import { useRef, useState, useCallback, useEffect } from 'react';

const WS_BASE = import.meta.env.VITE_WS_URL || 'ws://localhost:8000';

export function useLiveVoice({ caseId, onEvent }) {
  const [isConnected, setIsConnected] = useState(false);
  const [isMicActive, setIsMicActive] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false); // detective is speaking
  const [isNonInterruptible, setIsNonInterruptible] = useState(true);
  const [connectionError, setConnectionError] = useState(null);

  const wsRef = useRef(null);
  const audioCtxRef = useRef(null);
  const micStreamRef = useRef(null);
  const workletNodeRef = useRef(null);
  const sourceNodeRef = useRef(null);
  const playbackQueueRef = useRef([]);
  const isPlayingRef = useRef(false);
  const onEventRef = useRef(onEvent);

  // Keep callback ref fresh
  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  // ── Audio playback queue ──────────────────────────────────
  const getAudioContext = useCallback(() => {
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      audioCtxRef.current = new AudioContext({ sampleRate: 24000 });
    }
    return audioCtxRef.current;
  }, []);

  const playNextChunk = useCallback(() => {
    if (playbackQueueRef.current.length === 0) {
      isPlayingRef.current = false;
      setIsSpeaking(false);
      return;
    }

    isPlayingRef.current = true;
    setIsSpeaking(true);

    const { buffer, ctx } = playbackQueueRef.current.shift();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onended = playNextChunk;
    source.start();
  }, []);

  const enqueueAudio = useCallback((base64data) => {
    const ctx = getAudioContext();
    const rawBytes = Uint8Array.from(atob(base64data), c => c.charCodeAt(0));

    // Gemini Live returns PCM16 at 24kHz
    const samples = rawBytes.length / 2;
    const float32 = new Float32Array(samples);
    const dataView = new DataView(rawBytes.buffer);
    for (let i = 0; i < samples; i++) {
      float32[i] = dataView.getInt16(i * 2, true) / 32768.0;
    }

    const audioBuffer = ctx.createBuffer(1, samples, 24000);
    audioBuffer.copyToChannel(float32, 0);
    playbackQueueRef.current.push({ buffer: audioBuffer, ctx });

    if (!isPlayingRef.current) {
      playNextChunk();
    }
  }, [getAudioContext, playNextChunk]);

  const stopPlayback = useCallback(() => {
    playbackQueueRef.current = [];
    isPlayingRef.current = false;
    setIsSpeaking(false);
  }, []);

  // ── WebSocket connection ──────────────────────────────────
  const connect = useCallback((id) => {
    const targetId = id || caseId;
    if (!targetId) return;
    if (wsRef.current) wsRef.current.close();

    const ws = new WebSocket(`${WS_BASE}/ws/live/${targetId}`);
    wsRef.current = ws;

    ws.onopen = () => {
      setIsConnected(true);
      setConnectionError(null);
      console.log('[LiveVoice] Connected to backend Live WS');
    };

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'audio') {
        enqueueAudio(msg.data);
      } else if (msg.type === 'phase_change') {
        setIsNonInterruptible(msg.phase === 'B_narration');
        onEventRef.current?.(msg);
      } else {
        // Route all other events (grid_update, transcript, narration_progress, etc.)
        onEventRef.current?.(msg);
      }
    };

    ws.onclose = () => {
      setIsConnected(false);
      console.log('[LiveVoice] WS closed');
    };

    ws.onerror = (err) => {
      setConnectionError('Connection failed. Is the backend running?');
      console.error('[LiveVoice] WS error', err);
    };
  }, [caseId, enqueueAudio]);

  const disconnect = useCallback(() => {
    wsRef.current?.close();
    audioCtxRef.current?.close();
  }, []);

  // ── Mic capture ──────────────────────────────────────────
  const startMic = useCallback(async () => {
    if (isMicActive) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      micStreamRef.current = stream;

      const ctx = getAudioContext();
      await ctx.audioWorklet.addModule('/audio-processor.js');

      const source = ctx.createMediaStreamSource(stream);
      sourceNodeRef.current = source;

      const workletNode = new AudioWorkletNode(ctx, 'pcm16-processor');
      workletNodeRef.current = workletNode;

      workletNode.port.onmessage = (e) => {
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
        const int16 = new Int16Array(e.data.pcm16);
        const b64 = btoa(String.fromCharCode(...new Uint8Array(int16.buffer)));
        wsRef.current.send(JSON.stringify({ type: 'audio', data: b64 }));
      };

      source.connect(workletNode);
      workletNode.connect(ctx.destination); // needed to keep node alive (silent)
      setIsMicActive(true);
    } catch (err) {
      console.error('[LiveVoice] Mic error', err);
      setConnectionError('Microphone access denied.');
    }
  }, [isMicActive, getAudioContext]);

  const stopMic = useCallback(() => {
    workletNodeRef.current?.disconnect();
    sourceNodeRef.current?.disconnect();
    micStreamRef.current?.getTracks().forEach(t => t.stop());
    micStreamRef.current = null;
    workletNodeRef.current = null;
    sourceNodeRef.current = null;
    setIsMicActive(false);
  }, []);

  // ── Send text message ─────────────────────────────────────
  const sendText = useCallback((text) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'text', data: text }));
    }
  }, []);

  // ── Phase control ─────────────────────────────────────────
  const advancePhase = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      stopPlayback();
      wsRef.current.send(JSON.stringify({ type: 'phase_advance' }));
    }
  }, [stopPlayback]);

  const enterPhaseC = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'enter_phase_c' }));
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      disconnect();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    isConnected,
    isMicActive,
    isSpeaking,
    isNonInterruptible,
    connectionError,
    connect,
    disconnect,
    startMic,
    stopMic,
    sendText,
    advancePhase,
    enterPhaseC,
    stopPlayback,
  };
}

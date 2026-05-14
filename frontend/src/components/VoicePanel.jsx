import { useState } from 'react';

/**
 * VoicePanel — detective avatar + mic controls.
 * Used in Phase C investigation as the voice interaction widget.
 */
const VoicePanel = ({
  isMicActive = false,
  isSpeaking = false,
  isNonInterruptible = false,
  isConnected = false,
  lastTranscript = '',
  onStartMic,
  onStopMic,
  onSendText,
}) => {
  const [textInput, setTextInput] = useState('');

  const handleSend = () => {
    if (textInput.trim() && onSendText) {
      onSendText(textInput.trim());
      setTextInput('');
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') handleSend();
  };

  const micDisabled = isNonInterruptible || !isConnected;

  return (
    <div className="voice-panel glass-panel">
      <div className={`detective-avatar-ring ${isSpeaking ? 'speaking' : ''}`}>
        <div className="detective-avatar">
          <img
            src="/detective.png"
            alt="Detective"
            onError={(e) => { e.target.style.display = 'none'; }}
          />
          <div className="avatar-fallback">🕵️</div>
        </div>
      </div>

      <div className="voice-status-area">
        {isNonInterruptible ? (
          <p className="status-text muted">Narrating — please listen</p>
        ) : isSpeaking ? (
          <p className="status-text active">Detective is speaking…</p>
        ) : !isConnected ? (
          <p className="status-text muted">Connecting…</p>
        ) : (
          <p className="status-text">{lastTranscript || 'Waiting for your deduction…'}</p>
        )}

        <div className={`waveform ${isSpeaking || isMicActive ? 'active' : ''} ${isMicActive ? 'mic-active' : ''}`}>
          {[...Array(5)].map((_, i) => (
            <div key={i} className="bar" />
          ))}
        </div>
      </div>

      <div className="voice-controls-area">
        <button
          className={`mic-btn ${isMicActive ? 'recording' : ''} ${micDisabled ? 'disabled' : ''}`}
          onClick={isMicActive ? onStopMic : onStartMic}
          disabled={micDisabled}
          title={micDisabled ? (isNonInterruptible ? 'Wait for narration to finish' : 'Connecting…') : (isMicActive ? 'Stop mic' : 'Start mic')}
        >
          <span className="mic-icon">{isMicActive ? '⏹' : '🎙'}</span>
          <span>{isMicActive ? 'Stop' : 'Speak'}</span>
        </button>

        <div className="text-input-row">
          <input
            type="text"
            value={textInput}
            onChange={e => setTextInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Or type a deduction…"
            disabled={micDisabled}
            className="voice-text-input"
          />
          <button
            onClick={handleSend}
            disabled={!textInput.trim() || micDisabled}
            className="send-btn"
          >
            →
          </button>
        </div>
      </div>

      <div className={`connection-dot ${isConnected ? 'connected' : 'disconnected'}`} title={isConnected ? 'Connected' : 'Disconnected'} />
    </div>
  );
};

export default VoicePanel;

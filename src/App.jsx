import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import languages from './data/languageData.json';
import mantras from './data/mantraData.json';
import doomPhrases from './data/doomData.json';
import FlowerScene, { DURATION_SECONDS } from './three/FlowerScene';
import HanumanScene, { HANUMAN_DURATION } from './three/HanumanScene';
import DoomScene, { DOOM_DURATION } from './three/DoomScene';
import { TOTAL_SENTENCES } from './three/petalCoordinates';
import { TOTAL_MANTRAS } from './three/hanumanDepth';
import { TOTAL_DOOM_WORDS } from './three/doomDepth';
import CodePanel from './components/CodePanel';

function formatTimer(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const mins = String(Math.floor(s / 60)).padStart(2, '0');
  const secs = String(s % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

const FLOWER_PHASES = [
  { id: 0, label: 'bud', color: '#f472b6', seekTime: 4.5 },
  { id: 1, label: 'stem', color: '#4ade80', seekTime: 19.8 },
  { id: 2, label: 'bloom', color: '#fb7185', seekTime: 10.6 },
  { id: 3, label: 'petals', color: '#cbd5e1', seekTime: 15.2 },
];

const HANUMAN_PHASES = [
  { id: 0, label: 'aura', color: '#34d399', seekTime: 4.5 },
  { id: 1, label: 'dhyana', color: '#f59e0b', seekTime: 10.5 },
  { id: 2, label: 'ram', color: '#f87171', seekTime: 15.6 },
  { id: 3, label: 'tail', color: '#cbd5e1', seekTime: 21.0 },
];

const DOOM_PHASES = [
  { id: 0, label: 'aura', color: '#facc15', seekTime: 4.5 },
  { id: 3, label: 'cloak', color: '#4ade80', seekTime: 20.5 },
  { id: 1, label: 'armor', color: '#94a3b8', seekTime: 10.4 },
  { id: 2, label: 'mask', color: '#34d399', seekTime: 15.6 },
];

export default function App() {
  const [mode] = useState(() => {
    const param = new URLSearchParams(window.location.search).get('scene');
    if (param === 'flower' || param === 'hanuman' || param === 'doom') return param;
    if (window.__INITIAL_SCENE__) return window.__INITIAL_SCENE__;
    if (window.location.pathname.includes('sankat-mochan')) return 'hanuman';
    return 'doom';
  });
  const [isPlaying, setIsPlaying] = useState(true);
  const [autoCamera, setAutoCamera] = useState(true);
  const [showCode, setShowCode] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activePart, setActivePart] = useState(-1);
  const [seekSignal, setSeekSignal] = useState(null);
  const [progress, setProgress] = useState({ elapsed: 0, assemble: 0, bloom: 0 });
  const shellRef = useRef(null);

  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (!document.fullscreenElement && !isFullscreen) {
      setIsFullscreen(true);
      try {
        await (shellRef.current || document.documentElement).requestFullscreen?.();
      } catch {
        // Fallback to full-viewport CSS mode if browser blocks native fullscreen
      }
    } else {
      setIsFullscreen(false);
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen?.();
        } catch {
          // Ignore exit errors
        }
      }
    }
  }, [isFullscreen]);

  const isDoom = mode === 'doom';
  const isHanuman = mode === 'hanuman';
  const duration = isDoom ? DOOM_DURATION : isHanuman ? HANUMAN_DURATION : DURATION_SECONDS;
  const totalWords = isDoom ? TOTAL_DOOM_WORDS : isHanuman ? TOTAL_MANTRAS : TOTAL_SENTENCES;
  const items = isDoom ? doomPhrases : isHanuman ? mantras : languages;
  const phases = isDoom ? DOOM_PHASES : isHanuman ? HANUMAN_PHASES : FLOWER_PHASES;

  const handleProgress = useCallback((p) => {
    setProgress(p);
  }, []);

  const handleUserInteract = useCallback(() => {
    setAutoCamera(false);
  }, []);

  const handleReplay = () => {
    setSeekSignal({ time: 0, nonce: Date.now() });
    setAutoCamera(true);
    setIsPlaying(true);
    setActivePart(-1);
  };

  const handleJumpPhase = (phase) => {
    setActivePart(-1);
    setSeekSignal({ time: phase.seekTime, nonce: Date.now() });
    setAutoCamera(true);
  };

  const handleScrub = (e) => {
    const val = parseFloat(e.target.value);
    setSeekSignal({ time: val, nonce: Date.now() });
  };

  const primaryCount = useMemo(() => {
    const eased = Math.min(1, progress.assemble * 1.03);
    return Math.round(eased * totalWords);
  }, [progress.assemble, totalWords]);

  const secondaryCount = useMemo(() => {
    const eased = Math.min(1, progress.assemble * 1.25);
    return Math.max(1, Math.round(eased * items.length));
  }, [progress.assemble, items.length]);

  const timelinePhaseIdx = useMemo(() => {
    const t = progress.elapsed;
    if (isDoom) {
      if (t < 8.2) return 0;
      if (t < 12.6) return 1;
      if (t < 19.0) return 2;
      return 3;
    }
    if (isHanuman) {
      if (t < 8.2) return 0;
      if (t < 12.6) return 1;
      if (t < 19.0) return 2;
      return 3;
    }
    if (t < 8.3) return 0;
    if (t < 12.2) return 2;
    if (t < 18.8) return 3;
    if (t < 23.2) return 1;
    return 2;
  }, [progress.elapsed, isDoom, isHanuman]);

  const expandedCanvas = isFullscreen || !showCode;

  return (
    <div
      ref={shellRef}
      className={`app-shell ${isDoom ? 'theme-doom' : isHanuman ? 'theme-hanuman' : ''} ${
        expandedCanvas ? 'is-fullscreen' : ''
      }`}
    >
      <div className="showcase-stack">
        <div className="mac-window">
          <div className="viewport-area" onDoubleClick={toggleFullscreen}>
            {isDoom ? (
              <DoomScene
                phrases={doomPhrases}
                isPlaying={isPlaying}
                autoCamera={autoCamera}
                activePart={activePart}
                seekSignal={seekSignal}
                onProgress={handleProgress}
                onUserInteract={handleUserInteract}
              />
            ) : isHanuman ? (
              <HanumanScene
                mantras={mantras}
                isPlaying={isPlaying}
                autoCamera={autoCamera}
                activePart={activePart}
                seekSignal={seekSignal}
                onProgress={handleProgress}
                onUserInteract={handleUserInteract}
              />
            ) : (
              <FlowerScene
                languages={languages}
                isPlaying={isPlaying}
                autoCamera={autoCamera}
                activePart={activePart}
                seekSignal={seekSignal}
                onProgress={handleProgress}
                onUserInteract={handleUserInteract}
              />
            )}

            <div className="hud-counters">
              <div className="counter-block">
                <div className="counter-label">
                  {isDoom ? 'words' : isHanuman ? 'mantras' : 'sentences'}
                </div>
                <div className="counter-value">
                  <span className="val-main">{primaryCount.toLocaleString()}</span>
                  <span className="val-total"> / {totalWords.toLocaleString()}</span>
                </div>
              </div>
              <div className="counter-block">
                <div className="counter-label">
                  {isDoom ? 'regions' : isHanuman ? 'verses' : 'languages'}
                </div>
                <div className="counter-value">
                  <span className="val-main">{secondaryCount}</span>
                  <span className="val-total"> / {items.length}</span>
                </div>
              </div>
            </div>

            <div className="hud-actions">
              <button
                type="button"
                className={`hud-btn ${isPlaying ? 'is-on' : ''}`}
                onClick={() => setIsPlaying((p) => !p)}
              >
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <button type="button" className="hud-btn" onClick={handleReplay}>
                Replay
              </button>
              <button
                type="button"
                className={`hud-btn ${autoCamera ? 'is-on' : ''}`}
                onClick={() => setAutoCamera((a) => !a)}
                title="Toggle cinematic camera vs free mouse orbit/zoom"
              >
                {autoCamera ? 'Auto Cam' : 'Free Orbit'}
              </button>
              <button
                type="button"
                className={`hud-btn ${showCode && !isFullscreen ? 'is-on' : ''}`}
                onClick={() => {
                  if (isFullscreen) {
                    toggleFullscreen();
                    setShowCode(true);
                  } else {
                    setShowCode((s) => !s);
                  }
                }}
              >
                Code
              </button>
              <button
                type="button"
                className={`hud-btn ${isFullscreen ? 'is-on' : ''}`}
                onClick={toggleFullscreen}
                title="Toggle full screen (or double-click canvas)"
              >
                {isFullscreen ? 'Exit Full' : 'Full Screen'}
              </button>
            </div>

            <div className="hud-bottom">
              <div className="phase-legend">
                {phases.map((p) => {
                  const isActive = activePart === p.id || (activePart === -1 && timelinePhaseIdx === p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleJumpPhase(p)}
                      className={`phase-pill ${isActive ? 'is-active' : ''}`}
                    >
                      <span className="phase-dot" style={{ backgroundColor: p.color }} />
                      <span>{p.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="timeline-wrap">
                <input
                  type="range"
                  min={0}
                  max={duration}
                  step={0.05}
                  value={progress.elapsed}
                  onChange={handleScrub}
                  className="timeline-slider"
                  aria-label="Animation timeline"
                />
                <span className="timer-readout">{formatTimer(progress.elapsed)}</span>
              </div>
            </div>
          </div>
        </div>

        {!expandedCanvas && (
          <div className="pov-banner">
            {isDoom ? (
              <>
                pov: i wrote “Dr Doom” {TOTAL_DOOM_WORDS.toLocaleString()} times...
                <br />
                to reveal Doctor Doom
              </>
            ) : isHanuman ? (
              <>
                pov: i wrote “जय श्री राम” &amp; Hanuman Chalisa 32,000 times...
                <br />
                to reveal Sankat Mochan
              </>
            ) : (
              <>
                pov: i wrote “i love you” 22,000 times...
                <br />
                in 117 languages
              </>
            )}
          </div>
        )}

        {!expandedCanvas && (
          <CodePanel
            mode={mode}
            items={items}
            progress={progress.elapsed / duration}
          />
        )}
      </div>
    </div>
  );
}

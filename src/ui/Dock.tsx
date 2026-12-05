import { useEffect, useRef, useState } from 'react';
import { bassDb } from '../audio/engine';
import { SNIPPET_SECONDS } from '../audio/highlight.js';
import { selectedAlbum, useStore } from '../state/store';
import type { SpatialMode } from '../types';
import { AutoNext, Eject, Next, Pause, Play, Prev, Sliders } from './icons';
import { time, useProgressVar } from './shared';

const MODES: { id: SpatialMode; label: string; hint: string }[] = [
  { id: 'room', label: 'Spatial', hint: 'Sound comes from two speakers either side of the deck. Turn the view and it moves with you.' },
  { id: 'stereo', label: 'Stereo', hint: 'Plain stereo, no 3D processing.' },
];

export function Dock() {
  const s = useStore();
  const album = selectedAlbum(s);
  const track = album?.tracks[s.trackIndex];
  const [soundOpen, setSoundOpen] = useState(false);
  const caption = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useProgressVar(caption, track?.id);

  useEffect(() => {
    if (!soundOpen) return;
    const onDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setSoundOpen(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setSoundOpen(false); } };
    addEventListener('pointerdown', onDown);
    addEventListener('keydown', onKey, true);
    return () => { removeEventListener('pointerdown', onDown); removeEventListener('keydown', onKey, true); };
  }, [soundOpen]);

  const status = !album ? '' : !s.ready ? 'Cueing' : s.buffering ? 'Buffering' : s.playing ? 'Now playing' : 'Paused';

  return (
    <div className="dock-wrap" ref={root}>
      <div className="caption" ref={caption}>
        {track ? (
          <>
            <span className={`caption-tag mono ${s.playing && s.ready ? 'live' : ''}`}>{status}</span>
            <span className="caption-text">
              {track.title} <em>{time(track.highlight)}–{time(Math.min(track.duration, track.highlight + SNIPPET_SECONDS))}</em>
            </span>
            <i className="caption-bar" aria-hidden />
          </>
        ) : (
          <>
            <span className="caption-tag mono">Deck empty</span>
            <span className="caption-text">Each track plays its best 20 seconds.</span>
          </>
        )}
      </div>

      {soundOpen && (
        <div className="popover surface sound-pop" role="dialog" aria-label="Sound settings">
          <p className="pop-head mono"><span>Sound</span><span>{s.spatial === 'room' ? 'Best with headphones' : 'Any speakers'}</span></p>
          <div className="seg" role="radiogroup" aria-label="Output">
            {MODES.map((m) => (
              <button key={m.id} role="radio" aria-checked={s.spatial === m.id} title={m.hint} className={s.spatial === m.id ? 'on' : ''} onClick={() => s.setSpatial(m.id)}>
                {m.label}
              </button>
            ))}
          </div>
          <Slider label="Volume" value={s.volume} onChange={s.setVolume} reset={0.85} />
          <Slider label="Bass" value={s.bass} onChange={s.setBass} reset={0.5} center hint="Cut or boost the low end" format={(v) => { const db = bassDb(v); return db === 0 ? 'Flat' : `${db > 0 ? '+' : ''}${db} dB`; }} />
          <Slider label="Loudness" value={s.loudness} onChange={s.setLoudness} reset={0} hint="Lifts quiet parts so it sounds fuller and louder" format={(v) => (v < 0.01 ? 'Off' : String(Math.round(v * 100)))} />
          <p className="pop-sub mono">Vinyl character</p>
          <Slider label="Crackle" value={s.noise} onChange={s.setNoise} reset={0.6} hint="Hiss, ticks and pops from the groove" />
          <Slider label="Room echo" value={s.room} onChange={s.setRoom} reset={0.4} hint="How much of the listening room you hear" />
          <p className="pop-note">Double-tap a slider to reset it.</p>
        </div>
      )}

      <nav className="dock surface" aria-label="Player">
        <div className="group">
          <button className="tool icon" onClick={s.prev} disabled={!album} aria-label="Previous track"><Prev width={16} height={16} /></button>
          <button className={`tool icon play ${s.playing ? 'on' : ''}`} onClick={s.toggle} disabled={!album} aria-label={s.playing ? 'Pause' : 'Play'}>
            {s.playing ? <Pause width={16} height={16} /> : <Play width={16} height={16} />}
          </button>
          <button className="tool icon" onClick={s.next} disabled={!album} aria-label="Next track"><Next width={16} height={16} /></button>
        </div>
        <span className="sep" />
        <button className={`tool ${s.reel ? 'on' : ''}`} onClick={() => s.setReel(!s.reel)} aria-pressed={s.reel} title="Auto next: when a highlight ends, play the next track's">
          <AutoNext width={16} height={16} /> <span className="hide-sm">Auto next</span>
        </button>
        <button className={`tool ${soundOpen ? 'on' : ''}`} onClick={() => setSoundOpen((o) => !o)} aria-expanded={soundOpen} aria-label="Sound settings">
          <Sliders width={16} height={16} /> <span className="hide-sm">Sound</span>
        </button>
        <span className="sep" />
        <button className="tool icon" onClick={s.eject} disabled={!album} aria-label="Put the record away" title="Put the record away (Esc)">
          <Eject width={15} height={15} />
        </button>
      </nav>
    </div>
  );
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const pct = (v: number) => String(Math.round(v * 100));

/**
 * A slider driven by pointer events with pointer capture and `touch-action: none`,
 * so a finger drag on a phone is never taken over by page scrolling (which made
 * the native range input snap back). Tap anywhere on the track to jump there.
 */
function Slider({ label, value, onChange, hint, format = pct, center = false, reset }: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  hint?: string;
  format?: (v: number) => string;
  /** Fill from the middle (for a control whose middle is neutral, like bass). */
  center?: boolean;
  /** Double-tap / double-click goes back to this value. */
  reset?: number;
}) {
  const track = useRef<HTMLDivElement>(null);
  const lastTap = useRef(0);
  const setFrom = (x: number) => {
    const r = track.current!.getBoundingClientRect();
    let v = clamp01((x - r.left) / r.width);
    if (center && Math.abs(v - 0.5) < 0.025) v = 0.5; // a soft detent at flat
    onChange(Math.round(v * 100) / 100);
  };
  const from = center ? Math.min(value, 0.5) : 0;
  const width = center ? Math.abs(value - 0.5) : value;
  const step = (d: number) => onChange(Math.round(clamp01(value + d) * 100) / 100);

  return (
    <div className="slider">
      <span className="slider-head mono"><span>{label}</span><span>{format(value)}</span></span>
      {hint && <span className="slider-hint">{hint}</span>}
      <div
        ref={track}
        className={`slider-track ${center ? 'centered' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 100)}
        aria-valuetext={format(value)}
        style={{ '--v': value, '--a': from, '--w': width } as React.CSSProperties}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.focus({ preventScroll: true });
          const now = performance.now();
          if (reset !== undefined && now - lastTap.current < 300) { lastTap.current = 0; onChange(reset); return; }
          lastTap.current = now;
          setFrom(e.clientX);
        }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) setFrom(e.clientX); }}
        onKeyDown={(e) => {
          const big = e.shiftKey ? 0.1 : 0.01;
          const keys: Record<string, () => void> = {
            ArrowRight: () => step(big), ArrowUp: () => step(big),
            ArrowLeft: () => step(-big), ArrowDown: () => step(-big),
            PageUp: () => step(0.1), PageDown: () => step(-0.1),
            Home: () => onChange(0), End: () => onChange(1),
          };
          if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
        }}
      >
        <i className="slider-fill" />
        <b className="slider-thumb" />
      </div>
    </div>
  );
}

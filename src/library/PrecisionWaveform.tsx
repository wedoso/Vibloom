import { useMemo, useRef, useState } from "react";
import { usePlaybackPaint } from "../platform/usePlaybackPaint";
import { formatTime } from "./formatTime";

type WaveformProps = {
  peaks: number[];
  currentTime: number;
  duration: number;
  label: string;
  source: number;
  onSeek: (time: number) => void;
  onScrubStart: () => void;
  onScrub: (time: number) => void;
  onScrubEnd: (time: number) => void;
  playing: boolean;
  readTime: () => number;
};

export type WaveformControls = Pick<WaveformProps, "playing" | "readTime" | "onSeek" | "onScrubStart" | "onScrub" | "onScrubEnd">;

export default function PrecisionWaveform({
  peaks,
  currentTime,
  duration,
  label,
  source,
  onSeek,
  onScrubStart,
  onScrub,
  onScrubEnd,
  playing,
  readTime,
}: WaveformProps) {
  const host = useRef<HTMLDivElement>(null);
  const scrubbingRef = useRef(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
  const bars = useMemo(() => (peaks.length ? peaks : new Array(144).fill(0.12)).map((peak, index) => <i key={`${label}-${index}`} style={{ height: `${Math.max(8, peak * 100)}%` }} />), [peaks, label]);
  const safeDuration = Math.max(0, duration);
  const displayTime = Math.max(0, Math.min(safeDuration, isScrubbing ? scrubTime : currentTime));
  const progress = safeDuration > 0 ? displayTime / safeDuration : 0;
  usePlaybackPaint(playing, displayTime, readTime, position => {
    if (scrubbingRef.current || !host.current) return;
    const time = Math.max(0, Math.min(safeDuration, position));
    const percent = `${safeDuration > 0 ? time / safeDuration * 100 : 0}%`;
    const played = host.current.querySelector<HTMLElement>(".waveform-played");
    const cursor = host.current.querySelector<HTMLElement>("b");
    const input = host.current.querySelector<HTMLInputElement>(".waveform-seek");
    if (played) played.style.width = percent;
    if (cursor) cursor.style.left = percent;
    if (input) input.value = String(time);
  });

  const finishScrub = (time: number) => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    setIsScrubbing(false);
    setScrubTime(time);
    onScrubEnd(time);
  };

  const pointerTime = (element: HTMLInputElement, clientX: number) => {
    const bounds = element.getBoundingClientRect();
    const progress = bounds.width > 0 ? (clientX - bounds.left) / bounds.width : 0;
    return Math.max(0, Math.min(safeDuration, progress * safeDuration));
  };

  return (
    <div ref={host} className={`precision-waveform waveform-source-${source === 0 ? "a" : "b"} ${peaks.length ? "is-ready" : "is-loading"} ${isScrubbing ? "is-scrubbing" : ""}`}>
      <div className="waveform-bars">{bars}</div>
      <span className="waveform-played" style={{ width: `${Math.max(0, Math.min(100, progress * 100))}%` }} />
      <b style={{ left: `${Math.max(0, Math.min(100, progress * 100))}%` }} />
      {isScrubbing && <output className="waveform-time-bubble" style={{ left: `${Math.max(0, Math.min(100, progress * 100))}%` }}>{formatTime(displayTime, true)}</output>}
      <input
        className="waveform-seek"
        type="range"
        min="0"
        max={Math.max(safeDuration, 0.001)}
        step="0.001"
        value={displayTime}
        disabled={safeDuration <= 0}
        aria-label={`Seek ${label} waveform`}
        aria-valuetext={formatTime(displayTime, true)}
        onPointerDown={(event) => {
          if (safeDuration <= 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const time = pointerTime(event.currentTarget, event.clientX);
          scrubbingRef.current = true;
          setIsScrubbing(true);
          setScrubTime(time);
          onScrubStart();
          onScrub(time);
        }}
        onPointerMove={(event) => {
          if (!scrubbingRef.current) return;
          const time = pointerTime(event.currentTarget, event.clientX);
          setScrubTime(time);
          onScrub(time);
        }}
        onChange={(event) => {
          const time = Number(event.currentTarget.value);
          setScrubTime(time);
          if (scrubbingRef.current) onScrub(time);
          else onSeek(time);
        }}
        onPointerUp={(event) => finishScrub(pointerTime(event.currentTarget, event.clientX))}
        onPointerCancel={(event) => finishScrub(pointerTime(event.currentTarget, event.clientX))}
      />
    </div>
  );
}

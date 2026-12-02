import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { FileText } from "lucide-react";
import LyricsToolbar from "../LyricsToolbar";
import { validateLyricTiming, type LyricLine, type LyricTimingLine } from "../lrc";
import { usePlaybackPaint } from "../platform/usePlaybackPaint";

export default function LyricsPanel({ lines, currentTime, fileName, activeSource, onAttachLyrics, onRemoveLyrics, timing, onTiming, onExport, variant = "console", playing, readTime }: { lines: LyricLine[]; currentTime: number; fileName: string; activeSource: number; onAttachLyrics: () => void; onRemoveLyrics: () => void; timing?: LyricTimingLine[]; onTiming: () => void; onExport: (format: "lrc" | "txt") => void; variant?: "console" | "focus"; playing: boolean; readTime: () => number }) {
  const lineRefs = useRef<Array<HTMLParagraphElement | null>>([]);
  const viewportRef = useRef<HTMLDivElement>(null);
  const activeIndex = useMemo(() => {
    let result = -1;
    for (let index = 0; index < lines.length; index += 1) {
      if (lines[index].time <= currentTime + 0.03) result = index;
      else break;
    }
    return result;
  }, [currentTime, lines]);
  const activeLine = activeIndex >= 0 ? lines[activeIndex] : null;
  const nextTime = activeIndex >= 0 ? lines[activeIndex + 1]?.time : lines[0]?.time;
  const lineProgress = activeLine && nextTime && nextTime > activeLine.time
    ? Math.min(100, Math.max(0, ((currentTime - activeLine.time) / (nextTime - activeLine.time)) * 100))
    : activeLine ? 100 : 0;
  usePlaybackPaint(playing, currentTime, readTime, position => {
    const row = lineRefs.current[activeIndex];
    if (!row || !activeLine) return;
    const fill = nextTime && nextTime > activeLine.time ? Math.min(100, Math.max(0, (position - activeLine.time) / (nextTime - activeLine.time) * 100)) : 100;
    row.style.setProperty("--lyric-progress", `${fill}%`);
  });

  useEffect(() => {
    const viewport = viewportRef.current;
    const line = lineRefs.current[variant === "console" ? Math.max(0, activeIndex) : activeIndex];
    if (!viewport || !line) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const centerLine = (behavior: ScrollBehavior) => {
      const viewportBounds = viewport.getBoundingClientRect();
      const lineBounds = line.getBoundingClientRect();
      viewport.scrollTo({ behavior, top: viewport.scrollTop + lineBounds.top - viewportBounds.top + (lineBounds.height - viewportBounds.height) / 2 });
    };
    const behavior = reducedMotion ? "instant" : "smooth";
    const list = line.parentElement;
    if (variant !== "console" || !list) {
      centerLine(behavior);
      return;
    }
    const frame = requestAnimationFrame(() => centerLine(behavior));
    let width = viewport.clientWidth;
    let height = viewport.clientHeight;
    let listHeight = list.offsetHeight;
    let lineHeight = line.offsetHeight;
    const observer = new ResizeObserver(() => {
      if (width === viewport.clientWidth && height === viewport.clientHeight && listHeight === list.offsetHeight && lineHeight === line.offsetHeight) return;
      width = viewport.clientWidth;
      height = viewport.clientHeight;
      listHeight = list.offsetHeight;
      lineHeight = line.offsetHeight;
      centerLine("instant");
    });
    observer.observe(viewport);
    observer.observe(list);
    observer.observe(line);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [activeIndex, lines, variant]);

  const toolbar = <LyricsToolbar fileName={fileName} untimed={!lines.length} focus={variant === "focus"} lrcError={validateLyricTiming(timing ?? lines)} onEdit={onTiming} onReplace={onAttachLyrics} onRemove={onRemoveLyrics} onExport={onExport} />;
  if (!lines.length && timing !== undefined) {
    return <div className={`library-lyrics-empty lyrics-plain lyrics-variant-${variant}`}>
      {toolbar}<span className="lyrics-plain-summary">{timing.length} lines · Add timing to sync lyrics</span>
    </div>;
  }

  if (!lines.length) {
    return (
      <div className={`library-lyrics-empty lyrics-variant-${variant}`}>
        <FileText size={18} />
        <span>No lyrics attached</span>
        <button type="button" title="Choose an LRC or TXT file" onClick={onAttachLyrics}>Import lyrics</button>
      </div>
    );
  }

  return (
    <div className={`library-lyrics lyrics-variant-${variant} lyrics-source-${activeSource === 0 ? "a" : "b"}`} key={`${variant}:${fileName}`} aria-label={`Lyrics from ${fileName}`}>
      {toolbar}
      <div className="library-lyrics-viewport" ref={viewportRef}>
        <div className="library-lyrics-list">
          {lines.map((line, index) => (
            <p
              className={index === activeIndex ? "is-current" : index < activeIndex ? "is-past" : ""}
              key={`${line.time}-${index}`}
              ref={(node) => { lineRefs.current[index] = node; }}
              aria-current={index === activeIndex ? "true" : undefined}
              style={{
                "--lyric-index": Math.min(index, 9),
                ...(index === activeIndex ? { "--lyric-progress": `${lineProgress}%` } : {}),
              } as CSSProperties}
            >
              {line.text.split("\n").map((part, partIndex) => <span key={partIndex}>{part}</span>)}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}

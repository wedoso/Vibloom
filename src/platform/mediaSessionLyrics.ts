export type MediaLyric = { time: number; text: string };
const DEFAULT_ARTIST = "Vibloom";
const MAX_LYRIC_CHECK_MS = 100;
const MIN_LYRIC_CHECK_MS = 10;

function lyricIndex(lines: readonly MediaLyric[], time: number) {
  let low = 0, high = lines.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (lines[middle].time <= time + .03) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

export function mediaLyricArtist(lines: readonly MediaLyric[], time: number, duration: number) {
  if (!Number.isFinite(time) || time < 0 || duration > 0 && time >= duration) return DEFAULT_ARTIST;
  return lines[lyricIndex(lines, time)]?.text.trim() || DEFAULT_ARTIST;
}

/** Publish one lyric at a time through the existing Now Playing artist field.
 * This is metadata, not a Bluetooth lyrics protocol. Poll the audio clock even
 * when visual rendering is suspended; only write when the lyric changes. */
export function bindMediaSessionLyrics(metadata: Pick<MediaMetadata, "artist">, lines: readonly MediaLyric[], getTime: () => number, duration: number, playing: boolean, events: EventTarget = document, onChange: () => void = () => {}, onCheck?: (sample: { gapMs: number; lateMs: number; skippedLines: number; hidden: boolean; changed: boolean }) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined, disposed = false;
  let nextCheckAt = 0;
  let lastIndex: number | undefined, lastCheck = performance.now();
  const check = (continuous: boolean) => {
    if (disposed) return false;
    const time = getTime();
    const artist = mediaLyricArtist(lines, time, duration);
    const changed = metadata.artist !== artist;
    if (changed) { metadata.artist = artist; onChange(); }
    const index = lyricIndex(lines, time), now = performance.now();
    if (playing && lines.length) onCheck?.({
      gapMs: continuous ? Math.max(0, now - lastCheck) : 0,
      lateMs: continuous && lastIndex !== undefined && index > lastIndex ? Math.max(0, (time - lines[index].time) * 1000) : 0,
      skippedLines: continuous && lastIndex !== undefined ? Math.max(0, index - lastIndex - 1) : 0,
      hidden: (events as Document).visibilityState === "hidden", changed,
    });
    lastCheck = now; lastIndex = index;
    if (!playing || !lines.length) return changed;
    const next = lines[index + 1]?.time ?? duration;
    // A heartbeat or wake-up can pull a check forward without postponing an
    // already scheduled boundary. A seek changes the timeline, so re-arm it.
    const delay = Number.isFinite(time) && next > time
      ? Math.min(MAX_LYRIC_CHECK_MS, Math.max(MIN_LYRIC_CHECK_MS, (next - time - .03) * 1000))
      : MAX_LYRIC_CHECK_MS;
    const deadline = now + delay;
    if (continuous && timer !== undefined && nextCheckAt <= deadline) return changed;
    clearTimeout(timer);
    nextCheckAt = deadline;
    timer = setTimeout(() => { timer = undefined; check(true); }, delay);
    return changed;
  };
  const refresh = () => check(true);
  const refreshAfterSeek = () => check(false);
  events.addEventListener("visibilitychange", refresh);
  refreshAfterSeek();
  return {
    refresh,
    refreshAfterSeek,
    dispose() { disposed = true; clearTimeout(timer); events.removeEventListener("visibilitychange", refresh); },
  };
}

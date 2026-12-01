import OfflineStatus from "./platform/OfflineStatus";
import PlaybackHelp from "./platform/PlaybackHelp";
import { PlaybackDiagnostics, playbackIssueFor, type PlaybackStage } from "./platform/playbackDiagnostics";
import { downloadTrackLyrics } from "./platform/lyricExport";
import StyledSelect from "./StyledSelect";
import { librarySaveMessage } from "./platform/indexedLibraryRepository";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Database,
  FastForward,
  FileAudio,
  FolderOpen,
  HardDrive,
  Headphones,
  Library,
  ListMusic,
  Maximize2,
  Minimize2,
  Menu,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Rewind,
  ShieldCheck,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import {
  ChangeEvent,
  DragEvent,
  useCallback,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import Live2DStage from "./Live2DStage";
import { COMPANIONS, type CompanionId } from "./live2d/models";
import { desktopPlayerZoomOffset } from "./live2d/playerFraming";
import type { TrackRowHandlers } from "./library/TrackRow";
import LibraryDialog from "./library/LibraryDialog";
import LibraryImportDialog, { type ImportSummary } from "./library/LibraryImportDialog";
import LibraryWorkspace from "./library/LibraryWorkspace";
import LyricsPanel from "./library/LyricsPanel";
import PlayerWorkspace from "./library/PlayerWorkspace";
import { formatTime } from "./library/formatTime";
import { useLibraryShortcuts } from "./library/useLibraryShortcuts";
import BrandMark from "./BrandMark";
import UpdateControl from "./UpdateControl";
import ProcessingDialog from "./ProcessingDialog";
import { initialSettings, type MasteringSettings } from "./audio/mastering/settings";
import { useSoundPreview } from "./audio/mastering/useSoundPreview";
import TrackSelector from "./comparison/TrackSelector";
import { useComparisonWorkspace, type TransformKind } from "./comparison/useComparisonWorkspace";
import { EQ_PRESETS } from "./audio/eq/presets";
import { makeWaveformPeaks, readAudioFile } from "./audio/audioFiles";

import { SynchronizedAudioEngine } from "./audio/SynchronizedAudioEngine";
import { SILENT_VOCAL_POSE, type VocalPose } from "./audio/vocals/envelope";
import { useLibraryVocals } from "./audio/vocals/useLibraryVocals";
import { VocalJobStore, vocalJobKey } from "./audio/vocals/jobStore";
import { releaseIdleVocalWorkers } from "./audio/vocals/analyzeVocals";
import { useVocalPlaybackState } from "./audio/vocals/useVocalPlayback";
import { EMPTY_AUDIO_VISUAL, sampleAnalyser } from "./audioVisual";
import { APP_VERSION } from "./appVersion";
import {
  addAlbumTracks,
  albumForTrack,
  reorderAlbumTrack,
  comparisonCacheKey,
  comparisonsOf,
  withComparisons,
  isVocalAnalysisReady,
  isVocalAnalysisReference,
  clearVocalReference,
  createShuffleBag,
  reconcileShuffleBag,
  EMPTY_SESSION,
  LibrarySession,
  LibraryTrack,
  makeTrackFingerprint,
  migrateLibrarySnapshot,
  matchLyricFile,
  normalizeFileName,
  RepeatMode,
  withoutExtension,
  trackDisplayName,
  TRACK_DRAG_TYPE,
  type LibraryAlbum,
  type VocalAnalysis,
  type VocalAnalysisReference,
} from "./domain/library";
import { decodeLrc, parseLrc, parseLyricsFile, serializeLrc, serializeTxt, type LyricTimingLine } from "./lrc";
import LyricsTimingEditor from "./LyricsTimingEditor";
import { browserLibraryPlatform } from "./platform/browserLibraryPlatform";
import { filePickerPolicy } from "./platform/filePickerPolicy";
import type { LibraryPlatform, StorageState } from "./platform/libraryPlatform";
import { useMediaSession } from "./platform/useMediaSession";
import { useVisualActivity } from "./platform/useVisualActivity";
import { usePlaybackPaint } from "./platform/usePlaybackPaint";
import "./library.css";
import "./hong-xi-theme.css";

const SUPPORTED_AUDIO = /\.(mp3|wav|wave|m4a|aac|ogg|oga|flac|opus|webm|aiff|aif)$/iu;
const MAX_FILE_BYTES = 300 * 1024 * 1024;
const SOURCE_LEAD_SECONDS = 0.025;

type FileWithPath = File & { webkitRelativePath?: string };
type DroppedFileEntry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (success: (file: File) => void, error?: (reason: DOMException) => void) => void;
  createReader?: () => { readEntries: (success: (entries: DroppedFileEntry[]) => void, error?: (reason: DOMException) => void) => void };
};
type Workspace = "player" | "library";
type LoadStage = "idle" | "reading" | "decoding" | "caching";
type SceneTransitionDirection = "enter" | "workspace-player" | "workspace-library" | "focus-enter" | "focus-exit";

const droppedRelativePaths = new WeakMap<File, string>();

let sceneCoverTimer: number | null = null;
let sceneCleanupTimer: number | null = null;
let sceneTransitionFrame: number | null = null;
let sceneRevealFrame: number | null = null;

function withSceneTransition(update: () => void, direction: SceneTransitionDirection): Promise<void> {
  const commit = () => flushSync(update);
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    commit();
    return Promise.resolve();
  }
  const root = document.documentElement;
  if (sceneCoverTimer !== null) window.clearTimeout(sceneCoverTimer);
  if (sceneCleanupTimer !== null) window.clearTimeout(sceneCleanupTimer);
  if (sceneTransitionFrame !== null) window.cancelAnimationFrame(sceneTransitionFrame);
  if (sceneRevealFrame !== null) window.cancelAnimationFrame(sceneRevealFrame);
  root.classList.remove("is-scene-transitioning", "is-scene-covering", "is-scene-curtain-open", "is-scene-revealing");
  root.dataset.sceneTransition = direction;
  void root.offsetWidth;
  root.classList.add("is-scene-transitioning", "is-scene-covering");
  sceneTransitionFrame = window.requestAnimationFrame(() => {
    root.classList.add("is-scene-curtain-open");
    sceneTransitionFrame = null;
  });
  const cleanup = () => {
    root.classList.remove("is-scene-transitioning", "is-scene-covering", "is-scene-curtain-open", "is-scene-revealing");
    delete root.dataset.sceneTransition;
    sceneCoverTimer = null;
    sceneCleanupTimer = null;
    sceneRevealFrame = null;
  };
  return new Promise((resolve) => {
    sceneCoverTimer = window.setTimeout(() => {
      commit();
      const revealAfterSettledFrames = (frames: number) => {
        sceneRevealFrame = window.requestAnimationFrame(() => {
          if (frames > 1) {
            revealAfterSettledFrames(frames - 1);
            return;
          }
          root.classList.remove("is-scene-covering");
          root.classList.add("is-scene-revealing");
          sceneRevealFrame = null;
          resolve();
        });
      };
      revealAfterSettledFrames(4);
    }, 390);
    sceneCleanupTimer = window.setTimeout(cleanup, 1040);
  });
}

function PlaybackPosition({ time, duration, precise, playing, readTime, onSeek }: { time: number; duration: number; precise: boolean; playing: boolean; readTime: () => number; onSeek: (position: number) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null), dragging = useRef(false);
  usePlaybackPaint(playing, time, readTime, position => {
    if (input.current && !dragging.current) input.current.value = String(Math.min(position, Math.max(duration, 1)));
  });
  return <div className="transport-progress"><span>{formatTime(time, precise)}</span><input ref={input} aria-label="Playback position" type="range" min="0" max={Math.max(duration, 1)} step="0.001" value={Math.min(time, Math.max(duration, 1))}
    onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); dragging.current = true; }} onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }} onLostPointerCapture={() => { dragging.current = false; }} onBlur={() => { dragging.current = false; }}
    onChange={event => void onSeek(Number(event.target.value))} /><span>{formatTime(duration, precise)}</span></div>;
}

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** unit).toFixed(unit > 1 ? 1 : 0)} ${units[unit]}`;
}

function relativePathOf(file: FileWithPath) {
  return file.webkitRelativePath || droppedRelativePaths.get(file) || file.name;
}

function fileFromEntry(entry: DroppedFileEntry) {
  return new Promise<File>((resolve, reject) => {
    if (!entry.file) {
      reject(new DOMException("The dropped file could not be read.", "NotReadableError"));
      return;
    }
    entry.file(resolve, reject);
  });
}

function entriesFromDirectory(entry: DroppedFileEntry) {
  return new Promise<DroppedFileEntry[]>((resolve, reject) => {
    const reader = entry.createReader?.();
    if (!reader) {
      resolve([]);
      return;
    }
    const entries: DroppedFileEntry[] = [];
    const readBatch = () => reader.readEntries((batch) => {
      if (!batch.length) {
        resolve(entries);
        return;
      }
      entries.push(...batch);
      readBatch();
    }, reject);
    readBatch();
  });
}

async function filesFromDroppedEntry(entry: DroppedFileEntry, parentPath = ""): Promise<File[]> {
  const entryPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
  if (entry.isFile) {
    const file = await fileFromEntry(entry);
    droppedRelativePaths.set(file, entryPath);
    return [file];
  }
  if (!entry.isDirectory) return [];
  const children = await entriesFromDirectory(entry);
  const nested = await Promise.all(children.map((child) => filesFromDroppedEntry(child, entryPath)));
  return nested.flat();
}

async function filesFromDrop(dataTransfer: DataTransfer) {
  // Capture entries and fallback Files before the first await: browsers clear
  // the drag data store as soon as the drop handler returns.
  const entryItems: Array<DroppedFileEntry | File> = [];
  for (const item of Array.from(dataTransfer.items)) {
    if (item.kind !== "file") continue;
    const entry = (item as unknown as { webkitGetAsEntry?: () => DroppedFileEntry | null }).webkitGetAsEntry?.();
    if (entry) entryItems.push(entry);
    else { const file = item.getAsFile(); if (file) entryItems.push(file); }
  }
  if (!entryItems.length) return Array.from(dataTransfer.files);
  const nested = await Promise.all(entryItems.map((entry) => entry instanceof File ? [entry] : filesFromDroppedEntry(entry)));
  return nested.flat();
}

function sourceLabelFor(relativePath: string) {
  const parts = relativePath.split("/").filter(Boolean);
  return parts.length > 1 ? parts[0] : "Imported files";
}

function repeatLabel(mode: RepeatMode) {
  if (mode === "one") return "Repeat one";
  if (mode === "all") return "Repeat all";
  return "Repeat off";
}

function usePlaybackTitle(name: string, playing: boolean, count: number) {
  useEffect(() => {
    document.title = name ? `${playing ? "Playing" : "Ready"} · ${trackDisplayName(name)} — Vibloom` : count ? `Library · ${count} tracks — Vibloom` : "Vibloom — Local Live2D Music Player";
  }, [name, playing, count]);
}

export default function LibraryApp({ platform = browserLibraryPlatform }: { platform?: LibraryPlatform }) {
  const visualActive = useVisualActivity();
  const [pickerPolicy] = useState(() => filePickerPolicy(navigator, "webkitdirectory" in document.createElement("input")));
  const [tracks, setTracks] = useState<LibraryTrack[]>([]);
  const [albums, setAlbums] = useState<LibraryAlbum[]>([]);
  const [activeAlbumId, setActiveAlbumId] = useState("");
  const [browsingAlbums, setBrowsingAlbums] = useState(false);
  const activeAlbum = albums.find((album) => album.id === activeAlbumId);
  const tracksRef = useRef<LibraryTrack[]>([]);
  const [session, setSession] = useState<LibrarySession>({ ...EMPTY_SESSION });
  const sessionRef = useRef<LibrarySession>({ ...EMPTY_SESSION });
  const [restored, setRestored] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [mediaPositionRevision, setMediaPositionRevision] = useState(0);
  const [duration, setDuration] = useState(0);
  const [message, setMessage] = useState("Your library stays in this browser.");
  const [search, setSearch] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const [storageState, setStorageState] = useState<StorageState>({ usage: 0, quota: 0, persistent: false });
  const [cacheProgress, setCacheProgress] = useState(0);
  const [menuTrackId, setMenuTrackId] = useState("");
  const [focusMode, setFocusMode] = useState(false);
  const [workspace, setWorkspace] = useState<Workspace>("player");
  const [primaryLoad, setPrimaryLoad] = useState<{ stage: LoadStage; progress: number }>({ stage: "idle", progress: 0 });
  const [activeSource, setActiveSource] = useState(0);
  const [lastComparison, setLastComparison] = useState<{ rootId: string; slot: number } | null>(null);
  const [primaryPeaks, setPrimaryPeaks] = useState<number[]>([]);
  const [confirmAction, setConfirmAction] = useState<"cache" | "queue" | "reset" | null>(null);
  const [timingTrackId, setTimingTrackId] = useState("");
  const [dragging, setDragging] = useState(false);
  const [albumDrag, setAlbumDrag] = useState("");
  const [albumDrop, setAlbumDrop] = useState<{ id: string; edge: "before" | "after" } | null>(null);
  const albumDragRef = useRef<{ albumId: string; trackId: string } | null>(null);
  const [repairDrafts, setRepairDrafts] = useState<Record<string, string>>({});
  const [soundDrafts, setSoundDrafts] = useState<Record<string, MasteringSettings>>({});
  const [emptySound] = useState(initialSettings);
  const [processingDialog, setProcessingDialog] = useState<{ source: number; kind: TransformKind; identity: string } | null>(null);
  const [processingTarget, setProcessingTarget] = useState(1);
  const [processingError, setProcessingError] = useState("");
  const compareTargetRef = useRef(1);
  const filesInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const compareInputRef = useRef<HTMLInputElement>(null);
  const lyricsInputRef = useRef<HTMLInputElement>(null);
  const lyricsTargetTrackIdRef = useRef("");
  const importAlbumIdRef = useRef("");
  const importTriggerRef = useRef<HTMLButtonElement>(null);
  const libraryNavRef = useRef<HTMLButtonElement>(null);
  const libraryHeadingRef = useRef<HTMLHeadingElement>(null);
  const focusImportedLibrary = useRef(false);
  const importBusyRef = useRef(false);
  const readingDropRef = useRef(false);
  const focusModeRef = useRef(false);
  const workspaceRef = useRef<Workspace>("player");
  const runtimeFilesRef = useRef(new Map<string, File>());
  const reconnectModeRef = useRef(false);
  const [audioEngine] = useState(() => new SynchronizedAudioEngine());
  const [playbackDiagnostics] = useState(() => new PlaybackDiagnostics());
  const retryTargetRef = useRef<{ id: string; position: number } | null>(null);
  const frequencyDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const timeDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const loadedTrackIdRef = useRef("");
  const loadedTrackFingerprintRef = useRef("");
  const preloadingTrackIdRef = useRef("");
  const primaryLoadVersionRef = useRef(0);
  const mountedRef = useRef(true);
  const primaryReadRef = useRef<AbortController | null>(null);
  const playingRef = useRef(false);
  const playbackIntentVersionRef = useRef(0);
  const waveformScrubbingRef = useRef(false);
  const waveformScrubWasPlayingRef = useRef(false);
  const shuffleBagRef = useRef<string[]>([]);
  const shuffleCycleStartedRef = useRef(false);
  const animationFrameRef = useRef<number | null>(null);
  const lastCheckpointRef = useRef(0);
  const startTrackRef = useRef<(trackId: string, play?: boolean, resumeAt?: number) => Promise<boolean>>(async () => false);
  const endedRef = useRef<() => void>(() => undefined);
  const shortcutTogglePlayRef = useRef<() => Promise<void>>(async () => undefined);
  const audioVisualRef = useRef({ ...EMPTY_AUDIO_VISUAL });
  const vocalLevelRef = useRef<VocalPose>(SILENT_VOCAL_POSE);

  const tracksById = useMemo(() => new Map(tracks.map(track => [track.id, track])), [tracks]);
  const currentTrack = tracksById.get(session.currentTrackId) ?? null;
  const timingTrack = tracksById.get(timingTrackId) ?? null;
  const filteredTracks = useMemo(() => {
    const query = normalizeFileName(search);
    const album = albums.find((candidate) => candidate.id === activeAlbumId);
    const collected = album ? album.trackIds.flatMap((id) => { const track = tracksById.get(id); return track ? [track] : []; }) : tracks;
    if (!query) return collected;
    return collected.filter((track) => normalizeFileName(`${track.name} ${track.relativePath} ${track.sourceLabel}`).includes(query));
  }, [search, tracks, tracksById, albums, activeAlbumId]);
  const unavailableCount = tracks.filter((track) => track.availability === "reconnect" || track.availability === "missing").length;
  const patchTracks = useCallback((update: (current: LibraryTrack[]) => LibraryTrack[]) => {
    setTracks((current) => {
      const next = update(current);
      tracksRef.current = next;
      return next;
    });
  }, []);

  const [vocalJobs] = useState(() => new VocalJobStore(undefined, platform.vocalAnalyses));
  useEffect(() => () => { vocalJobs.dispose(); releaseIdleVocalWorkers(); }, [vocalJobs]);
  const jobsSnapshot = useSyncExternalStore(vocalJobs.subscribe, vocalJobs.getSnapshot);
  const [singingKeys, setSingingKeys] = useState<Set<string>>(() => new Set());
  const readRoot = useCallback(() => tracksRef.current.find(track => track.id === sessionRef.current.currentTrackId) ?? null, []);
  const readTracks = useCallback(() => tracksRef.current, []);
  const cacheEnabled = useCallback(() => sessionRef.current.cacheEnabled, []);
  const forgetVocals = useCallback((track: LibraryTrack, source: number) => {
    const key = vocalJobKey(track, source);
    const analysis = source === 0 ? track.vocalAnalysis : comparisonsOf(track).find(item => item.slot === source)?.vocalAnalysis;
    if (isVocalAnalysisReference(analysis)) void platform.vocalAnalyses?.remove(analysis.cacheKey).catch(() => undefined);
    vocalJobs.forget(key);
    setSingingKeys(current => { const next = new Set(current); next.delete(key); return next; });
  }, [vocalJobs, platform]);
  const selectAudible = useCallback((source: number) => {
    setActiveSource(source);
    if (source > 0) setLastComparison({ rootId: readRoot()?.id ?? "", slot: source });
  }, [readRoot]);
  const comparisons = useComparisonWorkspace({ rootId: currentTrack?.id ?? "", readRoot, readTracks, patchTracks, engine: audioEngine, platform, cacheEnabled, onMessage: setMessage, onSelect: selectAudible, forgetVocals });
  const remasterPreset = processingDialog ? repairDrafts[processingDialog.identity] ?? "default" : "default";
  const soundSettings = processingDialog ? soundDrafts[processingDialog.identity] ?? emptySound : emptySound;
  const soundPreview = useSoundPreview(audioEngine, comparisons.ensureBuffer, processingDialog?.identity ?? "", soundSettings, setProcessingError);
  useEffect(() => {
    const identities = new Set(tracks.flatMap(track => [`${track.id}:${track.fingerprint}`, ...comparisonsOf(track).map(item => `${track.id}:${item.id}`)]));
    const timer = window.setTimeout(() => {
      setSoundDrafts(current => Object.keys(current).some(key => !identities.has(key)) ? Object.fromEntries(Object.entries(current).filter(([key]) => identities.has(key))) : current);
      setRepairDrafts(current => Object.keys(current).some(key => !identities.has(key)) ? Object.fromEntries(Object.entries(current).filter(([key]) => identities.has(key))) : current);
    }, 0);
    return () => clearTimeout(timer);
  }, [tracks]);
  const recordComparison = comparisons.record;
  useEffect(() => {
    if (!processingDialog) return;
    const identity = `${currentTrack?.id}:${processingDialog.source === 0 ? currentTrack?.fingerprint : recordComparison(processingDialog.source)?.id}`;
    if (identity === processingDialog.identity) return;
    audioEngine.endPreview();
    const timer = window.setTimeout(() => setProcessingDialog(null), 0);
    return () => clearTimeout(timer);
  }, [audioEngine, currentTrack, processingDialog, recordComparison]);

  const comparisonSlots = Object.values(comparisons.slots).sort((a, b) => a.slot - b.slot);
  const comparisonReady = comparisonSlots.some(slot => slot.status === "ready");
  useEffect(() => {
    audioVisualRef.current = { ...audioVisualRef.current, source: activeSource, isComparing: comparisonReady };
  }, [activeSource, comparisonReady]);
  const comparisonVisible = comparisonSlots.length > 0;
  const expandedComparison = activeSource > 0 ? activeSource : lastComparison && lastComparison.rootId === currentTrack?.id && comparisons.slots[lastComparison.slot] ? lastComparison.slot : comparisonSlots[0]?.slot;
  const comparisonExpanded = comparisonVisible;
  useEffect(() => {
    const reset = () => { albumDragRef.current = null; setAlbumDrag(""); setAlbumDrop(null); };
    const outside = (event: globalThis.DragEvent) => { if (!(event.target instanceof Element) || !event.target.closest(".track-row[data-track-id]")) setAlbumDrop(null); };
    window.addEventListener("dragend", reset);
    window.addEventListener("drop", reset);
    window.addEventListener("blur", reset);
    window.addEventListener("dragover", outside);
    return () => { window.removeEventListener("dragend", reset); window.removeEventListener("drop", reset); window.removeEventListener("blur", reset); window.removeEventListener("dragover", outside); };
  }, []);
  const primaryDuration = duration || currentTrack?.duration || 0;
  const timelineDuration = Math.max(primaryDuration, ...comparisonSlots.map(slot => slot.duration), 0);
  const playbackAlbum = albumForTrack(albums, currentTrack?.id ?? "", session.playbackAlbumId);
  const audibleSource = soundPreview.preview && processingDialog ? processingDialog.source : activeSource;
  const activeDuration = audibleSource === 0 ? primaryDuration : comparisons.slots[audibleSource]?.duration ?? 0;
  const activeSourceEnded = activeDuration > 0 && currentTime >= activeDuration - .005 && currentTime < timelineDuration - .005;
  const activeKey = currentTrack ? vocalJobKey(currentTrack, audibleSource) : "";
  const activeAnalysis = jobsSnapshot[activeKey]?.analysis ?? (audibleSource === 0 ? currentTrack?.vocalAnalysis : comparisonsOf(currentTrack ?? { comparison: null } as LibraryTrack).find(item => item.slot === audibleSource)?.vocalAnalysis);
  const missingVocalReference = useCallback((reference: VocalAnalysisReference) => {
    if (clearVocalReference(tracksRef.current, reference.cacheKey) === tracksRef.current) return;
    vocalJobs.forgetReference(reference.cacheKey);
    patchTracks(current => clearVocalReference(current, reference.cacheKey));
    setMessage("Vocal timing is unavailable. Prepare vocals again.");
  }, [vocalJobs, patchTracks]);
  const vocalPlayback = useVocalPlaybackState(activeAnalysis, activeDuration, singingKeys.has(activeKey), platform.vocalAnalyses, missingVocalReference);
  const sampleVocals = vocalPlayback.sample;
  const readVocalPose = useCallback(() => playingRef.current && audioEngine.getContext()?.state === "running"
    ? sampleVocals(audioEngine.getPlaybackTime(), sessionRef.current.volume) : SILENT_VOCAL_POSE,
  [audioEngine, sampleVocals]);
  const { cancelAll: cancelTransforms, reset: resetComparisons } = comparisons;

  const patchSession = useCallback((patch: Partial<LibrarySession> | ((current: LibrarySession) => LibrarySession)) => {
    const current = sessionRef.current;
    const next = typeof patch === "function" ? patch(current) : { ...current, ...patch };
    if (next.shuffle && shuffleCycleStartedRef.current && (next.queue !== current.queue || next.currentTrackId !== current.currentTrackId)) {
      shuffleBagRef.current = reconcileShuffleBag(shuffleBagRef.current, current.queue, next.queue, next.currentTrackId);
    }
    // Queue actions and automatic advance can run before React renders again.
    sessionRef.current = next;
    setSession(next);
  }, []);

  const changeWorkspace = useCallback((nextWorkspace: Workspace) => {
    if (workspaceRef.current === nextWorkspace) {
      setLibraryOpen(false);
      return;
    }
    void withSceneTransition(() => {
      workspaceRef.current = nextWorkspace;
      setWorkspace(nextWorkspace);
      setLibraryOpen(false);
    }, nextWorkspace === "player" ? "workspace-player" : "workspace-library");
  }, []);

  const setFocusWithTransition = useCallback((nextFocusMode: boolean) => {
    if (focusModeRef.current === nextFocusMode) return;
    void withSceneTransition(() => {
      focusModeRef.current = nextFocusMode;
      setFocusMode(nextFocusMode);
    }, nextFocusMode ? "focus-enter" : "focus-exit");
  }, []);

  const toggleFocusMode = useCallback(() => {
    setFocusWithTransition(!focusModeRef.current);
  }, [setFocusWithTransition]);

  const refreshStorageState = useCallback(async () => {
    try {
      setStorageState(await platform.storage.readState());
    } catch {
      setStorageState({ usage: 0, quota: 0, persistent: false });
    }
  }, [platform]);

  useEffect(() => {
    const folderInput = folderInputRef.current as (HTMLInputElement & { webkitdirectory?: boolean }) | null;
    if (folderInput) folderInput.webkitdirectory = pickerPolicy.supportsDirectories;
  }, [pickerPolicy.supportsDirectories]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const storedSnapshot = await platform.repository.load();
        if (!storedSnapshot || cancelled) return;
        const snapshot = migrateLibrarySnapshot(storedSnapshot);
        const restoredTracks = await Promise.all(snapshot.tracks.map(async (storedTrack) => {
          const track: LibraryTrack = { ...storedTrack, comparison: storedTrack.comparison ?? null };
          const versions = await Promise.all(comparisonsOf(track).map(async item => {
            const file = item.persistence === "cached" ? await platform.audioFiles.get(comparisonCacheKey(track.id, item)) : null;
            return { ...item, availability: file ? "available" as const : "reconnect" as const, persistence: file ? "cached" as const : "indexed" as const };
          }));
          const cached = track.persistence === "cached" ? await platform.audioFiles.get(track.id) : null;
          return withComparisons({ ...track, availability: cached ? "available" as const : "reconnect" as const, persistence: cached ? "cached" as const : "indexed" as const }, versions);
        }));
        if (cancelled) return;
        tracksRef.current = restoredTracks;
        setTracks(restoredTracks);
        setAlbums(snapshot.albums);
        const nextSession = {
          ...EMPTY_SESSION,
          ...snapshot.session,
          cacheEnabled: snapshot.session.cacheEnabled,
        };
        sessionRef.current = nextSession;
        setSession(nextSession);
        setCurrentTime(nextSession.currentTime);
        setMessage(restoredTracks.length ? "Library restored. Press play or reconnect unavailable tracks." : "Your library stays in this browser.");
      } catch {
        setMessage("Storage is unavailable here. Session-only playback still works.");
      } finally {
        if (!cancelled) setRestored(true);
      }
      await refreshStorageState();
    })();
    return () => { cancelled = true; };
  }, [platform, refreshStorageState]);

  useEffect(() => {
    tracksRef.current = tracks;
  }, [tracks]);

  const fallbackSession = platform.repository.saveSession ? null : session;
  useEffect(() => {
    if (!restored) return;
    const timer = window.setTimeout(() => {
      const serializableTracks = tracks.map(track => withComparisons({ ...track, availability: track.persistence === "cached" ? "available" as const : "reconnect" as const }, comparisonsOf(track).map(item => ({ ...item, availability: item.persistence === "cached" ? "available" as const : "reconnect" as const }))));
      void platform.repository.save({ version: 3, tracks: serializableTracks, albums, session: sessionRef.current }).catch(error => {
        if (mountedRef.current && error?.name !== "AbortError") setMessage(librarySaveMessage(error, "Could not save changes in this mode."));
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [platform, restored, fallbackSession, tracks, albums]);

  useEffect(() => {
    if (!restored || !platform.repository.saveSession) return;
    const timer = window.setTimeout(() => {
      void platform.repository.saveSession!(session).catch(error => { if (mountedRef.current && error?.name !== "AbortError") setMessage(librarySaveMessage(error, "Could not save playback settings in this mode.")); });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [platform, restored, session]);

  const ensureAudioGraph = useCallback(async (resume = true) => {
    const context = await audioEngine.ensureGraph(resume, sessionRef.current.volume);
    if (!frequencyDataRef.current) {
      const analyser = audioEngine.getAnalyser(0);
      if (!analyser) throw new Error("Audio graph could not be created.");
      frequencyDataRef.current = new Uint8Array(analyser.frequencyBinCount);
      timeDataRef.current = new Uint8Array(analyser.fftSize);
    }
    return context;
  }, [audioEngine]);

  const getTimelineTime = useCallback(() => {
    return audioEngine.getPlaybackTime();
  }, [audioEngine]);

  const startPlayback = useCallback(async (time: number) => {
    retryTargetRef.current = { id: sessionRef.current.currentTrackId, position: time };
    let started: boolean;
    try { started = await audioEngine.play(time, SOURCE_LEAD_SECONDS, sessionRef.current.volume); }
    catch (error) {
      playbackDiagnostics.record("error", playbackIssueFor(error, "start"));
      playingRef.current = false; setIsPlaying(false);
      setMessage("Audio could not start. Open Playback status & help to retry."); return false;
    }
    if (!started) return false;
    playingRef.current = true; playbackDiagnostics.record("playing");
    setCurrentTime(time);
    setMediaPositionRevision(value => value + 1);
    setIsPlaying(true);
    return true;
  }, [audioEngine, playbackDiagnostics]);

  const pausePlayback = useCallback(() => {
    playbackIntentVersionRef.current += 1;
    const pausedAt = audioEngine.pause();
    playingRef.current = false;
    setCurrentTime(pausedAt);
    setIsPlaying(false);
    audioVisualRef.current = { ...audioVisualRef.current, isPlaying: false, transient: 0 };
    lastCheckpointRef.current = pausedAt; playbackDiagnostics.record("paused");
    patchSession({ currentTime: pausedAt });
  }, [audioEngine, patchSession, playbackDiagnostics]);

  const seekTo = useCallback(async (rawTime: number) => {
    const maxDuration = audioEngine.getMaxDuration();
    const nextTime = Math.max(0, Math.min(rawTime, maxDuration));
    audioEngine.setOffset(nextTime);
    setCurrentTime(nextTime);
    setMediaPositionRevision(value => value + 1);
    patchSession({ currentTime: nextTime });
    if (playingRef.current) await startPlayback(nextTime);
  }, [audioEngine, patchSession, startPlayback]);

  const previewWaveformSeek = useCallback((rawTime: number) => {
    const maxDuration = audioEngine.getMaxDuration();
    const nextTime = Math.max(0, Math.min(rawTime, maxDuration));
    audioEngine.setOffset(nextTime);
    setCurrentTime(nextTime);
    return nextTime;
  }, [audioEngine]);

  const beginWaveformScrub = useCallback(() => {
    if (waveformScrubbingRef.current) return;
    waveformScrubbingRef.current = true;
    waveformScrubWasPlayingRef.current = playingRef.current;
    if (playingRef.current) pausePlayback();
  }, [pausePlayback]);

  const finishWaveformScrub = useCallback(async (rawTime: number) => {
    const nextTime = previewWaveformSeek(rawTime);
    const shouldResume = waveformScrubWasPlayingRef.current;
    waveformScrubbingRef.current = false;
    waveformScrubWasPlayingRef.current = false;
    lastCheckpointRef.current = nextTime;
    patchSession({ currentTime: nextTime });
    if (shouldResume) await startPlayback(nextTime);
  }, [patchSession, previewWaveformSeek, startPlayback]);

  const resolveTrackFile = useCallback(async (track: LibraryTrack) => {
    const runtime = runtimeFilesRef.current.get(track.id);
    if (runtime) return runtime;
    if (track.persistence === "cached") return platform.audioFiles.get(track.id);
    return null;
  }, [platform]);

  const [vocalSelectionMode, setVocalSelectionMode] = useState(false);
  const [selectedVocalTracks, setSelectedVocalTracks] = useState<string[]>([]);
  const saveLibraryVocals = useCallback((source: LibraryTrack, analysis: VocalAnalysis) => {
    patchTracks((current) => current.map((track) => track.id === source.id && track.fingerprint === source.fingerprint ? { ...track, vocalAnalysis: analysis } : track));
    setSingingKeys(current => new Set(current).add(vocalJobKey(source)));
  }, [patchTracks]);
  const readLoadedOriginal = useCallback((track: LibraryTrack) => loadedTrackIdRef.current === track.id && loadedTrackFingerprintRef.current === track.fingerprint ? audioEngine.getBuffer(0) : null, [audioEngine]);
  const libraryVocals = useLibraryVocals(vocalJobs, resolveTrackFile, saveLibraryVocals, readLoadedOriginal);

  const startTrack = useCallback(async (trackId: string, play = true, resumeAt = 0) => {
    cancelTransforms();
    retryTargetRef.current = { id: trackId, position: resumeAt };
    playbackDiagnostics.record("preparing", null, "read");
    const playbackIntentVersion = playbackIntentVersionRef.current;
    const loadVersion = ++primaryLoadVersionRef.current;
    primaryReadRef.current?.abort();
    const readController = new AbortController(); primaryReadRef.current = readController;
    const valid = () => mountedRef.current && loadVersion === primaryLoadVersionRef.current;
    const track = tracksRef.current.find((candidate) => candidate.id === trackId);
    if (!track) return false;
    let buffer = readLoadedOriginal(track);
    const reused = !!buffer;
    let file: File | null;
    try { file = buffer ? null : await resolveTrackFile(track); }
    catch {
      if (valid()) { playbackDiagnostics.record("error", "read_failed", "read"); setMessage("The source file could not be read. Reconnect it from Playback status & help."); }
      return false;
    }
    if (!valid()) return false;
    if (!buffer && !file) {
      patchTracks((current) => current.map((candidate) => candidate.id === trackId ? { ...candidate, availability: "missing" } : candidate));
      playbackDiagnostics.record("error", "missing_file");
      setMessage(`Reconnect ${track.sourceLabel} to play ${trackDisplayName(track.name)}.`);
      return false;
    }
    if (loadedTrackIdRef.current && loadedTrackIdRef.current !== trackId) {
      setProcessingDialog(null); setProcessingError("");
      resetComparisons();
      setActiveSource(0);
      audioEngine.selectSourceImmediately(0);
    }
    playingRef.current = false;
    audioEngine.stop();
    setIsPlaying(false);
    setMessage(`Preparing · ${trackDisplayName(track.name)}`);
    setPrimaryLoad({ stage: "reading", progress: 0 });
    let playbackStage: PlaybackStage = "read";
    try {
      if (!buffer) {
        const context = await ensureAudioGraph(false);
        const arrayBuffer = await readAudioFile(file!, (progress) => {
          if (valid()) setPrimaryLoad({ stage: "reading", progress });
        }, readController.signal);
        if (!valid()) return false;
        setPrimaryLoad({ stage: "decoding", progress: 58 });
        playbackStage = "decode"; playbackDiagnostics.record("preparing", null, playbackStage);
        buffer = await context.decodeAudioData(arrayBuffer);
      }
    } catch (error) {
      if (!valid()) return false;
      playbackDiagnostics.record("error", playbackIssueFor(error, playbackStage), playbackStage);
      setPrimaryLoad({ stage: "idle", progress: 0 });
      setMessage("This track could not be decoded in the current browser.");
      return false;
    }
    if (!valid()) return false;
    audioEngine.setBuffer(0, buffer);
    loadedTrackIdRef.current = trackId;
    loadedTrackFingerprintRef.current = track.fingerprint;
    const safeTime = Math.min(Math.max(0, resumeAt), Math.max(0, buffer.duration - 0.05));
    audioEngine.setOffset(safeTime);
    const previous = sessionRef.current.currentTrackId;
    patchSession((current) => ({
      ...current,
      currentTrackId: trackId,
      currentTime: safeTime,
      history: previous && previous !== trackId ? [...current.history, previous].slice(-100) : current.history,
    }));
    patchTracks((current) => current.map((candidate) => candidate.id === trackId ? {
      ...candidate,
      availability: candidate.persistence === "cached" ? "available" : "session",
      duration: buffer.duration,
    } : candidate));
    setCurrentTime(safeTime);
    lastCheckpointRef.current = safeTime;
    setDuration(buffer.duration);
    if (!reused) setPrimaryPeaks(makeWaveformPeaks(buffer));
    setPrimaryLoad({ stage: "idle", progress: 100 });
    setMessage(`${play ? "Playing" : "Ready"} · ${trackDisplayName(track.name)}`);
    if (play && playbackIntentVersion === playbackIntentVersionRef.current) return startPlayback(safeTime);
    playbackDiagnostics.record("paused");
    return true;
  }, [audioEngine, cancelTransforms, resetComparisons, ensureAudioGraph, patchSession, patchTracks, resolveTrackFile, startPlayback, readLoadedOriginal, playbackDiagnostics]);

  useEffect(() => {
    startTrackRef.current = startTrack;
  }, [startTrack]);

  useEffect(() => {
    const trackId = session.currentTrackId;
    if (!restored || !trackId || playingRef.current) return;
    if (loadedTrackIdRef.current === trackId || preloadingTrackIdRef.current === trackId) return;
    const track = tracks.find((candidate) => candidate.id === trackId);
    if (!track || (track.availability !== "available" && track.availability !== "session")) return;
    preloadingTrackIdRef.current = trackId;
    void startTrack(trackId, false, session.currentTime).finally(() => {
      if (preloadingTrackIdRef.current === trackId) preloadingTrackIdRef.current = "";
    });
  }, [restored, session.currentTime, session.currentTrackId, startTrack, tracks]);

  const nextTrack = useCallback(async (natural = false) => {
    const current = sessionRef.current;
    if (!current.queue.length) return;
    // Replaying the loaded track must retain its buffers and in-flight vocal
    // analysis, including a one-item queue repeating in "all" mode.
    const playFromStart = (trackId: string) => loadedTrackIdRef.current === trackId && audioEngine.getBuffer(0)
      ? startPlayback(0)
      : startTrackRef.current(trackId, true, 0);
    if (natural && current.repeat === "one" && current.currentTrackId) {
      await playFromStart(current.currentTrackId);
      return;
    }
    let candidates: string[] = [];
    if (current.shuffle) {
      if (!shuffleBagRef.current.length) {
        if (shuffleCycleStartedRef.current && current.repeat !== "all") {
          if (playingRef.current) pausePlayback();
          setMessage("Shuffle cycle complete. Enable Repeat all to keep playing.");
          return;
        }
        shuffleBagRef.current = createShuffleBag(current.queue, current.currentTrackId);
        if (!shuffleBagRef.current.length && current.repeat === "all" && current.queue.includes(current.currentTrackId)) {
          shuffleBagRef.current = [current.currentTrackId];
        }
        shuffleCycleStartedRef.current = true;
      }
      candidates = [...shuffleBagRef.current];
    } else {
      const index = current.queue.indexOf(current.currentTrackId);
      candidates = index < 0 ? [...current.queue] : current.queue.slice(index + 1);
      if (current.repeat === "all") candidates.push(...current.queue.slice(0, Math.max(0, index + 1)));
    }
    for (const nextId of candidates) {
      if (current.shuffle) shuffleBagRef.current = shuffleBagRef.current.filter((id) => id !== nextId);
      if (await playFromStart(nextId)) return;
    }
    if (playingRef.current) pausePlayback();
    setMessage("Queue complete. Reconnect any unavailable tracks to include them.");
  }, [audioEngine, pausePlayback, startPlayback, setMessage]);

  useEffect(() => {
    endedRef.current = () => { void nextTrack(true); };
  }, [nextTrack]);

  const previousTrack = useCallback(async () => {
    const current = sessionRef.current;
    if (currentTime > 4 && current.currentTrackId) {
      await startTrack(current.currentTrackId, true, 0);
      return;
    }
    const previous = current.history.at(-1);
    if (!previous) return;
    patchSession({ history: current.history.slice(0, -1) });
    await startTrack(previous, true, 0);
  }, [currentTime, patchSession, startTrack]);

  useEffect(() => {
    if (!isPlaying) {
      audioVisualRef.current = { ...audioVisualRef.current, isPlaying: false, transient: 0 };
      if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
      return;
    }
    let lastUiTime = -Infinity;
    let backgroundTimer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (visualActive) animationFrameRef.current = requestAnimationFrame(tick);
      else backgroundTimer = setTimeout(() => tick(performance.now()), 25);
    };
    const tick = (now: number) => {
      if (!playingRef.current) return;
      const reference = getTimelineTime();
      const maxDuration = audioEngine.getMaxDuration();
      const nextTime = Math.min(reference, maxDuration);
      // Local playheads keep painting smoothly; page state needs only 10 Hz.
      if (visualActive && now - lastUiTime >= 100) {
        setCurrentTime(nextTime);
        lastUiTime = now;
      }
      sessionRef.current = { ...sessionRef.current, currentTime: nextTime };
      if (Math.abs(nextTime - lastCheckpointRef.current) >= 5) {
        lastCheckpointRef.current = nextTime;
        setSession(sessionRef.current);
      }
      const analyser = audioEngine.getAnalyser(audioEngine.audibleSource);
      const frequency = frequencyDataRef.current;
      const time = timeDataRef.current;
      if (visualActive && analyser && frequency && time) {
        audioVisualRef.current = sampleAnalyser(analyser, frequency, time, audioVisualRef.current, reference, audioEngine.audibleSource);
      }
      if (maxDuration > 0 && reference >= maxDuration - 0.025) {
        playingRef.current = false;
        audioEngine.markEnded(maxDuration);
        playbackDiagnostics.record("paused");
        setCurrentTime(maxDuration);
        setIsPlaying(false);
        if (!timingTrackId) endedRef.current();
        // A buffered repeat may resume within the same React batch. Keep a
        // frame scheduled; the effect cleanup cancels it if playback stays off.
        schedule();
        return;
      }
      schedule();
    };
    schedule();
    return () => {
      if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
      if (backgroundTimer !== null) clearTimeout(backgroundTimer);
    };
  }, [activeSource, audioEngine, getTimelineTime, isPlaying, timingTrackId, visualActive, playbackDiagnostics]);

  useEffect(() => () => {
    mountedRef.current = false;
    primaryReadRef.current?.abort(); primaryReadRef.current = null;
    primaryLoadVersionRef.current++; playbackIntentVersionRef.current++;
    platform.vocalAnalyses?.release();
    void audioEngine.close();
  }, [audioEngine, platform]);

  const handleImport = useCallback(async (fileList: FileList | File[], albumId = "") => {
    const files = Array.from(fileList) as FileWithPath[];
    if (!files.length || importBusyRef.current || !restored) return;
    importBusyRef.current = true;
    try {
      const enteringFromWelcome = tracksRef.current.length === 0;
      setImporting(true);
      setImportSummary(null);
      setImportOpen(false);
      const summary: ImportSummary = { accepted: 0, lyrics: 0, duplicates: 0, albumId, ignored: 0, errors: [] };
      const audioFiles = files.filter((file) => file.type.startsWith("audio/") || SUPPORTED_AUDIO.test(file.name));
      const lyricFiles = files.filter((file) => /\.(lrc|txt)$/iu.test(file.name));
      summary.ignored = files.length - audioFiles.length - lyricFiles.length;
      const candidates = lyricFiles.map((file) => ({ name: file.name, relativePath: relativePathOf(file), file }));
      const matchedLyrics = new Set<File>();
      const existingByFingerprint = new Map(tracksRef.current.map((track) => [track.fingerprint, track]));
      const peers = new Map(tracksRef.current.map((track) => [track.fingerprint, { name: track.name, relativePath: track.relativePath }]));
      for (const file of audioFiles) peers.set(makeTrackFingerprint(file), { name: file.name, relativePath: relativePathOf(file) });
      const matchingPeers = [...peers.values()];
      const attachImportedLyrics = async (track: LibraryTrack, path = track.relativePath) => {
        const candidate = matchLyricFile({ name: track.name, relativePath: path }, candidates, matchingPeers);
        if (!candidate) return track;
        matchedLyrics.add(candidate.file);
        if (candidate.file.size > 5 * 1024 * 1024) { summary.errors.push(`${candidate.name} is larger than 5 MB`); return track; }
        try {
          const parsed = parseLyricsFile(decodeLrc(await candidate.file.arrayBuffer()), candidate.name);
          summary.lyrics += 1;
          return { ...track, ...parsed, lyricMetadata: parsed.lyricMetadata, lyricsFileName: candidate.name };
        } catch {
          summary.errors.push(`${candidate.name} could not be parsed`);
          return track;
        }
      };
      const imported: LibraryTrack[] = [];
      let cacheThisImport = sessionRef.current.cacheEnabled;
      if (cacheThisImport && audioFiles.length) {
        await platform.storage.requestPersistence().catch(() => false);
        try {
          const storage = await platform.storage.readState();
          const availableBytes = Math.max(0, storage.quota - storage.usage);
          const requestedBytes = audioFiles.reduce((sum, file) => sum + file.size, 0);
          if (availableBytes > 0 && requestedBytes > availableBytes * 0.9) {
            cacheThisImport = false;
            summary.errors.push("Not enough browser storage to keep every imported track. They remain available for this session.");
          }
        } catch {
          // Storage estimates are best-effort; the individual cache write remains authoritative.
        }
      }

      const sortedAudioFiles = audioFiles.sort((a, b) => relativePathOf(a).localeCompare(relativePathOf(b), undefined, { numeric: true, sensitivity: "base" }));
      for (const [fileIndex, file] of sortedAudioFiles.entries()) {
        if (file.size > MAX_FILE_BYTES) {
          summary.errors.push(`${file.name} is larger than 300 MB`);
          continue;
        }
        const path = relativePathOf(file);
        const fingerprint = makeTrackFingerprint(file, path);
        const existing = existingByFingerprint.get(fingerprint);
        if (existing) {
          runtimeFilesRef.current.set(existing.id, file);
          let reconnected = { ...existing, comparison: existing.comparison ?? null, availability: existing.persistence === "cached" ? "available" as const : "session" as const };
          if (cacheThisImport && existing.persistence !== "cached") {
            try {
              await platform.audioFiles.put(existing.id, file);
              reconnected = { ...reconnected, persistence: "cached", availability: "available" };
            } catch {
              summary.errors.push(`${file.name} could not be kept for future visits.`);
            }
          }
          imported.push(await attachImportedLyrics(reconnected, path));
          summary.duplicates += 1;
          setCacheProgress(Math.round(((fileIndex + 1) / sortedAudioFiles.length) * 100));
          continue;
        }
        const track: LibraryTrack = await attachImportedLyrics({
          id: fingerprint,
          fingerprint,
          name: file.name,
          relativePath: path,
          sourceLabel: sourceLabelFor(path),
          size: file.size,
          lastModified: file.lastModified,
          duration: 0,
          availability: "session",
          persistence: "indexed",
          lyricsFileName: "",
          lyrics: [],
          comparison: null,
        });
        runtimeFilesRef.current.set(track.id, file);
        if (cacheThisImport) {
          try {
            await platform.audioFiles.put(track.id, file);
            track.persistence = "cached";
            track.availability = "available";
          } catch {
            summary.errors.push(`${file.name} could not be kept for future visits.`);
          }
        }
        imported.push(track);
        existingByFingerprint.set(fingerprint, track);
        summary.accepted += 1;
        setCacheProgress(Math.round(((fileIndex + 1) / sortedAudioFiles.length) * 100));
      }

      // A later drop of just TXT/LRC files can attach to already indexed songs.
      const lyricUpdates: LibraryTrack[] = [];
      for (const track of tracksRef.current) {
        if (imported.some((candidate) => candidate.id === track.id)) continue;
        const updated = await attachImportedLyrics(track);
        if (updated !== track) lyricUpdates.push(updated);
      }
      for (const file of lyricFiles) {
        if (!matchedLyrics.has(file)) {
          summary.ignored += 1;
          summary.errors.push(`${file.name}: no unique matching song. Use Attach lyrics on the intended song.`);
        }
      }
      const reconnecting = reconnectModeRef.current;
      const importedIds = imported.map((track) => track.id);
      const commitImport = () => {
        patchTracks((current) => {
          const byId = new Map(current.map((track) => [track.id, track]));
          if (reconnecting) {
            for (const [id, track] of byId) {
              if ((track.availability === "reconnect" || track.availability === "missing") && !imported.some((candidate) => candidate.id === id)) {
                byId.set(id, { ...track, availability: "missing" });
              }
            }
          }
          for (const track of imported) byId.set(track.id, track);
          for (const track of lyricUpdates) {
            const current = byId.get(track.id);
            if (current) byId.set(track.id, { ...current, lyrics: track.lyrics, lyricTiming: track.lyricTiming, lyricMetadata: track.lyricMetadata, lyricsFileName: track.lyricsFileName });
          }
          return [...byId.values()].sort((a, b) => a.relativePath.localeCompare(b.relativePath, undefined, { numeric: true, sensitivity: "base" }));
        });
        if (importedIds.length) {
          if (albumId && !reconnecting) setAlbums((current) => current.map((album) => album.id === albumId ? addAlbumTracks(album, importedIds) : album));
          patchSession((current) => ({
            ...current,
            queue: reconnecting ? current.queue.length ? current.queue : importedIds : [...new Set([...current.queue, ...importedIds])],
            currentTrackId: current.currentTrackId || importedIds[0],
          }));
        }
      };
      if (enteringFromWelcome && importedIds.length) await withSceneTransition(commitImport, "enter");
      else commitImport();
      if (importedIds.length) {
        if (reconnecting) setMessage(`${importedIds.length} tracks reconnected without changing the queue.`);
        else setMessage(`${importedIds.length} tracks indexed. Choose one or press Play all.`);
      }
      reconnectModeRef.current = false;
      setCacheProgress(0);
      await refreshStorageState();
      setImportSummary(summary);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not import these files. Please try again.");
    } finally {
      importBusyRef.current = false;
      reconnectModeRef.current = false;
      setImporting(false);
    }
  }, [patchSession, patchTracks, platform, refreshStorageState, restored, setImportSummary, setMessage]);

  function openImportedLibrary() {
    if (!importSummary || !tracks.length) { setImportSummary(null); return; }
    focusImportedLibrary.current = true;
    setActiveAlbumId(importSummary.albumId);
    setBrowsingAlbums(false);
    setSearch("");
    focusModeRef.current = false;
    setFocusMode(false);
    setImportSummary(null);
    changeWorkspace("library");
  }

  useEffect(() => {
    if (workspace !== "library" || importSummary || !focusImportedLibrary.current) return;
    focusImportedLibrary.current = false;
    libraryHeadingRef.current?.focus();
  }, [workspace, importSummary]);

  function handleFilesInput(event: ChangeEvent<HTMLInputElement>) {
    void handleImport(event.target.files ?? [], importAlbumIdRef.current);
    event.target.value = "";
  }

  function openFiles(reconnect = false) {
    importAlbumIdRef.current = reconnect || workspace !== "library" ? "" : activeAlbumId;
    reconnectModeRef.current = reconnect;
    if (importOpen) importTriggerRef.current?.focus({ preventScroll: true });
    setImportOpen(false);
    filesInputRef.current?.click();
  }

  function openFolder(reconnect = false) {
    if (pickerPolicy.isIOS && !pickerPolicy.supportsDirectories) {
      setMessage("Select the music and lyric files inside your folder. This browser cannot select a whole folder.");
      openFiles(reconnect);
      return;
    }
    importAlbumIdRef.current = reconnect || workspace !== "library" ? "" : activeAlbumId;
    reconnectModeRef.current = reconnect;
    if (importOpen) importTriggerRef.current?.focus({ preventScroll: true });
    setImportOpen(false);
    folderInputRef.current?.click();
  }

  function openLyricsPicker(trackId: string) {
    lyricsTargetTrackIdRef.current = trackId;
    setMenuTrackId("");
    lyricsInputRef.current?.click();
  }

  async function handleLyricsInput(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    const trackId = lyricsTargetTrackIdRef.current;
    event.target.value = "";
    if (!file || !trackId) return;
    if (pickerPolicy.isIOS && (!/\.(lrc|txt)$/iu.test(file.name) || file.size > 5 * 1024 * 1024)) {
      setMessage("Choose an LRC or TXT lyric file smaller than 5 MB.");
      return;
    }
    try {
      const parsed = parseLyricsFile(decodeLrc(await file.arrayBuffer()), file.name);
      const target = tracksRef.current.find((track) => track.id === trackId);
      patchTracks((current) => current.map((track) => track.id === trackId ? {
        ...track,
        lyrics: parsed.lyrics,
        lyricTiming: parsed.lyricTiming,
        lyricMetadata: parsed.lyricMetadata,
        lyricsFileName: file.name,
      } : track));
      setMessage(`Lyrics attached · ${target ? trackDisplayName(target.name) : file.name}`);
    } catch {
      setMessage("Choose a non-empty TXT file or a valid timestamped LRC file.");
    } finally {
      lyricsTargetTrackIdRef.current = "";
    }
  }

  async function openTimingEditor(trackId: string) {
    setMenuTrackId("");
    if (loadedTrackIdRef.current !== trackId) {
      if (!await startTrack(trackId, false, 0)) return;
    }
    patchTracks((current) => current.map((track) => track.id === trackId && !track.lyricTiming
      ? { ...track, lyricTiming: track.lyrics.map((line) => ({ ...line })) } : track));
    setTimingTrackId(trackId);
  }

  const saveTimedLyrics = useCallback((download: boolean, format: "lrc" | "txt" = "lrc") => {
    if (!timingTrack?.lyricTiming) return;
    try {
      const source = format === "txt" ? serializeTxt(timingTrack.lyricTiming) : serializeLrc(timingTrack.lyricTiming, timingTrack.lyricMetadata);
      const fileName = `${withoutExtension(timingTrack.lyricsFileName || timingTrack.name)}.${format}`;
      if (format === "lrc") {
        const lyrics = parseLrc(source).lines;
        patchTracks((current) => current.map((track) => track.id === timingTrack.id ? { ...track, lyrics, lyricsFileName: fileName } : track));
      }
      if (download) {
        const url = URL.createObjectURL(new Blob([source], { type: "text/plain;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setMessage(format === "txt" ? "TXT lyrics download started." : download ? "Synced lyrics saved · LRC download started." : "Synced lyrics saved.");
      if (!download) setTimingTrackId("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not export lyrics.");
    }
  }, [timingTrack, patchTracks, setMessage]);

  const exportCurrentLyrics = (format: "lrc" | "txt") => {
    if (!currentTrack) return;
    try { downloadTrackLyrics(currentTrack, format); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Lyrics could not be exported."); }
  };
  const retryPlayback = async () => {
    const target = retryTargetRef.current ?? { id: sessionRef.current.currentTrackId, position: audioEngine.getPlaybackTime() };
    audioEngine.resetGraph();
    return startTrack(target.id, true, target.position);
  };

  function removeTrackLyrics(trackId: string) {
    const target = tracksRef.current.find((track) => track.id === trackId);
    patchTracks((current) => current.map((track) => track.id === trackId ? {
      ...track,
      lyrics: [],
      lyricTiming: undefined,
      lyricMetadata: undefined,
      lyricsFileName: "",
    } : track));
    setMenuTrackId("");
    setMessage(`Lyrics removed · ${target ? trackDisplayName(target.name) : "track"}`);
  }

  async function handleDrop(event: DragEvent<HTMLElement>, albumId = activeAlbumId) {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    if (importBusyRef.current || readingDropRef.current || !restored) return;
    readingDropRef.current = true;
    reconnectModeRef.current = false;
    try {
      setImporting(true);
      const files = await filesFromDrop(event.dataTransfer);
      if (!files.length) {
        setMessage("This browser could not read that dropped folder. Use Choose a folder instead.");
        return;
      }
      await handleImport(files, albumId);
    } catch {
      setMessage("That folder could not be read. Check its permission or use Choose a folder.");
    } finally {
      readingDropRef.current = false;
      setImporting(false);
    }
  }

  function addTrackToAlbum(albumId: string, trackId: string) {
    if (!tracksRef.current.some((track) => track.id === trackId)) return;
    setAlbums((current) => current.map((album) => album.id === albumId ? addAlbumTracks(album, [trackId]) : album));
    setDragging(false);
    setMenuTrackId("");
    setMessage("Song added to album.");
  }

  function previewAlbumDrop(event: DragEvent<HTMLElement>, targetId: string) {
    const drag = albumDragRef.current;
    if (!activeAlbum || drag?.albumId !== activeAlbum.id || !event.dataTransfer.types.includes(TRACK_DRAG_TYPE)) return;
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = "move";
    if (drag.trackId === targetId) { setAlbumDrop(null); return; }
    const bounds = event.currentTarget.getBoundingClientRect();
    const edge = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    setAlbumDrop(current => current?.id === targetId && current.edge === edge ? current : { id: targetId, edge });
  }

  function dropAlbumTrack(event: DragEvent<HTMLElement>, targetId: string) {
    const drag = albumDragRef.current;
    if (!activeAlbum || drag?.albumId !== activeAlbum.id || !event.dataTransfer.types.includes(TRACK_DRAG_TYPE)) return;
    event.preventDefault(); event.stopPropagation();
    if (event.dataTransfer.getData(TRACK_DRAG_TYPE) !== drag.trackId) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const edge = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    setAlbums(current => current.map(album => album.id === activeAlbum.id ? reorderAlbumTrack(album, drag.trackId, targetId, edge) : album));
    albumDragRef.current = null; setAlbumDrag(""); setAlbumDrop(null);
    if (drag.trackId !== targetId) setMessage("Album order saved.");
  }

  const playAll = useCallback(async (shuffle = false) => {
    const ids = filteredTracks.filter((track) => track.availability === "available" || track.availability === "session").map((track) => track.id);
    if (!ids.length) return;
    patchSession((current) => ({ ...current, queue: ids, shuffle, history: [], playbackAlbumId: activeAlbumId }));
    shuffleBagRef.current = shuffle ? createShuffleBag(ids, "") : [];
    shuffleCycleStartedRef.current = shuffle;
    const first = shuffle ? shuffleBagRef.current.shift() ?? ids[0] : ids[0];
    await startTrack(first, true, 0);
  }, [filteredTracks, patchSession, startTrack, activeAlbumId]);

  function playLibraryTrack(trackId: string) {
    patchSession({ playbackAlbumId: activeAlbum?.trackIds.includes(trackId) ? activeAlbum.id : "" });
    return startTrack(trackId, true, 0);
  }

  async function togglePlay() {
    const primaryBuffer = audioEngine.getBuffer(0);
    if (primaryBuffer && loadedTrackIdRef.current === sessionRef.current.currentTrackId) {
      if (playingRef.current) pausePlayback();
      else {
        const maxDuration = audioEngine.getMaxDuration();
        const startAt = audioEngine.currentOffset >= maxDuration - 0.01 ? 0 : audioEngine.currentOffset;
        await startPlayback(startAt);
      }
      return;
    }
    const trackId = sessionRef.current.currentTrackId || sessionRef.current.queue[0] || tracksRef.current[0]?.id;
    if (trackId) await startTrack(trackId, true, sessionRef.current.currentTime);
  }

  useMediaSession({
    enabled: !!currentTrack,
    trackId: currentTrack ? `${currentTrack.id}:${activeSource}` : undefined,
    positionRevision: mediaPositionRevision,
    title: currentTrack ? trackDisplayName(activeSource > 0 ? comparisons.slots[activeSource]?.name ?? currentTrack.name : currentTrack.name) : "",
    album: currentTrack?.sourceLabel ?? "",
    isPlaying,
    duration: timelineDuration,
    position: isPlaying ? Math.floor(currentTime) : currentTime,
  }, {
    play: async () => { if (!playingRef.current) await togglePlay(); },
    pause: pausePlayback,
    next: async () => { if (!timingTrackId) await nextTrack(false); },
    previous: async () => { if (!timingTrackId) await previousTrack(); },
    seek: seekTo,
    getTime: getTimelineTime,
    isAdvancing: () => audioEngine.isOutputAdvancing(),
    onError: () => { retryTargetRef.current = { id: sessionRef.current.currentTrackId, position: audioEngine.getPlaybackTime() }; playbackDiagnostics.record("error", "media_control"); setMessage("System playback control failed. Try playing again from Vibloom."); },
  });

  function cycleRepeat() {
    const next: RepeatMode = session.repeat === "off" ? "all" : session.repeat === "all" ? "one" : "off";
    patchSession({ repeat: next });
    setMessage(repeatLabel(next));
  }

  function toggleShuffle() {
    const next = !session.shuffle;
    shuffleBagRef.current = next ? createShuffleBag(session.queue, session.currentTrackId) : [];
    shuffleCycleStartedRef.current = next;
    patchSession({ shuffle: next });
    setMessage(next ? "Shuffle enabled · no repeats this cycle" : "Playing in queue order");
  }

  function addPlayNext(trackId: string) {
    if (sessionRef.current.shuffle && !shuffleCycleStartedRef.current) {
      shuffleBagRef.current = createShuffleBag(sessionRef.current.queue, sessionRef.current.currentTrackId);
      shuffleCycleStartedRef.current = true;
    }
    patchSession((current) => {
      const queue = current.queue.filter((id) => id !== trackId);
      const index = Math.max(0, queue.indexOf(current.currentTrackId));
      queue.splice(index + 1, 0, trackId);
      return { ...current, queue };
    });
    if (sessionRef.current.shuffle && trackId !== sessionRef.current.currentTrackId) {
      shuffleBagRef.current = [trackId, ...shuffleBagRef.current.filter(id => id !== trackId)];
      shuffleCycleStartedRef.current = true;
    }
    setMessage("Added as next track.");
    setMenuTrackId("");
  }

  function appendQueue(trackId: string) {
    patchSession((current) => ({ ...current, queue: current.queue.includes(trackId) ? current.queue : [...current.queue, trackId] }));
    setMessage("Added to queue.");
    setMenuTrackId("");
  }

  function reorderQueue(trackId: string, direction: -1 | 1) {
    patchSession((current) => {
      const queue = [...current.queue];
      const index = queue.indexOf(trackId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= queue.length) return current;
      [queue[index], queue[target]] = [queue[target], queue[index]];
      return { ...current, queue };
    });
  }

  function moveQueueTrack(draggedId: string, targetId: string) {
    if (!draggedId || draggedId === targetId) return;
    patchSession((current) => {
      const queue = current.queue.filter((id) => id !== draggedId);
      const target = queue.indexOf(targetId);
      queue.splice(Math.max(0, target), 0, draggedId);
      return { ...current, queue };
    });
  }

  async function cacheAvailableTracks() {
    patchSession({ cacheEnabled: true });
    await platform.storage.requestPersistence().catch(() => false);
    let completed = 0;
    try {
      const available = tracksRef.current.filter(track => runtimeFilesRef.current.has(track.id) && track.persistence !== "cached");
      for (const track of available) {
        await platform.audioFiles.put(track.id, runtimeFilesRef.current.get(track.id)!);
        patchTracks(current => current.map(candidate => candidate.id === track.id ? { ...candidate, persistence: "cached", availability: "available" } : candidate));
        setCacheProgress(Math.round(++completed / Math.max(available.length, 1) * 100));
      }
      completed += await comparisons.cacheFiles();
      setMessage(`${completed} tracks kept on this device. Automatic caching is on.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not cache audio."); }
    finally { setCacheProgress(0); await refreshStorageState(); }
  }

  async function clearAudioCache() {
    cancelTransforms();
    await comparisons.preserveCachedFiles();
    await platform.audioFiles.clear();
    patchTracks(current => current.map(track => ({ ...track, persistence: "indexed", availability: runtimeFilesRef.current.has(track.id) ? "session" : "reconnect" })));
    comparisons.updateCacheStatus(false);
    patchSession({ cacheEnabled: false });
    await refreshStorageState(); setStorageOpen(false); setConfirmAction(null);
    setMessage("Cached audio cleared. Playlists and lyrics were kept.");
  }

  async function toggleTrackCache(track: LibraryTrack) {
    try {
      if (track.persistence === "cached") {
        cancelTransforms();
        await comparisons.preserveCachedFiles(track.id);
        await platform.audioFiles.remove(track.id);
        for (const item of comparisonsOf(track)) await platform.audioFiles.remove(comparisonCacheKey(track.id, item));
        patchTracks(current => current.map(candidate => candidate.id === track.id ? { ...candidate, persistence: "indexed", availability: runtimeFilesRef.current.has(track.id) ? "session" : "reconnect" } : candidate));
        comparisons.updateCacheStatus(false, track.id);
        setMessage("Cached audio removed; library entries remain.");
      } else {
        const file = runtimeFilesRef.current.get(track.id);
        if (!file) { setMessage("Reconnect this track before keeping it on the device."); return; }
        await platform.audioFiles.put(track.id, file);
        patchTracks(current => current.map(candidate => candidate.id === track.id ? { ...candidate, persistence: "cached", availability: "available" } : candidate));
        await comparisons.cacheFiles(track.id);
        setMessage("Track and connected versions kept on this device.");
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not update cached audio."); }
    finally { setMenuTrackId(""); await refreshStorageState(); }
  }

  function releaseLoadedAudio() {
    primaryReadRef.current?.abort(); primaryReadRef.current = null;
    setProcessingDialog(null);
    setProcessingError("");
    resetComparisons();
    primaryLoadVersionRef.current += 1;
    loadedTrackIdRef.current = "";
    loadedTrackFingerprintRef.current = "";
    preloadingTrackIdRef.current = "";
    playingRef.current = false;
    audioEngine.stop();
    audioEngine.setBuffer(0, null);
    audioEngine.setOffset(0);
    audioEngine.selectSourceImmediately(0);
    setIsPlaying(false);
    setActiveSource(0);
    setPrimaryLoad({ stage: "idle", progress: 0 });
    setPrimaryPeaks([]);
  }

  function clearQueue() {
    cancelTransforms();
    releaseLoadedAudio();
    patchSession({ queue: [], history: [], currentTrackId: "", currentTime: 0 });
    setCurrentTime(0);
    setDuration(0);
    setConfirmAction(null);
    setQueueOpen(false);
    setMessage("Queue cleared. Your library and cached audio remain.");
  }

  async function resetLibrary() {
    cancelTransforms();
    vocalJobs.reset();
    comparisons.clearFiles();
    setSingingKeys(new Set());
    releaseLoadedAudio();
    await platform.audioFiles.clear();
    await platform.repository.reset();
    runtimeFilesRef.current.clear();
    tracksRef.current = [];
    setTracks([]);
    setAlbums([]);
    setBrowsingAlbums(false);
    setActiveAlbumId("");
    sessionRef.current = { ...EMPTY_SESSION };
    setSession({ ...EMPTY_SESSION });
    setCurrentTime(0);
    setDuration(0);
    setStorageOpen(false);
    setConfirmAction(null);
    setMessage("Vibloom was reset on this device.");
    await refreshStorageState();
  }

  function openComparison(trackId?: string) {
    changeWorkspace("player");
    setMenuTrackId("");
    if (trackId && trackId !== sessionRef.current.currentTrackId) void startTrack(trackId, isPlaying, 0);
    setMessage("Comparison console ready. Add a version while the original keeps playing.");
  }

  async function loadComparisonFile(file: File, target = compareTargetRef.current) {
    if (!(file.type.startsWith("audio/") || SUPPORTED_AUDIO.test(file.name)) || file.size > MAX_FILE_BYTES) { setMessage("Choose a supported audio file smaller than 300 MB."); return; }
    await comparisons.importFile(file, target);
    await refreshStorageState();
  }
  function pickComparison(target = comparisons.nextTarget()) {
    if (target === null) { setMessage("All nine tracks are occupied. Replace or remove a version to add another."); return; }
    compareTargetRef.current = target; compareInputRef.current?.click();
  }
  function handleComparisonDrop(event: DragEvent<HTMLElement>, target = comparisons.nextTarget()) {
    event.preventDefault();
    if (target === null) { setMessage("All nine tracks are occupied."); return; }
    const file = Array.from(event.dataTransfer.files).find(candidate => candidate.type.startsWith("audio/") || SUPPORTED_AUDIO.test(candidate.name));
    if (file) void loadComparisonFile(file, target);
  }
  function switchSource(source: number) { soundPreview.end(); void comparisons.select(source); }
  function openProcessing(source: number, kind: TransformKind) {
    soundPreview.end();
    setProcessingError(""); setProcessingTarget(comparisons.jobs[source]?.target ?? comparisons.nextTarget(source) ?? (source === 1 ? 2 : 1));
    setProcessingDialog({ source, kind: comparisons.jobs[source]?.kind ?? kind, identity: `${currentTrack?.id}:${source === 0 ? currentTrack?.fingerprint : comparisons.record(source)?.id}` });
  }
  async function applyProcessing() {
    const dialog = processingDialog; if (!dialog) return;
    setProcessingError(""); soundPreview.end();
    try {
      await comparisons.process(dialog.source, processingTarget, dialog.kind, dialog.kind === "eq" ? soundSettings.presetId : remasterPreset, dialog.kind === "eq" ? soundSettings : undefined);
      setProcessingDialog(current => current === dialog ? null : current);
      await refreshStorageState();
    } catch (error) { if (error instanceof Error && error.name !== "AbortError") setProcessingError(error.message); }
  }
  function prepareVocals(source: number) {
    const root = readRoot(); if (!root) return;
    const key = vocalJobKey(root, source), item = comparisons.record(source);
    const job = jobsSnapshot[key];
    if (job?.status === "queued" || job?.status === "working") { vocalJobs.cancel(key); return; }
    const analysis = job?.analysis ?? (source === 0 ? root.vocalAnalysis : item?.vocalAnalysis);
    const sourceDuration = source === 0 ? primaryDuration : item?.duration ?? 0;
    if (isVocalAnalysisReady(analysis, sourceDuration)) {
      if (key === activeKey && singingKeys.has(key) && vocalPlayback.error) { vocalPlayback.retry(); return; }
      setSingingKeys(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; }); return;
    }
    vocalJobs.prepare(key, signal => { if (readRoot()?.id !== root.id || source > 0 && comparisons.record(source)?.id !== item?.id) throw new DOMException("Source changed", "AbortError"); return comparisons.ensureBuffer(source, signal); }, result => {
      patchTracks(current => current.map(track => {
        if (track.id !== root.id || track.fingerprint !== root.fingerprint) return track;
        if (source === 0) return { ...track, vocalAnalysis: result };
        return withComparisons(track, comparisonsOf(track).map(version => version.id === item?.id ? { ...version, vocalAnalysis: result } : version));
      }));
      setSingingKeys(current => new Set(current).add(key));
    });
  }
  useEffect(() => {
    audioEngine.setVolume(session.volume);
  }, [audioEngine, session.volume]);

  usePlaybackTitle(currentTrack?.name ?? "", isPlaying, tracks.length);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(""), 3200);
    return () => window.clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    shortcutTogglePlayRef.current = togglePlay;
  });

  useLibraryShortcuts({
    timingEditorOpen: !!timingTrackId,
    hasTracks: () => tracksRef.current.length > 0,
    isPreviewing: () => audioEngine.previewSource !== null,
    onEscape: event => {
      if (importOpen) {
        event.preventDefault();
        setImportOpen(false);
        importTriggerRef.current?.focus();
        return;
      }
      if (focusModeRef.current) setFocusWithTransition(false);
      setLibraryOpen(false);
    },
    onTogglePlay: () => { void togglePlay(); },
    onToggleFocus: toggleFocusMode,
    onSelectSource: switchSource,
    onSeekBy: seconds => { void seekTo(getTimelineTime() + seconds); },
  });

  const changeTimedLyrics = useCallback((lyricTiming: LyricTimingLine[]) => {
    patchTracks((current) => current.map((track) => track.id === timingTrackId ? { ...track, lyricTiming } : track));
  }, [timingTrackId, patchTracks]);
  const closeTimingEditor = useCallback(() => setTimingTrackId(""), []);
  const toggleTimingPlayback = useCallback(() => { void shortcutTogglePlayRef.current(); }, []);

  const rowHandlers = useRef<TrackRowHandlers | null>(null);
  useLayoutEffect(() => {
    rowHandlers.current = {
      play: track => { void playLibraryTrack(track.id); },
      select: (id, selected) => setSelectedVocalTracks(ids => selected ? [...ids, id] : ids.filter(item => item !== id)),
      dragStart: (event, id) => {
        event.dataTransfer.setData(TRACK_DRAG_TYPE, id); event.dataTransfer.effectAllowed = "all";
        albumDragRef.current = activeAlbum ? { albumId: activeAlbum.id, trackId: id } : null;
        if (activeAlbum) { setAlbumDrag(id); setMenuTrackId(""); }
      },
      dragOver: previewAlbumDrop, drop: dropAlbumTrack,
      toggleMenu: id => setMenuTrackId(current => current === id ? "" : id),
      closeMenu: id => setMenuTrackId(current => current === id ? "" : current),
      openPlayer: track => openComparison(track.id), next: track => addPlayNext(track.id), queue: track => appendQueue(track.id),
      prepare: track => libraryVocals.prepare([track]), cancel: track => libraryVocals.cancel(vocalJobKey(track)),
      attach: track => openLyricsPicker(track.id), removeLyrics: track => removeTrackLyrics(track.id), editTiming: track => { void openTimingEditor(track.id); },
      cache: track => { void toggleTrackCache(track); }, reconnect: () => openFiles(true), addToAlbum: (track, id) => addTrackToAlbum(id, track.id),
      removeFromAlbum: track => { setAlbums(current => current.map(album => album.id === activeAlbumId ? { ...album, trackIds: album.trackIds.filter(id => id !== track.id) } : album)); setMenuTrackId(""); },
      moveInAlbum: (track, edge) => {
        if (!activeAlbum) return;
        const position = activeAlbum.trackIds.indexOf(track.id), targetId = activeAlbum.trackIds[position + (edge === "before" ? -1 : 1)];
        if (!targetId) return;
        setAlbums(current => current.map(album => album.id === activeAlbum.id ? reorderAlbumTrack(album, track.id, targetId, edge) : album));
        setMenuTrackId(""); setMessage("Album order saved.");
      },
    };
  });

  const closeVocalSelection = () => {
    setSelectedVocalTracks([]);
    setVocalSelectionMode(false);
  };

  const lyricsPanelProps = {
    lines: currentTrack?.lyrics ?? [],
    timing: currentTrack?.lyricTiming,
    fileName: currentTrack?.lyricsFileName ?? "",
    activeSource,
    currentTime,
    playing: isPlaying && visualActive,
    readTime: getTimelineTime,
    onExport: exportCurrentLyrics,
    onTiming: () => { if (currentTrack) void openTimingEditor(currentTrack.id); },
    onAttachLyrics: () => { if (currentTrack) openLyricsPicker(currentTrack.id); },
    onRemoveLyrics: () => { if (currentTrack) removeTrackLyrics(currentTrack.id); },
  };

  return (
    <main data-companion={session.companionId} className={`library-app ${tracks.length ? "has-library" : "is-empty"} ${focusMode ? "is-library-focus" : ""}`}>
      <div className="scene-curtain" aria-hidden="true">
        <span className="scene-curtain-disc" />
        <span className="scene-curtain-line scene-curtain-line-one" />
        <span className="scene-curtain-line scene-curtain-line-two" />
        <span className="scene-curtain-copy scene-curtain-copy-enter"><small>Listening room</small><strong><span>The room is</span><em>listening.</em></strong><i>Your library and companion are ready</i></span>
        <span className="scene-curtain-copy scene-curtain-copy-workspace-player"><small>Playback room</small><strong><span>Back to the</span><em>music.</em></strong><i>Controls and companion ready</i></span>
        <span className="scene-curtain-copy scene-curtain-copy-workspace-library"><small>Your collection</small><strong><span>Open the</span><em>library.</em></strong><i>Queue, lyrics and local tracks</i></span>
        <span className="scene-curtain-copy scene-curtain-copy-focus-enter"><small>Focus mode</small><strong><span>The noise</span><em>falls away.</em></strong><i>One track · One room · One moment</i></span>
        <span className="scene-curtain-copy scene-curtain-copy-focus-exit"><small>Full room</small><strong><span>The session</span><em>returns.</em></strong><i>Controls and comparison restored</i></span>
      </div>
      <input ref={filesInputRef} type="file" accept={pickerPolicy.libraryAccept} multiple hidden onChange={handleFilesInput} />
      <input ref={folderInputRef} type="file" accept={pickerPolicy.libraryAccept} multiple hidden onChange={handleFilesInput} />
      <input ref={compareInputRef} type="file" accept={pickerPolicy.audioAccept} hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void loadComparisonFile(file); event.target.value = ""; }} />
      <input ref={lyricsInputRef} type="file" accept={pickerPolicy.lyricsAccept} hidden onChange={(event) => void handleLyricsInput(event)} />
      {focusMode && <button className="focus-exit-control" type="button" aria-label="Exit focus mode (F or Escape)" onClick={() => setFocusWithTransition(false)}><Minimize2 size={15} /><span>Exit focus</span><kbd>Esc</kbd></button>}

      <header className="library-header">
        <button className="mobile-nav-button" type="button" aria-label="Open library navigation" onClick={() => setLibraryOpen(true)}><Menu size={20} /></button>
        <div className="brand">
          <a className="brand-home" href="#library-top" aria-label="Vibloom home">
            <span className="brand-mark"><BrandMark /></span>
            <span className="brand-copy"><strong>Vibloom</strong><small>Local listening room</small></span>
          </a>
          <UpdateControl />
        </div>
        {tracks.length > 0 && <div className="library-header-status"><span>{tracks.length} tracks</span><strong>{currentTrack ? trackDisplayName(currentTrack.name) : "Library ready"}</strong></div>}
        <div className="library-header-actions">
          <label className="companion-selector">
            <span>Companion</span>
            <StyledSelect label="Music companion" value={session.companionId} disabled={!restored} onChange={value => patchSession({ companionId: value as CompanionId })} options={Object.entries(COMPANIONS).map(([id, model]) => ({ value: id, label: model.name }))}/>
          </label>
          {unavailableCount > 0 && <button className="reconnect-button" type="button" onClick={() => openFolder(true)}><FolderOpen size={15} /> Reconnect music <span>{unavailableCount}</span></button>}
          {tracks.length > 0 && <button className="header-icon-button" type="button" aria-label="Focus mode (F)" onClick={toggleFocusMode}><Maximize2 size={17} /></button>}
          <button className="header-icon-button" type="button" aria-label="Local storage" onClick={() => { setStorageOpen(true); void refreshStorageState(); }}><HardDrive size={17} /></button>
          <span className="privacy-chip"><ShieldCheck size={15} /> Local only</span>
        </div>
      </header>

      {!tracks.length ? (
        <section
          className={`library-welcome ${dragging ? "is-dragging" : ""}`}
          id="library-top"
          onDragEnter={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
          onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; } }}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }}
          onDrop={handleDrop}
        >
          <div className="library-welcome-copy">
            <p className="eyebrow"><Headphones size={15} /> Your private local music library</p>
            <h1>Bring a folder.<br /><em>Let it bloom.</em></h1>
            <p>Build a queue from your own music, keep lyrics in sync, and let your companion stay with every track. Nothing is uploaded.</p>
            <div className="welcome-import-surface">
              <button ref={importTriggerRef} className="welcome-import-primary" type="button" aria-expanded={importOpen} onClick={() => setImportOpen((value) => !value)}><Upload size={18} /><span><strong>Import your music</strong><small>Files, albums, lyrics, or a complete folder</small></span><ChevronDown size={16} /></button>
              {importOpen && <div className="welcome-import-menu"><button type="button" onClick={() => openFiles()}><FileAudio size={17} /><span><strong>Choose files</strong><small>{pickerPolicy.isIOS ? "Browse iCloud Drive or On My iPhone in Files" : "Audio, LRC, and TXT lyric files"}</small></span></button><button type="button" onClick={() => openFolder()}><FolderOpen size={17} /><span><strong>{pickerPolicy.supportsDirectories ? "Choose a folder" : "Choose files in a folder"}</strong><small>{pickerPolicy.supportsDirectories ? "Preserve album order and matching lyrics" : "Open the folder and select multiple files"}</small></span></button></div>}
              <p>{pickerPolicy.isIOS ? "In Files, use Browse → iCloud Drive to select your music." : "Drop files here anytime · everything stays on this device"}</p>
            </div>
          </div>
          <div className="library-welcome-stage">
            <Live2DStage companionId={session.companionId} featuresRef={audioVisualRef} vocalLevelRef={vocalLevelRef} variant="welcome" trackLabel="Waiting for your library" activeSource={0} isComparing={false} isPlaying={false} focusMode={false} />
          </div>
        </section>
      ) : (
        <div className={`unified-shell ${workspace === "player" ? `is-player-shell ${comparisonExpanded ? "has-version-b" : "is-solo-player"}` : "is-library-shell"}`} id="library-top">
          <aside className={`workspace-rail ${libraryOpen ? "is-open" : ""}`} aria-label="Primary navigation">
            <button className="sheet-close mobile-only" type="button" aria-label="Close navigation" onClick={() => setLibraryOpen(false)}><X size={20} /></button>
            <button className={workspace === "player" ? "is-active" : ""} type="button" aria-current={workspace === "player" ? "page" : undefined} title="Player" onClick={() => changeWorkspace("player")}><Headphones size={20} /><span>Player</span></button>
            <button ref={libraryNavRef} className={workspace === "library" ? "is-active" : ""} type="button" aria-current={workspace === "library" ? "page" : undefined} title="Library" onClick={() => changeWorkspace("library")}><Library size={20} /><span>Library</span></button>
            <button type="button" title="Queue" onClick={() => { setQueueOpen(true); setLibraryOpen(false); }}><ListMusic size={20} /><span>Queue</span><i>{session.queue.length}</i></button>
            <button type="button" title="Storage" onClick={() => { setStorageOpen(true); setLibraryOpen(false); void refreshStorageState(); }}><Database size={20} /><span>Storage</span></button>
          </aside>

          <section className={`workspace-surface ${workspace === "player" ? "is-player" : "is-library"}`}>
            {workspace === "player" ? <PlayerWorkspace
              currentTrack={currentTrack}
              trackCount={tracks.length}
              unavailableCount={unavailableCount}
              original={{ duration: primaryDuration, peaks: primaryPeaks, loading: primaryLoad.stage !== "idle" }}
              currentTime={currentTime}
              timelineDuration={timelineDuration}
              isPlaying={isPlaying}
              waveform={{
                playing: isPlaying && visualActive,
                readTime: getTimelineTime,
                onSeek: time => { void seekTo(time); },
                onScrubStart: beginWaveformScrub,
                onScrub: previewWaveformSeek,
                onScrubEnd: time => { void finishWaveformScrub(time); },
              }}
              activeSource={activeSource}
              endedAt={activeSourceEnded ? activeDuration : null}
              expandedComparison={expandedComparison}
              comparisonSlots={comparisonSlots}
              comparisons={comparisons}
              vocals={{ jobsSnapshot, activeKey, singingKeys, playback: vocalPlayback, prepare: prepareVocals }}
              lyrics={<LyricsPanel key={currentTrack?.id} {...lyricsPanelProps} />}
              onReconnect={() => openFolder(true)}
              onOpenLibrary={() => changeWorkspace("library")}
              onSelectSource={switchSource}
              onPickComparison={pickComparison}
              onDropComparison={handleComparisonDrop}
              onClearComparisons={() => { soundPreview.end(); setProcessingDialog(null); void comparisons.clearAll(); }}
              onOpenProcessing={openProcessing}
            /> : <LibraryWorkspace
              headingRef={libraryHeadingRef}
              importTriggerRef={importTriggerRef}
              search={search}
              onSearch={setSearch}
              unavailableCount={unavailableCount}
              collections={{
                albums, tracks, activeId: activeAlbumId, browsing: browsingAlbums,
                onBrowse: setBrowsingAlbums,
                onSelect: id => { setActiveAlbumId(id); setMenuTrackId(""); },
                onSave: album => {
                  setAlbums(current => current.some(candidate => candidate.id === album.id) ? current.map(candidate => candidate.id === album.id ? album : candidate) : [...current, album]);
                  setActiveAlbumId(album.id);
                  setBrowsingAlbums(false);
                },
                onDelete: id => {
                  setAlbums(current => current.filter(album => album.id !== id));
                  if (activeAlbumId === id) { setActiveAlbumId(""); setBrowsingAlbums(true); }
                  setMessage("Album deleted. Your songs remain in the library.");
                },
                onAddTrack: addTrackToAlbum,
                onFilesDrop: (event, id) => { void handleDrop(event, id); },
              }}
              rows={{
                tracks: filteredTracks, activeId: session.currentTrackId, playing: isPlaying, album: activeAlbum, albums,
                selectedIds: selectedVocalTracks, selecting: vocalSelectionMode, menuId: menuTrackId, draggedId: albumDrag,
                drop: albumDrop, jobs: libraryVocals.jobs, handlers: rowHandlers,
              }}
              vocalSelection={{
                onStart: () => setVocalSelectionMode(true),
                onChange: setSelectedVocalTracks,
                onPrepare: () => {
                  libraryVocals.prepare(tracks.filter(track => selectedVocalTracks.includes(track.id)));
                  closeVocalSelection();
                },
                onCancel: closeVocalSelection,
              }}
              importMenu={{
                open: importOpen, supportsDirectories: pickerPolicy.supportsDirectories, isIOS: pickerPolicy.isIOS,
                onToggle: () => setImportOpen(value => !value),
                onFiles: () => openFiles(),
                onFolder: () => openFolder(),
                onReconnect: () => openFolder(true),
                onDrop: event => { void handleDrop(event); },
              }}
              onBackToAlbums={() => { setActiveAlbumId(""); setBrowsingAlbums(true); }}
              onPlayAll={shuffle => { void playAll(shuffle); }}
            />}
          </section>

          <aside className="persistent-stage-panel">
            {focusMode && currentTrack && (currentTrack.lyrics.length || currentTrack.lyricTiming?.length) ? <LyricsPanel key={currentTrack.id} {...lyricsPanelProps} variant="focus" /> : null}
            <div className="persistent-stage-canvas"><Live2DStage renderActive={visualActive} companionId={session.companionId} containModel layoutKey={`${workspace}:${focusMode ? "focus" : "room"}`} playerZoomOffset={desktopPlayerZoomOffset} featuresRef={audioVisualRef} vocalLevelRef={vocalLevelRef} readVocalPose={readVocalPose} variant="player" trackLabel={currentTrack?.name ?? "Library ready"} activeSource={activeSource} isComparing={comparisonReady} isPlaying={isPlaying} focusMode={focusMode} /></div>
            <div className="stage-source-indicator"><span className={`is-active source-${activeSource === 0 ? "a" : "b"}`}>{activeSource + 1}</span><small>{comparisonReady ? `Listening to track ${activeSource + 1}` : "Solo playback"}</small></div>
          </aside>
        </div>
      )}

      {tracks.length > 0 && <footer className={`library-transport ${playbackAlbum?.cover ? "has-album-art" : ""}`}>
        <div className="transport-track"><span className={`transport-disc ${playbackAlbum?.cover ? "has-album-cover" : ""}`}>{playbackAlbum?.cover ? <img src={playbackAlbum.cover} alt={`${playbackAlbum.name} cover`} draggable={false} /> : <Music2 size={20} />}</span><span><strong>{currentTrack ? trackDisplayName(currentTrack.name) : "Nothing selected"}</strong><small>{currentTrack ? currentTrack.persistence === "cached" ? "Kept on this device" : currentTrack.sourceLabel : `${session.queue.length} tracks in queue`}</small></span></div>
        <div className="transport-center">
          <div className="transport-buttons"><button className={session.shuffle ? "is-active" : ""} type="button" aria-label="Shuffle" aria-pressed={session.shuffle} onClick={toggleShuffle}><Shuffle size={17} /></button><button type="button" aria-label="Back 5 seconds" onClick={() => void seekTo(currentTime - 5)}><Rewind size={18} /></button><button type="button" aria-label="Previous track" onClick={() => void previousTrack()}><SkipBack size={20} /></button><button className="transport-play" type="button" aria-label={isPlaying ? "Pause" : "Play"} onClick={() => void togglePlay()}>{isPlaying ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}</button><button type="button" aria-label="Next track" onClick={() => void nextTrack(false)}><SkipForward size={20} /></button><button type="button" aria-label="Forward 5 seconds" onClick={() => void seekTo(currentTime + 5)}><FastForward size={18} /></button><button className={session.repeat !== "off" ? "is-active" : ""} type="button" aria-label={repeatLabel(session.repeat)} onClick={cycleRepeat}>{session.repeat === "one" ? <Repeat1 size={17} /> : <Repeat size={17} />}</button></div>
          <PlaybackPosition time={currentTime} duration={timelineDuration} precise={comparisonReady} playing={isPlaying && visualActive} readTime={getTimelineTime} onSeek={seekTo} />
          {activeSourceEnded && <span className="transport-source-ended">Track {activeSource + 1} has ended · switch source</span>}
        </div>
        <div className="transport-secondary">{comparisonVisible && <TrackSelector key={currentTrack?.id} sources={[0, ...comparisonSlots.map(slot => slot.slot)]} active={activeSource} comparison={expandedComparison} names={Object.fromEntries([[0, "Original"], ...comparisonSlots.map(slot => [slot.slot, trackDisplayName(slot.name)])])} onSelect={switchSource} unavailable={[...comparisonSlots.filter(slot => comparisons.clearing || slot.status !== "ready").map(slot => slot.slot), ...Object.values(comparisons.jobs).map(job => job.target)]} />}<label><Volume2 size={17} /><input aria-label="Volume" type="range" min="0" max="1" step="0.01" value={session.volume} onChange={(event) => patchSession({ volume: Number(event.target.value) })} /></label><button type="button" className={queueOpen ? "is-active" : ""} onClick={() => setQueueOpen(true)}><ListMusic size={18} /><span>Queue</span></button></div>
      </footer>}

      <PlaybackHelp compact diagnostics={playbackDiagnostics} engine={audioEngine} retry={retryPlayback} reconnect={() => openFiles(true)} />
      {message && <div className="library-status" role="status">{message}</div>}

      {processingDialog && <ProcessingDialog kind={processingDialog.kind} source={processingDialog.source} trackName={trackDisplayName(processingDialog.source === 0 ? currentTrack?.name ?? "" : comparisons.slots[processingDialog.source]?.name ?? "")} duration={formatTime(processingDialog.source === 0 ? primaryDuration : comparisons.slots[processingDialog.source]?.duration ?? 0)} presetId={comparisons.jobs[processingDialog.source]?.presetId ?? (processingDialog.kind === "eq" ? soundSettings.presetId : remasterPreset)} progress={comparisons.jobs[processingDialog.source] ?? null} error={processingError} target={processingTarget} selectedSource={activeSource} slots={comparisonSlots} jobs={Object.values(comparisons.jobs)}
        isPlaying={isPlaying} onTogglePlayback={() => void togglePlay()} soundSettings={soundSettings} onSound={settings => { setSoundDrafts(current => ({ ...current, [processingDialog.identity]: settings })); setProcessingError(""); }} preview={soundPreview.preview} previewLoading={soundPreview.loading} previewStatus={soundPreview.status} previewRevision={soundPreview.appliedRevision} onPreview={() => void soundPreview.begin(processingDialog.source)} onBypass={soundPreview.bypass} canApply={primaryLoad.stage === "idle" && !!primaryPeaks.length} onTarget={setProcessingTarget} onPreset={id => { if (processingDialog.kind === "eq") setSoundDrafts(current => ({ ...current, [processingDialog.identity]: { ...soundSettings, presetId: id, gains: [...EQ_PRESETS.find(preset => preset.id === id)!.gains] } })); else setRepairDrafts(current => ({ ...current, [processingDialog.identity]: id })); setProcessingError(""); }} onApply={() => void applyProcessing()} onCancel={() => comparisons.cancel(processingDialog.source)} onDismiss={() => { soundPreview.end(); setProcessingDialog(null); }} />}

      {timingTrack?.lyricTiming && <LyricsTimingEditor key={timingTrack.id} name={trackDisplayName(timingTrack.name)} lines={timingTrack.lyricTiming} duration={timelineDuration} isPlaying={isPlaying} getTime={getTimelineTime}
        onChange={changeTimedLyrics}
        onScrubStart={beginWaveformScrub} onScrubEnd={finishWaveformScrub} onSeek={seekTo} onTogglePlay={toggleTimingPlayback} onSave={saveTimedLyrics} onClose={closeTimingEditor} />}
      {(importing || importSummary) && <LibraryImportDialog
        importing={importing}
        summary={importSummary}
        hasTracks={tracks.length > 0}
        onDismiss={() => setImportSummary(null)}
        onOpenLibrary={openImportedLibrary}
        returnFocus={() => importTriggerRef.current ?? libraryNavRef.current}
      />}

      <LibraryDialog open={queueOpen} className="side-sheet-backdrop" labelledBy="queue-title" onDismiss={() => setQueueOpen(false)}><aside className="side-sheet queue-sheet"><button className="sheet-close" type="button" aria-label="Close queue" onClick={() => setQueueOpen(false)}><X size={20} /></button><p>UP NEXT</p><h2 id="queue-title">Current queue</h2><span>{session.queue.length} tracks · {session.shuffle ? "shuffle" : "in order"}</span><div className="queue-list">{session.queue.map((trackId, index) => { const track = tracksById.get(trackId); if (!track) return null; return <div className={trackId === session.currentTrackId ? "is-active" : ""} draggable onDragStart={(event) => event.dataTransfer.setData("text/plain", trackId)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => moveQueueTrack(event.dataTransfer.getData("text/plain"), trackId)} key={trackId}><span>{String(index + 1).padStart(2, "0")}</span><button type="button" onClick={() => void startTrack(trackId, true, 0)}><strong>{trackDisplayName(track.name)}</strong><small>{track.sourceLabel}</small></button><span className="queue-move"><button type="button" aria-label="Move up" onClick={() => reorderQueue(trackId, -1)}><ArrowUp size={13} /></button><button type="button" aria-label="Move down" onClick={() => reorderQueue(trackId, 1)}><ArrowDown size={13} /></button></span><button type="button" aria-label="Remove from queue" onClick={() => patchSession((current) => ({ ...current, queue: current.queue.filter((id) => id !== trackId) }))}><X size={14} /></button></div>; })}</div><button className="destructive-text-button" type="button" onClick={() => setConfirmAction("queue")}><Trash2 size={14} /> Clear queue only</button></aside></LibraryDialog>

      <LibraryDialog open={storageOpen} className="side-sheet-backdrop" labelledBy="storage-title" onDismiss={() => setStorageOpen(false)}>
        <aside className="side-sheet storage-sheet">
          <div className="sheet-heading"><div><p>LOCAL STORAGE</p><h2 id="storage-title">Keep what matters.</h2></div><button className="sheet-close" type="button" aria-label="Close storage" onClick={() => setStorageOpen(false)}><X size={20} /></button></div>
          <p className="sheet-description">{storageState.persistent ? "Browser protection is enabled." : "The browser may clear cached audio when space is low."}</p>
          <section className="storage-usage" aria-label="Storage usage"><div><strong>{formatBytes(storageState.usage)}</strong><span>used of {storageState.quota ? formatBytes(storageState.quota) : "browser-managed space"}</span></div><div className="storage-bar"><i style={{ width: `${storageState.quota ? Math.min(100, storageState.usage / storageState.quota * 100) : 0}%` }} /></div></section>
          <label className="cache-toggle"><span><strong>Automatically keep new music</strong><small>On by default. New library tracks and comparison files remain playable after reopening Vibloom.</small></span><input type="checkbox" checked={session.cacheEnabled} onChange={(event) => { if (event.target.checked) void cacheAvailableTracks(); else { patchSession({ cacheEnabled: false }); setMessage("Automatic caching paused. Existing cached audio was kept."); } }} /></label>
          {cacheProgress > 0 && <div className="cache-progress"><i><b style={{ width: `${cacheProgress}%` }} /></i><span>Caching · {cacheProgress}%</span></div>}
          <OfflineStatus playing={isPlaying} /><PlaybackHelp diagnostics={playbackDiagnostics} engine={audioEngine} retry={retryPlayback} reconnect={() => { setStorageOpen(false); openFiles(true); }} />
          <div className="storage-actions"><button type="button" onClick={() => setConfirmAction("queue")}><span><strong>Clear queue only</strong><small>Keep library and audio</small></span><X size={16} /></button><button type="button" onClick={() => setConfirmAction("cache")}><span><strong>Clear cached audio</strong><small>Keep playlists and lyrics</small></span><Trash2 size={16} /></button><button className="is-destructive" type="button" onClick={() => setConfirmAction("reset")}><span><strong>Reset Vibloom</strong><small>Remove everything from this browser</small></span><Trash2 size={16} /></button></div>
          <div className="storage-app-version"><span>Vibloom version</span><strong>{APP_VERSION}</strong><small>Click the version beside the Vibloom logo to check for updates.</small></div>
        </aside>
      </LibraryDialog>

      {confirmAction && <LibraryDialog className="modal-backdrop" labelledBy="library-confirm-title" alert onDismiss={() => setConfirmAction(null)}><section className="confirm-dialog"><h2 id="library-confirm-title">{confirmAction === "cache" ? "Clear cached audio?" : confirmAction === "queue" ? "Clear the current queue?" : "Reset Vibloom on this device?"}</h2><span>{confirmAction === "cache" ? "Your playlists, lyrics and track order will remain. Uncached tracks may need to be reconnected." : confirmAction === "queue" ? "Your library, playlists and cached audio will not be changed." : "This removes the library index, playlists, settings and all cached audio from this browser."}</span><div><button type="button" onClick={() => setConfirmAction(null)}>Cancel</button><button className="confirm-destructive" type="button" onClick={() => { if (confirmAction === "cache") void clearAudioCache(); else if (confirmAction === "queue") clearQueue(); else void resetLibrary(); }}>{confirmAction === "reset" ? "Reset Vibloom" : "Continue"}</button></div></section></LibraryDialog>}
    </main>
  );
}

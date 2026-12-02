import type { DragEvent, ReactNode } from "react";
import { FolderOpen, Library, MicVocal, Plus, SlidersHorizontal, Trash2, WandSparkles } from "lucide-react";
import { vocalJobKey, type VocalJob } from "../audio/vocals/jobStore";
import type { useVocalPlaybackState } from "../audio/vocals/useVocalPlayback";
import { EQ_PRESETS } from "../audio/eq/presets";
import { REPAIR_PRESETS } from "../audio/remaster/presets";
import CardProgress from "../comparison/CardProgress";
import ComparisonActions from "../ComparisonActions";
import ComparisonCardBody from "../comparison/ComparisonCardBody";
import ToolButton from "../comparison/ToolButton";
import type { CompareView, TransformKind, useComparisonWorkspace } from "../comparison/useComparisonWorkspace";
import { isVocalAnalysisReady, trackDisplayName, type LibraryTrack } from "../domain/library";
import { formatTime } from "./formatTime";
import PrecisionWaveform, { type WaveformControls } from "./PrecisionWaveform";

type Props = {
  currentTrack: LibraryTrack | null;
  trackCount: number;
  unavailableCount: number;
  original: { duration: number; peaks: number[]; loading: boolean };
  currentTime: number;
  timelineDuration: number;
  isPlaying: boolean;
  waveform: WaveformControls;
  activeSource: number;
  endedAt: number | null;
  expandedComparison: number | undefined;
  comparisonSlots: CompareView[];
  comparisons: Pick<ReturnType<typeof useComparisonWorkspace>, "slots" | "record" | "jobs" | "clearing" | "nextTarget" | "download" | "remove">;
  vocals: {
    jobsSnapshot: Record<string, VocalJob>;
    activeKey: string;
    singingKeys: ReadonlySet<string>;
    playback: Pick<ReturnType<typeof useVocalPlaybackState>, "loading" | "error" | "ready">;
    prepare: (source: number) => void;
  };
  lyrics: ReactNode;
  onReconnect: () => void;
  onOpenLibrary: () => void;
  onSelectSource: (source: number) => void;
  onPickComparison: (target?: number) => void;
  onDropComparison: (event: DragEvent<HTMLElement>, target?: number) => void;
  onClearComparisons: () => void;
  onOpenProcessing: (source: number, kind: TransformKind) => void;
};

export default function PlayerWorkspace({
  currentTrack, trackCount, unavailableCount, original, currentTime, timelineDuration, isPlaying, waveform,
  activeSource, endedAt, expandedComparison, comparisonSlots, comparisons, vocals, lyrics,
  onReconnect, onOpenLibrary, onSelectSource, onPickComparison, onDropComparison, onClearComparisons, onOpenProcessing,
}: Props) {
  const { duration: primaryDuration, peaks: primaryPeaks, loading: loadingOriginal } = original;
  const { jobsSnapshot, activeKey, singingKeys, playback: vocalPlayback } = vocals;
  const transformJobs = Object.values(comparisons.jobs);
  const hasComparisons = comparisonSlots.length > 0;
  const pairedTimeline = hasComparisons && timelineDuration > 0 ? timelineDuration : undefined;
  const expandedSlot = comparisonSlots.find(slot => slot.slot === expandedComparison) ?? comparisonSlots[0];
  const orderedSlots = expandedSlot ? [expandedSlot, ...comparisonSlots.filter(slot => slot !== expandedSlot)] : [];
  const trackTitle = currentTrack ? trackDisplayName(currentTrack.name) : "Player";

  function cardTools(source: number, ready: boolean) {
    const key = currentTrack ? vocalJobKey(currentTrack, source) : "";
    const job = jobsSnapshot[key];
    const transform = comparisons.jobs[source];
    const analysis = job?.analysis ?? (source === 0 ? currentTrack?.vocalAnalysis : comparisons.record(source)?.vocalAnalysis);
    const vocalsReady = isVocalAnalysisReady(analysis, source === 0 ? primaryDuration : comparisons.slots[source]?.duration ?? 0);
    const vocalsBusy = job?.status === "working" || job?.status === "queued";
    const selected = key === activeKey && singingKeys.has(key);
    const loading = selected && vocalPlayback.loading;
    const loadError = selected && vocalPlayback.error;
    const enabled = singingKeys.has(key) && (!selected || vocalPlayback.ready);
    const vocalAction = vocalsBusy ? "Cancel vocals"
      : loadError ? "Retry singing"
      : loading ? "Cancel singing"
      : vocalsReady ? singingKeys.has(key) ? "Disable singing" : "Enable singing" : "Prepare vocals";
    const vocalTitle = job?.status === "error" ? job.error
      : vocalsBusy ? `${job.phase} · Click to cancel`
      : loadError ? `${loadError} · Click to retry loading`
      : loading ? "Loading vocal timing · Singing will start automatically"
      : vocalsReady ? enabled ? "Vocal lip sync · Disable singing" : "Vocal lip sync · Enable singing"
      : "Vocal lip sync · Prepare vocals (first download: 37.5 MiB)";
    return <span className="card-processing-tools">
      <ToolButton aria-label={`EQ track ${source + 1}`} title="EQ & mastering · Preview and shape this track" className={transform?.kind === "eq" ? "is-working" : ""} disabled={comparisons.clearing || !ready && !transform} onClick={() => onOpenProcessing(source, "eq")}><SlidersHorizontal size={14} /></ToolButton>
      <ToolButton aria-label={`Audio repair track ${source + 1}`} title="Audio repair · Clean shimmer, noise and resonance" className={transform?.kind === "remaster" ? "is-working" : ""} disabled={comparisons.clearing || !ready && !transform} onClick={() => onOpenProcessing(source, "remaster")}><WandSparkles size={14} /></ToolButton>
      <ToolButton
        data-vocal-track={source + 1}
        data-vocal-status={vocalsBusy ? "working" : vocalsReady ? "ready" : job?.status ?? "idle"}
        data-vocal-playback={loading ? "loading" : loadError ? "error" : enabled ? "enabled" : "disabled"}
        aria-label={`${vocalAction} track ${source + 1}`}
        title={vocalTitle}
        disabled={source > 0 && comparisons.clearing || !ready && !vocalsBusy}
        aria-pressed={vocalsReady ? enabled : undefined}
        className={vocalsBusy || loading ? "is-working" : enabled ? "is-enabled" : ""}
        onClick={() => vocals.prepare(source)}
      ><MicVocal size={14} /></ToolButton>
    </span>;
  }
  function cardProgress(source: number) {
    const transform = transformJobs.find(job => job.source === source);
    const job = currentTrack ? jobsSnapshot[vocalJobKey(currentTrack, source)] : undefined;
    const vocalBusy = job?.status === "working" || job?.status === "queued";
    const progress = vocalBusy && (!transform || transform.progress === 0) ? job : transform;
    return progress ? <CardProgress progress={progress.progress} label={`Track ${source + 1}: ${progress.phase}`} /> : null;
  }
  function cardVocalStatus(source: number) {
    const key = currentTrack ? vocalJobKey(currentTrack, source) : "", job = jobsSnapshot[key];
    const selected = key === activeKey && singingKeys.has(key);
    const loadError = selected && vocalPlayback.error;
    // Cached timing loads through the button state without replacing the footer.
    if (!loadError && !["queued", "working", "error"].includes(job?.status ?? "")) return null;
    const label = loadError ? "Vocal timing unavailable · Retry" : job?.status === "error" ? job.error
      : `${job?.phase} · ${Math.round((job?.progress ?? 0) * 100)}%`;
    return <span className={`card-vocal-status is-${loadError ? "error" : job?.status}`} role="status" title={loadError || [label, job?.detail, ...(job?.phases ?? [])].filter(Boolean).join("\n")}>{label}</span>;
  }

  const hidesTrackStatus = (source: number) => currentTrack && ["working", "queued", "error"].includes(jobsSnapshot[vocalJobKey(currentTrack, source)]?.status ?? "");
  const originalJob = comparisons.jobs[0];
  const originalStatus = loadingOriginal ? "LOADING AUDIO"
    : originalJob ? `${originalJob.phase} · ${Math.round(originalJob.progress * 100)}%`
    : activeSource === 0 && isPlaying ? "AUDIBLE" : "ORIGINAL · UNCHANGED";

  const addComparison = <div className="quiet-compare-entry" onDragOver={event => event.preventDefault()} onDrop={event => onDropComparison(event)}>
    <button type="button" aria-label="Add comparison track" disabled={!currentTrack || comparisons.nextTarget() === null} onClick={() => onPickComparison()}><Plus size={15} /> Add comparison</button>
  </div>;

  return (
    <div className="player-console">
      <div className="console-heading">
        <h1 title={trackTitle}>{trackTitle}</h1>
        {unavailableCount > 0 && <div className="library-reconnect-banner"><FolderOpen size={17} /><span><strong>Some music needs to be reconnected.</strong><small>Your queue and order are still here.</small></span><button type="button" onClick={onReconnect}>Reconnect</button></div>}
      </div>
      {hasComparisons && <div className="comparison-stack-actions" role="group" aria-label="Manage comparison tracks">
        <span>{comparisonSlots.length + 1} / 9 tracks</span>
        {comparisonSlots.length < 8 && addComparison}
        <ToolButton aria-label="Clear all comparisons" title="Clear comparisons · Remove tracks 2–9 and their local audio" disabled={comparisons.clearing} onClick={onClearComparisons}><Trash2 size={12} />{comparisons.clearing ? "Clearing…" : "Clear"}</ToolButton>
      </div>}
      <div className={`comparison-deck ${hasComparisons ? "has-version-b" : "is-solo"} ${comparisonSlots.length >= 6 ? "has-many-tracks" : ""}`}>
        <div className="version-a-zone">
          <article className={`waveform-card version-a ${activeSource === 0 ? "is-active" : ""}`} data-track-number="1">
            <div className="waveform-card-heading">
              <button className="source-selector" type="button" aria-label="Listen to track 1" onClick={() => onSelectSource(0)} aria-pressed={activeSource === 0}>1</button>
              <div><small>ORIGINAL</small><strong>{currentTrack ? trackDisplayName(currentTrack.name) : "Choose a track"}</strong></div>
              <span className="waveform-card-tools">{formatTime(primaryDuration)}</span>
            </div>
            <PrecisionWaveform {...waveform} peaks={primaryPeaks} currentTime={currentTime} duration={primaryDuration} timelineDuration={pairedTimeline} label="Track 1" source={0} />
            <div className="waveform-card-foot">
              {cardTools(0, !!currentTrack && !loadingOriginal && !!primaryPeaks.length)}
              {cardVocalStatus(0)}
              <span className={hidesTrackStatus(0) ? "is-job-hidden" : ""}>{originalStatus}</span>
            </div>
            {cardProgress(0)}
          </article>
          {!hasComparisons && <aside className="solo-track-context" aria-label="Solo track details"><span>SOLO MASTER</span><strong>{formatTime(Math.max(0, primaryDuration - currentTime))}</strong><small>remaining</small><i /><p>Drag the waveform<br />to seek</p></aside>}
          {!hasComparisons && addComparison}
        </div>
        {hasComparisons && <div className="comparison-versions" aria-label="Comparison tracks">
          {orderedSlots.map(slot => {
            const expanded = slot === expandedSlot;
            const source = slot.slot;
            const number = source + 1;
            const selected = activeSource === source;
            const ready = slot.status === "ready";
            const needsReconnect = slot.status === "reconnect" || slot.status === "error";
            const job = comparisons.jobs[source];
            const vocalStatus = cardVocalStatus(source);
            const versionLabel = slot.mastering?.settings.mode === "mastering" ? "EQ + MASTERING"
              : slot.eq ? `EQ · ${EQ_PRESETS.find(preset => preset.id === slot.eq?.presetId)?.name ?? "Custom"}`
              : slot.remaster ? `AUDIO REPAIR · ${REPAIR_PRESETS.find(preset => preset.id === slot.remaster?.presetId)?.name}`
              : "COMPARISON";
            const status = slot.status === "loading" ? `LOADING · ${Math.round(slot.loadProgress)}%`
              : needsReconnect ? <button type="button" className="reconnect-version" onClick={() => onPickComparison(source)}>Reconnect audio</button>
              : job ? `${job.phase} · ${Math.round(job.progress * 100)}%`
              : `${formatTime(slot.duration)} · ${selected && isPlaying ? "AUDIBLE" : "READY"}`;

            return <article
              key={slot.id}
              data-track-number={number}
              data-expanded={expanded}
              className={`waveform-card version-b ${selected ? "is-active" : ""} ${expanded ? "is-expanded" : "is-compact"} is-${slot.status}`}
              onClick={event => {
                if (!expanded && ready && !(event.target as Element).closest("button, summary, details, input")) onSelectSource(source);
              }}
              onDragOver={event => event.preventDefault()}
              onDrop={event => onDropComparison(event, source)}
            >
              <div className="waveform-card-heading">
                <button className="source-selector" type="button" aria-label={`Listen to track ${number}`} disabled={comparisons.clearing || needsReconnect || transformJobs.some(job => job.target === source)} onClick={() => onSelectSource(source)} aria-pressed={selected} aria-expanded={expanded}>{number}</button>
                <div>
                  <small title={slot.source ? `From track ${slot.source.number} · ${slot.source.name}` : "Imported comparison"}>{versionLabel}{slot.source && ` · FROM ${slot.source.number}`}</small>
                  <strong title={slot.name}>{!expanded && vocalStatus || trackDisplayName(slot.name)}</strong>
                </div>
                <ComparisonActions number={number} ready={ready} onDownload={() => void comparisons.download(source)} onReplace={() => onPickComparison(source)} onRemove={() => void comparisons.remove(source)} />
              </div>
              <ComparisonCardBody expanded={expanded}>
                <PrecisionWaveform {...waveform} peaks={slot.peaks ?? []} currentTime={expanded ? currentTime : 0} duration={slot.duration} timelineDuration={pairedTimeline} label={`Track ${number}`} source={source} />
                {Math.abs(primaryDuration - slot.duration) > .05 && <div className="comparison-duration-alert"><strong>Different lengths</strong><span>Shared timeline: {formatTime(timelineDuration, true)}</span></div>}
              </ComparisonCardBody>
              <div className="waveform-card-foot">
                {cardTools(source, ready)}
                {vocalStatus}
                <span className={hidesTrackStatus(source) ? "is-job-hidden" : ""} title={slot.error}>{status}</span>
              </div>
              {cardProgress(source)}
            </article>;
          })}
        </div>}
        <div className="console-footer">
          {endedAt !== null && <div className="comparison-status-lane" aria-live="polite">
            <div className="comparison-ended-alert">Track {activeSource + 1} ended at {formatTime(endedAt, true)}. Switch source to hear the remaining audio.</div>
          </div>}
          <div className="console-lower">{lyrics}<button className="open-library-button" type="button" onClick={onOpenLibrary}><Library size={16} /> Browse {trackCount} tracks</button></div>
        </div>
      </div>
    </div>
  );
}

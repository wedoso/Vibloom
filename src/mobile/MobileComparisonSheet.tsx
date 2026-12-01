import { useRef } from "react";
import { ChevronRight, Download, Headphones, MicVocal, Plus, Trash2, Upload } from "lucide-react";
import { trackDisplayName } from "../domain/library";
import { mobileTrackLabel } from "./comparison";
import { formatTime } from "./format";
import MobileSheet from "./MobileSheet";
import type { useMobileComparisonControls } from "./useMobileComparisonControls";
import type { MobileLibrary } from "./useMobileLibrary";

export type MobileComparisonView = { kind: "versions" } | { kind: "version"; source: number };

type Props = {
  view: MobileComparisonView;
  library: Pick<MobileLibrary, "current" | "busy" | "source" | "comparisons">;
  controls: Pick<ReturnType<typeof useMobileComparisonControls>, "busy" | "pendingSource" | "pickFile" | "selectSource">;
  onOpenVersion: (source: number) => void;
  onOpenVocals: () => void;
  onClose: () => void;
};

const desktopToolsHint = <p className="m-picker-hint">For EQ, Mastering, Remaster and more comparison tracks, use Vibloom on desktop. <a href="?ui=desktop">Open desktop version</a>. Desktop uses its own library.</p>;

export default function MobileComparisonSheet({ view, library, controls, onOpenVersion, onOpenVocals, onClose }: Props) {
  const replaceButton = useRef<HTMLButtonElement>(null);
  const original = { slot: 0, name: library.current?.name ?? "Original", duration: library.current?.duration ?? 0, status: library.busy ? "loading" : "ready" };
  const comparisons = Object.values(library.comparisons.slots).sort((a, b) => a.slot - b.slot);

  if (view.kind === "versions") return <MobileSheet title="A/B tracks" onClose={onClose}>
    <p className="m-muted">Tap A or B in Player to switch audio at the same playback position.</p>
    <div className="m-track-manager">
      {[original, ...comparisons].map(({ slot, name }) => <button className="m-managed-track" key={slot} aria-label={`Open track ${mobileTrackLabel(slot)} controls`} onClick={() => onOpenVersion(slot)}>
        <span>{mobileTrackLabel(slot)}</span><strong>{trackDisplayName(name)}</strong><ChevronRight size={18} />
      </button>)}
    </div>
    {!comparisons.length && <button className="m-menu-action" disabled={controls.busy} onClick={() => controls.pickFile()}><Plus size={19} />Add B comparison file</button>}
    {desktopToolsHint}
  </MobileSheet>;

  const version = view.source === 0 ? original : library.comparisons.slots[view.source];
  if (!version) return null;
  const { slot, name, duration, status } = version;
  const selected = library.source === slot;
  const needsReconnect = status === "reconnect" || status === "error";

  const switchToOriginal = async () => {
    if (await controls.selectSource(0)) requestAnimationFrame(() => replaceButton.current?.focus());
  };

  return <MobileSheet title={`Track ${mobileTrackLabel(slot)} · ${slot === 0 ? "Original" : "Comparison"}`} onClose={onClose}>
    <p className="m-version-title">{trackDisplayName(name)}</p>
    <p className="m-muted">{formatTime(duration)} · {needsReconnect ? "Reconnect this file" : selected ? "Selected for listening" : "Ready"}</p>
    <button className="m-button m-primary" disabled={!!library.busy} onClick={() => { void controls.selectSource(slot); onClose(); }}><Headphones size={17} />Listen to this version</button>
    <button className="m-menu-action" onClick={onOpenVocals}><MicVocal size={19} />Vocal lip sync</button>
    {desktopToolsHint}
    {slot > 0 && <>
      <button className="m-menu-action" onClick={() => void library.comparisons.download(slot)}><Download size={18} />Download this version</button>
      {selected && <div className="m-version-replace-help">
        <p id="replace-mobile-b-help" className="m-muted">Switch to A before replacing the B file.</p>
        <button className="m-text-button" disabled={controls.busy || controls.pendingSource === 0} onClick={() => void switchToOriginal()}>Switch to A</button>
      </div>}
      <button ref={replaceButton} className="m-menu-action" aria-describedby={selected ? "replace-mobile-b-help" : undefined} disabled={controls.busy || selected} onClick={() => controls.pickFile(slot)}>
        <Upload size={18} />{needsReconnect ? "Reconnect B file" : "Replace B file"}
      </button>
      <button className="m-menu-action m-danger" onClick={() => { onClose(); void library.comparisons.remove(slot); }}><Trash2 size={18} />Remove this version</button>
    </>}
  </MobileSheet>;
}

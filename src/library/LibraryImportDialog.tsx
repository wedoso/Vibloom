import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import LibraryDialog from "./LibraryDialog";

export type ImportSummary = {
  accepted: number;
  lyrics: number;
  duplicates: number;
  albumId: string;
  ignored: number;
  errors: string[];
};

type Props = {
  importing: boolean;
  summary: ImportSummary | null;
  hasTracks: boolean;
  onDismiss: () => void;
  onOpenLibrary: () => void;
  returnFocus: () => HTMLElement | null;
};

export default function LibraryImportDialog({ importing, summary, hasTracks, onDismiss, onOpenLibrary, returnFocus }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [importing, summary]);

  return <LibraryDialog className="modal-backdrop" labelledBy="import-title" dismissible={!importing} onDismiss={onDismiss} returnFocus={returnFocus}>
    <section className="import-summary">
      {!importing && <button className="sheet-close" type="button" aria-label="Close import summary" onClick={onDismiss}><X size={20} /></button>}
      <h2 ref={heading} id="import-title" tabIndex={-1}>{importing ? "Reading your music…" : "Import complete"}</h2>
      {importing ? <div className="import-loader" aria-label="Indexing audio and matching lyrics" role="status" /> : summary && <>
        <div className="import-stats">
          <div><strong>{summary.accepted}</strong><span>New tracks</span></div>
          <div><strong>{summary.lyrics}</strong><span>Lyrics matched</span></div>
          <div><strong>{summary.duplicates}</strong><span>Reconnected / duplicate</span></div>
          <div><strong>{summary.ignored}</strong><span>Ignored</span></div>
        </div>
        {summary.errors.length > 0 && <div className="import-errors">{summary.errors.map(error => <span key={error}>{error}</span>)}</div>}
        <button className="primary-action" type="button" onClick={onOpenLibrary}>{hasTracks ? "Open library" : "Done"}</button>
      </>}
    </section>
  </LibraryDialog>;
}

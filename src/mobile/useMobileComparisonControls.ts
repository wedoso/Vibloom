import { useRef, useState, type ChangeEvent, type RefObject } from "react";
import { isMobileAudioFile, MOBILE_MAX_FILE_BYTES, type MobileLibrary } from "./useMobileLibrary";

export function useMobileComparisonControls(library: MobileLibrary, fileInput: RefObject<HTMLInputElement | null>, onClosePanel: () => void) {
  const fileTarget = useRef<{ slot: number; trackId: string } | null>(null);
  const switchRequest = useRef(0);
  const [pendingSource, setPendingSource] = useState<number | null>(null);
  const busy = !!library.busy || Object.keys(library.comparisons.jobs).length > 0;

  const pickFile = (slot = library.comparisons.nextTarget()) => {
    if (!library.current || busy) return;
    if (library.engine.selectedSource === slot) {
      library.setMessage("Switch to A before replacing B.");
      return;
    }
    fileTarget.current = { slot, trackId: library.current.id };
    onClosePanel();
    fileInput.current?.click();
  };

  const importSelection = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    const target = fileTarget.current;
    fileTarget.current = null;
    if (!file || !target) return;
    if (target.trackId !== library.current?.id) {
      library.setMessage("The current song changed. Open the comparison picker again.");
      return;
    }
    if (file.size > MOBILE_MAX_FILE_BYTES || !isMobileAudioFile(file)) {
      library.setMessage("Choose a supported music file smaller than 300 MB.");
      return;
    }
    if (!library.engine.getBuffer(0) && !await library.load(target.trackId, false, library.time)) return;
    await library.comparisons.importFile(file, target.slot);
  };

  const selectSource = async (slot: number) => {
    if (!library.current || library.busy) return false;
    const request = ++switchRequest.current;
    setPendingSource(slot);
    try {
      if (!library.engine.getBuffer(0) && !await library.load(library.current.id, false, library.time)) return false;
      if (request !== switchRequest.current) return false;
      await library.comparisons.select(slot);
      return request === switchRequest.current && library.engine.selectedSource === slot;
    } finally {
      if (request === switchRequest.current) setPendingSource(null);
    }
  };

  return { importSelection, pickFile, selectSource, pendingSource, busy };
}

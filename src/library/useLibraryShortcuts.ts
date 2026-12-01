import { useEffect, useEffectEvent } from "react";

type Shortcuts = {
  timingEditorOpen: boolean;
  hasTracks: () => boolean;
  isPreviewing: () => boolean;
  onEscape: (event: KeyboardEvent) => void;
  onTogglePlay: () => void;
  onToggleFocus: () => void;
  onSelectSource: (source: number) => void;
  onSeekBy: (seconds: number) => void;
};

export function useLibraryShortcuts({ timingEditorOpen, hasTracks, isPreviewing, onEscape, onTogglePlay, onToggleFocus, onSelectSource, onSeekBy }: Shortcuts) {
  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    if (event.defaultPrevented || timingEditorOpen || target?.closest("input, textarea, select, [contenteditable='true']")) return;

    const key = event.key.toLowerCase();
    const sourceKey = /^[1-9]$/.test(key);
    if (target?.closest("dialog") && !(sourceKey && isPreviewing())) return;
    if (key === "escape") {
      onEscape(event);
      return;
    }
    if (!hasTracks()) return;

    const modified = event.metaKey || event.ctrlKey || event.altKey;
    if ((key === " " || key === "spacebar") && !event.repeat) {
      if (modified || target?.closest("button, summary, a[href], [role='button'], [role='option'], [role='combobox']")) return;
      event.preventDefault();
      onTogglePlay();
    } else if (key === "f" && !modified && !event.repeat) {
      event.preventDefault();
      onToggleFocus();
    } else if (sourceKey && !modified) {
      event.preventDefault();
      onSelectSource(Number(key) - 1);
    } else if (key === "arrowleft" || key === "arrowright") {
      event.preventDefault();
      onSeekBy(key === "arrowleft" ? -5 : 5);
    }
  });

  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => handleShortcut(event);
    window.addEventListener("keydown", keyDown);
    return () => window.removeEventListener("keydown", keyDown);
  }, []);
}

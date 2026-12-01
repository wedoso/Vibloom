export type LyricTimingSample = { gapMs: number; lateMs: number; skippedLines: number; hidden: boolean; changed: boolean };

// Browser-side observations only: Now Playing and Bluetooth have no receipt API.
// Never retain lyric text, song identity or artwork.
let active = false, checks = 0, writes = 0, maxGapMs = 0, maxLateMs = 0, skippedLines = 0, hiddenChecks = 0;
export const systemLyricsDiagnostics = {
  reset(enabled: boolean) { active = enabled; checks = writes = maxGapMs = maxLateMs = skippedLines = hiddenChecks = 0; },
  record(sample: LyricTimingSample) {
    if (!active) return;
    checks++; writes += Number(sample.changed); hiddenChecks += Number(sample.hidden);
    maxGapMs = Math.max(maxGapMs, sample.gapMs); maxLateMs = Math.max(maxLateMs, sample.lateMs);
    skippedLines += sample.skippedLines;
  },
  read() { return { active, checks, artistWrites: writes, maxCheckGapMs: Math.round(maxGapMs), maxBoundaryLateMs: Math.round(maxLateMs), skippedLines, hiddenChecks, receiverDelivery: "unobservable" }; },
};

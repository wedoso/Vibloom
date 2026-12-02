# Vibloom architecture

The approved local-library, playlist, cache, reconnect, and cross-browser product contract is documented in [library-player.md](library-player.md). This document continues to describe the existing playback and Live2D runtime invariants that the library implementation must preserve.

Vibloom is a static React/Vite application. Audio decoding, analysis, playback, Live2D rendering, and numbered source switching all run inside the browser tab. The production build has no server runtime and remains deployable directly to GitHub Pages.

## Runtime flow

```text
Local File(s)
    │
    ├─ Library index → demand-decoded AudioBuffer slots 1–9 → Web Audio gain/analyser graph
    ├─ Focused legacy comparison → same AudioBuffer scheduling model
    ├─ optional LRC → Unicode decode → timestamp/offset parser → lyric timeline
    │
    ├─ one shared AudioContext clock → synchronized BufferSource nodes
    │                                  └─ 18 ms audible-source gain crossfade
    │
    └─ analyser for audible source
           └─ energy + bass/mid/treble + transient/bass flux
                    ├─ per-track tempo evidence and body-beat scheduler
                    ├─ Hiyori pose/expression state machine
                    ├─ solid music-disc pulse and particles
                    └─ phrase-scale automatic camera
```

`src/LibraryApp.tsx` owns the persistent Player/Library shell and coordinates the library, queue, import flow, and sheets. `src/audio/SynchronizedAudioEngine.ts` owns the single Web Audio clock, decoded A/B buffers, source scheduling, gains, seeking, and lifecycle independently from React. Browser persistence lives behind `src/platform/libraryPlatform.ts`, with the IndexedDB/OPFS implementation in `src/platform/browserLibraryPlatform.ts`; desktop packaging can provide the same contract without changing player UI. `src/lrc.ts` decodes and parses optional lyrics. `src/audioVisual.ts` samples the audible analyser. `src/Live2DStage.tsx` consumes the latest features through a ref so the render loop does not require React state updates at 60 fps.

`src/library/PlayerWorkspace.tsx` renders the desktop console, waveform cards and comparison actions. `LibraryWorkspace` renders the collection views. The shell passes playback state and commands into these surfaces and keeps the stage and transport mounted. Shared library dialogs manage native modal focus and Escape. `src/mobile/MobileListeningOptions.tsx` and `MobileComparisonSheet.tsx` render the dedicated mobile panels using the mobile library's session and playback controls.

## Optional LRC timeline

- One optional lyric timeline belongs to each library track and remains synchronized when the user switches Audio A/B.
- `src/lrc.ts` accepts UTF-8 plus BOM-marked UTF-16LE/UTF-16BE, parses centisecond or millisecond timestamps, applies `[offset:]`, expands repeated timestamps, and combines distinct same-time lines for bilingual lyrics.
- React derives the active line from the same `currentTime` used by the waveform and playhead. The next timestamp defines the current line's fill progress.
- Only the lyric viewport scrolls. Its active line is centered programmatically without moving the document.
- The active fill uses the current source accent: green for A and rose for B. A registered CSS color property smooths the transition during track switching.
- The font stack explicitly falls back through English, Simplified Chinese, Traditional Chinese, and Japanese system/CJK families.
- LRC text is never uploaded. Parsed lines and the source filename are stored with the local library record so the association survives refresh; removing lyrics clears only that track's association.

## Audio clock and A/B behavior

- The landing page uses one import surface for audio files, folders and matching lyrics. In Player, Add comparison imports the next available version. The comparison toolbar and version stack appear when a comparison exists.
- The library player supports nine stable slots. Only the audible BufferSource runs; switching starts the destination at the shared clock’s offset, crossfades for 18 ms, then stops the previous source. Known durations stay available when inactive PCM is evicted; the longest version defines the timeline. The original and audible source stay warm, while an LRU cache targets 256 MiB of decoded PCM. In-flight processing inputs can temporarily add residency; files, renderer textures and DSP scratch are separate. There is no periodic `currentTime` correction loop.
- Unfinished fading sources retain their PCM until `onended` disconnects them and retries LRU eviction. Rapid returns reuse an aligned source and replace its scheduled stop; gain automation holds its current value, and every interrupted fade receives the new end time. This prevents eviction or an obsolete scheduled stop from cutting off an audible transition. Cold decoding runs without pausing the existing source.
- The expanded comparison leads the version stack and aligns with the original in wide windows. A CSS grid transition hides compact card bodies, then unmounts their waveform controls and bars. Selecting the original preserves the last expanded comparison. Bar elements are memoized independently of the playhead.
- Album row moves modify only that album’s ordered `trackIds`, preserving search-hidden songs. The persisted order drives subsequent Play all queues; moving rows does not mutate the current playback queue or another album.
- Selecting or restoring the current track decodes it against a suspended audio graph before playback, so the 144-column waveform is ready while paused. The same decoded buffer is handed to playback, avoiding a second decode and its associated CPU/memory spike.
- `PrecisionWaveform` uses the longest timeline for the scale, cursor and fill. Its seek hit region and accessible range end at the source's duration. The persistent transport keeps full-timeline seeking and uses millisecond readouts while comparisons are present.
- Queue playback and focused comparison use the same scheduled `AudioContext.currentTime` reference for decoded AudioBuffers.
- Switching tracks changes gain only. It never seeks, changes playback rate, or restarts the clock.
- An 18 ms crossfade prevents clicks while preserving comparison timing.
- The longer decoded file defines the shared timeline. A shorter selected source intentionally becomes silent after its own end.
- Player exposes both decoded waveforms, explicit A/B source controls, different-duration and ended-source notices, and visible five-second seek controls. Focus keeps source switching and transport controls but omits the waveform cards.
- Pausing updates the interaction ref, silences the master output, and stops sources in the same input frame.

## Browser storage and recovery

- IndexedDB stores the library index, queue, lyrics, playback position, and each track's Version B relationship.
- OPFS stores browser-owned audio copies. Automatic caching is enabled for new users and applies to both the library master and Version B after a quota check.
- Reload restoration verifies every cached blob before marking it available. Missing copies are downgraded to Reconnect rather than producing a playback failure.
- Clearing cached audio preserves metadata, lyrics, and queue order. Reset Vibloom removes both the index and cached audio.
- Storage persistence requests are best-effort; private browsing, user site-data cleanup, and operating-system pressure can still remove browser-owned files.

## Music feature pipeline

The audible track produces these normalized features:

- `energy`: time-domain RMS used for overall activity.
- `bass`: 35–190 Hz, used for body weight and kick evidence.
- `mid`: 190–2400 Hz, retained in the shared feature contract while Hiyori's facial performance remains authored by the official motion.
- `treble`: 2400–10000 Hz, used for restrained particle activity.
- `transient`: combined broadband energy rise and bass spectral rise.

Raw onsets are not mapped directly to body movement. Fast subdivisions would make Hiyori twitch at hi-hat speed. Instead, Vibloom folds detected intervals into a 0.5–1.0 second body-groove range, accumulates a per-source tempo histogram, and schedules one body beat at a time.

Each scheduled beat starts a 360 ms asymmetric nod envelope: a quick eased downward accent followed by a longer recovery. It is added at low weight to the official listening motion before Physics, so it reads as musical emphasis without replacing Hiyori's authored timing. Gesture strength follows current energy, bass, and onset evidence. The scheduler cannot continue after playback is paused.

## Live2D motion orchestration

Vibloom uses the official Hiyori PRO `t11` runtime, but the clips' emotional and structural meanings are not interchangeable. The player choreography whitelist contains `m01`, `m02`, `m03`, and `m05`; the homepage has a separate welcome whitelist containing raised-arm `m06` and compact celebratory `m08`. `m04` (upset/pouting), `m07` (startled), `m09` (angry/shouting), and `m10` (distressed/shouting) remain in the official package but are never loaded or scheduled.

The motion manager has two explicit states:

- **Homepage:** `m06` supplies the raised-arm greeting and `m08` supplies a short celebratory accent. Each leaves during its first authored return window, before Cubism wraps the PRO loop clock; this avoids an endpoint correction/reset frame on the landing page. Both keep Arm A hidden and Arm B visible, mask the speaking-mouth channel, and transition only within this compatible set.
- **Playing:** `m01`, `m02`, and `m05` form the base listening rotation and `m03` supplies the restrained phrase gesture. All four keep Arm A visible and Arm B hidden at their boundaries. `m02` ignores blush, smile, brow, and mouth expression curves; `m05` ignores its speaking/singing mouth. Vibloom then adds only a small beat accent after the official motion update.
- **Paused or ready:** the Idle group is disabled and all authored motions stop. The SDK's automatic blink, Natural Breath, pointer focus, and Physics remain active, producing a quiet living pose rather than a frozen image.

Every admitted motion declares itself as looping, but several authored curves have different start and end values. A direct modulo loop can therefore produce a visible one-frame pose jump. Vibloom stores the measured endpoint delta for every whitelisted clip, leaves the authored motion unchanged until its final 720 ms, then smoothly returns those curves to their exact starting values. The correction reads Cubism's active motion-queue clock directly rather than integrating the renderer's capped `dt`. It also detects the exact update in which Cubism has already reset that clock to zero while still rendering the old endpoint; that boundary frame receives the complete correction instead of exposing one raw end pose.

The SDK's automatic Idle group remains disabled during both rest and playback. Vibloom starts every clip explicitly, preventing an unscheduled random action from landing between beats.

The PRO files omit fade metadata, which makes the Cubism runtime inject a one-second motion fade and restart it at every loop. Vibloom explicitly disables motion fade-in, fade-out, and loop fade-in for the admitted clips.

Clip changes use a single synthesized joint trajectory. A phrase first queues its requested action; the switch waits for a learned beat inside the outgoing clip's authored return window. At the join, Vibloom stops the outgoing authored controller, captures the one visible pose and its measured joint velocities, and moves that same pose along a cubic Hermite path to the target clip's exact first keyframe. The path is distance-scaled from 380 to 680 ms, preserves the outgoing velocity, and arrives with zero velocity because every admitted clip has a stationary first keyframe. No incoming motion runs underneath it, no two poses are weighted together, and no opacity channel is animated. The exact endpoint is rendered for a complete frame; only on the following update does the target authored clip start at that identical parameter state.

The two compatible sets never use that connector across their boundary. Loading or clearing the first track opens the solid scene curtain; React changes the stage variant only after the curtain fully covers the viewport. During that hidden commit, Vibloom stops the current controller, restores model parameters, sets Arm A/Arm B ownership directly for the destination, and prepares its first pose. The curtain remains opaque for two more paint opportunities before reveal. The unavoidable mesh swap is therefore a scene cut, never a visible motion fade or hard pose jump.

The beat tracker remains the timing authority. Its 360 ms nod begins on every accepted learned beat, independent of the longer authored clip. Full motions may change only on that same beat edge: energetic material can introduce a reviewed gesture after eight beats, restrained material waits sixteen, and all normal changes land on eight-beat phrase boundaries. Gestures return to the rotating base motion on a beat near their authored ending; quiet passages still rotate base motions after a complete cycle. A/B source changes affect gaze, the existing low-weight body accent, and the selected vocal lip-sync envelope.

The first `startMotion` request can occasionally be rejected while Cubism still owns a stale loading or priority reservation. Playback therefore clears stale reservations before requesting `Idle[0]`, then runs a 550 ms watchdog. The watchdog requests the same official motion only when playback is active, no request is in flight, and Cubism's motion queue is genuinely empty. It never stacks multiple motions or falls back to a random Idle clip.

When pause lands partway through an authored gesture or synthesized transition, Vibloom cancels that controller, captures every parameter authored by the admitted whitelist, and eases the complete pose to model defaults for 1.2 seconds with zero velocity at both ends. The handoff runs before Physics and Pose. Eye openness uses a shorter 360 ms transfer into the SDK's live blink value. After the handoff, every channel is released.

## Playback states

### Vocal-driven lip sync

[Spleeter 2-stems FP16](https://github.com/deezer/spleeter) and ONNX Runtime Web
1.24.3 isolate vocals through the same worker on desktop web, Electron and mobile.
`demucs-web` supplies FFT utilities only. The official
[Cubism MotionSync Web plugin](https://github.com/Live2D/CubismWebMotionSyncComponents)
R2 / CRI Core 5.0.4 then supplies continuous A/E/I/O/U strengths. The runtime is
bundled unchanged under its [Live2D license](../public/live2d/motionsync/LICENSE.md).
Separation and classification use separate workers in the same queued job; both
terminate on completion or cancellation. The app supplies timing, persistence,
and the projection onto the two mouth parameters available in these Live2D rigs.

```text
Library selection / decoded A or B → shared job queue → worker
  → Spleeter vocals → MotionSync vowel weights + short-time RMS → saved 50 Hz frames
Playback's shared AudioContext time + selected source + volume
  → stabilized energy / vowel curves → Cubism mouth openness and form
```

Library enters temporary selection mode through **Prepare lip sync** and returns
to normal rows after submission or cancellation. `VocalJobStore` owns task state
and deduplicates by track fingerprint plus A/B source identity. Library and Player
subscribe through `useSyncExternalStore`; progress, errors, cancellation and ready
results are immediately shared. Switching playback does not cancel preparation;
the original source identity guards persistence. The store is disposed with the app.
Library can queue multiple songs without selecting them for playback. Only one
analysis job holds model/decoded audio memory at a time, including Player jobs.
Each Library job decodes independently when its turn arrives; processing never
replaces playback buffers. Cancellation, retry and per-song progress remain
available. Results belong to the original track fingerprint. A newly completed job enables singing for its source automatically; the microphone
then toggles it. Reloaded timing caches wait for explicit activation. Preparation
never starts another audio path.

The 37.5 MiB pinned Spleeter weights are cached locally. Processing uses 12-second
windows with two seconds of context on each side, resampled to 44.1 kHz stereo.
The worker is terminated on cancellation/completion; source identity keeps results
attached to the submitted source. WebGPU is preferred, with single-thread WASM fallback for
static hosting without cross-origin isolation. GPU resources rotate every 24 seconds of audio; GPU initialization failure falls
back to a fresh CPU worker. Progress reports the initialized
ONNX GPU device or CPU fallback. FFT/resampling and viseme classification still
use the CPU; this is not a claim of full GPU utilization. No audio is uploaded.

Playback conservatively repairs 60–100 ms internal energy gaps only when surrounded
by 120 ms of continuous voiced context and consistent dominant vowel evidence.
Changes stay local to the gap and the existing 40 ms kernels; no timeline shift
or extra live smoothing is added. Prepared version-4 caches remain compatible.

RMS gating rejects separator leakage below 0.006 or 1% of mixture power.
MotionSync consumes the identical 44.1 kHz mono downmix of the separated stereo
stem. Native contexts use neutral scales of 1, blend ratio 1 and smoothing 60,
matching the default settings selected in the local comparison. No experimental
controls or alternate classifier remain in the application. Core analyzes one
native window at a time with bounded heap usage; the last partial window is
zero-padded without extending the playable timeline. Native consumed-sample
counts determine timestamps. Causal zero-order sampling writes normalized vowel
weights directly at 50 Hz, avoiding a growing native-rate event list. Window
context is discarded consistently for both RMS and weights.

`articulation.ts` median-filters energy, bridges gate holes up to 40 ms and uses a
slow two-second gain reference. Shape weights never suppress or invent jaw
opening. Finite offline attack/release kernels taper energy changes without
delaying the first voiced frame. Continuous vowel blends retain the selected
comparison's 100 ms visual transitions; there are no discrete vowel winner holds
or old speech-label closure heuristics. Monotone cubic sampling joins frame
slopes without overshoot. The final bridge retains 12 ms attack / 18 ms release
and 25 ms form smoothing, independently of display frame rate. It sets real Core
parameters after motions/physics and leaves other channels alone.

Version 4 stores RMS and five frame-major byte weights (A/E/I/O/U, 0–255).
Quantizing normalized weights bounds per-channel error to half a byte step;
playback renormalizes the saved weights before blending. Each A/B source has its
own cache. Versions 1–3 remain readable library metadata, with files and lyrics
preserved, but are never treated as MotionSync results. Re-preparing or enabling
singing without a current cache runs the new analysis once; Library shows
**Reprepare lip sync** for old caches. Complete version 4 results are reused after
reload, while incomplete or invalid caches are rejected. Seeking samples the
shared clock directly. Silence, zero volume, pause, disabled singing, absent
analysis and ended sources close the mouth.

These are estimated acoustic vowel shapes, not a Mandarin phoneme transcript or
a measured accuracy improvement on singing. Stable AA/E/I/O/U blend weights remain
separate from the generic form axis. Hong Xi has a capability-gated profile for
`Mouthfunnel`, `MouthPuckerWiden`, and `Jawopen`, with authored range scaling and
neutral restoration. A one-time geometry probe rejects unbound parameters and
restores all values. **The bundled Hong Xi export declares these three channels
but none deforms its mesh**. Its existing `ParamMouthForm` / `ParamMouthOpenY`
grid does produce different mouth shapes. For this two-axis rig, stable vowel
blends select calibrated form and aperture gains together: AA (-.15, 1),
E (.35, .75), I (.95, .45), O (-.9, 1.05), U (-1, .6). The second value scales
vocal energy, with a smooth transition and a maximum opening of 1; it never adds
an opening floor. Restrained consonant form accents remain as a bounded offset
around the selected vowel. This separates shallow, wide I from E and smaller, narrow U
from rounder O. Legacy poses without vowel weights retain generic form/opening;
Hiyori and bound advanced rigs retain their existing mappings. These remain
approximations within the authored grid, not independently rigged vowel shapes.
`tests/hong-xi-mouth.test.mjs` exercises the actual shipped `.moc3`, checking
distinct mouth geometry, untouched expression parameters, blends and closures.
MotionSync strengths are projected through the existing rig bridge, so these
models do not require additional `.motionsync3.json` files.

`npm run desktop:smoke:lipsync` runs real separation on a public speech fixture
mixed with synthetic instruments. It checks actual Core openness/form changes,
instrumental rejection, background playback and repeat, cancellation, Library
selection/queue, A/B, volume, seeking, pause and persisted reuse. CI also exercises
WASM with WebGPU disabled. Set `VIBLOOM_TEST_VOCAL_MODEL_DIR` to a directory containing the two Spleeter FP16 weights for local tests.
Private song/LRC cross-checks are diagnostic only and stay outside the repository;
line timing validates rough vocal entry, not phoneme recognition accuracy.

Model selection fades the old host out for 220 ms before disposal and reveals
the replacement after its first complete render. Rapid changes cancel pending
selection timers; reduced-motion skips the transition. Hiyori's greeting reuses
her official m08 welcome or m03 player clip, including while paused, then returns
to the appropriate idle/listening controller without touching playback.

### Ready or paused

- No new onset or scheduled beat can start.
- The listening motion stops and all queued musical beats are cleared immediately.
- The complete authored pose—including admitted arm/hand channels, brows, gaze, shoulder, leg, breath, and ahoge—eases upright over 1.2 seconds before Physics and Pose.
- A/B listening gaze returns to center; pointer gaze remains available.
- SDK blink, restrained Natural Breath, pointer focus, and Physics remain alive.
- The automatic camera holds the framing captured at pause instead of continuing to push or pull.

### Playing

- The restrained official `hiyori_m01` performance starts from its authored beginning, then the beat/phrase scheduler introduces only the reviewed whitelist.
- Facial timing, arms, torso motion, and secondary movement come from the official motion and Physics.
- Scheduled body beats add a restrained, visible nod accent without replacing the authored pose.
- In comparison mode, gaze follows the currently audible A or B track.

Pointer gaze is normalized from Hiyori's rendered head position to the full browser or desktop viewport. A pointer over navigation, waveform, library, or transport space therefore still produces a proportional eye response; the interaction is not bounded to the Live2D host. In comparison mode the audible-source glance remains the automatic baseline, but any pointer movement takes priority for 2.5 seconds before control eases back to A/B listening gaze.

The paused state is intentionally quiet, not a frozen bitmap. Natural secondary motion must not be confused with a rhythmic head or torso gesture.

## Stage visuals and camera

- Both companion themes use the same typography, component sizes, corner shapes and layout rules. Hong Xi's scoped stylesheet changes the room's palette and surface textures; model-independent welcome and transition copy prevents name lengths from reflowing controls. `desktop:smoke:layout` compares actual CSS-pixel bounds before, during and after model switches at 1440×1000, 1024×768 and 390×844, covering welcome, solo/A/B playback, camera presets, Focus, Library and overlays.
- One edge-clean solid circle sits behind Hiyori. Phrase energy controls its slow breathing range. Gated low-frequency accents climb through three accumulated size tiers: roughly 8%, 16%, and 24%, plus a small 4% exact-hit accent. After 580 ms without a qualifying hit, the accumulated tier releases slowly. Opacity stays nearly constant, so the response is legible without flashing.
- The circle fill has no gradient, blur halo, duplicate floor light, or shadow relationship. Player mode applies only a boundary-relative alpha mask so an oversized circle dissolves before neighboring controls clip it.
- The single neutral contact shadow is a Pixi graphic inside Hiyori's camera rig. Its center is offset above the model texture's transparent lower padding so its soft core overlaps the visible soles. It shares the model's position and scale, so wide/close transitions cannot separate the two.
- Automatic camera motion follows phrase-scale energy, never individual onsets.
- Entering the player begins on an upper-body close-up. Mouse-wheel input locks manual framing; the Director control resumes automatic framing.
- Manual framing uses a piecewise render curve: Wide is a larger full-body preset, 162% retains the visible feet, Portrait returns to the authored close-up, and zoom above Portrait adds stronger downward title-safe compensation through the 235% maximum.
- The transient zoom readout keeps a fixed layout size and uses opacity for its reveal. The desktop download fill and active track highlight animate with transforms to keep their layout dimensions fixed.
- Pausing holds the current automatic shot.

## Focus-mode transition

Focus mode changes the composition rather than simply hiding elements:

- a navy editorial iris covers the viewport when entering; a warm paper iris covers it when leaving;
- React commits the focus layout only after the iris is fully opaque;
- Hiyori's Pixi camera receives its additional 0.2× close-up bias, while rig position, model scale, portrait offset, contact shadow, and renderer size snap to the final composition during the hidden frame;
- the curtain stays opaque for two further paint opportunities before revealing the settled stage;
- the score strip, header context, compact transport, Focus button, and camera controls may still use staggered entrance animation after the structural cut.

The Live2D canvas remains mounted throughout. Stage height is not CSS-tweened because that would repeatedly clear and resize Pixi's WebGL backing buffer. Resize observations are coalesced, and the renderer repaints synchronously after a genuine size change. No visible frame contains both a layout resize and a moving Live2D camera, removing the compositor race that previously appeared as character shake.

On initial landing load, the canvas stays hidden while fonts settle and two animation frames recompute the final host bounds. The renderer, model scale, camera rig, and first PRO pose are then painted once at their target geometry before the canvas becomes visible. There is no visible easing from provisional loading coordinates. The welcome camera is fixed at `1.0x`; the player's `1.42x` automatic minimum never leaks into the homepage.

Arm B ownership is assigned only after CubismPose has initialized its model cache, preventing its implicit first-update reset and 0.5-second part fade. Motion connectors use the complete authored first keyframe—including explicit zero-valued Arm B hand channels—so the final connector frame and the target motion's first frame are identical.

The standard waveform cards remain in Player. Focus removes them and retains synchronized lyrics, a compact A/B selector, and the single persistent transport. `prefers-reduced-motion: reduce` disables decorative choreography while preserving the state change.

## Landing-to-player transition

`withSceneTransition` uses a two-phase compositor-friendly curtain. The landing and player remain two arrangements of the same listening room:

- a solid A/B-tinted circle expands to cover the viewport;
- React commits the layout change only after the curtain is opaque;
- the curtain remains opaque for two additional animation frames so React layout and the Pixi camera both finish before reveal;
- the persistent Pixi/Live2D canvas is never captured or duplicated;
- the curtain recedes while track score and console enter in restrained stagger;
- clearing the session uses the same sequence with the alternate accent color.

The interstitial reads “The room is listening.” rather than repeating the product name. The animation uses transform and opacity only, avoiding expensive canvas filters and clip-path snapshots. `prefers-reduced-motion: reduce` skips the curtain and commits the scene immediately.

## Static deployment

`npm run build` emits `dist/` containing static HTML, JavaScript, CSS, images, Cubism Core, and the Hiyori assets. Vite uses relative asset paths, so the same output works at a domain root or a GitHub Pages repository path.

The deployment workflow runs the checks and publishes `dist/`. No API keys, server functions, database, cookies, analytics, or upload endpoint are required.

## Desktop deployment

Electron loads the same `dist/` renderer through the standard, secure `vibloom://app` scheme. The renderer remains sandboxed with Node integration disabled and receives no privileged preload API. The protocol handler limits requests to packaged renderer files, and the main process denies navigation, child windows, webviews, and permission requests.

The stable custom origin preserves the existing IndexedDB metadata and OPFS audio cache behavior. Desktop-specific persistence can later replace `LibraryPlatform` without changing the React shell or synchronized audio engine. Packaging and CI/CD details are documented in [desktop.md](desktop.md).

## Validation

Run the complete suite with:

```bash
npm run check
```

The checks cover the portable build, multilingual/offset/UTF-16 LRC parsing, synchronized audio clock, immediate pause signaling, Live2D parameter ownership, beat scheduling, camera separation, stage-light/shadow invariants, responsive collision rules, and the landing/player transition fallback.

## Lyrics timing playhead

The memoized editor receives a stable clock getter and callbacks, not per-frame
React time. Its uncontrolled range reads AudioContext time through a DOM ref on
each animation frame; the time label and background React UI update at 10 Hz.
A fixed-column CSS Grid and stable scrollbar gutters isolate transport geometry
from changing timestamp precision and lyric selection. Pointer scrubbing pauses playback, gives the thumb exclusive local ownership and
commits once on release/cancel/lost capture. Keyboard seeking commits directly.
The desktop smoke test measures live frame/React commit counts and audio source
restarts as well as export, draft persistence and LRC adjustment.

## Version processing

`useComparisonWorkspace` owns comparison identities, lazily decoded files, slot reservations, cancellable transformations, downloads and cache commits. Each EQ/remaster output records its parent identity and track number; replacing a slot changes its identity and forgets that source’s vocal analysis. Snapshot v3 migrates legacy B to slot 2 with its existing cache key and metadata.

`ProcessingDialog` is shared by six native five-band EQ presets and 17 existing WASM remaster presets. `CardProgress` renders perimeter progress for EQ, remaster and vocal preparation. Heavy jobs share one queue through source loading, DSP and output commit; queued work retains metadata rather than full-song PCM.

The comparison switch keeps the original on its left and the most recently selected version on its right in a 70 px bordered capsule. A 3×3 picker exposes tracks 1–9; comparison numbers roll in 160 ms, while the selection background moves only between original and comparison. The picker supports arrow navigation, number keys and Escape; navigating it does not seek or toggle playback, and closing it restores normal shortcuts. Returning to the original preserves the last expanded comparison. In-app tooltips inherit the card palette across a body portal. `clearAll` invalidates pending reads/commits, cancels transformations and comparison vocal jobs, switches to the original before disconnecting comparison buffers, drops session files/timing, revokes download URLs and deletes persisted comparison audio. The original and shared model cache remain available.

Development explicitly prebundles worker-only FFT/ONNX imports from `index.html`; fixtures and generated artifacts are excluded from the file watcher. This prevents first-use optimization from reloading playback.

Transformation completion never selects or starts its output. A selected output cannot be replaced; its processing destination is reserved against card/reel/keyboard selection while the update runs. This prevents a background commit from forcing playback to another source. The temporary preview session now shares the existing AudioContext and timeline, routes only its input source through a disposable graph, retains the user selection, and restores it on exit. A 25 ms warmup and 18 ms fade avoid compressor-start gaps. EQ drafts and repair presets are keyed by immutable input identity; output settings snapshots are separate from drafts. Full mastering renders tone/dynamics/M-S first, measures processed LUFS in a terminating Worker, then runs an isolated limiter and 4× clipping pass. Resident preview LUFS caches are bounded to 32 scalar entries; no extra source PCM is cached. See [audio processing](audio-processing.md).

Album playback provenance is stored as an optional `LibrarySession.playbackAlbumId`.
The transport resolves artwork only among albums containing the current original
track, preferring the playback album. Album browsing does not change this context;
cover edits, removal and snapshot restore resolve from current album metadata.

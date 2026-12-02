import { FileText, ListMusic, Maximize2, Minimize2, Repeat, Repeat1, Shuffle, Volume2 } from "lucide-react";
import type { LibrarySession } from "../domain/library";
import MobileSheet from "./MobileSheet";

type ListeningPreferences = Pick<LibrarySession, "shuffle" | "repeat" | "systemLyricsEnabled">;
type ListeningPanel = "versions" | "words";

type Props = {
  preferences: ListeningPreferences & Pick<LibrarySession, "volume">;
  focused: boolean;
  onChange: (patch: Partial<ListeningPreferences>) => void;
  onVolumeChange: (volume: number) => void;
  onFocusToggle: () => void;
  onOpen: (panel: ListeningPanel) => void;
  onClose: () => void;
};

const nextRepeat: Record<LibrarySession["repeat"], LibrarySession["repeat"]> = { off: "all", all: "one", one: "off" };

export default function MobileListeningOptions({ preferences, focused, onChange, onVolumeChange, onFocusToggle, onOpen, onClose }: Props) {
  const { shuffle, repeat, systemLyricsEnabled, volume } = preferences;
  const volumePercent = `${Math.round(volume * 100)}%`;

  return <MobileSheet title="Listening options" className="m-listening-options" onClose={onClose}>
    <section className="m-listening-group m-listening-playback" aria-labelledby="m-listening-playback">
      <h3 id="m-listening-playback">Playback</h3>
      <div className="m-listening-toggles">
        <button className="m-button" aria-label="Shuffle" aria-pressed={shuffle} onClick={() => onChange({ shuffle: !shuffle })}><Shuffle size={18} />Shuffle</button>
        <button className="m-button" aria-label={`Repeat: ${repeat}`} aria-pressed={repeat !== "off"} onClick={() => onChange({ repeat: nextRepeat[repeat] })}>
          {repeat === "one" ? <Repeat1 size={18} /> : <Repeat size={18} />}Repeat · {repeat}
        </button>
      </div>
      <label className="m-listening-volume">
        <span><Volume2 size={19} aria-hidden="true" />Volume</span>
        <input aria-label="Volume" aria-valuetext={volumePercent} type="range" min="0" max="1" step="0.01" value={volume} onChange={event => onVolumeChange(Number(event.currentTarget.value))} />
        <span aria-hidden="true">{volumePercent}</span>
      </label>
      <button className="m-menu-action" aria-pressed={focused} onClick={onFocusToggle}>
        {focused ? <Minimize2 size={19} /> : <Maximize2 size={19} />}{focused ? "Exit focus mode" : "Focus mode"}
      </button>
    </section>
    <section className="m-listening-group" aria-labelledby="m-listening-versions">
      <h3 id="m-listening-versions">Versions</h3>
      <button className="m-menu-action" onClick={() => onOpen("versions")}><ListMusic size={19} />A/B tracks</button>
    </section>
    <section className="m-listening-group" aria-labelledby="m-listening-lyrics">
      <h3 id="m-listening-lyrics">Lyrics</h3>
      <button className="m-menu-action" onClick={() => onOpen("words")}><FileText size={19} />Open lyrics</button>
      <label className="m-setting-row">
        <span><strong>Lock-screen &amp; car lyrics <small className="m-beta">Beta</small></strong><small id="lock-screen-lyrics-help">Shows timed lyrics in the system artist field. Display depends on your phone, browser and Bluetooth receiver.</small></span>
        <input type="checkbox" role="switch" aria-label="Lock-screen & car lyrics" aria-describedby="lock-screen-lyrics-help" checked={systemLyricsEnabled !== false} onChange={event => onChange({ systemLyricsEnabled: event.target.checked })} />
      </label>
    </section>
  </MobileSheet>;
}

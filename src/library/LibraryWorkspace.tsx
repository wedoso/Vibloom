import type { ComponentProps, DragEvent, RefObject } from "react";
import { ChevronDown, ChevronLeft, FileAudio, FolderOpen, Music2, Play, Plus, Search, Shuffle } from "lucide-react";
import AlbumCollections from "../AlbumCollections";
import FileDropRegion from "../FileDropRegion";
import { trackDisplayName } from "../domain/library";
import TrackRows from "./TrackRows";
import { formatTime } from "./formatTime";

type Props = {
  headingRef: RefObject<HTMLHeadingElement | null>;
  importTriggerRef: RefObject<HTMLButtonElement | null>;
  search: string;
  onSearch: (value: string) => void;
  unavailableCount: number;
  collections: ComponentProps<typeof AlbumCollections>;
  rows: Omit<ComponentProps<typeof TrackRows>, "displayName" | "duration">;
  vocalSelection: {
    onStart: () => void;
    onChange: (ids: string[]) => void;
    onPrepare: () => void;
    onCancel: () => void;
  };
  importMenu: {
    open: boolean;
    supportsDirectories: boolean;
    isIOS: boolean;
    onToggle: () => void;
    onFiles: () => void;
    onFolder: () => void;
    onReconnect: () => void;
    onDrop: (event: DragEvent<HTMLElement>) => void;
  };
  onBackToAlbums: () => void;
  onPlayAll: (shuffle: boolean) => void;
};

export default function LibraryWorkspace({ headingRef, importTriggerRef, search, onSearch, unavailableCount, collections, rows, vocalSelection, importMenu, onBackToAlbums, onPlayAll }: Props) {
  const { tracks, albums, browsing } = collections;
  const { album, tracks: filteredTracks, selectedIds, selecting } = rows;

  return <div className="library-list-panel">
    {unavailableCount > 0 && <div className="library-reconnect-banner">
      <FolderOpen size={17} /><span><strong>Some music needs to be reconnected.</strong><small>Your playlists and order are still here.</small></span>
      <button type="button" onClick={importMenu.onReconnect}>{importMenu.supportsDirectories ? "Reconnect folder" : "Reconnect files"}</button>
    </div>}
    <div className={`library-list-heading ${album ? "library-album-heading" : ""}`}>
      {album && <span className="library-album-heading-cover">{album.cover ? <img src={album.cover} alt={`${album.name} cover`} draggable={false} /> : <Music2 size={34} strokeWidth={1.2} />}</span>}
      <div>{album ? <>
        <button type="button" className="album-back" onClick={onBackToAlbums}><ChevronLeft size={12} /> Back to albums</button>
        <h1 ref={headingRef} tabIndex={-1}>{album.name}</h1>
        <span>{filteredTracks.length} tracks · Drag rows to reorder</span>
      </> : <>
        <p>{browsing ? "GROUPED COLLECTIONS" : "LOCAL LIBRARY"}</p>
        <h1 ref={headingRef} tabIndex={-1}>{browsing ? <>Virtual <em>albums.</em></> : <>Collected <em>manuscripts.</em></>}</h1>
        <span>{browsing ? `${albums.length} collections · ${tracks.length} tracks` : `${filteredTracks.length} of ${tracks.length} tracks`}</span>
      </>}</div>
      <div className="import-menu-wrap">
        <button ref={importTriggerRef} className="library-import-button" type="button" aria-expanded={importMenu.open} onClick={importMenu.onToggle}><Plus size={17} /><span>Import</span><ChevronDown size={14} /></button>
        {importMenu.open && <div className="import-popover">
          <button type="button" onClick={importMenu.onFiles}><FileAudio size={16} /> Add files</button>
          <button type="button" onClick={importMenu.onFolder}><FolderOpen size={16} /> {importMenu.supportsDirectories ? "Add folder" : "Add files from folder"}</button>
          {importMenu.isIOS && <p style={{ margin: "6px 11px", color: "var(--library-muted)", fontSize: 11, lineHeight: 1.5 }}>In Files, choose Browse → iCloud Drive. You can select multiple music and lyric files.</p>}
        </div>}
      </div>
    </div>
    <AlbumCollections {...collections} />
    {!browsing && <>
      <div className="library-list-toolbar">
        <div><button type="button" onClick={() => onPlayAll(false)}><Play size={16} fill="currentColor" /> Play all</button><button type="button" onClick={() => onPlayAll(true)}><Shuffle size={16} /> Shuffle</button></div>
        <label><Search size={15} /><input type="search" value={search} onChange={event => onSearch(event.target.value)} placeholder="Search your library" /></label>
      </div>
      <div className="library-vocal-toolbar">
        {selecting ? <>
          <label><input type="checkbox" aria-label="Select all visible songs for vocal preparation" checked={filteredTracks.length > 0 && filteredTracks.every(track => selectedIds.includes(track.id))} onChange={event => vocalSelection.onChange(event.target.checked ? filteredTracks.map(track => track.id) : [])} /> Select songs</label>
          <button type="button" disabled={!selectedIds.length} onClick={vocalSelection.onPrepare}>Prepare vocal lip sync{selectedIds.length ? ` (${selectedIds.length})` : ""}</button>
          <button type="button" onClick={vocalSelection.onCancel}>Cancel selection</button>
        </> : <button type="button" onClick={vocalSelection.onStart}>Prepare lip sync</button>}
        <small>Processes in the background · keep listening</small>
      </div>
      <FileDropRegion albumName={album?.name} onFilesDrop={importMenu.onDrop}>
        <div className="track-table" role="table" aria-label="Local music library">
          <div className="track-row track-table-header" role="row"><span>#</span><span>Track</span><span>Status</span><span>Time</span><span /></div>
          <TrackRows {...rows} displayName={trackDisplayName} duration={formatTime} />
          {!filteredTracks.length && <p className="library-empty-results">{search ? "No songs match your search." : "This album is empty. Drop music here, or use Edit album to choose songs from your library."}</p>}
        </div>
      </FileDropRegion>
    </>}
  </div>;
}

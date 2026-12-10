import {CadButton} from "../../native/NativeCadControls";
import { useEffect, useState } from "react";
import { Glyph } from "./Glyph";
import type { DrawingDirectoryEntry, DrawingDirectoryFormat } from "../domain/drawingDirectory";
import { drawingDirectoryMessages } from "../i18n/drawingDirectory";

type Props = {
  entries: readonly DrawingDirectoryEntry[];
  total: number;
  counts: {dwg: number; pdf: number};
  query: string;
  format: DrawingDirectoryFormat;
  setFormat: (format: DrawingDirectoryFormat) => void;
  reset: () => void;
  selectedDrawingId: string;
  pdfAvailable: boolean;
  busy: boolean;
  openingKey: string;
  locale: string;
  onOpen: (entry: DrawingDirectoryEntry) => void;
  compact?: boolean;
};

export function DrawingDirectory({entries, total, counts, query, format, setFormat, reset, selectedDrawingId, pdfAvailable, busy, openingKey, locale, onOpen, compact = false}: Props) {
  const copy = drawingDirectoryMessages(locale), [visible, setVisible] = useState(40);
  useEffect(() => {setVisible(40);}, [query, format, total]);
  const filtered = Boolean(query.trim()) || format !== "all", shown = entries.slice(0, visible);
  return <div className={`cad-source-directory${compact ? " compact" : ""}`}>
    <div className="cad-directory-formats" role="group" aria-label={copy.formats}>
      {(["all", "dwg", "pdf"] as const).map(value => <CadButton type="button" key={value} aria-pressed={format === value} onClick={() => setFormat(value)}>
        {value === "all" ? copy.all : value.toUpperCase()} <span>{value === "all" ? total : counts[value]}</span>
      </CadButton>)}
    </div>
    <p className="cad-directory-count" role="status" aria-live="polite" aria-atomic="true">{copy.showing} {Math.min(visible, entries.length)} {copy.of} {entries.length} {copy.files}{filtered ? ` · ${copy.all} ${total}` : ""}</p>
    <div className="cad-directory-items" aria-label={copy.sources} aria-busy={busy}>
      {shown.map(entry => {
        const selected = Boolean(entry.drawing && entry.drawing.id === selectedDrawingId), opening = openingKey === entry.key;
        const unavailable = entry.format === "pdf" ? !pdfAvailable : !entry.drawing;
        const action = entry.format === "pdf" ? copy.openPdf : copy.selectDwg;
        const size = Number.isFinite(entry.file.sizeBytes) && entry.file.sizeBytes > 0 ? `${new Intl.NumberFormat(locale, {maximumFractionDigits: 1}).format(entry.file.sizeBytes / 1024)} KiB` : "";
        const reason = unavailable ? entry.format === "pdf" ? copy.pdfUnavailable : copy.dwgUnavailable : action;
        return <div key={entry.key} className={`cad-directory-item${selected ? " selected" : ""}`}>
          <CadButton type="button" disabled={busy || unavailable} title={`${entry.file.name} · ${reason}`} aria-label={`${action} · ${entry.file.name}`} aria-current={selected ? "true" : undefined} onClick={() => onOpen(entry)}>
            <Glyph name="drawing" size={18}/><span><strong>{entry.file.name}</strong><small><b>{entry.format.toUpperCase()}</b>{size ? ` · ${size}` : ""}{selected ? ` · ${copy.active}` : ""}</small></span>
            <Glyph name={selected ? "check" : "arrow"} size={14}/>
          </CadButton>
          {opening ? <p className="cad-directory-opening" role="status">{copy.openingPdf}</p> : unavailable ? <p className="cad-directory-unavailable">{reason}</p> : null}
        </div>;
      })}
      {!entries.length ? <p className="cad-directory-empty">{total ? copy.noMatches : copy.empty}</p> : null}
    </div>
    <div className="cad-directory-actions">
      {entries.length > visible ? <CadButton type="button" className="cad-button secondary small" onClick={() => setVisible(count => count + 40)}>{copy.more} ({entries.length - visible})</CadButton> : null}
      {filtered ? <CadButton type="button" className="cad-link" onClick={reset}>{copy.reset}</CadButton> : null}
    </div>
  </div>;
}

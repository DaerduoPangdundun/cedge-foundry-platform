import './CadViewportObjectCaption.css';

export function CadViewportObjectCaption({id, labels, empty}: {
  id: string;
  labels?: ReadonlyMap<string, string>;
  empty: string;
}) {
  const label = id ? labels?.get(id)?.trim() || id : empty;
  return <span className="cad-viewport-object-caption" data-object-id={id || undefined} title={label}>{label}</span>;
}

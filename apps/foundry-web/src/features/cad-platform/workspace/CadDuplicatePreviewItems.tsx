import { Icon, Spinner } from '@blueprintjs/core';
import { cadEditorCopy } from '../i18n/cadEditorCopy';
import { cadDuplicatePreviewCopy } from '../i18n/cadDuplicatePreviewCopy';
import './CadDuplicatePreviewItems.css';

export interface CadDuplicatePreviewItemsView {
  readonly items: readonly { readonly id: string; readonly label: string }[];
  readonly activeId: string;
  readonly phase: 'editing' | 'submitting' | 'accepted';
}

/** Read-only proposal list; these rows never enter the accepted Outliner tree. */
export function CadDuplicatePreviewItems({ view, locale }: {
  view?: CadDuplicatePreviewItemsView;
  locale: string;
}) {
  if (!view?.items.length || view.phase === 'accepted') return null;
  const editor = cadEditorCopy(locale), copy = cadDuplicatePreviewCopy(locale);
  const pending = view.phase === 'submitting';
  return <section className="cad-duplicate-preview-items" data-testid="cad-duplicate-preview-items"
    data-duplicate-phase={view.phase} aria-label={editor.duplicate}>
    <div className="cad-duplicate-preview-items-title" role="status">
      <Icon icon="duplicate" size={14} />
      <strong>{editor.duplicate}</strong><span>{view.items.length}</span>
      {pending ? <Spinner size={12} /> : null}
    </div>
    <ul aria-label={editor.duplicate}>
      {view.items.map(item => <li key={item.id} data-preview-copy-id={item.id}
        aria-current={item.id === view.activeId ? 'true' : undefined}>
        <Icon icon="cube" size={12} /><span title={item.label}>{item.label}</span>
      </li>)}
    </ul>
    <p>{pending ? editor.generating : copy.preview}</p>
  </section>;
}

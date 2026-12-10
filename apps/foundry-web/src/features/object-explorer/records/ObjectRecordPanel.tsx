import type { PlatformObjectRecord } from "#shared/objects";
import type { OntologyResourceBinding } from "#shared/ontology";
import { Button, Icon } from "@blueprintjs/core";
import type { ObjectExplorerCopy } from "../presentation/objectExplorerCopy";
import { displayRecordValue } from "../domain/objectExplorerModel";
import { ObjectRecordActions } from "./ObjectRecordActions";

export function ObjectRecordPanel({
  actionBinding,
  copy,
  projectId,
  record,
  onClose
}: {
  actionBinding?: OntologyResourceBinding;
  copy: ObjectExplorerCopy;
  projectId?: string | null;
  record: PlatformObjectRecord | null;
  onClose: () => void;
}) {
  if (!record) {
    return (
      <aside className="object-explorer-record-panel empty">
        <Icon icon="cube" size={28} />
        <p>{copy.selectObject}</p>
      </aside>
    );
  }

  return (
    <aside className="object-explorer-record-panel">
      <header>
        <span className="object-explorer-record-avatar"><Icon icon="cube" /></span>
        <div>
          <strong>{record.displayName || record.objectId}</strong>
          <small>{record.objectTypeId} · {record.objectId}</small>
        </div>
        <Button aria-label={copy.close} icon="cross" minimal onClick={onClose} />
      </header>
      <section>
        <h3>{copy.properties}</h3>
        <dl>
          {Object.entries(record.properties ?? {}).map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{displayRecordValue(value)}</dd>
            </div>
          ))}
        </dl>
      </section>
      <ObjectRecordActions key={JSON.stringify([projectId, record.objectTypeId, record.objectId])}
        actionBinding={actionBinding} projectId={projectId} record={record} />
      {record.updatedAt ? (
        <footer><Icon icon="time" />{copy.updatedAt}: {copy.dateTime(record.updatedAt)}</footer>
      ) : null}
    </aside>
  );
}

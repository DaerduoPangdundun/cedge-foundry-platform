import { Button, Icon, Tag } from "@blueprintjs/core";
import type { ObjectType } from "../../../shared/types";
import type { ObjectTypeGroupModel } from "../domain/objectExplorerModel";
import type { ObjectExplorerCopy } from "../presentation/objectExplorerCopy";

export function ObjectTypeCatalog({
  groups,
  copy,
  onOpen
}: {
  groups: ObjectTypeGroupModel[];
  copy: ObjectExplorerCopy;
  onOpen: (objectType: ObjectType) => void;
}) {
  if (!groups.length) {
    return <div className="object-explorer-empty">{copy.noTypes}</div>;
  }

  return (
    <div className="object-explorer-groups">
      {groups.map((group) => (
        <section className="object-explorer-group" key={group.id}>
          <header>
            <div>
              <strong>{group.label}</strong>
              <Tag minimal>{group.objectTypes.length}</Tag>
            </div>
            <div className="object-explorer-view-toggle">
              <Button active icon="list" minimal small>{copy.list}</Button>
              <Button disabled icon="graph" minimal small>{copy.graph}</Button>
            </div>
          </header>
          {group.description ? <p>{group.description}</p> : null}
          <div className="object-explorer-card-grid">
            {group.objectTypes.map((objectType) => (
              <button
                className="object-explorer-type-card"
                key={objectType.key}
                onClick={() => onOpen(objectType.source)}
                type="button"
              >
                <span className="object-explorer-type-icon" style={{ background: objectType.color }}>
                  <Icon icon={objectType.icon as never} />
                </span>
                <span className="object-explorer-type-copy">
                  <strong>{objectType.label}</strong>
                  <small>{objectType.description}</small>
                </span>
                <span className="object-explorer-type-meta">
                  {objectType.count !== undefined ? <Tag minimal>{copy.number(objectType.count)}</Tag> : null}
                  <Icon icon="chevron-right" />
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

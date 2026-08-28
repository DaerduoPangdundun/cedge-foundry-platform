import { Button, HTMLSelect, HTMLTable, Icon, Tag } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type { ObjectExplorerCopy } from "../presentation/objectExplorerCopy";
import type { ObjectTypeCardModel, ObjectTypeGroupModel } from "../domain/objectExplorerModel";

type DirectorySort = "name" | "objects" | "properties";

function uniqueCards(groups: ObjectTypeGroupModel[]): ObjectTypeCardModel[] {
  const cards = new Map<string, ObjectTypeCardModel>();
  for (const group of groups) {
    for (const card of group.objectTypes) {
      if (!cards.has(card.id)) cards.set(card.id, card);
    }
  }
  return [...cards.values()];
}

function groupLabels(groups: ObjectTypeGroupModel[]): Map<string, string[]> {
  const labels = new Map<string, string[]>();
  for (const group of groups) {
    for (const card of group.objectTypes) {
      const current = labels.get(card.id) ?? [];
      if (!current.includes(group.label)) current.push(group.label);
      labels.set(card.id, current);
    }
  }
  return labels;
}

export function ObjectTypeDirectory({
  copy,
  groups,
  mode,
  onOpen
}: {
  copy: ObjectExplorerCopy;
  groups: ObjectTypeGroupModel[];
  mode: "objects" | "objectTypes";
  onOpen: (objectTypeId: string) => void;
}) {
  const [sort, setSort] = useState<DirectorySort>("name");
  const labelsByType = useMemo(() => groupLabels(groups), [groups]);
  const cards = useMemo(() => {
    const next = uniqueCards(groups);
    return next.sort((left, right) => {
      if (sort === "objects") return (right.count ?? -1) - (left.count ?? -1) || left.label.localeCompare(right.label);
      if (sort === "properties") return right.propertyCount - left.propertyCount || left.label.localeCompare(right.label);
      return left.label.localeCompare(right.label);
    });
  }, [groups, sort]);

  return (
    <section className="object-explorer-directory">
      <header>
        <div>
          <h2>{mode === "objects" ? copy.objects : copy.objectTypes}</h2>
          <p>{mode === "objects" ? copy.objectsDescription : copy.objectTypesDescription}</p>
        </div>
        <label>
          <span>{copy.sortBy}</span>
          <HTMLSelect
            value={sort}
            onChange={(event) => setSort(event.currentTarget.value as DirectorySort)}
            options={[
              { label: copy.sortName, value: "name" },
              { label: copy.sortObjects, value: "objects" },
              { label: copy.sortProperties, value: "properties" }
            ]}
          />
        </label>
      </header>
      {cards.length ? (
        <HTMLTable compact interactive striped>
          <thead>
            <tr>
              <th>{copy.objectTypeName}</th>
              <th>{copy.group}</th>
              <th>{copy.propertyCount}</th>
              <th>{copy.objectCount}</th>
              <th><span className="object-explorer-sr-only">{copy.explore}</span></th>
            </tr>
          </thead>
          <tbody>
            {cards.map((card) => (
              <tr key={card.id} onDoubleClick={() => onOpen(card.id)}>
                <td>
                  <span className="object-explorer-directory-name">
                    <span className="object-explorer-type-icon" style={{ background: card.color }}>
                      <Icon icon={card.icon as never} />
                    </span>
                    <span><strong>{card.label}</strong><small>{card.description}</small></span>
                  </span>
                </td>
                <td>{(labelsByType.get(card.id) ?? []).map((label) => <Tag key={label} minimal>{label}</Tag>)}</td>
                <td>{card.propertyCount.toLocaleString()}</td>
                <td>{card.count === undefined ? "—" : card.count.toLocaleString()}</td>
                <td><Button icon="arrow-right" minimal small onClick={() => onOpen(card.id)}>{copy.explore}</Button></td>
              </tr>
            ))}
          </tbody>
        </HTMLTable>
      ) : (
        <div className="object-explorer-empty">{copy.noTypes}</div>
      )}
    </section>
  );
}

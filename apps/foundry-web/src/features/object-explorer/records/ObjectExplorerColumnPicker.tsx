import { Button, Checkbox, Popover } from "@blueprintjs/core";
import type { Locale } from "../../../i18n";
import type { ObjectType } from "../../../shared/types";
import { objectExplorerPropertyLabel } from "../domain/objectExplorerFilterModel";
import type { ObjectExplorerCopy } from "../presentation/objectExplorerCopy";

export function ObjectExplorerColumnPicker({
  available,
  columns,
  copy,
  locale,
  objectType,
  onChange
}: {
  available: string[];
  columns: string[];
  copy: ObjectExplorerCopy;
  locale: Locale;
  objectType: ObjectType;
  onChange: (columns: string[]) => void;
}) {
  const visible = new Set(columns);
  const properties = new Map((objectType.properties ?? []).map((property) => [property.id, property]));
  return (
    <Popover placement="bottom-end" usePortal={false} content={(
      <div aria-label={copy.columns} className="object-explorer-columns-menu" role="group">
        {available.map((id) => {
          const property = properties.get(id);
          return (
            <Checkbox
              key={id}
              checked={visible.has(id)}
              label={property ? objectExplorerPropertyLabel(property, locale) : id}
              onChange={() => onChange(available.filter((candidate) => candidate === id ? !visible.has(id) : visible.has(candidate)))}
            />
          );
        })}
      </div>
    )}>
      <Button icon="panel-table" text={copy.columns} />
    </Popover>
  );
}

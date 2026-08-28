import { Checkbox, Icon, Tag } from "@blueprintjs/core";
import type {
  MarketplaceProductResourceOutputOption
} from "../../../shared/types";

export function MarketplaceProductDependencyDisposition({
  externalIds,
  inputLabel,
  objectTypes,
  onChange
}: {
  externalIds: string[];
  inputLabel: string;
  objectTypes: MarketplaceProductResourceOutputOption[];
  onChange(externalIds: string[]): void;
}) {
  const external = new Set(externalIds);
  return (
    <div className="marketplace-product-dependency-disposition">
      {objectTypes.map((objectType) => (
        <div key={objectType.id}>
          <span>
            <Icon icon="cube" />
            <span>
              <strong>{objectType.label}</strong>
              <small>{objectType.id}</small>
            </span>
          </span>
          <Checkbox
            checked={external.has(objectType.id)}
            label={inputLabel}
            onChange={(event) => {
              const next = new Set(external);
              if (event.currentTarget.checked) next.add(objectType.id);
              else next.delete(objectType.id);
              onChange([...next].sort());
            }}
          />
          <Tag minimal intent={external.has(objectType.id) ? "primary" : "none"}>
            {external.has(objectType.id) ? "Input" : "Output"}
          </Tag>
        </div>
      ))}
    </div>
  );
}

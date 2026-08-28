import { Checkbox, Icon, Tag } from "@blueprintjs/core";
import type {
  MarketplaceProductResourceOutputOption
} from "../../../shared/types";

export function MarketplaceProductResourceSelector({
  emptyText,
  onChange,
  options,
  selectedIds,
  title
}: {
  emptyText: string;
  onChange(selectedIds: string[]): void;
  options: MarketplaceProductResourceOutputOption[];
  selectedIds: string[];
  title: string;
}) {
  const selected = new Set(selectedIds);
  return (
    <section className="marketplace-product-resource-selector">
      <header>
        <h3>{title}</h3>
        <Tag minimal>{selected.size}</Tag>
      </header>
      <div className="marketplace-product-resource-selector__list">
        {options.map((option) => (
          <Checkbox
            checked={selected.has(option.id)}
            key={`${option.kind}:${option.id}`}
            onChange={(event) => {
              const next = new Set(selected);
              if (event.currentTarget.checked) next.add(option.id);
              else next.delete(option.id);
              onChange([...next].sort());
            }}
          >
            <span className="marketplace-product-resource-selector__item">
              <Icon icon={option.icon as never} />
              <span>
                <strong>{option.label}</strong>
                <small>{option.description || option.id}</small>
              </span>
            </span>
          </Checkbox>
        ))}
        {!options.length ? <p>{emptyText}</p> : null}
      </div>
    </section>
  );
}

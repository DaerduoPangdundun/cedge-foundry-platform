import { Icon, Tag } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import { statusIntent } from "../../../shared/utils";
import type { ObjectValidationItem, ObjectValidationStatus } from "./ObjectTypeDetailModel";

export function ObjectValidationSummary({
  i18n,
  items,
  status
}: {
  i18n: I18nApi;
  items: ObjectValidationItem[];
  status: ObjectValidationStatus;
}) {
  if (!items.length && status === "unknown") return null;

  return (
    <section className="object-validation-summary">
      <header>
        <span>
          <Icon icon={status === "error" ? "error" : status === "warning" ? "warning-sign" : "tick-circle"} />
          <strong>{i18n.t("table.validation")}</strong>
        </span>
        <Tag minimal intent={statusIntent(status)}>{i18n.status(status)}</Tag>
      </header>
      {items.length ? (
        <div className="object-validation-summary__items">
          {items.map((item) => (
            <span className={`object-validation-summary__item is-${item.severity}`} key={`${item.severity}-${item.message}`}>
              <Icon icon={item.severity === "error" ? "error" : "warning-sign"} />
              <small>{item.message}</small>
            </span>
          ))}
        </div>
      ) : (
        <small className="object-validation-summary__empty">{i18n.status(status)}</small>
      )}
    </section>
  );
}

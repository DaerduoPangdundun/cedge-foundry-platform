import { Icon } from "@blueprintjs/core";
import type { ReactNode } from "react";

export function BuilderField({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="logic-builder-field">
      <h4>{title}</h4>
      {children}
    </section>
  );
}

export function BuilderAccordion({ icon, title, value }: { icon: string; title: string; value: string }) {
  return (
    <section className="logic-builder-accordion">
      <div>
        <Icon icon={icon as never} />
        <strong>{title}</strong>
        <span>{value}</span>
      </div>
      <Icon icon="chevron-down" />
    </section>
  );
}

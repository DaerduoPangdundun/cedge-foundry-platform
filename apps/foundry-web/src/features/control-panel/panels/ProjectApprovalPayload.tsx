import { HTMLTable, Tag } from "@blueprintjs/core";

export function ProjectApprovalPayload({ value, detailsLabel }: { value: unknown; detailsLabel: string }) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  function display(value: unknown): string {
    if (value === null || value === undefined || value === "") return "—";
    if (Array.isArray(value)) return value.map(display).join(", ");
    if (typeof value === "object") {
      const object = value as Record<string, unknown>;
      if (typeof object.objectId === "string") return `${object.objectTypeId ?? ""} · ${object.objectId}`;
      return Object.entries(object).map(([key, item]) => `${key}: ${display(item)}`).join(" · ");
    }
    return String(value);
  }
  return <div className="project-approval-inbox__payload">
    <HTMLTable striped className="project-approval-inbox__fields"><tbody>
      {entries.map(([key, value]) => <tr key={key}>
        <th scope="row">{key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ")}</th>
        <td>{typeof value === "boolean" ? <Tag minimal intent={value ? "success" : "none"}>{String(value)}</Tag> : display(value)}</td>
      </tr>)}
    </tbody></HTMLTable>
    <details className="project-approval-inbox__raw"><summary>{detailsLabel} · JSON</summary><pre>{JSON.stringify(value, null, 2)}</pre></details>
  </div>;
}

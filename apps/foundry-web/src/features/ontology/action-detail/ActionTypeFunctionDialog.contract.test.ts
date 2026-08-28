// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

describe("Action Type Function dialog contract", () => {
  afterEach(() => {
    document.head.replaceChildren();
    document.body.replaceChildren();
  });

  it("keeps the Logic selector interactive and the selected version immutable", () => {
    const source = readFileSync(workspaceFile("ActionTypeRulesTab.tsx"), "utf8");

    expect(source).toContain('className="action-type-function-dialog"');
    expect(source).toMatch(/<HTMLSelect[\s\S]*?id="action-function-id"[\s\S]*?onChange=/u);
    expect(source).toContain('<InputGroup id="action-function-version" readOnly value={functionVersion} />');
    expect(source).not.toContain('<InputGroup disabled id="action-function-id"');
  });

  it("renders readable light-theme text even when an ancestor leaks a dark theme", () => {
    const dialogCss = readFileSync(workspaceFile("ActionTypeRulesTab.css"), "utf8");
    const style = document.createElement("style");
    style.textContent = `
      .bp6-dark .bp6-dialog { color: #f6f7f9; }
      ${dialogCss}
    `;
    document.head.append(style);

    const darkAncestor = document.createElement("div");
    darkAncestor.className = "bp6-dark";
    darkAncestor.innerHTML = `
      <section class="bp6-dialog action-type-function-dialog">
        <div class="bp6-dialog-body">
          <label class="bp6-label">Function</label>
          <div class="bp6-callout">Published Function help</div>
          <input class="bp6-input" readonly value="1.0.0" />
        </div>
      </section>
    `;
    document.body.append(darkAncestor);

    expect(getComputedStyle(darkAncestor.querySelector(".bp6-label")!).color).toBe("#1c2127");
    expect(getComputedStyle(darkAncestor.querySelector(".bp6-callout")!).color).toBe("#394b59");
    expect(getComputedStyle(darkAncestor.querySelector(".bp6-input")!).color).toBe("#5f6b7c");
  });
});

function workspaceFile(name: string): string {
  return join(
    process.cwd(),
    "apps",
    "foundry-web",
    "src",
    "features",
    "ontology",
    "action-detail",
    name
  );
}

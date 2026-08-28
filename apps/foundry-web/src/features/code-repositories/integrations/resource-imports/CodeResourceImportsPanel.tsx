import {
  Button,
  Callout,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  Icon,
  InputGroup,
  Menu,
  MenuItem,
  Popover,
  Spinner,
  Tag
} from "@blueprintjs/core";
import "../../../../styles/vendor/blueprint-deferred-forms.scss";
import type {
  CodeBuildCustomAlias,
  CodeResourceImportCatalogItem,
  CodeResourceImportsResponse,
  CodeResourceImportsUpdateRequest
} from "#shared/code";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FileExplorerRecord, FoundryCodeProjectContext, SectionId } from "../../../../shared/types";
import {
  loadCodeResourceImports,
  updateCodeResourceImports
} from "../../clients/codeRepositoryClient";
import "./CodeResourceImportsPanel.css";

type ResourceFilter = "all" | "ontology" | "models" | "sources" | "functions" | "platformSdk";

const FILTERS: Array<{ id: ResourceFilter; icon?: "cube" | "diagram-tree" | "globe-network" | "function" | "code"; label: string }> = [
  { id: "all", label: "All" },
  { id: "ontology", icon: "cube", label: "Ontology" },
  { id: "functions", icon: "function", label: "Query Functions" },
  { id: "models", icon: "diagram-tree", label: "Models" },
  { id: "sources", icon: "globe-network", label: "Sources" },
  { id: "platformSdk", icon: "code", label: "Platform SDK" }
];

export function CodeResourceImportsPanel({
  defaultPortfolio,
  projectContext,
  repoId,
  onNavigate,
  onOpenFile
}: {
  defaultPortfolio: string;
  projectContext: FileExplorerRecord | FoundryCodeProjectContext | null;
  repoId: string;
  onNavigate: (section: SectionId) => void;
  onOpenFile: (path: string) => void;
}) {
  const context = useMemo(() => ({ defaultPortfolio, projectContext }), [defaultPortfolio, projectContext]);
  const [data, setData] = useState<CodeResourceImportsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [ontologySelectorOpen, setOntologySelectorOpen] = useState(false);
  const [pendingOntologyId, setPendingOntologyId] = useState<string | null>(null);
  const [aliasDialogOpen, setAliasDialogOpen] = useState(false);
  const [aliasOriginalKey, setAliasOriginalKey] = useState<string | null>(null);
  const [aliasKey, setAliasKey] = useState("");
  const [aliasValue, setAliasValue] = useState("");
  const [aliasDescription, setAliasDescription] = useState("");
  const [aliasPresets, setAliasPresets] = useState("");
  const [selectorFilter, setSelectorFilter] = useState<ResourceFilter>("ontology");
  const [sidebarFilter, setSidebarFilter] = useState<ResourceFilter>("all");
  const [selectorQuery, setSelectorQuery] = useState("");
  const [sidebarQuery, setSidebarQuery] = useState("");
  const [cart, setCart] = useState<Set<string>>(() => new Set());
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(["ontology", "functions", "models", "sources"]));

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await loadCodeResourceImports(repoId, context);
      setData(response);
      restartCodeAssist(repoId, response);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load Resource imports.");
    } finally {
      setLoading(false);
    }
  }, [context, repoId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const imported = useMemo(() => (data?.resources ?? []).filter((resource) => {
    if (!resource.imported || !matchesFilter(resource, sidebarFilter)) return false;
    const needle = sidebarQuery.trim().toLocaleLowerCase();
    return !needle || searchable(resource).some((value) => value.includes(needle));
  }), [data, sidebarFilter, sidebarQuery]);

  const available = useMemo(() => (data?.resources ?? []).filter((resource) => {
    if (
      resource.imported
      || (!resource.collection && !resource.modelImport)
      || !matchesFilter(resource, selectorFilter)
    ) return false;
    const needle = selectorQuery.trim().toLocaleLowerCase();
    return !needle || searchable(resource).some((value) => value.includes(needle));
  }), [data, selectorFilter, selectorQuery]);

  const preview = (data?.resources ?? []).find((resource) => resourceKey(resource) === previewKey)
    ?? available[0]
    ?? null;

  function openSelector(filter: ResourceFilter) {
    setSelectorFilter(filter);
    setSelectorQuery("");
    setPreviewKey(null);
    setCart(new Set());
    setSelectorOpen(true);
  }

  function openOntologySelector() {
    setPendingOntologyId(data?.selectedOntologyId ?? data?.ontology?.id ?? null);
    setOntologySelectorOpen(true);
  }

  function openOntologyResources() {
    if (data?.selectedOntologyId) {
      openSelector("ontology");
      return;
    }
    openOntologySelector();
  }

  function repairApiName(resource: CodeResourceImportCatalogItem) {
    setSelectorOpen(false);
    onNavigate(repairSectionForResource(resource));
  }

  function openAliasDialog(alias?: CodeBuildCustomAlias) {
    setAliasOriginalKey(alias?.key ?? null);
    setAliasKey(alias?.key ?? "");
    setAliasValue(alias?.value ?? "");
    setAliasDescription(alias?.description ?? "");
    setAliasPresets(alias?.presets?.join(", ") ?? "");
    setAliasDialogOpen(true);
  }

  async function applyChanges(
    changes: NonNullable<CodeResourceImportsUpdateRequest["changes"]>
  ) {
    if (!data) return;
    setSaving(true);
    setError(null);
    try {
      const response = await updateCodeResourceImports(repoId, {
        ontologyId: data.ontology?.id,
        expectedModifiedAt: data.file?.modifiedAt,
        expectedModelImportsModifiedAt: data.modelImportsFile?.modifiedAt,
        changes
      }, context);
      setData(response);
      setCart(new Set());
      setSelectorOpen(false);
      setAliasDialogOpen(false);
      restartCodeAssist(repoId, response);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update Resource imports.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <aside className="code-side-panel code-resource-imports-panel">
        <header><h2>Resource imports</h2></header>

        <nav className="code-resource-filter-tabs" aria-label="Filter imported resources">
          {FILTERS.filter((item) =>
            item.id !== "platformSdk"
            || data?.repositoryRuntime === "typescript_v2"
            || data?.repositoryRuntime === "python"
          ).map((item) => {
            const count = item.id === "platformSdk"
              ? (data?.aliases?.custom.length ?? 0)
              : item.id === "all"
              ? (data?.resources.filter((resource) => resource.imported).length ?? 0)
              : (data?.resources.filter((resource) => resource.imported && matchesFilter(resource, item.id)).length ?? 0);
            return (
              <Button
                active={sidebarFilter === item.id}
                aria-label={item.label}
                icon={item.icon}
                key={item.id}
                minimal
                onClick={() => setSidebarFilter(item.id)}
                text={item.id === "all" ? "All" : String(count)}
              />
            );
          })}
        </nav>

        <div className="code-resource-search-add">
          <InputGroup
            onValueChange={setSidebarQuery}
            placeholder="Filter…"
            value={sidebarQuery}
          />
          {sidebarFilter === "platformSdk" ? (
            <Button disabled={loading} icon="plus" intent="primary" onClick={() => openAliasDialog()} text="New alias" />
          ) : (
            <Popover
              content={(
                <Menu>
                  <MenuItem icon="cube" onClick={openOntologyResources} text="Ontology" />
                  <MenuItem icon="function" onClick={() => openSelector("functions")} text="Query Functions" />
                  <MenuItem icon="diagram-tree" onClick={() => openSelector("models")} text="Models" />
                  <MenuItem icon="globe-network" onClick={() => openSelector("sources")} text="Sources" />
                </Menu>
              )}
              placement="bottom-end"
            >
              <Button disabled={loading} endIcon="caret-down" intent="primary" text="Add" />
            </Popover>
          )}
        </div>

        {loading && !data ? (
          <div className="code-resource-imports-state"><Spinner size={18} /> Loading resources…</div>
        ) : null}
        {error ? <Callout compact intent="danger">{error}</Callout> : null}
        {data?.diagnostics.map((diagnostic, index) => (
          <Callout compact intent={diagnostic.severity === "error" ? "danger" : "warning"} key={`${diagnostic.path}-${index}`}>
            {diagnostic.message}
          </Callout>
        ))}

        {data && sidebarFilter === "platformSdk" ? (
          <section className="code-custom-aliases">
            <header>
              <div>
                <strong>Custom aliases</strong>
                <small>Portable configuration values for TypeScript v2 and Python Functions.</small>
              </div>
              <Tag minimal>{data.aliases?.custom.length ?? 0}</Tag>
            </header>
            {(data.aliases?.custom ?? []).map((alias) => (
              <div className="code-custom-alias-row" key={alias.key}>
                <Icon icon="property" />
                <span>
                  <strong>{alias.key}</strong>
                  <small>{alias.value}</small>
                  {alias.description ? <em>{alias.description}</em> : null}
                </span>
                <Button aria-label={`Edit ${alias.key}`} icon="edit" minimal small onClick={() => openAliasDialog(alias)} />
                <Button
                  aria-label={`Delete ${alias.key}`}
                  disabled={saving}
                  icon="trash"
                  intent="danger"
                  minimal
                  small
                  onClick={() => void applyChanges([{
                    action: "remove",
                    customAlias: true,
                    key: alias.key
                  }])}
                />
              </div>
            ))}
            {!data.aliases?.custom.length ? (
              <div className="code-resource-imports-state">
                <Icon icon="property" />
                <strong>No custom aliases</strong>
                <span>Select New alias to add portable configuration.</span>
              </div>
            ) : null}
          </section>
        ) : data && imported.length ? (
          <div className="code-resource-groups">
            {FILTERS.filter((item) => item.id !== "all").map((group) => {
              const resources = imported.filter((resource) => matchesFilter(resource, group.id));
              if (!resources.length) return null;
              const isExpanded = expanded.has(group.id);
              return (
                <section key={group.id}>
                  <button
                    className="code-resource-group-heading"
                    onClick={() => setExpanded((current) => toggleSet(current, group.id))}
                    type="button"
                  >
                    <strong>{group.label === "Query Functions" ? "Query Functions" : group.label}</strong>
                    <Tag minimal>{resources.length}</Tag>
                    <Icon icon={isExpanded ? "chevron-down" : "chevron-right"} />
                  </button>
                  {isExpanded ? resources.map((resource) => (
                    <ResourceRow
                      key={resourceKey(resource)}
                      resource={resource}
                      saving={saving}
                      onRemove={() => {
                        const change = resourceChange(resource, "remove");
                        if (change) void applyChanges([change]);
                      }}
                    />
                  )) : null}
                </section>
              );
            })}
          </div>
        ) : data ? (
          <div className="code-resource-imports-state">
            <Icon icon="import" />
            <strong>No resources imported</strong>
            <span>Use Add to import Ontology, Query Functions, Models, or Sources.</span>
          </div>
        ) : null}

        <footer className="code-resource-ontology-footer">
          <span><Icon icon="cube" /><strong>{data?.ontology?.name ?? "Ontology"}</strong></span>
          <Button
            disabled={!data?.ontology}
            minimal
            onClick={openOntologySelector}
            text={data?.ontology ? "Edit" : "Select"}
          />
          <Button minimal small text="resources.json" onClick={() => onOpenFile("resources.json")} />
        </footer>
      </aside>

      <Dialog
        className="code-resource-selector"
        isOpen={selectorOpen}
        onClose={() => setSelectorOpen(false)}
        title={`Add ${filterLabel(selectorFilter)}`}
      >
        <DialogBody>
          <InputGroup
            autoFocus
            leftIcon="search"
            onValueChange={setSelectorQuery}
            placeholder={`Search for ${filterLabel(selectorFilter).toLocaleLowerCase()}…`}
            value={selectorQuery}
          />
          <div className="code-resource-selector-grid">
            <section className="code-resource-selector-list">
              {available.map((resource) => {
                const key = resourceKey(resource);
                return (
                  <button
                    className={`${previewKey === key ? "active" : ""} ${resource.importable ? "" : "blocked"}`}
                    key={key}
                    onClick={() => setPreviewKey(key)}
                    type="button"
                  >
                    <Icon icon={resourceIcon(resource.kind)} />
                    <span><strong>{resource.name}</strong><small>{resource.apiName ?? resource.rid}</small></span>
                    {cart.has(key) ? <Icon icon="tick" intent="primary" /> : null}
                    {!resource.importable ? <Icon icon="warning-sign" intent="warning" /> : null}
                  </button>
                );
              })}
              {!available.length ? <div className="code-resource-imports-state">No matching resources.</div> : null}
            </section>

            <ResourcePreview
              resource={preview}
              selected={Boolean(preview && cart.has(resourceKey(preview)))}
              onToggle={() => {
                if (!preview?.importable) return;
                setCart((current) => toggleSet(current, resourceKey(preview)));
              }}
              onRepairApiName={() => {
                if (preview) repairApiName(preview);
              }}
            />

            <section className="code-resource-selection-overview">
              <header><strong>Selection overview</strong><Tag minimal>{cart.size}</Tag></header>
              <h4>Just added</h4>
              {(data?.resources ?? []).filter((resource) => cart.has(resourceKey(resource))).map((resource) => (
                <button key={resourceKey(resource)} onClick={() => setPreviewKey(resourceKey(resource))} type="button">
                  <Icon icon={resourceIcon(resource.kind)} />
                  <span>{resource.name}</span>
                  <Icon icon="tick" intent="primary" />
                </button>
              ))}
              {!cart.size ? <small>No resources selected.</small> : null}
              <h4>Previously added</h4>
              {(data?.resources ?? []).filter((resource) =>
                resource.imported && matchesFilter(resource, selectorFilter)
              ).map((resource) => (
                <div key={resourceKey(resource)}>
                  <Icon icon={resourceIcon(resource.kind)} /><span>{resource.name}</span><Icon icon="tick" />
                </div>
              ))}
            </section>
          </div>
        </DialogBody>
        <DialogFooter
          actions={(
            <>
              <Button disabled={saving} onClick={() => setSelectorOpen(false)} text="Cancel" />
              <Button
                disabled={!cart.size}
                intent="primary"
                loading={saving}
                onClick={() => void applyChanges((data?.resources ?? [])
                  .filter((resource) => cart.has(resourceKey(resource)))
                  .flatMap((resource) => {
                    const change = resourceChange(resource, "add");
                    return change ? [change] : [];
                  }))}
                text="Confirm selection"
              />
            </>
          )}
        />
      </Dialog>

      <Dialog
        isOpen={aliasDialogOpen}
        onClose={() => setAliasDialogOpen(false)}
        title={aliasOriginalKey ? "Edit custom alias" : "New alias"}
      >
        <DialogBody>
          <FormGroup helperText="Keys must be unique portable identifiers." label="Key" labelFor="custom-alias-key">
            <InputGroup id="custom-alias-key" onValueChange={setAliasKey} value={aliasKey} />
          </FormGroup>
          <FormGroup label="Value" labelFor="custom-alias-value">
            <InputGroup id="custom-alias-value" onValueChange={setAliasValue} value={aliasValue} />
          </FormGroup>
          <FormGroup label="Description (optional)" labelFor="custom-alias-description">
            <InputGroup id="custom-alias-description" onValueChange={setAliasDescription} value={aliasDescription} />
          </FormGroup>
          <FormGroup helperText="Comma-separated values available to Marketplace installers." label="Presets (optional)" labelFor="custom-alias-presets">
            <InputGroup id="custom-alias-presets" onValueChange={setAliasPresets} value={aliasPresets} />
          </FormGroup>
        </DialogBody>
        <DialogFooter
          actions={(
            <>
              <Button disabled={saving} onClick={() => setAliasDialogOpen(false)} text="Cancel" />
              <Button
                disabled={!/^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(aliasKey.trim())}
                intent="primary"
                loading={saving}
                onClick={() => void applyChanges([{
                  action: aliasOriginalKey ? "upsert" : "create",
                  customAlias: true,
                  key: aliasOriginalKey ?? aliasKey.trim(),
                  ...(aliasOriginalKey && aliasOriginalKey !== aliasKey.trim() ? { newKey: aliasKey.trim() } : {}),
                  value: aliasValue,
                  ...(aliasDescription.trim() ? { description: aliasDescription.trim() } : {}),
                  ...(aliasPresets.trim() ? {
                    presets: aliasPresets.split(",").map((preset) => preset.trim()).filter(Boolean)
                  } : {})
                }])}
                text={aliasOriginalKey ? "Save" : "Create"}
              />
            </>
          )}
        />
      </Dialog>

      <Dialog
        className="code-ontology-selector"
        isOpen={ontologySelectorOpen}
        onClose={() => setOntologySelectorOpen(false)}
        title="Select Ontology"
      >
        <DialogBody>
          <p>A code repository can be associated with one Ontology. Changing it replaces the current Ontology imports.</p>
          <div className="code-ontology-selector-list" role="radiogroup" aria-label="Available Ontologies">
            {(data?.availableOntologies ?? (data?.ontology ? [data.ontology] : [])).map((ontology) => (
              <button
                aria-checked={pendingOntologyId === ontology.id}
                className={pendingOntologyId === ontology.id ? "active" : ""}
                key={ontology.id}
                onClick={() => setPendingOntologyId(ontology.id)}
                role="radio"
                type="button"
              >
                <Icon icon="cube" />
                <span>
                  <strong>{ontology.name}</strong>
                  <small>{ontology.id} · Version {ontology.version}</small>
                </span>
                {pendingOntologyId === ontology.id ? <Icon icon="tick" intent="primary" /> : null}
              </button>
            ))}
            {!data?.availableOntologies?.length && !data?.ontology ? (
              <Callout intent="warning">No Ontology is available in the current project scope.</Callout>
            ) : null}
          </div>
        </DialogBody>
        <DialogFooter
          actions={(
            <>
              <Button onClick={() => setOntologySelectorOpen(false)} text="Cancel" />
              <Button
                disabled={!pendingOntologyId}
                intent="primary"
                onClick={() => {
                  setOntologySelectorOpen(false);
                  openSelector("ontology");
                }}
                text="Select"
              />
            </>
          )}
        />
      </Dialog>
    </>
  );
}

function ResourcePreview({
  resource,
  selected,
  onToggle,
  onRepairApiName
}: {
  resource: CodeResourceImportCatalogItem | null;
  selected: boolean;
  onToggle: () => void;
  onRepairApiName: () => void;
}) {
  if (!resource) return <section className="code-resource-preview code-resource-imports-state">Select a resource to preview it.</section>;
  return (
    <section className="code-resource-preview">
      <header>
        <span><Icon icon={resourceIcon(resource.kind)} /><strong>{resource.name}</strong></span>
        <Button
          disabled={!resource.importable}
          onClick={onToggle}
          text={selected ? "Unselect" : "Select"}
        />
      </header>
      <small>{resource.apiName ?? resource.rid}</small>
      {resource.description ? <p>{resource.description}</p> : null}
      <dl>
        <dt>Resource type</dt><dd>{kindLabel(resource.kind)}</dd>
        <dt>Version</dt><dd>{resource.version ?? "Current"}</dd>
        <dt>RID</dt><dd>{resource.rid}</dd>
      </dl>
      {resource.dependencies.length ? (
        <div>
          <h4>Dependencies ({resource.dependencies.length})</h4>
          {resource.dependencies.map((dependency) => (
            <Tag key={`${dependency.collection}:${dependency.rid}`} minimal>
              {dependency.name ?? dependency.rid}
            </Tag>
          ))}
        </div>
      ) : null}
      {resource.warnings.map((warning) => <Callout compact intent="warning" key={warning}>{warning}</Callout>)}
      {needsApiName(resource) ? (
        <Button icon="edit" intent="primary" onClick={onRepairApiName} text="Add API name" />
      ) : null}
    </section>
  );
}

function ResourceRow({
  resource,
  saving,
  onRemove
}: {
  resource: CodeResourceImportCatalogItem;
  saving: boolean;
  onRemove: () => void;
}) {
  const [showDependencies, setShowDependencies] = useState(false);
  return (
    <>
      <div className="code-resource-import-row">
        <Icon icon={resourceIcon(resource.kind)} />
        <span>
          <strong>{resource.name}{resource.dependencies.length ? ` (+${resource.dependencies.length} dependencies)` : ""}</strong>
          <small>{resource.apiName ?? resource.rid}</small>
          {resource.warnings.map((warning) => <em key={warning}>{warning}</em>)}
        </span>
        {resource.dependencies.length ? (
          <Button
            aria-label={`Show dependencies for ${resource.name}`}
            icon={showDependencies ? "chevron-down" : "chevron-right"}
            minimal
            small
            onClick={() => setShowDependencies((value) => !value)}
          />
        ) : null}
        <Button aria-label={`Remove ${resource.name}`} disabled={saving} icon="cross" intent="danger" minimal small onClick={onRemove} />
      </div>
      {showDependencies ? (
        <div className="code-resource-dependencies">
          {resource.dependencies.map((dependency) => (
            <span key={`${dependency.collection}:${dependency.rid}`}><Icon icon="link" />{dependency.name ?? dependency.rid}</span>
          ))}
        </div>
      ) : null}
    </>
  );
}

function resourceKey(resource: CodeResourceImportCatalogItem): string {
  return `${resource.collection ?? resource.kind}:${resource.rid}:${resource.version ?? ""}`;
}

function resourceChange(
  resource: CodeResourceImportCatalogItem,
  action: "add" | "remove"
): NonNullable<CodeResourceImportsUpdateRequest["changes"]>[number] | undefined {
  if (resource.collection) {
    return {
      action,
      collection: resource.collection,
      rid: resource.rid,
      version: resource.version
    };
  }
  if (resource.modelImport) {
    return {
      action,
      model: true,
      rid: resource.modelImport.rid,
      apiName: resource.modelImport.apiName
    };
  }
  return undefined;
}

function searchable(resource: CodeResourceImportCatalogItem): string[] {
  return [resource.name, resource.apiName, resource.rid, resource.description]
    .flatMap((value) => value ? [value.toLocaleLowerCase()] : []);
}

function matchesFilter(resource: CodeResourceImportCatalogItem, filter: ResourceFilter): boolean {
  if (filter === "all") return true;
  if (filter === "platformSdk") return false;
  if (filter === "ontology") return ["object_type", "interface", "link_type", "value_type", "function_interface"].includes(resource.kind);
  if (filter === "models") return ["model", "live_deployment"].includes(resource.kind);
  if (filter === "sources") return resource.kind === "source";
  return resource.kind === "function";
}

function filterLabel(filter: ResourceFilter): string {
  return FILTERS.find((item) => item.id === filter)?.label ?? "resources";
}

function kindLabel(kind: CodeResourceImportCatalogItem["kind"]): string {
  return kind.replaceAll("_", " ");
}

function resourceIcon(kind: CodeResourceImportCatalogItem["kind"]) {
  if (kind === "source") return "globe-network";
  if (kind === "function" || kind === "function_interface") return "function";
  if (kind === "link_type") return "link";
  if (kind === "model" || kind === "live_deployment") return "diagram-tree";
  return "cube";
}

function needsApiName(resource: CodeResourceImportCatalogItem): boolean {
  return !resource.apiName && resource.warnings.some((warning) => /api name/i.test(warning));
}

function repairSectionForResource(resource: CodeResourceImportCatalogItem): SectionId {
  if (resource.kind === "source") return "dataConnection";
  if (resource.kind === "model" || resource.kind === "live_deployment") return "controlPanel";
  return "ontology";
}

function toggleSet<T>(current: Set<T>, value: T): Set<T> {
  const next = new Set(current);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

function restartCodeAssist(repoId: string, response: CodeResourceImportsResponse): void {
  if (!response.codeAssist) return;
  window.dispatchEvent(new CustomEvent("foundry-code-assist-restart", {
    detail: {
      repoId,
      revision: response.codeAssist.revision,
      declarations: response.codeAssist.declarations
    }
  }));
}

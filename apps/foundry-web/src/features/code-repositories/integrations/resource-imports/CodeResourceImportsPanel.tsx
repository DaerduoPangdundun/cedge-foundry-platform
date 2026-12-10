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
import { useI18n } from "../../../../i18n/context";
import type { I18nApi } from "../../../../i18n/core";
import type { FileExplorerRecord, FoundryCodeProjectContext, SectionId } from "../../../../shared/types";
import {
  loadCodeResourceImports,
  updateCodeResourceImports
} from "../../clients/codeRepositoryClient";
import "./CodeResourceImportsPanel.css";

type ResourceFilter = "all" | "ontology" | "models" | "sources" | "functions" | "platformSdk";

const FILTERS: Array<{ id: ResourceFilter; icon?: "cube" | "diagram-tree" | "globe-network" | "function" | "code" }> = [
  { id: "all" },
  { id: "ontology", icon: "cube" },
  { id: "functions", icon: "function" },
  { id: "models", icon: "diagram-tree" },
  { id: "sources", icon: "globe-network" },
  { id: "platformSdk", icon: "code" }
];

export function CodeResourceImportsPanel({
  projectContext,
  repoId,
  onNavigate,
  onOpenFile
}: {
  
  projectContext: FileExplorerRecord | FoundryCodeProjectContext | null;
  repoId: string;
  onNavigate: (section: SectionId) => void;
  onOpenFile: (path: string) => void;
}) {
  const i18n = useI18n();
  const copy = resourceImportsCopy(i18n);
  const context = useMemo(() => ({ projectContext }), [projectContext]);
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
      setError(cause instanceof Error ? cause.message : copy.loadFailed);
    } finally {
      setLoading(false);
    }
  }, [context, copy.loadFailed, repoId]);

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
      setError(cause instanceof Error ? cause.message : copy.updateFailed);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <aside className="code-side-panel code-resource-imports-panel">
        <header><h2>{copy.title}</h2></header>

        <nav className="code-resource-filter-tabs" aria-label={copy.filterImportedAria}>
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
                aria-label={copy.filter(item.id)}
                icon={item.icon}
                key={item.id}
                minimal
                onClick={() => setSidebarFilter(item.id)}
                text={item.id === "all" ? copy.filter("all") : String(count)}
              />
            );
          })}
        </nav>

        <div className="code-resource-search-add">
          <InputGroup
            onValueChange={setSidebarQuery}
            placeholder={copy.filterPlaceholder}
            value={sidebarQuery}
          />
          {sidebarFilter === "platformSdk" ? (
            <Button disabled={loading} icon="plus" intent="primary" onClick={() => openAliasDialog()} text={copy.newAlias} />
          ) : (
            <Popover
              content={(
                <Menu>
                  <MenuItem icon="cube" onClick={openOntologyResources} text={copy.filter("ontology")} />
                  <MenuItem icon="function" onClick={() => openSelector("functions")} text={copy.filter("functions")} />
                  <MenuItem icon="diagram-tree" onClick={() => openSelector("models")} text={copy.filter("models")} />
                  <MenuItem icon="globe-network" onClick={() => openSelector("sources")} text={copy.filter("sources")} />
                </Menu>
              )}
              placement="bottom-end"
            >
              <Button disabled={loading} endIcon="caret-down" intent="primary" text={copy.add} />
            </Popover>
          )}
        </div>

        {loading && !data ? (
          <div className="code-resource-imports-state"><Spinner size={18} /> {copy.loading}</div>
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
                <strong>{copy.customAliases}</strong>
                <small>{copy.customAliasesDescription}</small>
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
                <Button aria-label={copy.editAliasAria(alias.key)} icon="edit" minimal small onClick={() => openAliasDialog(alias)} />
                <Button
                  aria-label={copy.deleteAliasAria(alias.key)}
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
                <strong>{copy.noCustomAliases}</strong>
                <span>{copy.noCustomAliasesDescription}</span>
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
                    <strong>{copy.filter(group.id)}</strong>
                    <Tag minimal>{resources.length}</Tag>
                    <Icon icon={isExpanded ? "chevron-down" : "chevron-right"} />
                  </button>
                  {isExpanded ? resources.map((resource) => (
                    <ResourceRow
                      key={resourceKey(resource)}
                      resource={resource}
                      copy={copy}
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
            <strong>{copy.noResources}</strong>
            <span>{copy.noResourcesDescription}</span>
          </div>
        ) : null}

        <footer className="code-resource-ontology-footer">
          <span><Icon icon="cube" /><strong>{data?.ontology?.name ?? copy.filter("ontology")}</strong></span>
          <Button
            disabled={!data?.ontology}
            minimal
            onClick={openOntologySelector}
            text={data?.ontology ? copy.edit : copy.select}
          />
          <Button minimal small text="resources.json" onClick={() => onOpenFile("resources.json")} />
        </footer>
      </aside>

      <Dialog
        className="code-resource-selector"
        isOpen={selectorOpen}
        onClose={() => setSelectorOpen(false)}
        title={copy.addResource(copy.filter(selectorFilter))}
      >
        <DialogBody>
          <InputGroup
            autoFocus
            leftIcon="search"
            onValueChange={setSelectorQuery}
            placeholder={copy.searchResources(copy.filter(selectorFilter))}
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
              {!available.length ? <div className="code-resource-imports-state">{copy.noMatches}</div> : null}
            </section>

            <ResourcePreview
              resource={preview}
              copy={copy}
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
              <header><strong>{copy.selectionOverview}</strong><Tag minimal>{cart.size}</Tag></header>
              <h4>{copy.justAdded}</h4>
              {(data?.resources ?? []).filter((resource) => cart.has(resourceKey(resource))).map((resource) => (
                <button key={resourceKey(resource)} onClick={() => setPreviewKey(resourceKey(resource))} type="button">
                  <Icon icon={resourceIcon(resource.kind)} />
                  <span>{resource.name}</span>
                  <Icon icon="tick" intent="primary" />
                </button>
              ))}
              {!cart.size ? <small>{copy.noSelected}</small> : null}
              <h4>{copy.previouslyAdded}</h4>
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
              <Button disabled={saving} onClick={() => setSelectorOpen(false)} text={copy.cancel} />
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
                text={copy.confirmSelection}
              />
            </>
          )}
        />
      </Dialog>

      <Dialog
        isOpen={aliasDialogOpen}
        onClose={() => setAliasDialogOpen(false)}
        title={aliasOriginalKey ? copy.editCustomAlias : copy.newAlias}
      >
        <DialogBody>
          <FormGroup helperText={copy.aliasKeyHelp} label={copy.key} labelFor="custom-alias-key">
            <InputGroup id="custom-alias-key" onValueChange={setAliasKey} value={aliasKey} />
          </FormGroup>
          <FormGroup label={copy.value} labelFor="custom-alias-value">
            <InputGroup id="custom-alias-value" onValueChange={setAliasValue} value={aliasValue} />
          </FormGroup>
          <FormGroup label={copy.descriptionOptional} labelFor="custom-alias-description">
            <InputGroup id="custom-alias-description" onValueChange={setAliasDescription} value={aliasDescription} />
          </FormGroup>
          <FormGroup helperText={copy.presetsHelp} label={copy.presetsOptional} labelFor="custom-alias-presets">
            <InputGroup id="custom-alias-presets" onValueChange={setAliasPresets} value={aliasPresets} />
          </FormGroup>
        </DialogBody>
        <DialogFooter
          actions={(
            <>
              <Button disabled={saving} onClick={() => setAliasDialogOpen(false)} text={copy.cancel} />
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
                text={aliasOriginalKey ? copy.save : copy.create}
              />
            </>
          )}
        />
      </Dialog>

      <Dialog
        className="code-ontology-selector"
        isOpen={ontologySelectorOpen}
        onClose={() => setOntologySelectorOpen(false)}
        title={copy.selectOntology}
      >
        <DialogBody>
          <p>{copy.selectOntologyDescription}</p>
          <div className="code-ontology-selector-list" role="radiogroup" aria-label={copy.availableOntologiesAria}>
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
                  <small>{ontology.id} · {copy.version(ontology.version)}</small>
                </span>
                {pendingOntologyId === ontology.id ? <Icon icon="tick" intent="primary" /> : null}
              </button>
            ))}
            {!data?.availableOntologies?.length && !data?.ontology ? (
              <Callout intent="warning">{copy.noOntology}</Callout>
            ) : null}
          </div>
        </DialogBody>
        <DialogFooter
          actions={(
            <>
              <Button onClick={() => setOntologySelectorOpen(false)} text={copy.cancel} />
              <Button
                disabled={!pendingOntologyId}
                intent="primary"
                onClick={() => {
                  setOntologySelectorOpen(false);
                  openSelector("ontology");
                }}
                text={copy.select}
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
  copy,
  selected,
  onToggle,
  onRepairApiName
}: {
  resource: CodeResourceImportCatalogItem | null;
  copy: ResourceImportsCopy;
  selected: boolean;
  onToggle: () => void;
  onRepairApiName: () => void;
}) {
  if (!resource) return <section className="code-resource-preview code-resource-imports-state">{copy.selectToPreview}</section>;
  return (
    <section className="code-resource-preview">
      <header>
        <span><Icon icon={resourceIcon(resource.kind)} /><strong>{resource.name}</strong></span>
        <Button
          disabled={!resource.importable}
          onClick={onToggle}
          text={selected ? copy.unselect : copy.select}
        />
      </header>
      <small>{resource.apiName ?? resource.rid}</small>
      {resource.description ? <p>{resource.description}</p> : null}
      <dl>
        <dt>{copy.resourceType}</dt><dd>{copy.kind(resource.kind)}</dd>
        <dt>{copy.versionLabel}</dt><dd>{resource.version ?? copy.current}</dd>
        <dt>RID</dt><dd>{resource.rid}</dd>
      </dl>
      {resource.dependencies.length ? (
        <div>
          <h4>{copy.dependencies(resource.dependencies.length)}</h4>
          {resource.dependencies.map((dependency) => (
            <Tag key={`${dependency.collection}:${dependency.rid}`} minimal>
              {dependency.name ?? dependency.rid}
            </Tag>
          ))}
        </div>
      ) : null}
      {resource.warnings.map((warning) => <Callout compact intent="warning" key={warning}>{warning}</Callout>)}
      {needsApiName(resource) ? (
        <Button icon="edit" intent="primary" onClick={onRepairApiName} text={copy.addApiName} />
      ) : null}
    </section>
  );
}

function ResourceRow({
  resource,
  copy,
  saving,
  onRemove
}: {
  resource: CodeResourceImportCatalogItem;
  copy: ResourceImportsCopy;
  saving: boolean;
  onRemove: () => void;
}) {
  const [showDependencies, setShowDependencies] = useState(false);
  return (
    <>
      <div className="code-resource-import-row">
        <Icon icon={resourceIcon(resource.kind)} />
        <span>
          <strong>{resource.name}{resource.dependencies.length ? copy.dependencySuffix(resource.dependencies.length) : ""}</strong>
          <small>{resource.apiName ?? resource.rid}</small>
          {resource.warnings.map((warning) => <em key={warning}>{warning}</em>)}
        </span>
        {resource.dependencies.length ? (
          <Button
            aria-label={copy.showDependenciesAria(resource.name)}
            icon={showDependencies ? "chevron-down" : "chevron-right"}
            minimal
            small
            onClick={() => setShowDependencies((value) => !value)}
          />
        ) : null}
        <Button aria-label={copy.removeResourceAria(resource.name)} disabled={saving} icon="cross" intent="danger" minimal small onClick={onRemove} />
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

export function resourceImportsCopy(i18n: I18nApi) {
  const filter = (value: ResourceFilter) => ({
    all: i18n.t("code.resourceImports.filter.all"),
    ontology: i18n.t("code.resourceImports.filter.ontology"),
    functions: i18n.t("code.resourceImports.filter.functions"),
    models: i18n.t("code.resourceImports.filter.models"),
    sources: i18n.t("code.resourceImports.filter.sources"),
    platformSdk: i18n.t("code.resourceImports.filter.platformSdk")
  })[value];
  const kind = (value: CodeResourceImportCatalogItem["kind"]) => ({
    object_type: i18n.t("code.resourceImports.kind.objectType"),
    interface: i18n.t("code.resourceImports.kind.interface"),
    link_type: i18n.t("code.resourceImports.kind.linkType"),
    value_type: i18n.t("code.resourceImports.kind.valueType"),
    function_interface: i18n.t("code.resourceImports.kind.functionInterface"),
    function: i18n.t("code.resourceImports.kind.function"),
    model: i18n.t("code.resourceImports.kind.model"),
    live_deployment: i18n.t("code.resourceImports.kind.liveDeployment"),
    source: i18n.t("code.resourceImports.kind.source")
  })[value];
  return {
    title: i18n.t("code.resourceImports.title"), filterImportedAria: i18n.t("code.resourceImports.filterImportedAria"), filter,
    filterPlaceholder: i18n.t("code.resourceImports.filterPlaceholder"), newAlias: i18n.t("code.resourceImports.newAlias"),
    add: i18n.t("code.resourceImports.add"), loading: i18n.t("code.resourceImports.loading"),
    loadFailed: i18n.t("code.resourceImports.loadFailed"), updateFailed: i18n.t("code.resourceImports.updateFailed"),
    customAliases: i18n.t("code.resourceImports.customAliases"), customAliasesDescription: i18n.t("code.resourceImports.customAliasesDescription"),
    editAliasAria: (key: string) => i18n.t("code.resourceImports.editAliasAria", { key }),
    deleteAliasAria: (key: string) => i18n.t("code.resourceImports.deleteAliasAria", { key }),
    noCustomAliases: i18n.t("code.resourceImports.noCustomAliases"), noCustomAliasesDescription: i18n.t("code.resourceImports.noCustomAliasesDescription"),
    noResources: i18n.t("code.resourceImports.noResources"), noResourcesDescription: i18n.t("code.resourceImports.noResourcesDescription"),
    edit: i18n.t("code.resourceImports.edit"), select: i18n.t("code.resourceImports.select"),
    addResource: (resource: string) => i18n.t("code.resourceImports.addResource", { resource }),
    searchResources: (resource: string) => i18n.t("code.resourceImports.searchResources", { resource }),
    noMatches: i18n.t("code.resourceImports.noMatches"), selectionOverview: i18n.t("code.resourceImports.selectionOverview"),
    justAdded: i18n.t("code.resourceImports.justAdded"), noSelected: i18n.t("code.resourceImports.noSelected"),
    previouslyAdded: i18n.t("code.resourceImports.previouslyAdded"), cancel: i18n.t("code.resourceImports.cancel"),
    confirmSelection: i18n.t("code.resourceImports.confirmSelection"), editCustomAlias: i18n.t("code.resourceImports.editCustomAlias"),
    aliasKeyHelp: i18n.t("code.resourceImports.aliasKeyHelp"), key: i18n.t("code.resourceImports.key"),
    value: i18n.t("code.resourceImports.value"), descriptionOptional: i18n.t("code.resourceImports.descriptionOptional"),
    presetsHelp: i18n.t("code.resourceImports.presetsHelp"), presetsOptional: i18n.t("code.resourceImports.presetsOptional"),
    save: i18n.t("code.resourceImports.save"), create: i18n.t("code.resourceImports.create"),
    selectOntology: i18n.t("code.resourceImports.selectOntology"), selectOntologyDescription: i18n.t("code.resourceImports.selectOntologyDescription"),
    availableOntologiesAria: i18n.t("code.resourceImports.availableOntologiesAria"),
    version: (version: string) => i18n.t("code.resourceImports.version", { version }), noOntology: i18n.t("code.resourceImports.noOntology"),
    selectToPreview: i18n.t("code.resourceImports.selectToPreview"), unselect: i18n.t("code.resourceImports.unselect"),
    resourceType: i18n.t("code.resourceImports.resourceType"), versionLabel: i18n.t("code.resourceImports.versionLabel"),
    current: i18n.t("code.resourceImports.current"), dependencies: (count: number) => i18n.t("code.resourceImports.dependencies", { count }),
    addApiName: i18n.t("code.resourceImports.addApiName"), dependencySuffix: (count: number) => i18n.t("code.resourceImports.dependencySuffix", { count }),
    showDependenciesAria: (name: string) => i18n.t("code.resourceImports.showDependenciesAria", { name }),
    removeResourceAria: (name: string) => i18n.t("code.resourceImports.removeResourceAria", { name }), kind
  };
}

export type ResourceImportsCopy = ReturnType<typeof resourceImportsCopy>;

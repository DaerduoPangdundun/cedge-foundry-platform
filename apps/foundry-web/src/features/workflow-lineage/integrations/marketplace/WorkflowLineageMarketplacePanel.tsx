import { Button, Callout, Checkbox, HTMLSelect, Icon, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type { MarketplaceCatalogResponse, MarketplaceProduct } from "../../../../shared/types";
import type { I18nApi } from "../../../../i18n";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { loadWorkflowLineageMarketplaceCatalog } from "./workflowLineageMarketplaceClient";
import {
  auditMarketplaceProduct,
  localMarketplaceStores,
  marketplaceProductContentCounts,
  marketplaceProductsForStore,
  type WorkflowLineageMarketplacePackageAudit
} from "./WorkflowLineageMarketplaceModel";

export function WorkflowLineageMarketplacePanel({
  currentProjectId,
  graphNodes,
  hiddenNodeIdSet,
  i18n,
  onClose,
  onGraphNodesSelect,
  onRestoreNodes
}: {
  currentProjectId: string | null;
  graphNodes: readonly WorkflowLineageNode[];
  hiddenNodeIdSet: ReadonlySet<string>;
  i18n: I18nApi;
  onClose: () => void;
  onGraphNodesSelect: (nodeIds: string[]) => void;
  onRestoreNodes: (nodeIds: string[]) => void;
}) {
  const [catalog, setCatalog] = useState<MarketplaceCatalogResponse | null>(null);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const locale = i18n.locale;

  useEffect(() => {
    let active = true;
    if (!currentProjectId) {
      setCatalog(null);
      setSelectedStoreId(null);
      setSelectedProductIds([]);
      setError(null);
      return () => { active = false; };
    }
    setLoading(true);
    setError(null);
    
    void loadWorkflowLineageMarketplaceCatalog(currentProjectId)
      .then((response) => {
        if (!active) return;
        setCatalog(response);
        const stores = localMarketplaceStores(response.stores);
        setSelectedStoreId((current) => stores.some((store) => store.storeId === current)
          ? current
          : stores[0]?.storeId ?? null);
        setSelectedProductIds([]);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        const status = reason && typeof reason === "object" && "status" in reason
          ? (reason as { status?: unknown }).status
          : undefined;
        setError(status === 429
          ? i18n.t("workflowLineage.marketplace.rateLimited")
          : reason instanceof Error ? reason.message : i18n.t("workflowLineage.marketplace.loadFailed"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [currentProjectId, locale, reloadToken]);

  const stores = useMemo(() => localMarketplaceStores(catalog?.stores ?? []), [catalog?.stores]);
  const products = useMemo(
    () => marketplaceProductsForStore(catalog?.products ?? [], selectedStoreId),
    [catalog?.products, selectedStoreId]
  );
  const selectedProducts = useMemo(
    () => products.filter((product) => selectedProductIds.includes(product.productId)),
    [products, selectedProductIds]
  );
  const audits = useMemo(
    () => selectedProducts.map((product) => auditMarketplaceProduct(product, graphNodes)),
    [graphNodes, selectedProducts]
  );
  const allNodeIds = useMemo(
    () => Array.from(new Set(audits.flatMap((audit) => audit.nodeIds))),
    [audits]
  );
  const hiddenNodeIds = allNodeIds.filter((nodeId) => hiddenNodeIdSet.has(nodeId));
  const visibleNodeIds = allNodeIds.filter((nodeId) => !hiddenNodeIdSet.has(nodeId));
  const completeCount = audits.filter((audit) => !audit.missingResourceIds.length && !audit.missingInputIds.length).length;
  const missingResourceCount = audits.reduce((total, audit) => total + audit.missingResourceIds.length, 0);
  const missingInputCount = audits.reduce((total, audit) => total + audit.missingInputIds.length, 0);

  function toggleProduct(productId: string) {
    setSelectedProductIds((current) => current.includes(productId)
      ? current.filter((id) => id !== productId)
      : [...current, productId]);
  }

  function addSelectedNodes() {
    if (hiddenNodeIds.length) onRestoreNodes(hiddenNodeIds);
    if (visibleNodeIds.length) onGraphNodesSelect(visibleNodeIds);
  }

  return (
    <aside
      className="workflow-lineage-branch-panel workflow-lineage-marketplace-panel workflow-lineage-floating-ui"
      data-testid="workflow-lineage-marketplace-panel"
    >
      <header>
        <div>
          <strong><Icon icon="shopping-cart" />{i18n.t("workflowLineage.home.marketplaceProducts")}</strong>
          <span>{i18n.t("workflowLineage.home.productsDescription")}</span>
        </div>
        <Button
          aria-label={i18n.t("workflowLineage.marketplace.close")}
          icon="cross"
          minimal
          onClick={onClose}
          small
          title={i18n.t("workflowLineage.marketplace.close")}
        />
      </header>

      {loading ? (
        <div className="workflow-lineage-marketplace-loading"><Icon icon="refresh" />{i18n.t("workflowLineage.marketplace.loading")}</div>
      ) : error ? (
        <div className="workflow-lineage-marketplace-error">
          <Callout intent="danger">{error}</Callout>
          <Button
            icon="refresh"
            onClick={() => setReloadToken((current) => current + 1)}
            text={i18n.t("workflowLineage.marketplace.retry")}
          />
        </div>
      ) : !stores.length ? (
        <div className="workflow-lineage-marketplace-empty">
          <Icon icon="shopping-cart" />
          <strong>{i18n.t("workflowLineage.marketplace.noLocalStores")}</strong>
          <span>{i18n.t("workflowLineage.marketplace.localStoresOnly")}</span>
        </div>
      ) : (
        <>
          <label className="workflow-lineage-marketplace-store-select">
            <span>{i18n.t("workflowLineage.marketplace.store")}</span>
            <HTMLSelect
              fill
              value={selectedStoreId ?? ""}
              onChange={(event) => {
                setSelectedStoreId(event.currentTarget.value || null);
                setSelectedProductIds([]);
              }}
            >
              {stores.map((store) => <option key={store.storeId} value={store.storeId}>{store.name}</option>)}
            </HTMLSelect>
          </label>

          <section className="workflow-lineage-marketplace-product-picker" aria-label={i18n.t("workflowLineage.marketplace.addProduct")}>
            <div className="workflow-lineage-marketplace-section-title">
              <strong>{i18n.t("workflowLineage.marketplace.addProduct")}</strong>
              <Tag minimal>{i18n.number(products.length)}</Tag>
            </div>
            {products.map((product) => (
              <div className="workflow-lineage-marketplace-product-option" key={product.productId}>
                <Checkbox
                  checked={selectedProductIds.includes(product.productId)}
                  label={product.name}
                  onChange={() => toggleProduct(product.productId)}
                />
                <small>{i18n.t("workflowLineage.marketplace.packageVersion", { version: product.version })}</small>
              </div>
            ))}
            {!products.length ? <span className="workflow-lineage-marketplace-muted">{i18n.t("workflowLineage.marketplace.noProductsInStore")}</span> : null}
          </section>

          {selectedProducts.length ? (
            <>
              <section className="workflow-lineage-marketplace-summary" aria-label={i18n.t("workflowLineage.marketplace.summary")}>
                <SummaryStat label={i18n.t("workflowLineage.marketplace.packages")} value={selectedProducts.length} />
                <SummaryStat label={i18n.t("workflowLineage.marketplace.completePackages")} value={completeCount} />
                <SummaryStat label={i18n.t("workflowLineage.marketplace.missingResources")} value={missingResourceCount} />
                <SummaryStat label={i18n.t("workflowLineage.marketplace.missingInputs")} value={missingInputCount} />
              </section>
              <section className="workflow-lineage-marketplace-products">
                {audits.map((audit) => <MarketplaceProductAudit key={audit.product.productId} audit={audit} i18n={i18n} onInspect={() => onGraphNodesSelect(audit.nodeIds)} />)}
              </section>
              <Button
                className="workflow-lineage-marketplace-add-nodes"
                disabled={!allNodeIds.length}
                icon="plus"
                intent="primary"
                onClick={addSelectedNodes}
                text={i18n.t("workflowLineage.marketplace.addAllNodes", { count: i18n.number(allNodeIds.length) })}
              />
            </>
          ) : null}
        </>
      )}
    </aside>
  );
}

function SummaryStat({ label, value }: { label: string; value: number }) {
  return <span><strong>{value}</strong><small>{label}</small></span>;
}

function MarketplaceProductAudit({
  audit,
  i18n,
  onInspect
}: {
  audit: WorkflowLineageMarketplacePackageAudit;
  i18n: I18nApi;
  onInspect: () => void;
}) {
  const counts = marketplaceProductContentCounts(audit.product);
  const complete = !audit.missingResourceIds.length && !audit.missingInputIds.length;
  const resourceCount = Object.values(counts).reduce((total, count) => total + count, 0);
  const missingInputLabels = audit.product.inputs
    .filter((input) => audit.missingInputIds.includes(input.id))
    .map((input) => input.label || input.id);
  return (
    <article className={complete ? "complete" : "needs-attention"} data-testid="workflow-lineage-marketplace-audit">
      <header>
        <span><Icon icon={complete ? "tick-circle" : "warning-sign"} /><strong title={audit.product.name}>{audit.product.name}</strong></span>
        <Tag minimal intent={complete ? "success" : "warning"}>{i18n.t(complete ? "workflowLineage.marketplace.complete" : "workflowLineage.marketplace.needsAttention")}</Tag>
      </header>
      <small>{i18n.t("workflowLineage.marketplace.packageVersion", { version: audit.product.version })}</small>
      <div className="workflow-lineage-marketplace-checks">
        <span><Icon icon="cube" />{i18n.t("workflowLineage.marketplace.graphResourceCheck", { count: i18n.number(audit.nodeIds.length), total: i18n.number(resourceCount) })}</span>
        <span><Icon icon="inbox" />{i18n.t("workflowLineage.marketplace.inputCheck", { count: i18n.number(audit.missingInputIds.length) })}</span>
      </div>
      {audit.missingResourceIds.length ? (
        <div className="workflow-lineage-marketplace-missing-list">
          <strong>{i18n.t("workflowLineage.marketplace.missingResources")}</strong>
          <p>{audit.missingResourceIds.map((resourceId) => <code key={resourceId}>{resourceId}</code>)}</p>
        </div>
      ) : null}
      {missingInputLabels.length ? (
        <div className="workflow-lineage-marketplace-missing-list">
          <strong>{i18n.t("workflowLineage.marketplace.missingInputs")}</strong>
          <p>{missingInputLabels.map((label) => <code key={label}>{label}</code>)}</p>
        </div>
      ) : null}
      <div className="workflow-lineage-marketplace-audit-actions">
        <Button minimal small icon="locate" onClick={onInspect} text={i18n.t("workflowLineage.marketplace.inspectOnGraph")} />
      </div>
    </article>
  );
}

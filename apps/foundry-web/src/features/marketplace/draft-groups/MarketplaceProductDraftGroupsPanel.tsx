import {
  Button,
  Callout,
  Checkbox,
  HTMLSelect,
  Icon,
  InputGroup,
  Spinner,
  Tag,
} from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { apiGet, apiPost } from "../../../shared/api";
import { withProjectIdQuery } from "../../../shared/project-query";
import type {
  MarketplaceProduct,
  MarketplaceProductDraftGroup,
  MarketplaceProductDraftGroupInputMove,
  MarketplaceProductDraftGroupPreviewResponse,
  MarketplaceProductDraftGroupPublishResponse,
  MarketplaceProductDraftGroupRequest,
  MarketplaceProductDraftGroupsResponse,
  MarketplaceStore,
} from "../../../shared/types";
import { marketplaceProductNewVersionRequest } from "../product-builder/MarketplaceProductBuilderModel";
import "./MarketplaceProductDraftGroupsPanel.css";

export function MarketplaceProductDraftGroupsPanel({
  canCreate,
  canPublish,
  onChanged,
  onNotice,
  products,
  projectId,
  store,
}: {
  canCreate: boolean;
  canPublish: boolean;
  onChanged(): Promise<void> | void;
  onNotice(message: string): void;
  products: MarketplaceProduct[];
  projectId: string;
  store: MarketplaceStore;
}) {
  const i18n = useI18n();
  const [groups, setGroups] = useState<MarketplaceProductDraftGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyGroupId, setBusyGroupId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const storeProducts = useMemo(
    () => products.filter((product) => product.storeId === store.storeId),
    [products, store.storeId],
  );

  const loadGroups = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const response = await apiGet<MarketplaceProductDraftGroupsResponse>(
        withProjectIdQuery("/api/marketplace/draft-groups", projectId),
        { signal },
      );
      if (!signal?.aborted) {
        setGroups(response.groups.filter((group) => group.storeId === store.storeId));
        if (response.truncated) onNotice(i18n.t("marketplace.draftGroupsTruncated"));
      }
    } catch (error) {
      if (!signal?.aborted) onNotice(error instanceof Error ? error.message : String(error));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [i18n, onNotice, projectId, store.storeId]);

  useEffect(() => {
    const controller = new AbortController();
    void loadGroups(controller.signal);
    return () => controller.abort();
  }, [loadGroups]);

  async function publishGroup(group: MarketplaceProductDraftGroup) {
    setBusyGroupId(group.groupId);
    try {
      const response = await apiPost<MarketplaceProductDraftGroupPublishResponse>(
        withProjectIdQuery(
          `/api/marketplace/draft-groups/${encodeURIComponent(group.groupId)}/publish`,
          projectId,
        ),
        {
          notes: [`Published from Marketplace draft group '${group.title}'.`],
        },
      );
      if (!response.ok) {
        const failed = response.items.find((item) => item.status === "failed");
        onNotice(failed?.error ?? i18n.t("marketplace.draftGroupPublishFailed"));
      } else {
        onNotice(i18n.t("marketplace.draftGroupPublished", { name: group.title }));
      }
      await Promise.all([loadGroups(), onChanged()]);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : String(error));
      await loadGroups();
    } finally {
      setBusyGroupId(null);
    }
  }

  return (
    <section className="marketplace-draft-groups" aria-label={i18n.t("marketplace.draftGroups")}>
      <div className="marketplace-draft-groups__heading">
        <div>
          <h2>{i18n.t("marketplace.draftGroups")}</h2>
          <span>{i18n.t("marketplace.draftGroupsDescription")}</span>
        </div>
        <Button
          disabled={!canCreate || !storeProducts.length}
          icon="new-object"
          intent="primary"
          onClick={() => setDialogOpen(true)}
          text={i18n.t("marketplace.createDraftGroup")}
        />
      </div>

      {loading ? (
        <div className="marketplace-draft-groups__loading"><Spinner size={24} /></div>
      ) : groups.length ? (
        <div className="marketplace-draft-groups__list">
          {groups.map((group) => (
            <DraftGroupCard
              busy={busyGroupId === group.groupId}
              canPublish={canPublish}
              group={group}
              key={group.groupId}
              onPublish={() => void publishGroup(group)}
            />
          ))}
        </div>
      ) : (
        <Callout icon="diagram-tree" title={i18n.t("marketplace.noDraftGroups")}>
          {i18n.t("marketplace.noDraftGroupsDescription")}
        </Callout>
      )}

      {dialogOpen ? (
        <CreateDraftGroupDialog
          onClose={() => setDialogOpen(false)}
          onCreated={async (group) => {
            setDialogOpen(false);
            onNotice(i18n.t("marketplace.draftGroupCreated", { name: group.title }));
            await loadGroups();
          }}
          onNotice={onNotice}
          products={storeProducts}
          projectId={projectId}
          store={store}
        />
      ) : null}
    </section>
  );
}

function DraftGroupCard({
  busy,
  canPublish,
  group,
  onPublish,
}: {
  busy: boolean;
  canPublish: boolean;
  group: MarketplaceProductDraftGroup;
  onPublish(): void;
}) {
  const i18n = useI18n();
  const groupNodes = group.nodes.filter((node) => node.scope === "group");
  const externalNodes = group.nodes.filter((node) => node.scope === "published");
  const statusIntent = group.status === "published"
    ? "success"
    : group.status === "failed"
      ? "danger"
      : group.status === "partially_published"
        ? "warning"
        : "primary";
  return (
    <article className="marketplace-draft-group-card">
      <header>
        <div>
          <strong>{group.title}</strong>
          <small>{group.groupId}</small>
        </div>
        <Tag intent={statusIntent} minimal>
          {i18n.t(`marketplace.draftGroupStatus.${group.status}`)}
        </Tag>
      </header>
      <div className="marketplace-draft-group-card__order">
        <span>{i18n.t("marketplace.publishOrder")}</span>
        <div>
          {group.publishOrder.map((productId, index) => {
            const node = groupNodes.find((candidate) => candidate.productId === productId);
            return (
              <span key={productId}>
                {index ? <Icon icon="arrow-right" /> : null}
                <Tag icon={node?.draftStatus === "published" ? "tick" : "cube"} minimal>
                  {node?.productName ?? productId} v{node?.version}
                </Tag>
              </span>
            );
          })}
        </div>
      </div>
      {externalNodes.length ? (
        <div className="marketplace-draft-group-card__external">
          <Icon icon="link" />
          <span>{i18n.t("marketplace.linkedPublishedProducts", { count: externalNodes.length })}</span>
        </div>
      ) : null}
      {group.validation.issues.map((issue) => (
        <Callout intent="danger" icon="error" key={issue}>{issue}</Callout>
      ))}
      {group.validation.warnings.map((warning) => (
        <Callout intent="warning" icon="warning-sign" key={warning}>{warning}</Callout>
      ))}
      <footer>
        <span>{i18n.t("marketplace.productsCount", { count: group.productIds.length })}</span>
        {group.status !== "published" ? (
          <Button
            disabled={!canPublish || !group.validation.ok}
            icon="cloud-upload"
            intent="success"
            loading={busy}
            onClick={onPublish}
            text={group.status === "partially_published"
              ? i18n.t("marketplace.resumeDraftGroupPublish")
              : i18n.t("marketplace.publishDraftGroup")}
          />
        ) : null}
      </footer>
    </article>
  );
}

function CreateDraftGroupDialog({
  onClose,
  onCreated,
  onNotice,
  products,
  projectId,
  store,
}: {
  onClose(): void;
  onCreated(group: MarketplaceProductDraftGroup): Promise<void> | void;
  onNotice(message: string): void;
  products: MarketplaceProduct[];
  projectId: string;
  store: MarketplaceStore;
}) {
  const i18n = useI18n();
  const [title, setTitle] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [moveTargets, setMoveTargets] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<MarketplaceProductDraftGroupPreviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const selectedProducts = products.filter((product) => selectedIds.has(product.productId));
  const movableInputs = selectedProducts.flatMap((product) => product.inputs.flatMap((input) =>
    input.ontologyObjectDependency || input.resourceDependency
      ? [{ product, input }]
      : []
  ));

  function request(groupId?: string): MarketplaceProductDraftGroupRequest {
    return marketplaceProductDraftGroupRequest({
      groupId,
      moveTargets,
      products: selectedProducts,
      storeId: store.storeId,
      title,
    });
  }

  async function previewGroup() {
    setBusy(true);
    try {
      setPreview(await apiPost<MarketplaceProductDraftGroupPreviewResponse>(
        withProjectIdQuery("/api/marketplace/draft-groups/preview", projectId),
        request(preview?.group.groupId),
      ));
    } catch (error) {
      onNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function createGroup() {
    if (!preview?.group.validation.ok) return;
    setBusy(true);
    try {
      const created = await apiPost<MarketplaceProductDraftGroupPreviewResponse>(
        withProjectIdQuery("/api/marketplace/draft-groups", projectId),
        request(preview.group.groupId),
      );
      await onCreated(created.group);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="marketplace-dialog-backdrop" role="presentation">
      <form
        aria-label={i18n.t("marketplace.createDraftGroup")}
        aria-modal="true"
        className="marketplace-dialog marketplace-draft-group-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          void (preview?.group.validation.ok ? createGroup() : previewGroup());
        }}
        role="dialog"
      >
        <div className="marketplace-dialog__heading">
          <div>
            <h2>{i18n.t("marketplace.createDraftGroup")}</h2>
            <p>{i18n.t("marketplace.createDraftGroupDescription")}</p>
          </div>
          <Button disabled={busy} icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className="marketplace-draft-group-dialog__body">
          <label>
            <span>{i18n.t("marketplace.draftGroupTitle")}</span>
            <InputGroup
              disabled={busy}
              onChange={(event) => { setTitle(event.currentTarget.value); setPreview(null); }}
              placeholder={i18n.t("marketplace.draftGroupTitlePlaceholder")}
              value={title}
            />
          </label>
          <section>
            <h3>{i18n.t("marketplace.selectProductsForGroup")}</h3>
            <div className="marketplace-draft-group-dialog__products">
              {products.map((product) => (
                <Checkbox
                  checked={selectedIds.has(product.productId)}
                  disabled={busy}
                  key={product.productId}
                  label={`${product.name} · v${product.version}`}
                  onChange={() => {
                    setSelectedIds((current) => {
                      const next = new Set(current);
                      if (next.has(product.productId)) next.delete(product.productId);
                      else next.add(product.productId);
                      return next;
                    });
                    setPreview(null);
                  }}
                />
              ))}
            </div>
          </section>
          {movableInputs.length && selectedProducts.length > 1 ? (
            <section>
              <h3>{i18n.t("marketplace.addInputsToOtherDraft")}</h3>
              <p>{i18n.t("marketplace.addInputsToOtherDraftDescription")}</p>
              <div className="marketplace-draft-group-dialog__moves">
                {movableInputs.map(({ product, input }) => {
                  const key = `${product.productId}\u0000${input.id}`;
                  return (
                    <label key={key}>
                      <span><strong>{product.name}</strong> · {input.label}</span>
                      <HTMLSelect
                        disabled={busy}
                        onChange={(event) => {
                          setMoveTargets((current) => ({ ...current, [key]: event.currentTarget.value }));
                          setPreview(null);
                        }}
                        value={moveTargets[key] ?? ""}
                      >
                        <option value="">{i18n.t("marketplace.keepAsInstallerInput")}</option>
                        {selectedProducts.filter((candidate) => candidate.productId !== product.productId).map(
                          (candidate) => (
                            <option key={candidate.productId} value={candidate.productId}>
                              {i18n.t("marketplace.addToDraftOutput", { name: candidate.name })}
                            </option>
                          ),
                        )}
                      </HTMLSelect>
                    </label>
                  );
                })}
              </div>
            </section>
          ) : null}
          {preview ? <DraftGroupPreview preview={preview} /> : null}
        </div>
        <div className="marketplace-dialog__actions">
          <Button disabled={busy} onClick={onClose} text={i18n.t("common.cancel")} type="button" />
          <Button
            disabled={busy || !title.trim() || !selectedIds.size}
            icon={preview?.group.validation.ok ? "floppy-disk" : "diagram-tree"}
            intent="primary"
            loading={busy}
            text={preview?.group.validation.ok
              ? i18n.t("marketplace.createDraftGroup")
              : i18n.t("marketplace.previewDraftGroup")}
            type="submit"
          />
        </div>
      </form>
    </div>
  );
}

export function marketplaceProductDraftGroupRequest({
  groupId,
  moveTargets,
  products,
  storeId,
  title,
}: {
  groupId?: string;
  moveTargets: Record<string, string>;
  products: MarketplaceProduct[];
  storeId: string;
  title: string;
}): MarketplaceProductDraftGroupRequest {
  const inputMoves: MarketplaceProductDraftGroupInputMove[] = Object.entries(moveTargets)
    .filter(([key, upstreamProductId]) => key.includes("\u0000") && upstreamProductId)
    .map(([key, upstreamProductId]) => {
      const separator = key.indexOf("\u0000");
      return {
        downstreamProductId: key.slice(0, separator),
        inputId: key.slice(separator + 1),
        upstreamProductId,
      };
    });
  return {
    ...(groupId ? { groupId } : {}),
    storeId,
    title: title.trim(),
    products: products.map(marketplaceProductNewVersionRequest),
    ...(inputMoves.length ? { inputMoves } : {}),
  };
}

function DraftGroupPreview({ preview }: { preview: MarketplaceProductDraftGroupPreviewResponse }) {
  const i18n = useI18n();
  return (
    <section className="marketplace-draft-group-preview">
      <h3>{i18n.t("marketplace.draftGroupReview")}</h3>
      <div className="marketplace-draft-group-preview__order">
        {preview.group.publishOrder.map((productId, index) => {
          const product = preview.products.find((candidate) => candidate.product.productId === productId)?.product;
          return (
            <span key={productId}>
              {index ? <Icon icon="arrow-right" /> : null}
              <Tag icon="cube" minimal>{product?.name ?? productId} v{product?.version}</Tag>
            </span>
          );
        })}
      </div>
      {preview.group.validation.issues.map((issue) => (
        <Callout intent="danger" icon="error" key={issue}>{issue}</Callout>
      ))}
      {preview.group.validation.warnings.map((warning) => (
        <Callout intent="warning" icon="warning-sign" key={warning}>{warning}</Callout>
      ))}
      {preview.group.validation.ok ? (
        <Callout intent="success" icon="tick">
          {i18n.t("marketplace.draftGroupReady")}
        </Callout>
      ) : null}
    </section>
  );
}

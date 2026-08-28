import { Button, Callout, Checkbox, InputGroup, TextArea } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type {
  MarketplaceProduct,
  MarketplaceStore,
  MarketplaceStoreSettingsRequest,
  MarketplaceStoreTagCategory
} from "../../../shared/types";

function nextId(prefix: string, values: string[]): string {
  const used = new Set(values);
  let index = values.length + 1;
  while (used.has(`${prefix}-${index}`)) index += 1;
  return `${prefix}-${index}`;
}

function moveCategory(
  categories: MarketplaceStoreTagCategory[],
  index: number,
  offset: -1 | 1
): MarketplaceStoreTagCategory[] {
  const target = index + offset;
  if (target < 0 || target >= categories.length) return categories;
  const next = [...categories];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function MarketplaceStoreSettingsDialog({
  busy,
  canEditStore,
  canLinkStores,
  onClose,
  onSubmit,
  store,
  stores,
  products,
}: {
  busy: boolean;
  canEditStore: boolean;
  canLinkStores: boolean;
  onClose(): void;
  onSubmit(request: MarketplaceStoreSettingsRequest): void;
  store: MarketplaceStore;
  stores: MarketplaceStore[];
  products: MarketplaceProduct[];
}) {
  const i18n = useI18n();
  const [request, setRequest] = useState<MarketplaceStoreSettingsRequest>({
    ...(canEditStore ? {
      name: store.name,
      description: store.description,
      featuredProductIds: store.featuredProductIds ?? [],
      tagCategories: store.tagCategories ?? [],
      requireApprovalForNewVersions: store.requireApprovalForNewVersions ?? false,
      mavenGroup: store.mavenGroup ?? "",
    } : {}),
    ...(canLinkStores ? { linkedStoreIds: store.linkedStoreIds ?? [] } : {}),
  });
  const categories = request.tagCategories ?? [];
  const featureCandidates = products
    .filter((product) => product.storeId === store.storeId)
    .sort((left, right) => left.name.localeCompare(right.name));
  const linkableStores = stores
    .filter((candidate) => candidate.kind === "local" && candidate.storeId !== store.storeId)
    .sort((left, right) => left.name.localeCompare(right.name));
  const valid = useMemo(() => Boolean(
    (canEditStore || canLinkStores)
    && (!canEditStore || (
      request.name?.trim()
      && request.description?.trim()
      && categories.every((category) => category.categoryId.trim()
        && category.name.trim()
        && category.tags.every((tag) => tag.tagId.trim() && tag.name.trim()))
    ))
  ), [canEditStore, canLinkStores, categories, request.description, request.name]);

  function updateCategory(
    index: number,
    update: (category: MarketplaceStoreTagCategory) => MarketplaceStoreTagCategory
  ) {
    setRequest((current) => ({
      ...current,
      tagCategories: (current.tagCategories ?? []).map((category, candidate) =>
        candidate === index ? update(category) : category)
    }));
  }

  return (
    <div className="marketplace-dialog-backdrop" role="presentation">
      <form
        aria-label={i18n.t("marketplace.storeSettings")}
        aria-modal="true"
        className="marketplace-dialog marketplace-store-settings"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) onSubmit(request);
        }}
        role="dialog"
      >
        <div className="marketplace-dialog__heading">
          <div>
            <h2>{i18n.t("marketplace.storeSettings")}</h2>
            <p>{i18n.t("marketplace.storeSettingsDescription")}</p>
          </div>
          <Button disabled={busy} icon="cross" minimal onClick={onClose} type="button" />
        </div>

        <div className="marketplace-dialog__body marketplace-store-settings__body">
          {canEditStore ? <section className="marketplace-store-settings__identity">
            <label>
              <span>{i18n.t("marketplace.storeName")}</span>
              <InputGroup
                autoFocus
                onChange={(event) => setRequest((current) => ({
                  ...current,
                  name: event.currentTarget.value
                }))}
                value={request.name ?? ""}
              />
            </label>
            <label>
              <span>{i18n.t("marketplace.storeDescription")}</span>
              <TextArea
                fill
                onChange={(event) => setRequest((current) => ({
                  ...current,
                  description: event.currentTarget.value
                }))}
                rows={3}
                value={request.description ?? ""}
              />
            </label>
            <Checkbox
              checked={request.requireApprovalForNewVersions ?? false}
              label={i18n.t("marketplace.requireVersionApproval")}
              onChange={(event) => setRequest((current) => ({
                ...current,
                requireApprovalForNewVersions: event.currentTarget.checked
              }))}
            />
            <small>{i18n.t("marketplace.requireVersionApprovalHint")}</small>
            <label>
              <span>{i18n.t("marketplace.mavenGroup")}</span>
              <InputGroup
                onChange={(event) => setRequest((current) => ({
                  ...current,
                  mavenGroup: event.currentTarget.value,
                }))}
                placeholder={`com.example.namespace.${store.storeId}`}
                value={request.mavenGroup ?? ""}
              />
            </label>
            <Callout icon="info-sign" intent="primary">
              {i18n.t("marketplace.mavenGroupHint", { storeId: store.storeId })}
            </Callout>
          </section> : null}

          {canEditStore ? <section className="marketplace-store-settings__featured">
            <div className="marketplace-store-settings__section-heading">
              <div>
                <h3>{i18n.t("marketplace.storeFeaturedProducts")}</h3>
                <p>{i18n.t("marketplace.storeFeaturedProductsDescription")}</p>
              </div>
            </div>
            {featureCandidates.length ? featureCandidates.map((product) => (
              <Checkbox
                checked={(request.featuredProductIds ?? []).includes(product.productId)}
                key={product.productId}
                label={`${product.name} · ${product.version}`}
                onChange={(event) => setRequest((current) => ({
                  ...current,
                  featuredProductIds: event.currentTarget.checked
                    ? [...new Set([...(current.featuredProductIds ?? []), product.productId])]
                    : (current.featuredProductIds ?? []).filter((productId) => productId !== product.productId),
                }))}
              />
            )) : (
              <Callout icon="star" intent="primary">
                {i18n.t("marketplace.noStoreProductsToFeature")}
              </Callout>
            )}
          </section> : null}

          {canLinkStores ? <section className="marketplace-store-settings__links">
            <div className="marketplace-store-settings__section-heading">
              <div>
                <h3>{i18n.t("marketplace.linkedStores")}</h3>
                <p>{i18n.t("marketplace.linkedStoresDescription")}</p>
              </div>
            </div>
            {linkableStores.length ? linkableStores.map((candidate) => (
              <Checkbox
                checked={(request.linkedStoreIds ?? []).includes(candidate.storeId)}
                key={candidate.storeId}
                label={candidate.name}
                onChange={(event) => setRequest((current) => ({
                  ...current,
                  linkedStoreIds: event.currentTarget.checked
                    ? [...new Set([...(current.linkedStoreIds ?? []), candidate.storeId])]
                    : (current.linkedStoreIds ?? []).filter((storeId) => storeId !== candidate.storeId),
                }))}
              />
            )) : (
              <Callout icon="link" intent="primary">
                {i18n.t("marketplace.noLinkedStoresAvailable")}
              </Callout>
            )}
          </section> : null}

          {canEditStore ? <section className="marketplace-store-settings__taxonomy">
            <div className="marketplace-store-settings__section-heading">
              <div>
                <h3>{i18n.t("marketplace.storeTagCategories")}</h3>
                <p>{i18n.t("marketplace.storeTagCategoriesDescription")}</p>
              </div>
              <Button
                icon="add"
                onClick={() => setRequest((current) => {
                  const currentCategories = current.tagCategories ?? [];
                  const categoryId = nextId("category", currentCategories.map((item) => item.categoryId));
                  return {
                    ...current,
                    tagCategories: [...currentCategories, { categoryId, name: "", tags: [] }]
                  };
                })}
                text={i18n.t("marketplace.addTagCategory")}
                type="button"
              />
            </div>

            {categories.length ? categories.map((category, categoryIndex) => (
              <article className="marketplace-store-settings__category" key={category.categoryId}>
                <div className="marketplace-store-settings__category-heading">
                  <InputGroup
                    aria-label={i18n.t("marketplace.tagCategoryName")}
                    onChange={(event) => updateCategory(categoryIndex, (current) => ({
                      ...current,
                      name: event.currentTarget.value
                    }))}
                    placeholder={i18n.t("marketplace.tagCategoryName")}
                    value={category.name}
                  />
                  <div>
                    <Button
                      disabled={categoryIndex === 0}
                      icon="arrow-up"
                      minimal
                      onClick={() => setRequest((current) => ({
                        ...current,
                        tagCategories: moveCategory(current.tagCategories ?? [], categoryIndex, -1)
                      }))}
                      title={i18n.t("marketplace.moveTagCategoryUp")}
                      type="button"
                    />
                    <Button
                      disabled={categoryIndex === categories.length - 1}
                      icon="arrow-down"
                      minimal
                      onClick={() => setRequest((current) => ({
                        ...current,
                        tagCategories: moveCategory(current.tagCategories ?? [], categoryIndex, 1)
                      }))}
                      title={i18n.t("marketplace.moveTagCategoryDown")}
                      type="button"
                    />
                    <Button
                      icon="trash"
                      intent="danger"
                      minimal
                      onClick={() => setRequest((current) => ({
                        ...current,
                        tagCategories: (current.tagCategories ?? []).filter((_, index) => index !== categoryIndex)
                      }))}
                      title={i18n.t("marketplace.deleteTagCategory")}
                      type="button"
                    />
                  </div>
                </div>
                <code>{category.categoryId}</code>
                <div className="marketplace-store-settings__tags">
                  {category.tags.map((tag, tagIndex) => (
                    <div key={tag.tagId}>
                      <InputGroup
                        aria-label={i18n.t("marketplace.storeTagName")}
                        onChange={(event) => updateCategory(categoryIndex, (current) => ({
                          ...current,
                          tags: current.tags.map((candidate, index) => index === tagIndex
                            ? { ...candidate, name: event.currentTarget.value }
                            : candidate)
                        }))}
                        placeholder={i18n.t("marketplace.storeTagName")}
                        value={tag.name}
                      />
                      <code>{tag.tagId}</code>
                      <Button
                        icon="cross"
                        minimal
                        onClick={() => updateCategory(categoryIndex, (current) => ({
                          ...current,
                          tags: current.tags.filter((_, index) => index !== tagIndex)
                        }))}
                        type="button"
                      />
                    </div>
                  ))}
                  <Button
                    icon="add"
                    minimal
                    onClick={() => updateCategory(categoryIndex, (current) => {
                      const tagId = nextId("tag", current.tags.map((item) => item.tagId));
                      return { ...current, tags: [...current.tags, { tagId, name: "" }] };
                    })}
                    text={i18n.t("marketplace.addStoreTag")}
                    type="button"
                  />
                </div>
              </article>
            )) : (
              <Callout icon="tag" intent="primary">
                {i18n.t("marketplace.noStoreTagCategories")}
              </Callout>
            )}
            <Callout icon="warning-sign" intent="warning">
              {i18n.t("marketplace.storeTagDeletionWarning")}
            </Callout>
          </section> : null}
        </div>

        <div className="marketplace-dialog__footer">
          <Button disabled={busy} onClick={onClose} text={i18n.t("common.cancel")} type="button" />
          <Button
            disabled={!valid}
            intent="primary"
            loading={busy}
            text={i18n.t("marketplace.createReviewDraft")}
            type="submit"
          />
        </div>
      </form>
    </div>
  );
}

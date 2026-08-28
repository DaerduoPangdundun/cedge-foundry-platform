import { Button, Callout, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { MarketplaceProduct } from "../../../shared/types";
import {
  filterMarketplaceInstallOutputs,
  groupMarketplaceInstallOutputs,
  marketplaceInstallOutputKindOptions,
  marketplaceInstallOutputItems
} from "./MarketplaceInstallOutputsModel";
import type { MarketplaceOutputKind } from "./MarketplaceInstallOutputsModel";

export function MarketplaceInstallOutputsReview({
  product
}: {
  product: MarketplaceProduct;
}) {
  const i18n = useI18n();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<MarketplaceOutputKind | "all">("all");
  const [groupBy, setGroupBy] = useState<"type" | "product">("type");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<"configuration" | "upstream">("configuration");
  const outputs = useMemo(() => marketplaceInstallOutputItems(product), [product]);
  const outputKindOptions = useMemo(() => marketplaceInstallOutputKindOptions(outputs), [outputs]);
  const filtered = useMemo(
    () => filterMarketplaceInstallOutputs(outputs, query, kind),
    [kind, outputs, query]
  );
  const groups = useMemo(
    () => groupMarketplaceInstallOutputs(filtered, groupBy),
    [filtered, groupBy]
  );
  const selected = filtered.find((output) => output.id === selectedId)
    ?? filtered[0]
    ?? null;

  useEffect(() => {
    setQuery("");
    setKind("all");
    setGroupBy("type");
    setSelectedId(null);
    setDetailTab("configuration");
  }, [product.productId]);

  useEffect(() => {
    if (selected && selected.id !== selectedId) setSelectedId(selected.id);
  }, [selected, selectedId]);

  return (
    <section className="marketplace-install-outputs">
      <header className="marketplace-install-outputs__toolbar">
        <div>
          <strong>{i18n.t("marketplace.outputsReviewTitle")}</strong>
          <small>{i18n.t("marketplace.outputsReviewCount", { count: outputs.length })}</small>
        </div>
        <InputGroup
          leftIcon="search"
          onChange={(event) => setQuery(event.target.value)}
          placeholder={i18n.t("marketplace.searchOutputs")}
          value={query}
        />
        <label>
          <span>{i18n.t("marketplace.outputTypeFilter")}</span>
          <select
            onChange={(event) => setKind(event.target.value as MarketplaceOutputKind | "all")}
            value={kind}
          >
            <option value="all">{i18n.t("marketplace.allOutputTypes")}</option>
            {outputKindOptions.map((item) => (
              <option key={item.kind} value={item.kind}>
                {item.kindLabelKey ? i18n.t(item.kindLabelKey) : item.label ?? item.kind}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{i18n.t("marketplace.groupBy")}</span>
          <select
            onChange={(event) => setGroupBy(event.target.value as "type" | "product")}
            value={groupBy}
          >
            <option value="type">{i18n.t("marketplace.groupByType")}</option>
            <option value="product">{i18n.t("marketplace.groupByProduct")}</option>
          </select>
        </label>
      </header>

      {filtered.length ? (
        <div className="marketplace-install-outputs__workspace">
          <div className="marketplace-install-outputs__groups">
            {groups.map((group) => (
              <section key={group.id}>
                <header>
                  <strong>{group.labelKey ? i18n.t(group.labelKey) : group.label}</strong>
                  <Tag minimal>{group.outputs.length}</Tag>
                </header>
                {group.outputs.map((output) => (
                  <button
                    aria-current={output.id === selected?.id ? "true" : undefined}
                    className={output.id === selected?.id ? "active" : ""}
                    key={output.id}
                    onClick={() => {
                      setSelectedId(output.id);
                      setDetailTab("configuration");
                    }}
                    type="button"
                  >
                    <Icon icon={output.icon as never} />
                    <span>
                      <strong>{output.label}</strong>
                      <small>{output.productName}</small>
                    </span>
                    {output.warningKeys.length + output.warningMessages.length ? (
                      <Tag intent="warning" minimal>{output.warningKeys.length + output.warningMessages.length}</Tag>
                    ) : (
                      <Icon icon="tick-circle" />
                    )}
                  </button>
                ))}
              </section>
            ))}
          </div>

          <aside className="marketplace-install-output-detail">
            {selected ? (
              <>
                <header>
                  <Icon icon={selected.icon as never} />
                  <div>
                    <strong>{selected.label}</strong>
                    <small>
                      {selected.kindLabelKey ? i18n.t(selected.kindLabelKey) : selected.kindLabel ?? selected.kind}
                      {" · "}{selected.productName}
                    </small>
                  </div>
                </header>
                {selected.warningKeys.map((warningKey) => (
                  <Callout intent="warning" key={warningKey}>{i18n.t(warningKey)}</Callout>
                ))}
                {selected.warningMessages.map((message) => (
                  <Callout intent="warning" key={message}>{message}</Callout>
                ))}
                <nav aria-label={i18n.t("marketplace.outputDetails")}>
                  <Button
                    active={detailTab === "configuration"}
                    minimal
                    onClick={() => setDetailTab("configuration")}
                    text={i18n.t("marketplace.outputConfiguration")}
                    type="button"
                  />
                  <Button
                    active={detailTab === "upstream"}
                    minimal
                    onClick={() => setDetailTab("upstream")}
                    text={i18n.t("marketplace.outputUpstream")}
                    type="button"
                  />
                </nav>
                {detailTab === "configuration" ? (
                  <dl>
                    {selected.configuration.map((item) => (
                      <div key={item.label}>
                        <dt>{item.label}</dt>
                        <dd>{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : selected.upstream.length ? (
                  <ul>
                    {selected.upstream.map((upstream) => <li key={upstream}>{upstream}</li>)}
                  </ul>
                ) : (
                  <Callout>{i18n.t("marketplace.outputNoUpstream")}</Callout>
                )}
              </>
            ) : null}
          </aside>
        </div>
      ) : (
        <Callout icon="search">{i18n.t("marketplace.noMatchingOutputs")}</Callout>
      )}
    </section>
  );
}

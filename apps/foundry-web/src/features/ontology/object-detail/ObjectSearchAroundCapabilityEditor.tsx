import { Callout, Checkbox, Icon, Switch } from "@blueprintjs/core";
import { useId } from "react";
import type { I18nApi } from "../../../i18n";
import { linkDisplayName } from "../../../shared/foundry-model";
import type { LinkType, ObjectTypeConfigForm } from "../../../shared/types";

export function ObjectSearchAroundCapabilityEditor({
  form,
  i18n,
  links,
  locked,
  onChange
}: {
  form: ObjectTypeConfigForm;
  i18n: I18nApi;
  links: readonly LinkType[];
  locked?: boolean;
  onChange: (patch: Partial<ObjectTypeConfigForm>) => void;
}) {
  const mergeSwitchId = useId();
  const mergeHelpId = `${mergeSwitchId}-help`;
  const capability = form.searchAround;
  const incoming = capability?.incomingLinkTypeIdsToMerge ?? [];
  const outgoing = capability?.outgoingLinkTypeIdsToMerge ?? [];
  const update = (next: NonNullable<ObjectTypeConfigForm["searchAround"]>) => {
    const normalized = {
      ...(next.linkMergeAlways ? { linkMergeAlways: true } : {}),
      ...(next.incomingLinkTypeIdsToMerge?.length
        ? { incomingLinkTypeIdsToMerge: [...new Set(next.incomingLinkTypeIdsToMerge)] }
        : {}),
      ...(next.outgoingLinkTypeIdsToMerge?.length
        ? { outgoingLinkTypeIdsToMerge: [...new Set(next.outgoingLinkTypeIdsToMerge)] }
        : {})
    };
    onChange({ searchAround: Object.keys(normalized).length ? normalized : undefined });
  };
  const toggle = (ids: readonly string[], linkTypeId: string) => (
    ids.includes(linkTypeId) ? ids.filter((id) => id !== linkTypeId) : [...ids, linkTypeId]
  );
  return (
    <section className="capability-card capability-card--expanded">
      <header>
        <span className="capability-card__icon"><Icon icon="graph" /></span>
        <span>
          <strong>{i18n.t("detail.searchAround")}</strong>
          <small>{i18n.t("detail.searchAroundDescription")}</small>
        </span>
        <a className="bp6-button bp6-minimal bp6-small capability-doc-link"
          href="https://www.palantir.com/docs/foundry/map/integrate-searcharounds"
          rel="noreferrer" target="_blank">{i18n.t("common.learnMore")}</a>
      </header>
      <div className="capability-search-around__body">
        <div className="capability-search-around__setting">
          <div>
            <label htmlFor={mergeSwitchId}>{i18n.t("detail.linkMergeAlways")}</label>
            <p id={mergeHelpId}>{i18n.t("detail.linkMergeAlwaysDescription")}</p>
          </div>
          <Switch
            aria-describedby={mergeHelpId}
            checked={capability?.linkMergeAlways === true}
            className="capability-search-around__switch"
            disabled={locked}
            id={mergeSwitchId}
            onChange={(event) => update({ ...capability, linkMergeAlways: event.currentTarget.checked })}
          />
        </div>
        {links.length ? (
          <div className="capability-search-around-links">
            <fieldset disabled={locked || capability?.linkMergeAlways === true}>
              <legend>{i18n.t("detail.incomingLinksToMerge")}</legend>
              {links.map((link) => <Checkbox checked={incoming.includes(link.id)} key={`incoming:${link.id}`}
                label={linkDisplayName(link, i18n)}
                onChange={() => update({ ...capability, incomingLinkTypeIdsToMerge: toggle(incoming, link.id) })} />)}
            </fieldset>
            <fieldset disabled={locked || capability?.linkMergeAlways === true}>
              <legend>{i18n.t("detail.outgoingLinksToMerge")}</legend>
              {links.map((link) => <Checkbox checked={outgoing.includes(link.id)} key={`outgoing:${link.id}`}
                label={linkDisplayName(link, i18n)}
                onChange={() => update({ ...capability, outgoingLinkTypeIdsToMerge: toggle(outgoing, link.id) })} />)}
            </fieldset>
          </div>
        ) : <Callout className="capability-search-around__empty" icon="info-sign">{i18n.t("detail.noLinksForLinkMerge")}</Callout>}
      </div>
    </section>
  );
}

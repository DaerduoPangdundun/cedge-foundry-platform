import { useState } from "react";
import { MarketingSection } from "./MarketingSection";
import type { MarketingHomeCopy } from "./types";

type MarketingHomePageProps = {
  copy: MarketingHomeCopy;
  onOpenWorkspace: () => void;
};

type ImportMetaWithGlob = ImportMeta & {
  glob: (pattern: string, options: { eager: true; query: string; import: "default" }) => Record<string, string>;
};

const iconModules = (import.meta as ImportMetaWithGlob).glob("./source-system-icons/*", {
  eager: true,
  query: "?url",
  import: "default"
}) as Record<string, string>;

const iconUrl = (name: string) => iconModules[`./source-system-icons/${name}`];

const connectors = [
  ["oracle.svg", "Oracle"],
  ["sap.svg", "SAP"],
  ["salesforce.svg", "Salesforce"],
  ["servicenow.png", "ServiceNow"],
  ["dynamics-365.svg", "Dynamics 365"],
  ["workday.png", "Workday"],
  ["snowflake.svg", "Snowflake"],
  ["databricks.svg", "Databricks"],
  ["aws.svg", "AWS"],
  ["azure.svg", "Azure"],
  ["google-cloud.svg", "Google Cloud"],
  ["teamcenter.svg", "Teamcenter"],
  ["windchill.png", "Windchill"],
  ["3dexperience.svg", "3DEXPERIENCE"],
  ["jira.svg", "Jira"],
  ["github.svg", "GitHub"],
  ["confluence.svg", "Confluence"],
  ["postgresql.svg", "PostgreSQL"],
  ["kafka.svg", "Kafka"],
  ["s3.svg", "S3 / files"]
] as const;

export function MarketingHomePage({ copy: t, onOpenWorkspace }: MarketingHomePageProps) {
  const [activeAipNowCategory, setActiveAipNowCategory] = useState("all");
  const visibleAipNowSolutions = activeAipNowCategory === "all"
    ? t.aipNowSolutions
    : t.aipNowSolutions.filter((solution) => solution.categoryId === activeAipNowCategory);

  return (
    <>
      <section className="marketing-hero">
        <div className="marketing-hero-copy">
          <p className="marketing-eyebrow marketing-blue">{t.eyebrow}</p>
          <h1>{t.heroTitle}</h1>
          <p className="marketing-hero-summary">{t.heroSummary}</p>
          <div className="marketing-cta-row">
            <button className="marketing-button marketing-primary" type="button" onClick={onOpenWorkspace}>
              {t.primaryCta}
            </button>
            <a className="marketing-button marketing-secondary" href="/aip-now">
              {t.secondaryCta}
            </a>
          </div>
        </div>
        <div className="marketing-model-panel marketing-aip-hero-panel">
          <div className="marketing-aip-hero-panel-head">
            <p className="marketing-panel-label">{t.modelLabel}</p>
            <span><i aria-hidden="true" /> AIP Now</span>
          </div>
          <div className="marketing-model-list">
            {t.model.map(([num, title, body]) => (
              <a className="marketing-model-step" href="#aip-now-lifecycle" key={num}>
                <span className="marketing-step-num">{num}</span>
                <span>
                  <strong>{title}</strong>
                  <small>{body}</small>
                </span>
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="marketing-aip-now" id="aip-now">
        <div className="marketing-aip-now-inner">
          <div className="marketing-aip-now-head">
            <div>
              <p className="marketing-eyebrow">{t.aipNowEyebrow}</p>
              <h2>{t.aipNowTitle}</h2>
            </div>
            <div className="marketing-aip-now-intro">
              <p>{t.aipNowSummary}</p>
              <div className="marketing-aip-now-actions">
                <a className="marketing-button marketing-primary" href="/aip-now">
                  {t.aipNowCta} <span aria-hidden="true">-&gt;</span>
                </a>
                <a className="marketing-aip-now-text-link" href="#aip-now-lifecycle">
                  {t.aipNowSecondaryCta} <span aria-hidden="true">&#8595;</span>
                </a>
              </div>
            </div>
          </div>

          <div className="marketing-aip-now-proof" aria-label={t.aipNowEyebrow}>
            {[
              [t.aipNowCatalogLabel, t.aipNowCatalogValue],
              [t.aipNowMappingLabel, t.aipNowMappingValue],
              [t.aipNowGovernanceLabel, t.aipNowGovernanceValue]
            ].map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>

          <div className="marketing-aip-now-browser">
            <div className="marketing-aip-now-filter" aria-label={t.aipNowFilterLabel} role="group">
              <span>{t.aipNowFilterLabel}</span>
              {t.aipNowCategories.map((category) => (
                <button
                  aria-pressed={activeAipNowCategory === category.id}
                  className={activeAipNowCategory === category.id ? "is-active" : ""}
                  key={category.id}
                  type="button"
                  onClick={() => setActiveAipNowCategory(category.id)}
                >
                  {category.label}
                </button>
              ))}
            </div>
            <div className="marketing-aip-now-grid" aria-live="polite">
              {visibleAipNowSolutions.map((solution, index) => (
                <a className="marketing-aip-now-card" href="/aip-now" key={solution.title}>
                  <div className="marketing-aip-now-card-top">
                    <span className="marketing-aip-now-card-index">{String(index + 1).padStart(2, "0")}</span>
                    <span className="marketing-aip-now-card-arrow" aria-hidden="true">&#8599;</span>
                  </div>
                  <p>{solution.eyebrow}</p>
                  <h3>{solution.title}</h3>
                  <span className="marketing-aip-now-card-summary">{solution.summary}</span>
                  <div className="marketing-aip-now-card-tags">
                    {solution.capabilities.map((capability) => <span key={capability}>{capability}</span>)}
                  </div>
                </a>
              ))}
            </div>
          </div>

          <div className="marketing-aip-now-lifecycle" id="aip-now-lifecycle">
            {t.aipNowLifecycle.map(([number, title, body]) => (
              <article key={number}>
                <span>{number}</span>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <MarketingSection id="discover" tone="white discover" eyebrow={t.discoverEyebrow} title={t.discoverTitle} summary={t.discoverSummary}>
        <div className="marketing-discovery-grid">
          {t.discoveryCards.map((card) => (
            <a className="marketing-discovery-card" href={card.href} key={card.id}>
              <p className="marketing-card-label marketing-blue">{card.kicker}</p>
              <h3>{card.title}</h3>
              <p>{card.body}</p>
              <span className="marketing-card-cta">
                {card.cta} <span aria-hidden="true">-&gt;</span>
              </span>
            </a>
          ))}
        </div>
      </MarketingSection>

      <MarketingSection id="connectors" tone="white compact" eyebrow={t.connectorsEyebrow} title={t.connectorsTitle} summary={t.connectorsSummary}>
        <div className="marketing-connector-grid">
          {connectors.map(([icon, name]) => (
            <div className="marketing-connector" key={name}>
              <span className="marketing-connector-icon">
                <img src={iconUrl(icon)} alt="" />
              </span>
              <span>{name}</span>
            </div>
          ))}
        </div>
      </MarketingSection>

      <MarketingSection id="evidence" tone="gray" eyebrow={t.proofEyebrow} title={t.proofTitle} summary={t.proofSummary}>
        <div className="marketing-proof-grid">
          {t.proof.map(([label, title, body, evidence]) => (
            <article className="marketing-card marketing-proof-card" key={label}>
              <p className="marketing-card-label">{label}</p>
              <h3>{title}</h3>
              <p>{body}</p>
              <code>{evidence}</code>
            </article>
          ))}
        </div>
      </MarketingSection>

      <MarketingSection id="architecture" tone="white" eyebrow={t.architectureEyebrow} title={t.architectureTitle} summary={t.architectureSummary}>
        <div className="marketing-architecture-grid">
          {t.layers.map(([label, title, body]) => (
            <article className="marketing-card" key={label}>
              <p className="marketing-card-label">{label}</p>
              <h3>{title}</h3>
              <p>{body}</p>
            </article>
          ))}
        </div>
        <div className="marketing-bottom-cta">
          <a className="marketing-button marketing-primary" href="/aip-now">
            {t.secondaryCta} <span aria-hidden="true">→</span>
          </a>
        </div>
      </MarketingSection>
    </>
  );
}

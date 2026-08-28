import type { MarketingAipNowScenarioId } from "../../shared/marketing-routes";
import type { MarketingHomeCopy } from "./types";

type MarketingAipNowDetailPageProps = {
  copy: MarketingHomeCopy;
  scenarioId: MarketingAipNowScenarioId;
};

export function MarketingAipNowDetailPage({ copy: t, scenarioId }: MarketingAipNowDetailPageProps) {
  const solution = t.aipNowSolutions.find((candidate) => candidate.scenarioId === scenarioId);
  if (!solution) return null;

  return (
    <article className={`marketing-aip-now-detail detail-${scenarioId}`}>
      <header className="marketing-aip-now-detail__hero">
        <div className="marketing-aip-now-detail__copy">
          <a className="marketing-aip-now-detail__back" href="/aip-now">← {t.aipNowBackToFeatured}</a>
          <p>{solution.eyebrow}</p>
          <h1>{solution.title}</h1>
          <p className="marketing-aip-now-detail__summary">{solution.summary}</p>
          <div className="marketing-aip-now-detail__actions">
            <a className="is-primary" href={solution.installHref}>{t.aipNowInstall}</a>
            <a href={solution.projectHref}>{t.aipNowOpenProject}</a>
          </div>
          <dl className="marketing-aip-now-detail__facts">
            <div><dt>{t.aipNowCatalogLabel}</dt><dd>{t.aipNowCatalogValue}</dd></div>
            <div><dt>{t.aipNowMappingLabel}</dt><dd>{t.aipNowMappingValue}</dd></div>
            <div><dt>{t.aipNowGovernanceLabel}</dt><dd>{t.aipNowGovernanceValue}</dd></div>
          </dl>
        </div>
        <div className="marketing-aip-now-detail__preview" aria-label={t.aipNowHowItWorks}>
          <div className="marketing-aip-now-detail__preview-topline">
            <span>AIP Now</span>
            <span>{solution.title}</span>
          </div>
          <ol className="marketing-aip-now-detail__preview-flow">
            {t.aipNowLifecycle.map(([number, title], index) => (
              <li className={index === 2 ? "is-active" : ""} key={number}>
                <span>{number}</span>
                <strong>{title}</strong>
                {index < t.aipNowLifecycle.length - 1 ? <i aria-hidden="true" /> : null}
              </li>
            ))}
          </ol>
          <div className="marketing-aip-now-detail__preview-status">
            <span aria-hidden="true" />
            <div><small>{t.aipNowGovernanceLabel}</small><strong>{t.aipNowGovernanceValue}</strong></div>
          </div>
        </div>
      </header>

      <div className="marketing-aip-now-detail__body">
        <main>
          <section>
            <h2>{t.aipNowOverview}</h2>
            <p>{solution.overview}</p>
          </section>
          <section>
            <h2>{t.aipNowHowItWorks}</h2>
            <ol className="marketing-aip-now-detail__steps">
              {solution.learningSteps.map((step, index) => (
                <li key={step}><span>{String(index + 1).padStart(2, "0")}</span><p>{step}</p></li>
              ))}
            </ol>
          </section>
          <section>
            <h2>{t.aipNowPackageContents}</h2>
            <div className="marketing-aip-now-detail__package-grid">
              {solution.packageContents.map((item, index) => (
                <article key={item}><span>{index + 1}</span><p>{item}</p></article>
              ))}
            </div>
          </section>
        </main>

        <aside className="marketing-aip-now-detail__install-card">
          <span>Marketplace</span>
          <h2>{t.aipNowInstall}</h2>
          <p>{t.aipNowInstallLead}</p>
          <h3>{t.aipNowInstallInputs}</h3>
          <ul>{solution.installInputs.map((input) => <li key={input}>{input}</li>)}</ul>
          <a href={solution.installHref}>{t.aipNowInstall} →</a>
        </aside>
      </div>
    </article>
  );
}

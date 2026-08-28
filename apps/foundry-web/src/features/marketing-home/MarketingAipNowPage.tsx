import { useMemo, useState } from "react";
import type { MarketingHomeCopy } from "./types";

type MarketingAipNowPageProps = {
  copy: MarketingHomeCopy;
};

export function MarketingAipNowPage({ copy: t }: MarketingAipNowPageProps) {
  const [activeIndustry, setActiveIndustry] = useState("all");
  const [activeFunction, setActiveFunction] = useState("all");
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const availableFunctionIds = useMemo(
    () => new Set(t.aipNowSolutions.map((solution) => solution.functionId)),
    [t.aipNowSolutions]
  );
  const availableFunctions = useMemo(
    () => t.aipNowFunctions.filter((option) => option.id === "all" || availableFunctionIds.has(option.id)),
    [availableFunctionIds, t.aipNowFunctions]
  );
  const visibleSolutions = useMemo(() => t.aipNowSolutions.filter((solution) => {
    const industryMatches = activeIndustry === "all" || solution.categoryId === activeIndustry;
    const functionMatches = activeFunction === "all" || solution.functionId === activeFunction;
    const textMatches = !normalizedQuery || [solution.title, solution.eyebrow, solution.summary]
      .join(" ")
      .toLocaleLowerCase()
      .includes(normalizedQuery);
    return industryMatches && functionMatches && textMatches;
  }), [activeFunction, activeIndustry, normalizedQuery, t.aipNowSolutions]);

  return (
    <div className="marketing-aip-now-page">
      <section className="marketing-aip-now-reference-hero" aria-labelledby="aip-now-page-title">
        <div className="marketing-aip-now-reference-hero-inner">
          <div className="marketing-aip-now-reference-copy">
            <div className="marketing-aip-now-reference-lockup">
              <span>{t.aipNowHeroTitle}</span>
              <small>{t.aipNowCatalogLabel}</small>
            </div>
            <p className="marketing-aip-now-reference-eyebrow">{t.aipNowEyebrow}</p>
            <h1 id="aip-now-page-title">
              <span>{t.aipNowHeroLineOne}</span>
              <span>{t.aipNowHeroLineTwo}</span>
            </h1>
            <p className="marketing-aip-now-reference-summary">{t.aipNowSummary}</p>
            <div className="marketing-aip-now-reference-actions">
              <a className="is-primary" href="#aip-now-catalog">{t.aipNowExplore}</a>
              <a href="/foundry/?section=marketplace">Marketplace <span aria-hidden="true">→</span></a>
            </div>
            <dl className="marketing-aip-now-reference-proof">
              <div><dt>{t.aipNowCatalogLabel}</dt><dd>{t.aipNowCatalogValue}</dd></div>
              <div><dt>{t.aipNowMappingLabel}</dt><dd>{t.aipNowMappingValue}</dd></div>
              <div><dt>{t.aipNowGovernanceLabel}</dt><dd>{t.aipNowGovernanceValue}</dd></div>
            </dl>
          </div>

          <div className="marketing-aip-now-reference-art" aria-label={t.aipNowSecondaryCta}>
            <div className="marketing-aip-now-reference-art__topline">
              <span>AIP Now</span>
              <strong>{t.aipNowGovernanceLabel}</strong>
            </div>
            <ol className="marketing-aip-now-reference-flow">
              {t.aipNowLifecycle.map(([number, title, body], index) => (
                <li className={index === 1 ? "is-active" : ""} key={number}>
                  <span>{number}</span>
                  <div><strong>{title}</strong><small>{body}</small></div>
                </li>
              ))}
            </ol>
            <div className="marketing-aip-now-reference-art__footer">
              <span className="is-ready" aria-hidden="true" />
              <strong>{t.aipNowGovernanceValue}</strong>
            </div>
          </div>
        </div>
      </section>

      <section className="marketing-aip-now-reference-catalog" id="aip-now-catalog" aria-label={t.aipNowHeroTitle}>
        <header className="marketing-aip-now-reference-catalog-head">
          <div>
            <p>{t.aipNowEyebrow}</p>
            <h2>{t.aipNowTitle}</h2>
          </div>
          <span><strong>{visibleSolutions.length}</strong> / {t.aipNowSolutions.length}</span>
        </header>

        <div className="marketing-aip-now-reference-controls">
          <label className="marketing-aip-now-reference-search">
            <span className="marketing-aip-now-reference-search-icon" aria-hidden="true" />
            <span className="sr-only">{t.aipNowSearchPlaceholder}</span>
            <input
              aria-label={t.aipNowSearchPlaceholder}
              placeholder={t.aipNowSearchPlaceholder}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </label>
          <div className="marketing-aip-now-reference-industries" role="group" aria-label={t.aipNowFeaturedLabel}>
            {t.aipNowCategories.map((category) => (
              <button
                className={activeIndustry === category.id ? "is-active" : ""}
                key={category.id}
                type="button"
                aria-pressed={activeIndustry === category.id}
                onClick={() => setActiveIndustry(category.id)}
              >
                {category.id === "all" ? <span className="aip-now-featured-dot" aria-hidden="true">✓</span> : null}
                {category.label}
              </button>
            ))}
          </div>
          {availableFunctions.length > 2 ? (
            <fieldset className="marketing-aip-now-reference-functions">
              <legend>{t.aipNowFunctionsLabel}</legend>
              {availableFunctions.map((option) => (
                <label key={option.id}>
                  <input
                    checked={activeFunction === option.id}
                    name="aip-now-function"
                    type="radio"
                    value={option.id}
                    onChange={() => setActiveFunction(option.id)}
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </fieldset>
          ) : null}
        </div>

        <div className="marketing-aip-now-reference-results">
          {visibleSolutions.length ? (
            <div className="marketing-aip-now-reference-grid" aria-live="polite">
              {visibleSolutions.map((solution) => (
                  <a className="marketing-aip-now-reference-card" href={solution.detailHref} key={solution.title}>
                    <div className={`marketing-aip-now-reference-card-media media-${solution.scenarioId}`} aria-hidden="true">
                      <span className="marketing-aip-now-reference-card-index">
                        {String(t.aipNowSolutions.findIndex((candidate) => candidate.scenarioId === solution.scenarioId) + 1).padStart(2, "0")}
                      </span>
                      <span className="marketing-aip-now-media-line line-one" />
                      <span className="marketing-aip-now-media-line line-two" />
                      <span className="marketing-aip-now-media-line line-three" />
                    </div>
                    <div className="marketing-aip-now-reference-card-body">
                      <p>{solution.eyebrow}</p>
                      <h2>{solution.title}</h2>
                      <span>{solution.summary}</span>
                      <div className="marketing-aip-now-reference-card-tags">
                        {solution.capabilities.map((capability) => <span key={capability}>{capability}</span>)}
                      </div>
                    </div>
                  </a>
              ))}
            </div>
          ) : (
            <div className="marketing-aip-now-reference-empty" role="status">
              <strong>{t.aipNowNoResults}</strong>
              <button type="button" onClick={() => { setActiveIndustry("all"); setActiveFunction("all"); setQuery(""); }}>
                {t.aipNowFeaturedLabel}
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

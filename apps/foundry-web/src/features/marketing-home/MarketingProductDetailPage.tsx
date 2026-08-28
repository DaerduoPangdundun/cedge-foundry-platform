import type { MarketingHomeCopy, MarketingProductId } from "./types";

type MarketingProductDetailPageProps = {
  copy: MarketingHomeCopy;
  productId: MarketingProductId;
};

export function MarketingProductDetailPage({ copy, productId }: MarketingProductDetailPageProps) {
  const detail = copy.productDetails.find((candidate) => candidate.id === productId) ?? copy.productDetails[0];
  const architecture = copy.productArchitecture.map(([title, body], index) => [
    String(index + 1).padStart(2, "0"),
    title,
    index === 2 ? body.replace("{service}", detail.serviceName) : body
  ]);

  return (
    <article className="marketing-product-page">
      <section className="marketing-product-hero">
        <div className="marketing-product-hero-copy">
          <a className="marketing-product-back" href="/#discover">{detail.secondaryAction}</a>
          <p className="marketing-eyebrow marketing-blue">{detail.kicker}</p>
          <h1>{detail.title}</h1>
          <p>{detail.overview}</p>
          <div className="marketing-cta-row">
            <a className="marketing-button marketing-primary" href={detail.workspaceRoute}>
              {detail.primaryAction}
            </a>
            <a className="marketing-button marketing-secondary" href="#capabilities">
              {detail.navCapabilities}
            </a>
          </div>
        </div>
        <div className="marketing-product-hero-panel">
          <div className="marketing-product-fact-grid">
            <span>
              <small>{detail.workspaceLabel}</small>
              <strong>{detail.serviceName}</strong>
            </span>
            <span>
              <small>{detail.signalLabel}</small>
              <strong>{detail.metric}</strong>
            </span>
          </div>
        </div>
      </section>

      <nav className="marketing-product-tabs" aria-label={detail.title}>
        <a href="#overview">{detail.navOverview}</a>
        <a href="#capabilities">{detail.navCapabilities}</a>
        <a href="#use-cases">{detail.navUseCases}</a>
        <a href="#architecture">{detail.navArchitecture}</a>
      </nav>

      <section className="marketing-product-section" id="overview">
        <div>
          <p className="marketing-card-label">{detail.stage} / {detail.serviceName}</p>
          <h2>{detail.title}</h2>
        </div>
        <p>{detail.body}</p>
      </section>

      <section className="marketing-product-section marketing-product-section--stacked" id="capabilities">
        <div className="marketing-product-section-head">
          <p className="marketing-card-label">{detail.navCapabilities}</p>
          <h2>{detail.capabilityLead}</h2>
        </div>
        <div className="marketing-product-card-grid">
          <article>
            <p className="marketing-card-label">{detail.serviceName}</p>
            <h3>{detail.title}</h3>
            <p>{detail.body}</p>
          </article>
          <article>
            <p className="marketing-card-label">{detail.metric}</p>
            <h3>{detail.briefTitle}</h3>
            <p>{detail.internalBrief}</p>
          </article>
          <article>
            <p className="marketing-card-label">{detail.signalLabel}</p>
            <h3>{detail.proof}</h3>
            <p>{detail.signals.join(" / ")}</p>
          </article>
        </div>
      </section>

      <section className="marketing-product-section marketing-product-section--stacked" id="use-cases">
        <div className="marketing-product-section-head">
          <p className="marketing-card-label">{detail.navUseCases}</p>
          <h2>{detail.useCaseLead}</h2>
        </div>
        <div className="marketing-product-signal-grid">
          {detail.signals.map((signal, index) => (
            <span key={signal}>
              <small>{String(index + 1).padStart(2, "0")}</small>
              {signal}
            </span>
          ))}
        </div>
      </section>

      <section className="marketing-product-section marketing-product-section--stacked" id="architecture">
        <div className="marketing-product-section-head">
          <p className="marketing-card-label">{detail.navArchitecture}</p>
          <h2>{detail.architectureLead}</h2>
        </div>
        <div className="marketing-product-architecture">
          {architecture.map(([step, title, body]) => (
            <article key={step}>
              <span>{step}</span>
              <h3>{title}</h3>
              <p>{body}</p>
            </article>
          ))}
        </div>
      </section>
    </article>
  );
}

import type { ReactNode } from "react";

type MarketingSectionProps = {
  children: ReactNode;
  eyebrow: string;
  id: string;
  summary: string;
  title: string;
  tone: string;
};

export function MarketingSection({
  children,
  eyebrow,
  id,
  summary,
  title,
  tone
}: MarketingSectionProps) {
  return (
    <section className={`marketing-section ${tone}`} id={id}>
      <div className="marketing-section-inner">
        <div className="marketing-section-head">
          <div>
            <p className="marketing-eyebrow">{eyebrow}</p>
            <h2>{title}</h2>
          </div>
          <p>{summary}</p>
        </div>
        {children}
      </div>
    </section>
  );
}

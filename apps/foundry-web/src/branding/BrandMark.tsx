import type { ProductBrandMark } from "./brandConfig";

type BrandMarkProps = {
  className: string;
  decorative?: boolean;
  mark: ProductBrandMark;
};

export function BrandMark({ className, decorative = false, mark }: BrandMarkProps) {
  if (mark.kind === "image") {
    return (
      <img
        aria-hidden={decorative || undefined}
        className={`${className} brand-mark brand-mark--image`}
        src={mark.src}
        alt={decorative ? "" : mark.alt}
      />
    );
  }

  return <strong aria-hidden={decorative || undefined} className={`${className} brand-mark brand-mark--text`}>{mark.text}</strong>;
}

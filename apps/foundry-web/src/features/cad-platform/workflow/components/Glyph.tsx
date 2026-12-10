

export type GlyphName = "drawing" | "measure" | "search" | "grid" | "price" | "upload" | "arrow" | "expand" | "check" | "close" | "compare";

export function Glyph({name, size = 20}: {name: GlyphName; size?: number}) {
  const paths = {drawing: <><path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h5" /></>,
    price: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h8M8 11h1m3 0h1m3 0h1M8 15h1m3 0h1m3 0h1M8 18h1m3 0h1m3 0h1" /></>,
    measure: <><path d="m3 16 13-13 5 5L8 21zM7 12l3 3m0-6 3 3m0-6 3 3" /></>,
    search: <><circle cx="10" cy="10" r="6" /><path d="m15 15 6 6M7 8h6M7 11h4" /></>,
    grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    upload: <><path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5" /></>,
    arrow: <path d="M5 12h14m-6-6 6 6-6 6" />, expand: <path d="M4 9V4h5m6 0h5v5M4 15v5h5m11-5v5h-5" />,
    compare: <><path d="M3 3h7v18H3zM14 3h7v18h-7M6 8h1m10 8h1M8 12h8m-2-2 2 2-2 2" /></>,
    check: <path d="m5 12 4 4 10-10" />, close: <path d="m6 6 12 12M6 18 18 6" />};
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

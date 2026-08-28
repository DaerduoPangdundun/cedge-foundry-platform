import type { ReactNode } from "react";

const productRailIconPaths: Record<string, ReactNode> = {
  applications: (
    <>
      <rect x="4" y="4" width="6" height="6" rx="1.2" />
      <rect x="14" y="4" width="6" height="6" rx="1.2" />
      <rect x="4" y="14" width="6" height="6" rx="1.2" />
      <rect x="14" y="14" width="6" height="6" rx="1.2" />
    </>
  ),
  chat: (
    <>
      <path d="M5 6.5h14v8.8H9.6L5 18.5z" />
      <path d="M8.3 9.4h7.5M8.3 12.2h5.2" />
    </>
  ),
  code: (
    <>
      <path d="m9 8-4 4 4 4M15 8l4 4-4 4" />
      <path d="m13.2 6.5-2.4 11" />
    </>
  ),
  cog: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3.8v2.1M12 18.1v2.1M5.2 5.2l1.5 1.5M17.3 17.3l1.5 1.5M3.8 12h2.1M18.1 12h2.1M5.2 18.8l1.5-1.5M17.3 6.7l1.5-1.5" />
      <path d="M8.1 4.7 6.8 6.1l-1.9-.3-1.1 1.9 1.2 1.5-.7 1.8-1.8.6v2.2l1.8.6.7 1.8-1.2 1.5 1.1 1.9 1.9-.3 1.3 1.4 1.8-.8.4-1.9h2l.4 1.9 1.8.8 1.3-1.4 1.9.3 1.1-1.9-1.2-1.5.7-1.8 1.8-.6v-2.2l-1.8-.6-.7-1.8 1.2-1.5-1.1-1.9-1.9.3-1.3-1.4-1.8.8-.4 1.9h-2l-.4-1.9z" />
    </>
  ),
  box: (
    <>
      <path d="m12 4 7 4-7 4-7-4z" />
      <path d="M5 8v8l7 4 7-4V8" />
      <path d="M12 12v8" />
    </>
  ),
  cube: (
    <>
      <path d="m12 3.5 7.2 4.1v8.8L12 20.5l-7.2-4.1V7.6z" />
      <path d="M12 12 4.8 7.6M12 12l7.2-4.4M12 12v8.5" />
    </>
  ),
  database: (
    <>
      <ellipse cx="12" cy="6.5" rx="6.8" ry="3" />
      <path d="M5.2 6.5v5.3c0 1.7 3 3 6.8 3s6.8-1.3 6.8-3V6.5" />
      <path d="M5.2 11.8v5c0 1.7 3 3 6.8 3s6.8-1.3 6.8-3v-5" />
    </>
  ),
  "data-lineage": (
    <>
      <circle cx="5.8" cy="7" r="2.2" />
      <circle cx="18.2" cy="7" r="2.2" />
      <circle cx="12" cy="17" r="2.2" />
      <path d="M8 7h8M7.2 8.8l3.3 6.2M16.8 8.8 13.5 15" />
    </>
  ),
  document: (
    <>
      <path d="M7 3.8h7.2L18 7.6v12.6H7z" />
      <path d="M14 3.8v4h4" />
      <path d="M9.8 11.2h5M9.8 14.2h5M9.8 17.2h3.4" />
    </>
  ),
  endorsed: (
    <>
      <circle cx="12" cy="12" r="7.8" />
      <path d="m8.4 12.2 2.3 2.3 4.9-5" />
    </>
  ),
  "folder-close": (
    <>
      <path d="M3.8 7.2h6l1.7 2h8.7v8.6H3.8z" />
      <path d="M3.8 9.2h16.4" />
    </>
  ),
  "folder-open": (
    <>
      <path d="M3.8 8h6l1.7 2h8.7" />
      <path d="M4.8 18h13.5l2.1-7.3H6.9z" />
    </>
  ),
  flows: (
    <>
      <circle cx="6.2" cy="7" r="2.3" />
      <circle cx="17.8" cy="7" r="2.3" />
      <circle cx="12" cy="17" r="2.3" />
      <path d="M8.4 8.1c2.1 1 3.6 2.8 3.6 6.6M15.6 8.1c-2.1 1-3.6 2.8-3.6 6.6" />
    </>
  ),
  "git-branch": (
    <>
      <circle cx="7" cy="6.5" r="2.1" />
      <circle cx="7" cy="17.5" r="2.1" />
      <circle cx="17" cy="17.5" r="2.1" />
      <path d="M7 8.6v6.8M9.1 6.5h2.8c2.8 0 5.1 2.3 5.1 5.1v3.8" />
    </>
  ),
  "flow-linear": (
    <>
      <circle cx="5.5" cy="12" r="2.2" />
      <circle cx="12" cy="12" r="2.2" />
      <circle cx="18.5" cy="12" r="2.2" />
      <path d="M7.8 12h2M14.2 12h2" />
      <path d="M4.4 7.5h15.2M4.4 16.5h15.2" />
    </>
  ),
  function: (
    <>
      <path d="M8 18.8c1.2-3.6 1.9-6.4 2.4-9.9.3-2.2 1.6-3.7 3.8-3.7.7 0 1.4.1 2 .4" />
      <path d="M6.5 10.1h8.5" />
      <path d="m15.7 12.2 3.7 3.6M19.4 12.2l-3.7 3.6" />
    </>
  ),
  graph: (
    <>
      <circle cx="6.5" cy="7" r="2.4" />
      <circle cx="17.5" cy="7.5" r="2.4" />
      <circle cx="12" cy="17" r="2.4" />
      <path d="M8.8 7.1h6.4M7.8 9.1l3 5.8M16.2 9.6l-3 5.3" />
    </>
  ),
  layout: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1.6" />
      <path d="M4 9.2h16M9.3 9.2V19" />
    </>
  ),
  robot: (
    <>
      <rect x="6.2" y="8" width="11.6" height="9.8" rx="2" />
      <path d="M12 8V5.2" />
      <circle cx="9.7" cy="12.3" r="1" />
      <circle cx="14.3" cy="12.3" r="1" />
      <path d="M9.3 15h5.4M4.7 11.2v3.4M19.3 11.2v3.4" />
      <path d="M9.5 5.2h5" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M9.8 9.8a2.4 2.4 0 0 1 4.6 1.1c0 1.8-2.4 2-2.4 3.6" />
      <path d="M12 17.4h.01" />
    </>
  ),
  history: (
    <>
      <path d="M5 7.7v4.1h4.1" />
      <path d="M5.8 11.8a6.3 6.3 0 1 0 1.6-4.4L5 9.8" />
    </>
  ),
  home: (
    <>
      <path d="m4 11 8-6.7 8 6.7" />
      <path d="M6.5 10.4v8.2h11v-8.2" />
    </>
  ),
  "menu-closed": (
    <>
      <path d="M6 7h12M6 12h9M6 17h12" />
      <path d="m17 10 2 2-2 2" />
    </>
  ),
  "menu-open": (
    <>
      <path d="M6 7h12M9 12h9M6 17h12" />
      <path d="m7 10-2 2 2 2" />
    </>
  ),
  "panel-table": (
    <>
      <rect x="4.2" y="5" width="15.6" height="14" rx="1.4" />
      <path d="M4.2 9h15.6M4.2 13h15.6M9.3 9v10M14.7 9v10" />
    </>
  ),
  notifications: (
    <>
      <path d="M7.2 10.5a4.8 4.8 0 0 1 9.6 0c0 4 1.7 4.8 1.7 4.8h-13s1.7-.9 1.7-4.8Z" />
      <path d="M10.2 18a2 2 0 0 0 3.6 0" />
    </>
  ),
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="5.8" />
      <path d="m15.2 15.2 4.1 4.1" />
    </>
  ),
  shop: (
    <>
      <path d="M5.3 9.8h13.4l-.8 10.2H6.1z" />
      <path d="M7 9.8V7.9a5 5 0 0 1 10 0v1.9" />
      <path d="M8.6 13h6.8" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.8 18.5 6v5.3c0 4-2.6 7-6.5 8.9-3.9-1.9-6.5-4.9-6.5-8.9V6z" />
      <path d="m9.2 12.1 2 2 3.9-4.1" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.7" r="3.2" />
      <path d="M5.8 19.2c.8-3 3-4.7 6.2-4.7s5.4 1.7 6.2 4.7" />
    </>
  ),
  "timeline-line-chart": (
    <>
      <path d="M4.5 18.5h15" />
      <path d="M5.5 16.5 9 12.7l3.2 2.4 5.8-7.3" />
      <circle cx="5.5" cy="16.5" r="1.2" />
      <circle cx="9" cy="12.7" r="1.2" />
      <circle cx="12.2" cy="15.1" r="1.2" />
      <circle cx="18" cy="7.8" r="1.2" />
    </>
  )
};

export function ProductRailIcon({ className, icon }: { className?: string; icon: string }) {
  const baseClassName = icon === "robot" ? "product-rail__icon product-rail__icon--robot" : "product-rail__icon";
  const iconClassName = className ? `${baseClassName} ${className}` : baseClassName;

  return (
    <svg aria-hidden="true" className={iconClassName} focusable="false" viewBox="0 0 24 24">
      {productRailIconPaths[icon] ?? productRailIconPaths.applications}
    </svg>
  );
}

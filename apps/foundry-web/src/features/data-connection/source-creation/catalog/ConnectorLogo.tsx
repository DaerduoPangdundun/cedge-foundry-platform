import { Icon } from "@blueprintjs/core";


export function ConnectorLogo({
  iconUrl,
  icon,
  className = ""
}: {
  iconUrl?: string;
  icon: string;
  className?: string;
}) {
  return iconUrl
    ? <img alt="" aria-hidden="true" className={`dc-connector-logo-img ${className}`} src={iconUrl} />
    : <Icon icon={icon as never} />;
}


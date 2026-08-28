import type { DeveloperApplicationValidationResult } from "#shared/developer-applications";
import { Callout } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";

export function ResourceValidationCallout({ validation }: { validation: DeveloperApplicationValidationResult }) {
  const i18n = useI18n();
  return (
    <Callout icon={validation.ok ? "tick-circle" : "warning-sign"} intent={validation.ok ? "success" : "danger"} title={validation.ok ? i18n.t("developerConsole.resource.validationPassed") : i18n.t("developerConsole.resource.validationFailed")}>
      {validation.issues.length ? <ul>{validation.issues.map((issue, index) => <li key={`${issue.code}-${issue.resourceId ?? index}`}>{issue.message}</li>)}</ul> : i18n.t("developerConsole.resource.validationPassedDescription")}
    </Callout>
  );
}

import { FormGroup, InputGroup, TextArea } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { PlatformAuthCreateUserRequest, PlatformAuthUser } from "../../../../shared/types";
import { splitListInput } from "../../shared/utils";

export type PrincipalSecurityForm = {
  organizationIds: string;
  markingIds: string;
  classificationIds: string;
  attributes: string;
};

export function PrincipalSecurityFields({ value, onChange }: {
  value: PrincipalSecurityForm;
  onChange: (patch: Partial<PrincipalSecurityForm>) => void;
}) {
  const i18n = useI18n();
  return (
    <>
      <FormGroup label={i18n.t("controlPanel.permissions.securityOrganizations")}>
        <InputGroup value={value.organizationIds} placeholder={i18n.t("controlPanel.permissions.securityListPlaceholder")} onChange={(event) => onChange({ organizationIds: event.currentTarget.value })} />
      </FormGroup>
      <FormGroup label={i18n.t("controlPanel.permissions.securityMarkings")}>
        <InputGroup value={value.markingIds} placeholder={i18n.t("controlPanel.permissions.securityListPlaceholder")} onChange={(event) => onChange({ markingIds: event.currentTarget.value })} />
      </FormGroup>
      <FormGroup label={i18n.t("controlPanel.permissions.securityClassifications")}>
        <InputGroup value={value.classificationIds} placeholder={i18n.t("controlPanel.permissions.securityListPlaceholder")} onChange={(event) => onChange({ classificationIds: event.currentTarget.value })} />
      </FormGroup>
      <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.permissions.securityAttributes")} helperText={i18n.t("controlPanel.permissions.securityAttributesHint")}>
        <TextArea fill rows={3} value={value.attributes} placeholder={'{"employeeId":"E-100","region":["apac"]}'} onChange={(event) => onChange({ attributes: event.currentTarget.value })} />
      </FormGroup>
    </>
  );
}

export function parsePrincipalSecurityForm(
  form: PrincipalSecurityForm,
  setError: (message: string) => void,
  invalidMessage: string
): Pick<PlatformAuthCreateUserRequest, "organizationIds" | "markingIds" | "classificationIds" | "attributes"> | null {
  let attributes: PlatformAuthCreateUserRequest["attributes"];
  try {
    const text = form.attributes.trim();
    if (text) {
      const parsed = JSON.parse(text) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid attributes");
      attributes = parsed as PlatformAuthCreateUserRequest["attributes"];
    } else {
      attributes = {};
    }
  } catch {
    setError(invalidMessage);
    return null;
  }
  return {
    organizationIds: splitListInput(form.organizationIds),
    markingIds: splitListInput(form.markingIds),
    classificationIds: splitListInput(form.classificationIds),
    attributes
  };
}

export function principalAttributesText(attributes: PlatformAuthUser["attributes"]): string {
  return attributes && Object.keys(attributes).length ? JSON.stringify(attributes, null, 2) : "";
}

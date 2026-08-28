import type { MachineryWorkspaceData } from "../services/machineryResourceClient";

export type MachineryDataClass = MachineryWorkspaceData["dataClass"];

export type MachineryDataClassPresentation = {
  labelKey:
    | "machinery.data.licensed"
    | "machinery.data.public"
    | "machinery.data.synthetic"
    | "machinery.data.mixed"
    | "machinery.data.unknown";
  intent: "none" | "primary" | "warning";
};

/**
 * Keep provenance visible in the product header. Unknown and mixed data must
 * not be presented as governed, because that would overstate the runtime's
 * evidence boundary.
 */
export function machineryDataClassPresentation(
  dataClass: MachineryDataClass,
): MachineryDataClassPresentation {
  switch (dataClass) {
    case "licensed":
      return { labelKey: "machinery.data.licensed", intent: "primary" };
    case "public":
      return { labelKey: "machinery.data.public", intent: "primary" };
    case "synthetic":
      return { labelKey: "machinery.data.synthetic", intent: "warning" };
    case "mixed":
      return { labelKey: "machinery.data.mixed", intent: "warning" };
    case "unknown":
    default:
      return { labelKey: "machinery.data.unknown", intent: "none" };
  }
}

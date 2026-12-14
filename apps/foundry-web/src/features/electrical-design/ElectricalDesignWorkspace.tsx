import { CadProjectWorkspace, type CadWorkspaceProps } from "../cad-platform/CadWorkspace";
import { createCadDeferredView } from "../cad-platform/workspace/cadProjectTools";
import { isElectricalDesignFile } from "./mcpRouting";
import { transferBytes } from "./electricalFile";

const BusbarTool = createCadDeferredView<React.ComponentProps<typeof import("./ElectricalDesk")["ElectricalDesk"]>>(
  () => import("./ElectricalDesk").then(module => ({ default: module.ElectricalDesk }))
);

export function ElectricalDesignWorkspace(props: CadWorkspaceProps) {
  return (
    <CadProjectWorkspace
      {...props}
      streamUploadLimit={file => isElectricalDesignFile(file) ? transferBytes : undefined}
      shouldOpenUpload={file => !isElectricalDesignFile(file) && !/\.symbols\.json$/i.test(file.name)}
      renderDrawingTool={({ locale, ...tools }) => ({
        label: locale.startsWith("zh") ? "电气铜排" : "Electrical busbars",
        icon: "lightning",
        render: (insert,drawing) => <BusbarTool {...tools} insert={insert} drawing={drawing} zh={locale.startsWith("zh")} />
      })}
    />
  );
}

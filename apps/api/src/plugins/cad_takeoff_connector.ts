import type { PlatformPluginDescriptor } from "../core/plugins/platform_plugins.js";
import { createCadTakeoffConnectorAdapter } from "../data_connection/connectors/cad_takeoff/adapter.js";

export const cadTakeoffConnectorPlugin: PlatformPluginDescriptor = {
  id: "cad-takeoff-connector",
  title: { default: "Open-source CAD connector" },
  description: {
    default: "Registers the read-only DWG/DXF Data Connection backed by isolated ezdxf and optional GNU LibreDWG processes."
  },
  sourceSystem: {
    id: "cad-takeoff-open-source",
    name: { default: "Open-source CAD drawings" }
  },
  dataConnectionConnectorAdapters: () => [createCadTakeoffConnectorAdapter()]
};

export default cadTakeoffConnectorPlugin;

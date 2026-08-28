import type { PlatformPluginDescriptor } from "../core/plugins/platform_plugins.js";
import { createCreoConnectorAdapter } from "../data_connection/connectors/creo/adapter.js";

export const creoConnectorPlugin: PlatformPluginDescriptor = {
  id: "creo-connector",
  title: {
    default: "Creo connector"
  },
  description: {
    default: "Registers the service-hosted PTC Creo Parametric Data Connection connector with a C++ native bridge runtime boundary."
  },
  sourceSystem: {
    id: "creo",
    name: {
      default: "PTC Creo"
    }
  },
  dataConnectionConnectorAdapters: () => [
    createCreoConnectorAdapter()
  ]
};

export default creoConnectorPlugin;

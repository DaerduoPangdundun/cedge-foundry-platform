// CEDGE-RL-PROVENANCE: FP-WEB-B4D807E1 | Powered by Cedge Research Lab.
import "@ibm/plex-sans/fonts/split/woff2/IBMPlexSans-Regular.css";
import "@ibm/plex-sans/fonts/split/woff2/IBMPlexSans-SemiBold.css";
import "@ibm/plex-mono/fonts/split/woff2/IBMPlexMono-Regular.css";
import "@ibm/plex-mono/fonts/split/woff2/IBMPlexMono-SemiBold.css";
import React from "react";
import { createRoot } from "react-dom/client";
import { AppEntry } from "./app/AppEntry";
import { AppErrorBoundary } from "./app/AppErrorBoundary";
import { installChunkLoadRecovery } from "./app/chunk-load-recovery";
import "./styles/vendor/blueprint-foundry.scss";
import "./styles/index.css";
import { configureFoundryBlueprintIcons } from "./vendor/blueprint-icons-runtime";

const root = document.getElementById("root");
if (!root) throw new Error("#root not found");
const rootElement = root;

configureFoundryBlueprintIcons();
installChunkLoadRecovery(import.meta.url);

function renderApp() {
  createRoot(rootElement).render(
    <React.StrictMode>
      <AppErrorBoundary>
        <AppEntry />
      </AppErrorBoundary>
    </React.StrictMode>
  );
}

renderApp();

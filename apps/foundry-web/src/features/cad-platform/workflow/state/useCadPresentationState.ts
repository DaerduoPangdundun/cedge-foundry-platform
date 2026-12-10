import { useRef, useState } from "react";

/** Owns presentation state; effectful workflow services consume its explicit fields. */
export function useCadPresentationState() {
  const [screen, setScreen] = useState<"home" | "workspace">("home");
  const [homeQuery, setHomeQuery] = useState("");
  const [homeFilesOpen, setHomeFilesOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [drawer, setDrawer] = useState<"results" | "price" | "source" | "drawings" | "map" | "ocr" | "pdf" | "comparison" | null>(null);
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [resultsVisible, setResultsVisible] = useState(() => !window.matchMedia("(max-width: 900px)").matches);
  const [colorMode, setColorMode] = useState(true);
  const [hiddenColorGroups, setHiddenColorGroups] = useState<string[]>([]);
  const [legendOpen, setLegendOpen] = useState(false);
  const lastColorFocus = useRef<string[]>([]);
  const [previewState, setPreviewState] = useState<"opening" | "ready" | "failed">("opening");
  const resultsOpen = drawer === "results";
  return { screen, setScreen, homeQuery, setHomeQuery, homeFilesOpen, setHomeFilesOpen, toolsOpen, setToolsOpen, drawer, setDrawer, previewExpanded, setPreviewExpanded, resultsVisible, setResultsVisible, colorMode, setColorMode, hiddenColorGroups, setHiddenColorGroups, legendOpen, setLegendOpen, lastColorFocus, previewState, setPreviewState, resultsOpen };
}

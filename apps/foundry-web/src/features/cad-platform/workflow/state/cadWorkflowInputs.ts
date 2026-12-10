/** Each workflow service receives only the fields declared by its input contract. */
export const CAD_WORKFLOW_INPUTS = {
  useCadSettings: {
    useCadWorkspaceState: ["setOcrReceipts","setGeoReceipts","bindings","stateValues","setTemplates","setPriceReceipts","stateRevisions","setSettingsFailed","stateWrites","templateName","draft","perform","templateEditingId","setTemplateEditingId","setTemplateName"] as const,
  },
  useCadGeoreference: {
    useCadWorkspaceState: ["run","geoReceipts","geoDraft","geoInputs","geoResult","busy","bindings","activeRun","setGeoMode","setGeoResult","setGeoSaved","setGeoFailed","setGeoDraft","setBusy","setGeoRunning","setGeoPreviewNonce","perform"] as const,
    useCadSettings: ["saveSettings"] as const,
  },
  useCadPricing: {
    useCadWorkspaceState: ["bindings","priceRestoreEpoch","setPriceRestoreFailed","sessionPricesRef","runSourceSha","setUnitPrice","setCurrency","setPriceMode","setPrice","stateValues","setPriceRestoring","setSessionPrices","currentRunId","selectedCandidateId","candidate","run","perform","unitPrice","currency","priceMode","sourceSha256"] as const,
    useCadSettings: ["saveSettings"] as const,
  },
  useCadHistory: {
    useCadWorkspaceState: ["locale","runs","setRuns","desiredSaves","pendingSaves","historyVersions","saveFailures","savedReviews","setHistory","setHistorySaveFailed","setHistoryLoading","setHistoryFailed","historyPage","setHistoryPage","jobFetching","setJobs","setJobsFailed","jobs","setTaskProgress","generation","reviewRows","setCurrentRunId","setSelectedCandidateId","setSelectedEvidenceIndex","resetSelection","setSelectedDrawingId","setDrawer","setPreviewExpanded","setScreen","setHiddenColorGroups","setColorMode","setLegendOpen","lastColorFocus","copy","perform"] as const,
    useCadPricing: ["restorePriceFor"] as const,
  },
  useCadReview: {
    useCadWorkspaceState: ["locale","workCopy","reviewRows","run","generation","setReviewRows","reviewEpochs","priceRestoreEpoch","setPrice","setPriceRestoring","runSourceSha","activeRun","setSelectedCandidateId"] as const,
    useCadPricing: ["restorePriceFor"] as const,
  },
  useCadOcr: {
    useCadWorkspaceState: ["run","activeRun","busy","bindings","locale","drawer","ocrReceipts","setBusy","setGeoMode","perform"] as const,
    useCadSettings: ["saveSettings"] as const,
    useCadHistory: ["updateRun"] as const,
    useCadReview: ["refreshReviewMeasurements"] as const,
  },
  useCadPdfIndex: {
    useCadWorkspaceState: ["run","activeRun","busy","bindings","locale","drawer","screen","setBusy","setGeoMode","setDrawer","setPreviewExpanded"] as const,
    useCadOcr: ["editOcrDraft"] as const,
  },
  useCadDrawings: {
    useCadWorkspaceState: ["bindings","filesRef","setFiles","configured","setDrawings","setSelectedDrawingId","files","setDocumentFile","setDocumentPages","setDocumentPage","setDocumentRotation","setTemplateEditingId","setTemplateName","setDraft","setTaskOpen","setDocumentOpen","setError","perform","taskOpen","copy"] as const,
  },
  useCadTasks: {
    useCadWorkspaceState: ["locale","selectedDrawingId","pendingResultFocus","setTemplateEditingId","setTemplateName","drawings","setSelectedDrawingId","setTaskStep","setDraft","copy","taskLabel","setError","setPreviewExpanded","setPriceSourceNeeded","setTaskOpen","busy","documentFile","draft","perform","documentPage","documentRotation","setJobs","setDocumentOpen","setDrawer","setScreen","selectedDrawing","generation","setJobsFailed","setTaskProgress","setHiddenColorGroups","setColorMode","setLegendOpen","lastColorFocus","setRuns","setCurrentRunId","setSelectedCandidateId","setSelectedEvidenceIndex","resetSelection","run"] as const,
    useCadHistory: ["collectSegmentDisplay","retainRun","updateRun"] as const,
  },
  useCadPreview: {
    useCadWorkspaceState: ["locale","drawer","geoMode","activeRun","pdfComparisonPrimary","pdfComparisonPreview","setGeoMode","lastColorFocus","hiddenColorGroups","colorMode","copy","runSourceSha","viewerRef","run","generation","previewEpoch","dialogRef","setPreviewState","setColorMode","perform","setHiddenColorGroups"] as const,
    useCadOcr: ["ocrPreviewFor"] as const,
    useCadPdfIndex: ["pdfPreviewFor","acceptPdfPreviewSummary","takePdfPathPreview","acceptPdfPathPreview","failPdfPathPreview","finishPdfPathPreview","cancelPdfPathReview"] as const,
  },
  useCadSelection: {
    useCadWorkspaceState: ["candidate","run","sourceEvidence","setSourceEvidence","setSourceRecords","setSelectedCandidateId","resetSelection","resultsOpen","pendingResultFocus","setDrawer","perform","hiddenColorGroups","colorMode","setSelectedEvidenceIndex"] as const,
    useCadPreview: ["locate"] as const,
    useCadHistory: ["updateRun"] as const,
    useCadPricing: ["restorePriceFor","invalidatePriceFor"] as const,
  },
  useCadPresentation: {
    useCadWorkspaceState: ["bindings","documentFile","files","perform","selectedDrawingId","setDraft","setTemplateName","setTemplateEditingId","generation","setScreen","setDrawer","setPreviewExpanded","setError","copy","locale","run","activeRun","sourceSha256","page","resultTotal","manualRows","workCopy","selectedEvidenceIndex","homeQuery","drawings","runs","historyVersions","history","taskLabel","selectedDrawing","runSourceSha","setToolsOpen","setDocumentPage","setDocumentRotation","flowCopy"] as const,
    useCadReview: ["manualReviewExportSheets"] as const,
    useCadDrawings: ["prepareDocumentFile"] as const,
    useCadTasks: ["openTask","loadRemaining"] as const,
    useCadHistory: ["showRun","openHistory","refreshHistory"] as const,
  },
  useCadPlanning: {
    useCadWorkspaceState: ["locale","planInputs","planningModel","draft","documentOpen","documentFile","selectedDrawing","workCopy","documentPage","taskLabel","copy","documentRotation","busy","setBusy","setPlanningFailed","setTaskPlan","setPlannedIds","taskPlan","plannedIds","setJobs","setTaskOpen","setDocumentOpen","setJobsFailed","setDrawer","setScreen"] as const,
    useCadPresentation: ["displayScope"] as const,
  },
  useCadSharing: {
    useCadWorkspaceState: ["shareBackground","setShareBackground","busy","run","visibleMarks","setShareTitle","setShareSelected","setSharePassword","setShareLink","setShareAccepted","setShareFailed","setShares","setShareOpen","activeRun","shareAccepted","shareSelected","shareTitle","sharePassword","setBusy","historyVersions","saveFailures","savedReviews","shareHours"] as const,
    useCadHistory: ["retainRun"] as const,
  },
  useCadLifecycle: {
    useCadOcr: ["ocrPreviewNonce"] as const,
    useCadPdfIndex: ["pdfPreviewNonce","pdfFocusId","pdfFocusNonce"] as const,
    useCadWorkspaceState: ["drawer","pdfComparisonPrimary","pdfComparisonPreview","pdfComparisonNonce","geoMode","geoResult","geoPreviewNonce","activeRun","runSourceSha","setBusy","setLocale","bindings","setPlanningModels","setPlanningModel","configured","setError","generation","previewEpoch","locale","copy","dialogRef","taskOpen","documentDialogRef","documentOpen","shareDialogRef","shareOpen","setTaskPlan","setPlannedIds","setPlanningFailed","selectedDrawingId","draft","documentPage","documentRotation","planningModel","toolsDialogRef","toolsOpen","resultsDialogRef","resultsOpen","screen","run","setPreviewState","viewerRef","pendingResultFocus","perform","hiddenColorGroups","colorMode"] as const,
    useCadHistory: ["updateRun","refreshJobs","activeJobs","refreshHistory"] as const,
    useCadReview: ["refreshReviewMeasurements"] as const,
    useCadDrawings: ["refresh"] as const,
    useCadSettings: ["loadSettings"] as const,
    useCadPreview: ["viewport","openDrawingPreview","previewRequest","locate"] as const,
    useCadSelection: ["readEvidence"] as const,
  },
} as const;

export function selectCadWorkflowFields<T, const K extends readonly (keyof T)[]>(source: T, keys: K): Pick<T, K[number]> {
  return Object.fromEntries(keys.map(key => [key, source[key]])) as Pick<T, K[number]>;
}

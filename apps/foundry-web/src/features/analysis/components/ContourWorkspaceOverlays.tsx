import { lazy, Suspense, type FormEvent, type Ref } from "react";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import type { ContourJoinDatasetPickerItem } from "../hooks/useContourJoinDatasetController";
import { ContourSaveDialog } from "./ContourSaveDialog";

const ContourJoinDatasetPicker = lazy(async () => {
  const module = await import("./ContourJoinDatasetPicker");
  return { default: module.ContourJoinDatasetPicker };
});

export function ContourWorkspaceOverlays({
  joinDatasetPickerFolderItems,
  joinDatasetPickerFolderLoading,
  joinDatasetPickerFolderOpen,
  joinDatasetPickerItems,
  joinDatasetPickerLoading,
  joinDatasetPickerOpen,
  joinDatasetPickerSearch,
  joinDatasetPickerSelection,
  joinPickerCurrentFolderName,
  joinPickerProjectName,
  saveDialogOpen,
  saveInputRef,
  saveLocationLabel,
  saveLocationLoading,
  saveName,
  saveNameAccepted,
  saveNameConflict,
  saveNameEdited,
  saveNameSuggestions,
  saveSubmitDisabled,
  saving,
  showSaveNameSuggestions,
  isNotionalContourDemo,
  onCloseJoinDatasetPicker,
  onCloseSaveDialog,
  onJoinDatasetPickerSearchChange,
  onJoinDatasetPickerSelectionChange,
  onOpenJoinDatasetPickerFolder,
  onSaveNameChange,
  onSaveNameFocusChange,
  onSaveNameSuggestionSelect,
  onSelectJoinDatasetFromPicker,
  onSubmitSave
}: {
  joinDatasetPickerFolderItems: ContourJoinDatasetPickerItem[];
  joinDatasetPickerFolderLoading: boolean;
  joinDatasetPickerFolderOpen: boolean;
  joinDatasetPickerItems: ContourJoinDatasetPickerItem[];
  joinDatasetPickerLoading: boolean;
  joinDatasetPickerOpen: boolean;
  joinDatasetPickerSearch: string;
  joinDatasetPickerSelection: string | null;
  joinPickerCurrentFolderName: string;
  joinPickerProjectName: string;
  saveDialogOpen: boolean;
  saveInputRef: Ref<HTMLInputElement>;
  saveLocationLabel: string;
  saveLocationLoading: boolean;
  saveName: string;
  saveNameAccepted: boolean;
  saveNameConflict: boolean;
  saveNameEdited: boolean;
  saveNameSuggestions: PlatformProjectResourceRecord[];
  saveSubmitDisabled: boolean;
  saving: boolean;
  showSaveNameSuggestions: boolean;
  isNotionalContourDemo: boolean;
  onCloseJoinDatasetPicker: () => void;
  onCloseSaveDialog: () => void;
  onJoinDatasetPickerSearchChange: (search: string) => void;
  onJoinDatasetPickerSelectionChange: (itemId: string | null) => void;
  onOpenJoinDatasetPickerFolder: (itemId: string) => void;
  onSaveNameChange: (name: string) => void;
  onSaveNameFocusChange: (focused: boolean) => void;
  onSaveNameSuggestionSelect: (candidate: PlatformProjectResourceRecord) => void;
  onSelectJoinDatasetFromPicker: () => void;
  onSubmitSave: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const joinPickerItems = joinDatasetPickerFolderOpen ? joinDatasetPickerFolderItems : joinDatasetPickerItems;

  return (
    <>
      {joinDatasetPickerOpen ? (
        <Suspense fallback={<ContourOverlayLoading />}>
          <ContourJoinDatasetPicker
            currentFolderName={joinPickerCurrentFolderName}
            folderOpen={joinDatasetPickerFolderOpen}
            items={joinPickerItems}
            loading={joinDatasetPickerLoading || joinDatasetPickerFolderLoading}
            projectName={joinPickerProjectName}
            search={joinDatasetPickerSearch}
            selectedItemId={joinDatasetPickerSelection}
            selectDisabled={!joinPickerItems.find((item) => item.id === joinDatasetPickerSelection)?.isDataset}
            onCancel={onCloseJoinDatasetPicker}
            onOpenItem={onOpenJoinDatasetPickerFolder}
            onSearchChange={onJoinDatasetPickerSearchChange}
            onSelect={onSelectJoinDatasetFromPicker}
            onSelectItem={onJoinDatasetPickerSelectionChange}
          />
        </Suspense>
      ) : null}
      {saveDialogOpen ? (
        <ContourSaveDialog
          isNotionalContourDemo={isNotionalContourDemo}
          locationLabel={saveLocationLabel}
          locationLoading={saveLocationLoading}
          name={saveName}
          nameAccepted={saveNameAccepted}
          nameConflict={saveNameConflict}
          nameEdited={saveNameEdited}
          saveInputRef={saveInputRef}
          saving={saving}
          submitDisabled={saveSubmitDisabled}
          suggestions={saveNameSuggestions}
          showSuggestions={showSaveNameSuggestions}
          onClose={onCloseSaveDialog}
          onNameChange={onSaveNameChange}
          onNameFocusChange={onSaveNameFocusChange}
          onSuggestionSelect={onSaveNameSuggestionSelect}
          onSubmit={onSubmitSave}
        />
      ) : null}
    </>
  );
}

function ContourOverlayLoading() {
  return <div aria-busy="true" className="contour-join-picker-overlay" role="status" />;
}

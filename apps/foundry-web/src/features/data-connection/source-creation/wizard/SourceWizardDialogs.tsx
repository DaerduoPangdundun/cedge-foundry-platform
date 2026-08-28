import type { Dispatch, SetStateAction } from "react";
import { SourceProjectPickerDialog } from "../dialogs/SourceProjectPickerDialog";
import type { SourceProjectPickerItem } from "../domain/sourceCreationModel";

export function SourceWizardDialogs({
  projectItems,
  projectPickerOpen,
  selectedProject,
  selectProjectLocation,
  setProjectPickerOpen
}: {
  projectItems: SourceProjectPickerItem[];
  projectPickerOpen: boolean;
  selectedProject: SourceProjectPickerItem;
  selectProjectLocation: (project: SourceProjectPickerItem) => void;
  setProjectPickerOpen: Dispatch<SetStateAction<boolean>>;
}) {
  if (!projectPickerOpen) return null;
  return (
    <SourceProjectPickerDialog
      items={projectItems}
      selectedProject={selectedProject}
      onClose={() => setProjectPickerOpen(false)}
      onSelect={(project) => {
        selectProjectLocation(project);
        setProjectPickerOpen(false);
      }}
    />
  );
}

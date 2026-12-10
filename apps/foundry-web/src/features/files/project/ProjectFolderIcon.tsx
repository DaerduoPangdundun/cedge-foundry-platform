import { Folder, FolderOpen } from "@carbon/icons-react";
import "./ProjectAssetIcons.css";

export function ProjectFolderIcon({ className, open = false, size = 24 }: {
  className?: string;
  open?: boolean;
  size?: number;
}) {
  const FolderIcon = open ? FolderOpen : Folder;
  return <FolderIcon className={className} size={size} data-project-icon-tone="neutral" aria-hidden />;
}

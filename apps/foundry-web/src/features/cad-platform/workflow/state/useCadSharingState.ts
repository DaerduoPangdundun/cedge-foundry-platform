import { useRef, useState } from "react";

/** Owns sharing state; effectful workflow services consume its explicit fields. */
export function useCadSharingState() {
  const [shareOpen,setShareOpen]=useState(false);
  const [shareTitle,setShareTitle]=useState("");
  const [shareHours,setShareHours]=useState(24);
  const [sharePassword,setSharePassword]=useState("");
  const [shareAccepted,setShareAccepted]=useState(false);
  const [shareSelected,setShareSelected]=useState<string[]>([]);
  const [shareLink,setShareLink]=useState("");
  const [shares,setShares]=useState<Record<string,unknown>[]>([]);
  const [shareFailed,setShareFailed]=useState(false);
  const shareDialogRef=useRef<HTMLDialogElement>(null);
  return { shareOpen, setShareOpen, shareTitle, setShareTitle, shareHours, setShareHours, sharePassword, setSharePassword, shareAccepted, setShareAccepted, shareSelected, setShareSelected, shareLink, setShareLink, shares, setShares, shareFailed, setShareFailed, shareDialogRef };
}

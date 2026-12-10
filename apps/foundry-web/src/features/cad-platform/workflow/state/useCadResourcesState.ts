import { useRef, useState } from "react";
import { type CadDrawing } from "../domain/types";

/** Owns resources state; effectful workflow services consume its explicit fields. */
export function useCadResourcesState() {
  const [files,setFiles]=useState<Array<{fileId:string;name:string;sha256:string;resourceId:string;sizeBytes:number}>>([]);
  const filesRef=useRef(files);
  filesRef.current=files;
  const [documentOpen,setDocumentOpen]=useState(false);
  const [documentFile,setDocumentFile]=useState<typeof files[number]|null>(null);
  const [documentPages,setDocumentPages]=useState<Record<string,unknown>[]>([]);
  const [documentPage,setDocumentPage]=useState(1);
  const [documentRotation,setDocumentRotation]=useState(0);
  const documentDialogRef=useRef<HTMLDialogElement>(null);
  const [drawings, setDrawings] = useState<CadDrawing[]>([]);
  const [selectedDrawingId, setSelectedDrawingId] = useState("");
  const configured = useRef<CadDrawing[]>([]);
  const selectedDrawing = drawings.find(item => item.id === selectedDrawingId);
  return { files, setFiles, filesRef, documentOpen, setDocumentOpen, documentFile, setDocumentFile, documentPages, setDocumentPages, documentPage, setDocumentPage, documentRotation, setDocumentRotation, documentDialogRef, drawings, setDrawings, selectedDrawingId, setSelectedDrawingId, configured, selectedDrawing };
}

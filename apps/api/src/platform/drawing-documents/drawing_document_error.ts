import {PlatformOperationError} from "../operations/platform_operation_registry.js";
export const drawingError=(message="Drawing document or its current source authority is unavailable.",status=403):never=>{
  throw new PlatformOperationError("drawing_document_unavailable",message,status);
};

import type { CadModelParameters, CadProjectDrawing, CadSourceModelInput,CadSourceReadScope } from "./cadModelingContracts";
import {mcpModelCapabilities,mcpBuildModel,mcpSourceLines} from "./cadModelingMcp";
export const loadCadModelCapabilities = (projectId:string,signal?:AbortSignal) => mcpModelCapabilities(projectId,signal);
export const buildCadParameterModel = (projectId:string,model:CadModelParameters,signal?:AbortSignal) => mcpBuildModel(projectId,model,signal);
export const loadCadSourceLines = (projectId:string,file:CadProjectDrawing,offset=0,expectedSnapshotId?:string,signal?:AbortSignal,kind:CadSourceModelInput['kind']='wall',scope?:CadSourceReadScope) => mcpSourceLines(projectId,file,offset,expectedSnapshotId,signal,kind,scope);
export const buildCadSourceModel = (projectId:string,input:CadSourceModelInput,signal?:AbortSignal) => mcpBuildModel(projectId,input,signal);

export type { CadModelOpening, CadObjectTransform, CadWall, CadSlab, CadProfile, CadPrimitiveKind, CadPrimitive, CadModelComponent, CadModelParameters, CadModelMesh, CadModelResult, CadModelCapabilities, CadProjectDrawing, CadSourceLine, CadSourceLines, CadSourceModelInput } from "./cadModelingContracts";
export { cadRoomParameters, newCadPrimitive, newCadComponent } from "./cadModelFactories";
export { downloadCadFile } from "./cadModelDownload";

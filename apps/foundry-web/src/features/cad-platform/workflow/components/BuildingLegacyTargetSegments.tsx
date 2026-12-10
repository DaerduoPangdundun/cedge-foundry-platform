import type {ComponentProps} from 'react';
import {useCadNativeSdk} from '../../native/CadNativeProvider';
import {buildingQuantityPage,buildingQuantityRequest} from '../domain/buildingQuantities';
import {BuildingTargetSegmentsReview} from './BuildingTargetSegments';

export function BuildingTargetSegments(props:Omit<ComponentProps<typeof BuildingTargetSegmentsReview>,'readPage'>){
  const {runTool}=useCadNativeSdk();
  return <BuildingTargetSegmentsReview {...props} readPage={async(offset,snapshot,targetEntityId)=>buildingQuantityPage(await runTool('agent.cad',{
    ...buildingQuantityRequest(props.drawing,props.item.sourceSha256,'spec_segments',offset,snapshot),targetEntityId}),props.item.sourceSha256,'spec_segments',offset,snapshot,props.drawing)}/>;
}

import {useCadNativeSdk} from "../../native/CadNativeProvider";
import {cadPdfBackgroundAvailable} from "../domain/georeference";

import { previewId } from "../domain/workspace";
import { record, records, text } from "../domain/value";
import { visibleCadReviewMarks } from "../domain/planning";
import type { useCadWorkspaceState } from './useCadWorkspaceState';
import type { useCadHistory } from './useCadHistory';

type Input = Pick<ReturnType<typeof useCadWorkspaceState>, "shareBackground" | "setShareBackground" | "busy" | "run" | "visibleMarks" | "setShareTitle" | "setShareSelected" | "setSharePassword" | "setShareLink" | "setShareAccepted" | "setShareFailed" | "setShares" | "setShareOpen" | "activeRun" | "shareAccepted" | "shareSelected" | "shareTitle" | "sharePassword" | "setBusy" | "historyVersions" | "saveFailures" | "savedReviews" | "shareHours"> & Pick<ReturnType<typeof useCadHistory>, "retainRun">;

export function useCadSharing(input: Input) {
  const {clearPreviewViewport,createResultShare,listResultShares,revokeResultShare}=useCadNativeSdk();

  const { shareBackground,setShareBackground,busy, run, visibleMarks, setShareTitle, setShareSelected, setSharePassword, setShareLink, setShareAccepted, setShareFailed, setShares, setShareOpen, activeRun, shareAccepted, shareSelected, shareTitle, sharePassword, setBusy, retainRun, historyVersions, saveFailures, savedReviews, shareHours } = input;
  async function openSharing(){if(busy||!run||!visibleMarks.length)return;await clearPreviewViewport({id:previewId}).catch(()=>{});setShareBackground(false);setShareTitle(run.name.slice(0,120));setShareSelected(visibleMarks.slice(0,200).map(mark=>mark.id));setSharePassword("");setShareLink("");setShareAccepted(false);setShareFailed(false);setShares([]);setShareOpen(true);
    try{const response=record(await listResultShares());setShares(records(response.shares));}catch{setShareFailed(true);}
  }

  function closeSharing(){if(busy)return;setShareOpen(false);setShareBackground(false);setSharePassword("");setShareLink("");}

  async function createSharing(){const item=activeRun.current;if(busy||!item||!shareAccepted||!shareSelected.length||shareSelected.length>200||!shareTitle.trim()||sharePassword&&sharePassword.length<12)return;
    setBusy(true);setShareFailed(false);setShareLink("");
    try{const allowed=new Set(visibleCadReviewMarks(item.reviewDrawing).map(mark=>mark.id));if(shareSelected.some(id=>!allowed.has(id)))throw new Error("The visible review selection changed.");
      if(shareBackground&&!cadPdfBackgroundAvailable(item))throw new Error("The current sealed PDF page background is unavailable.");
      await retainRun(item,true);const version=historyVersions.current.get(item.id);if(!version||saveFailures.current.has(item.id)||savedReviews.current.get(item.id)!==JSON.stringify(item.reviewDrawing??null))throw new Error("The latest drawing review was not saved.");
      const created=record(await createResultShare({capability:"drawing-review",reference:{taskId:item.id,expectedTaskUpdatedAt:version,markIds:shareSelected,...(shareBackground?{includeBackground:true}:{})},title:shareTitle.trim(),expiresAt:new Date(Date.now()+shareHours*60*60*1000).toISOString(),...(sharePassword?{password:sharePassword}:{})}));
      if(!text(created.url))throw new Error("The share link is unavailable.");setShareLink(text(created.url));setSharePassword("");const response=record(await listResultShares());setShares(records(response.shares));
    }catch{setShareFailed(true);}finally{setBusy(false);}
  }

  async function revokeSharing(shareId:string){setBusy(true);setShareFailed(false);try{await revokeResultShare(shareId);setShareLink("");const response=record(await listResultShares());setShares(records(response.shares));}catch{setShareFailed(true);}finally{setBusy(false);}}
  return { openSharing, closeSharing, createSharing, revokeSharing };
}

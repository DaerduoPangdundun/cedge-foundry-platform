import {cadSourcePreviewBounds} from './cadSourcePreviewBounds';
import type {CadSourceLine} from './cadModelingContracts';
import {cadSourceEntityRestriction} from './cadSourceEntityRestriction';
import {cadSourcePreviewGeometry} from './cadSourcePreviewGeometry';
export function cadSourceReviewCopy(locale:string){return locale.startsWith('zh')?{only:'仅看待检查对象',inspect:'定位检查',current:'正在检查',notSelection:'仅定位，不改变建模选择',missing:'未提供可用预览坐标，无法在此检查；原生建模仍会独立验证。',all:'显示全部已读对象',hidden:'筛选外仍有已选对象',clear:'结束定位'}:{only:'Needs review only',inspect:'Inspect source',current:'Inspecting',notSelection:'View only; modeling selection unchanged',missing:'No usable preview coordinates were provided. Native modeling still validates independently.',all:'Show all loaded objects',hidden:'Selected objects outside the filter',clear:'End inspection'};}
/** Review is presentation state, not an expanded admission or a native verdict. */
export function cadSourceReview(line:CadSourceLine,locale='en-US'){
 const restriction=cadSourceEntityRestriction(line,locale),plan=cadSourcePreviewGeometry(line),bounds=plan&&cadSourcePreviewBounds([plan.points]);
 const previewAvailable=Boolean(bounds&&Number.isFinite(bounds.maxX-bounds.minX)&&Number.isFinite(bounds.maxY-bounds.minY));
 return {restriction,previewAvailable,needsReview:Boolean(restriction)||!previewAvailable,reason:restriction??(!previewAvailable?cadSourceReviewCopy(locale).missing:undefined)};
}

import type ExcelJS from "exceljs";

export interface WorkbookCellWindowRequest { sheetName: string; cellRange: string; headerRange?: string }

function rangeBounds(value: string) {
  const match = /^([A-Z]{1,3})([1-9]\d{0,6})(?::([A-Z]{1,3})([1-9]\d{0,6}))?$/.exec(value);
  if (!match) throw new Error("Use an explicit A1 cell range, for example A27:J29.");
  const column = (s: string) => [...s].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
  const left=column(match[1]!), top=Number(match[2]), right=column(match[3]??match[1]!), bottom=Number(match[4]??match[2]);
  if(right<left||bottom<top||right>16384||bottom>1048576) throw new Error("Invalid worksheet range bounds.");
  const count=(right-left+1)*(bottom-top+1);
  if(count>400) throw new Error("Request at most 400 cells per range; split larger ranges into multiple reads.");
  return {left,top,right,bottom};
}

/** Caller supplies the authenticated source workbook; no model-authored values or role promotion. */
export function workbookCellWindow(workbook: ExcelJS.Workbook, request: WorkbookCellWindowRequest) {
  const bodyBounds=rangeBounds(request.cellRange);
  const headerBounds=request.headerRange?rangeBounds(request.headerRange):undefined;
  const sheet=workbook.getWorksheet(request.sheetName);
  if(!sheet) throw new Error("Requested worksheet does not exist; use the exact source sheet name.");
  const cells=(bounds:ReturnType<typeof rangeBounds>)=>{
    const rows=[];
    for(let r=bounds.top;r<=bounds.bottom;r++) {
      const cells=[];
      for(let c=bounds.left;c<=bounds.right;c++) {
        const cell = sheet.getCell(r, c);
        const mergedSlave = cell.isMerged && cell.master.address !== cell.address;
        const formula = mergedSlave ? undefined : cell.formula;
        const cachedResult = formula ? cell.result : undefined;
        cells.push({
          address: cell.address,
          text: mergedSlave ? "" : String(cachedResult ?? cell.text),
          ...(formula ? { formula, formulaResultIsCached: cachedResult != null } : {}),
          ...(cell.isMerged ? { mergedMaster: cell.master.address } : {}),
          empty: !mergedSlave && cell.value === null
        });
      }
      rows.push({rowNumber:r,cells});
    }
    return rows;
  };
  return {schemaVersion:"source-workbook-cell-window-v1",sheetName:sheet.name,
    cellRange:request.cellRange,headerRange:request.headerRange??null,
    headerRows:headerBounds?cells(headerBounds):[],rows:cells(bodyBounds),
    completeForRequestedRanges:true,wholeWorkbookCoverage:false,
    interpretation:"Source cells only. Header cells retain their original addresses; blank headers remain blank. Candidate columns are not replies. No reviewer identity, quantity approval, component allocation or arithmetic rule is inferred."};
}

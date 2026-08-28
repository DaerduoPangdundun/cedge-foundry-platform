import {
  datasetPreviewTableToCsv,
  type DatasetPreviewTable
} from "../../dataset-preview/domain/datasetPreviewModel";

export function contourDownloadCsv(title: string, table: DatasetPreviewTable) {
  const csv = datasetPreviewTableToCsv(table);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${contourDownloadName(title)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function contourDownloadName(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "contour-data";
}

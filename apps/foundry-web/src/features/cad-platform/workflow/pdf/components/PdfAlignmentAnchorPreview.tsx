import {CadButton,CadSelect} from "../../../native/NativeCadControls";
import {useEffect, useRef, useState, type MouseEvent} from 'react';
import type {PdfCompareFrame, PdfCompareSide} from '../domain/pdfComparison';
import {pdfAlignmentPointFromPreview, type PdfAlignmentPoint} from '../domain/pdfPointAlignment';

export type PdfAlignmentAnchorRegion = {url: string; width: number; height: number; bounds: number[]};
export type PdfAlignmentAnchorRegionReader = (sideIndex: number, bounds: number[]) => Promise<PdfAlignmentAnchorRegion>;
type Props = {side: PdfCompareSide; sideIndex: number; pointIndex: number; point: PdfAlignmentPoint | null; busy: boolean; locale: string; onPreviewRegion: PdfAlignmentAnchorRegionReader; onPick: (point: PdfAlignmentPoint) => void};
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const dense = (value: unknown, size: number): value is number[] => Array.isArray(value) && value.length === size && Array.from({length: size}, (_, index) => index).every(index => Object.hasOwn(value, index) && finite(value[index]));
const validPoint = (point: PdfAlignmentPoint | null, frame: PdfCompareFrame): point is PdfAlignmentPoint => dense(point, 2) && point[0] >= 0 && point[0] <= frame.width && point[1] >= 0 && point[1] <= frame.height;
export function pdfAlignmentAnchorBounds(point: PdfAlignmentPoint | null, frame: PdfCompareFrame, radius: number): number[] | null {
  if (!validPoint(point, frame) || ![20, 40, 80].includes(radius) || ![frame.width, frame.height].every(value => finite(value) && value > 0)) return null;
  return [Math.max(0, point[0] - radius), Math.max(0, point[1] - radius), Math.min(frame.width, point[0] + radius), Math.min(frame.height, point[1] + radius)];
}
/** The rendered image can extend beyond the requested ROI after pixel rounding.
 * Map its real pixel extent rather than stretching the requested rectangle. */
export function pdfAlignmentAnchorPoint(x: number, y: number, image: Pick<PdfAlignmentAnchorRegion, 'width' | 'height' | 'bounds'>, frame: PdfCompareFrame): PdfAlignmentPoint | null {
  if (![x, y, image.width, image.height].every(finite) || image.width <= 0 || image.height <= 0 || x < 0 || y < 0 || x > image.width || y > image.height || !dense(image.bounds, 4)) return null;
  const [left, bottom, right, top] = image.bounds; if (right <= left || top <= bottom) return null;
  const canonicalX = left + x / image.width * (right - left), canonicalY = top - y / image.height * (top - bottom);
  return pdfAlignmentPointFromPreview(canonicalX, frame.height - canonicalY, frame);
}

export function PdfAlignmentAnchorPreview({side, sideIndex, pointIndex, point, busy, locale, onPreviewRegion, onPick}: Props) {
  const t = (cn: string, en: string) => locale.startsWith('zh') ? cn : en, caption = sideIndex === 0 ? t('原版', 'Original') : t('修订版', 'Revised');
  const pointName = pointIndex === 2 ? t('校验点 3', 'Check point 3') : `${t('对应点', 'Matching point')} ${pointIndex + 1}`;
  const [radius, setRadius] = useState(40), [zoom, setZoom] = useState(1), [loading, setLoading] = useState(false), [error, setError] = useState<'read' | 'outside' | null>(null), [updated, setUpdated] = useState(false);
  const [preview, setPreview] = useState<(PdfAlignmentAnchorRegion & {scope: string}) | null>(null);
  const bounds = pdfAlignmentAnchorBounds(point, side.frame, radius);
  const scope = JSON.stringify([sideIndex, side.file.resourceId, side.file.fileId, side.file.sha256, side.number, side.resultId, side.sha256, side.frame, pointIndex, radius]);
  const context = JSON.stringify([scope, point, bounds]);
  const current = useRef(context); current.current = context;
  const serial = useRef(0), locked = useRef(false), picking = useRef(false), mounted = useRef(true), ownPointChange = useRef(false);
  useEffect(() => {mounted.current = true; return () => {mounted.current = false; serial.current++;};}, []);
  const shown = preview?.scope === scope && validPoint(point, side.frame) && point[0] >= preview.bounds[0] && point[0] <= preview.bounds[2] && point[1] >= preview.bounds[1] && point[1] <= preview.bounds[3] ? preview : null;
  useEffect(() => {serial.current++; picking.current = false; if (!shown) {setPreview(null); setZoom(1);} setError(null); if (!ownPointChange.current) setUpdated(false); ownPointChange.current = false;}, [context]);
  async function read() {
    if (busy || locked.current || !bounds) return;
    locked.current = true; const ticket = ++serial.current, requestedContext = context, requestedScope = scope, requestedBounds = [...bounds];
    setLoading(true); setError(null); setUpdated(false);
    try {
      const image = await onPreviewRegion(sideIndex, requestedBounds);
      if (!mounted.current || ticket !== serial.current || requestedContext !== current.current) return;
      if (!image || typeof image.url !== 'string' || !image.url || ![image.width, image.height].every(value => Number.isSafeInteger(value) && value > 0 && value <= 960) || !dense(image.bounds, 4)
        || image.bounds[0] > requestedBounds[0] + 1e-6 || image.bounds[1] > requestedBounds[1] + 1e-6 || image.bounds[2] < requestedBounds[2] - 1e-6 || image.bounds[3] < requestedBounds[3] - 1e-6) throw new Error('Invalid current-point preview.');
      setPreview({...image, bounds: [...image.bounds], scope: requestedScope}); setZoom(1);
    } catch {if (mounted.current && ticket === serial.current && requestedContext === current.current) setError('read');}
    finally {locked.current = false; if (mounted.current) setLoading(false);}
  }
  function pick(event: MouseEvent<SVGSVGElement>) {
    if (busy || loading || picking.current || event.button !== 0 || !shown || !validPoint(point, side.frame)) return;
    const svg = event.currentTarget, ctm = svg.getScreenCTM(); if (!ctm) return;
    const screen = svg.createSVGPoint(); screen.x = event.clientX; screen.y = event.clientY;
    const pixels = screen.matrixTransform(ctm.inverse()), chosen = pdfAlignmentAnchorPoint(pixels.x, pixels.y, shown, side.frame);
    if (!chosen) {setError('outside'); return;}
    setError(null); if (chosen[0] === point[0] && chosen[1] === point[1]) return;
    picking.current = true; ownPointChange.current = true; setUpdated(true); onPick(chosen);
  }
  const marker = shown && validPoint(point, side.frame) ? {x: (point[0] - shown.bounds[0]) / (shown.bounds[2] - shown.bounds[0]) * shown.width, y: (shown.bounds[3] - point[1]) / (shown.bounds[3] - shown.bounds[1]) * shown.height} : null;
  return <section className="cad-anchor-preview" data-side={sideIndex} aria-label={`${caption} ${pointName} ${t('高清精调', 'high-resolution refinement')}`}>
    <h5>{pointName} · {t('高清精调', 'High-resolution refinement')}</h5>
    <div className="cad-anchor-actions"><label>{t('周边半径', 'Area radius')}<CadSelect aria-label={`${caption} ${pointName} ${t('周边半径', 'area radius')}`} value={radius} disabled={busy} onChange={event => setRadius(Number(event.target.value))}>{[20, 40, 80].map(value => <option key={value} value={value}>{value} pt</option>)}</CadSelect></label>
      <CadButton type="button" aria-label={`${caption} ${pointName} ${t('读取高清局部', 'read high-resolution area')}`} disabled={busy || loading || !bounds} onClick={() => void read()}>{loading ? t('正在读取局部原图…', 'Reading source area…') : t('读取高清局部', 'Read high-resolution area')}</CadButton></div>
    {!bounds ? <p>{t('先在此侧整页图选当前点，或填写有效坐标，再读取周边原图精调。', 'First choose this point on the full-page image or enter valid coordinates, then read its source area for refinement.')}</p> : <small>{t('请求范围', 'Requested area')}: [{bounds.map(value => Number(value.toFixed(3))).join(', ')}] pt</small>}
    {updated ? <p role="status">{t('当前点已更新，可在此图继续微调；请核对坐标，再手动应用选点对齐候选。', 'The current point was updated. Continue refining in this image, then review its coordinates and explicitly apply the alignment candidate.')}</p> : null}
    {error ? <p role="alert" className="cad-anchor-error">{error === 'outside' ? t('此像素位于页面边缘的外扩留白，请选择页内位置；选点未改动。', 'This pixel lies in padding outside the page. Choose a position inside the page; the point is unchanged.') : t('局部原图未能读取，请重试；全部选点保留。', 'The source area could not be read. Retry; all points are retained.')}</p> : null}
    {shown ? <figure className="cad-anchor-region"><figcaption>{caption} · {pointName} · {shown.width}×{shown.height} px<br/>{t('实际原图范围', 'Actual rendered bounds')}: [{shown.bounds.map(value => Number(value.toFixed(4))).join(', ')}] pt</figcaption>
      <div className="cad-anchor-actions" role="group" aria-label={`${caption} ${pointName} ${t('局部显示缩放', 'area display zoom')}`}>{[1, 2, 4].map(value => <CadButton type="button" key={value} disabled={busy || loading} aria-pressed={zoom === value} onClick={() => setZoom(value)}>{value}×</CadButton>)}<CadButton type="button" disabled={busy || loading} onClick={() => setPreview(null)}>{t('收起局部原图', 'Close area preview')}</CadButton></div>
      <div className="cad-anchor-image-scroll"><svg role="img" aria-label={`${caption} ${pointName} ${t('高清选点图', 'high-resolution point picker')}`} viewBox={`0 0 ${shown.width} ${shown.height}`} style={{width: `min(${zoom * 100}%, calc(var(--cad-anchor-fit-height) * ${shown.width / shown.height * zoom}))`, aspectRatio: `${shown.width}/${shown.height}`}} onClick={pick}>
        <image href={shown.url} x="0" y="0" width={shown.width} height={shown.height} preserveAspectRatio="none"/>
        {marker ? <g pointerEvents="none" stroke="#0f62fe" strokeWidth="1.5" fill="none"><circle cx={marker.x} cy={marker.y} r="7"/><path d={`M ${marker.x - 12} ${marker.y} h 24 M ${marker.x} ${marker.y - 12} v 24`}/></g> : null}
      </svg></div>
      <small>{t('点击原图中的共同位置会改动当前点，并清除对齐复核及当前差异；查看和缩放不会改点。仍须手动应用对齐候选。', 'Clicking a common landmark changes the current point and invalidates the alignment review and comparison view. Viewing and zooming do not edit points. Apply the alignment candidate explicitly.')}</small>
    </figure> : null}
  </section>;
}

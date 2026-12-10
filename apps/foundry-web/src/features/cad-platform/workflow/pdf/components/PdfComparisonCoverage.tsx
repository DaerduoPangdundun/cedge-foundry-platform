import {readPdfComparisonCoverage} from '../domain/pdfComparisonCoverage';

type Props = {comparison: unknown; width: number; height: number; locale: string};

export function PdfComparisonCoverage({comparison, width, height, locale}: Props) {
  const coverage = readPdfComparisonCoverage(comparison, width, height);
  const zh = locale.startsWith('zh'), t = (cn: string, en: string) => zh ? cn : en;
  const number = new Intl.NumberFormat(zh ? 'zh-CN' : 'en-US');
  const metric = (value: number | null) => value === null ? coverage.status === 'invalid' ? t('不可用', 'Unavailable') : t('未提供', 'Not provided') : number.format(value);
  const percent = new Intl.NumberFormat(zh ? 'zh-CN' : 'en-US', {style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2});
  const value = coverage.comparableFraction;
  // Rounding must not turn a small unexamined area into a 100% coverage claim,
  // or a small compared area into an apparent zero.
  const fraction = value === null ? null : value > 0 && value < .00005 ? `<${percent.format(.0001)}` : value >= .99995 && value < 1 ? `>${percent.format(.9999)}` : percent.format(value);
  const scope = coverage.scope === 'selected_region' ? t('所选区域的渲染画布', 'Rendered canvas of the selected region') : coverage.scope === 'page_overview' ? t('整页概览的渲染画布', 'Rendered canvas of the page overview') : t('当前渲染画布', 'Current rendered canvas');
  return <section className="cad-compare-coverage" data-coverage-status={coverage.status} aria-label={t('比较覆盖范围', 'Comparison coverage')}>
    <h4>{t('比较覆盖范围', 'Comparison coverage')}</h4>
    <p className="cad-compare-coverage-scope">{scope}</p>
    <dl className="cad-compare-coverage-metrics">
      <div data-coverage-metric="total"><dt>{t('画布总像素', 'Canvas pixels')}</dt><dd>{metric(coverage.totalPixels)}</dd></div>
      <div data-coverage-metric="comparable"><dt>{t('实际可比较像素', 'Comparable pixels')}</dt><dd>{metric(coverage.comparablePixels)}<span className="cad-compare-coverage-ratio">{t('比例', 'Ratio')}: {fraction ?? metric(null)}</span></dd></div>
      <div data-coverage-metric="uncompared"><dt>{t('未比较像素（未判定）', 'Uncompared pixels (undetermined)')}</dt><dd>{metric(coverage.uncomparedPixels)}</dd></div>
      <div data-coverage-metric="changed"><dt>{t('变化像素（并集）', 'Changed pixels (union)')}</dt><dd>{metric(coverage.changedPixels)}</dd></div>
    </dl>
    {coverage.status === 'invalid' ? <p className="cad-compare-coverage-warning" role="status">{t('封存像素统计无效或相互矛盾，无法提供可核验的覆盖摘要。', 'The sealed pixel statistics are invalid or contradictory; a verifiable coverage summary is unavailable.')}</p> : <>
      {coverage.status !== 'complete' ? <p className="cad-compare-coverage-warning">{t('封存结果未提供全部统计；“未提供”不表示覆盖完整或零差异。', 'The sealed result does not provide all statistics. “Not provided” does not mean complete coverage or zero differences.')}</p> : null}
      {coverage.comparablePixels === 0 ? <p className="cad-compare-coverage-warning">{t('本次没有可比较像素，无法据此判定图纸无差异。', 'There are no comparable pixels in this result; it cannot establish that the drawings have no differences.')}</p> : null}
      {coverage.uncomparedPixels === null || coverage.uncomparedPixels > 0 ? <p>{t('未比较范围尚未判定有无变化，不能计作无差异。可能与页面不重叠、边界容差或排除范围有关；封存结果未细分各项原因。', 'Uncompared areas have not been assessed for changes and cannot count as unchanged. Possible causes include page non-overlap, boundary tolerance, or excluded areas; the sealed result does not separate these causes.')}</p> : null}
    </>}
    <p className="cad-compare-coverage-note">{t('变化像素读取新增与移除的并集，不将两者相加。统计仅适用于此次渲染画布和分辨率，不代表工程量或已确认的工程变更。', 'Changed pixels use the union of added and removed pixels, not their sum. Statistics apply only to this rendered canvas and resolution; they do not establish quantities or confirmed engineering changes.')}</p>
  </section>;
}

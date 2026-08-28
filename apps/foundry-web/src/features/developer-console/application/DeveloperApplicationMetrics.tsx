import {
  Button,
  ButtonGroup,
  Card,
  Checkbox,
  FormGroup,
  HTMLTable,
  InputGroup,
  NonIdealState,
  ProgressBar,
  Tag,
} from "@blueprintjs/core";
import { useMemo, useState, type CSSProperties } from "react";
import { useI18n } from "../../../i18n/context";
import type { DeveloperApplicationOperations } from "../developerConsoleClient";
import {
  developerConsoleMetricBuckets,
  developerConsoleLatencyPercentiles,
  developerConsoleMetricRanges,
  developerConsoleMetricSuccessRate,
  developerConsoleMetricWindow,
  type DeveloperConsoleMetricRange,
} from "./DeveloperApplicationMetricsModel";

export { developerConsoleMetricRanges } from "./DeveloperApplicationMetricsModel";

export function DeveloperApplicationMetrics({
  operations,
}: {
  operations: DeveloperApplicationOperations;
}) {
  const i18n = useI18n();
  const now = useMemo(() => new Date(), []);
  const [view, setView] = useState<"overview" | "analytics">("overview");
  const [range, setRange] = useState<DeveloperConsoleMetricRange>("month");
  const [showInternalErrors, setShowInternalErrors] = useState(false);
  const [custom, setCustom] = useState(() => ({
    from: new Date(now.getTime() - 7 * 86_400_000).toISOString().slice(0, 10),
    to: now.toISOString().slice(0, 10),
  }));
  const window = developerConsoleMetricWindow(range, now, custom);
  const records = operations.usage.records.filter((record) => {
    const timestamp = new Date(record.recordedAt).getTime();
    return (
      timestamp >= window.from.getTime() && timestamp <= window.to.getTime()
    );
  });
  const buckets = developerConsoleMetricBuckets(
    records,
    range,
    i18n.locale,
    now,
    custom,
  );
  const uniqueUsers = new Set(records.map((record) => record.actor)).size;
  const apiClients = new Set(
    records.map((record) => record.authorizationClientId).filter(Boolean),
  ).size;
  const operationsByVolume = [
    ...new Set(records.map((record) => record.operation)),
  ]
    .map((operation) => {
      const matching = records.filter(
        (record) => record.operation === operation,
      );
      return {
        operation,
        total: matching.length,
        successRate: developerConsoleMetricSuccessRate(matching),
        latency: developerConsoleLatencyPercentiles(matching),
      };
    })
    .sort((left, right) => right.total - left.total);
  const visibleErrors = records.filter(
    (record) =>
      record.decision === "denied" &&
      (showInternalErrors || !isInternalError(record.reasonCode)),
  );
  const errorReasons = [
    ...new Set(
      visibleErrors.map((record) => record.reasonCode ?? "AccessDenied"),
    ),
  ];

  return (
    <section
      className="developer-console-metrics"
      aria-label={i18n.t("developerConsole.detail.metrics")}
    >
      <header>
        <ButtonGroup
          aria-label={i18n.t("developerConsole.detail.metrics")}
          minimal
          role="tablist"
        >
          <Button
            active={view === "overview"}
            aria-selected={view === "overview"}
            onClick={() => setView("overview")}
            role="tab"
            text={i18n.t("developerConsole.metrics.overview")}
          />
          <Button
            active={view === "analytics"}
            aria-selected={view === "analytics"}
            onClick={() => setView("analytics")}
            role="tab"
            text={i18n.t("developerConsole.metrics.analytics")}
          />
        </ButtonGroup>
        <ButtonGroup minimal>
          {developerConsoleMetricRanges.map((item) => (
            <Button
              active={range === item}
              key={item}
              onClick={() => setRange(item)}
              text={i18n.t(`developerConsole.metrics.range.${item}`)}
            />
          ))}
        </ButtonGroup>
      </header>
      {range === "custom" ? (
        <div className="developer-console-metrics__custom-range">
          <FormGroup label={i18n.t("developerConsole.metrics.from")}>
            <InputGroup
              max={custom.to}
              min={new Date(now.getTime() - 30 * 86_400_000)
                .toISOString()
                .slice(0, 10)}
              onChange={(event) =>
                setCustom((value) => ({
                  ...value,
                  from: event.currentTarget.value,
                }))
              }
              type="date"
              value={custom.from}
            />
          </FormGroup>
          <FormGroup label={i18n.t("developerConsole.metrics.to")}>
            <InputGroup
              max={now.toISOString().slice(0, 10)}
              min={custom.from}
              onChange={(event) =>
                setCustom((value) => ({
                  ...value,
                  to: event.currentTarget.value,
                }))
              }
              type="date"
              value={custom.to}
            />
          </FormGroup>
        </div>
      ) : null}
      {!records.length ? (
        <NonIdealState
          action={
            <Button
              intent="primary"
              onClick={() => setRange("month")}
              text={i18n.t("developerConsole.metrics.viewThirtyDays")}
            />
          }
          icon="warning-sign"
          description={i18n.t("developerConsole.metrics.noDataDescription")}
        />
      ) : view === "overview" ? (
        <>
          <div className="developer-console-metrics__overview-grid">
            <div className="developer-console-metrics__summary">
              <Card>
                <span>{i18n.t("developerConsole.metrics.totalRequests")}</span>
                <strong>
                  {new Intl.NumberFormat(i18n.locale).format(records.length)}
                </strong>
              </Card>
              <Card>
                <span>{i18n.t("developerConsole.metrics.uniqueUsers")}</span>
                <strong>{uniqueUsers}</strong>
                <span>{i18n.t("developerConsole.metrics.apiClients")}</span>
                <strong>{apiClients}</strong>
              </Card>
            </div>
            <Card className="developer-console-metrics__request-chart">
              <header>
                <div>
                  <h2>{i18n.t("developerConsole.metrics.requestsOverTime")}</h2>
                  <p>
                    {i18n.t(
                      "developerConsole.metrics.requestsOverTimeDescription",
                    )}
                  </p>
                </div>
                <Tag minimal>
                  {i18n.t("developerConsole.metrics.oauthLatencyNotice")}
                </Tag>
              </header>
              <svg
                aria-label={i18n.t("developerConsole.metrics.requestsOverTime")}
                preserveAspectRatio="none"
                role="img"
                viewBox="0 0 100 44"
              >
                <line x1="0" x2="100" y1="42" y2="42" />
                <line x1="0" x2="100" y1="22" y2="22" />
                <polyline
                  points={chartPoints(buckets.map((bucket) => bucket.total))}
                />
              </svg>
              <div>
                {buckets
                  .filter(
                    (_, index) =>
                      index === 0 ||
                      index === buckets.length - 1 ||
                      index % Math.max(1, Math.floor(buckets.length / 4)) === 0,
                  )
                  .map((bucket) => (
                    <small key={bucket.start}>{bucket.label}</small>
                  ))}
              </div>
            </Card>
          </div>
          <Card className="developer-console-metrics__latency-table">
            <header>
              <div>
                <h2>{i18n.t("developerConsole.metrics.latency")}</h2>
                <p>{i18n.t("developerConsole.metrics.latencyDescription")}</p>
              </div>
            </header>
            <HTMLTable>
              <thead>
                <tr>
                  <th>{i18n.t("developerConsole.metrics.endpointName")}</th>
                  <th>P50 (ms)</th>
                  <th>P75 (ms)</th>
                  <th>P95 (ms)</th>
                  <th>P99 (ms)</th>
                </tr>
              </thead>
              <tbody>
                {operationsByVolume.map((item) => (
                  <tr key={item.operation}>
                    <td>
                      <code>{item.operation}</code>
                    </td>
                    <td>{formatLatencyNumber(item.latency.p50)}</td>
                    <td>{formatLatencyNumber(item.latency.p75)}</td>
                    <td>{formatLatencyNumber(item.latency.p95)}</td>
                    <td>{formatLatencyNumber(item.latency.p99)}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          </Card>
          <Card className="developer-console-metrics__errors">
            <header>
              <div>
                <h2>{i18n.t("developerConsole.metrics.errors")}</h2>
                <p>{i18n.t("developerConsole.metrics.errorsDescription")}</p>
              </div>
            </header>
            <div
              className="developer-console-metrics__error-chart"
              role="img"
              aria-label={i18n.t("developerConsole.metrics.errors")}
            >
              {errorReasons.length ? (
                errorReasons.map((reason, index) => {
                  const count = visibleErrors.filter(
                    (record) =>
                      (record.reasonCode ?? "AccessDenied") === reason,
                  ).length;
                  return (
                    <span
                      key={reason}
                      style={
                        {
                          "--developer-console-error-width": `${Math.max(3, (count / Math.max(1, visibleErrors.length)) * 100)}%`,
                          "--developer-console-error-color": errorColor(index),
                        } as CSSProperties
                      }
                    >
                      <i />
                      <strong>{reason}</strong>
                      <small>{count}</small>
                    </span>
                  );
                })
              ) : (
                <p>{i18n.t("developerConsole.metrics.noErrors")}</p>
              )}
            </div>
            <Checkbox
              checked={showInternalErrors}
              label={i18n.t("developerConsole.metrics.showInternalErrors")}
              onChange={(event) =>
                setShowInternalErrors(event.currentTarget.checked)
              }
            />
          </Card>
        </>
      ) : (
        <Card className="developer-console-metrics__operations">
          <h2>{i18n.t("developerConsole.metrics.endpointPerformance")}</h2>
          <HTMLTable striped>
            <thead>
              <tr>
                <th>{i18n.t("developerConsole.metrics.operation")}</th>
                <th>{i18n.t("developerConsole.metrics.requests")}</th>
                <th>{i18n.t("developerConsole.metrics.successRate")}</th>
                <th>P50</th>
                <th>P75</th>
                <th>P95</th>
                <th>P99</th>
              </tr>
            </thead>
            <tbody>
              {operationsByVolume.map((item) => (
                <tr key={item.operation}>
                  <td>
                    <code>{item.operation}</code>
                  </td>
                  <td>{item.total}</td>
                  <td>
                    <ProgressBar value={item.successRate} />
                    <span>
                      {new Intl.NumberFormat(i18n.locale, {
                        style: "percent",
                        maximumFractionDigits: 1,
                      }).format(item.successRate)}
                    </span>
                  </td>
                  <td>{formatLatency(item.latency.p50)}</td>
                  <td>{formatLatency(item.latency.p75)}</td>
                  <td>{formatLatency(item.latency.p95)}</td>
                  <td>{formatLatency(item.latency.p99)}</td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
        </Card>
      )}
    </section>
  );
}

function formatLatency(value: number | null): string {
  return value === null
    ? "—"
    : `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)} ms`;
}

function formatLatencyNumber(value: number | null): string {
  return value === null
    ? "—"
    : new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(
        value,
      );
}

function chartPoints(values: number[]): string {
  if (!values.length) return "0,42 100,42";
  const maximum = Math.max(1, ...values);
  return values
    .map(
      (value, index) =>
        `${values.length === 1 ? 50 : (index / (values.length - 1)) * 100},${42 - (value / maximum) * 38}`,
    )
    .join(" ");
}

function isInternalError(reason: string | undefined): boolean {
  return Boolean(reason && /internal|server|unexpected/i.test(reason));
}

function errorColor(index: number): string {
  return ["#2f78c4", "#29905d", "#c56a16", "#c43a46", "#8f4caf", "#d81b60"][
    index % 6
  ]!;
}

import { useEffect, useMemo, useState } from "react";
import { Button, FormGroup, HTMLSelect, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type {
  DataConnectionStreamAlertsResponse,
  DataConnectionStreamArchiveManifestRecord,
  DataConnectionStreamDefinitionRecord,
  DataConnectionStreamHealthResponse,
  DataConnectionStreamRecord,
  DataConnectionStreamSchemaField
} from "#shared/data-connection";
import { useI18n } from "../../../../i18n/context";
import type { MessageKey } from "../../../../i18n";
import { useVisibilityAwarePolling } from "../../../../shared/useVisibilityAwarePolling";
import {
  controlDataConnectionStream,
  createDataConnectionStream,
  loadDataConnectionStreamAlerts,
  loadDataConnectionStreamHealth,
  loadDataConnectionStreamMetrics,
  loadDataConnectionStreams,
  upsertDataConnectionStreamAlertSubscription,
  type DataConnectionStreamWorkerMetricsResponse
} from "../../shared/services/dataConnectionClient";
import { loadStreamRuntimeSnapshots } from "./sourceStreamRuntimeSnapshots";

const STREAM_STATUS_KEYS: Record<DataConnectionStreamWorkerMetricsResponse["status"], MessageKey> = {
  stopped: "dataConnection.streamStatus.stopped",
  running: "dataConnection.streamStatus.running",
  pausing: "dataConnection.streamStatus.pausing",
  paused: "dataConnection.streamStatus.paused",
  stopping: "dataConnection.streamStatus.stopping",
  blocked: "dataConnection.streamStatus.blocked"
};

const STREAM_SCHEMA_TYPES = [
  "string",
  "boolean",
  "integer",
  "long",
  "float",
  "double",
  "timestamp",
  "date",
  "json"
] as const;

const STREAM_HEALTH_REASON_KEYS: Record<string, MessageKey> = {
  stream_worker_blocked: "dataConnection.streamHealthReason.workerBlocked",
  stream_checkpoint_blocked: "dataConnection.streamHealthReason.checkpointBlocked",
  stream_checkpoint_lease_expired: "dataConnection.streamHealthReason.leaseExpired",
  stream_failure_threshold_reached: "dataConnection.streamHealthReason.failureThreshold",
  stream_checkpoint_replay_required: "dataConnection.streamHealthReason.replayRequired",
  stream_worker_retrying: "dataConnection.streamHealthReason.retrying",
  stream_worker_recovery_required: "dataConnection.streamHealthReason.recoveryRequired",
  stream_checkpoint_status_mismatch: "dataConnection.streamHealthReason.statusMismatch"
};

export function SourceStreamRuntimeCard({
  projectId,
  sourceId,
  syncId,
  syncName
}: {
  projectId?: string;
  sourceId: string;
  syncId?: string;
  syncName?: string;
}) {
  const i18n = useI18n();
  const [streams, setStreams] = useState<DataConnectionStreamDefinitionRecord[]>([]);
  const [metricsByStreamId, setMetricsByStreamId] =
    useState<Record<string, DataConnectionStreamWorkerMetricsResponse>>({});
  const [recordsByStreamId, setRecordsByStreamId] =
    useState<Record<string, DataConnectionStreamRecord[]>>({});
  const [healthByStreamId, setHealthByStreamId] =
    useState<Record<string, DataConnectionStreamHealthResponse>>({});
  const [alertsByStreamId, setAlertsByStreamId] =
    useState<Record<string, DataConnectionStreamAlertsResponse>>({});
  const [archivesByStreamId, setArchivesByStreamId] =
    useState<Record<string, DataConnectionStreamArchiveManifestRecord[]>>({});
  const [loading, setLoading] = useState(false);
  const [controlling, setControlling] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(syncName?.trim() ?? "");
  const [streamKey, setStreamKey] = useState("");
  const [consumerGroup, setConsumerGroup] = useState("");
  const [hotRetentionSeconds, setHotRetentionSeconds] = useState("");
  const [compression, setCompression] =
    useState<DataConnectionStreamDefinitionRecord["compression"]>("none");
  const [schema, setSchema] = useState<DataConnectionStreamSchemaField[]>([
    { name: "", type: "string", nullable: false }
  ]);
  const runningStreams = useMemo(
    () => streams.filter((stream) => metricsByStreamId[stream.streamId]?.status === "running"),
    [metricsByStreamId, streams]
  );

  useEffect(() => {
    if (!projectId) {
      setStreams([]);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void loadDataConnectionStreams(
      projectId,
      { sourceId, ...(syncId ? { syncId } : {}) },
      controller.signal
    )
      .then(async (response) => {
        if (controller.signal.aborted) return;
        setStreams(response.streams);
        const runtime = await loadStreamRuntimeSnapshots(projectId, response.streams, controller.signal);
        if (controller.signal.aborted) return;
        setMetricsByStreamId(Object.fromEntries(
          runtime.map((item) => [item.streamId, item.metrics])
        ));
        setRecordsByStreamId(Object.fromEntries(
          runtime.map((item) => [item.streamId, item.records])
        ));
        setHealthByStreamId(Object.fromEntries(
          runtime.map((item) => [item.streamId, item.health])
        ));
        setAlertsByStreamId(Object.fromEntries(
          runtime.map((item) => [item.streamId, item.alerts])
        ));
        setArchivesByStreamId(Object.fromEntries(
          runtime.map((item) => [item.streamId, item.archives])
        ));
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [projectId, sourceId, syncId]);

  useVisibilityAwarePolling({
    enabled: Boolean(projectId && runningStreams.length),
    intervalMs: 5_000,
    leading: false,
    requestKey: `${projectId ?? ""}:${runningStreams.map((stream) => stream.streamId).join("\0")}`,
    poll: async (signal) => {
      if (!projectId) return;
      const runtime = await loadStreamRuntimeSnapshots(projectId, runningStreams, signal);
      if (signal.aborted) return;
      setMetricsByStreamId((current) => ({
        ...current,
        ...Object.fromEntries(runtime.map((item) => [item.streamId, item.metrics]))
      }));
      setRecordsByStreamId((current) => ({
        ...current,
        ...Object.fromEntries(runtime.map((item) => [item.streamId, item.records]))
      }));
      setHealthByStreamId((current) => ({
        ...current,
        ...Object.fromEntries(runtime.map((item) => [item.streamId, item.health]))
      }));
      setAlertsByStreamId((current) => ({
        ...current,
        ...Object.fromEntries(runtime.map((item) => [item.streamId, item.alerts]))
      }));
      setArchivesByStreamId((current) => ({
        ...current,
        ...Object.fromEntries(runtime.map((item) => [item.streamId, item.archives]))
      }));
    }
  });

  if (!projectId) return null;

  const normalizedRetention = Number(hotRetentionSeconds);
  const schemaValid = schema.length > 0
    && schema.every((field) => field.name.trim() && STREAM_SCHEMA_TYPES.includes(field.type as typeof STREAM_SCHEMA_TYPES[number]))
    && new Set(schema.map((field) => field.name.trim())).size === schema.length;
  const canCreate = Boolean(
    name.trim()
    && streamKey.trim()
    && consumerGroup.trim()
    && hotRetentionSeconds.trim()
    && Number.isSafeInteger(normalizedRetention)
    && normalizedRetention >= 0
    && schemaValid
  );

  const updateSchemaField = (
    index: number,
    patch: Partial<DataConnectionStreamSchemaField>
  ) => {
    setSchema((current) => current.map((field, fieldIndex) => (
      fieldIndex === index ? { ...field, ...patch } : field
    )));
  };

  const createStream = async () => {
    if (!projectId || !canCreate) return;
    setCreating(true);
    setError(null);
    try {
      const created = await createDataConnectionStream(projectId, {
        sourceId,
        ...(syncId ? { syncId } : {}),
        sourceBinding: {
          kind: "redis_stream",
          streamKey: streamKey.trim(),
          consumerGroup: consumerGroup.trim()
        },
        name: name.trim(),
        partitionCount: 1,
        compression,
        schemaMode: "explicit",
        schema: schema.map((field) => ({ ...field, name: field.name.trim() })),
        hotRetentionSeconds: normalizedRetention
      });
      const createdMetrics = await loadDataConnectionStreamMetrics(
        projectId,
        created.definition.streamId
      );
      const createdHealth = await loadDataConnectionStreamHealth(
        projectId,
        created.definition.streamId
      );
      const createdAlerts = await loadDataConnectionStreamAlerts(
        projectId,
        created.definition.streamId
      );
      setStreams((current) => [...current, created.definition]);
      setMetricsByStreamId((current) => ({
        ...current,
        [created.definition.streamId]: createdMetrics
      }));
      setRecordsByStreamId((current) => ({
        ...current,
        [created.definition.streamId]: []
      }));
      setHealthByStreamId((current) => ({
        ...current,
        [created.definition.streamId]: createdHealth
      }));
      setAlertsByStreamId((current) => ({
        ...current,
        [created.definition.streamId]: createdAlerts
      }));
      setArchivesByStreamId((current) => ({
        ...current,
        [created.definition.streamId]: []
      }));
      setName("");
      setStreamKey("");
      setConsumerGroup("");
      setHotRetentionSeconds("");
      setSchema([{ name: "", type: "string", nullable: false }]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setCreating(false);
    }
  };

  const runControl = async (
    stream: DataConnectionStreamDefinitionRecord,
    action: "start" | "pause" | "resume" | "stop"
  ) => {
    if (!projectId) return;
    setControlling(true);
    setError(null);
    try {
      const metrics = await controlDataConnectionStream(projectId, stream.streamId, action);
      setMetricsByStreamId((current) => ({
        ...current,
        [stream.streamId]: metrics
      }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setControlling(false);
    }
  };

  const toggleAlertSubscription = async (
    stream: DataConnectionStreamDefinitionRecord
  ) => {
    if (!projectId) return;
    setControlling(true);
    setError(null);
    try {
      const current = alertsByStreamId[stream.streamId]?.subscriptions[0];
      await upsertDataConnectionStreamAlertSubscription(projectId, stream.streamId, {
        enabled: !current?.enabled,
        minimumSeverity: current?.minimumSeverity ?? "attention",
        notifyOn: current?.notifyOn ?? ["opened", "resolved"]
      });
      const alerts = await loadDataConnectionStreamAlerts(projectId, stream.streamId);
      setAlertsByStreamId((values) => ({ ...values, [stream.streamId]: alerts }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setControlling(false);
    }
  };

  return (
    <section className="dc-stream-runtime" aria-label={i18n.t("dataConnection.streamRuntime")}>
      <header>
        <span>
          <Icon icon="feed" />
          <strong>{i18n.t("dataConnection.streamRuntime")}</strong>
        </span>
      </header>
      {loading ? (
        <small>{i18n.t("dataConnection.streamRuntimeLoading")}</small>
      ) : streams.map((stream) => {
        const metrics = metricsByStreamId[stream.streamId];
        const records = recordsByStreamId[stream.streamId] ?? [];
        const health = healthByStreamId[stream.streamId];
        const alerts = alertsByStreamId[stream.streamId];
        const archives = archivesByStreamId[stream.streamId] ?? [];
        const activeAlert = alerts?.alerts.find((alert) => alert.status === "active");
        const subscription = alerts?.subscriptions[0];
        return (
          <div className="dc-stream-runtime-instance" key={stream.streamId}>
            <div className="dc-stream-runtime-instance-header">
              <strong>{stream.name}</strong>
              <span className="dc-stream-runtime-statuses">
                {health ? (
                  <Tag intent={health.health.status === "healthy" ? "success" : health.health.status === "critical" ? "danger" : "warning"} minimal>
                    {i18n.t(`dataConnection.streamHealth.${health.health.status}` as MessageKey)}
                  </Tag>
                ) : null}
                {metrics ? (
                  <Tag intent={metrics.status === "running" ? "success" : metrics.status === "blocked" ? "danger" : "none"} minimal>
                    {i18n.t(STREAM_STATUS_KEYS[metrics.status])}
                  </Tag>
                ) : null}
              </span>
            </div>
            <dl>
              {stream.sourceBinding.kind === "redis_stream" ? (
                <>
                  <div>
                    <dt>{i18n.t("dataConnection.streamSourceKey")}</dt>
                    <dd>{stream.sourceBinding.streamKey}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("dataConnection.streamConsumerGroup")}</dt>
                    <dd>{stream.sourceBinding.consumerGroup}</dd>
                  </div>
                </>
              ) : stream.sourceBinding.kind === "edge_gateway" ? (
                <>
                  <div>
                    <dt>{i18n.t("dataConnection.streamGatewayId")}</dt>
                    <dd>{stream.sourceBinding.gatewayId}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("dataConnection.streamProtocol")}</dt>
                    <dd>{stream.sourceBinding.protocol}</dd>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <dt>{i18n.t("dataConnection.streamReplicationSlot")}</dt>
                    <dd>{stream.sourceBinding.slot}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("dataConnection.schema")}</dt>
                    <dd>{stream.sourceBinding.schema}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("dataConnection.table")}</dt>
                    <dd>{stream.sourceBinding.table}</dd>
                  </div>
                </>
              )}
              <div>
                <dt>{i18n.t("dataConnection.streamCommittedMessages")}</dt>
                <dd>{metrics?.messagesCommitted ?? 0}</dd>
              </div>
              <div>
                <dt>{i18n.t("dataConnection.streamRecentRecords")}</dt>
                <dd>{records.length}</dd>
              </div>
              <div>
                <dt>{i18n.t("dataConnection.streamColdArchives")}</dt>
                <dd>{archives.length}</dd>
              </div>
              <div>
                <dt>{i18n.t("dataConnection.streamArchivedRecords")}</dt>
                <dd>{archives.reduce((total, archive) => total + archive.recordCount, 0)}</dd>
              </div>
              <div>
                <dt>{i18n.t("dataConnection.streamFailures")}</dt>
                <dd>{metrics?.totalFailures ?? 0}</dd>
              </div>
              <div>
                <dt>{i18n.t("dataConnection.activeLeases")}</dt>
                <dd>{health?.summary.activeLeases ?? 0}</dd>
              </div>
              <div>
                <dt>{i18n.t("dataConnection.expiredLeases")}</dt>
                <dd>{health?.summary.expiredLeases ?? 0}</dd>
              </div>
              <div>
                <dt>{i18n.t("dataConnection.streamAlertStatus")}</dt>
                <dd>
                  {activeAlert
                    ? i18n.t(`dataConnection.streamHealth.${activeAlert.severity}` as MessageKey)
                    : i18n.t("dataConnection.streamAlertNone")}
                </dd>
              </div>
              <div>
                <dt>{i18n.t("dataConnection.streamInboxNotifications")}</dt>
                <dd>{alerts?.notifications.length ?? 0}</dd>
              </div>
            </dl>
            {health?.health.reasons.length ? (
              <ul className="dc-stream-runtime-health-reasons">
                {health.health.reasons.map((reason) => (
                  <li key={reason}>
                    {i18n.t(STREAM_HEALTH_REASON_KEYS[reason] ?? "dataConnection.streamHealthReason.unknown")}
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="dc-stream-runtime-actions">
              <Button
                active={subscription?.enabled === true}
                disabled={controlling}
                icon="notifications"
                onClick={() => void toggleAlertSubscription(stream)}
                small
                text={subscription?.enabled
                  ? i18n.t("dataConnection.streamNotificationsOn")
                  : i18n.t("dataConnection.streamNotifyMe")}
              />
              {!metrics || metrics.status === "stopped" ? (
                <Button disabled={controlling} icon="play" intent="success" onClick={() => void runControl(stream, "start")} small text={i18n.t("dataConnection.streamStart")} />
              ) : null}
              {metrics?.status === "running" ? (
                <Button disabled={controlling} icon="pause" onClick={() => void runControl(stream, "pause")} small text={i18n.t("dataConnection.streamPause")} />
              ) : null}
              {metrics?.status === "paused" || metrics?.status === "blocked" ? (
                <Button disabled={controlling} icon="repeat" onClick={() => void runControl(stream, "resume")} small text={i18n.t("dataConnection.streamResume")} />
              ) : null}
              {metrics && metrics.status !== "stopped" ? (
                <Button disabled={controlling} icon="stop" intent="danger" onClick={() => void runControl(stream, "stop")} small text={i18n.t("dataConnection.streamStop")} />
              ) : null}
            </div>
          </div>
        );
      })}
      {!loading && (!syncId || streams.length === 0) ? (
        <div className="dc-stream-create">
          <p>{i18n.t("dataConnection.streamCreateDescription")}</p>
          <div className="dc-stream-create-grid">
            <FormGroup label={i18n.t("dataConnection.streamName")}>
              <InputGroup
                aria-label={i18n.t("dataConnection.streamName")}
                disabled={creating}
                onChange={(event) => setName(event.currentTarget.value)}
                value={name}
              />
            </FormGroup>
            <FormGroup label={i18n.t("dataConnection.streamSourceKey")}>
              <InputGroup
                aria-label={i18n.t("dataConnection.streamSourceKey")}
                disabled={creating}
                onChange={(event) => setStreamKey(event.currentTarget.value)}
                value={streamKey}
              />
            </FormGroup>
            <FormGroup label={i18n.t("dataConnection.streamConsumerGroup")}>
              <InputGroup
                aria-label={i18n.t("dataConnection.streamConsumerGroup")}
                disabled={creating}
                onChange={(event) => setConsumerGroup(event.currentTarget.value)}
                value={consumerGroup}
              />
            </FormGroup>
            <FormGroup
              helperText={i18n.t("dataConnection.streamHotRetentionHelp")}
              label={i18n.t("dataConnection.streamHotRetentionSeconds")}
            >
              <InputGroup
                aria-label={i18n.t("dataConnection.streamHotRetentionSeconds")}
                disabled={creating}
                min={0}
                onChange={(event) => setHotRetentionSeconds(event.currentTarget.value)}
                type="number"
                value={hotRetentionSeconds}
              />
            </FormGroup>
            <FormGroup label={i18n.t("dataConnection.streamCompression")}>
              <HTMLSelect
                aria-label={i18n.t("dataConnection.streamCompression")}
                disabled={creating}
                onChange={(event) => setCompression(
                  event.currentTarget.value as DataConnectionStreamDefinitionRecord["compression"]
                )}
                options={["none", "gzip", "snappy", "zstd", "lz4"]}
                value={compression}
              />
            </FormGroup>
            <FormGroup label={i18n.t("dataConnection.streamThroughput")}>
              <InputGroup
                aria-label={i18n.t("dataConnection.streamThroughput")}
                disabled
                value={i18n.t("dataConnection.streamRedisSinglePartition")}
              />
            </FormGroup>
          </div>
          <div className="dc-stream-schema-editor">
            <header>
              <strong>{i18n.t("dataConnection.streamSchema")}</strong>
              <Button
                disabled={creating}
                icon="add"
                minimal
                onClick={() => setSchema((current) => [
                  ...current,
                  { name: "", type: "string", nullable: false }
                ])}
                small
                text={i18n.t("dataConnection.streamAddField")}
              />
            </header>
            {schema.map((field, index) => (
              <div className="dc-stream-schema-field" key={index}>
                <InputGroup
                  aria-label={`${i18n.t("dataConnection.streamFieldName")} ${index + 1}`}
                  disabled={creating}
                  onChange={(event) => updateSchemaField(index, { name: event.currentTarget.value })}
                  placeholder={i18n.t("dataConnection.streamFieldName")}
                  value={field.name}
                />
                <HTMLSelect
                  aria-label={`${i18n.t("dataConnection.streamFieldType")} ${index + 1}`}
                  disabled={creating}
                  onChange={(event) => updateSchemaField(index, { type: event.currentTarget.value })}
                  options={[...STREAM_SCHEMA_TYPES]}
                  value={field.type}
                />
                <label>
                  <input
                    checked={field.nullable}
                    disabled={creating}
                    onChange={(event) => updateSchemaField(index, { nullable: event.currentTarget.checked })}
                    type="checkbox"
                  />
                  {i18n.t("dataConnection.streamNullable")}
                </label>
                <Button
                  aria-label={`${i18n.t("dataConnection.streamRemoveField")} ${index + 1}`}
                  disabled={creating || schema.length === 1}
                  icon="trash"
                  minimal
                  onClick={() => setSchema((current) => current.filter((_, fieldIndex) => fieldIndex !== index))}
                  small
                />
              </div>
            ))}
          </div>
          <small>{i18n.t("dataConnection.streamExplicitSchemaOnly")}</small>
          <Button
            disabled={!canCreate || creating}
            icon="add"
            intent="primary"
            loading={creating}
            onClick={() => void createStream()}
            text={i18n.t("dataConnection.streamCreate")}
          />
        </div>
      ) : null}
      {error ? <small className="dc-stream-runtime-error" role="alert">{error}</small> : null}
    </section>
  );
}

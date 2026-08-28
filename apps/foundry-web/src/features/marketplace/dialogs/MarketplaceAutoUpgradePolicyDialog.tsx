import { Button, Callout, HTMLSelect, InputGroup, Switch } from "@blueprintjs/core";
import { useState, type FormEvent } from "react";
import type {
  MarketplaceAutoUpgradePolicy,
  MarketplaceAutoUpgradePolicyRequest,
  MarketplaceMaintenanceDay
} from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import type { MessageKey } from "../../../i18n/core";

interface MarketplaceAutoUpgradePolicyDialogProps {
  busy: boolean;
  channels: string[];
  currentPolicy?: MarketplaceAutoUpgradePolicy;
  onClose(): void;
  onSubmit(request: MarketplaceAutoUpgradePolicyRequest): void;
}

const days: MarketplaceMaintenanceDay[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday"
];
const dayLabelKeys: Record<MarketplaceMaintenanceDay, MessageKey> = {
  monday: "marketplace.maintenanceDay.monday",
  tuesday: "marketplace.maintenanceDay.tuesday",
  wednesday: "marketplace.maintenanceDay.wednesday",
  thursday: "marketplace.maintenanceDay.thursday",
  friday: "marketplace.maintenanceDay.friday",
  saturday: "marketplace.maintenanceDay.saturday",
  sunday: "marketplace.maintenanceDay.sunday"
};

export function MarketplaceAutoUpgradePolicyDialog({
  busy,
  channels,
  currentPolicy,
  onClose,
  onSubmit
}: MarketplaceAutoUpgradePolicyDialogProps) {
  const i18n = useI18n();
  const currentScheduledWindow = currentPolicy?.maintenanceWindow.mode === "always_open"
    ? undefined
    : currentPolicy?.maintenanceWindow;
  const currentReleaseChannel = currentPolicy?.releaseChannel.toLowerCase();
  const [enabled, setEnabled] = useState(currentPolicy?.enabled ?? false);
  const [releaseChannel, setReleaseChannel] = useState(
    currentReleaseChannel && channels.includes(currentReleaseChannel)
      ? currentReleaseChannel
      : channels.includes("release") ? "release" : channels[0] ?? ""
  );
  const [maintenanceMode, setMaintenanceMode] = useState<"always_open" | "scheduled">(
    currentPolicy?.maintenanceWindow.mode === "always_open" ? "always_open" : "scheduled"
  );
  const [day, setDay] = useState<MarketplaceMaintenanceDay>(
    currentScheduledWindow?.day ?? "sunday"
  );
  const [startTime, setStartTime] = useState(
    currentScheduledWindow?.startTime ?? "02:00"
  );
  const [endTime, setEndTime] = useState(
    currentScheduledWindow?.endTime ?? "04:00"
  );
  const [timeZone, setTimeZone] = useState(
    currentScheduledWindow?.timeZone
    ?? Intl.DateTimeFormat().resolvedOptions().timeZone
    ?? "UTC"
  );
  const invalid = !releaseChannel || (
    maintenanceMode === "scheduled"
    && (!startTime || !endTime || !timeZone || startTime === endTime)
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (invalid) return;
    onSubmit({
      enabled,
      releaseChannel,
      maintenanceWindow: maintenanceMode === "always_open"
        ? { mode: "always_open" }
        : { mode: "scheduled", day, startTime, endTime, timeZone }
    });
  }

  return (
    <div className="marketplace-dialog-backdrop" role="presentation">
      <form
        aria-modal="true"
        className="marketplace-dialog"
        onSubmit={submit}
        role="dialog"
      >
        <div className="marketplace-dialog__heading">
          <div>
            <h2>{i18n.t("marketplace.autoUpgradeTitle")}</h2>
            <p>{i18n.t("marketplace.autoUpgradeDescription")}</p>
          </div>
          <Button icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className="marketplace-dialog__body marketplace-dialog__body--single">
          <Switch
            checked={enabled}
            label={i18n.t("marketplace.autoUpgradeEnabled")}
            onChange={(event) => setEnabled(event.currentTarget.checked)}
          />
          <label>
            <span>{i18n.t("marketplace.releaseChannel")}</span>
            <HTMLSelect
              fill
              onChange={(event) => setReleaseChannel(event.currentTarget.value)}
              value={releaseChannel}
            >
              {channels.map((channel) => (
                <option key={channel} value={channel}>{channel}</option>
              ))}
            </HTMLSelect>
          </label>
          <label>
            <span>{i18n.t("marketplace.maintenanceWindowMode")}</span>
            <HTMLSelect
              fill
              onChange={(event) => setMaintenanceMode(
                event.currentTarget.value as "always_open" | "scheduled"
              )}
              value={maintenanceMode}
            >
              <option value="always_open">{i18n.t("marketplace.maintenanceWindowAlwaysOpen")}</option>
              <option value="scheduled">{i18n.t("marketplace.maintenanceWindowScheduled")}</option>
            </HTMLSelect>
          </label>
          {maintenanceMode === "scheduled" ? <>
            <label>
              <span>{i18n.t("marketplace.maintenanceDay")}</span>
              <HTMLSelect
                fill
                onChange={(event) => setDay(event.currentTarget.value as MarketplaceMaintenanceDay)}
                value={day}
              >
                {days.map((value) => (
                  <option key={value} value={value}>
                    {i18n.t(dayLabelKeys[value])}
                  </option>
                ))}
              </HTMLSelect>
            </label>
            <div className="marketplace-dialog__field-grid">
              <label>
                <span>{i18n.t("marketplace.maintenanceStart")}</span>
                <InputGroup
                  onChange={(event) => setStartTime(event.currentTarget.value)}
                  type="time"
                  value={startTime}
                />
              </label>
              <label>
                <span>{i18n.t("marketplace.maintenanceEnd")}</span>
                <InputGroup
                  onChange={(event) => setEndTime(event.currentTarget.value)}
                  type="time"
                  value={endTime}
                />
              </label>
            </div>
            <label>
              <span>{i18n.t("marketplace.timeZone")}</span>
              <InputGroup
                onChange={(event) => setTimeZone(event.currentTarget.value)}
                value={timeZone}
              />
            </label>
          </> : null}
          <Callout icon="info-sign" intent={enabled ? "warning" : "primary"}>
            {enabled
              ? i18n.t("marketplace.autoUpgradeReviewEnabled")
              : i18n.t("marketplace.autoUpgradeReviewDisabled")}
          </Callout>
        </div>
        <div className="marketplace-dialog__footer">
          <Button onClick={onClose} text={i18n.t("common.cancel")} type="button" />
          <Button
            disabled={busy || invalid}
            intent="primary"
            loading={busy}
            text={i18n.t("marketplace.createReviewDraft")}
            type="submit"
          />
        </div>
      </form>
    </div>
  );
}

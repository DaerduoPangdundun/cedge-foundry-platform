import {
  Button,
  HTMLSelect,
  InputGroup
} from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../../i18n/context";
import type { MapSavedStyle } from "../../../model/resource/mapSavedStyles";

export type MapSavedStylesControlProps = {
  activeSavedStyleId?: string;
  onCreate: (name: string) => void;
  onSelect: (savedStyleId: string) => void;
  savedStyles: readonly MapSavedStyle[];
};

export function MapSavedStylesControl({
  activeSavedStyleId,
  onCreate,
  onSelect,
  savedStyles
}: MapSavedStylesControlProps) {
  const i18n = useI18n();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");

  function create() {
    if (!name.trim()) return;
    onCreate(name);
    setName("");
    setCreating(false);
  }

  return (
    <section className="map-application__saved-styles">
      <header>
        <span>{i18n.t("map.savedStyles")}</span>
        <Button
          icon="add"
          minimal
          onClick={() => setCreating(true)}
          small
          text={i18n.t("map.newStyle")}
        />
      </header>
      <HTMLSelect
        fill
        onChange={(event) => {
          if (event.currentTarget.value) onSelect(event.currentTarget.value);
        }}
        value={activeSavedStyleId ?? ""}
      >
        {!savedStyles.length ? (
          <option value="">{i18n.t("map.defaultStyling")}</option>
        ) : null}
        {savedStyles.map((savedStyle) => (
          <option key={savedStyle.id} value={savedStyle.id}>
            {savedStyle.name}
          </option>
        ))}
      </HTMLSelect>
      {creating ? (
        <div className="map-application__saved-style-create">
          <InputGroup
            autoFocus
            maxLength={120}
            onChange={(event) => setName(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") create();
              if (event.key === "Escape") {
                setName("");
                setCreating(false);
              }
            }}
            placeholder={i18n.t("map.styleName")}
            value={name}
          />
          <Button
            disabled={!name.trim()}
            intent="primary"
            onClick={create}
            small
            text={i18n.t("common.save")}
          />
          <Button
            minimal
            onClick={() => {
              setName("");
              setCreating(false);
            }}
            small
            text={i18n.t("common.cancel")}
          />
        </div>
      ) : null}
    </section>
  );
}

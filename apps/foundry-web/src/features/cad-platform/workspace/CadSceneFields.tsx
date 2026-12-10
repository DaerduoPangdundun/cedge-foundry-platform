import {InputGroup} from '@blueprintjs/core';
import {cadSceneLimits, type CadScenePosition} from '../viewport/cadViewportSceneSettings';

export function SceneNumber({label, displayLabel = label, value, limits, onChange, disabled}: {
  label: string; displayLabel?: string; value: number; limits: readonly [number, number];
  onChange: (value: number) => void; disabled?: boolean;
}) {
  const [min, max] = limits;
  const displayedValue = Number(value.toPrecision(7));
  return <label className="cad-scene-field">
    <span>{displayLabel}</span>
    <InputGroup key={value} small type="number" aria-label={label} defaultValue={String(displayedValue)} disabled={disabled}
      min={min} max={max} step="any"
      onBlur={event => {
        if (disabled) return;
        const field = event.currentTarget;
        const next = field.valueAsNumber;
        if (!Number.isFinite(next) || next < min || next > max) field.value = String(displayedValue);
        else if (next !== displayedValue) onChange(next);
      }}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'Escape') event.currentTarget.value = String(displayedValue);
          event.currentTarget.blur();
        }
      }}/>
  </label>;
}

export function ScenePosition({label, position, onChange, limits = cadSceneLimits.position, unit = 'm', disabled}: {
  label: string; position: CadScenePosition; onChange: (position: CadScenePosition) => void;
  limits?: readonly [number, number]; unit?: string; disabled?: boolean;
}) {
  return <div className="cad-scene-position">
    {(['X', 'Y', 'Z'] as const).map((axis, index) =>
      <SceneNumber key={axis} label={`${label} ${axis} (${unit})`} displayLabel={`${axis} (${unit})`}
        value={position[index]} limits={limits} disabled={disabled} onChange={value => {
          const next: [number, number, number] = [...position];
          next[index] = value;
          onChange(next);
        }}/>)}
  </div>;
}

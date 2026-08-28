import { Button, FormGroup, Menu, MenuDivider, MenuItem, Popover, Tag } from "@blueprintjs/core";
import { Fragment, type ReactNode } from "react";

export interface AuthorizationChoiceOption {
  id: string;
  label: string;
  description?: string;
  assignable?: boolean;
  category?: string;
  defaultSelected?: boolean;
}

export function AuthorizationChoiceField({
  className,
  disabled = false,
  helperText,
  label,
  options,
  placeholder,
  value,
  onChange
}: {
  className?: string;
  disabled?: boolean;
  helperText?: ReactNode;
  label: string;
  options: AuthorizationChoiceOption[];
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const selectedIds = authorizationChoiceValues(value);
  const selectedSet = new Set(selectedIds);
  const optionById = new Map(options.map((option) => [option.id, option]));
  const visibleOptions = authorizationChoiceVisibleOptions(options, selectedIds);

  function setSelected(next: string[]) {
    onChange(authorizationChoiceText(next));
  }

  function toggle(id: string) {
    const option = optionById.get(id);
    if (!authorizationChoiceOptionCanToggle(option, selectedSet.has(id))) return;
    setSelected(selectedSet.has(id)
      ? selectedIds.filter((item) => item !== id)
      : [...selectedIds, id]);
  }

  const buttonText = selectedIds.length
    ? selectedIds.length <= 2
      ? selectedIds.map((id) => optionById.get(id)?.label ?? id).join(", ")
      : `${label} (${selectedIds.length})`
    : placeholder;

  return (
    <FormGroup className={className} helperText={helperText} label={label}>
      <div className="control-panel-authorization-choice">
        <Popover
          content={(
            <Menu className="control-panel-authorization-choice-menu">
              {visibleOptions.length ? authorizationChoiceGroups(visibleOptions).map((group) => (
                <Fragment key={group.category || "uncategorized"}>
                  {group.category ? <MenuDivider title={group.category} /> : null}
                  {group.options.map((option) => (
                    <MenuItem
                      active={selectedSet.has(option.id)}
                      disabled={option.assignable === false && !selectedSet.has(option.id)}
                      icon={selectedSet.has(option.id) ? "tick" : "blank"}
                      key={option.id}
                      labelElement={option.label === option.id ? undefined : (
                        <Tag intent={option.assignable === false ? "warning" : "none"} minimal>{option.id}</Tag>
                      )}
                      shouldDismissPopover={false}
                      text={(
                        <span className="control-panel-authorization-choice-option">
                          <span>{option.label}</span>
                          {option.description ? <small>{option.description}</small> : null}
                        </span>
                      )}
                      onClick={() => toggle(option.id)}
                    />
                  ))}
                </Fragment>
              )) : (
                <MenuItem disabled icon="disable" text={placeholder} />
              )}
            </Menu>
          )}
          disabled={disabled}
          placement="bottom-start"
        >
          <Button
            alignText="left"
            disabled={disabled}
            fill
            rightIcon="caret-down"
            text={buttonText}
          />
        </Popover>
        {selectedIds.length ? (
          <div className="control-panel-authorization-choice-tags">
            {selectedIds.map((id) => (
              <Tag
                interactive={!disabled}
                key={id}
                minimal
                onRemove={disabled ? undefined : () => toggle(id)}
              >
                {optionById.get(id)?.label ?? id}
              </Tag>
            ))}
          </div>
        ) : null}
      </div>
    </FormGroup>
  );
}

export function authorizationChoiceValues(value: string): string[] {
  return Array.from(new Set(value
    .split(/[\n,]+/g)
    .map((item) => item.trim())
    .filter(Boolean)));
}

export function authorizationChoiceText(values: readonly string[]): string {
  return Array.from(new Set(values.map((item) => item.trim()).filter(Boolean))).join(", ");
}

export function authorizationChoiceOptionCanToggle(
  option: AuthorizationChoiceOption | undefined,
  selected: boolean
): boolean {
  return option?.assignable !== false || selected;
}

export function authorizationChoiceVisibleOptions(
  options: readonly AuthorizationChoiceOption[],
  selectedIds: readonly string[]
): AuthorizationChoiceOption[] {
  const selected = new Set(selectedIds);
  const optionById = new Map(options.map((option) => [option.id, option]));
  return [
    ...options.filter((option) => option.assignable !== false || selected.has(option.id)),
    ...selectedIds
      .filter((id) => !optionById.has(id))
      .map((id) => ({ id, label: id }))
  ];
}

export function authorizationChoiceGroups(options: readonly AuthorizationChoiceOption[]): Array<{
  category?: string;
  options: AuthorizationChoiceOption[];
}> {
  const groups = new Map<string, AuthorizationChoiceOption[]>();
  for (const option of options) {
    const category = option.category?.trim() ?? "";
    groups.set(category, [...(groups.get(category) ?? []), option]);
  }
  return Array.from(groups, ([category, groupedOptions]) => ({
    ...(category ? { category } : {}),
    options: groupedOptions
  }));
}

export function authorizationChoiceDefaultText(options: readonly AuthorizationChoiceOption[]): string {
  return authorizationChoiceText(options
    .filter((option) => option.defaultSelected && option.assignable !== false)
    .map((option) => option.id));
}

export function authorizationChoiceSummary(
  values: readonly string[],
  options: readonly AuthorizationChoiceOption[]
): string {
  const optionById = new Map(options.map((option) => [option.id, option]));
  return values.map((id) => optionById.get(id)?.label ?? id).join(", ");
}

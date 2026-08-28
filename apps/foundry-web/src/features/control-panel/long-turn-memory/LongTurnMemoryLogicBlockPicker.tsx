import { Button, Card, Icon, InputGroup, Intent, NonIdealState, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { MessageKey } from "../../../i18n/core";
import { useI18n } from "../../../i18n/context";
import {
  AGENT_MEMORY_LOGIC_BLOCK_CATEGORIES,
  AGENT_MEMORY_LOGIC_BLOCK_FILTERS,
  AGENT_MEMORY_LOGIC_BLOCK_OPTIONS,
  type LogicBlockCategory,
  type LogicBlockOption
} from "./longTurnMemoryLogicDemoModel";

export function LongTurnMemoryLogicBlockPicker({
  groupedLogicBlockOptions,
  insertLogicBlock,
  logicBlockCategory,
  logicBlockDetailOption,
  logicBlockPickerOpen,
  logicBlockSearch,
  setLogicBlockCategory,
  setLogicBlockPickerOpen,
  setLogicBlockPreviewOption,
  setLogicBlockSearch
}: {
  groupedLogicBlockOptions: Array<{ section: string; sectionKey?: MessageKey; options: LogicBlockOption[] }>;
  insertLogicBlock: (option: LogicBlockOption) => void;
  logicBlockCategory: LogicBlockCategory;
  logicBlockDetailOption: LogicBlockOption | null;
  logicBlockPickerOpen: boolean;
  logicBlockSearch: string;
  setLogicBlockCategory: Dispatch<SetStateAction<LogicBlockCategory>>;
  setLogicBlockPickerOpen: Dispatch<SetStateAction<boolean>>;
  setLogicBlockPreviewOption: Dispatch<SetStateAction<LogicBlockOption | null>>;
  setLogicBlockSearch: Dispatch<SetStateAction<string>>;
}) {
  const i18n = useI18n();

  return (
    <section className="aip-control-long-turn-logic-block-picker">
      <strong>{i18n.t("aipControl.longTurnMemory.addBlock")}</strong>
      <div>
        {AGENT_MEMORY_LOGIC_BLOCK_CATEGORIES.map((category) => (
          <Button
            key={category.id}
            icon={category.icon}
            active={logicBlockPickerOpen && (category.id === "all" || category.id === "ontology")}
            rightIcon={category.id === "control" || category.id === "ontology" ? "caret-down" : undefined}
            onClick={() => {
              setLogicBlockPickerOpen(true);
              setLogicBlockCategory(category.id === "ontology" ? "object" : "all");
              setLogicBlockPreviewOption(null);
              if (category.id === "all") {
                setLogicBlockSearch("ada 2");
              }
            }}
          >
            {i18n.t(category.labelKey)}
          </Button>
        ))}
        <Button icon="function" minimal onClick={() => {
          setLogicBlockPickerOpen(true);
          setLogicBlockCategory("function");
        }} />
        <Button icon="grid-view" minimal onClick={() => setLogicBlockPickerOpen((open) => !open)} />
        <Button icon="clipboard" minimal onClick={() => insertLogicBlock(AGENT_MEMORY_LOGIC_BLOCK_OPTIONS[1])} />
      </div>
      {logicBlockPickerOpen ? (
        <Card className="aip-control-long-turn-logic-block-menu">
          <header>
            <InputGroup
              leftIcon="search"
              value={logicBlockSearch}
              placeholder={i18n.t("aipControl.longTurnMemory.logicBlockSearchPlaceholder")}
              onChange={(event) => setLogicBlockSearch(event.currentTarget.value)}
            />
            <Tag minimal rightIcon="caret-down">{i18n.t("aipControl.longTurnMemory.logicBlockSearchScope")}</Tag>
            <Button minimal onClick={() => setLogicBlockSearch("")}>{i18n.t("aipControl.longTurnMemory.logicBlockClear")}</Button>
            <Button minimal icon="cross" aria-label={i18n.t("common.close")} onClick={() => setLogicBlockPickerOpen(false)} />
          </header>
          <div>
            <nav aria-label={i18n.t("aipControl.longTurnMemory.logicBlockCategories")}>
              {AGENT_MEMORY_LOGIC_BLOCK_FILTERS.map((filter) => (
                <Button
                  key={filter.id}
                  className={logicBlockCategory === filter.id ? "is-active" : undefined}
                  minimal
                  onClick={() => {
                    setLogicBlockCategory(filter.id);
                    setLogicBlockPreviewOption(null);
                  }}
                >
                  <Icon icon={filter.icon} />
                  <span>{i18n.t(filter.labelKey)}</span>
                  {filter.count ? <Tag minimal>{filter.count}</Tag> : null}
                </Button>
              ))}
            </nav>
            <section className="aip-control-long-turn-logic-block-browser">
              <div className="aip-control-long-turn-logic-block-results">
                {groupedLogicBlockOptions.length ? (
                  groupedLogicBlockOptions.map((group) => (
                    <div key={group.section} className="aip-control-long-turn-logic-block-group">
                      <header>
                        <span>{group.sectionKey ? i18n.t(group.sectionKey) : group.section}</span>
                        <Icon icon="caret-down" />
                      </header>
                      {group.section === "Action" && logicBlockSearch.trim() ? (
                        <Button className="aip-control-long-turn-logic-block-more" minimal onClick={() => setLogicBlockSearch("")}>
                          {i18n.t("aipControl.longTurnMemory.logicBlockShowMore")}
                        </Button>
                      ) : null}
                      {group.options.map((option) => (
                        <Button
                          key={option.id}
                          className={logicBlockDetailOption?.id === option.id ? "is-active" : undefined}
                          minimal
                          onClick={() => setLogicBlockPreviewOption(option)}
                          onDoubleClick={() => insertLogicBlock(option)}
                        >
                          <Icon icon={option.icon} />
                          <span>
                            <strong>{option.titleKey ? i18n.t(option.titleKey) : option.title}</strong>
                            <small>{option.sectionKey ? i18n.t(option.sectionKey) : option.section}</small>
                          </span>
                        </Button>
                      ))}
                    </div>
                  ))
                ) : (
                  <NonIdealState
                    icon="search"
                    title={i18n.t("aipControl.longTurnMemory.logicBlockNoResults")}
                    description={i18n.t("aipControl.longTurnMemory.logicBlockNoResultsHint")}
                  />
                )}
              </div>
              {logicBlockDetailOption ? (
                <aside className="aip-control-long-turn-logic-block-detail">
                  <header>
                    <Icon icon={logicBlockDetailOption.icon} />
                    <div>
                      <strong>{logicBlockDetailOption.titleKey ? i18n.t(logicBlockDetailOption.titleKey) : logicBlockDetailOption.title}</strong>
                      <span>{i18n.t("aipControl.longTurnMemory.logicBlockPublished")}</span>
                    </div>
                    <Tag minimal>1.133.0</Tag>
                    <Tag minimal>{i18n.t("aipControl.longTurnMemory.logicBlockLatest")}</Tag>
                  </header>
                  <section>
                    <span>{i18n.t("aipControl.longTurnMemory.logicBlockOntologyBindings")}</span>
                    <em>{i18n.t("aipControl.longTurnMemory.logicBlockNoOntologyBindings")}</em>
                  </section>
                  <section className="aip-control-long-turn-logic-block-detail-io">
                    <div>
                      <span>{i18n.t("aipControl.longTurnMemory.logicBlockInputs")}</span>
                      <Tag minimal icon="help">inputs</Tag>
                      <Tag minimal icon="help">params</Tag>
                    </div>
                    <div>
                      <span>{i18n.t("aipControl.longTurnMemory.logicBlockOutput")}</span>
                      <Tag minimal icon="help">FunctionsGenericEmbeddingsResponse</Tag>
                    </div>
                  </section>
                  <p>{i18n.t("aipControl.longTurnMemory.logicBlockNoDocumentation")}</p>
                  <Button intent={Intent.PRIMARY} onClick={() => insertLogicBlock(logicBlockDetailOption)}>
                    {i18n.t("aipControl.longTurnMemory.logicBlockSelect")}
                  </Button>
                </aside>
              ) : null}
            </section>
          </div>
        </Card>
      ) : null}
    </section>
  );
}

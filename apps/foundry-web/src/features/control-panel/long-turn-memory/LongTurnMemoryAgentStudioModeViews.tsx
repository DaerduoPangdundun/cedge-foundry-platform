import { Button, Card, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import { compactDateTimeLabel } from "../shared/utils";
import {
  type AgentStudioMode,
  type AgentTestRun
} from "./longTurnMemoryAgentDemoModel";
import {
  AGENT_MEMORY_LOGIC_EXAMPLES
} from "./longTurnMemoryLogicDemoModel";
import {
  type BlueprintIcon
} from "./longTurnMemoryDemoSharedModel";

export function LongTurnMemoryAgentStudioHomeView({
  draftAgentName,
  setAgentStudioMode,
  setDraftAgentName
}: {
  draftAgentName: string;
  setAgentStudioMode: Dispatch<SetStateAction<AgentStudioMode>>;
  setDraftAgentName: Dispatch<SetStateAction<string>>;
}) {
  const i18n = useI18n();

  return (
    <div className="aip-control-long-turn-agent-studio-home">
      <section>
        <h2>{i18n.t("aipControl.longTurnMemory.aipAgentStudioApp")}</h2>
        <p>{i18n.t("aipControl.longTurnMemory.aipAgentStudioDescription")}</p>
        <div className="aip-control-long-turn-agent-studio-tabs">
          {([
            ["recents", "aipControl.longTurnMemory.agentStudio.recents"],
            ["createdByMe", "aipControl.longTurnMemory.agentStudio.createdByMe"],
            ["favorites", "aipControl.longTurnMemory.agentStudio.favorites"],
            ["all", "aipControl.longTurnMemory.agentStudio.all"]
          ] as const).map(([tab, labelKey], index) => (
            <Button key={tab} className={index === 0 ? "is-active" : undefined} minimal>
              {i18n.t(labelKey)}
            </Button>
          ))}
        </div>
        <div className="aip-control-long-turn-agent-studio-table">
          {[
            ["Customer Support Expert", "Apr 9, 2026"],
            ["Sales Expert", "Mar 27, 2026"],
            [draftAgentName, compactDateTimeLabel(new Date().toISOString())]
          ].map(([name, updated]) => (
            <Button key={name} minimal onClick={() => {
              setDraftAgentName(name);
              setAgentStudioMode("builder");
            }}>
              <span><Icon icon="manual" /><strong>{name}</strong><em>/Ontologize Public-33fd9b/[Gena] AIP Agents</em></span>
              <span>Gena Coblentz</span>
              <span>{updated}</span>
            </Button>
          ))}
        </div>
      </section>
      <section>
        <header>
          <strong>{i18n.t("aipControl.longTurnMemory.exploreReferenceExamples")}</strong>
          <Button rightIcon="arrow-right" minimal>{i18n.t("aipControl.longTurnMemory.exploreMore")}</Button>
        </header>
        <div className="aip-control-long-turn-agent-studio-examples">
          {AGENT_MEMORY_LOGIC_EXAMPLES.slice(0, 3).map((example) => (
            <Card key={example.id}>
              <Icon icon="manual" />
              <strong>{i18n.t(example.titleKey)}</strong>
              <p>{i18n.t(example.descriptionKey)}</p>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}

export function LongTurnMemoryAgentStudioCreateView({
  createAipAgent,
  draftAgentDescription,
  draftAgentName,
  setAgentStudioMode,
  setDraftAgentDescription,
  setDraftAgentName
}: {
  createAipAgent: () => void;
  draftAgentDescription: string;
  draftAgentName: string;
  setAgentStudioMode: Dispatch<SetStateAction<AgentStudioMode>>;
  setDraftAgentDescription: Dispatch<SetStateAction<string>>;
  setDraftAgentName: Dispatch<SetStateAction<string>>;
}) {
  const i18n = useI18n();

  return (
    <div className="aip-control-long-turn-agent-studio-create">
      <aside>
        <Button icon="arrow-left" minimal onClick={() => setAgentStudioMode("home")}>{i18n.t("aipControl.longTurnMemory.backHome")}</Button>
        <div>
          <Icon icon="manual" size={42} />
          <strong>{draftAgentName}</strong>
          <span>{i18n.t("aipControl.longTurnMemory.noDescription")}</span>
          <Tag intent={Intent.SUCCESS} minimal>{i18n.t("aipControl.longTurnMemory.standardAgent")}</Tag>
        </div>
        <Button className="is-active" minimal><span>1</span>{i18n.t("aipControl.longTurnMemory.nameAndLocation")}</Button>
      </aside>
      <main>
        <h2>{i18n.t("aipControl.longTurnMemory.nameAndLocation")}</h2>
        <p>{i18n.t("aipControl.longTurnMemory.nameAndLocationHint")}</p>
        <Card>
          <Icon icon="manual" />
          <div>
            <InputGroup value={draftAgentName} onChange={(event) => setDraftAgentName(event.currentTarget.value)} />
            <InputGroup placeholder={i18n.t("aipControl.longTurnMemory.talkToMeAbout")} value={draftAgentDescription} onChange={(event) => setDraftAgentDescription(event.currentTarget.value)} />
            <Tag intent={Intent.SUCCESS} minimal>{i18n.t("aipControl.longTurnMemory.standardAgent")}</Tag>
          </div>
        </Card>
        <Card>
          <strong>{i18n.t("aipControl.longTurnMemory.saveLocation")}</strong>
          <span>{i18n.t("aipControl.longTurnMemory.chooseLocation")}</span>
          <Button icon="folder-close">[Gena] AIP Agents</Button>
        </Card>
        <Button intent={Intent.SUCCESS} disabled={!draftAgentName.trim()} onClick={createAipAgent}>
          {i18n.t("aipControl.longTurnMemory.createAipAgent")}
        </Button>
      </main>
    </div>
  );
}

export function LongTurnMemoryObjectExplorerView({
  setAgentStudioMode
}: {
  setAgentStudioMode: Dispatch<SetStateAction<AgentStudioMode>>;
}) {
  const i18n = useI18n();

  return (
    <div className="aip-control-long-turn-object-explorer aip-control-long-turn-object-explorer-home">
      <header>
        <div>
          <Icon icon="search-around" size={32} />
          <span>
            <strong>{i18n.t("aipControl.longTurnMemory.objectExplorer")}</strong>
            <small>{i18n.t("aipControl.longTurnMemory.newExploration")}</small>
          </span>
        </div>
        <HTMLSelect value="all" options={[{ label: i18n.t("aipControl.longTurnMemory.allOntologies"), value: "all" }]} />
      </header>
      <main>
        <section className="aip-control-long-turn-object-search">
          <h2>{i18n.t("aipControl.longTurnMemory.objectExplorerSearch")}</h2>
          <div>
            <Button icon="filter" rightIcon="caret-down">{i18n.t("aipControl.longTurnMemory.filterBy")}</Button>
            <InputGroup leftIcon="search" placeholder={i18n.t("aipControl.longTurnMemory.searchObjects")} />
            <Button icon="arrow-right" intent={Intent.PRIMARY} />
          </div>
        </section>
        <section className="aip-control-long-turn-object-shortcuts">
          <strong>{i18n.t("aipControl.longTurnMemory.shortcuts")}</strong>
          {[
            ["agent-memory", i18n.t("aipControl.longTurnMemory.agentMemoryObjectTypeName"), i18n.t("aipControl.longTurnMemory.objectCountShort", { count: 1 }), "diagram-tree"],
            ["sale", "Sale", "108 objects", "dollar"],
            ["ice-cream-booking", "Ice Cream Booking", "14 objects", "calendar"],
            ["ice-cream-truck", "Ice Cream Truck", "7 objects", "cube"]
          ].map(([id, title, meta, icon]) => (
            <Button key={id} minimal onClick={() => id === "agent-memory" ? setAgentStudioMode("object") : undefined}>
              <Icon icon={icon as BlueprintIcon} />
              <span>
                <strong>{title}</strong>
                <small>{i18n.t("aipControl.longTurnMemory.objectType")} / {meta}</small>
              </span>
            </Button>
          ))}
        </section>
        <section className="aip-control-long-turn-object-catalog">
          <header>
            <strong>{i18n.t("aipControl.longTurnMemory.objectTypeCatalog")}</strong>
            <InputGroup leftIcon="filter" placeholder={i18n.t("aipControl.longTurnMemory.filterObjectType")} />
            <Tag minimal>354 of 354</Tag>
          </header>
          <table>
            <thead>
              <tr>
                <th>{i18n.t("aipControl.longTurnMemory.objectTypeName")}</th>
                <th>{i18n.t("aipControl.longTurnMemory.status")}</th>
                <th>{i18n.t("aipControl.longTurnMemory.objectCount")}</th>
                <th>{i18n.t("aipControl.longTurnMemory.usage")}</th>
              </tr>
            </thead>
            <tbody>
              {[
                [i18n.t("aipControl.longTurnMemory.agentMemoryObjectTypeName"), "1", i18n.t("aipControl.longTurnMemory.userCountShort", { count: 1 })],
                ["[Gena] Customer", "500", "12 users"],
                ["[test] chunk", "578", "12 users"],
                ["[Reference] Consumable", "20", "3 users"]
              ].map(([name, count, usage]) => (
                <tr key={name} onClick={() => name === i18n.t("aipControl.longTurnMemory.agentMemoryObjectTypeName") ? setAgentStudioMode("object") : undefined}>
                  <td><Icon icon="diagram-tree" /> {name}</td>
                  <td><Tag minimal icon="lab-test" /></td>
                  <td>{count}</td>
                  <td>{usage}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>
    </div>
  );
}

export function LongTurnMemoryAgentMemoryObjectView({
  agentTestRun
}: {
  agentTestRun: AgentTestRun | null;
}) {
  const i18n = useI18n();

  return (
    <div className="aip-control-long-turn-object-explorer">
      <header>
        <div>
          <Icon icon="diagram-tree" size={32} />
          <span>
            <strong>{agentTestRun?.memoryTitle ?? i18n.t("aipControl.longTurnMemory.agentTestFruitMemoryTitle")}</strong>
            <small>{i18n.t("aipControl.longTurnMemory.agentMemoryObjectTypeName")}</small>
          </span>
        </div>
        <div>
          <Button icon="chevron-left" minimal disabled />
          <Tag minimal>1 of 1</Tag>
          <Button icon="chevron-right" minimal disabled />
          <Button icon="refresh" minimal />
          <Button icon="search" minimal />
          <Button icon="clean" rightIcon="caret-down" minimal>{i18n.t("aipControl.longTurnMemory.actionsMenu")}</Button>
        </div>
      </header>
      <main>
        <section className="aip-control-long-turn-object-properties">
          <header>
            <Icon icon="properties" />
            <strong>{i18n.t("aipControl.longTurnMemory.properties")}</strong>
          </header>
          <dl>
            <dt>{i18n.t("aipControl.longTurnMemory.memoryId")}</dt>
            <dd>{`agent-memory-${agentTestRun?.completedAt.slice(0, 10) ?? "draft"}-01`}</dd>
            <dt>{i18n.t("aipControl.longTurnMemory.memoryText")}</dt>
            <dd>{agentTestRun?.memoryText ?? i18n.t("aipControl.longTurnMemory.agentTestFruitMemoryText")}</dd>
            <dt>{i18n.t("aipControl.longTurnMemory.memoryTitle")}</dt>
            <dd>{agentTestRun?.memoryTitle ?? i18n.t("aipControl.longTurnMemory.agentTestFruitMemoryTitle")}</dd>
            <dt>{i18n.t("aipControl.longTurnMemory.createdAt")}</dt>
            <dd>{agentTestRun ? compactDateTimeLabel(agentTestRun.completedAt) : compactDateTimeLabel(new Date().toISOString())}</dd>
            <dt>{i18n.t("aipControl.longTurnMemory.embedding")}</dt>
            <dd><Button small>{i18n.t("aipControl.longTurnMemory.loadValue")}</Button></dd>
          </dl>
        </section>
        <section className="aip-control-long-turn-object-linked">
          <header>
            <Icon icon="exchange" />
            <strong>{i18n.t("aipControl.longTurnMemory.linkedObjects")}</strong>
          </header>
          <NonIdealState icon="cube" title={i18n.t("aipControl.longTurnMemory.noLinkedObjects")} />
        </section>
      </main>
    </div>
  );
}

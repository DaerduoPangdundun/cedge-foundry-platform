import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import { AnchorButton, Button, Divider, Icon, Menu, MenuItem, Popover, Tag } from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { localizedText } from "../../../shared/localized-text";
import type { DeveloperApplicationOperations } from "../developerConsoleClient";
import { copyToClipboard } from "../DeveloperConsoleModel";

export type DeveloperApplicationDocumentationLanguage = "TypeScript" | "Python" | "Java" | "cURL";

export function DeveloperApplicationOntologyDocumentation({ application, operations }: {
  application: DeveloperApplicationRecord;
  operations: DeveloperApplicationOperations;
}) {
  const i18n = useI18n();
  const readyVersion = operations.versions
    .filter((version) => version.status === "ready")
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
  const objectTypes = readyVersion?.resourceManifest.objectTypes ?? [];
  const interfaceTypes = readyVersion?.resourceManifest.interfaceTypes ?? [];
  const actionTypes = readyVersion?.resourceManifest.actionTypes ?? [];
  const logicFunctions = readyVersion?.resourceManifest.logicFunctions ?? [];
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [selectedInterfaceId, setSelectedInterfaceId] = useState<string | null>(null);
  const [selectedActionId, setSelectedActionId] = useState<string | null>(null);
  const [selectedFunctionId, setSelectedFunctionId] = useState<string | null>(null);
  const [language, setLanguage] = useState<DeveloperApplicationDocumentationLanguage>("TypeScript");
  const contentRef = useRef<HTMLElement | null>(null);
  const selectedObject = objectTypes.find((objectType) => objectType.id === selectedObjectId) ?? null;
  const selectedInterface = interfaceTypes.find((interfaceType) => interfaceType.id === selectedInterfaceId) ?? null;
  const selectedAction = actionTypes.find((actionType) => actionType.id === selectedActionId) ?? null;
  const selectedFunction = logicFunctions.find((definition) => definition.id === selectedFunctionId) ?? null;
  const objectLabel = selectedObject ? osdkDocumentationLabel(localizedText(selectedObject.label, i18n.locale) ?? selectedObject.id) : "";
  const interfaceLabel = selectedInterface ? osdkDocumentationLabel(localizedText(selectedInterface.label, i18n.locale) ?? selectedInterface.id) : "";
  const apiName = selectedObject?.id.replace(/^[^.]*\./, "") ?? "Object";
  const linkedObject = objectTypes.find((objectType) => /supplier/i.test(objectType.id))
    ?? objectTypes.find((objectType) => objectType.id !== selectedObjectId);
  const linkedLabel = linkedObject ? osdkDocumentationLabel(localizedText(linkedObject.label, i18n.locale) ?? linkedObject.id) : "Supplier";
  const objectSections = selectedObject ? osdkObjectDocumentationSections(objectLabel, linkedLabel) : [];

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [selectedObjectId]);

  const scrollToSection = (sectionId: string) => {
    const content = contentRef.current;
    const section = contentRef.current?.querySelector<HTMLElement>(`[data-doc-section="${sectionId}"]`);
    if (!content || !section) return;
    const nextTop = section.getBoundingClientRect().top - content.getBoundingClientRect().top + content.scrollTop;
    content.scrollTo({ top: Math.max(0, nextTop - 20), behavior: "smooth" });
  };

  return (
    <section className="developer-console-api-docs" aria-label={i18n.t("developerConsole.detail.ontologySdkDocumentation")}>
      <aside className="developer-console-api-docs__sidebar">
        <h2>API Documentation</h2>
        <strong>GUIDES</strong>
        <Button active={!selectedObject && !selectedInterface && !selectedAction && !selectedFunction} alignText="left" minimal onClick={() => { setSelectedObjectId(null); setSelectedInterfaceId(null); setSelectedActionId(null); setSelectedFunctionId(null); }} text="Load data" />
        <Button alignText="left" minimal text="Upload attachments" />
        <Button alignText="left" minimal text="Upload media" />
        <AnchorButton alignText="left" href="#migrating" minimal rightIcon="share" text="Migrating to TypeScript SDK 2.0" />
        <AnchorButton alignText="left" href="#marketplace" minimal rightIcon="share" text="Marketplace deployment" />
        <AnchorButton alignText="left" href="#bootstrap" minimal rightIcon="share" text="Add an OSDK to a bootstrapped repository" />
        <Divider />
        <strong>ADVANCED</strong>
        <Button alignText="left" minimal text="Generate the SDK" />
        <Divider />
        <strong>OBJECT TYPES</strong>
        {objectTypes.map((objectType) => {
          const label = osdkDocumentationLabel(localizedText(objectType.label, i18n.locale) ?? objectType.id);
          const active = selectedObjectId === objectType.id;
          return (
            <div className="developer-console-api-docs__object-entry" key={objectType.id}>
              <Button
                active={active}
                alignText="left"
                fill
                icon="folder-shared-open"
                minimal
                onClick={() => { setSelectedObjectId(objectType.id); setSelectedInterfaceId(null); setSelectedActionId(null); setSelectedFunctionId(null); }}
                text={`[OSDK] ${label}`}
              />
              {active ? (
                <div className="developer-console-api-docs__object-sections">
                  {objectSections.map((section) => (
                    <Button alignText="left" key={section.id} minimal onClick={() => scrollToSection(section.id)} text={section.label} />
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
        <Divider />
        <strong>ACTION TYPES</strong>
        {actionTypes.length ? actionTypes.map((actionType) => (
          <Button active={selectedActionId === actionType.id} alignText="left" icon="endorsed" key={actionType.id} minimal onClick={() => { setSelectedActionId(actionType.id); setSelectedObjectId(null); setSelectedInterfaceId(null); setSelectedFunctionId(null); }} text={actionType.title || actionType.id} />
        )) : <span>No Action types</span>}
        <strong>INTERFACES</strong>
        {interfaceTypes.length ? interfaceTypes.map((interfaceType) => (
          <Button active={selectedInterfaceId === interfaceType.id} alignText="left" icon="layout-auto" key={interfaceType.id} minimal onClick={() => { setSelectedInterfaceId(interfaceType.id); setSelectedObjectId(null); setSelectedActionId(null); setSelectedFunctionId(null); }} text={localizedText(interfaceType.label, i18n.locale) ?? interfaceType.id} />
        )) : <span>No interfaces</span>}
        <strong>FUNCTIONS</strong>
        {logicFunctions.length ? logicFunctions.map((definition) => (
          <Button active={selectedFunctionId === definition.id} alignText="left" icon="function" key={definition.id} minimal onClick={() => { setSelectedFunctionId(definition.id); setSelectedObjectId(null); setSelectedInterfaceId(null); setSelectedActionId(null); }} text={localizedText(definition.title, i18n.locale) ?? definition.id} />
        )) : <span>No functions</span>}
      </aside>
      <main className="developer-console-api-docs__content" ref={contentRef}>
        <header>
          <div>
            {selectedObject ? <Icon icon="folder-shared-open" size={26} /> : selectedInterface ? <Icon icon="layout-auto" size={26} /> : selectedAction ? <Icon icon="endorsed" size={26} /> : selectedFunction ? <Icon icon="function" size={26} /> : null}
            <h1>{selectedObject ? `[OSDK] ${objectLabel}` : selectedInterface ? `[OSDK] ${interfaceLabel}` : selectedAction ? selectedAction.title : selectedFunction ? localizedText(selectedFunction.title, i18n.locale) ?? selectedFunction.id : "Loading data"}</h1>
            {selectedObject ? <span>View in <strong>Ontologize Public Ontology</strong> <Icon icon="share" /></span> : null}
          </div>
          <div className="developer-console-api-docs__selectors">
            <Popover content={<Menu>{(["TypeScript", "Python", "Java", "cURL"] as const).map((item) => <MenuItem active={language === item} key={item} onClick={() => setLanguage(item)} text={item} />)}</Menu>} placement="bottom-end">
              <Button icon="code" minimal rightIcon="caret-down" text={language} />
            </Popover>
            <Tag minimal>{readyVersion?.semver ?? "—"}</Tag>
          </div>
        </header>
        {selectedObject ? (
          <DeveloperApplicationObjectTypeDocumentation
            apiName={apiName}
            application={application}
            linkedLabel={linkedLabel}
            language={language}
            objectLabel={objectLabel}
            objectType={selectedObject}
          />
        ) : selectedInterface ? <DeveloperApplicationInterfaceDocumentation application={application} interfaceType={selectedInterface} language={language} />
          : selectedAction ? <DeveloperApplicationActionDocumentation action={selectedAction} application={application} language={language} />
          : selectedFunction ? <DeveloperApplicationFunctionDocumentation application={application} definition={selectedFunction} language={language} />
            : <DeveloperApplicationLoadingDataDocumentation application={application} language={language} objectTypes={objectTypes} />}
      </main>
    </section>
  );
}

function DeveloperApplicationInterfaceDocumentation({ application, interfaceType, language }: {
  application: DeveloperApplicationRecord;
  interfaceType: DeveloperApplicationOperations["versions"][number]["resourceManifest"]["interfaceTypes"][number];
  language: DeveloperApplicationDocumentationLanguage;
}) {
  const properties = interfaceType.propertyRequirements ?? [];
  const accessor = interfaceType.id.replace(/[^A-Za-z0-9]+(.)/g, (_, character: string) => character.toUpperCase()).replace(/^[^A-Za-z_]/, "resource_");
  const code = language === "TypeScript"
    ? `const page = await client.interfaces.${accessor}.query({ pageSize: 30 });`
    : language === "Python"
      ? `page = client.interfaces.${accessor}.query(page_size=30)`
      : language === "Java"
        ? `var pages = client.queryInterface(${JSON.stringify(interfaceType.id)}, "{\\\"pageSize\\\":30}");`
        : `curl --request POST \\\n  --url "$FOUNDRY_URL/api/objects/query?projectId=${application.projectId}&scope=project" \\\n  --header "Authorization: Bearer $TOKEN"`;
  return (
    <article className="developer-console-api-docs__article">
      <p>{localizedText(interfaceType.description, "en-US") ?? `Governed Ontology interface ${interfaceType.id}.`}</p>
      <section><h2>Implemented by</h2><div>{interfaceType.implementedBy.map((id) => <Tag key={id}>{id}</Tag>)}</div></section>
      <section><h2>Properties</h2>{properties.length ? <dl>{properties.map((property) => <div key={property.propertyId}><dt><code>{property.apiName ?? property.propertyId}</code></dt><dd>{property.type}{property.required ? " · required" : ""}</dd></div>)}</dl> : <p>No required properties.</p>}</section>
      <section><h2>Query interface</h2><DeveloperApplicationReferenceCodeBlock code={code} endpoint="/api/objects/query" method="POST" /></section>
    </article>
  );
}

export function osdkDocumentationLabel(label: string): string {
  return label.replace(/^\[OSDK\]\s*/i, "");
}

export function osdkObjectDocumentationSections(objectLabel: string, linkedLabel = "Supplier") {
  return [
    { id: "load-single", label: `Load single [OSDK] ${objectLabel}` },
    { id: "load-pages", label: `Load pages of [OSDK] ${objectLabel}s` },
    { id: "load-all", label: `Load all [OSDK] ${objectLabel}s` },
    { id: "load-ordered", label: "Load ordered results" },
    { id: "load-linked", label: `Load linked [OSDK] ${linkedLabel}` },
    { id: "filtering", label: "Filtering" },
    { id: "search-filters", label: "Types of search filters" },
    { id: "aggregations", label: "Aggregations" },
    { id: "aggregation-types", label: "Types of aggregations" },
    { id: "group-by-types", label: "Types of group bys" },
    { id: "object-set-operations", label: "Object set operations" },
    { id: "operation-types", label: "Types of operations" },
    { id: "derived-properties", label: "Derived Properties" },
    { id: "link-aggregations", label: "Types of link aggregations" },
    { id: "metadata", label: `Load [OSDK] ${objectLabel} metadata` },
    { id: "subscribe", label: "Subscribe to object sets" }
  ];
}

function DeveloperApplicationLoadingDataDocumentation({ application, language, objectTypes }: {
  application: DeveloperApplicationRecord;
  language: DeveloperApplicationDocumentationLanguage;
  objectTypes: NonNullable<DeveloperApplicationOperations["versions"][number]["resourceManifest"]>["objectTypes"];
}) {
  const objectType = objectTypes.find((candidate) => /delivery/i.test(candidate.id)) ?? objectTypes[0];
  const apiName = objectType?.id.replace(/^[^.]*\./, "") ?? "OsdkDeliveryLog";
  const endpoint = `/v2/ontologies/${application.projectId}/objects/${apiName}`;
  return (
    <div className="developer-console-api-docs__article">
      <p>Load data from your Ontology through Foundry REST APIs or by using the auto-generated bindings in your application-specific SDK. You can load individual objects directly by their primary key, or load filtered and ordered lists of objects.</p>
      <Divider />
      <h2>Loading individual objects</h2>
      <p>If you already have the primary key value for a given object, you can load that data using the API specific to the object type&apos;s API name. This returns the specific object if one exists, including all of its property values.</p>
      <p>When using an SDK the returned object instance comes pre-prepared with methods for performing link traversal from the specific object to its related data.</p>
      <DeveloperApplicationDocsCodeBlock application={application} endpoint={`${endpoint}/{primaryKey}`} language={language} objectName={apiName} variant="one" />
      <Divider />
      <h2>Loading lists of objects</h2>
      <h3>Loading pages</h3>
      <p>The best way to load large sets of data is through paging. Specify the page size to request and pass a page token from a previous request to load additional pages.</p>
      <p>This method returns a maximum of 10,000 objects; requests beyond this limit return an <code>ObjectsExceededLimit</code> error.</p>
      <DeveloperApplicationDocsCodeBlock application={application} endpoint={endpoint} language={language} objectName={apiName} variant="page" />
    </div>
  );
}

function DeveloperApplicationObjectTypeDocumentation({ apiName, application, language, linkedLabel, objectLabel, objectType }: {
  apiName: string;
  application: DeveloperApplicationRecord;
  language: DeveloperApplicationDocumentationLanguage;
  linkedLabel: string;
  objectLabel: string;
  objectType: DeveloperApplicationOperations["versions"][number]["resourceManifest"]["objectTypes"][number];
}) {
  const i18n = useI18n();
  const endpoint = `/v2/ontologies/${application.projectId}/objects/${apiName}`;
  return (
    <div className="developer-console-api-docs__article developer-console-api-docs__article--object">
      <h3>Description</h3>
      <p><em>{localizedText(objectType.description, i18n.locale) || "No description"}</em></p>
      <h3>Properties</h3>
      <div className="developer-console-api-docs__properties" role="table" aria-label={`${objectLabel} properties`}>
        <div role="row"><strong>Property</strong><strong>API Name</strong><strong>Type</strong><strong>Description</strong></div>
        {objectType.properties.map((property) => (
          <div key={property.id} role="row">
            <span>{localizedText(property.label, i18n.locale) ?? property.id}</span>
            <code>{property.id}</code>
            <span>{property.type}</span>
            <em>{localizedText(property.description, i18n.locale) || "No description"}</em>
          </div>
        ))}
      </div>
      <Divider />
      <section data-doc-section="load-single"><h2>Load single [OSDK] {objectLabel}</h2><h3>Parameters</h3><p><strong>primaryKey</strong> <code>string</code></p><p>The primary key of the [OSDK] {objectLabel} you want to fetch.</p><DeveloperApplicationDocsCodeBlock application={application} endpoint={`${endpoint}/{primaryKey}`} language={language} objectName={apiName} variant="one" /></section>
      <Divider />
      <section data-doc-section="load-pages"><h2>Load pages of [OSDK] {objectLabel}s</h2><p>Load a list of objects of a requested page size, after a given page token if present.</p><h3>Parameters</h3><p><strong>pageSize</strong> <code>integer</code> (optional)</p><p><strong>pageToken</strong> <code>string</code> (optional)</p><DeveloperApplicationDocsCodeBlock application={application} endpoint={endpoint} language={language} objectName={apiName} variant="page" /></section>
      <Divider />
      <section data-doc-section="load-all"><h2>Load all [OSDK] {objectLabel}s</h2><p>Loads all objects. Depending on the language, results can be a list with all rows or an iterator to loop through all rows.</p><DeveloperApplicationDocsCodeBlock application={application} endpoint="/v2/ontologies/objectSets/loadObjects" language={language} objectName={apiName} variant="all" /></section>
      <Divider />
      <section data-doc-section="load-ordered"><h2>Load ordered results</h2><p>Load an ordered list by specifying a sort direction for specific properties. Multiple <code>orderBy</code> calls can be chained together.</p><h3>Parameters</h3><p><strong>field</strong> <code>string</code></p><p><strong>direction</strong> <code>asc</code> | <code>desc</code></p><DeveloperApplicationDocsCodeBlock application={application} endpoint={endpoint} language={language} objectName={apiName} variant="ordered" /></section>
      <Divider />
      <section data-doc-section="load-linked"><h2>Load linked [OSDK] {linkedLabel}</h2><p>Load linked [OSDK] {linkedLabel} from an instance of [OSDK] {objectLabel}.</p><p><strong>primaryKey</strong> <code>string</code></p><p><strong>pageSize</strong> <code>integer</code> (optional)</p><p><strong>pageToken</strong> <code>string</code> (optional)</p><DeveloperApplicationDocsCodeBlock application={application} endpoint={`${endpoint}/{primaryKey}/links/${linkedLabel}`} language={language} objectName={apiName} variant="linked" /></section>
      <Divider />
      <section data-doc-section="filtering"><h2>Filtering</h2><p>The types of filtering you can perform depend on the properties on a given object type. Filters can be combined together via Boolean expressions to construct more complex filters.</p><h3>Parameters</h3><p><strong>where</strong> <code>SearchQuery</code> (optional)</p><p><strong>orderBy</strong> <code>OrderByQuery</code> (optional)</p><DeveloperApplicationDocsCodeBlock application={application} endpoint={`${endpoint}/search`} language={language} objectName={apiName} variant="filter" /></section>
    </div>
  );
}

function DeveloperApplicationActionDocumentation({ action, application, language }: {
  action: DeveloperApplicationOperations["versions"][number]["resourceManifest"]["actionTypes"][number];
  application: DeveloperApplicationRecord;
  language: DeveloperApplicationDocumentationLanguage;
}) {
  const endpoint = `/v2/ontologies/${application.projectId}/actions/${action.id}/apply`;
  const parameters = action.parameters.map((parameter) => parameter.id);
  const code = developerApplicationOperationSnippet(language, "action", action.id, endpoint, parameters);
  return (
    <div className="developer-console-api-docs__article">
      <p>{action.description || "No description"}</p>
      <h2>Apply action</h2>
      <p><Tag minimal>{action.operation}</Tag> <Tag minimal>{action.riskLevel}</Tag></p>
      <h3>Parameters</h3>
      {action.parameters.length ? <ul>{action.parameters.map((parameter) => <li key={parameter.id}><code>{parameter.id}</code> · {parameter.type}{parameter.required ? " · required" : ""}</li>)}</ul> : <p>No parameters</p>}
      <DeveloperApplicationReferenceCodeBlock code={code} endpoint={endpoint} method="POST" />
    </div>
  );
}

function DeveloperApplicationFunctionDocumentation({ application, definition, language }: {
  application: DeveloperApplicationRecord;
  definition: DeveloperApplicationOperations["versions"][number]["resourceManifest"]["logicFunctions"][number];
  language: DeveloperApplicationDocumentationLanguage;
}) {
  const i18n = useI18n();
  const apiName = definition.apiName || definition.id;
  const endpoint = `/v2/functions/${apiName}/execute`;
  const code = developerApplicationOperationSnippet(language, "function", apiName, endpoint, definition.inputs.map((input) => input.id));
  return (
    <div className="developer-console-api-docs__article">
      <p>{localizedText(definition.description, i18n.locale) || "No description"}</p>
      <h2>Execute function</h2>
      <p><Tag minimal>{definition.status}</Tag> <Tag minimal>{definition.version}</Tag></p>
      <h3>Inputs</h3>
      {definition.inputs.length ? <ul>{definition.inputs.map((input) => <li key={input.id}><code>{input.id}</code> · {input.type}{input.required ? " · required" : ""}</li>)}</ul> : <p>No inputs</p>}
      <h3>Outputs</h3>
      {definition.outputs.length ? <ul>{definition.outputs.map((output) => <li key={output.id}><code>{output.id}</code> · {output.type}</li>)}</ul> : <p>No outputs</p>}
      <DeveloperApplicationReferenceCodeBlock code={code} endpoint={endpoint} method="POST" />
    </div>
  );
}

function DeveloperApplicationDocsCodeBlock({ application, endpoint, language, objectName, variant }: {
  application: DeveloperApplicationRecord;
  endpoint: string;
  language: DeveloperApplicationDocumentationLanguage;
  objectName: string;
  variant: "one" | "page" | "all" | "ordered" | "linked" | "filter";
}) {
  const method = variant === "all" || variant === "filter" ? "POST" : "GET";
  const code = developerApplicationDocumentationSnippet(application.slug, language, objectName, endpoint, variant);
  return <DeveloperApplicationReferenceCodeBlock code={code} endpoint={endpoint} method={method} />;
}

function DeveloperApplicationReferenceCodeBlock({ code, endpoint, method }: { code: string; endpoint: string; method: "GET" | "POST" }) {
  return (
    <div className="developer-console-api-docs__code">
      <header><strong>{method}</strong><code>{endpoint}</code><Button icon="clipboard" minimal aria-label="Copy code" onClick={() => void copyToClipboard(code)} /></header>
      <pre><code>{code}</code></pre>
    </div>
  );
}

export function developerApplicationDocumentationSnippet(
  applicationSlug: string,
  language: DeveloperApplicationDocumentationLanguage,
  objectName: string,
  endpoint: string,
  variant: "one" | "page" | "all" | "ordered" | "linked" | "filter"
): string {
  const typescript = {
    one: `const object = await client(${objectName}).fetchOne("Id");`,
    page: `const page = await client(${objectName}).fetchPage({ $pageSize: 30 });`,
    all: `for await (const object of client(${objectName}).asyncIter()) {\n  objects.push(object);\n}`,
    ordered: `const page = await client(${objectName}).fetchPage({\n  $orderBy: { status: "asc" },\n  $pageSize: 30\n});`,
    linked: `return client(${objectName}).pivotTo("linkedObject").fetchPage();`,
    filter: `const page = await client(${objectName})\n  .where({ status: { isNull: true } })\n  .fetchPage({ $pageSize: 30 });`
  } as const;
  if (language === "TypeScript") return `import { ${objectName} } from "@${applicationSlug}/sdk";\nimport { client } from "./client";\n\n${typescript[variant]}`;
  if (language === "Python") {
    const operation = variant === "one"
      ? `result = client.ontology.objects.${objectName}.get(primary_key="Id")`
      : `result = client.ontology.objects.${objectName}.page(page_size=30)`;
    return `from ${applicationSlug.replace(/-/g, "_")}_sdk import ${objectName}\nfrom client import client\n\n${operation}\nprint(result)`;
  }
  if (language === "Java") {
    const body = JSON.stringify({ objectTypeId: objectName, pageSize: variant === "page" ? 30 : undefined }).replaceAll('"', '\\"');
    return `var result = client.queryObjects("${objectName}", "${body}");\nSystem.out.println(result);`;
  }
  const method = variant === "all" || variant === "filter" ? "POST" : "GET";
  return `curl --request ${method} \\\n  --url "$FOUNDRY_URL${endpoint}" \\\n  --header "Authorization: Bearer $TOKEN" \\\n  --header "Content-Type: application/json"`;
}

export function developerApplicationOperationSnippet(
  language: DeveloperApplicationDocumentationLanguage,
  kind: "action" | "function",
  apiName: string,
  endpoint: string,
  parameters: string[]
): string {
  const payload = parameters.length ? Object.fromEntries(parameters.map((parameter) => [parameter, `<${parameter}>`])) : {};
  if (language === "TypeScript") return `const result = await client.${kind === "action" ? "actions" : "functions"}.${apiName}(${JSON.stringify(payload, null, 2)});`;
  if (language === "Python") return `result = client.${kind === "action" ? "actions" : "functions"}.${apiName}(**${JSON.stringify(payload, null, 2)})`;
  if (language === "Java") return `var result = client.${kind === "action" ? "runAction" : "runFunction"}("${apiName}", ${JSON.stringify(JSON.stringify({ parameters: payload }))});`;
  return `curl --request POST \\\n  --url "$FOUNDRY_URL${endpoint}" \\\n  --header "Authorization: Bearer $TOKEN" \\\n  --header "Content-Type: application/json" \\\n  --data '${JSON.stringify({ parameters: payload })}'`;
}

export function withRequiredOntologySdkOperations(selection: DeveloperApplicationRecord["resourceSelection"]): DeveloperApplicationRecord["resourceSelection"] {
  const operations = new Set(selection.platformOperations);
  if (selection.objectTypeIds.length || selection.interfaceTypeIds.length) {
    operations.add("objects.query");
    operations.add("objects.read");
  }
  if (selection.linkTypeIds.length) operations.add("objects.traverse");
  if (selection.actionTypeIds.length) {
    operations.add("actions.validate");
    operations.add("actions.propose");
  }
  if (selection.logicFunctionIds.length) operations.add("logic.run");
  if (operations.size === selection.platformOperations.length) return selection;
  return { ...selection, platformOperations: [...operations] };
}

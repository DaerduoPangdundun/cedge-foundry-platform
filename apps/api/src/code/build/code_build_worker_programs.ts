export const NODE_WORKER_PROGRAM = String.raw`
const vm = require("node:vm");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const readline = require("node:readline");
const inputLines = readline.createInterface({ input: process.stdin });
const webhookPending = new Map();
const sourceHttpPending = new Map();
const modelPending = new Map();
const objectAggregatePending = new Map();
const queryPending = new Map();
let started = false;
inputLines.on("line", async raw => {
  if (started) {
    try {
      const event = JSON.parse(raw);
      if (event.type === "webhookResult" && webhookPending.has(event.id)) {
        webhookPending.get(event.id)(event.result);
        webhookPending.delete(event.id);
      } else if (event.type === "sourceHttpResult" && sourceHttpPending.has(event.id)) {
        const pending = sourceHttpPending.get(event.id);
        sourceHttpPending.delete(event.id);
        if (event.error) pending.reject(new Error(event.error));
        else pending.resolve(event.result);
      } else if (event.type === "modelResult" && modelPending.has(event.id)) {
        const pending = modelPending.get(event.id);
        modelPending.delete(event.id);
        if (event.error) pending.reject(new Error(event.error));
        else pending.resolve(event.result);
      } else if (event.type === "objectAggregateResult" && objectAggregatePending.has(event.id)) {
        const pending = objectAggregatePending.get(event.id);
        objectAggregatePending.delete(event.id);
        if (event.error) pending.reject(new Error(event.error));
        else pending.resolve(event.result);
      } else if (event.type === "queryResult" && queryPending.has(event.id)) {
        const pending = queryPending.get(event.id);
        queryPending.delete(event.id);
        if (event.error) pending.reject(new Error(event.error));
        else pending.resolve(event.result);
      }
    } catch {}
    return;
  }
  started = true;
  let streaming = false;
  const consoleLogs = [];
  const captureConsole = (level, values) => consoleLogs.push({
    level,
    message: values.map(value => typeof value === "string" ? value : JSON.stringify(value)).join(" "),
    timestamp: new Date().toISOString()
  });
  try {
    const payload = JSON.parse(raw);
    streaming = payload.streaming === true;
    const module = { exports: {} };
    class UserFacingError extends Error {
      constructor(message) {
        if (typeof message !== "string" || !message.trim()) throw new Error("UserFacingError message cannot be empty");
        super(message.trim());
        this.name = "UserFacingError";
        this.userFacing = true;
      }
    }
    const passthroughDecorator = () => (_target, _propertyKey, descriptor) => descriptor;
    const binaryResources = new Map((payload.binaryResources || []).map(item => [item.id, item]));
    const binaryUploads = [];
    const binaryResource = (id, kind) => {
      const resource = binaryResources.get(id);
      if (!resource || resource.kind !== kind) throw new Error("Binary Function resource is unavailable.");
      return resource;
    };
    class Attachment {
      constructor(reference) { this.reference = reference; }
      toJSON() { return { kind: "attachment", id: this.reference.id }; }
      async readAsync() {
        const resource = binaryResource(this.reference.id, "attachment");
        return new Blob([Buffer.from(resource.dataBase64, "base64")], { type: resource.contentType });
      }
    }
    class Media {
      constructor(reference) { this.reference = reference; }
      toJSON() { return { kind: "media", id: this.reference.id }; }
      async fetchContents() {
        const resource = binaryResource(this.reference.id, "media");
        return new Response(Buffer.from(resource.dataBase64, "base64"), {
          status: 200,
          headers: { "content-type": resource.contentType }
        });
      }
      async fetchMetadata() {
        const resource = binaryResource(this.reference.id, "media");
        return {
          path: resource.fileName,
          sizeBytes: Buffer.byteLength(resource.dataBase64, "base64"),
          mediaType: resource.contentType,
          ...(resource.metadata || {})
        };
      }
      getMediaReference() { return Object.freeze({ id: this.reference.id }); }
    }
    const stageBinary = async (kind, fileName, data) => {
      if (typeof fileName !== "string" || !fileName.trim()) throw new Error("Binary upload file name is required.");
      const blob = data instanceof Blob ? data : new Blob([data]);
      const id = randomUUID();
      const upload = {
        id,
        kind,
        fileName: fileName.trim(),
        contentType: blob.type || "application/octet-stream",
        dataBase64: Buffer.from(await blob.arrayBuffer()).toString("base64")
      };
      binaryUploads.push(upload);
      binaryResources.set(id, upload);
      return kind === "attachment"
        ? new Attachment({ id, kind })
        : new Media({ id, kind });
    };
    const Attachments = Object.freeze({
      uploadFile: (fileName, blob) => stageBinary("attachment", fileName, blob)
    });
    const functionsApi = Object.freeze({
      Edits: passthroughDecorator,
      ChatCompletion: passthroughDecorator,
      ExternalSystems: passthroughDecorator,
      Function: passthroughDecorator,
      OntologyEditFunction: passthroughDecorator,
      Query: passthroughDecorator,
      Attachment,
      Attachments,
      FunctionsResult: Object.freeze({
        ok: value => ({ type: "ok", value }),
        err: (name, value) => ({ type: "err", error: { name, value } })
      }),
      Timestamp: Object.freeze({ now: () => new Date().toISOString() }),
      UserFacingError,
      isOk: result => Boolean(result) && result.type === "ok",
      isErr: result => Boolean(result) && result.type === "err"
    });
    const languageModelContracts = Object.freeze({
      ChatCompletion: passthroughDecorator
    });
    const languageModelApi = Object.freeze({});
    const functionsUtils = Object.freeze({
      Uuid: Object.freeze({ random: () => randomUUID() })
    });
    let webhookSequence = 0;
    const webhookCall = (webhookId, input) => {
      if (!payload.webhookBroker) {
        return Promise.resolve({
          type: "err",
          error: { name: "WebhookExecutionFailedToStart", message: "Governed webhook broker is unavailable." }
        });
      }
      const id = ++webhookSequence;
      process.stdout.write(JSON.stringify({ type: "webhook", id, webhookId, input }) + "\n");
      return new Promise(resolve => webhookPending.set(id, resolve));
    };
    const sourceHttpCall = (sourceId, url, init = {}) => {
      if (!payload.sourceHttpBroker) {
        return Promise.reject(new Error("Governed source HTTP broker is unavailable."));
      }
      const id = ++webhookSequence;
      process.stdout.write(JSON.stringify({
        type: "sourceHttp",
        id,
        sourceId,
        request: {
          url: String(url),
          method: init.method,
          headers: init.headers,
          body: init.body
        }
      }) + "\n");
      return new Promise((resolve, reject) => sourceHttpPending.set(id, { resolve, reject }));
    };
    const responseFrom = result => Object.freeze({
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      statusText: result.statusText || "",
      headers: Object.freeze({
        get: name => result.headers?.[String(name).toLowerCase()] ?? null,
        entries: () => Object.entries(result.headers || {})[Symbol.iterator]()
      }),
      text: async () => result.text ?? (typeof result.body === "string" ? result.body : JSON.stringify(result.body ?? "")),
      json: async () => result.body
    });
    const boundFetch = source => async (url, init = {}) =>
      responseFrom(await sourceHttpCall(source.sourceId, url, init));
    const externalSystemsSources = Object.freeze(Object.fromEntries(
      (payload.sourceImports?.sources || []).map(source => [
        source.apiName,
        Object.freeze({
          webhooks: Object.freeze(Object.fromEntries((source.webhooks || []).map(webhook => [
            webhook.apiName,
            Object.freeze({ call: input => webhookCall(webhook.id, input) })
          ]))),
          getHttpsConnection: () => Object.freeze({ url: source.endpoint }),
          getSecret: name => {
            if (!(source.secretNames || []).includes(name)) throw new Error("Unknown source secret: " + name);
            throw new Error("Source secret resolution is unavailable in this Function runtime.");
          },
          fetch: boundFetch(source)
        })
      ])
    ));
    const functionsSources = Object.freeze({
      getSource: async key => {
        const alias = (payload.aliases?.sources || []).find(item => item.key === key);
        if (!alias) throw new Error("Unknown source alias: " + key);
        const source = (payload.sourceImports?.sources || []).find(item => item.rid === alias.rid);
        if (!source) throw new Error("Source alias is not imported: " + key);
        return Object.freeze({
          sourceId: source.sourceId,
          rid: source.rid,
          url: source.endpoint,
          secrets: Object.freeze({}),
          sessionCredentials: undefined
        });
      },
      getHttpsConnection: source => Object.freeze({ url: source.url }),
      getFetch: async source => boundFetch(source),
      getHttpAgent: async _source => {
        throw new Error("Third-party HTTP agents are unavailable; use getFetch(source).");
      }
    });
    const modelCall = (modelId, operation, request) => {
      if (!payload.modelBroker) {
        return Promise.reject(new Error("Governed language-model broker is unavailable."));
      }
      const id = ++webhookSequence;
      process.stdout.write(JSON.stringify({
        type: "model",
        id,
        modelId,
        operation,
        modelRequest: request
      }) + "\n");
      return new Promise((resolve, reject) => modelPending.set(id, { resolve, reject }));
    };
    const objectAggregateCall = (objectTypeId, aggregation) => {
      if (!payload.objectAggregateBroker) {
        return Promise.reject(new Error("Governed Object aggregation broker is unavailable."));
      }
      const id = ++webhookSequence;
      process.stdout.write(JSON.stringify({
        type: "objectAggregate",
        id,
        objectTypeId,
        aggregation
      }) + "\n");
      return new Promise((resolve, reject) => objectAggregatePending.set(id, { resolve, reject }));
    };
    const queryCall = (queryRid, queryVersion, input) => {
      if (!payload.queryBroker) {
        return Promise.reject(new Error("Governed query broker is unavailable."));
      }
      const id = ++webhookSequence;
      process.stdout.write(JSON.stringify({
        type: "query",
        id,
        queryRid,
        queryVersion,
        input
      }) + "\n");
      return new Promise((resolve, reject) => queryPending.set(id, { resolve, reject }));
    };
    globalThis.__foundryObjectAggregate = objectAggregateCall;
    globalThis.__foundryQueryCall = queryCall;
    class OpenAI {
      constructor(_options = {}) {
        this.chat = {
          completions: {
            create: request => modelCall(request.model, "chat.completions.create", request)
          }
        };
        this.embeddings = {
          create: request => modelCall(request.model, "embeddings.create", request)
        };
      }
    }
    OpenAI.default = OpenAI;
    OpenAI.OpenAI = OpenAI;
    const osdkLanguageModels = Object.freeze({
      getFoundryToken: async _client => "broker-managed",
      getOpenAiBaseUrl: _client => "foundry://language-model-broker",
      createFetch: _client => async () => {
        throw new Error("Use the generated OpenAI client with the governed language-model broker.");
      }
    });
    const currentModel = modelId => Object.freeze({
      async createChatCompletion(request) {
        try {
          const response = await modelCall(modelId, "chat.completions.create", request);
          return {
            type: "ok",
            value: { completion: response.choices?.[0]?.message?.content }
          };
        } catch (error) {
          return { type: "err", error: { name: "LanguageModelExecutionFailed", message: error.message } };
        }
      },
      async createChatVisionCompletion(request) {
        return this.createChatCompletion(request);
      },
      async createEmbeddings(request) {
        try {
          const response = await modelCall(modelId, "embeddings.create", { model: modelId, input: request.inputs });
          return {
            type: "ok",
            value: { embeddings: (response.data || []).map(item => item.embedding) }
          };
        } catch (error) {
          return { type: "err", error: { name: "LanguageModelExecutionFailed", message: error.message } };
        }
      }
    });
    const legacyModel = modelId => Object.freeze({
      createChatCompletion: request => modelCall(modelId, "chat.completions.create", request),
      createChatVisionCompletion: request => modelCall(modelId, "chat.completions.create", request),
      async createEmbeddings(request) {
        const response = await modelCall(modelId, "embeddings.create", { model: modelId, input: request.inputs });
        return { embeddings: (response.data || []).map(item => item.embedding) };
      }
    });
    const modelAliases = payload.aliases?.models || [];
    const languageModelServiceModels = Object.freeze(Object.fromEntries(
      modelAliases.filter(item => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(item.key))
        .map(item => [item.key, currentModel(item.rid)])
    ));
    const legacyLanguageModels = Object.freeze(Object.fromEntries(
      modelAliases.filter(item => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(item.key))
        .map(item => [item.key, legacyModel(item.rid)])
    ));
    const ontologyModule = { exports: {} };
    if (typeof payload.ontologyApiSource === "string" && payload.ontologyApiSource) {
      const ontologyContext = vm.createContext({
        module: ontologyModule,
        exports: ontologyModule.exports,
        Object, Array, String, JSON, Proxy, Error, structuredClone,
        __foundryObjectAggregate: objectAggregateCall,
        __foundryQueryCall: queryCall
      }, { codeGeneration: { strings: false, wasm: false } });
      new vm.Script(payload.ontologyApiSource, { filename: "@foundry/ontology-api" })
        .runInContext(ontologyContext, { timeout: payload.timeoutMs });
    }
    const ontologyApi = Object.freeze(ontologyModule.exports);
    const aliasManifest = payload.aliases || { custom: [], models: [], sources: [] };
    const findAlias = (kind, key) => {
      if (typeof key !== "string" || !key) throw new Error("Alias key is required");
      const value = aliasManifest[kind].find(item => item.key === key);
      if (!value) throw new Error("Unknown " + kind.slice(0, -1) + " alias: " + key);
      return value;
    };
    const osdkFunctions = Object.freeze({
      Aliases: Object.freeze({
        custom: key => findAlias("custom", key).value,
        model: key => Object.freeze({ rid: findAlias("models", key).rid }),
        source: key => Object.freeze({ rid: findAlias("sources", key).rid })
      }),
      Attachment,
      uploadMedia: async (_client, input) => {
        if (!input || typeof input !== "object") throw new Error("Media upload input is required.");
        return stageBinary("media", input.fileName, input.data);
      },
      createEditBatch: _client => {
        const edits = [];
        const identity = (value, label) => {
          if (typeof value === "string" && value.trim()) return value.trim();
          if (value && typeof value === "object") {
            for (const key of ["$apiName", "apiName", "objectTypeId", "$objectType"]) {
              if (typeof value[key] === "string" && value[key].trim()) return value[key].trim();
            }
          }
          throw new Error(label + " identity is required");
        };
        const objectReference = value => {
          if (!value || typeof value !== "object") throw new Error("Ontology object reference is required");
          const objectTypeId = identity(value, "Object type");
          const objectId = [value.$primaryKey, value.objectId, value.id].find(candidate =>
            typeof candidate === "string" && candidate.trim()
          );
          if (!objectId) throw new Error("Ontology object primary key is required");
          return { objectTypeId, objectId: objectId.trim() };
        };
        const append = edit => edits.push({ id: "edit-" + (edits.length + 1), ...edit });
        return Object.freeze({
          create(type, properties) {
            const objectTypeId = identity(type, "Object type");
            const objectId = properties && [properties.$primaryKey, properties.objectId, properties.id].find(value =>
              typeof value === "string" && value.trim()
            );
            if (!objectId) throw new Error("Created Ontology object requires a primary key property");
            append({ kind:"create_object", objectTypeId, objectId:objectId.trim(), properties:{...properties} });
          },
          update(object, properties) {
            append({ kind:"update_object", ...objectReference(object), properties:{...properties} });
          },
          delete(object) {
            append({ kind:"delete_object", ...objectReference(object) });
          },
          createLink(linkType, source, target) {
            append({ kind:"create_link", linkTypeId:identity(linkType, "Link type"), source:objectReference(source), target:objectReference(target) });
          },
          deleteLink(linkType, source, target) {
            append({ kind:"delete_link", linkTypeId:identity(linkType, "Link type"), source:objectReference(source), target:objectReference(target) });
          },
          getEdits() { return edits.map(edit => structuredClone(edit)); }
        });
      }
    });
    const createStagedClient = () => {
      const edits = [];
      const state = new Map();
      const definitions = new Map((payload.ontologyImports?.objectTypes || []).map(item => [item.apiName, item]));
      const typeName = value => {
        if (typeof value === "string" && value) return value;
        if (value && typeof value === "object") {
          for (const key of ["$apiName", "apiName", "objectTypeId", "$objectType"]) {
            if (typeof value[key] === "string" && value[key]) return value[key];
          }
        }
        throw new Error("Staged write object type is required");
      };
      const reference = value => {
        if (!value || typeof value !== "object") throw new Error("Staged write object reference is required");
        const objectTypeId = typeName(value);
        const objectId = [value.$primaryKey, value.objectId, value.id].find(candidate =>
          typeof candidate === "string" || typeof candidate === "number"
        );
        if (objectId === undefined) throw new Error("Staged write primary key is required");
        return { objectTypeId, objectId: String(objectId) };
      };
      const key = ref => ref.objectTypeId + "\0" + ref.objectId;
      const append = (kind, values) => {
        const edit = { id: "edit-" + (edits.length + 1), kind, ...values };
        edits.push(edit);
        return edit;
      };
      const client = type => {
        const objectTypeId = typeName(type);
        return Object.freeze({
          async get(primaryKey) {
            const value = state.get(key({ objectTypeId, objectId: String(primaryKey) }));
            return value === undefined ? undefined : structuredClone(value);
          },
          async all() {
            return [...state.values()].filter(value => value.$apiName === objectTypeId).map(value => structuredClone(value));
          }
        });
      };
      Object.assign(client, {
        async create(type, properties) {
          const objectTypeId = typeName(type);
          const definition = definitions.get(objectTypeId);
          const primaryKey = definition?.primaryKey;
          const objectId = primaryKey ? properties?.[primaryKey] : properties?.$primaryKey ?? properties?.objectId ?? properties?.id;
          if (objectId === undefined) throw new Error("Staged create requires the imported primary key");
          const ref = { objectTypeId, objectId: String(objectId) };
          const value = { $apiName: objectTypeId, $primaryKey: String(objectId), ...properties };
          state.set(key(ref), value);
          append("create_object", { ...ref, properties: { ...properties } });
          return structuredClone(value);
        },
        async update(object, properties) {
          const ref = reference(object);
          const current = state.get(key(ref)) || { $apiName: ref.objectTypeId, $primaryKey: ref.objectId, ...object };
          state.set(key(ref), { ...current, ...properties });
          append("update_object", { ...ref, properties: { ...properties } });
          return structuredClone(state.get(key(ref)));
        },
        async delete(object) {
          const ref = reference(object);
          state.delete(key(ref));
          append("delete_object", ref);
        },
        async link(source, linkTypeId, target) {
          append("create_link", { linkTypeId, source: reference(source), target: reference(target) });
        },
        async unlink(source, linkTypeId, target) {
          append("delete_link", { linkTypeId, source: reference(source), target: reference(target) });
        },
        getEdits() { return edits.map(value => structuredClone(value)); }
      });
      return client;
    };
    const restrictedPackageRequire = specifier => {
      if (specifier === "@foundry/functions-api") return functionsApi;
      if (specifier === "@foundry/functions-utils") return functionsUtils;
      if (specifier === "@palantir/languagemodelservice/contracts") return languageModelContracts;
      if (specifier === "@palantir/languagemodelservice/api") return languageModelApi;
      if (specifier === "@foundry/external-systems/sources") return externalSystemsSources;
      if (specifier === "@palantir/functions-sources") return functionsSources;
      if (specifier === "openai") return OpenAI;
      if (specifier === "@osdk/language-models") return osdkLanguageModels;
      if (specifier === "@foundry/languagemodelservice/models") return languageModelServiceModels;
      if (specifier === "@foundry/models-api/language-models") return legacyLanguageModels;
      if (specifier === "@foundry/ontology-api") return ontologyApi;
      if (specifier === "@osdk/functions") return osdkFunctions;
      if (specifier === "@osdk/functions/experimental") return Object.freeze({ WriteableClient: class WriteableClient {} });
      throw new Error("Module is not available in the isolated child runtime.");
    };
    const moduleSources = payload.moduleSources || { [payload.entrypoint]: payload.source };
    const moduleCache = new Map();
    const normalizeModulePath = value => {
      const output = [];
      for (const part of String(value).replaceAll("\\\\", "/").split("/")) {
        if (!part || part === ".") continue;
        if (part === "..") output.pop();
        else output.push(part);
      }
      return output.join("/");
    };
    const resolveRelativeModule = (parent, specifier) => {
      const base = parent.includes("/") ? parent.slice(0, parent.lastIndexOf("/") + 1) : "";
      const candidate = normalizeModulePath(base + specifier);
      return [candidate, candidate + ".js", candidate + "/index.js"].find(path => typeof moduleSources[path] === "string");
    };
    let context;
    const loadModule = filename => {
      const normalized = normalizeModulePath(filename);
      if (moduleCache.has(normalized)) return moduleCache.get(normalized);
      const source = moduleSources[normalized];
      if (typeof source !== "string") throw new Error("Relative module is not present in the verified Function artifact.");
      const loaded = { exports: {} };
      moduleCache.set(normalized, loaded);
      const localRequire = specifier => {
        if (String(specifier).startsWith(".")) {
          const resolved = resolveRelativeModule(normalized, String(specifier));
          if (!resolved) throw new Error("Relative module is not present in the verified Function artifact.");
          return loadModule(resolved).exports;
        }
        return restrictedPackageRequire(specifier);
      };
      const wrapper = new vm.Script(
        "(function(module,exports,require){" + source + "\n})",
        { filename: normalized }
      ).runInContext(context, { timeout: payload.timeoutMs });
      wrapper(loaded, loaded.exports, localRequire);
      return loaded;
    };
    context = vm.createContext({
      console: Object.freeze({
        log: (...values) => captureConsole("log", values),
        error: (...values) => captureConsole("error", values),
        warn: (...values) => captureConsole("warn", values)
      }),
      JSON, Object, Array, String, Number, Boolean, Math, Date, Promise, Blob, structuredClone
    }, { codeGeneration: { strings: false, wasm: false } });
    const exported = loadModule(payload.entrypoint).exports;
    let fn;
    if (payload.functionName && payload.functionName !== "default" && payload.functionName.includes(".")) {
      const [className, methodName] = payload.functionName.split(".", 2);
      const Type = exported[className];
      if (typeof Type !== "function") throw new Error("Configured Function class export was not found.");
      const instance = new Type();
      fn = instance[methodName];
      if (typeof fn === "function") fn = fn.bind(instance);
    } else if (payload.functionName && payload.functionName !== "default") {
      fn = exported[payload.functionName];
      if (typeof fn !== "function" && exported.default && exported.default.name === payload.functionName) fn = exported.default;
    } else {
      fn = typeof exported === "function" ? exported : exported.main || exported.default;
    }
    if (typeof fn !== "function") throw new Error("Configured Function export was not found.");
    const hydrateBinary = value => {
      if (Array.isArray(value)) return value.map(hydrateBinary);
      if (!value || typeof value !== "object") return value;
      if (value.kind === "attachment" && typeof value.id === "string") return new Attachment(value);
      if (value.kind === "media" && typeof value.id === "string") return new Media(value);
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, hydrateBinary(item)]));
    };
    const hydratedInput = hydrateBinary(payload.input);
    const functionInput = typeof ontologyApi.$wrapInput === "function"
      ? ontologyApi.$wrapInput(hydratedInput)
      : hydratedInput;
    const hydratedArguments = Array.isArray(payload.arguments)
      ? payload.arguments.map(value => {
          const hydrated = hydrateBinary(value);
          return typeof ontologyApi.$wrapInput === "function"
            ? ontologyApi.$wrapInput(hydrated)
            : hydrated;
        })
      : undefined;
    const stagedClient = payload.stagedWrite ? createStagedClient() : undefined;
    const invocationArguments = Array.isArray(hydratedArguments)
      ? (stagedClient ? [stagedClient, ...hydratedArguments] : hydratedArguments)
      : stagedClient
        ? [stagedClient, functionInput]
        : [functionInput];
    context.__foundryInvoke = fn;
    context.__foundryInvocationArguments = invocationArguments;
    let output;
    try {
      output = new vm.Script(
        "__foundryInvoke(...__foundryInvocationArguments)",
        { filename: payload.entrypoint + "#invoke" }
      ).runInContext(context, { timeout: payload.cpuTimeoutMs || payload.timeoutMs });
    } finally {
      delete context.__foundryInvoke;
      delete context.__foundryInvocationArguments;
    }
    if (payload.streaming) {
      if (!output || typeof output[Symbol.asyncIterator] !== "function") {
        throw new Error("Streaming TypeScript v2 Function must return an AsyncIterable.");
      }
      let index = 0;
      for await (const value of output) {
        if (!process.stdout.write(JSON.stringify({ type: "chunk", index, value }) + "\n")) {
          await once(process.stdout, "drain");
        }
        index += 1;
      }
      process.stdout.write(JSON.stringify({ type: "result", ok: true }) + "\n");
    } else {
      output = await output;
      if (payload.ontologyEdit) {
        if (output !== undefined) throw new Error("TypeScript v1 Ontology edit Functions must return void.");
        output = {
          version: "1",
          edits: typeof ontologyApi.$getEdits === "function" ? ontologyApi.$getEdits() : []
        };
      }
      process.stdout.write(JSON.stringify({
        ok: true,
        output,
        logs: consoleLogs,
        ...(stagedClient ? { stagedEdits: stagedClient.getEdits() } : {}),
        ...(binaryUploads.length ? { binaryUploads } : {})
      }) + (
        payload.webhookBroker
        || payload.sourceHttpBroker
        || payload.modelBroker
        || payload.objectAggregateBroker
        || payload.queryBroker
        ? "\n"
        : ""
      ));
    }
  } catch (error) {
    const failure = { ok: false, error: error instanceof Error ? error.message : String(error), logs: consoleLogs };
    process.stdout.write(streaming
      ? JSON.stringify({ type: "result", ...failure }) + "\n"
      : JSON.stringify(failure) + (started ? "\n" : ""));
  }
});`;

export const PYTHON_WORKER_PROGRAM = [
  "import asyncio,inspect,json,sys",
  "payload=json.load(sys.stdin)",
  "scope={'__builtins__':{'len':len,'range':range,'str':str,'int':int,'float':float,'bool':bool,'dict':dict,'list':list,'min':min,'max':max,'sum':sum}}",
  "try:",
  "  exec(compile(payload['source'],payload['entrypoint'],'exec'),scope,scope)",
  "  fn=scope.get(payload.get('functionName') or 'main')",
  "  if not callable(fn): raise RuntimeError('Configured Function export was not found.')",
  "  output=fn(*payload['arguments']) if isinstance(payload.get('arguments'),list) else fn(payload.get('input'))",
  "  if payload.get('streaming'):",
  "    if inspect.isasyncgen(output):",
  "      async def consume():",
  "        index=0",
  "        async for value in output:",
  "          print(json.dumps({'type':'chunk','index':index,'value':value},separators=(',',':')),flush=True)",
  "          index+=1",
  "      asyncio.run(consume())",
  "    elif inspect.isgenerator(output):",
  "      for index,value in enumerate(output):",
  "        print(json.dumps({'type':'chunk','index':index,'value':value},separators=(',',':')),flush=True)",
  "    else: raise RuntimeError('Streaming Python Function must yield an Iterable.')",
  "    print(json.dumps({'type':'result','ok':True},separators=(',',':')),flush=True)",
  "  else: json.dump({'ok':True,'output':output},sys.stdout)",
  "except Exception as exc:",
  "  failure={'ok':False,'error':str(exc)}",
  "  print(json.dumps(dict({'type':'result'},**failure),separators=(',',':')),flush=True) if payload.get('streaming') else json.dump(failure,sys.stdout)"
].join("\n");

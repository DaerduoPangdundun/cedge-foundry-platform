import { createHash } from "node:crypto";
import type { OsdkResourceManifest } from "#shared/developer-applications";

export interface GeneratedJavaOsdkFile {
  path: string;
  content: Buffer;
}

export interface GeneratedJavaOsdkPackage {
  artifact: Buffer;
  artifactSha256: string;
  fileName: string;
  files: GeneratedJavaOsdkFile[];
  manifestSha256: string;
  packageName: string;
  packageVersion: string;
}

export function generateJavaOsdkPackage(manifest: OsdkResourceManifest): GeneratedJavaOsdkPackage {
  const artifactId = javaArtifactId(manifest.packageName);
  const className = javaClassName(artifactId);
  const packageName = `com.foundry.generated.${javaIdentifier(artifactId).toLowerCase()}`;
  const files = [
    textFile("pom.xml", pom(manifest.packageVersion, artifactId)),
    textFile("src/main/resources/foundry-osdk-manifest.json", `${canonicalJson(manifest)}\n`),
    textFile("src/main/resources/foundry-osdk-resources.json", `${canonicalJson({ applicationId: manifest.applicationId, projectId: manifest.projectId,
      manifestSha256: sha256(canonicalJson(manifest)), operationBindings: manifest.selection.operationBindings ?? [], objectTypes: manifest.objectTypes,
      interfaceTypes: manifest.interfaceTypes, links: manifest.links, actionTypes: manifest.actionTypes, logicFunctions: manifest.logicFunctions })}\n`),
    textFile(`src/main/java/${packageName.replaceAll(".", "/")}/${className}.java`, javaClient(manifest, packageName, className)),
    textFile("README.md", readme(manifest, packageName, className))
  ].sort((left, right) => left.path.localeCompare(right.path));
  const artifact = createStoredZip(files);
  return {
    artifact,
    artifactSha256: sha256(artifact),
    fileName: `${artifactId}-${manifest.packageVersion}-java.zip`,
    files,
    manifestSha256: sha256(canonicalJson(manifest)),
    packageName: `com.foundry.generated:${artifactId}`,
    packageVersion: manifest.packageVersion
  };
}

function pom(version: string, artifactId: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<project xmlns="http://maven.apache.org/POM/4.0.0">\n` +
    `  <modelVersion>4.0.0</modelVersion>\n  <groupId>com.foundry.generated</groupId>\n  <artifactId>${artifactId}</artifactId>\n` +
    `  <version>${version}</version>\n  <properties><maven.compiler.release>17</maven.compiler.release><project.build.sourceEncoding>UTF-8</project.build.sourceEncoding></properties>\n</project>\n`;
}

function javaClient(manifest: OsdkResourceManifest, packageName: string, className: string): string {
  return `package ${packageName};

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Generated from immutable manifest ${sha256(canonicalJson(manifest))}. */
public final class ${className} {
  public static final String APPLICATION_ID = ${javaString(manifest.applicationId)};
  public static final String PROJECT_ID = ${javaString(manifest.projectId)};
  public static final String SDK_VERSION = ${javaString(manifest.packageVersion)};
  public static final Set<String> OBJECT_TYPES = Set.of(${javaValues(manifest.objectTypes.map((item) => item.id))});
  private static final Set<String> AUTHORIZED_OBJECT_TYPES = Set.of(${javaValues([...new Set([...manifest.objectTypes.map((item) => item.id), ...manifest.interfaceTypes.flatMap((item) => item.implementedBy)])])});
  public static final Set<String> INTERFACE_TYPES = Set.of(${javaValues(manifest.interfaceTypes.map((item) => item.id))});
  public static final Set<String> ACTION_TYPES = Set.of(${javaValues(manifest.actionTypes.map((item) => item.id))});
  public static final Set<String> FUNCTIONS = Set.of(${javaValues(manifest.logicFunctions.map((item) => item.id))});
  public static final Map<String, List<String>> INTERFACE_IMPLEMENTATIONS = Map.ofEntries(${manifest.interfaceTypes.map((item) => `Map.entry(${javaString(item.id)}, List.of(${javaValues(item.implementedBy)}))`).join(", ")});

  private final HttpClient http = HttpClient.newHttpClient();
  private final String baseUrl;
  private final String accessToken;
  private final String applicationToken;
  public final List<BusinessOperation> operations;

  public ${className}(String baseUrl, String accessToken, String applicationToken) {
    URI uri = URI.create(baseUrl);
    if (!("http".equals(uri.getScheme()) || "https".equals(uri.getScheme())) || uri.getHost() == null) throw new IllegalArgumentException("baseUrl must be an absolute HTTP(S) URL");
    this.baseUrl = baseUrl.replaceAll("/+$", "");
    this.accessToken = accessToken;
    this.applicationToken = applicationToken;
    this.operations = List.of(${(manifest.selection.operationBindings ?? []).map((binding) => `new BusinessOperation(${javaJsonValue(binding)})`).join(", ")});
  }

  /** Public response is the ToolRunResponse JSON document, matching the other Java APIs. */
  public final class BusinessOperation {
    private final Map<String, Object> binding;
    private BusinessOperation(Map<String, Object> binding) { this.binding = binding; }
    public Map<String, Object> binding() { return binding; }
    public String readResult(String resultId) throws IOException, InterruptedException {
      if (resultId == null || !resultId.matches("[A-Za-z0-9][A-Za-z0-9._:-]{0,511}")) throw new IllegalArgumentException("Invalid operation result ID");
      Map<String, Object> target = object(binding.get("target"));
      return sendRequest("GET", "/api/tool-results/" + encode(resultId) + operationScope(target), null);
    }
    public String call(Map<String, Object> input) throws IOException, InterruptedException {
      var args = new java.util.LinkedHashMap<String, Object>(java.util.Objects.requireNonNull(input));
      for (String key : List.of("projectId", "resourceId", "resourceType", "actor", "organizationId", "spaceId", "applicationBinding", "operationBinding")) if (args.containsKey(key)) throw new IllegalArgumentException("Operation scope cannot be overridden");
      Map<String, Object> target = object(binding.get("target"));
      if (binding.containsKey("authoritySnapshot")) {
        if (!binding.containsKey("requestPins")) throw new IllegalArgumentException("Explicit SDK request pins are required");
        for (var pin : object(binding.get("requestPins")).entrySet()) {
          Object actual = args.get(pin.getKey()), expected = pin.getValue();
          boolean equal = actual instanceof Number a && expected instanceof Number b ? a.doubleValue() == b.doubleValue() : java.util.Objects.equals(actual, expected);
          if (args.containsKey(pin.getKey()) && !equal) throw new IllegalArgumentException("Operation request pin does not match its binding");
          args.put(pin.getKey(), expected);
        }
      } else if ("data_connection_source".equals(target.get("kind"))) {
        if (args.containsKey("sourceId") && !java.util.Objects.equals(args.get("sourceId"), target.get("sourceId"))) throw new IllegalArgumentException("Operation source does not match its binding");
        args.put("sourceId", target.get("sourceId"));
      }
      if (!binding.containsKey("authoritySnapshot") && binding.containsKey("publication")) {
        Map<String, Object> publication = object(binding.get("publication"));
        if ("workshop".equals(publication.get("kind"))) {
          for (String key : List.of("draftId", "version", "payloadSha256")) {
            boolean matches = "version".equals(key) ? args.get(key) instanceof Number number && number.doubleValue() == ((Number) publication.get(key)).doubleValue() : java.util.Objects.equals(args.get(key), publication.get(key));
            if (args.containsKey(key) && !matches) throw new IllegalArgumentException("Workshop publication does not match its binding");
            args.put(key, publication.get(key));
          }
        } else {
          for (String key : List.of("expectedVersion", "expectedApplicationVersion")) if (args.containsKey(key) && (!(args.get(key) instanceof Number version) || version.doubleValue() != ((Number) publication.get("version")).doubleValue())) throw new IllegalArgumentException("Operation publication version does not match its binding");
          if (args.containsKey("expectedArtifactSha256") && !java.util.Objects.equals(args.get("expectedArtifactSha256"), publication.get("artifactSha256"))) throw new IllegalArgumentException("Operation publication artifact does not match its binding");
        }
      }
      return send("/api/tools/run" + operationScope(target),
        json(Map.of("name", object(binding.get("operation")).get("apiName"), "input", args)));
    }
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> object(Object value) { return (Map<String, Object>) value; }
  private static String operationScope(Map<String, Object> target) {
    String scope = "?projectId=" + encode(PROJECT_ID);
    return "project_resource".equals(target.get("kind")) || "data_connection_source".equals(target.get("kind"))
      ? scope + "&resourceId=" + encode((String) target.get("resourceId")) + "&resourceType=" + encode((String) target.get("resourceType")) : scope;
  }
  private static Map<String, Object> bindingMap(Object[][] entries) {
    var result = new java.util.LinkedHashMap<String, Object>();
    for (Object[] entry : entries) result.put((String) entry[0], entry[1]);
    return java.util.Collections.unmodifiableMap(result);
  }

  private static String json(Object value) {
    if (value == null) return "null";
    if (value instanceof String text) {
      var out = new StringBuilder().append((char) 34);
      for (int i = 0; i < text.length(); i++) {
        char c = text.charAt(i);
        if (c == 34 || c == 92) out.append((char) 92).append(c);
        else if (c < 32) out.append((char) 92).append('u').append(String.format("%04x", (int) c));
        else out.append(c);
      }
      return out.append((char) 34).toString();
    }
    if (value instanceof Boolean) return value.toString();
    if (value instanceof Number number) {
      if (!Double.isFinite(number.doubleValue())) throw new IllegalArgumentException("Operation input must contain finite JSON numbers");
      return number.toString();
    }
    if (value instanceof Map<?, ?> map) {
      var parts = new java.util.ArrayList<String>();
      for (var entry : map.entrySet()) {
        if (!(entry.getKey() instanceof String)) throw new IllegalArgumentException("JSON keys must be strings");
        parts.add(json(entry.getKey()) + ":" + json(entry.getValue()));
      }
      return "{" + String.join(",", parts) + "}";
    }
    if (value instanceof List<?> list) return "[" + String.join(",", list.stream().map(${className}::json).toList()) + "]";
    throw new IllegalArgumentException("Operation input must contain JSON values");
  }

  public String queryObjects(String objectTypeId, String requestJson) throws IOException, InterruptedException {
    requireSelected(AUTHORIZED_OBJECT_TYPES, objectTypeId, "object type");
    return send("/api/objects/query?projectId=" + encode(PROJECT_ID) + "&scope=project", requestJson);
  }

  public List<String> queryInterface(String interfaceTypeId, String requestJson) throws IOException, InterruptedException {
    requireSelected(INTERFACE_TYPES, interfaceTypeId, "interface type");
    var responses = new java.util.ArrayList<String>();
    for (String objectTypeId : INTERFACE_IMPLEMENTATIONS.getOrDefault(interfaceTypeId, List.of())) responses.add(queryObjects(objectTypeId, requestJson));
    return List.copyOf(responses);
  }

  public String runAction(String actionTypeId, String requestJson) throws IOException, InterruptedException {
    requireSelected(ACTION_TYPES, actionTypeId, "action type");
    return send("/api/action-types/" + encode(actionTypeId) + "/validate?projectId=" + encode(PROJECT_ID), requestJson);
  }

  public String runFunction(String functionId, String requestJson) throws IOException, InterruptedException {
    requireSelected(FUNCTIONS, functionId, "function");
    return send("/api/logic/runs?projectId=" + encode(PROJECT_ID), requestJson);
  }

  private String send(String path, String json) throws IOException, InterruptedException {
    return sendRequest("POST", path, json);
  }

  private String sendRequest(String method, String path, String json) throws IOException, InterruptedException {
    HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(baseUrl + path)).header("Accept", "application/json");
    if (json != null) request.header("Content-Type", "application/json");
    request.method(method, json == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json));
    if (accessToken != null && !accessToken.isBlank()) request.header("Authorization", "Bearer " + accessToken);
    if (applicationToken != null && !applicationToken.isBlank()) request.header("X-Foundry-Application-Token", applicationToken);
    HttpResponse<String> response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
    if (response.statusCode() < 200 || response.statusCode() >= 300) throw new IOException("Foundry API request failed (" + response.statusCode() + "): " + response.body());
    return response.body();
  }

  private static void requireSelected(Set<String> values, String value, String kind) {
    if (!values.contains(value)) throw new IllegalArgumentException(kind + " is not selected by this OSDK: " + value);
  }

  private static String encode(String value) { return URLEncoder.encode(value, StandardCharsets.UTF_8); }
}
`;
}

function readme(manifest: OsdkResourceManifest, packageName: string, className: string): string {
  return `# ${manifest.packageName} Java OSDK\n\nGenerated from application \`${manifest.applicationId}\`. Requires Java 17+.\n\n` +
    `\`\`\`java\nvar client = new ${packageName}.${className}(foundryUrl, accessToken, applicationToken);\n\`\`\`\n\n` +
    `Use \`var operation = client.operations.get(index);\` and \`String receiptJson = operation.call(Map.of(...));\`. Parse the ToolRunResponse with your JSON library. When resultRetention is "ephemeral", use its result field directly; there is no saved result or preview. Otherwise, when resultRef is present, parse resultRef.resultId and call \`operation.readResult(resultId)\` for the full ToolResultResponse JSON string under the same fixed scope and credentials. Each immutable binding retains exact operation identity, target and publication. Multiple bindings of one API remain separate. Source IDs are fixed; supplied publication pins must match. Call responses remain public ToolRunResponse JSON strings. The server performs final authorization against the current caller, manifest, publication and target ACL, including every result read.\n\n\`\`\`json\n${canonicalJson(manifest.selection.operationBindings ?? [])}\n\`\`\`\n`;
}

function javaJsonValue(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string") return javaString(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return `List.of(${value.map(javaJsonValue).join(", ")})`;
  if (value && typeof value === "object") return `bindingMap(new Object[][]{${Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => `{${javaString(key)}, ${javaJsonValue(item)}}`).join(", ")}})`;
  throw new Error("Operation bindings must contain non-null JSON values");
}

function javaArtifactId(value: string): string {
  return value.replace(/^@[^/]+\//, "").replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "application-osdk";
}

function javaClassName(value: string): string {
  return value.split(/[^A-Za-z0-9]+/).filter(Boolean).map((part) => `${part[0]!.toUpperCase()}${part.slice(1)}`).join("") + "Client";
}

function javaIdentifier(value: string): string {
  const normalized = value.replace(/[^A-Za-z0-9_]/g, "_");
  return /^\d/.test(normalized) ? `osdk_${normalized}` : normalized;
}

function javaValues(values: string[]): string { return values.map(javaString).join(", "); }
function javaString(value: string): string { return JSON.stringify(value).replaceAll("\\u2028", "\\u2028").replaceAll("\\u2029", "\\u2029"); }
function textFile(path: string, content: string): GeneratedJavaOsdkFile { return { path, content: Buffer.from(content, "utf8") }; }
function sha256(value: string | Buffer): string { return createHash("sha256").update(value).digest("hex"); }
function canonicalJson(value: unknown): string { return JSON.stringify(canonicalValue(value), null, 2); }
function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, entry]) => entry !== undefined).sort(([left], [right]) => left.localeCompare(right)).map(([key, entry]) => [key, canonicalValue(entry)]));
}

function createStoredZip(files: GeneratedJavaOsdkFile[]): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.path, "utf8");
    const checksum = crc32(file.content);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8); local.writeUInt16LE(0, 10); local.writeUInt16LE(33, 12); local.writeUInt32LE(checksum, 14); local.writeUInt32LE(file.content.length, 18); local.writeUInt32LE(file.content.length, 22); local.writeUInt16LE(name.length, 26); name.copy(local, 30);
    localChunks.push(local, file.content);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(0x0314, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(0, 10); central.writeUInt16LE(0, 12); central.writeUInt16LE(33, 14); central.writeUInt32LE(checksum, 16); central.writeUInt32LE(file.content.length, 20); central.writeUInt32LE(file.content.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE((0o100644 << 16) >>> 0, 38); central.writeUInt32LE(offset, 42); name.copy(central, 46);
    centralChunks.push(central); offset += local.length + file.content.length;
  }
  const central = Buffer.concat(centralChunks);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localChunks, central, end]);
}

function crc32(content: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of content) crc = CRC32_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const CRC32_TABLE = Array.from({ length: 256 }, (_, value) => {
  let entry = value;
  for (let bit = 0; bit < 8; bit += 1) entry = (entry & 1) ? 0xedb88320 ^ (entry >>> 1) : entry >>> 1;
  return entry >>> 0;
});

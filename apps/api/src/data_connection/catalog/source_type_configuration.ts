import type {
  DataConnectionEgressMode,
  DataConnectionSourceConfiguration,
  DataConnectionSourceConfigurationField,
  DataConnectionSourceType
} from "#shared/data-connection";

export function sourceTypeConfiguration(sourceType: DataConnectionSourceType): DataConnectionSourceConfiguration {
  const fields = sourceTypeConfigurationFields(sourceType);
  const credentialModes = sourceTypeCredentialModes(sourceType);
  const egressSupport = sourceTypeEgressSupport(sourceType);
  const supportsDirect = egressSupport.includes("direct_egress");
  const supportsAgent = egressSupport.includes("agent_proxy");
  const connectionModes: Array<"direct" | "agent"> = [
    ...(supportsDirect ? ["direct" as const] : []),
    ...(supportsAgent ? ["agent" as const] : [])
  ];
  if (!connectionModes.length) {
    throw new Error(`Source type ${sourceType.id} does not declare a supported worker placement.`);
  }
  const defaultConnectionMode = supportsDirect ? "direct" : "agent";
  return {
    version: "2",
    connectionModes,
    defaultConnectionMode,
    fields,
    credentialModes
  };
}

export function sourceTypeEgressSupport(sourceType: DataConnectionSourceType): DataConnectionEgressMode[] {
  if (sourceType.egressSupport) return [...sourceType.egressSupport];
  return [
    ...(sourceType.workerSupport.includes("foundry_worker") ? ["direct_egress" as const] : []),
    ...(sourceType.workerSupport.includes("agent_worker") || sourceType.workerSupport.includes("local_runtime")
      ? ["agent_proxy" as const]
      : [])
  ];
}

function sourceTypeConfigurationFields(sourceType: DataConnectionSourceType): DataConnectionSourceConfigurationField[] {
  if (sourceType.id === "gmsh-elmer") return [
    requiredField("studySha256", "Study SHA-256", "string", "Use the digest of the approved study for this project.")
  ];
  if (sourceType.id === "public-web-knowledge") return [
    requiredField("endpoint","Web connector service URL","string","Endpoint of the independently running Foundry connector service."),
    requiredField("crawlConfigJson","Web collection configuration (JSON)","string","Approved HTTPS seeds/origins, maximum pages/depth, delay, page byte limit and chunk size.")
  ];
  if (sourceType.id === "ptc-creo") {
    return [
      requiredField("serviceEndpoint", "Creo connector service URL", "string", "The local service that brokers the active Creo session."),
      field("nativeBridgePath", "Native bridge path", "string", "Path to the C++ Creo native bridge executable."),
      field("sessionScope", "Creo session scope", "string", "The attached session and active model scope.", "Active session / active model")
    ];
  }
  if (sourceType.id === "matlab-engine") {
    return [
      requiredField("serviceEndpoint", "MATLAB connector service URL", "string", "The service that brokers MATLAB desktop or Engine sessions."),
      field("runtimeScope", "MATLAB runtime scope", "string", "The workspace and Engine session scope.", "Active desktop or Engine session")
    ];
  }
  if (sourceType.id === "windchill-wrs") {
    return [
      requiredField("endpoint", "Windchill base URL", "string", "The Windchill host reachable by the selected worker."),
      requiredField("apiRoot", "WRS API root", "string", "The Windchill REST Services root.", "/Windchill/servlet/odata"),
      field("domains", "Object domains", "string", "The WRS domains exposed by the source.", "DataAdmin, DocMgmt, ProdMgmt, ChangeMgmt, CADDocumentMgmt"),
      field("incrementalModifiedField", "Incremental modified field", "string", "A non-null Edm.DateTimeOffset property proven by WRS metadata and ordered-query execution before incremental upsert is enabled.", "LastModified"),
      field("incrementalKeyField", "Incremental tie-breaker key", "string", "Optional single non-null Edm.String entity key used with the modified field for a stable composite cursor. Leave blank to use the metadata key.")
    ];
  }
  if (sourceType.id === "codebeamer-rest") {
    return [
      requiredField("endpoint", "Codebeamer base URL", "string", "The Codebeamer tenant or server URL."),
      field("scope", "Project and tracker scope", "string", "The Codebeamer projects and trackers exposed by the source.")
    ];
  }
  if (sourceType.id === "amazon-s3") {
    return [
      requiredField("bucketUrl", "Bucket URL", "string", "The S3 bucket or compatible object-store path."),
      field("endpoint", "S3 endpoint", "string", "The AWS S3 or compatible endpoint."),
      field("region", "Region", "string", "The AWS or compatible object-store region.")
    ];
  }
  if (sourceType.id === "postgresql") {
    return [
      requiredField("endpoint", "Host URL", "string", "The PostgreSQL host and port reachable by the selected worker."),
      requiredField("database", "Database", "string", "The PostgreSQL database to connect before schema discovery."),
      field("schema", "Database schema", "string", "The schema to expose after the source is connected."),
      field("table", "Dedicated CDC table", "string", "Single table owned by this logical-decoding slot; required before CDC can be enabled."),
      field("snapshotTimeoutMs", "Snapshot timeout (ms)", "number", "Maximum duration for one governed reference-backed table snapshot.", "1800000"),
      field("cdcSlot", "Logical decoding slot", "string", "Pre-provisioned test_decoding slot advanced only from a governed persisted checkpoint."),
      field("cdcBatchSize", "CDC batch size", "number", "Maximum logical changes peeked after the governed checkpoint.", "500")
    ];
  }
  if (sourceType.id === "redis") {
    return [
      requiredField("endpoint", "Redis URL", "string", "The Redis endpoint reachable by the selected worker."),
      field("keyPattern", "Key pattern", "string", "Pattern used for read-only keyspace discovery.", "*"),
      field("previewLimit", "Preview limit", "number", "Maximum keys inspected during discovery.", "25")
    ];
  }
  if (sourceType.id === "rest-api") {
    return [
      requiredField("endpoint", "Base URL", "string", "The exact HTTP or HTTPS origin and optional base path reachable by the selected worker."),
      field("apiRoot", "API path", "string", "A relative or same-origin request path appended to the base URL."),
      field("pathParameters", "Path parameters (JSON)", "string", "Values for named API path placeholders. Scalars are encoded as path segments; a governed current_datetime value can resolve in a declared IANA time zone."),
      field("queryParameters", "Query parameters (JSON)", "string", "A JSON object of request query parameters, for example {\"resource_id\":\"dataset-id\"}."),
      selectField("responseFormat", "Response format", "The source response format. CSV and XML are parsed into records using the declared generic parser and remain source-configurable.", ["json", "csv", "xml"], "json"),
      selectField("csvDelimiter", "CSV delimiter", "Optional delimiter override. Leave auto to inspect the header row.", ["auto", ",", "\\t", ";", "|", "^"], "auto"),
      selectField("csvEncoding", "CSV encoding", "Optional character encoding override. Auto detects UTF byte-order marks before parsing the header row.", ["auto", "utf8", "utf16le", "utf16be", "windows1252", "big5"], "auto"),
      field("csvHeaderRow", "CSV header row", "number", "1-based row number containing the CSV field names. Use this for official files with a bounded preamble before the tabular header.", "1"),
      selectField("csvWholeRowQuoted", "CSV whole-row quoted", "Enable only for sources that wrap each complete CSV row in one pair of quotes; the generic parser then unwraps the row before applying the delimiter.", ["false", "true"], "false"),
      selectField("xmlEncoding", "XML encoding", "Optional character encoding override. Auto detects UTF byte-order marks before parsing the XML document.", ["auto", "utf8", "utf16le", "utf16be", "windows1252", "big5"], "auto"),
      field("maxResponseBytes", "Maximum response bytes", "number", "Per-source response-size limit for governed reads. Use a bounded value for large official files.", "8388608"),
      field("maxTotalResponseBytes", "Maximum total response bytes", "number", "Cumulative decoded byte budget across all pages in one governed read.", "67108864"),
      field("maxRecordBytes", "Maximum record bytes", "number", "Hard serialized-size limit for one streamed JSON/XML record, CSV row, or bounded projection state.", "4194304"),
      field("maxRecords", "Maximum records", "number", "Maximum records materialized by one governed snapshot. Use a bounded value appropriate for the source contract.", "10000"),
      selectField("recordProjection", "Record projection", "Optional governed projection for a known response envelope. GeoJSON features preserve source properties and geometry; station readings join only response-provided values.", ["none", "station_readings", "geojson_features"], "none"),
      field("recordsPath", "Records path", "string", "Dot path to the JSON record array. Numeric array indices are supported, for example data.readings.0.data."),
      field("recordFieldsPath", "Record fields path", "string", "Optional dot path to the object containing the semantic fields inside each record, for example attributes for ArcGIS feature records."),
      field("recordFiltersJson", "Governed record filters (JSON)", "string", "Optional JSON array of client-side allowlist filters. Each filter declares a field path, equals or in operator, scalar values, and optional case sensitivity. Filters run before identity and materialization."),
      field("primaryKeyPaths", "Primary key paths", "string", "Comma-separated source field paths forming stable record identity. Without them, raw SNAPSHOT ingestion uses content-addressed rows that cannot be promoted as Ontology object identity."),
      field("recordIdentityField", "Record identity field", "string", "Optional source field name populated from the configured primary key paths so a composite source identity can be mapped to a string Ontology primary key."),
      selectField("missingIdentityPolicy", "Missing identity policy", "How to handle source records that do not contain every configured primary key field. Skip is explicit and reports the skipped records as a warning.", ["error", "skip"], "error"),
      field("targetObjectTypeId", "Target Object type ID", "string", "Optional governed Ontology Object type API name. When set, the snapshot rows are materialized into this semantic object plane after the Object type is published."),
      field("totalPath", "Total count path", "string", "Optional dot path to the total record count."),
      selectField("paginationMode", "Pagination mode", "How the connector advances beyond the first response page.", ["single", "offset", "next_link"], "single"),
      field("nextLinkPath", "Next-link path", "string", "For next_link pagination, the dot path to the next URL, for example data.links.next."),
      field("offsetParameter", "Offset parameter", "string", "For offset pagination, the query parameter containing the zero-based offset.", "offset"),
      field("limitParameter", "Limit parameter", "string", "For offset pagination, the query parameter containing the requested page size.", "limit"),
      field("pageSize", "Page size", "number", "Records requested per page, between 1 and 5000.", "100"),
      field("maxPages", "Maximum pages", "number", "Maximum pages read by one governed snapshot, between 1 and 100.", "10"),
      field("minimumRequestIntervalMs", "Minimum request interval (ms)", "number", "Serial delay between page requests for official APIs with rate limits.", "0"),
      field("previewLimit", "Preview limit", "number", "Maximum records displayed in an interactive preview.", "25"),
      field("maxObservationAgeMinutes", "Maximum observation age (minutes)", "number", "Optional freshness threshold for records containing observedAt. A reachable endpoint with older observations is reported as partial, not ready."),
      field("timeoutMs", "Request timeout (ms)", "number", "Timeout for each HTTP request, between 250 and 30000 milliseconds.", "10000"),
      field("apiKeyHeader", "API key header", "string", "Header used when API key authentication is selected.", "X-API-Key")
    ];
  }
  if (sourceType.id === "openapply-public-api") {
    return [
      requiredField("endpoint", "OpenApply tenant URL", "string", "The exact tenant origin approved for connector-service egress."),
      field("apiRoot", "Public API root", "string", "Tenant-documentation-derived API root. The connector does not guess vendor paths.", "/api"),
      requiredField("resourceConfigJson", "Approved resource contract (JSON)", "string", "A JSON array defining resource id, name, relative path, records path, identity field, revision field, and optional writeback path plus writable-field allowlist."),
      field("actionBindingsJson", "Governed Action bindings (JSON)", "string", "A JSON array defining Action id, title, resource objectRef, Ontology object type, proposer and approver roles, and writable properties. Project and source identity are derived by the platform and must not be included."),
      field("probePath", "Connection probe path", "string", "Optional relative resource path used for credential and reachability checks."),
      field("tokenHeader", "Credential header", "string", "Header required by the tenant Public API contract.", "Authorization"),
      field("tokenPrefix", "Credential prefix", "string", "Prefix applied before the secret token. Leave blank only when the tenant contract requires a raw token.", "Bearer"),
      field("previewLimit", "Preview limit", "number", "Maximum personal-data records shown in an interactive masked preview.", "25"),
      field("syncMaxRecords", "Maximum sync records", "number", "Hard bound for one governed snapshot until the tenant pagination contract is approved.", "5000"),
      field("timeoutMs", "Request timeout (ms)", "number", "Timeout for each OpenApply Public API request.", "10000")
    ];
  }
  if (sourceType.id === "microsoft-graph-education") {
    return [
      requiredField("tenantId", "Microsoft Entra tenant ID", "string", "Tenant used for client-credentials authentication."),
      requiredField("clientId", "Application client ID", "string", "Registered application with tenant-admin-approved Graph permissions."),
      field("mailboxUserIds", "Approved mailbox user IDs", "string", "Comma-separated mailbox user IDs. The connector does not enumerate the tenant."),
      field("mailFolderId", "Mail folder", "string", "Approved folder identifier or well-known name.", "inbox"),
      field("meetingsJson", "Approved meeting scopes (JSON)", "string", "Array of organizerUserId, meetingId and optional label. The connector does not enumerate tenant meetings."),
      field("previewLimit", "Preview limit", "number", "Maximum masked communications shown interactively.", "10"),
      field("syncMaxRecords", "Maximum sync records", "number", "Hard record bound for one governed snapshot.", "500"),
      field("transcriptContentMaxChars", "Transcript content limit", "number", "Maximum transcript characters retained per record; truncation is explicitly marked.", "200000"),
      requiredField("evidencePolicyId", "Communication evidence policy ID", "string", "Policy identifier stamped onto every immutable communication evidence record."),
      requiredField("evidenceRetentionPolicyId", "Evidence retention policy ID", "string", "Approved retention schedule applied to synchronized mail and meeting evidence."),
      requiredField("evidenceCollectionAuthority", "Collection authority", "string", "Approved organizational or legal authority under which the communication is collected."),
      requiredField("evidenceResidency", "Evidence residency", "string", "Approved storage residency marker, for example hong-kong or school-approved-region."),
      field("timeoutMs", "Request timeout (ms)", "number", "Timeout for token and Graph requests.", "10000")
    ];
  }
  if (sourceType.id === "gmail-personal") {
    return [
      requiredField("clientId", "Google OAuth client ID", "string", "OAuth desktop application client ID for the consenting personal Gmail account."),
      field("userId", "Gmail user", "string", "Use me for the consenting account; arbitrary mailbox enumeration is not supported.", "me"),
      selectField("mailScope", "Mailbox scope", "Choose approved labels or the complete consenting mailbox.", ["approved_labels", "all_mail"], "approved_labels"),
      field("labelIds", "Approved Gmail labels", "string", "Comma-separated Gmail label IDs. Required when mailbox scope is approved_labels; ignored for all_mail.", "INBOX"),
      selectField("includeSpamTrash", "Include spam and trash", "Whether all-mail listing also includes spam and trash.", ["false", "true"], "false"),
      field("query", "Optional Gmail search query", "string", "Additional Gmail search restriction, for example newer_than:30d. It is applied in addition to the label scope."),
      field("previewLimit", "Preview limit", "number", "Maximum masked messages shown interactively.", "10"),
      field("syncMaxRecords", "Maximum sync records", "number", "Hard bound for a snapshot or one incremental history window.", "500"),
      field("maxBodyChars", "Maximum body characters", "number", "Maximum retained text and HTML characters per message; truncation is explicitly marked.", "200000"),
      selectField("downloadAttachments", "Download attachment content", "Download attachment bytes into governed evidence under explicit bounds.", ["false", "true"], "false"),
      field("maxAttachmentBytes", "Maximum bytes per attachment", "number", "Per-attachment bounded download limit.", "5000000"),
      field("maxTotalAttachmentBytes", "Maximum attachment bytes per message", "number", "Aggregate bounded download limit for one message.", "10000000"),
      requiredField("evidencePolicyId", "Communication evidence policy ID", "string", "Policy identifier stamped onto every immutable Gmail evidence record."),
      requiredField("evidenceRetentionPolicyId", "Evidence retention policy ID", "string", "Approved retention schedule applied to synchronized Gmail evidence."),
      requiredField("evidenceCollectionAuthority", "Collection authority", "string", "Account-owner and organizational authority under which messages are collected."),
      requiredField("evidenceResidency", "Evidence residency", "string", "Approved storage residency marker."),
      field("timeoutMs", "Request timeout (ms)", "number", "Timeout for Google OAuth and Gmail API requests.", "10000")
    ];
  }
  if (sourceType.id === "school-knowledge-documents") {
    return [
      requiredField("documentsJson", "Approved document manifest (JSON)", "string", "Array of exact HTTPS URLs with document id, title, authority, version, effective date, sensitivity, status, citation label and extraction kind."),
      field("credentialOrigin", "Credential-bound origin", "string", "Optional exact HTTPS origin allowed to receive the private-document token."),
      field("authHeader", "Credential header", "string", "Header used only for documents explicitly marked sendCredential and only on credentialOrigin.", "Authorization"),
      field("authPrefix", "Credential prefix", "string", "Prefix applied to the private-document token.", "Bearer"),
      field("chunkChars", "Maximum chunk characters", "number", "Bound for citation-ready knowledge chunks.", "2000"),
      field("maxSourceBytes", "Maximum source bytes", "number", "Hard response-size bound for each approved source document.", "10485760"),
      field("maxTextBytes", "Maximum extracted text bytes", "number", "Hard response-size bound for searchable text.", "2097152"),
      field("timeoutMs", "Request timeout (ms)", "number", "Timeout for each approved document request.", "10000")
    ];
  }
  if (sourceType.id === "oceans-x-weather") {
    return [
      requiredField("endpoint", "OCEANS-X base URL", "string", "Exact OCEANS-X API origin configured for this source."),
      { ...selectField("apiRoot", "Weather API", "Subscribed OCEANS-X Weather endpoint.", [
        "/api/weather/real-time/1.0.0/wind-speed-readings",
        "/api/weather/real-time/1.0.0/wind-direction-readings",
        "/api/weather/real-time/1.0.0/rainfall-readings",
        "/api/weather/forecast/1.0.0/2hour-forecasts",
        "/api/weather/forecast/1.0.0/24hour-forecasts",
        "/api/weather/forecast/1.0.0/4day-forecasts"
      ], "/api/weather/forecast/1.0.0/2hour-forecasts"), required: true },
      field("pathParameters", "Path parameters (JSON)", "string", "Values for named API path placeholders; current_datetime supports an explicit IANA time zone."),
      field("queryParameters", "Query parameters (JSON)", "string", "Query parameters copied from the subscribed API documentation."),
      selectField("recordProjection", "Record projection", "Optional governed projection for known response envelopes.", ["none", "station_readings", "geojson_features"], "none"),
      field("recordsPath", "Records path", "string", "Dot path to the JSON record array."),
      field("primaryKeyPaths", "Primary key paths", "string", "Comma-separated source field paths forming stable record identity. Without them, raw SNAPSHOT ingestion uses content-addressed rows that cannot be promoted as Ontology object identity."),
      field("totalPath", "Total count path", "string", "Optional dot path to the total record count."),
      selectField("paginationMode", "Pagination mode", "How the API advances beyond the first response page.", ["single", "offset", "next_link"], "single"),
      field("nextLinkPath", "Next-link path", "string", "Dot path to the next-page URL or pagination token."),
      field("offsetParameter", "Offset parameter", "string", "Offset query parameter.", "offset"),
      field("limitParameter", "Limit parameter", "string", "Page-size query parameter.", "limit"),
      field("pageSize", "Page size", "number", "Records requested per page.", "100"),
      field("maxPages", "Maximum pages", "number", "Maximum pages in one governed snapshot.", "10"),
      field("previewLimit", "Preview limit", "number", "Maximum preview records.", "25"),
      field("maxObservationAgeMinutes", "Maximum observation age (minutes)", "number", "Optional freshness threshold for weather and hydrology observations."),
      field("minimumRequestIntervalMs", "Minimum request interval (ms)", "number", "Serial delay between page requests; OCEANS-X defaults to one request per second.", "1000"),
      field("timeoutMs", "Request timeout (ms)", "number", "Timeout for each API or token request.", "10000"),
      field("tokenEndpoint", "OAuth2 token endpoint", "string", "Same-origin endpoint used to refresh weather API access tokens automatically.", "/oauth2/token")
    ];
  }
  if (sourceType.id === "oceans-x-vessel") {
    return [
      requiredField("endpoint", "OCEANS-X base URL", "string", "Exact OCEANS-X API origin configured for this source."),
      { ...selectField("apiRoot", "Vessel API", "Subscribed OCEANS-X vessel endpoint. Parameterized endpoints use governed path parameters.", [
        "/api/vessel/positions/1.0.0/snapshot",
        "/api/vessel/positions/1.0.0/callsign/{callsign}",
        "/api/vessel/movements/1.0.0/imonumber/{imonumber}",
        "/api/vessel/particulars/1.1.0/imonumber/{imonumber}",
        "/api/mdhvessel/reference/types/filetype/json"
      ], "/api/vessel/positions/1.0.0/snapshot"), required: true },
      field("pathParameters", "Path parameters (JSON)", "string", "Values for endpoint placeholders, for example {\"imonumber\":\"1234567\"}."),
      field("queryParameters", "Query parameters (JSON)", "string", "Optional query parameters copied from the subscribed API documentation."),
      field("recordsPath", "Records path", "string", "Optional dot path to a nested JSON record array; top-level arrays need no value."),
      field("primaryKeyPaths", "Primary key paths", "string", "Comma-separated source field paths forming stable record identity. Without them, raw SNAPSHOT ingestion uses content-addressed rows that cannot be promoted as Ontology object identity."),
      field("totalPath", "Total count path", "string", "Optional dot path to the total record count."),
      selectField("paginationMode", "Pagination mode", "How the API advances beyond the first response page.", ["single", "offset", "next_link"], "single"),
      field("nextLinkPath", "Next-link path", "string", "Dot path to the next-page URL."),
      field("offsetParameter", "Offset parameter", "string", "Offset query parameter.", "offset"),
      field("limitParameter", "Limit parameter", "string", "Page-size query parameter.", "limit"),
      field("pageSize", "Page size", "number", "Records requested per page.", "100"),
      field("maxPages", "Maximum pages", "number", "Maximum pages in one governed snapshot.", "10"),
      field("previewLimit", "Preview limit", "number", "Maximum preview records.", "25"),
      field("minimumRequestIntervalMs", "Minimum request interval (ms)", "number", "Serial delay between requests; OCEANS-X defaults to one request per second.", "1000"),
      field("timeoutMs", "Request timeout (ms)", "number", "Timeout for each vessel API request.", "10000"),
      field("apiKeyHeader", "API key header", "string", "OCEANS-X vessel APIs use the production API key in this header.", "apikey")
    ];
  }
  if (sourceType.protocol === "JDBC") {
    return [
      requiredField("endpoint", "JDBC connection URL", "string", "The JDBC endpoint for this source system."),
      field("schema", "Schema or database", "string", "The schema or database scope exposed by the source.")
    ];
  }
  if (sourceType.protocol === "REST" || sourceType.protocol === "REST/OData") {
    return [
      requiredField("endpoint", "Base URL", "string", "The API endpoint reachable by the selected worker."),
      field("apiRoot", "API root", "string", "The API root or version path used by the connector.")
    ];
  }
  if (sourceType.protocol === "S3" || sourceType.family === "Filesystems and blob stores") {
    return [
      requiredField("endpoint", "Endpoint or path", "string", "The remote filesystem, bucket, or object-store path."),
      requiredField("sourcePath", "Source path", "string", "The path or prefix exposed by the source.")
    ];
  }
  return [
    requiredField("endpoint", "Endpoint", "string", "The endpoint used by this connector provider."),
    field("scope", "Source scope", "string", "The tenant, project, database, or resource scope exposed by the source.")
  ];
}

function sourceTypeCredentialModes(sourceType: DataConnectionSourceType) {
  if (sourceType.id === "gmsh-elmer") return [{id:"none",label:"Service credentials managed by Foundry",fields:[]}];
  if (sourceType.id === "public-web-knowledge") return [{id:"none",label:"Public websites (no source credentials)",fields:[]}];
  if (sourceType.id === "amazon-s3") {
    return [
      { id: "none", label: "None", fields: [] },
      { id: "accessKeySecret", label: "Access key and secret", fields: [
        requiredField("accessKeyId", "Access key ID", "string", "The access key identifier."),
        requiredField("secretAccessKey", "Secret access key", "secret", "Stored in the platform secret boundary.")
      ] },
      { id: "openidConnect", label: "OpenID Connect", fields: [] }
    ];
  }
  if (sourceType.id === "ptc-creo" || sourceType.id === "matlab-engine") {
    return [{ id: "runtime", label: "Local runtime", fields: [] }];
  }
  if (sourceType.id === "rest-api") {
    return [
      { id: "none", label: "Public API (no credential)", fields: [] },
      { id: "apiKey", label: "API key", fields: [
        requiredField("apiKey", "API key", "secret", "Stored in the project-scoped platform secret boundary.")
      ] }
    ];
  }
  if (sourceType.id === "openapply-public-api") {
    return [{
      id: "apiToken",
      label: "OpenApply Public API token",
      fields: [
        requiredField("token", "API token", "secret", "Stored only in the project-scoped platform secret boundary.")
      ]
    }];
  }
  if (sourceType.id === "microsoft-graph-education") {
    return [{
      id: "oauth2ClientCredentials",
      label: "Microsoft Entra application",
      fields: [
        requiredField("clientSecret", "Application client secret", "secret", "Stored only in the project-scoped platform secret boundary.")
      ]
    }];
  }
  if (sourceType.id === "gmail-personal") {
    return [{
      id: "oauth2RefreshToken",
      label: "Google OAuth account consent",
      fields: [
        requiredField("clientSecret", "OAuth client secret", "secret", "Stored only in the project-scoped platform secret boundary."),
        requiredField("refreshToken", "OAuth refresh token", "secret", "Stored only in the project-scoped platform secret boundary and exchanged only at oauth2.googleapis.com.")
      ]
    }];
  }
  if (sourceType.id === "school-knowledge-documents") {
    return [
      { id: "none", label: "Public documents (no credential)", fields: [] },
      { id: "privateToken", label: "Origin-bound private document token", fields: [
        requiredField("authToken", "Private document token", "secret", "Stored only in the project-scoped platform secret boundary and sent only to credentialOrigin.")
      ] }
    ];
  }
  if (sourceType.id === "oceans-x-weather") {
    return [
      { id: "oauth2ClientCredentials", label: "OAuth2 Consumer Key and Secret (weather APIs)", fields: [
        requiredField("consumerKey", "Consumer Key", "secret", "Used server-side to obtain short-lived OCEANS-X access tokens."),
        requiredField("consumerSecret", "Consumer Secret", "secret", "Stored only in the platform secret boundary and never returned to the browser.")
      ] }
    ];
  }
  if (sourceType.id === "oceans-x-vessel") {
    return [
      { id: "apiKey", label: "OCEANS-X Production API Key", fields: [
        requiredField("apiKey", "API key", "secret", "Stored only in the project-scoped platform secret boundary and sent through the ApiKey header.")
      ] }
    ];
  }
  if (sourceType.workerSupport.includes("local_runtime") && !sourceType.workerSupport.includes("foundry_worker")) {
    return [{ id: "runtime", label: "Runtime credentials", fields: [] }];
  }
  return [{
    id: "basic",
    label: "Username and password",
    fields: [
      requiredField("username", "Username", "string", "Stored as a source-scoped credential reference."),
      requiredField("password", "Password", "secret", "Stored in the platform secret boundary.")
    ]
  }];
}

function requiredField(
  key: string,
  label: string,
  type: DataConnectionSourceConfigurationField["type"],
  description: string,
  defaultValue?: string
): DataConnectionSourceConfigurationField {
  return {
    ...field(key, label, type, description, defaultValue),
    required: true
  };
}

function field(
  key: string,
  label: string,
  type: DataConnectionSourceConfigurationField["type"],
  description: string,
  defaultValue?: string
): DataConnectionSourceConfigurationField {
  return {
    key,
    label,
    type,
    required: false,
    description,
    ...(defaultValue !== undefined ? { defaultValue } : {})
  };
}

function selectField(
  key: string,
  label: string,
  description: string,
  options: string[],
  defaultValue: string
): DataConnectionSourceConfigurationField {
  return {
    key,
    label,
    type: "select",
    required: false,
    description,
    defaultValue,
    options
  };
}

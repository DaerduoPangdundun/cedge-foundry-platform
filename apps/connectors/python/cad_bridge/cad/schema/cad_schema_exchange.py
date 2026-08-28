from cad.schema.cad_schema_field import field


EXCHANGE_SCHEMAS = {
    "exchange_entities": [
        field("drawingId", "CHAR"),
        field("ordinal", "DOUBLE"),
        field("instanceId", "DOUBLE"),
        field("entityType", "CHAR"),
        field("startByte", "DOUBLE"),
        field("endByte", "DOUBLE"),
        field("byteLength", "DOUBLE"),
        field("argumentBytes", "DOUBLE"),
        field("referenceCount", "DOUBLE"),
        field("maxNestingDepth", "DOUBLE"),
        field("statementSha256", "CHAR"),
    ],
    "exchange_entity_references": [
        field("drawingId", "CHAR"),
        field("sourceOrdinal", "DOUBLE"),
        field("sourceInstanceId", "DOUBLE"),
        field("sourceEntityType", "CHAR"),
        field("referenceOrdinal", "DOUBLE"),
        field("targetInstanceId", "DOUBLE"),
        field("targetResolved", "BOOLEAN"),
    ],
}

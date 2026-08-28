from cad.schema.cad_schema_field import field


GRID_SCHEMAS = {
    "grid_axes": [
        field("axisId", "CHAR"),
        field("drawingId", "CHAR"),
        field("orientation", "CHAR"),
        field("label", "CHAR"),
        field("positionRaw", "DOUBLE"),
        field("minAlongRaw", "DOUBLE"),
        field("maxAlongRaw", "DOUBLE"),
        field("spanRaw", "DOUBLE"),
        field("memberCount", "DOUBLE"),
        field("entityId", "CHAR"),
        field("handle", "CHAR"),
        field("layer", "CHAR"),
        field("labelText", "CHAR"),
        field("methodVersion", "CHAR"),
        field("evidenceJson", "CHAR"),
    ],
}

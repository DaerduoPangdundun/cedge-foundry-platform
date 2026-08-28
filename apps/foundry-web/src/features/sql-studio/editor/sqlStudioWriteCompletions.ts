export const SQL_STUDIO_WRITE_KEYWORDS = [
  "CREATE TABLE",
  "CREATE OR REPLACE TABLE",
  "ALTER TABLE",
  "USING",
  "PARTITIONED BY",
  "TBLPROPERTIES",
  "WRITE ORDERED BY",
  "WRITE LOCALLY ORDERED BY",
  "WRITE DISTRIBUTED BY PARTITION",
  "SET IDENTIFIER FIELDS",
  "CREATE BRANCH",
  "CREATE OR REPLACE BRANCH",
  "REPLACE BRANCH",
  "CREATE TAG",
  "CREATE OR REPLACE TAG",
  "REPLACE TAG",
  "DROP BRANCH",
  "DROP TAG",
  "IF NOT EXISTS",
  "IF EXISTS",
  "RETAIN",
  "WITH SNAPSHOT RETENTION",
  "VERSION AS OF",
  "TIMESTAMP AS OF",
  "BEGIN",
  "COMMIT",
  "INSERT INTO",
  "UPDATE",
  "DELETE FROM"
] as const;

export const SQL_STUDIO_TRANSACTION_SNIPPET =
  "BEGIN;\n"
  + "${1:INSERT INTO `${2:/Project/analytics_tables/Table Name}` VALUES (${3:1});}\n"
  + "${4:INSERT INTO `${5:/Project/analytics_tables/Another Table}` VALUES (${6:1});}\n"
  + "COMMIT;";

export const SQL_STUDIO_CREATE_TABLE_SNIPPET =
  "CREATE TABLE `${1:/Project/analytics_tables/Table Name}` (\n"
  + "  ${2:id} LONG,\n"
  + "  ${3:status} STRING,\n"
  + "  ${4:updated_at} TIMESTAMP\n"
  + ");";

export const SQL_STUDIO_CREATE_TABLE_AS_SNIPPET =
  "CREATE TABLE `${1:/Project/analytics_tables/Table Name}` AS\n"
  + "SELECT *\n"
  + "FROM `${2:ri.foundry.main.dataset}`;";

export const SQL_STUDIO_REPLACE_TABLE_AS_SNIPPET =
  "CREATE OR REPLACE TABLE `${1:/Project/analytics_tables/Table Name}` AS\n"
  + "SELECT *\n"
  + "FROM `${2:ri.foundry.main.dataset}`;";

export const SQL_STUDIO_ICEBERG_TABLE_SNIPPET =
  "CREATE TABLE `${1:/Project/analytics_tables/Table Name}` (\n"
  + "  ${2:id} LONG,\n"
  + "  ${3:occurred_at} TIMESTAMP\n"
  + ")\nUSING iceberg\n"
  + "PARTITIONED BY (days(${3:occurred_at}), bucket(${4:16}, ${2:id}))\n"
  + "TBLPROPERTIES ('${5:write.format.default}'='${6:parquet}');";

export const SQL_STUDIO_PARQUET_CTAS_SNIPPET =
  "CREATE TABLE `${1:/Project/analytics_tables/Table Name}` USING parquet AS\n"
  + "SELECT *\n"
  + "FROM `${2:ri.foundry.main.dataset}`;";

export const SQL_STUDIO_ALTER_TABLE_SNIPPET =
  "ALTER TABLE `${1:/Project/analytics_tables/Table Name}`\n"
  + "ADD COLUMN ${2:status} STRING COMMENT '${3:status description}';";

export const SQL_STUDIO_CREATE_BRANCH_SNIPPET =
  "ALTER TABLE `${1:/Project/analytics_tables/Table Name}`\n"
  + "CREATE BRANCH IF NOT EXISTS ${2:branch_name} AS OF VERSION ${3:1}\n"
  + "RETAIN ${4:30} DAYS WITH SNAPSHOT RETENTION ${5:10} SNAPSHOTS ${6:7} DAYS;";

export const SQL_STUDIO_CREATE_TAG_SNIPPET =
  "ALTER TABLE `${1:/Project/analytics_tables/Table Name}`\n"
  + "CREATE TAG IF NOT EXISTS ${2:tag_name} AS OF VERSION ${3:1} RETAIN ${4:30} DAYS;";

export const SQL_STUDIO_INSERT_VALUES_SNIPPET =
  "INSERT INTO `${1:/Project/analytics_tables/Table Name}` (${2:id}, ${3:status})\n"
  + "VALUES\n"
  + "  (${4:1}, '${5:ready}'),\n"
  + "  (${6:2}, '${7:review}');";

export const SQL_STUDIO_INSERT_SELECT_SNIPPET =
  "INSERT INTO `${1:/Project/analytics_tables/Table Name}` (${2:id}, ${3:status})\n"
  + "SELECT\n"
  + "  ${4:id},\n"
  + "  ${5:status}\n"
  + "FROM `${6:ri.foundry.main.dataset}`;";

export const SQL_STUDIO_UPDATE_SNIPPET =
  "UPDATE `${1:/Project/analytics_tables/Table Name}`\n"
  + "SET ${2:status} = '${3:ready}'\n"
  + "WHERE ${4:id} = ${5:1};";

export const SQL_STUDIO_DELETE_SNIPPET =
  "DELETE FROM `${1:/Project/analytics_tables/Table Name}`\n"
  + "WHERE ${2:id} = ${3:1};";

import { Button, Icon, Popover } from "@blueprintjs/core";
import type { SqlStudioWorksheet } from "#shared/sql-studio";
import { useI18n } from "../../../i18n/context";
import { worksheetDisplayVersion } from "../SqlStudioPanels";

export function SqlStudioWorksheetVersionHistory({
  worksheet,
  onRestore
}: {
  worksheet: SqlStudioWorksheet;
  onRestore: (version: NonNullable<SqlStudioWorksheet["versions"]>[number]) => void;
}) {
  const i18n = useI18n();
  const versions = [...(worksheet.versions?.length
    ? worksheet.versions
    : [{ version: worksheet.version, sql: worksheet.sql, savedAt: worksheet.savedAt }])]
    .sort((left, right) => right.version - left.version);

  return (
    <Popover
      content={(
        <div className="sql-studio-worksheet-version-menu">
          <header>
            <strong>{i18n.t("sqlStudio.versionHistory.title")}</strong>
            <small>{i18n.t("sqlStudio.versionHistory.description")}</small>
          </header>
          <div className="sql-studio-worksheet-version-list" role="menu">
            {versions.map((version) => {
              const current = version.version === worksheet.version && version.sql === worksheet.sql;
              const lineCount = version.sql.trim() ? version.sql.trim().split(/\r?\n/u).length : 0;
              return (
                <button
                  disabled={current}
                  key={`${version.version}-${version.savedAt}`}
                  role="menuitem"
                  type="button"
                  onClick={() => onRestore(version)}
                >
                  <Icon icon={current ? "tick-circle" : "history"} />
                  <span>
                    <strong>
                      {i18n.t(current ? "sqlStudio.versionHistory.currentVersion" : "sqlStudio.versionHistory.version", {
                        version: i18n.number(worksheetDisplayVersion({ ...worksheet, version: version.version }))
                      })}
                    </strong>
                    <small>{i18n.t("sqlStudio.versionHistory.versionMeta", {
                      lines: i18n.number(lineCount),
                      savedAt: i18n.dateTime(version.savedAt, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit"
                      })
                    })}</small>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      placement="bottom-start"
    >
      <Button icon="history" minimal small>
        {i18n.t("sqlStudio.versionHistory.button", { count: i18n.number(versions.length) })}
      </Button>
    </Popover>
  );
}

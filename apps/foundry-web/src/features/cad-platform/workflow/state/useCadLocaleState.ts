import { schematicCopy } from "../copy";
import { drawingGeoreferenceWorkbenchMessages, drawingBackgroundShareMessages, type DrawingGeoreferenceWorkbenchLocale } from "../i18n/georeference";
import { useState } from "react";
import { messages } from "../i18n/messages";
import { workbenchMessages } from "../i18n/workbench";
import { type CadTask } from "../domain/types";
import { jobMessages } from "../i18n/jobs";

/** Owns locale state; effectful workflow services consume its explicit fields. */
export function useCadLocaleState() {
  const [locale, setLocale] = useState("en-US");
  const copy = messages(locale);
  const workCopy=workbenchMessages(locale);
  const geoCopy=drawingGeoreferenceWorkbenchMessages[locale as DrawingGeoreferenceWorkbenchLocale]??drawingGeoreferenceWorkbenchMessages["en-US"];
  const backgroundCopy=drawingBackgroundShareMessages[locale as DrawingGeoreferenceWorkbenchLocale]??drawingBackgroundShareMessages["en-US"];
  const flowCopy = ({"zh-CN": {next:"下一步",previous:"上一步",repeat:"重新运行"},"zh-HK": {next:"下一步",previous:"上一步",repeat:"重新執行"},
    "de-DE": {next:"Weiter",previous:"Zurück",repeat:"Erneut ausführen"},"fr-FR": {next:"Suivant",previous:"Précédent",repeat:"Relancer"},
    "es-ES": {next:"Siguiente",previous:"Atrás",repeat:"Volver a ejecutar"}} as Record<string,{next:string;previous:string;repeat:string}>)[locale] ?? {next:"Next",previous:"Back",repeat:"Run again"};
  const jobCopy=jobMessages[locale]??jobMessages["en-US"]!;
  function taskLabel(value: CadTask,scope?:string): string {if(value==="candidates"&&(scope==="electrical_schematic"||scope==="electrical_parts_list"))return schematicCopy(locale).taskTitle;return value === "candidates" ? copy.candidatesTask : value === "measurements" ? copy.measurementsTask : copy.evidenceTask;}
  return { locale, setLocale, copy, workCopy, geoCopy, backgroundCopy, flowCopy, jobCopy, taskLabel };
}

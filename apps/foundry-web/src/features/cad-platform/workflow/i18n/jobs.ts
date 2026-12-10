

export const jobMessages:Record<string,{title:string;queued:string;running:string;completed:string;failed:string;canceled:string;saving:string;background:string;cancel:string}>={
  "en-US":{title:"Processing tasks",queued:"Queued",running:"Processing",completed:"Ready for review",failed:"Processing failed",canceled:"Canceled",saving:"Saving results",background:"Tasks continue on the server. You can leave this page and return to review the results.",cancel:"Cancel queued task"},
  "zh-CN":{title:"处理任务",queued:"排队中",running:"处理中",completed:"待复核",failed:"处理失败",canceled:"已取消",saving:"保存结果",background:"任务在服务器继续处理，可以离开页面，稍后回来复核结果。",cancel:"取消排队"},
  "zh-HK":{title:"處理任務",queued:"排隊中",running:"處理中",completed:"待覆核",failed:"處理失敗",canceled:"已取消",saving:"儲存結果",background:"任務會在伺服器繼續處理，可離開頁面，稍後返回覆核結果。",cancel:"取消排隊"},
  "de-DE":{title:"Aufgabenverarbeitung",queued:"In der Warteschlange",running:"Wird verarbeitet",completed:"Bereit zur Prüfung",failed:"Verarbeitung fehlgeschlagen",canceled:"Abgebrochen",saving:"Ergebnisse werden gespeichert",background:"Aufgaben laufen auf dem Server weiter. Sie können die Seite verlassen und später die Ergebnisse prüfen.",cancel:"Wartende Aufgabe abbrechen"},
  "fr-FR":{title:"Traitement des tâches",queued:"En attente",running:"En cours",completed:"Prêt pour vérification",failed:"Échec du traitement",canceled:"Annulé",saving:"Enregistrement des résultats",background:"Le traitement continue sur le serveur. Vous pouvez quitter cette page et revenir vérifier les résultats.",cancel:"Annuler la tâche en attente"},
  "es-ES":{title:"Procesamiento de tareas",queued:"En cola",running:"Procesando",completed:"Listo para revisión",failed:"Error de procesamiento",canceled:"Cancelado",saving:"Guardando resultados",background:"Las tareas continúan en el servidor. Puede salir de esta página y volver a revisar los resultados.",cancel:"Cancelar tarea en cola"}
};

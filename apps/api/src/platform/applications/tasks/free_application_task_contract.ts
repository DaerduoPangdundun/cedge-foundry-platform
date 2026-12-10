export const FREE_APPLICATION_TASK_PROVIDER = "application.free-app";
export const FREE_APPLICATION_TASK_OPERATIONS = {
  submit: "application.free-app.jobs.submit.v1", list: "application.free-app.jobs.list.v1", status: "application.free-app.jobs.status.v1",
  cancel: "application.free-app.jobs.cancel.v1", retry: "application.free-app.jobs.retry.v1",
  results: "application.free-app.jobs.results.v1", readResult: "application.free-app.jobs.result.read.v1"
} as const;

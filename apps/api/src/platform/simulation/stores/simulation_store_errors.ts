export class SimulationStoreConflictError extends Error {
  readonly status = 409;

  constructor(message = "simulation run tick commit conflict") {
    super(message);
  }
}

export class SimulationStoreNotFoundError extends Error {
  readonly status = 404;

  constructor(message = "simulation run not found") {
    super(message);
  }
}

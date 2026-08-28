/**
 * Stable Marketplace installation facade.
 *
 * The cohesive installation transaction lives in the installation layer; this
 * module intentionally preserves the historical import surface for routes,
 * services, tests, and downstream packages.
 */
export * from "../installation/marketplace_installation_materialization.js";

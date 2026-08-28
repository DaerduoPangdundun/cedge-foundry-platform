import type { TownResidentSample } from "./townSimulationTypes";

export function advanceTownResidentSchedule(
  resident: TownResidentSample,
  simulatedHour: number
): TownResidentSample {
  const routinePhase = routinePhaseForHour(resident, simulatedHour);
  return {
    ...resident,
    currentDistrictId: currentDistrictForPhase(resident, routinePhase),
    routinePhase
  };
}

function routinePhaseForHour(
  resident: TownResidentSample,
  simulatedHour: number
): TownResidentSample["routinePhase"] {
  if (!resident.workDistrictId) return "home";
  if (resident.kind === "elder" || resident.kind === "patient") {
    if (inHourRange(simulatedHour, 9, 11.5) || inHourRange(simulatedHour, 14, 16)) return "service";
    if (inHourRange(simulatedHour, 8.25, 9) || inHourRange(simulatedHour, 16, 16.75)) return "commute";
    return "home";
  }
  if (resident.kind === "child") {
    if (inHourRange(simulatedHour, 7.25, 8) || inHourRange(simulatedHour, 15, 15.75)) return "commute";
    if (inHourRange(simulatedHour, 8, 15)) return "work";
    return "home";
  }
  if (resident.kind === "merchant") {
    if (inHourRange(simulatedHour, 8.5, 9.25) || inHourRange(simulatedHour, 20, 20.5)) return "commute";
    if (inHourRange(simulatedHour, 9.25, 20)) return "work";
    return "home";
  }
  if (inHourRange(simulatedHour, 7, 8) || inHourRange(simulatedHour, 17, 18)) return "commute";
  if (inHourRange(simulatedHour, 8, 17)) return "work";
  return "home";
}

function currentDistrictForPhase(
  resident: TownResidentSample,
  routinePhase: TownResidentSample["routinePhase"]
): string {
  if (routinePhase === "work" || routinePhase === "service") return resident.workDistrictId ?? resident.homeDistrictId;
  if (routinePhase === "commute") return resident.currentDistrictId === resident.homeDistrictId
    ? resident.workDistrictId ?? resident.homeDistrictId
    : resident.homeDistrictId;
  return resident.homeDistrictId;
}

function inHourRange(hour: number, start: number, end: number): boolean {
  return hour >= start && hour < end;
}

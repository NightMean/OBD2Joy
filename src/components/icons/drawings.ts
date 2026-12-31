import type { KindName } from "../../controlKinds";
import {
  blindSpot, camera, cruiseControl, cruiseResume, cruiseSet, distanceControl, laneAssist, parking, speedLimiter, stabilityControl,
} from "./assistance";
import {
  airConditioning, airDirection, climateAuto, climateDual, cooling, fan, recirculation, seatHeating, steeringWheelHeating,
  temperature,
} from "./climate";
import { bootButton, childLock, fuelDoor, lock, openParts } from "./doors";
import type { Draw } from "./draw";
import { driveMode } from "./driveModes";
import {
  accelerator, autoHold, autoStop, brake, clutch, differentialLock, engineStart, gear, parkingBrake, seatBelt, shiftDown, shiftUp,
  steering,
} from "./driving";
import { headlampWasher, heatedGlass, mirrors, rearSpray, sideWindow, washer, wipers } from "./glass";
import { blinkers, brightness, fogLights, hazardLights, headlights, highBeam, interiorLight } from "./lights";
import {
  arrowPad, back, displayReturn, horn, menu, next, phone, playPause, previous, scrollWheel, source, sourceSwitch, voice, volume,
} from "./steeringWheel";

/** The drawing for each kind of control in `controlKinds.ts`. */
export const DRAWINGS: Record<KindName, Draw> = {
  horn, mirrors, camera, seatHeating, headlampWasher, rearSpray, washer, wipers, fogLights, brightness, blindSpot, highBeam,
  hazardLights, interiorLight, headlights, blinkers, seatBelt, autoHold, parkingBrake, stabilityControl, engineStart,
  autoStop, fuelDoor, differentialLock, bootButton, openParts, childLock, sideWindow, lock, shiftDown, shiftUp, volume, phone,
  voice, airDirection, fan, heatedGlass, laneAssist, recirculation, temperature, climateAuto, climateDual, cooling,
  airConditioning, scrollWheel, arrowPad, displayReturn, back, menu, sourceSwitch, source, playPause, next, previous,
  cruiseResume, cruiseSet, distanceControl, speedLimiter, cruiseControl, driveMode, parking, brake, clutch, accelerator,
  steeringWheelHeating, steering, gear,
};

import { BOOT_BUTTON } from "../../controls";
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
  AIR_DIRECTION, ARROW_PAD, BLIND_SPOT, BRIGHTNESS, CRUISE_RESUME, CRUISE_SET, DIFFERENTIAL_LOCK, DISPLAY_RETURN, DRIVE_MODE,
  SCROLL_WHEEL,
} from "./names";
import {
  arrowPad, back, displayReturn, horn, menu, next, phone, playPause, previous, scrollWheel, source, sourceSwitch, voice, volume,
} from "./steeringWheel";

/** The words in the ID of a control and its drawing. The first match wins, so the order matters. */
export const RULES: [RegExp, Draw][] = [
  [/horn/, horn],
  [/^(?!.*(light|lamp|blinker|turn_signal|indicator|camera)).*mirror/, mirrors],
  [/^(?!.*(washer|light|lamp|lane)).*camera/, camera],
  [/seat_heat|heated_seat/, seatHeating],
  [/(light|lamp)_?washer/, headlampWasher],
  [/rear\w*washer|washer\w*rear/, rearSpray],
  [/washer/, washer],
  [/wiper/, wipers],
  [/fog/, fogLights],
  [BRIGHTNESS, brightness],
  [BLIND_SPOT, blindSpot],
  [/high_?beam|main_?beam/, highBeam],
  [/hazard/, hazardLights],
  [/interior|dome|cabin_light|reading_light/, interiorLight],
  [/light|headlamp|beam/, headlights],
  [/blinker|turn_signal|indicator/, blinkers],
  [/belt/, seatBelt],
  [/(auto|brake)_?hold/, autoHold],
  [/handbrake|parking_brake/, parkingBrake],
  [/traction|stability|(^|_)(esc|esp|asr|tcs)(_|$)/, stabilityControl],
  [/^(?!.*_(off|disabled?)$).*((engine|motor|power|ignition)_(start|stop|button|switch)|start_(engine|button)|^(start|ignition)$)/, engineStart],
  [/auto_stop|start_stop/, autoStop],
  [/(fuel|petrol|diesel|gas|tank)_(filler_|tank_)?(door|flap|lid|cap|filler)|filler_(door|flap|cap)/, fuelDoor],
  [DIFFERENTIAL_LOCK, differentialLock],
  [BOOT_BUTTON, bootButton],
  [/boot|trunk|tailgate|liftgate|bonnet|(^|_)hood/, openParts],
  [/child_?(lock|safety)|window_lock/, childLock],
  // The name "rear_window" alone usually means its heating.
  [/^(?!.*(heat|defrost|demist|defog))(?!rear_window$).*window/, sideWindow],
  [/lock/, lock],
  [/^(?!.*charg).*door/, openParts],
  [/paddle_(left|down)|shift_down/, shiftDown],
  [/paddle_(right|up)|shift_up/, shiftUp],
  [/volume|mute/, volume],
  [/phone|call/, phone],
  [/voice/, voice],
  [AIR_DIRECTION, airDirection],
  [/(^|_)(fan|blower)(_|$)/, fan],
  [/rear_window|defrost|demist|(window|windscreen|windshield)_heat|heated_(window|windscreen|windshield)/, heatedGlass],
  [/lane/, laneAssist],
  [/recirc/, recirculation],
  [/(climate|hvac|cabin|target|set)\w*_temp/, temperature],
  [/(climate|hvac|air_con\w*)_auto(_|$)/, climateAuto],
  [/(climate|hvac|air_con\w*)_(dual|sync)(_|$)/, climateDual],
  [/(^|_)(max_)?cooling(_|$)|frost/, cooling],
  [/^(?!.*(fan|blower)).*(hvac|climate|air_con|(^|_)ac(_|$))/, airConditioning],
  [SCROLL_WHEEL, scrollWheel],
  [ARROW_PAD, arrowPad],
  [DISPLAY_RETURN, displayReturn],
  [/^((steering_)?wheel_|menu_|media_|radio_)?back(_button)?$/, back],
  [/(^|_)menu(_|$)/, menu],
  [/(switch|change|next|cycle)_(\w+_)?source|source_(switch|change|cycle)/, sourceSwitch],
  [/^source|(audio|media|radio|music)_source|(^|_)source_(button|select)/, source],
  [/(^|_)(?<!car_)(play|pause)(_|$)/, playPause],
  [/next/, next],
  [/previous|prev_/, previous],
  [CRUISE_RESUME, cruiseResume],
  [CRUISE_SET, cruiseSet],
  [/adaptive_?cruise|^acc(_|$)|distance_?(control|setting|level)|following_distance/, distanceControl],
  [/limiter|speed_?limit/, speedLimiter],
  [/cruise/, cruiseControl],
  [DRIVE_MODE, driveMode],
  [/park/, parking],
  [/^brake/, brake],
  [/^clutch/, clutch],
  [/^accelerator/, accelerator],
  [/steering\w*heat|heated_steering/, steeringWheelHeating],
  [/steering/, steering],
  [/gear/, gear],
];

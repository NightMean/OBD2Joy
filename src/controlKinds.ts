/** The groups of the control list in Vehicles, in the order of the page. */
export const GROUPS = ["driving", "lights", "comfort", "car"] as const;
type Group = typeof GROUPS[number];
/** The words for the two states of a switch. Without one, a switch is on or off. */
type States = "lock" | "door" | "brake";

/** The buttons for the menus on the steering wheel. A front or rear wheel of the car is not one. */
const ARROW_PAD = /^(?!.*(speed|pressure|ty?re|tire|temp|front|rear)).*(arrow|cursor|d_?pad|nav|navigation|menu|wheel|mfd|display|cluster)_(\w+_)?(up|down|left|right|ok|enter)(_button)?$|(^|_)(arrow_(pad|keys|buttons)|d_?pad)(_|$)|(^|_)(up|down|left|right)_arrow|(^|_)(ok|enter)(_button)?$/;
const SCROLL_WHEEL = /scroll|knurl|roller(?!_?(blind|shade))|thumb_?wheel/;
/** The return button of the display between the gauges. */
const DISPLAY_RETURN = /^((steering_)?wheel_|menu_)?return(_button)?$|(display|cluster|mfd|maxi_?dot|instruments?)_(back|return)/;

const DIFFERENTIAL_LOCK = /(^|_)(e_?)?diff(erential)?_?(\w+_)?lock|lock\w*_diff(erential)?(_|$)/;
const BRIGHTNESS = /brightness|dimmer|(instrument|panel|dash\w*|cluster|gauges?)_(back)?(light|illumination)/;
const BLIND_SPOT = /blind_?spot|(^|_)(bsm|bsd|bcw|bca)(_|$)|side_assist/;
const CRUISE_RESUME = /(^|_)(res|resume)(_|$)/;
const CRUISE_SET = /(^|_)(cruise|acc|limiter)_set(_(button|plus|minus|accel|decel))?$|^set(_(button|plus|minus|accel|decel))?$/;

/** A button that opens the boot. It has no open and closed state of its own. */
const BOOT_BUTTON = /(boot|trunk|tailgate|liftgate|hatch)_(\w+_)?(button|switch|release|opener|handle)|(power|electric|open|close)_(boot|trunk|tailgate|liftgate|hatch)/;

const TARGET = "(windscreen|windshield|face|chest|body|feet|foot|floor|legs?)";

/** The IDs of a control for the air direction, and of a button for one direction. The air mass of the engine is not one. */
const AIR_DIRECTION = new RegExp(`(?<!mass_)air_?(flow(?!_(rate|sensor|mass))|direction|distribution)|(air|fan|vent|blower|climate|hvac)_(to_)?(the_)?${TARGET}|${TARGET}_(air|vents?|blower|fan)(_|$)`);

/** The IDs of a dial for drive or terrain modes, and of a button for one mode. */
const DRIVE_MODE = /(^|_)sport|(drive|driving|terrain)_?(mode|select|profile|program)|^terrain|^(normal|eco|comfort|individual|smart|snow|mud|sand|off_?road)(_mode|_program|_button)?$/;

/**
 * What a control is, from the words in its ID. Profiles come from many people, so the names differ. The first
 * match wins, so the order matters. A kind needs a drawing in `components/icons/drawings.ts`. Without a
 * kind, the icon is a general switch.
 */
const KINDS = [
  ["horn", /horn/, "car"],
  ["mirrors", /^(?!.*(light|lamp|blinker|turn_signal|indicator|camera)).*mirror/, "comfort"],
  ["camera", /^(?!.*(washer|light|lamp|lane)).*camera/, "car"],
  ["seatHeating", /seat_heat|heated_seat/, "comfort"],
  ["headlampWasher", /(light|lamp)_?washer/, "lights"],
  ["rearSpray", /rear\w*washer|washer\w*rear/, "comfort"],
  ["washer", /washer/, "comfort"],
  ["wipers", /wiper/, "comfort"],
  ["fogLights", /fog/, "lights"],
  ["brightness", BRIGHTNESS, "lights"],
  ["blindSpot", BLIND_SPOT, "driving"],
  ["highBeam", /high_?beam|main_?beam/, "lights"],
  ["hazardLights", /hazard/, "lights"],
  ["interiorLight", /interior|dome|cabin_light|reading_light/, "lights"],
  ["headlights", /light|headlamp|beam/, "lights"],
  ["blinkers", /blinker|turn_signal|indicator/, "lights"],
  ["seatBelt", /belt/, "car"],
  ["autoHold", /(auto|brake)_?hold/, "driving"],
  ["parkingBrake", /handbrake|parking_brake/, "driving", "brake"],
  ["stabilityControl", /traction|stability|(^|_)(esc|esp|asr|tcs)(_|$)/, "driving"],
  ["engineStart", /^(?!.*_(off|disabled?)$).*((engine|motor|power|ignition)_(start|stop|button|switch)|start_(engine|button)|^(start|ignition)$)/, "car"],
  ["autoStop", /auto_stop|start_stop/, "car"],
  ["fuelDoor", /(fuel|petrol|diesel|gas|tank)_(filler_|tank_)?(door|flap|lid|cap|filler)|filler_(door|flap|cap)/, "car", "door"],
  ["differentialLock", DIFFERENTIAL_LOCK, "driving"],
  ["bootButton", BOOT_BUTTON, "car"],
  ["openParts", /boot|trunk|tailgate|liftgate|bonnet|(^|_)hood/, "car", "door"],
  ["childLock", /child_?(lock|safety)|window_lock/, "car"],
  // The name "rear_window" alone usually means its heating.
  ["sideWindow", /^(?!.*(heat|defrost|demist|defog))(?!rear_window$).*window/, "comfort"],
  ["lock", /lock/, "car"],
  ["openParts", /^(?!.*charg).*door/, "car", "door"],
  ["shiftDown", /paddle_(left|down)|shift_down/, "driving"],
  ["shiftUp", /paddle_(right|up)|shift_up/, "driving"],
  ["volume", /volume|mute/, "comfort"],
  ["phone", /phone|call/, "comfort"],
  ["voice", /voice/, "comfort"],
  ["airDirection", AIR_DIRECTION, "comfort"],
  ["fan", /(^|_)(fan|blower)(_|$)/, "comfort"],
  ["heatedGlass", /rear_window|defrost|demist|(window|windscreen|windshield)_heat|heated_(window|windscreen|windshield)/, "comfort"],
  ["laneAssist", /lane/, "driving"],
  ["recirculation", /recirc/, "comfort"],
  ["temperature", /(climate|hvac|cabin|target|set)\w*_temp/, "comfort"],
  ["climateAuto", /(climate|hvac|air_con\w*)_auto(_|$)/, "comfort"],
  ["climateDual", /(climate|hvac|air_con\w*)_(dual|sync)(_|$)/, "comfort"],
  ["cooling", /(^|_)(max_)?cooling(_|$)|frost/, "comfort"],
  ["airConditioning", /^(?!.*(fan|blower)).*(hvac|climate|air_con|(^|_)ac(_|$))/, "comfort"],
  ["scrollWheel", SCROLL_WHEEL, "comfort"],
  ["arrowPad", ARROW_PAD, "comfort"],
  ["displayReturn", DISPLAY_RETURN, "comfort"],
  ["back", /^((steering_)?wheel_|menu_|media_|radio_)?back(_button)?$/, "comfort"],
  ["menu", /(^|_)menu(_|$)/, "comfort"],
  ["sourceSwitch", /(switch|change|next|cycle)_(\w+_)?source|source_(switch|change|cycle)/, "comfort"],
  ["source", /^source|(audio|media|radio|music)_source|(^|_)source_(button|select)/, "comfort"],
  ["playPause", /(^|_)(?<!car_)(play|pause)(_|$)/, "comfort"],
  ["next", /next/, "comfort"],
  ["previous", /previous|prev_/, "comfort"],
  ["cruiseResume", CRUISE_RESUME, "driving"],
  ["cruiseSet", CRUISE_SET, "driving"],
  ["distanceControl", /adaptive_?cruise|^acc(_|$)|distance_?(control|setting|level)|following_distance/, "driving"],
  ["speedLimiter", /limiter|speed_?limit/, "driving"],
  ["cruiseControl", /cruise/, "driving"],
  ["driveMode", DRIVE_MODE, "driving"],
  ["parking", /park/, "car"],
  ["brake", /^brake/, "driving"],
  ["clutch", /^clutch/, "driving"],
  ["accelerator", /^accelerator/, "driving"],
  ["steeringWheelHeating", /steering\w*heat|heated_steering/, "comfort"],
  ["steering", /steering/, "driving"],
  ["gear", /gear/, "driving"],
  [null, /charg\w*door|door\w*charg/, "car", "door"],
  [null, /brake|clutch|accelerator|paddle|shift|esc|rpm|speed/, "driving"],
  [null, /heat|condition|track|media|seat|window|(^|_)(source|play)(_|$)/, "comfort"],
] as const satisfies readonly (readonly [string | null, RegExp, Group, States?])[];

export type KindName = NonNullable<typeof KINDS[number][0]>;
interface Kind { name: KindName | null; group: Group; states?: States }

export function kindOf(id: string): Kind {
  const [name, , group, states]: readonly [KindName | null, RegExp, Group, States?] = KINDS.find(([, words]) => words.test(id)) ?? [null, /^/, "car"];
  // The lock of a door or a flap has the states of a lock.
  return { name, group, states: /lock/.test(id) ? "lock" : states };
}

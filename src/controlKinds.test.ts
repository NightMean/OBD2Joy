import { expect, test } from "vitest";
import { kindOf } from "./controlKinds";
import { stateNames } from "./controls";

// Names that contain the words of more than one kind. A new or moved row in the table must not change them.
test.each([
  ["horn", "horn", "car", "On/Off"],
  ["tailgate", "openParts", "car", "Open/Closed"],
  ["tailgate_button", "bootButton", "car", "On/Off"],
  ["boot_lock", "openParts", "car", "Locked/Open"],
  ["driver_door", "openParts", "car", "Open/Closed"],
  ["door_lock", "lock", "car", "Locked/Open"],
  ["fuel_door", "fuelDoor", "car", "Open/Closed"],
  ["charge_door", null, "car", "Open/Closed"],
  ["child_lock", "childLock", "car", "Locked/Open"],
  ["window_lock", "childLock", "car", "Locked/Open"],
  ["differential_lock", "differentialLock", "driving", "Locked/Open"],
  ["parking_brake", "parkingBrake", "driving", "Pulled/Released"],
  ["brake_hold", "autoHold", "driving", "On/Off"],
  ["parking_sensor", "parking", "car", "On/Off"],
  ["rear_window", "heatedGlass", "comfort", "On/Off"],
  ["rear_left_window", "sideWindow", "comfort", "On/Off"],
  ["mirror_heating", "mirrors", "comfort", "On/Off"],
  ["mirror_light", "headlights", "lights", "On/Off"],
  ["headlight_washer", "headlampWasher", "lights", "On/Off"],
  ["rear_washer", "rearSpray", "comfort", "On/Off"],
  ["instrument_brightness", "brightness", "lights", "On/Off"],
  ["steering_wheel_heating", "steeringWheelHeating", "comfort", "On/Off"],
  ["steering_angle", "steering", "driving", "On/Off"],
  ["climate_fan", "fan", "comfort", "On/Off"],
  ["climate_auto", "climateAuto", "comfort", "On/Off"],
  ["ac_button", "airConditioning", "comfort", "On/Off"],
  ["wheel_right", "arrowPad", "comfort", "On/Off"],
  ["front_wheel_left", null, "car", "On/Off"],
  ["wheel_speed_front_left", null, "driving", "On/Off"],
  ["volume_scroll", "volume", "comfort", "On/Off"],
  ["next_source", "sourceSwitch", "comfort", "On/Off"],
  ["cruise_res", "cruiseResume", "driving", "On/Off"],
  ["set_temperature", "temperature", "comfort", "On/Off"],
  ["engine_auto_stop", "autoStop", "car", "On/Off"],
  ["engine_start_stop_button", "engineStart", "car", "On/Off"],
  ["display_mode", null, "car", "On/Off"],
])("%s", (id, name, group, states) => {
  expect(kindOf(id)).toMatchObject({ name, group });
  expect(stateNames(id).join("/")).toBe(states);
});

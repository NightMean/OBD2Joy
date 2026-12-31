/** The buttons for the menus on the steering wheel. A front or rear wheel of the car is not one. */
export const ARROW_PAD = /^(?!.*(speed|pressure|ty?re|tire|temp|front|rear)).*(arrow|cursor|d_?pad|nav|navigation|menu|wheel|mfd|display|cluster)_(\w+_)?(up|down|left|right|ok|enter)(_button)?$|(^|_)(arrow_(pad|keys|buttons)|d_?pad)(_|$)|(^|_)(up|down|left|right)_arrow|(^|_)(ok|enter)(_button)?$/;
export const SCROLL_WHEEL = /scroll|knurl|roller(?!_?(blind|shade))|thumb_?wheel/;
/** The return button of the display between the gauges. */
export const DISPLAY_RETURN = /^((steering_)?wheel_|menu_)?return(_button)?$|(display|cluster|mfd|maxi_?dot|instruments?)_(back|return)/;

export const DIFFERENTIAL_LOCK = /(^|_)(e_?)?diff(erential)?_?(\w+_)?lock|lock\w*_diff(erential)?(_|$)/;
export const BRIGHTNESS = /brightness|dimmer|(instrument|panel|dash\w*|cluster|gauges?)_(back)?(light|illumination)/;
export const BLIND_SPOT = /blind_?spot|(^|_)(bsm|bsd|bcw|bca)(_|$)|side_assist/;
export const CRUISE_RESUME = /(^|_)(res|resume)(_|$)/;
export const CRUISE_SET = /(^|_)(cruise|acc|limiter)_set(_(button|plus|minus|accel|decel))?$|^set(_(button|plus|minus|accel|decel))?$/;

const TARGET = "(windscreen|windshield|face|chest|body|feet|foot|floor|legs?)";

/** The IDs of a control for the air direction, and of a button for one direction. The air mass of the engine is not one. */
export const AIR_DIRECTION = new RegExp(`(?<!mass_)air_?(flow(?!_(rate|sensor|mass))|direction|distribution)|(air|fan|vent|blower|climate|hvac)_(to_)?(the_)?${TARGET}|${TARGET}_(air|vents?|blower|fan)(_|$)`);

/** The IDs of a dial for drive or terrain modes, and of a button for one mode. */
export const DRIVE_MODE = /(^|_)sport|(drive|driving|terrain)_?(mode|select|profile|program)|^terrain|^(normal|eco|comfort|individual|smart|snow|mud|sand|off_?road)(_mode|_program|_button)?$/;

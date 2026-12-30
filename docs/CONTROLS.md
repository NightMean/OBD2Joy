# Map and test controls

## Use a layout for each game

A layout holds the keys and controller buttons for one game. The app starts with **My layout**. Open the layout menu at the top of the **Dashboard** or in **Controls** to add, duplicate, rename or delete a layout. A duplicate is useful for a second game with similar keys.

The app uses the selected layout for every car. Keys for a control that the current car does not have are ignored.

## Choose a key for a control

1. Open **Controls** and select a control. On the **Dashboard**, you can also select the control itself or the key below or beside it.
2. For a key, select **Keyboard**, then **Click to record a key**, and press the key. For a controller button, stick or trigger, select **Controller** and choose it. **Clear** removes the choice.

A yellow border shows that a button already has a control. Move the mouse over it to see which one.

The app cannot record Escape, the Windows key and media keys. On Windows, it also cannot record Enter on the number pad.

A pedal can send two keys at the same time, for example a trigger and a key. Set the first key, then use **Second key** in **Controls**.

The app saves each change immediately. The mark **Another control uses the same key** shows a key that is used twice.

- **Steering and pedals** can follow a controller stick or trigger, or press keys. A controller gives gradual movement. A stick covers both directions of the steering. With triggers, one is for the left side and one for the right side. A key is only on or off, and **Pressed from** sets the point where it is pressed.
- **A switch, a dial or a gear lever** has one key for each state or position, for example **Locked** and **Open**. The key is pressed briefly when the state starts. Leave a state empty if it needs no key. The game must support a key for each state.
  - **Hold the key while the state lasts** keeps the key pressed until the state changes. Use it if the game needs that, for example for a gear lever where a released key means neutral.
  - **Each change** presses one key briefly for every new state. Use it if one key in the game switches something on and off, or goes to the next position. A fast turn over more than one position can count as one change.

The [page of your car](VEHICLES.md) and the text below a control explain special behavior, for example a button that also locks the doors.

### Dead zone and response

**Dead zone** is the small movement around the center, or at the start of a pedal, that the game ignores. **Response** makes the start of the movement softer or stronger. The graph shows the result.

## Calibrate the steering and pedals

On the **Dashboard**, select the wheel or a pedal, then select **Calibrate**. In **Controls**, select the pencil next to the value. The control must follow a stick or trigger, and the game output must be off. Without the car, you can only type the values or drag the marks.

- **Wheel:** Set the angle that gives full steering in the game. The default is 180° to each side for most cars. With 90°, a quarter turn is enough. Turn the wheel to this angle and let it go, type the angle, or drag the mark on the bar. For a different angle on each side, turn on **Set each side separately**. Then select **Save**. A smaller angle needs less turning but makes the steering more sensitive.
- **Pedals:** Press each pedal as hard as you want for 100% in the game. The window shows how hard you press now, and the value for 100%, in the unit of the car, for example bar. If you pressed too hard, type a lower value or drag the mark on the bar. Then select **Save**. A pedal that you do not change keeps its range.

The app saves the calibration for each car and uses it with every layout. **Reset to default** puts the default values back. Save the window to keep them. Keys do not use these ranges.

## Test before you play

The preview shows the readings and the keys, and sends nothing to the game. If the layout uses a controller, the game can already see it, but it does not move. You can start the game before or after you enable the output. When every control moves the correct indicator, select **Enable game output**. **Stop output** returns to the preview and keeps the controller connected. **Disconnect** removes the controller and closes the connection to the car. If the adapter reconnects after an error, check the controls and enable the output again.

## If the game sees no controller

Connect the car before you start the game, because some games look for a controller only at their start. Other games and remote-play software, such as Parsec, find a controller only after a button press. Enable the output, select **Press A in the game**, then switch to the game or the remote window before the countdown ends. **Settings → Wait before pressing A** gives you more time.

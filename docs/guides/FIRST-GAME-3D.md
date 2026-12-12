# Your first 3D game — catch the falling ball

No code needed. You will drop a ball with real physics, move a box with the arrow keys and catch it.

Open the editor: **https://sukrudurak.github.io/roar-engine/editor/** and press **New** → **3D: Empty world**.

![A new 3D world: ground, sky and a box](img/3d-1-world.jpg)

## How to look round

- **Drag** in the view to look round, **scroll** to zoom.
- **Click** an object to select it. Then use the handles: **Move (W)**, **Turn (E)** or **Size (R)**.
- In 3D, sizes are in **metres** and **y is up**. x is left and right, z is towards you and away.

## 1. Add a falling ball

1. In **Objects** press **Ball**. Name it `Ball`.
2. Set **x** `0` and **y** `5` (5 metres up).
3. Tick **Real 3D physics**. It will fall when the game starts.

![The ball, 5 m up, with physics](img/3d-2-ball.jpg)

## 2. Let the ground catch things

Select **Ground** (in the list) and tick **Real 3D physics**. The ground never moves, but now things land on it.

## 3. Try the handles

Select the **Box** and press **E** (Turn): drag a ring to turn it. **W** moves it, **R** changes its size.

![The turn handles on the box](img/3d-3-handles.jpg)

## 4. Move the box and catch the ball (events)

Open **Events** and press **Add event** three times:

| When | Do |
|---|---|
| Key `left` is held down | Add `-0.1` to `Box` `x` |
| Key `right` is held down | Add `0.1` to `Box` `x` |
| `Box` touches `Ball` | Show `You caught it!` at the `middle` |

![The three events](img/3d-4-events.jpg)

## 5. Play

Press **Play**. The ball falls onto the box: *You caught it!* Move the box away with the arrow keys and press
**Stop**, then **Play** again to try to miss it.

![Playing: You caught it!](img/3d-5-play.jpg)

## 6. Choose where the game camera looks

In the Scene view, look round until it looks right, then press **Game camera** (top right). In the inspector
(with nothing selected) you can also make the camera **follow an object** or let the player **turn it with the mouse**.

## Next steps

- Make it a real game: open **New → 3D: Ball Catch** (balls fall every second, made only with events) or
  **3D: Coin Run** (a walking hero, made with scripts).
- Bring in your own character: make one on [Roar Create](https://sukrudurak.github.io/roar-engine/create.html),
  then drop the `.glb` into **Assets** and drag it into the world. Choose its animation (`Idle`, `Walk`, `Wave`).
- Change the **Sky** (time of day, clouds) with nothing selected.
- **Export** works for 3D too: web game, one HTML file, phone and desktop apps, Moodle.

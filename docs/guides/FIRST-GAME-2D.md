# Your first 2D game — a jump-and-collect game in 10 minutes

No code needed. You will make a player who runs and jumps, a floor, a coin to collect and a score.

Open the editor: **https://sukrudurak.github.io/roar-engine/editor/** (Chrome, Edge, Firefox or Safari).

## 1. Start a new game

Press **New** and choose **Empty**. (The other cards are ready games you can open and change.)

![The New game window](img/2d-1-new.jpg)

## 2. Make the player

1. In **Objects** (left), press **Box**.
2. On the right, change **Name** to `Player`, **x** to `200`, **y** to `300`, **Width** to `40` and **Height** to `56`.
3. In **Behaviours** choose **Platformer (run and jump)**. Now the arrow keys run and the up arrow (or Space) jumps.

![The player with the Platformer behaviour](img/2d-2-player.jpg)

> **Tip:** in 2D, x goes right and **y goes down**. The game screen is 960 × 540.

## 3. Make the floor

1. Press **Box** again. Name it `Floor`.
2. Set **x** `480`, **y** `510`, **Width** `960`, **Height** `60`.
3. In **Tags** write `solid`. Things with the tag *solid* stop the player falling through.

![The floor with the tag solid](img/2d-3-floor.jpg)

## 4. Add a coin

Press **Ball**. Name it `Coin`, set **x** `600`, **y** `450`, **Radius** `16`, and give it the tag `coin`.

## 5. Make the coin collectable (events)

Open the **Events** tab. Events read like sentences: *When* something happens → *Do* something.

1. Press **+ Variable** and call it `score`.
2. Press **Add event**. In **+ condition** choose **Object touches object**: `Player` touches `#coin`.
3. In **+ action** choose **Destroy** `#coin`, then **Add to a variable**: add `1` to `score`.

![The event: Player touches #coin → Destroy #coin, Add 1 to score](img/2d-4-events.jpg)

> `#coin` means *every object with the tag coin*, so one event works for all your coins.

## 6. Play

Press **Play** (or Ctrl + Enter). Run right into the coin. Press **Stop** (or Esc) to go back to editing.

![Playing the game](img/2d-5-play.jpg)

## 7. Share it

Press **Export**. **Web game (.zip)** works on itch.io and any website, **One HTML file** is easy to email,
and there are phone and desktop apps and Moodle packages too.

![The Export window](img/2d-6-export.jpg)

## Next steps

- Copy the coin (select it, **Ctrl + D**) and put copies around the level.
- Add text that shows the score: add **Text**, tick **Fixed to screen**, then an event action **Set text** to `Score: {score}`.
- Try **Describe it (AI)** on the Events tab: write what should happen in plain English.
- Open the **Platformer** or **Fruit Catcher** templates to see bigger games.
- Ready for code? Every object has a **Script** box (Roar.js): see the [project format](../PROJECT-FORMAT.md#scripts-roarjs).

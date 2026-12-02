// The easter eggs on pages outside the app (Terms, Privacy, the 404 page).
import { initFun, initGame } from "./fun.js";

initFun();
const game = document.querySelector(".catch-game");
if (game) {
  initGame(game);
}

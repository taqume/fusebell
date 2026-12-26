/** Moves money across the scene, so that a visitor sees where it goes and what stops it. */

const FLIGHT_MS = 620;
const RETURN_MS = 480;

const middle = (element: Element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2 };
};

/**
 * Sends a coin between two elements of the stage. `land` runs when it arrives. A coin that hits a
 * gate falls back to where it came from.
 */
export async function fly(
  stage: HTMLElement,
  { text, from, to, gate }: { text: Node; from: Element; to: Element; gate?: Element | undefined },
  land: () => void,
): Promise<void> {
  const coin = document.createElement("i");
  coin.className = "coin";
  coin.ariaHidden = "true";
  coin.append(text);
  stage.append(coin);
  const home = middle(stage);
  const at = (element: Element, lift = 0) => {
    const { x, y } = middle(element);
    return `translate(${x - home.x}px, ${y - home.y + lift}px)`;
  };
  try {
    await coin.animate(
      [
        { transform: `${at(from)} scale(0.6)`, opacity: 0 },
        { transform: `${at(from, -8)} scale(1.1)`, opacity: 1, offset: 0.2 },
        { transform: `${at(gate ?? to)} scale(1)`, opacity: 1 },
      ],
      { duration: FLIGHT_MS, easing: "cubic-bezier(0.5, 0, 0.75, 0.4)", fill: "forwards" },
    ).finished;
    land();
    if (gate) {
      await coin.animate(
        [
          { transform: at(gate), easing: "cubic-bezier(0.1, 0.7, 0.3, 1)" },
          { transform: `${at(from)} scale(0.9)`, opacity: 1, offset: 0.75 },
          { transform: `${at(from)} scale(0.6)`, opacity: 0 },
        ],
        { duration: RETURN_MS, fill: "forwards" },
      ).finished;
    }
  } catch {
    // Another step has removed the coin.
  }
  coin.remove();
}

export const clearCoins = (stage: HTMLElement) => {
  for (const coin of stage.querySelectorAll(".coin")) {
    for (const flight of coin.getAnimations()) flight.cancel();
    coin.remove();
  }
};

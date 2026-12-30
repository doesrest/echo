const PACE = 1400;

function setUp(replay) {
  const panels = [...replay.querySelectorAll("[data-step]")];
  const bars = [...replay.querySelectorAll("[data-bar]")];
  const moments = [...replay.querySelectorAll("[data-moment]")];
  const slider = replay.querySelector("input[type=range]");
  const play = replay.querySelector("[data-play]");
  let current = 0;
  let timer;

  const show = (index) => {
    current = Math.min(Math.max(index, 0), panels.length - 1);
    panels.forEach((panel, position) => (panel.hidden = position !== current));
    bars.forEach((bar, position) => bar.classList.toggle("now", position === current));
    moments.forEach((moment, position) => moment.toggleAttribute("aria-current", position === current));
    moments[current].scrollIntoView({ block: "nearest", inline: "nearest" });
    slider.value = current;
  };

  const stop = () => {
    clearInterval(timer);
    timer = undefined;
    replay.classList.remove("playing");
    play.setAttribute("aria-label", "Play");
  };

  const start = () => {
    if (current === panels.length - 1) show(0);
    replay.classList.add("playing");
    play.setAttribute("aria-label", "Pause");
    timer = setInterval(() => {
      if (!replay.isConnected || current === panels.length - 1) return stop();
      show(current + 1);
    }, PACE);
  };

  const go = (index) => {
    stop();
    show(index);
  };

  play.addEventListener("click", () => (timer ? stop() : start()));
  replay.querySelector("[data-back]").addEventListener("click", () => go(current - 1));
  replay.querySelector("[data-next]").addEventListener("click", () => go(current + 1));
  slider.addEventListener("input", () => go(Number(slider.value)));
  bars.forEach((bar, position) => bar.addEventListener("click", () => go(position)));
  moments.forEach((moment, position) => moment.addEventListener("click", () => go(position)));
  document.addEventListener("keydown", ({ key, target }) => {
    if (target.matches("input, textarea, select") || !replay.isConnected) return;
    if (key === "ArrowLeft") go(current - 1);
    if (key === "ArrowRight") go(current + 1);
  });
  show(Number(replay.dataset.start));
}

document.querySelectorAll("[data-replay]").forEach(setUp);

import { countWords } from "../src/core/text";

const text = document.querySelector<HTMLElement>("#demo-text")!;
const count = document.querySelector<HTMLOutputElement>("#demo-count")!;
const control = document.querySelector<HTMLElement>(".demo .segmented")!;

function showCount() {
  count.value = `${countWords(text.querySelector("p")!.innerText)} words`;
}

function setDepth(depth: string) {
  control.style.setProperty("--index", depth);
  const change = () => {
    text.dataset.depth = depth;
    showCount();
  };
  // Older browsers simply switch without the cross-fade.
  if (document.startViewTransition) document.startViewTransition(change);
  else change();
}

control.addEventListener("change", (event) => setDepth((event.target as HTMLInputElement).value));
// A reload can restore a different choice than the markup's default.
setDepth(control.querySelector<HTMLInputElement>(":checked")!.value);

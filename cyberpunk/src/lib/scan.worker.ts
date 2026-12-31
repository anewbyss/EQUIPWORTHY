import { match, pack, type Pixels, type Pose, type Prints } from "./scan";

/** Matching takes a fraction of a second, so it runs away from the page to keep the camera smooth. */
export type ScanJob = { prints: [number, Float32Array][] } | { im: Pixels; guess: Pose; loose: boolean };
const list: [number, Float32Array][] = [];
let prints: Prints = pack(list);
self.onmessage = (e: MessageEvent<ScanJob>) => {
  if ("prints" in e.data) { list.push(...e.data.prints); prints = pack(list); }
  else self.postMessage(match(e.data.im, prints, e.data.guess, e.data.loose));
};

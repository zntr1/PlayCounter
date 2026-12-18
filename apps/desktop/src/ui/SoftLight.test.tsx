// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SoftLight } from "./SoftLight";

let container: HTMLDivElement;
let root: Root;
let finish: { load: () => void; fail: () => void };
let known: boolean;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  known = false;
  vi.stubGlobal(
    "Image",
    class {
      src = "";
      naturalWidth = 600;
      naturalHeight = 900;
      get complete() {
        return known;
      }
      decode() {
        return new Promise<void>((resolve, reject) => {
          finish = { load: resolve, fail: () => reject(new Error("broken")) };
        });
      }
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const canvas = () => container.querySelector("canvas")!;
const show = (props: { onLoad?: () => void; onError?: () => void } = {}) =>
  act(async () =>
    root.render(<SoftLight src="/a.jpg" blur={64} colors="" {...props} />),
  );

it("stays unpainted until the picture has loaded, then fades in", async () => {
  const onLoad = vi.fn();
  await show({ onLoad });
  expect(canvas().hasAttribute("data-painted")).toBe(false);
  expect(onLoad).not.toHaveBeenCalled();
  await act(async () => finish.load());
  expect(canvas().getAttribute("data-painted")).toBe("");
  expect(onLoad).toHaveBeenCalledTimes(1);
});

it("shows a picture the webview already has at once", async () => {
  known = true;
  await show();
  expect(canvas().getAttribute("data-painted")).toBe("at-once");
});

it("stays unpainted and says so when the picture is broken", async () => {
  const onError = vi.fn();
  await show({ onError });
  await act(async () => finish.fail());
  expect(canvas().hasAttribute("data-painted")).toBe(false);
  expect(onError).toHaveBeenCalledTimes(1);
});

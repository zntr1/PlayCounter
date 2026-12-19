import { expect, it, vi } from "vitest";
import { requestPreview } from "./previewQueue";

it("bounds workers, shares requests, and discards queued previews on close", async () => {
  let complete!: (result: string) => void;
  const held = new Promise<string>((resolve) => {
    complete = resolve;
  });
  const make = vi.fn(() => held);
  const receive = vi.fn();
  const cancel = Array.from({ length: 20 }, (_, i) =>
    requestPreview("photo" + i, make, receive),
  );
  const duplicate = vi.fn();
  requestPreview("photo0", make, duplicate);
  expect(make).toHaveBeenCalledTimes(3);
  for (const unsubscribe of cancel) unsubscribe?.();
  complete("preview");
  await vi.waitFor(() => expect(duplicate).toHaveBeenCalledWith("preview"));
  expect(receive).not.toHaveBeenCalled();
  expect(make).toHaveBeenCalledTimes(3);

  requestPreview("photo0", make, receive);
  expect(receive).toHaveBeenCalledWith("preview");
  expect(make).toHaveBeenCalledTimes(3);
  requestPreview("photo0|updated", make, receive);
  expect(make).toHaveBeenCalledTimes(4);
});

// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { VISIT_STORAGE_KEY } from "@playcounter/core/account/visitFlag";
import { invoke } from "@tauri-apps/api/core";
import {
  deleteLinkedMediaFile,
  loadLinkedMedia,
  useLinkedMedia,
} from "./media";
import {
  deleteScreenshot,
  loadScreenshots,
  takeScreenshot,
} from "./screenshots";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (path: string) => path,
}));

afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  useLinkedMedia.setState(useLinkedMedia.getInitialState(), true);
});

it("denies reads, capture and mutations even for the same game as the owner", async () => {
  localStorage.setItem(VISIT_STORAGE_KEY, "{}");
  await loadLinkedMedia();
  await loadScreenshots();
  await takeScreenshot();
  await expect(
    deleteLinkedMediaFile("igdb:1", "owner/clip.mp4"),
  ).rejects.toThrow();
  await expect(deleteScreenshot("owner/picture.jpg")).rejects.toThrow();
  expect(invoke).not.toHaveBeenCalled();
  localStorage.removeItem(VISIT_STORAGE_KEY);
  await loadLinkedMedia();
  expect(invoke).toHaveBeenCalledWith("media_list_all");
});

it("drops a pending owner media response when a visit starts", async () => {
  vi.mocked(invoke).mockImplementationOnce(async () => {
    localStorage.setItem(VISIT_STORAGE_KEY, "{}");
    return { foldersByGame: { "igdb:1": [{ path: "owner/files" }] } };
  });
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await loadLinkedMedia();
    expect(useLinkedMedia.getState().foldersByGame).toEqual({});
  } finally {
    errors.mockRestore();
  }
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock, getVersionMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  getVersionMock: vi.fn(async () => "1.8.2"),
}));

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (value: string) => value,
  invoke: invokeMock,
}));
vi.mock("@tauri-apps/api/app", () => ({
  getVersion: getVersionMock,
}));

import { useAppStore } from "./store";
import { checkBackendHealth } from "./tracker";

const installUuid = "11111111-1111-4111-8111-111111111111";
const apiEndpoint = "https://api.playcounter.test";

describe("install presence appVersion install-source suffix", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    getVersionMock.mockReset();
    getVersionMock.mockResolvedValue("1.8.2");
    useAppStore.setState(useAppStore.getInitialState(), true);
    useAppStore.setState({
      installUuid,
      installPresenceMarker: null,
      settings: { ...useAppStore.getState().settings, apiEndpoint },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function stubFetch() {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) => {
        if (String(input).endsWith("/health")) {
          return {
            ok: true,
            status: 200,
            statusText: "OK",
            json: async () => ({ ok: true }),
          } as Response;
        }
        return { ok: true, status: 204, statusText: "No Content" } as Response;
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("reports -standalone for direct installs", async () => {
    invokeMock.mockResolvedValue("direct");
    const fetchMock = stubFetch();

    await checkBackendHealth();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
      installUuid,
      appVersion: "1.8.2-standalone",
    });
  });

  it("reports -steam even before the store installSource updates", async () => {
    invokeMock.mockResolvedValue("steam");
    expect(useAppStore.getState().installSource).toBe("direct");
    const fetchMock = stubFetch();

    await checkBackendHealth();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
      installUuid,
      appVersion: "1.8.2-steam",
    });
  });
});

import { describe, expect, it } from "vitest";
import type { Report } from "../model";
import {
  activateSensmapShare,
  retrySensmapShare,
  SENS_MAP_SHARE_DISABLED_NOTE,
  watchSensmapShare,
  type CloudDeps,
  type ShareView,
} from "./cloud-share";

function memoryStorage() {
  const data = new Map<string, string>();
  let writes = 0;
  return {
    data,
    get writes() {
      return writes;
    },
    storage: {
      getItem(key: string) {
        return data.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        writes += 1;
        data.set(key, value);
      },
    },
  };
}

function cloudDeps(storage: CloudDeps["storage"], calls: string[]) {
  const fetchImpl: typeof fetch = async (input) => {
    calls.push(String(input));
    return new Response("{}", { status: 500 });
  };
  return {
    storage,
    fetch: fetchImpl,
    location: { hostname: "localhost", origin: "http://localhost:5173" },
    schedule: () => setTimeout(() => {}, 0),
    clear: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
  } satisfies CloudDeps;
}

const report = { id: "report-synthetic", createdAt: "2026-12-12T01:02:03.000Z" } as Report;

describe("云端分享止损", () => {
  it("结果页查看不发起云端 POST", () => {
    const mem = memoryStorage();
    const calls: string[] = [];
    let view: ShareView | undefined;

    const handle = watchSensmapShare(
      { nickname: "林深", getReport: () => report },
      (next) => {
        view = next;
      },
      cloudDeps(mem.storage, calls),
    );

    expect(handle.key).toContain("sensmap:");
    expect(calls).toEqual([]);
    expect(mem.writes).toBe(0);
    expect(view).toEqual({ saving: false, note: SENS_MAP_SHARE_DISABLED_NOTE, url: "", failed: false });
  });

  it("分享点击不 POST，也不生成或保存链接", async () => {
    const mem = memoryStorage();
    const calls: string[] = [];
    let view: ShareView | undefined;
    const cloud = cloudDeps(mem.storage, calls);
    const handle = watchSensmapShare({ nickname: "林深", getReport: () => report }, (next) => {
      view = next;
    }, cloud);

    await activateSensmapShare(handle.key, cloud);

    expect(calls).toEqual([]);
    expect(mem.writes).toBe(0);
    expect(mem.data.size).toBe(0);
    expect(view?.url).toBe("");
    expect(view?.note).toBe(SENS_MAP_SHARE_DISABLED_NOTE);
  });

  it("失败重试入口不 POST，也不写入待处理队列", () => {
    const mem = memoryStorage();
    const calls: string[] = [];
    const cloud = cloudDeps(mem.storage, calls);

    retrySensmapShare("legacy-sensmap-key", cloud);

    expect(calls).toEqual([]);
    expect(mem.writes).toBe(0);
    expect(mem.data.size).toBe(0);
  });
});

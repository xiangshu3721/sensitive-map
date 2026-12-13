import type { Report } from "../model";
import { sensmapNickname } from "./cloud-payload";
import { sensmapOrderKey, type KeyValueStorage } from "./cloud-client";

export type ShareView = { saving: boolean; note: string; url: string; failed: boolean };

export const SENS_MAP_SHARE_DISABLED_NOTE = "云端分享暂不可用，请用“导出图片”保存到本机。";

export type CloudDeps = {
  storage: KeyValueStorage;
  fetch: typeof fetch;
  location: { hostname?: string; origin?: string };
  schedule: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clear: (id: ReturnType<typeof setTimeout>) => void;
  writeClipboard?: (text: string) => Promise<void>;
};

export function sensmapShareKey(nickname: string, report: Pick<Report, "id" | "createdAt">) {
  return sensmapOrderKey(sensmapNickname(nickname), report.id, report.createdAt);
}


export function watchSensmapShare(
  input: { nickname: string; getReport: () => Report | null | undefined },
  onView: (view: ShareView) => void,
  extra?: Partial<CloudDeps>,
) {
  void extra;
  const nickname = sensmapNickname(input.nickname) || String(input.nickname || "");
  let report: Report | null | undefined;
  try {
    report = input.getReport();
  } catch {
    report = null;
  }
  const key = report ? sensmapShareKey(nickname, report) : sensmapOrderKey(sensmapNickname(nickname), "", "");
  onView({ saving: false, note: SENS_MAP_SHARE_DISABLED_NOTE, url: "", failed: false });
  return {
    key,
    stop() {},
  };
}

export function retrySensmapShare(key: string, extra?: Partial<CloudDeps>) {
  void key;
  void extra;
}

export async function activateSensmapShare(key: string, extra?: Partial<CloudDeps>) {
  void key;
  void extra;
}

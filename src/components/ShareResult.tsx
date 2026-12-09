import { useEffect, useRef, useState } from "react";
import type { Report } from "../model";
import { activateSensmapShare, retrySensmapShare, watchSensmapShare, type ShareView } from "../lib/cloud-share";
import { CLOUD_SHARE_SCOPES } from "../lib/cloud-payload";
import { kit } from "../lib/records";
import { useSession } from "../session/context";
import { MENTOR_READ_AUTHORIZATION } from "../model";

function readNickname(fallback?: string) {
  try {
    const fromKit = kit()?.nick.get();
    if (fromKit) return fromKit;
  } catch {
    /* 没有结果工具时仍用会话里的昵称。 */
  }
  return fallback || "";
}

export function ShareResult({ report }: { report: Report }) {
  const { session, patch } = useSession();
  const nickname = readNickname(session.nick);
  const cloudConsent = session.consent.cloudShare;
  const reportRef = useRef(report);
  reportRef.current = report;
  const [view, setView] = useState<ShareView>({ saving: false, note: "", url: "", failed: false });
  // 分享 key 必须用 watch 返回的规范化 key（昵称经 sensmapNickname 清洗后）。
  // 自己另算一份的话，两边 key 一旦不一致，"分享结果"/"重试"按钮会静默失效。
  const keyRef = useRef("");

  useEffect(() => {
    const handle = watchSensmapShare({ nickname, getReport: () => reportRef.current, consent: cloudConsent }, setView);
    keyRef.current = handle.key;
    return handle.stop;
  }, [nickname, report.id, report.createdAt, cloudConsent?.at]);

  const busy = view.saving && !view.url;
  const warn = Boolean(view.note && view.note !== "链接已复制" && view.note !== "链接生成中");
  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          checked={Boolean(cloudConsent?.agreed)}
          onChange={(event) => {
            if (event.target.checked) {
              patch((item) => ({
                ...item,
                consent: {
                  ...item.consent,
                  cloudShare: { agreed: true, at: new Date().toISOString(), scopes: [...CLOUD_SHARE_SCOPES] },
                },
              }));
            } else {
              patch((item) => ({ ...item, consent: { ...item.consent, cloudShare: null } }));
            }
          }}
        />
        <span>我同意把本次作答、情境选择和分数保存到云端，并生成分享链接。</span>
      </label>
      <p className="meta selection-hint" data-mentor-read-status={MENTOR_READ_AUTHORIZATION.status}>
        导师阅读授权：当前未启用，不包含在普通分享授权中。
      </p>
      {!cloudConsent?.agreed && <p className="meta selection-hint">勾选同意后，点击“分享结果”才会上传。</p>}
      <button type="button" className="btn" disabled={!cloudConsent?.agreed || busy} aria-busy={busy || undefined} onClick={() => void activateSensmapShare(keyRef.current)}>
        分享结果
      </button>
      {cloudConsent?.agreed && view.failed && !busy && (
        <button type="button" className="btn ghost" onClick={() => retrySensmapShare(keyRef.current)}>
          重试
        </button>
      )}
      {view.note && (
        <p className={warn ? "meta share-note warn" : "meta share-note"} role="status">
          {view.note}
        </p>
      )}
    </>
  );
}

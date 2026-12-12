import type { Report } from "../model";

export function ShareResult({ report }: { report: Report }) {
  void report;
  return (
    <p className="meta share-note" role="status">
      云端分享暂不可用；结果不会上传，请用“导出图片”保存到本机。
    </p>
  );
}

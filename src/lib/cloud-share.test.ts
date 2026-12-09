import { describe, expect, it } from "vitest";
import { QUESTIONS } from "../content/bank";
import { CONSENT_VERSION } from "../content/versions";
import { buildReport, type ReportInput } from "../logic/report";
import { pickScenarios } from "../logic/select";
import { scoreAnswers } from "../logic/score";
import type { Answer, DimId, Likert, QuestionId, Report } from "../model";
import { MENTOR_READ_AUTHORIZATION } from "../model";
import { ASSESSMENT_CLOUD_CONFIG, LINKS_KEY, parseShareLink, PENDING_KEY } from "./cloud-client";
import { ASSESSMENT_ID, ASSESSMENT_VERSION, buildSensmapResult, CLOUD_SHARE_SCOPES, CONSENT_ID } from "./cloud-payload";
import { activateSensmapShare, retrySensmapShare, sensmapShareKey, watchSensmapShare, type CloudDeps, type ShareView } from "./cloud-share";

const NARRATIVE = "NARRATIVE_SECRET_9f3c 自述不要上传";
const CLOUD_CONSENT = { agreed: true as const, at: "2026-10-24T09:01:00+08:00", scopes: [...CLOUD_SHARE_SCOPES] as typeof CLOUD_SHARE_SCOPES };

function liveReport(): Report {
  const answers = Object.fromEntries(QUESTIONS.map((item) => [item.id, 2])) as Record<QuestionId, Answer>;
  answers.F01 = 4;
  const impact = { F: 1, R: 2, E: 3, M: 1 } as Record<DimId, Likert>;
  const scored = scoreAnswers(answers);
  const picks = pickScenarios(scored.subs).picks;
  const input: ReportInput = {
    id: "report-live",
    answers,
    impact,
    scenarioAnswers: picks.map((item) => ({ questionId: item.question.id, optionId: "B" })),
    choice: "E",
    narrative: NARRATIVE,
    createdAt: "2026-10-24T01:02:03.000Z",
  };
  return buildReport(input);
}

/** 与本地历史 rk.v1.sensmap 一样，只留能画长图的摘要。 */
function historyShape(report: Report) {
  return {
    productName: report.productName,
    questionBankVersion: report.questionBankVersion,
    ruleVersion: report.ruleVersion,
    createdAt: report.createdAt,
    summary: report.summary,
    dimensions: report.dimensions,
    topic: report.topic,
    patterns: report.patterns,
    clue: report.clue,
    helpNotice: report.helpNotice,
    anomalies: report.anomalies,
    boundary: report.boundary,
  };
}

function memoryStorage() {
  const data = new Map<string, string>();
  const reads: string[] = [];
  return {
    reads,
    data,
    storage: {
      getItem(key: string) {
        reads.push(key);
        return data.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        data.set(key, value);
      },
    },
  };
}

function deps(storage: CloudDeps["storage"], fetchImpl: typeof fetch, extra: Partial<CloudDeps> = {}): Partial<CloudDeps> {
  return {
    storage,
    fetch: fetchImpl,
    location: { hostname: "localhost", origin: "http://localhost:5173" },
    schedule: () => {
      const id = setTimeout(() => {}, 0);
      (id as unknown as { unref?: () => void }).unref?.();
      return id;
    },
    clear() {},
    ...extra,
  };
}

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("云端结果", () => {
  it("没有真实云端分享同意时不生成上传体", () => {
    const report = liveReport();
    expect(buildSensmapResult({
      report,
      nickname: "林深",
      reportId: "rpt_abcdefghijk",
      clientSubmissionId: "sub_abcdefghijklmnop",
      completedAt: "2026-10-24T09:02:03+08:00",
    })).toBeNull();
  });

  it("用当场的分数卡，不重算，也不带自述和页面同意书版本", () => {
    const report = liveReport();
    const original = report.scores.dimensions[0]?.score;
    report.scores.dimensions[0]!.score = 7;
    report.scores.subs[0]!.score = 7;
    const payload = buildSensmapResult({
      report,
      nickname: `  ${"林深".repeat(6)}尾  `,
      reportId: "rpt_abcdefghijk",
      clientSubmissionId: "sub_abcdefghijklmnop",
      completedAt: "2026-10-24T09:02:03+08:00",
      consent: CLOUD_CONSENT,
    });
    expect(payload).not.toBeNull();
    expect(payload!.assessmentId).toBe(ASSESSMENT_ID);
    expect(payload!.assessmentVersion).toBe(ASSESSMENT_VERSION);
    expect(payload!.nickname).toBe("林深".repeat(6));
    expect(payload!.extensionData.consent.version).toBe(CONSENT_ID);
    expect(payload!.extensionData.consent.agreed).toBe(true);
    // 服务端拒收 extensionData.versions 这个额外字段（2026-12-01 实测 422），所以不再上传；
    // 版本号仍在 viewModel 的 Report 字段里。
    expect(Object.hasOwn(payload!.extensionData, "versions")).toBe(false);
    // 作答速度标记两处一致：quality.rushed 与 viewModel.rushed 都是 false，否则服务端拒收。
    expect(payload!.extensionData.quality).toEqual({ rushed: false });
    expect(payload!.reportContent.viewModel.rushed).toBe(false);
    expect(payload!.extensionData.score.dimensions[0]?.score).toBe(7);
    expect(payload!.extensionData.score.subs[0]?.score).toBe(7);
    expect(original).not.toBe(7);
    expect(payload!.reportContent.viewModel.scores.dimensions[0]?.score).toBe(7);
    expect(payload!.reportContent.viewModel.summary).toBe(report.summary);
    expect(payload!.reportContent.viewModel.topic).toEqual(report.topic);
    expect(payload!.reportContent.viewModel.patterns).toEqual(report.patterns);
    expect(payload!.reportContent.viewModel.answers).toEqual(report.answers);
    expect(payload!.reportContent.viewModel.scenarioAnswers).toEqual(report.scenarioAnswers);
    expect(payload!.reportContent.viewModel.dimensions.map((item) => item.id)).toEqual(["F", "R", "E", "M"]);
    expect(payload!.dimensions.some((item) => item.id === "F1")).toBe(true);
    expect(payload!.source.resultKitId).toBe("sensmap");
    expect(Object.hasOwn(payload!.reportContent.viewModel, "narrative")).toBe(false);
    const packed = JSON.stringify(payload);
    expect(packed).not.toContain(NARRATIVE);
    expect(packed).not.toContain(CONSENT_VERSION);
    expect(packed).not.toContain("rk.v1.sensmap");
    report.summary = "改过的总结";
    expect(payload!.reportContent.viewModel.summary).not.toBe("改过的总结");
  });

  it("普通分享只授权保存和分享链接，不包含导师阅读", () => {
    const report = liveReport();
    const payload = buildSensmapResult({
      report,
      nickname: "林深",
      reportId: "rpt_abcdefghijk",
      clientSubmissionId: "sub_abcdefghijklmnop",
      completedAt: "2026-10-24T09:02:03+08:00",
      consent: CLOUD_CONSENT,
    });
    expect(CLOUD_SHARE_SCOPES).toEqual(["store", "share_link"]);
    expect(payload?.extensionData.consent.scopes).toEqual(["store", "share_link"]);
    expect(JSON.stringify(payload)).not.toContain("mentor_read");
    expect(MENTOR_READ_AUTHORIZATION).toEqual({ enabled: false, status: "not_enabled" });
  });

  it("历史摘要和空昵称、手机号都不能上传", () => {
    const report = liveReport();
    const base = {
      nickname: "林深",
      reportId: "rpt_abcdefghijk",
      clientSubmissionId: "sub_abcdefghijklmnop",
      completedAt: "2026-10-24T09:02:03+08:00",
    };
    expect(buildSensmapResult({ ...base, report: historyShape(report) as Report })).toBeNull();
    expect(buildSensmapResult({ ...base, report, nickname: "  " })).toBeNull();
    expect(buildSensmapResult({ ...base, report, nickname: "13800000000" })).toBeNull();
    expect(buildSensmapResult({ ...base, report, nickname: "电话13800000000" })).toBeNull();
  });
});

describe("分享链接", () => {
  it("从当场的完整结果提交一次，分享只复制 github.io 短链", async () => {
    const report = liveReport();
    const calls: Array<{ url: string; body: { result: ReturnType<typeof buildSensmapResult> } }> = [];
    let finish: (response: Response) => void = () => {};
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) });
      return new Promise((resolve) => {
        finish = resolve;
      });
    };
    const mem = memoryStorage();
    mem.data.set("rk.v1.sensmap", JSON.stringify({ items: [{ d: { r: historyShape(report) } }] }));
    const copied: string[] = [];
    let view: ShareView = { saving: false, note: "", url: "", failed: false };
    const cloud = deps(mem.storage, fetchImpl, {
      writeClipboard: async (text) => {
        copied.push(text);
      },
    });
    const handle = watchSensmapShare({ nickname: "林深", getReport: () => report, consent: CLOUD_CONSENT }, (next) => {
      view = next;
    }, cloud);
    await activateSensmapShare(handle.key, cloud);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${ASSESSMENT_CLOUD_CONFIG.endpoint}/v1/results`);
    expect(calls[0]?.body.result?.assessmentId).toBe("sensmap");
    expect(calls[0]?.body.result?.assessmentVersion).toBe("sensmap-h5-v1");
    expect(calls[0]?.body.result?.reportContent.viewModel.answers.F01).toBe(4);
    expect(calls[0]?.body.result?.reportContent.viewModel.scenarioAnswers).toEqual(report.scenarioAnswers);
    expect(calls[0]?.body.result?.extensionData.consent).toEqual({
      agreed: true,
      version: CONSENT_ID,
      at: CLOUD_CONSENT.at,
      scopes: [...CLOUD_SHARE_SCOPES],
    });
    expect(JSON.stringify(calls[0]?.body)).not.toContain(NARRATIVE);
    expect(mem.reads).not.toContain("rk.v1.sensmap");
    finish(new Response(JSON.stringify({ reportId: calls[0]?.body.result?.reportId }), { status: 200 }));
    await flush();
    expect(view.url.startsWith("https://xiangshu3721.github.io/mindtest-web/r/#")).toBe(true);
    expect(view.url).not.toContain("localhost");
    expect(parseShareLink(view.url)?.reportId).toBe(calls[0]?.body.result?.reportId);
    await activateSensmapShare(handle.key, cloud);
    expect(copied).toEqual([view.url]);
    watchSensmapShare({ nickname: "林深", getReport: () => report, consent: CLOUD_CONSENT }, () => {}, cloud);
    expect(calls).toHaveLength(1);
  });

  it("队列里的旧包和历史摘要都不会被拿去提交", async () => {
    const report = liveReport();
    const key = sensmapShareKey("林深", report);
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      calls.push(String(input));
      return new Response("{}", { status: 500 });
    };
    const mem = memoryStorage();
    mem.data.set("rk.v1.sensmap", JSON.stringify(historyShape(report)));
    mem.storage.setItem(PENDING_KEY, JSON.stringify({
      v: 1,
      items: [{
        reportId: `rpt_${"a".repeat(11)}`,
        clientSubmissionId: "sub_stale",
        linkSecret: "b".repeat(16),
        ownerToken: "c".repeat(18),
        orderKey: key,
        payload: { summary: "STALE_FROM_QUEUE", narrative: NARRATIVE },
        attempts: 0,
        nextAt: 0,
        lastError: "",
      }],
    }));
    let seen = "";
    const fetchLive: typeof fetch = async (input, init) => {
      seen = String(init?.body);
      calls.push(String(input));
      return new Response(JSON.stringify({ reportId: `rpt_${"a".repeat(11)}` }), { status: 200 });
    };
    const cloud = deps(mem.storage, fetchLive);
    const handle = watchSensmapShare({ nickname: "林深", getReport: () => report, consent: CLOUD_CONSENT }, () => {}, cloud);
    await activateSensmapShare(handle.key, cloud);
    await flush();
    expect(seen).toContain(report.summary);
    expect(seen).not.toContain("STALE_FROM_QUEUE");
    expect(seen).not.toContain(NARRATIVE);
    expect(mem.reads).not.toContain("rk.v1.sensmap");

    const blocked = memoryStorage();
    blocked.data.set(LINKS_KEY, "{}");
    let note = "";
    const blockedHandle = watchSensmapShare(
      { nickname: "林深", getReport: () => historyShape(report) as Report, consent: CLOUD_CONSENT },
      (next) => {
        note = next.note;
      },
      deps(blocked.storage, fetchImpl),
    );
    await activateSensmapShare(blockedHandle.key, deps(blocked.storage, fetchImpl));
    await flush();
    expect(note).toBe("这一次结果不完整，没法分享");
    expect(calls).toHaveLength(1);
  });

  it("没有昵称或昵称是手机号时不提交", async () => {
    const report = liveReport();
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      calls.push(String(input));
      return new Response("{}", { status: 200 });
    };
    let note = "";
    const emptyStorage = memoryStorage();
    const emptyDeps = deps(emptyStorage.storage, fetchImpl);
    const emptyHandle = watchSensmapShare({ nickname: "   ", getReport: () => report, consent: CLOUD_CONSENT }, (next) => {
      note = next.note;
    }, emptyDeps);
    await activateSensmapShare(emptyHandle.key, emptyDeps);
    expect(note).toBe("先填一个昵称，才能分享");
    const phoneStorage = memoryStorage();
    const phoneDeps = deps(phoneStorage.storage, fetchImpl);
    const phoneHandle = watchSensmapShare({ nickname: "13800000000", getReport: () => report, consent: CLOUD_CONSENT }, (next) => {
      note = next.note;
    }, phoneDeps);
    await activateSensmapShare(phoneHandle.key, phoneDeps);
    expect(note).toBe("昵称不能是手机号");
    expect(calls).toEqual([]);
  });

  it("结果页挂载、拒绝或取消同意都不提交，也不自动重试", async () => {
    const report = liveReport();
    const mem = memoryStorage();
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      calls.push(String(input));
      return new Response("{}", { status: 500 });
    };
    const refused = watchSensmapShare({ nickname: "林深", getReport: () => report }, () => {}, deps(mem.storage, fetchImpl));
    await flush();
    expect(calls).toEqual([]);
    await activateSensmapShare(refused.key, deps(mem.storage, fetchImpl));
    expect(calls).toEqual([]);

    const authorized = watchSensmapShare({ nickname: "林深", getReport: () => report, consent: CLOUD_CONSENT }, () => {}, deps(mem.storage, fetchImpl));
    await activateSensmapShare(authorized.key, deps(mem.storage, fetchImpl));
    await flush();
    expect(calls).toHaveLength(1);
    watchSensmapShare({ nickname: "林深", getReport: () => report, consent: null }, () => {}, deps(mem.storage, fetchImpl));
    await flush();
    expect(calls).toHaveLength(1);
  });

  it("取消进行中请求后重新授权不会在旧请求结束前重复 POST", async () => {
    const report = liveReport();
    const mem = memoryStorage();
    const calls: string[] = [];
    let finish: ((response: Response) => void) | undefined;
    const fetchImpl: typeof fetch = async (input) => {
      calls.push(String(input));
      return new Promise((resolve) => {
        finish = resolve;
      });
    };
    const cloud = deps(mem.storage, fetchImpl);
    const first = watchSensmapShare({ nickname: "林深", getReport: () => report, consent: CLOUD_CONSENT }, () => {}, cloud);
    await activateSensmapShare(first.key, cloud);
    expect(calls).toHaveLength(1);

    watchSensmapShare({ nickname: "林深", getReport: () => report, consent: null }, () => {}, cloud);
    const reauthorized = watchSensmapShare({ nickname: "林深", getReport: () => report, consent: CLOUD_CONSENT }, () => {}, cloud);
    await activateSensmapShare(reauthorized.key, cloud);
    expect(calls).toHaveLength(1);

    finish?.(new Response(JSON.stringify({ reportId: "rpt_abcdefghijk" }), { status: 200 }));
    await flush();
    await activateSensmapShare(reauthorized.key, cloud);
    expect(calls).toHaveLength(2);
  });

  it("提交失败只保留显式重试，重试仍携带同意范围", async () => {
    const report = liveReport();
    const mem = memoryStorage();
    const bodies: unknown[] = [];
    const fetchImpl: typeof fetch = async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response("{}", { status: 500 });
    };
    const cloud = deps(mem.storage, fetchImpl);
    const handle = watchSensmapShare({ nickname: "林深", getReport: () => report, consent: CLOUD_CONSENT }, () => {}, cloud);
    await activateSensmapShare(handle.key, cloud);
    await flush();
    expect(bodies).toHaveLength(1);
    expect((bodies[0] as { result: { extensionData: { consent: unknown } } }).result.extensionData.consent).toMatchObject({
      agreed: true,
      scopes: [...CLOUD_SHARE_SCOPES],
    });
    await retrySensmapShare(handle.key, cloud);
    await flush();
    expect(bodies).toHaveLength(2);
  });
});

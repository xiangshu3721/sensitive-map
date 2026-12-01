// public/result-kit.js 的历史记录“分享结果”（高敏感心力地图）：
// - 旧记录：configure 时挂的 shareKeyOf 从 rec.nick + rec.k（reportId@createdAt）
//   现场推导云端 key，推导式与云端真实公式 sensmapOrderKey 完全一致；
// - 新记录：交卷时 saveReport 把同一个 key 随记录存下（shareKey），两种路径都以
//   rk.cloud.links.v1 里 status 为 active 且有 reportUrl 的链接为准才显示按钮；
// - 点复制拿到的是点击时现查的链接，剪贴板失败时有 textarea 兜底，提示文案分成功/失败。
// 测试从真实文件抽取函数实测，不测整页渲染。
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { sensmapOrderKey } from "../src/lib/cloud-client.ts";

const recordsSrc = await readFile(new URL("../src/lib/records.tsx", import.meta.url), "utf8");
const kitSrc = await readFile(new URL("../public/result-kit.js", import.meta.url), "utf8");
const payloadSrc = await readFile(new URL("../src/lib/cloud-payload.ts", import.meta.url), "utf8");

// 按函数名抽取完整函数源码（含嵌套花括号），与 sefs/history-share.test.mjs 同款做法。
// 函数体的大括号是参数列表闭合后（圆括号深度回 0）遇到的第一个 `{`——参数里的
// 对象类型注解（如 `{ nick?: string; k?: string }`）在大括号不在此列。
function extractFn(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `missing ${name}`);
  let paren = 0, brace = -1;
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (c === "(") paren++;
    else if (c === ")") paren--;
    else if (c === "{" && paren === 0) { brace = i; break; }
  }
  assert.notEqual(brace, -1, `missing body of ${name}`);
  let depth = 0;
  for (let i = brace; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced braces in ${name}`);
}

// records.tsx 里的 sensmapShareKeyOf 带 TS 注解：去掉 export 与参数/返回注解后，
// 用真实的 sensmapOrderKey / sensmapNickname 跑它，测的就是线上那份推导逻辑。
// sensmapNickname 从 cloud-payload.ts 原文抽取（cloud-payload.ts 用无后缀 import，
// Node 类型剥离解析不了，改走抽取；它本身是纯 JS 逻辑，只需去掉参数注解）。
const rawNickname = extractFn(payloadSrc, "sensmapNickname")
  .replace(/^export\s+/, "")
  .replace(/\(value: unknown\)/, "(value)");
const rawChars = extractFn(payloadSrc, "chars").replace(/\(value: string\)/, "(value)");
const sensmapNickname = new Function(
  `"use strict"; ${rawChars} return (${rawNickname});`,
)();
const rawShareKeyOf = extractFn(recordsSrc, "sensmapShareKeyOf");
assert.match(rawShareKeyOf, /^function sensmapShareKeyOf\(rec: \{ nick\?: string; k\?: string \} \| null \| undefined\): string \| null \{/);
const sensmapShareKeyOf = new Function(
  "sensmapOrderKey",
  "sensmapNickname",
  `"use strict"; return (${rawShareKeyOf
    .replace(/^export\s+/, "")
    .replace(/\(rec: [^)]*\)\s*:\s*string \| null/, "(rec)")});`,
)(sensmapOrderKey, sensmapNickname);

const NICK = "丽丽";
const REPORT_ID = "rpt_AAA111";
const CREATED_AT = "2026-11-29T10:00:00+08:00";
const KEY_A = `sensmap:${NICK}:${REPORT_ID}@${CREATED_AT}`;
const KEY_D = "sensmap:丽丽:rpt_XXX999@2026-11-26T10:00:00+08:00";
const URL_A = "https://xiangshu3721.github.io/mindtest-web/r/#AAA111.bbb222ccc333ddd444";
const URL_D = "https://xiangshu3721.github.io/mindtest-web/r/#XXX999.yyy888xxx777www666";

function memoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); },
    removeItem(key) { data.delete(key); },
  };
}

async function loadKit(copied, execResult = false) {
  const listeners = {};
  const created = [];
  function makeEl(tag) {
    const el = {
      tagName: String(tag).toUpperCase(),
      className: "", innerHTML: "", textContent: "", value: "",
      style: {}, dataset: {}, children: [],
      setAttribute() {}, getAttribute() { return null; },
      appendChild(child) { this.children.push(child); return child; },
      removeChild() {},
      addEventListener(type, fn) { this._listeners = this._listeners || {}; this._listeners[type] = fn; },
      querySelector(sel) {
        if (sel === ".rk-toast") return created.find((c) => c.className === "rk-toast") || null;
        return null;
      },
      querySelectorAll() { return []; },
      focus() {}, select() {}, click() {}, remove() {},
    };
    created.push(el);
    return el;
  }
  const doc = {
    head: { appendChild() {} },
    body: { appendChild(child) { return child; }, removeChild() {} },
    documentElement: { style: {} },
    createElement: makeEl,
    execCommand() { return execResult; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    querySelector(sel) {
      if (sel === ".rk-toast") return created.find((c) => c.className === "rk-toast") || null;
      if (sel === ".rk-dlg") return null;
      return null;
    },
    querySelectorAll() { return []; },
  };
  const win = {
    localStorage: memoryStorage(),
    navigator: { clipboard: { writeText: async (t) => { copied.push(t); } } },
    location: { hostname: "xiangshu3721.github.io", host: "xiangshu3721.github.io", pathname: "/sensitive-map/" },
  };
  const factory = new Function("window", "document", "localStorage", "navigator", "location", kitSrc + "\n;return window.ResultKit;");
  const RK = factory(win, doc, win.localStorage, win.navigator, win.location);
  return { RK, win, doc, listeners, created };
}

function overlayHtml(created) {
  const ov = created.find((c) => c.className === "rk-ov");
  return ov ? ov.innerHTML : "";
}
function copyButtons(html) {
  return [...html.matchAll(/data-rk-copy="([^"]+)"/g)].map((m) => m[1]);
}
function clickOn(listeners, sel, id) {
  const btn = { getAttribute: () => id };
  const target = { closest: (s) => (s === sel ? btn : null) };
  const ev = { target, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} };
  (listeners.click || []).forEach((fn) => fn(ev));
}
async function flush() {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

function seedRecords(win) {
  const now = Date.now();
  const rec = (id, daysAgo, nick, k, shareKey) => ({
    id, t: now - daysAgo * 86400000, title: "高敏感心力地图", nick, k,
    ...(shareKey ? { shareKey } : {}),
    s: { headline: "我的心力地图", sub: "", metrics: [], notes: [] },
  });
  const items = [
    rec("recA", 1, NICK, `${REPORT_ID}@${CREATED_AT}`),                    // 旧记录：靠 shareKeyOf 推导，链接有效
    rec("recB", 2, "翔叔", "rpt_BBB222@2026-11-28T10:00:00+08:00"),        // 链接已失效
    rec("recC", 3, "翔叔", undefined),                                     // 没存 k，推不出 key
    rec("recD", 4, NICK, "rpt_DDD444@2026-11-26T10:00:00+08:00", KEY_D),   // 新记录：存下的 shareKey 优先
    rec("recE", 5, NICK, "rpt_EEE555@2026-11-25T10:00:00+08:00"),         // 链接库里没有这一条
  ];
  win.localStorage.setItem("rk.v1.sensmap", JSON.stringify({ v: 1, items }));
  win.localStorage.setItem("rk.cloud.links.v1", JSON.stringify({ v: 1, items: {
    [KEY_A]: { reportId: REPORT_ID, reportUrl: URL_A, status: "active" },
    ["sensmap:翔叔:rpt_BBB222@2026-11-28T10:00:00+08:00"]: { reportId: "rpt_BBB222", reportUrl: "https://example.invalid/b", status: "revoked" },
    [KEY_D]: { reportId: "rpt_XXX999", reportUrl: URL_D, status: "active" },
  } }));
}

function configureKit(RK) {
  RK.configure({ id: "sensmap", title: "高敏感心力地图", shareKeyOf: sensmapShareKeyOf });
}

test("shareKeyOf 与云端 sensmapOrderKey 完全一致", () => {
  const rec = { nick: NICK, k: `${REPORT_ID}@${CREATED_AT}` };
  assert.equal(sensmapShareKeyOf(rec), sensmapOrderKey(sensmapNickname(NICK), REPORT_ID, CREATED_AT));
  assert.equal(sensmapShareKeyOf(rec), KEY_A);
  assert.equal(sensmapShareKeyOf(rec), `sensmap:${NICK}:${rec.k}`);
});

test("缺 nick、缺 k，或 k 拆不出 reportId@createdAt 时返回 null", () => {
  assert.equal(sensmapShareKeyOf(null), null);
  assert.equal(sensmapShareKeyOf(undefined), null);
  assert.equal(sensmapShareKeyOf({ k: `${REPORT_ID}@${CREATED_AT}` }), null);
  assert.equal(sensmapShareKeyOf({ nick: NICK }), null);
  assert.equal(sensmapShareKeyOf({ nick: "", k: `${REPORT_ID}@${CREATED_AT}` }), null);
  assert.equal(sensmapShareKeyOf({ nick: NICK, k: "" }), null);
  assert.equal(sensmapShareKeyOf({ nick: NICK, k: "rpt_AAA111" }), null);
  assert.equal(sensmapShareKeyOf({ nick: NICK, k: "@2026-11-29T10:00:00+08:00" }), null);
  assert.equal(sensmapShareKeyOf({ nick: NICK, k: "rpt_AAA111@" }), null);
});

test("save 时存下 shareKey，不传时不存", async () => {
  const { RK } = await loadKit([]);
  configureKit(RK);
  const res = RK.save({ headline: "我的心力地图", sub: "", metrics: [], notes: [] }, { shareKey: KEY_A });
  assert.equal(res.ok, true);
  assert.equal(RK.list()[0].shareKey, KEY_A);
  RK.save({ headline: "另一条", sub: "", metrics: [], notes: [] });
  assert.equal("shareKey" in RK.list()[0], false);
});

test("历史列表只给有有效链接的记录显示复制按钮", async () => {
  const { RK, win, created } = await loadKit([]);
  configureKit(RK);
  seedRecords(win);
  RK.showHistory();
  // recA：旧记录，shareKeyOf 推导出的 key 有效；recD：存下的 shareKey 有效；
  // recB：链接已失效；recC：没 k 推不出 key；recE：链接库里没有。
  assert.deepEqual(copyButtons(overlayHtml(created)), ["recA", "recD"]);
});

test("点复制拿到点击时现查的链接并提示已复制", async () => {
  const copied = [];
  const { RK, win, listeners, doc } = await loadKit(copied);
  configureKit(RK);
  seedRecords(win);
  RK.showHistory();
  clickOn(listeners, "[data-rk-copy]", "recA");
  await flush();
  assert.deepEqual(copied, [URL_A]);
  assert.equal(doc.querySelector(".rk-toast").textContent, "链接已复制");
});

test("剪贴板失败时走 textarea 兜底，复制不上提示再点一次", async () => {
  const copied = [];
  const { RK, win, listeners, doc } = await loadKit(copied, false);
  // 剪贴板拒绝，兜底 execCommand 也失败。
  win.navigator.clipboard.writeText = async () => { throw new Error("denied"); };
  configureKit(RK);
  seedRecords(win);
  RK.showHistory();
  clickOn(listeners, "[data-rk-copy]", "recA");
  await flush();
  assert.deepEqual(copied, []);
  assert.equal(doc.querySelector(".rk-toast").textContent, "没复制上，再点一次");

  const { RK: RK2, win: win2, listeners: listeners2, doc: doc2 } = await loadKit([], true);
  win2.navigator.clipboard.writeText = async () => { throw new Error("denied"); };
  configureKit(RK2);
  seedRecords(win2);
  RK2.showHistory();
  clickOn(listeners2, "[data-rk-copy]", "recD");
  await flush();
  assert.equal(doc2.querySelector(".rk-toast").textContent, "链接已复制");
});

test("详情页也有复制按钮，没有链接的记录不显示", async () => {
  const { RK, win, listeners, created } = await loadKit([]);
  configureKit(RK);
  seedRecords(win);
  RK.showHistory();
  clickOn(listeners, "[data-rk-open]", "recA");
  assert.deepEqual(copyButtons(overlayHtml(created)), ["recA"]);
  clickOn(listeners, "[data-rk-back]", "");
  clickOn(listeners, "[data-rk-open]", "recB");
  assert.deepEqual(copyButtons(overlayHtml(created)), []);
});

test("接线核对：records.tsx 挂了 shareKeyOf、交卷存 shareKey", () => {
  assert.match(recordsSrc, /shareKeyOf: sensmapShareKeyOf,/);
  assert.match(recordsSrc, /const shareKey = sensmapShareKeyOf\(\{ nick: k\.nick\.get\(\), k: key \}\);/);
  assert.match(recordsSrc, /\{ key, data: \{ r: trimReport\(report\) \}, \.\.\.\(shareKey \? \{ shareKey \} : \{\}\) \}/);
  assert.match(kitSrc, /function shareKeyOf\(rec\)/);
  assert.match(kitSrc, /function shareLinkFor\(rec\)/);
  assert.match(kitSrc, /function copyShareLink\(id\)/);
  assert.match(kitSrc, /分享结果/);
});

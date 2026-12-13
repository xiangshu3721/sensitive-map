// result-kit 的合成检查：敏感测评关闭旧云端链接入口，但本地历史和图片导出入口仍在。
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const recordsSrc = await readFile(new URL("../src/lib/records.tsx", import.meta.url), "utf8");
const kitSrc = await readFile(new URL("../public/result-kit.js", import.meta.url), "utf8");

assert.match(recordsSrc, /disableShare:\s*true/);
assert.match(kitSrc, /if \(cfg\.disableShare\) return null;/);

async function loadKit(copied) {
  const listeners = {};
  const created = [];
  function makeEl(tag) {
    const el = {
      tagName: String(tag).toUpperCase(), className: "", innerHTML: "", textContent: "", value: "",
      style: {}, dataset: {}, children: [],
      setAttribute() {}, getAttribute() { return null; },
      appendChild(child) { this.children.push(child); return child; },
      removeChild() {},
      addEventListener(type, fn) { this._listeners = this._listeners || {}; this._listeners[type] = fn; },
      querySelector(sel) { return sel === ".rk-toast" ? created.find((item) => item.className === "rk-toast") || null : null; },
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
    execCommand() { return false; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    querySelector(sel) { return sel === ".rk-toast" ? created.find((item) => item.className === "rk-toast") || null : null; },
    querySelectorAll() { return []; },
  };
  const storage = new Map();
  const localStorage = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); },
    removeItem(key) { storage.delete(key); },
  };
  const win = {
    localStorage,
    navigator: { clipboard: { writeText: async (text) => { copied.push(text); } } },
    location: { hostname: "xiangshu3721.github.io", host: "xiangshu3721.github.io", pathname: "/sensitive-map/" },
  };
  const factory = new Function("window", "document", "localStorage", "navigator", "location", `${kitSrc}\n;return window.ResultKit;`);
  return { RK: factory(win, doc, localStorage, win.navigator, win.location), win, listeners, created };
}

function overlayHtml(created) {
  return created.find((item) => item.className === "rk-ov")?.innerHTML || "";
}

test("敏感测评历史记录不显示旧云端链接复制入口", async () => {
  const copied = [];
  const { RK, win, created } = await loadKit(copied);
  RK.configure({ id: "sensmap", title: "高敏感心力地图", disableShare: true, shareKeyOf: () => "legacy-key" });
  win.localStorage.setItem("rk.v1.sensmap", JSON.stringify({ v: 1, items: [{
    id: "recA", t: Date.now(), title: "高敏感心力地图", nick: "林深", k: "rpt_AAA111@2026-12-12", shareKey: "legacy-key",
    s: { headline: "我的心力地图", sub: "", metrics: [], notes: [] },
  }] }));

  RK.showHistory();

  assert.equal(overlayHtml(created).includes("data-rk-copy"), false);
  assert.equal(copied.length, 0);
});

test("本地历史查看和图片导出入口仍保留", async () => {
  const { RK } = await loadKit([]);
  RK.configure({ id: "sensmap", title: "高敏感心力地图", disableShare: true });
  const bar = RK.bar({ headline: "我的心力地图", sub: "", metrics: [], notes: [] });
  assert.match(bar, /data-rk="export"/);
  assert.match(bar, /data-rk="history"/);
  assert.match(bar, /data-rk="restart"/);
});

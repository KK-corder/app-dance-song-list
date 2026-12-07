// app.js を node で起動して確かめるための、最小の偽 DOM（テストのファイルではない）。
// HTML は解釈しない。要素の木・属性・クラス・イベント・textContent だけをまねる。

class FakeEvent {
  constructor(type, init = {}) {
    Object.assign(this, init);
    this.type = type;
    this.defaultPrevented = false;
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() {}
}

class ClassList {
  constructor(el) { this.el = el; }
  get list() { return (this.el.className || '').split(/\s+/).filter(Boolean); }
  add(...c) { const l = this.list; for (const x of c) if (!l.includes(x)) l.push(x); this.el.className = l.join(' '); }
  remove(...c) { this.el.className = this.list.filter((x) => !c.includes(x)).join(' '); }
  contains(c) { return this.list.includes(c); }
  toggle(c, force) {
    const has = this.contains(c);
    const want = force === undefined ? !has : !!force;
    if (want && !has) this.add(c);
    if (!want && has) this.remove(c);
    return want;
  }
}

export class FakeNode {}

export class FakeText extends FakeNode {
  constructor(text, doc) { super(); this.nodeType = 3; this.data = String(text); this.parentNode = null; this.ownerDocument = doc; }
  get textContent() { return this.data; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
}

export class FakeElement extends FakeNode {
  constructor(tag, doc) {
    super();
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.childNodes = [];
    this.parentNode = null;
    this.attributes = {};
    this.className = '';
    this.classList = new ClassList(this);
    this.style = {};
    this.dataset = {};
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.value = '';
    this.offsetHeight = 54;
  }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === this.ownerDocument.documentElement; }
  get id() { return this.attributes.id || ''; }
  setAttribute(k, v) { this.attributes[k] = String(v); if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(v); if (k === 'class') this.className = String(v); }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
  removeAttribute(k) { delete this.attributes[k]; }
  append(...nodes) {
    for (const n of nodes) {
      // 本物の DOM と同じく、Node でないもの（null も）は文字にする
      const node = n instanceof FakeNode ? n : new FakeText(String(n), this.ownerDocument);
      if (node.parentNode) node.parentNode.removeChild(node);
      node.parentNode = this;
      this.childNodes.push(node);
    }
  }
  appendChild(n) { this.append(n); return n; }
  removeChild(n) { const i = this.childNodes.indexOf(n); if (i >= 0) this.childNodes.splice(i, 1); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { while (n) { if (n === this) return true; n = n.parentNode; } return false; }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; if (v !== '' && v !== null && v !== undefined) this.append(String(v)); }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); }
  dispatchEvent(ev) {
    ev.target ||= this;
    // 捕捉（document の capture）→ 自分 → 親へ
    const path = [];
    for (let n = this; n; n = n.parentNode) path.push(n);
    const doc = this.ownerDocument;
    for (const fn of doc.captureListeners[ev.type] || []) fn(ev);
    for (const n of path) for (const fn of [...((n.listeners && n.listeners[ev.type]) || [])]) fn.call(n, ev);
    return !ev.defaultPrevented;
  }
  click() { if (!this.disabled) this.dispatchEvent(new FakeEvent('click')); }
  focus() {}
  setPointerCapture() {}
  // 「.a.b」「#id」「.a .b」（子孫）だけを扱う
  matches(sel) {
    return sel.split(/(?=[.#[])/).every((part) => {
      if (part.startsWith('.')) return this.classList.contains(part.slice(1));
      if (part.startsWith('#')) return this.id === part.slice(1);
      const attr = part.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (attr) return attr[2] === undefined ? this.getAttribute(attr[1]) !== null : this.getAttribute(attr[1]) === attr[2];
      return this.tagName === part.toUpperCase();
    });
  }
  querySelectorAll(sel) {
    const parts = sel.trim().split(/\s+/);
    const out = [];
    const walk = (n, depth) => {
      for (const c of n.children) {
        let d = depth;
        if (c.matches(parts[d])) {
          if (d === parts.length - 1) out.push(c); else d += 1;
        }
        walk(c, d);
      }
    };
    walk(this, 0);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  // 中の文字をすべて集める（確かめ用）
  allText() { return this.textContent; }
}

export function createFakeDocument() {
  const doc = { captureListeners: {} };
  doc.createElement = (tag) => new FakeElement(tag, doc);
  doc.documentElement = new FakeElement('html', doc);
  doc.head = new FakeElement('head', doc);
  doc.body = new FakeElement('body', doc);
  doc.documentElement.append(doc.head, doc.body);
  doc.getElementById = (id) => doc.documentElement.querySelector(`#${id}`);
  doc.querySelector = (s) => doc.documentElement.querySelector(s);
  doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s);
  doc.addEventListener = (type, fn, capture) => {
    if (capture) (doc.captureListeners[type] ||= []).push(fn);
    else (doc.documentElement.listeners[type] ||= []).push(fn);
  };
  return doc;
}

// index.html の中の要素（id を持つもの）を偽 DOM に作る
export function buildIndexSkeleton(doc, html) {
  const ids = [...html.matchAll(/<(\w+)[^>]*\sid="([^"]+)"([^>]*)>/g)];
  for (const [, tag, id, rest] of ids) {
    const el = doc.createElement(tag);
    el.setAttribute('id', id);
    if (/\shidden(\s|>|$)/.test(rest) || /\shidden$/.test(rest)) el.hidden = true;
    doc.body.append(el);
  }
}

export { FakeEvent };

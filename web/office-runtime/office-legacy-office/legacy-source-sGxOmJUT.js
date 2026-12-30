import { MODEL_SOURCE_MODULE_PROTOCOL as e, assertCompanionRuntime as t } from "@silurus/ooxml/internal/companion";
//#region ../core/src/internal/bundled-asset-url.ts
function n() {
	let e = globalThis, t = e.document?.baseURI ?? e.location?.href;
	return typeof t == "string" ? t : void 0;
}
function r(e, t) {
	let r = n();
	if (e.startsWith("/") && r) {
		let n;
		try {
			n = new URL("/", t);
		} catch {}
		if (!n || n.protocol === "file:") try {
			return new URL(e, r).href;
		} catch {}
	}
	return new URL(e, t).href;
}
//#endregion
//#region ../core/src/errors/cfb-read.ts
var i = 4294967290, a = 1e6;
function o(e, t) {
	return (e + 1) * t;
}
function s(e) {
	return e >= 0 && e <= i;
}
function c(e, t, n) {
	let { sectorSize: r } = n, i = [], c = /* @__PURE__ */ new Set(), l = Math.max(0, Math.floor(t / r) - 1);
	if (n.numFatSectors > l || n.numDifatSectors > l || n.numDifatSectors > a) return null;
	let u = 0, d = (e) => u++ >= n.numFatSectors ? !s(e) : !s(e) || e >= l || c.has(e) ? !1 : (c.add(e), i.push(e), !0);
	for (let t = 0; t < 109; t++) if (!d(e.getUint32(76 + t * 4, !0))) return null;
	let f = r / 4 - 1, p = n.firstDifatSector, m = /* @__PURE__ */ new Set(), h = 0;
	for (; s(p) && h < n.numDifatSectors && (h++, !m.has(p));) {
		m.add(p);
		let n = o(p, r);
		if (n < 0 || n + r > t) return null;
		for (let t = 0; t < f; t++) if (!d(e.getUint32(n + t * 4, !0))) return null;
		p = e.getUint32(n + f * 4, !0);
	}
	return h !== n.numDifatSectors || s(p) || i.length !== n.numFatSectors ? null : i;
}
function l(e, t, n, r, i) {
	let a = n / 4, c = Math.floor(i / a), l = i % a;
	if (c >= r.length) return null;
	let u = r[c];
	if (!s(u)) return null;
	let d = o(u, n) + l * 4;
	return d < 0 || d + 4 > t ? null : e.getUint32(d, !0);
}
//#endregion
//#region ../core/src/errors/cfb-sniff.ts
var u = [
	208,
	207,
	17,
	224,
	161,
	177,
	26,
	225
], d = 4294967290, f = 512, p = 128, m = 4096, h = 8192, g = new Set([
	"WordDocument",
	"Workbook",
	"Book",
	"PowerPoint Document"
]), _ = "EncryptionInfo";
function v(e) {
	if (e.length < f) return null;
	for (let t = 0; t < u.length; t++) if (e[t] !== u[t]) return null;
	let t = new DataView(e.buffer, e.byteOffset, e.byteLength), n = t.getUint16(30, !0);
	if (n !== 9 && n !== 12) return "cfb-unknown";
	let r = 1 << n, i = t.getUint32(48, !0), a = {
		sectorSize: r,
		numFatSectors: t.getUint32(44, !0),
		firstDifatSector: t.getUint32(68, !0),
		numDifatSectors: t.getUint32(72, !0)
	}, o = c(t, e.length, a);
	if (o === null) return "cfb-unknown";
	let s = y(t, e.length, r, i, o);
	if (s === null) return "cfb-unknown";
	if (s.has(_)) return "encrypted";
	for (let e of s) if (g.has(e)) return "legacy-binary-format";
	return "cfb-unknown";
}
function y(e, t, n, r, i) {
	if (!T(r)) return null;
	let a = /* @__PURE__ */ new Set(), o = Math.floor(n / p);
	if (o < 1) return null;
	let s = /* @__PURE__ */ new Set(), c = r, u = 0, d = 0;
	for (; T(c) && !(u++ > h || s.has(c));) {
		s.add(c);
		let r = w(c, n);
		if (r < 0 || r + n > t) return null;
		for (let t = 0; t < o; t++) {
			if (d++ > m) return a;
			let n = C(e, r + t * p);
			n && a.add(n);
		}
		let u = l(e, t, n, i, c);
		if (u === null) break;
		c = u;
	}
	return a;
}
var b = 4294967294, x = 4294967295;
function S(e, t, n, r, i, a = (e) => e) {
	if (!T(r)) return null;
	let o = Math.floor(n / p);
	if (o < 1) return null;
	let s = [], c = new Uint8Array(Math.floor(t / n)), u = r;
	for (; u !== b;) {
		let r = w(u, n);
		if (!T(u) || r < 0 || r + n > t || c[u]) return null;
		c[u] = 1;
		for (let t = 0; t < o; t++) {
			let n = r + t * p;
			if (e.getUint8(n + 66) === 2 && e.getUint32(n + 76, !0) !== x) return null;
		}
		s.push(r);
		let a = l(e, t, n, i, u);
		if (a === null) return null;
		u = a;
	}
	let d = s.length * o, f = (e) => s[Math.floor(e / o)] + e % o * p;
	if (d === 0) return null;
	let m = f(0);
	if (e.getUint8(m + 66) !== 5 || e.getUint32(m + 68, !0) !== x || e.getUint32(m + 72, !0) !== x) return null;
	let h = /* @__PURE__ */ new Set(), g = new Uint8Array(d), _ = [e.getUint32(m + 76, !0)];
	for (; _.length > 0;) {
		let t = _.pop();
		if (t === x) continue;
		if (t === 0 || t >= d || g[t]) return null;
		g[t] = 1;
		let n = f(t), r = e.getUint8(n + 66);
		if (r !== 1 && r !== 2) return null;
		let i = C(e, n);
		if (r === 2 && i) {
			let e = a(i);
			e !== null && h.add(e);
		}
		_.push(e.getUint32(n + 68, !0), e.getUint32(n + 72, !0));
	}
	return h;
}
function C(e, t) {
	let n = e.getUint16(t + 64, !0);
	if (n < 2 || n > 64) return "";
	let r = n / 2 - 1, i = "";
	for (let n = 0; n < r; n++) {
		let r = e.getUint16(t + n * 2, !0);
		if (r === 0) break;
		i += String.fromCharCode(r);
	}
	return i;
}
function w(e, t) {
	return (e + 1) * t;
}
function T(e) {
	return e >= 0 && e <= d;
}
//#endregion
//#region ../core/src/source/cfb-directory-names.ts
var E = [
	208,
	207,
	17,
	224,
	161,
	177,
	26,
	225
];
function D(e, t) {
	if (e.length < 512) return null;
	for (let t = 0; t < E.length; t++) if (e[t] !== E[t]) return null;
	let n = new DataView(e.buffer, e.byteOffset, e.byteLength), r = n.getUint16(30, !0);
	if (r !== 9 && r !== 12) return /* @__PURE__ */ new Set();
	let i = 1 << r, a = c(n, e.length, {
		sectorSize: i,
		numFatSectors: n.getUint32(44, !0),
		firstDifatSector: n.getUint32(68, !0),
		numDifatSectors: n.getUint32(72, !0)
	});
	return a === null ? /* @__PURE__ */ new Set() : S(n, e.length, i, n.getUint32(48, !0), a, t) ?? /* @__PURE__ */ new Set();
}
function O(e) {
	return v(e) === "encrypted";
}
//#endregion
//#region ../../src/companion-version.ts
var k = "0.92.0";
//#endregion
//#region src/source-module-config.ts
function A(e, t) {
	if (e !== void 0) {
		if (typeof e != "number" || !Number.isSafeInteger(e) || e <= 0) throw RangeError(`${t} maxInputBytes is invalid`);
		return e;
	}
}
//#endregion
//#region src/legacy-source.ts
var j = {
	wasmUrl: new Set([
		"http:",
		"https:",
		"file:",
		"blob:",
		"data:"
	]),
	moduleUrl: new Set([
		"http:",
		"https:",
		"file:",
		"blob:"
	])
}, M = {
	doc: "docx",
	xls: "xlsx",
	ppt: "pptx"
};
function N(e) {
	let t = [];
	return e.has("WORDDOCUMENT") && t.push("doc"), (e.has("WORKBOOK") || e.has("BOOK")) && t.push("xls"), e.has("POWERPOINT DOCUMENT") && t.push("ppt"), t.length === 1 ? t[0] : null;
}
var P = (e) => [...e].map((e) => {
	let t = e.toUpperCase();
	return [...t].length === 1 ? t : e;
}).join(""), F = new Set([
	"WORDDOCUMENT",
	"WORKBOOK",
	"BOOK",
	"POWERPOINT DOCUMENT",
	"ENCRYPTEDPACKAGE"
]), I = (e) => {
	let t = P(e);
	return F.has(t) ? t : null;
};
function L(n, r, i) {
	t(k, "ooxml-model-source-module/v2");
	let a = `legacy ${n.toUpperCase()} source`;
	if (typeof r != "object" || !r) throw TypeError(`${a} options must be an object`);
	let o = z(r.wasmUrl ?? i.wasmUrl, "wasmUrl", a), s = z(r.moduleUrl ?? i.moduleUrl, "moduleUrl", a), c = A(r.maxInputBytes, a), l = M[n], u = Object.freeze({
		protocol: e,
		target: l,
		moduleUrl: s,
		config: Object.freeze({
			wasmUrl: o,
			...c === void 0 ? {} : { maxInputBytes: c }
		})
	});
	return Object.freeze({
		target: l,
		claim(e) {
			let t = D(e, I);
			if (!t || N(t) !== n || t.has("ENCRYPTEDPACKAGE") || O(e)) return !1;
			if (c !== void 0 && e.byteLength > c) throw RangeError(`${a} input exceeds the configured size limit`);
			return !0;
		},
		beginLoad() {
			return {
				module: u,
				release() {}
			};
		}
	});
}
function R(e, t) {
	let n, r = () => n ??= t();
	return Object.freeze({
		target: e,
		claim: (e) => r().claim(e),
		beginLoad: () => r().beginLoad()
	});
}
function z(e, t, n) {
	if (typeof e != "string" || e.length === 0 || e.trim() !== e) throw TypeError(`${n} ${t} must be a nonempty absolute URL`);
	let r;
	try {
		r = new URL(e);
	} catch {
		throw TypeError(`${n} ${t} must be a nonempty absolute URL`);
	}
	if (!j[t].has(r.protocol)) throw TypeError(`${n} ${t} protocol is unsupported`);
	return e;
}
//#endregion
export { R as n, r, L as t };

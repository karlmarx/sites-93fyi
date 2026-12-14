"use strict";
const $ = (s) => document.querySelector(s);
const DAY = 86400000;
let items = [], meta = {}, tab = "soon";

const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const parse = (s) => (s ? new Date(s + "T00:00:00") : null);
const daysLeft = (s) => (s ? Math.round((parse(s) - today()) / DAY) : null);
const fmt = (s) => (s ? parse(s).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => (n == null || n === "" ? "" : "$" + Number(n).toFixed(2));

const done = (it) => ["returned", "refunded", "cancelled"].includes(it.status) || ["keep", "returned"].includes(it.user_status);
const storeOpen = (it) => it.store_deadline && daysLeft(it.store_deadline) >= 0;
const amexOpen = (it) => it.amex_rp == 1 && it.amex_deadline && daysLeft(it.amex_deadline) >= 0;
function next(it) {
  if (storeOpen(it)) return { date: it.store_deadline, kind: "store" };
  if (amexOpen(it)) return { date: it.amex_deadline, kind: "amex" };
  return null;
}

const STATUS = { ordered: "Ordered", delivered: "Delivered", return_started: "Return started", returned: "Returned", refunded: "Refunded", cancelled: "Cancelled" };

function card(it, show) {
  const n = next(it);
  const chips = [];
  if (show.deadline && n) {
    const d = daysLeft(n.date);
    const cls = n.kind === "amex" ? "amex" : d <= 7 ? "bad" : d <= 21 ? "warn" : "ok";
    const when = d === 0 ? "today" : d === 1 ? "tomorrow" : d + " days";
    chips.push(`<span class="chip ${cls}">${n.kind === "amex" ? "Amex claim by" : "Return by"} ${fmt(n.date)} · ${when}</span>`);
    if (n.kind === "store" && it.store_source && it.store_source !== "email") chips.push(`<span class="chip">${it.store_source === "guess" ? "date is a guess" : "from store policy"}</span>`);
    if (n.kind === "store" && amexOpen(it)) chips.push(`<span class="chip amex">Amex backup ${fmt(it.amex_deadline)}</span>`);
  }
  const st = it.user_status === "keep" ? "Keeping" : it.user_status === "returned" ? "Sent back" : it.user_status === "return" ? "Sending back" : STATUS[it.status] || "";
  if (st) chips.push(`<span class="chip">${esc(st)}</span>`);
  const sizeColor = [it.size, it.color].filter(Boolean).join(" · ");
  const metaBits = [it.store, it.order_date && "ordered " + fmt(it.order_date), money(it.price), it.card].filter(Boolean);
  const acts = ["keep", "return", "returned"].map((s) =>
    `<button data-id="${esc(it.id)}" data-s="${s}" class="${it.user_status === s ? "on" : ""}">${{ keep: "Keep", return: "Send back", returned: "Sent" }[s]}</button>`).join("");
  return `<div class="card">
    <div class="row"><div class="name">${esc(it.item)}</div>${it.size ? `<div class="size">${esc(it.size)}</div>` : ""}</div>
    <div class="meta">${esc(metaBits.join(" · "))}${it.color ? "<br>" + esc(it.color) : ""}</div>
    ${chips.length ? `<div class="chips">${chips.join("")}</div>` : ""}
    ${show.rule && it.store_rule ? `<div class="note meta">${esc(it.store_rule)}</div>` : ""}
    ${it.status_note ? `<div class="note">${esc(it.status_note)}</div>` : ""}
    ${it.user_note ? `<div class="note">Note: ${esc(it.user_note)}</div>` : ""}
    <div class="acts">${show.acts ? acts : ""}${it.email_url ? `<a href="${esc(it.email_url)}" target="_blank" rel="noopener">Email</a>` : ""}</div>
  </div>`;
}

function matches(it, q) {
  if (!q) return true;
  const hay = [it.item, it.store, it.size, it.color, it.order_no, it.category].join(" ").toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

function render() {
  const q = $("#q").value.trim();
  let list = items.filter((it) => matches(it, q));
  let html = "", show = { deadline: true, acts: true, rule: true };
  if (tab === "soon") {
    list = list.filter((it) => !done(it) && next(it)).sort((a, b) => next(a).date.localeCompare(next(b).date));
    const groups = [["Next 7 days", (d) => d <= 7], ["Next 30 days", (d) => d <= 30], ["Later", () => true]];
    const used = new Set();
    for (const [label, f] of groups) {
      const g = list.filter((it) => !used.has(it) && f(daysLeft(next(it).date)));
      g.forEach((it) => used.add(it));
      if (g.length) html += `<div class="group">${label} (${g.length})</div>` + g.map((it) => card(it, show)).join("");
    }
    if (!list.length) html = `<p class="empty">Nothing waiting to go back${q ? " for that search" : ""}.</p>`;
  } else if (tab === "amex") {
    list = list.filter((it) => !done(it) && amexOpen(it) && !storeOpen(it)).sort((a, b) => a.amex_deadline.localeCompare(b.amex_deadline));
    html = `<p class="meta">Store window closed, still inside Amex's 90 days. Item must be unused, and the store must refuse it first.</p>` +
      (list.length ? list.map((it) => card(it, show)).join("") : `<p class="empty">No open Amex claims.</p>`);
  } else if (tab === "sizes") {
    show = { deadline: false, acts: false, rule: false };
    list = list.filter((it) => it.size).sort((a, b) => (b.order_date || "").localeCompare(a.order_date || ""));
    html = list.length ? list.map((it) => card(it, show)).join("") : `<p class="empty">No sizes found${q ? " for that search" : ""}.</p>`;
  } else {
    list.sort((a, b) => (b.order_date || "").localeCompare(a.order_date || ""));
    html = list.map((it) => card(it, show)).join("") || `<p class="empty">No orders${q ? " for that search" : ""}.</p>`;
  }
  $("#list").innerHTML = html;
}

async function setStatus(id, s) {
  const it = items.find((x) => x.id === id);
  const val = it.user_status === s ? "" : s;
  const r = await fetch("/api/items/" + encodeURIComponent(id), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user_status: val }) });
  if (r.ok) { it.user_status = val || null; render(); } else alert("Could not save. Try reloading the page.");
}

async function load() {
  const r = await fetch("/api/items", { credentials: "same-origin" });
  if (!r.ok) { $("#sub").textContent = r.status === 403 ? "Not signed in as the owner." : "Could not load orders."; return; }
  ({ items, meta } = await r.json());
  const open = items.filter((it) => !done(it) && next(it)).length;
  $("#sub").textContent = `${open} item${open === 1 ? "" : "s"} still returnable · ${items.length} tracked`;
  $("#foot").textContent = meta.last_sync ? `Updated ${new Date(meta.last_sync).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}. ${meta.scope || ""}` : "";
  render();
}

$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  tab = b.dataset.tab; document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("on", x === b));
  $("#q").placeholder = tab === "sizes" ? "What size did I buy? e.g. sparms sleeve" : "Search item, store or size";
  render();
});
$("#q").addEventListener("input", render);
$("#list").addEventListener("click", (e) => { const b = e.target.closest("button[data-s]"); if (b) setStatus(b.dataset.id, b.dataset.s); });
load();

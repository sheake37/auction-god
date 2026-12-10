"use strict";
// 경매의 신! - 게임 규칙 (소켓과 무관한 순수 로직)
const INCS = [10000, 50000, 100000, 500000, 1000000, 5000000];
const rid = () => Math.random().toString(36).slice(2, 8);
const clamp = (v, lo, hi, d) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const str = (s, n) => String(s == null ? "" : s).replace(/[<>]/g, "").slice(0, n);
const okImg = (s) => typeof s === "string" && s.length < 900000 && /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s);
const nf = (n) => Math.round(n).toLocaleString("en-US") + "원";
const mk = (name, emoji, start, value) => ({ uid: rid() + rid(), name, emoji, start, value });

function defaultRounds() {
  return [
    { theme: "보물 사냥", items: [mk("황금 오리", "🦆", 1000000, 2500000), mk("고대 보물지도", "🗺️", 2000000, 1500000)] },
    { theme: "수상한 거래", items: [mk("수상한 선물상자", "🎁", 500000, 4000000), mk("거대 다이아몬드", "💎", 5000000, 8000000)] },
    { theme: "출출할 땐", loan: 10000000, items: [mk("우주 라면", "🍜", 300000, 100000)] },
  ];
}
const loanOf = (rounds, ri) => {
  const r = rounds[ri];
  if (r && r.loan != null) return r.loan;
  return ri < 2 ? 0 : ri === 2 ? 1e7 : ri === 3 ? 5e7 : 1e8;
};

function createRoom(code, hostToken) {
  return {
    code, hostToken, hostOn: false, phase: "lobby", budget: 50000000, rate: 30, inc: 10000,
    rounds: defaultRounds(), players: [], imgs: {}, released: {}, newAssets: [],
    games: [], flat: [], rg: [], R: 0, i: 0, cur: 0, leader: null, bids: {}, last: null, limit: 0,
    rl: [], rev: 0, shown: false, settleRows: [], xlog: [], bhist: [], rkShown: 0, endPage: 1, touched: Date.now(),
  };
}
function release(r, key) {
  if (r.imgs[key] && !r.released[key]) { r.released[key] = r.imgs[key]; r.newAssets.push(key); }
}
function cfgOf(r) {
  return { budget: r.budget, rate: r.rate, rounds: r.rounds.map((rd) => ({ theme: rd.theme, loan: rd.loan, items: rd.items.map((o) => ({ uid: o.uid, name: o.name, emoji: o.emoji, start: o.start, value: o.value })) })) };
}
function setConfig(r, d) {
  if (r.phase !== "lobby" || !d) return;
  r.budget = clamp(d.budget, 100000, 1e11, r.budget);
  r.rate = clamp(d.rate, 0, 300, r.rate);
  if (Array.isArray(d.rounds)) {
    r.rounds = d.rounds.slice(0, 10).map((rd) => ({
      theme: str(rd.theme, 30).trim(),
      loan: rd.loan == null ? undefined : clamp(rd.loan, 0, 1e10, 0),
      items: (Array.isArray(rd.items) ? rd.items : []).slice(0, 12).map((o) => ({
        uid: str(o.uid, 20) || rid() + rid(), name: str(o.name, 14) || "물품", emoji: str(o.emoji, 4) || "📦",
        start: clamp(o.start, 0, 1e10, 1000000), value: clamp(o.value, 0, 1e11, 1000000),
      })),
    }));
  }
  r.players.forEach((p) => (p.money = r.budget));
}
function setImg(r, d) {
  if (r.phase !== "lobby" || !d || !okImg(d.data)) return;
  const slot = d.slot === 2 ? 2 : 1, uid = str(d.uid, 24);
  if (!uid) return;
  const key = uid + ":" + slot;
  r.imgs[key] = d.data;
  if (uid === "host") { delete r.released[key]; release(r, key); }
}
function join(r, d) {
  const token = str(d.token, 40);
  if (token && token === r.hostToken) { r.hostOn = true; return { role: "host", pid: null }; }
  let p = r.players.find((x) => x.token === token);
  if (!p) {
    if (r.phase !== "lobby") return { error: "이미 게임이 시작된 방이에요." };
    if (r.players.length >= 8) return { error: "방이 가득 찼어요 (최대 8명)." };
    p = { id: rid(), token, name: str(d.name, 8).trim() || "참가자", emoji: str(d.emoji, 4) || "🙂", money: r.budget, won: [], loan: 0, on: true };
    r.players.push(p);
    if (okImg(d.img)) { const k = "p:" + p.id + ":1"; r.imgs[k] = d.img; release(r, k); }
  }
  p.on = true;
  return { role: "player", pid: p.id };
}
function start(r) {
  if (r.phase !== "lobby") return "x";
  const gs = r.rounds.map((rd, ri) => ({ theme: rd.theme, loan: loanOf(r.rounds, ri), items: rd.items })).filter((g) => g.items.length);
  if (!gs.length) return "물품이 있는 라운드가 최소 1개 필요해요";
  if (!r.players.length) return "참가자가 아직 없어요";
  r.games = gs; r.flat = []; r.rg = [];
  gs.forEach((g) => { const a = r.flat.length; r.flat.push(...g.items); r.rg.push([a, r.flat.length]); });
  r.players.forEach((p) => { p.money = r.budget; p.won = []; p.loan = 0; });
  r.xlog = []; r.bhist = []; r.rkShown = 0; r.endPage = 1;
  r.R = 0; r.inc = INCS.includes(r.inc) ? r.inc : 10000;
  intro(r);
  return null;
}
function intro(r) { r.phase = "intro"; r.i = r.rg[r.R][0]; r.leader = null; r.bids = {}; r.last = null; }
function startAuction(r) {
  const it = r.flat[r.i];
  r.phase = "auction"; r.cur = it.start; r.leader = null; r.bids = {}; r.last = null;
  release(r, it.uid + ":1");
}
const minBid = (r) => (r.leader == null ? r.flat[r.i].start : r.cur + r.inc);
function sell(r) {
  const it = r.flat[r.i];
  if (r.leader != null) {
    const p = r.players.find((x) => x.id === r.leader);
    p.money -= r.cur; p.won.push({ idx: r.i, price: r.cur });
    r.last = { sold: true, pid: p.id, price: r.cur };
  } else r.last = { sold: false };
  // 진행자 전용 입찰 기록: 이 물건에 누가 얼마까지 불렀는지
  const bl = Object.keys(r.bids).map((id) => { const p = r.players.find((x) => x.id === id); return p ? { name: p.name, amt: r.bids[id] } : null; })
    .filter(Boolean).sort((a, b) => b.amt - a.amt);
  r.bhist.push({ R: r.R, name: it.name, emoji: it.emoji, sold: r.leader != null, bids: bl });
  r.phase = "sold";
}
function startReveal(r) {
  const [a, b] = r.rg[r.R];
  r.rl = []; for (let k = a; k < b; k++) r.rl.push(k);
  r.rev = 0; r.shown = false; r.phase = "reveal";
}
const buyerOf = (r, k) => { for (const p of r.players) { const w = p.won.find((x) => x.idx === k); if (w) return { p, w }; } return null; };
function doReveal(r) {
  const k = r.rl[r.rev], it = r.flat[k], b = buyerOf(r, k);
  r.shown = true;
  if (b) b.p.money += it.value;
  release(r, it.uid + ":2");
}
function settle(r) {
  // 대출은 라운드마다 자동 상환하지 않고, 마지막 라운드가 끝날 때만 남은 대출을 강제 상환
  if (r.R + 1 < r.games.length) return endRound(r);
  const ds = r.players.filter((p) => p.loan > 0);
  if (!ds.length) return endRound(r);
  r.settleRows = ds.map((p) => {
    const interest = Math.round(p.loan * r.rate / 100), pay = p.loan + interest;
    p.money -= pay;
    const row = { name: p.name, loan: p.loan, interest, pay, money: p.money };
    p.loan = 0; p.lr = 0; return row;
  });
  r.phase = "settle";
}
function endRound(r) {
  if (r.R + 1 >= r.games.length) { r.phase = "end"; r.rkShown = 0; r.endPage = 1; return; }
  r.R++; intro(r);
}
function adv(r) {
  switch (r.phase) {
    case "intro": {
      r.players.forEach((p) => (p.lr = 0));
      const L = r.R >= 2 ? (r.games[r.R].loan || 0) : 0;
      if (L > 0) { r.phase = "loan"; r.limit = L; } else startAuction(r);
      break;
    }
    case "loan": startAuction(r); break;
    case "auction": sell(r); break;
    case "sold": r.i++; if (r.i >= r.rg[r.R][1]) startReveal(r); else startAuction(r); break;
    case "reveal":
      if (!r.shown) doReveal(r);
      else { r.rev++; if (r.rev >= r.rl.length) settle(r); else r.shown = false; }
      break;
    case "settle": endRound(r); break;
  }
}
function bid(r, pid, price) {
  if (r.phase !== "auction") return "지금은 입찰할 수 없어요";
  const p = r.players.find((x) => x.id === pid);
  if (!p) return "x";
  if (p.ban) return "진행자가 입찰을 막아두었어요";
  if (r.leader === pid) return "이미 최고 입찰자예요!";
  const min = minBid(r), pr = price == null ? min : Math.round(Number(price));
  if (!Number.isFinite(pr) || pr < min) return "최소 " + nf(min) + " 이상 입찰해야 해요";
  if (pr > p.money) return "잔액이 부족해요 (잔액 " + nf(p.money) + ")";
  r.cur = pr; r.leader = pid; r.bids[pid] = pr;
  return null;
}
function loan(r, pid, amt) {
  if (r.phase !== "loan") return "x";
  const p = r.players.find((x) => x.id === pid);
  if (!p) return "x";
  const a = clamp(amt, 0, r.limit, 0);
  p.money += a - (p.lr || 0); p.loan += a - (p.lr || 0); p.lr = a; // 이번 라운드에 새로 빌린 금액만 조정 (이전 대출은 그대로)
  return null;
}
// 참가자가 직접 대출 전액(원금+이자)을 상환 — 라운드 준비 화면에서
function repay(r, pid) {
  if (r.phase !== "intro") return "대출 상환은 라운드 시작 전에만 할 수 있어요";
  const p = r.players.find((x) => x.id === pid);
  if (!p || !(p.loan > 0)) return "상환할 대출이 없어요";
  const pay = p.loan + Math.round(p.loan * r.rate / 100);
  if (pay > p.money) return "잔액이 부족해요 (상환액 " + nf(pay) + ")";
  p.money -= pay; p.loan = 0; p.lr = 0;
  return null;
}
// 진행자가 참가자 사이에 잔액을 옮김 (2라운드 시작 전부터, 라운드 준비 화면에서만)
function transfer(r, fromId, toId, amt) {
  if (r.phase !== "intro" || r.R < 1) return "이체는 2라운드부터, 라운드 시작 전에만 할 수 있어요";
  const a = r.players.find((x) => x.id === fromId), b = r.players.find((x) => x.id === toId);
  if (!a || !b) return "참가자를 골라주세요";
  if (a === b) return "보내는 사람과 받는 사람이 같아요";
  const n = Math.round(Number(amt));
  if (!Number.isFinite(n) || n <= 0) return "금액을 입력해주세요";
  if (n > a.money) return a.name + " 님의 잔액이 부족해요 (잔액 " + nf(a.money) + ")";
  a.money -= n; b.money += n;
  r.xlog.push({ R: r.R + 1, from: a.name, to: b.name, amt: n });
  if (r.xlog.length > 200) r.xlog.shift();
  return null;
}
// 진행자가 참가자(또는 전원)에게 금액을 지원 (2라운드 시작 전부터, 라운드 준비 화면에서만)
function grant(r, toId, amt) {
  if (r.phase !== "intro" || r.R < 1) return "지원은 2라운드부터, 라운드 시작 전에만 할 수 있어요";
  const n = Math.round(Number(amt));
  if (!Number.isFinite(n) || n <= 0) return "금액을 입력해주세요";
  const to = toId === "all" ? r.players.slice() : r.players.filter((x) => x.id === toId);
  if (!to.length) return "받을 참가자를 골라주세요";
  to.forEach((x) => (x.money += n));
  r.xlog.push({ R: r.R + 1, from: "진행자", to: toId === "all" ? "전원" : to[0].name, amt: n, grant: true });
  if (r.xlog.length > 200) r.xlog.shift();
  return null;
}
// 진행자가 참가자의 입찰을 막거나 풀어줌 (언제든지)
function ban(r, pid, on) {
  const p = r.players.find((x) => x.id === pid);
  if (!p) return "참가자를 찾을 수 없어요";
  p.ban = on == null ? !p.ban : !!on;
  return null;
}
// 진행자가 최종 순위를 꼴찌부터 한 명씩(또는 전부) 공개
function rkReveal(r, all) {
  if (r.phase !== "end") return;
  const n = r.players.length;
  r.rkShown = all ? n : Math.min(n, (r.rkShown || 0) + 1);
}
// 최종 결과: 1페이지(순위) ↔ 2페이지(물품 가치표). 순위를 모두 공개한 뒤에만 2페이지로
function endPage(r, pg) {
  if (r.phase !== "end") return;
  r.endPage = pg === 2 && (r.rkShown || 0) >= r.players.length ? 2 : 1;
}
function setInc(r, v) { if (INCS.includes(v)) r.inc = v; }
function restart(r) {
  if (r.phase !== "end") return;
  r.xlog = []; r.bhist = [];
  r.phase = "lobby"; r.leader = null; r.bids = {}; r.last = null;
  r.players.forEach((p) => { p.money = r.budget; p.won = []; p.loan = 0; });
}
function buildResult(r) {
  const items = r.flat.map((o, k) => { const b = buyerOf(r, k); return { name: o.name, emoji: o.emoji, who: b ? b.p.name : null, price: b ? b.w.price : null, value: o.value }; });
  const worth = (p) => p.won.reduce((s, w) => s + r.flat[w.idx].value, 0);
  const rank = [...r.players].sort((a, b) => b.money - a.money).map((p) => ({ name: p.name, cash: p.money - worth(p), worth: worth(p), total: p.money, diff: p.money - r.budget }));
  return { items, rank };
}
function pub(r) {
  const o = {
    code: r.code, phase: r.phase, budget: r.budget, rate: r.rate, inc: r.inc, hostOn: r.hostOn,
    players: r.players.map((p) => ({ id: p.id, name: p.name, emoji: p.emoji, money: p.money, loan: p.loan || 0, lr: p.lr || 0, ban: !!p.ban, on: p.on })),
  };
  if (r.phase === "lobby") return o;
  o.nR = r.games.length; o.R = r.R; o.theme = r.games[r.R].theme; o.limit = r.limit;
  if (r.phase === "auction" || r.phase === "sold") {
    const it = r.flat[r.i];
    o.item = { uid: it.uid, name: it.name, emoji: it.emoji, start: it.start };
    o.pos = r.i - r.rg[r.R][0] + 1; o.nI = r.rg[r.R][1] - r.rg[r.R][0];
    o.cur = r.cur; o.leader = r.leader; o.bids = r.bids; o.last = r.last; o.min = minBid(r);
  }
  if (r.phase === "reveal") {
    const k = r.rl[r.rev], it = r.flat[k], b = buyerOf(r, k);
    o.item = { uid: it.uid, name: it.name, emoji: it.emoji };
    o.rpos = r.rev + 1; o.rn = r.rl.length; o.shown = r.shown;
    o.buy = b ? { pid: b.p.id, price: b.w.price } : null;
    if (r.shown) o.value = it.value;
  }
  if (r.phase === "settle") o.settle = r.settleRows;
  if (r.phase === "end") {
    // 순위는 진행자가 공개한 만큼(꼴찌부터)만 내려보냄
    const res = buildResult(r), n = res.rank.length, sh = Math.min(r.rkShown || 0, n);
    res.rank = res.rank.map((x, k) => ({ ...x, pos: k + 1 })).slice(n - sh);
    res.total = n; res.shown = sh; res.page = r.endPage || 1;
    if (res.page === 1) res.items = []; // 물품 가치표는 2페이지에서만
    o.result = res;
  }
  return o;
}
module.exports = { createRoom, cfgOf, setConfig, setImg, join, start, adv, bid, loan, repay, ban, rkReveal, endPage, transfer, grant, setInc, restart, pub, release };

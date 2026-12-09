/* ❓ FAQ 탭 — 자주 묻는 질문 + 물어보기(챗봇)
 * 1) 질문을 보내면 먼저 faq.json에서 바로 찾아 답함 (서버 필요 없음, 즉시)
 * 2) FAQ로 안 되면 Apps Script faq_ask → Claude가 FAQ 범위 안에서 답함
 *    (Script Properties에 ANTHROPIC_API_KEY가 없으면 2번은 꺼진 채로 동작)
 * 페이지 전역 사용: view, render, api, getPin, resToken, esc, updateChrome
 */
(function () {
  const css = `
  #faqBox{display:none}body.faq-on #faqBox{display:block}
  body.faq-on #out,body.faq-on .bar,body.faq-on .chips,body.faq-on #kpis,body.faq-on .fab,body.faq-on main>.acts,body.faq-on #res,body.faq-on #plan,body.faq-on #mtg{display:none!important}
  .fq-chat{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px;margin:10px 0}
  .fq-log{max-height:52vh;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding:2px}
  .fq-m{max-width:88%;padding:9px 12px;border-radius:14px;white-space:pre-line;line-height:1.55;font-size:15px;word-break:break-word}
  .fq-m.u{align-self:flex-end;background:var(--accent);color:#fff;border-bottom-right-radius:4px}
  .fq-m.b{align-self:flex-start;background:var(--bg);border:1px solid var(--line);border-bottom-left-radius:4px}
  .fq-m.b .fq-t{font-weight:700;font-size:13px;color:var(--accent);margin-bottom:4px}
  .fq-m.b .fq-meta{font-size:12px;color:var(--sub);margin-top:6px}
  .fq-m a{color:var(--accent)}
  .fq-acts{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
  .fq-acts button,.fq-sug button{font:inherit;font-size:13px;padding:5px 10px;border-radius:999px;border:1px solid var(--line);background:var(--card);color:var(--ink);cursor:pointer}
  .fq-acts button:hover,.fq-sug button:hover{border-color:var(--accent);color:var(--accent)}
  .fq-sug{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 0}
  .fq-in{display:flex;gap:8px;margin-top:10px}
  .fq-in input{flex:1;min-width:0;padding:11px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);font:inherit;font-size:16px}
  .fq-in button{padding:0 16px;border:0;border-radius:10px;background:var(--accent);color:#fff;font:inherit;font-weight:700;cursor:pointer}
  .fq-in button:disabled{opacity:.5}
  .fq-priv{font-size:11.5px;color:var(--sub);margin:7px 2px 0;line-height:1.5}
  .fq-dots::after{content:"···";animation:fqd 1.2s infinite steps(4);display:inline-block;width:1.5em;overflow:hidden;vertical-align:bottom}
  @keyframes fqd{0%{width:0}100%{width:1.5em}}
  .fq-cats{display:flex;gap:6px;flex-wrap:wrap;margin:16px 0 8px}
  .fq-cats button{font:inherit;font-size:13px;padding:5px 12px;border-radius:999px;border:1px solid var(--line);background:transparent;color:var(--sub);cursor:pointer}
  .fq-cats button.on{background:var(--accent);border-color:var(--accent);color:#fff}
  #faqBox details{background:var(--card);border:1px solid var(--line);border-radius:12px;margin-bottom:8px}
  #faqBox details[open]{border-color:var(--accent)}
  #faqBox summary{padding:12px 14px;cursor:pointer;font-weight:600;list-style:none;display:flex;gap:8px}
  #faqBox summary::-webkit-details-marker{display:none}
  #faqBox summary small{color:var(--sub);font-weight:500;white-space:nowrap}
  #faqBox details .fq-a{padding:0 14px 12px;white-space:pre-line;line-height:1.6}
  #faqBox details .fq-a small{display:block;color:var(--sub);margin-top:6px}
  .fq-note{font-size:12px;color:var(--sub);margin:14px 2px}
  .fq-h{display:flex;justify-content:space-between;align-items:baseline;margin-top:6px}
  .fq-h h3{margin:0;font-size:16px}.fq-h span{font-size:12px;color:var(--sub)}`;
  document.head.insertAdjacentHTML("beforeend", `<style>${css}</style>`);
  const box = document.createElement("div"); box.id = "faqBox";
  document.querySelector("main").appendChild(box);

  let FAQ = null, cat = "전체", aiOff = false, busy = false;
  let chat = [];
  try { chat = JSON.parse(sessionStorage.getItem("ipdae_faq_chat") || "[]"); } catch (e) {}
  const save = () => { try { sessionStorage.setItem("ipdae_faq_chat", JSON.stringify(chat.slice(-30))); } catch (e) {} };
  const $f = s => box.querySelector(s);
  const linkify = s => esc(s).replace(/https?:\/\/[^\s)<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);

  /* ---------- FAQ 검색 (키워드 일치 + 글자쌍 겹침) ---------- */
  const norm = s => String(s).toLowerCase().replace(/[\s?!.,~·()'"]/g, "");
  const bigrams = s => { const n = norm(s), o = new Set(); for (let i = 0; i < n.length - 1; i++) o.add(n.slice(i, i + 2)); return o; };
  function score(it, q) {
    const nq = norm(q); if (!nq) return 0;
    let s = 0;
    for (const k of it.keywords || []) { const nk = norm(k); if (nk && nq.includes(nk)) s += 3 + nk.length * 0.3; }
    const qb = bigrams(q), tb = bigrams(it.q + " " + (it.keywords || []).join(" ")), ab = bigrams(it.a);
    for (const b of qb) { if (tb.has(b)) s += 1; else if (ab.has(b)) s += 0.3; }
    return s / Math.max(1, Math.sqrt(qb.size));
  }
  const ranked = q => FAQ.items.map(it => [score(it, q), it]).sort((a, b) => b[0] - a[0]);

  /* ---------- 대화 ---------- */
  function bubble(m, i) {
    if (m.role === "user") return `<div class="fq-m u">${esc(m.text)}</div>`;
    if (m.wait) return `<div class="fq-m b"><span class="fq-dots">답변을 찾고 있어요</span></div>`;
    const acts = (m.acts || []).map(a => `<button data-i="${i}" data-a="${esc(a.a)}" data-v="${esc(a.v || "")}">${esc(a.label)}</button>`).join("");
    return `<div class="fq-m b">${m.title ? `<div class="fq-t">${esc(m.title)}</div>` : ""}${linkify(m.text)}${m.meta ? `<div class="fq-meta">${esc(m.meta)}</div>` : ""}${acts ? `<div class="fq-acts">${acts}</div>` : ""}</div>`;
  }
  function paintChat() {
    const log = $f(".fq-log"); if (!log) return;
    const hello = { role: "bot", text: "궁금한 걸 편하게 물어보세요. FAQ에서 먼저 찾아보고, 없으면 AI가 FAQ 범위 안에서 답해 드려요." };
    log.innerHTML = [hello, ...chat].map((m, i) => bubble(m, i - 1)).join("");
    log.scrollTop = log.scrollHeight;
  }
  async function ask(q, forceAi) {
    q = String(q || "").trim(); if (!q || busy) return;
    if (!forceAi) chat.push({ role: "user", text: q });
    const top = ranked(q), [best, it] = top[0] || [0];
    if (!forceAi && best >= 2.2) {
      chat.push({ role: "bot", title: "Q. " + it.q, text: it.a, meta: `${it.category} · ${it.asOf} 기준`, src: q,
        acts: aiOff ? [] : [{ a: "ai", v: q, label: "🤖 AI에게 더 물어보기" }] });
      save(); paintChat(); return;
    }
    if (aiOff) { notFound(q, top); return; }
    busy = true; $f(".fq-in button").disabled = true;
    chat.push({ role: "bot", wait: true }); paintChat();
    // 이번 질문(그리고 "AI에게 더 물어보기"면 그 FAQ 답까지)은 빼고, 그 앞의 대화만 맥락으로 보냄
    const prev = chat.filter(m => !m.wait && m.text);
    prev.splice(prev.length - (forceAi ? 2 : 1));
    const history = prev.slice(-6).map(m => ({ role: m.role === "user" ? "user" : "assistant", text: m.title ? m.title + "\n" + m.text : m.text }));
    try {
      const j = await api({ action: "faq_ask", question: q, history, pin: getPin(), token: resToken() });
      chat.pop(); chat.push({ role: "bot", title: "🤖 AI 답변", text: j.answer, meta: "FAQ 내용으로만 답했어요. 중요한 건 공식 공지를 확인하세요." });
    } catch (e) {
      chat.pop();
      // 서버에 AI가 아직 없거나(알 수 없는 작업) 키가 없으면 → 이후로는 FAQ 검색만
      if (/켜지지 않았|알 수 없는 작업/.test(e.message)) { aiOff = true; notFound(q, top, true); }
      else chat.push({ role: "bot", text: e.message || "지금은 답변이 어려워요." });
    } finally { busy = false; const b = $f(".fq-in button"); if (b) b.disabled = false; save(); paintChat(); }
  }
  function notFound(q, top, silent) {
    const sug = top.filter(x => x[0] > 0.6).slice(0, 3).map(x => ({ a: "faq", v: x[1].id, label: x[1].q }));
    chat.push({ role: "bot", text: "FAQ에서 딱 맞는 답을 못 찾았어요." + (sug.length ? " 혹시 이 질문인가요?" : "") +
      "\n찾는 내용이 없으면 「💬 입주민 의견」에 남겨 주세요.", acts: [...sug, { a: "op", label: "💬 의견 남기기" }] });
    save(); paintChat();
  }

  /* ---------- 목록 ---------- */
  function paintList() {
    const cats = ["전체", ...new Set(FAQ.items.map(i => i.category))];
    $f(".fq-cats").innerHTML = cats.map(c => `<button class="${c === cat ? "on" : ""}">${esc(c)}</button>`).join("");
    $f(".fq-list").innerHTML = FAQ.items.filter(i => cat === "전체" || i.category === cat).map(i =>
      `<details data-id="${esc(i.id)}"><summary><small>${esc(i.category)}</small><span>${esc(i.q)}</span></summary><div class="fq-a">${linkify(i.a)}<small>${esc(i.asOf)} 기준</small></div></details>`).join("");
  }

  function paint() {
    box.innerHTML = `
      <div class="fq-chat">
        <div class="fq-h"><h3>❓ 물어보기</h3><span>${FAQ ? FAQ.items.length + "개 FAQ · " + esc(FAQ.updated) + " 업데이트" : ""}</span></div>
        <div class="fq-log" aria-live="polite"></div>
        <div class="fq-sug">${["등기비용 언제까지 내요?", "채권 직접 매입 방법", "주차스티커 어떻게 돼요?", "공지는 어디서 봐요?"].map(s => `<button>${esc(s)}</button>`).join("")}</div>
        <form class="fq-in"><input placeholder="예) 우수회원은 등기 무료예요?" maxlength="300" aria-label="질문"><button>보내기</button></form>
        <div class="fq-priv">🔒 FAQ에 없는 질문은 답을 만들 때만 AI(Anthropic Claude)로 보내고, 질문은 따로 저장하지 않아요. 이름·동호수·연락처는 적지 마세요 (적어도 가려서 보내요).</div>
      </div>
      <div class="fq-cats"></div><div class="fq-list"></div>
      <div class="fq-note">${FAQ ? esc(FAQ.notice) : ""}</div>`;
    $f(".fq-in").onsubmit = e => { e.preventDefault(); const inp = $f(".fq-in input"); ask(inp.value); inp.value = ""; };
    $f(".fq-sug").onclick = e => { if (e.target.tagName === "BUTTON") ask(e.target.textContent); };
    $f(".fq-cats").onclick = e => { if (e.target.tagName === "BUTTON") { cat = e.target.textContent; paintList(); } };
    $f(".fq-log").onclick = e => {
      const b = e.target.closest("button[data-a]"); if (!b) return;
      if (b.dataset.a === "ai") { b.disabled = true; ask(b.dataset.v, true); }
      else if (b.dataset.a === "faq") { const it = FAQ.items.find(x => x.id === b.dataset.v); if (it) { chat.push({ role: "user", text: it.q }); chat.push({ role: "bot", title: "Q. " + it.q, text: it.a, meta: `${it.category} · ${it.asOf} 기준` }); save(); paintChat(); } }
      else if (b.dataset.a === "op") { const t = document.querySelector('.tab[data-v="opinions"]'); if (t) t.click(); }
    };
    paintChat(); paintList();
  }

  async function loadFaq() {
    if (FAQ) return;
    box.innerHTML = `<div class="fq-chat"><span class="fq-dots">FAQ를 불러오고 있어요</span></div>`;
    try { FAQ = await (await fetch("faq.json", { cache: "no-cache" })).json(); }
    catch (e) { box.innerHTML = `<div class="fq-chat">FAQ를 불러오지 못했어요. 새로고침해 주세요.</div>`; return; }
    paint();
  }

  /* ---------- 탭 연결 ---------- */
  const prevRender = window.render;
  window.render = function () {
    const on = view === "faq" && !!window.ROLE;
    document.body.classList.toggle("faq-on", on);
    if (!on) return prevRender.apply(this, arguments);
    ["res-on", "plan-on", "mtg-on", "staff-on"].forEach(c => document.body.classList.remove(c));
    if (typeof updateChrome === "function") try { updateChrome(); } catch (e) {}
    if (!FAQ) loadFaq(); else if (!box.innerHTML) paint();   // 1분 자동 새로고침 때 대화 화면 유지
  };
})();

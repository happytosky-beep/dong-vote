/* 처음 들어온 분께 메뉴를 하나씩 금색 테두리로 짚어 주는 안내 (역할별)
 * 다시 보기: 상단 「❔ 안내」 버튼
 */
(function () {
  const KEY = "ipdae_tour_v2_";   // v2: 3D 조경·카페·인증 도우미가 생겨서 한 번 더 보여줌
  const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };

  const BOARD = [
    { t: "3단지 라운지에 오신 걸 환영해요", d: "자주 쓰는 메뉴를 하나씩 짚어 드릴게요. 1분이면 끝나요.<br>언제든 「건너뛰기」를 눌러도 되고, 위쪽 「❔ 안내」로 다시 볼 수 있어요." },
    { s: "#kpis", t: "한눈에 보는 현황", d: "전체 항목 수, 진행 중, 기한 임박 같은 숫자를 요약해 보여줘요." },
    { s: '.tab[data-v="list"]', v: "list", t: "항목별 — 액션리스트", d: "입대의가 챙길 일을 분야별로 모아 봐요. 항목을 누르면 상태·담당·기한을 고칠 수 있어요." },
    { s: '.tab[data-v="agenda"]', v: "agenda", t: "다음 안건", d: "다음 <b>정기회의·임시회의</b>에 올릴 안건만 모아 봐요. 안건 문구를 복사해 공지에 쓸 수 있어요." },
    { s: '.tab[data-v="opinions"]', v: "opinions", t: "입주민 의견", d: "입주민이 올린 의견을 보고 답변을 달거나 액션리스트 항목으로 연결해요. 🌳 <b>3D 조경</b> 칩을 누르면 3D 화면에서 들어온 의견만 모아 봐요." },
    { s: '.tab[data-v="land3d"]', t: "3D 조경", d: "조경 3D 모형을 여기서 바로 열어요. 시간 막대로 1년 계절 변화를 보고, 3D에서 보낸 「의견·버그」는 의견함에 「3D 조경」으로 들어와요." },
    { s: '.tab[data-v="contact"]', t: "연락처별 · 담당자별", d: "업체·기관별, 담당 동대표별로 묶어 볼 수 있어요. 옆의 「담당자별」도 같은 방식이에요." },
    { s: '.tab[data-v="plan"]', t: "운영안", d: "입대의 운영안이에요. <b>동대표·관리사무소만</b> 볼 수 있어요. 입주민에게는 마일스톤·성과지표 같은 내부 내용을 뺀 「운영 안내」가 보이고, 위쪽 버튼으로 미리 볼 수 있어요." },
    { s: '.tab[data-v="minutes"]', t: "회의록", d: "회의를 <b>녹음하면서 실시간 받아쓰기</b>를 하고, 발언자 버튼·표결·Claude 정리로 회의록을 만들어요. 입주민 공개도 여기서 정해요." },
    { s: '.tab[data-v="faq"]', t: "FAQ · 물어보기", d: "입주민이 자주 묻는 질문을 모아 뒀어요. 입주민도 여기서 <b>물어보면 바로 답</b>을 받아요. 내용은 저장소의 faq.json에서 고쳐요." },
    { s: '.tab[data-v="resident"]', t: "입주민 관리", d: "입주민 가입 신청을 관리비 고지서와 대조해 승인해요. 승인·반려하면 사진은 바로 지워져요. 회장은 여기서 동대표·관리사무소 <b>가입 코드</b>를 만들고, 입주민 중 몇 분을 <b>🔑 인증 도우미</b>로 정해 승인을 나눠 맡길 수 있어요." },
    { s: ".bar", v: "list", t: "검색 · 필터", d: "단어로 찾거나, 우선순위·공문·정기/임시 안건으로 걸러 볼 수 있어요." },
    { s: "#addBtn", t: "항목 추가", d: "새로 챙길 일이 생기면 여기서 바로 추가해요." },
    { s: "#xlsxBtn", t: "엑셀 다운로드", d: "지금 보고 있는 목록을 엑셀 파일로 받아요." },
    { s: "#cafeBtn", t: "3단지 네이버 카페", d: "단지 네이버 카페로 바로 가요. 공지는 카페에, 입대의 할 일·의견은 여기 라운지에서 챙겨요." },
    { s: "[data-theme-btn]", t: "밝게 · 어둡게", d: "화면이 어둡거나 눈이 부시면 눌러서 바꿔요. 고른 화면은 다음에도 그대로예요." },
    { s: "#tourBtn", t: "안내 다시 보기", d: "이 안내가 다시 필요하면 언제든 여기를 눌러 주세요. 이제 시작해 볼까요?" }
  ];
  const RESIDENT = [
    { t: "3단지 라운지에 오신 걸 환영해요", d: "입주민이 쓸 수 있는 메뉴를 짚어 드릴게요. 30초면 끝나요.<br>위쪽 「❔ 안내」로 언제든 다시 볼 수 있어요." },
    { s: '.tab[data-v="agenda"]', v: "agenda", t: "다음 안건", d: "다음 <b>정기회의·임시회의</b>에서 어떤 내용을 다루는지 볼 수 있어요." },
    { s: '.tab[data-v="opinions"]', v: "opinions", t: "입주민 의견", d: "불편한 점이나 제안을 올리고, 다른 분 의견에 공감할 수 있어요. 입대의 답변도 여기서 확인해요.<br>글에는 동·호수 대신 <b>닉네임</b>만 보이고, 글 속 동·호수·전화번호는 자동으로 가려져요." },
    { s: '.tab[data-v="land3d"]', t: "3D 조경", d: "단지 조경을 3D로 둘러봐요. 시간 막대로 봄·여름·가을·겨울을 넘겨 보고, 이상한 곳은 「의견·버그」로 입대의에 알려 주세요." },
    { s: '.tab[data-v="minutes"]', t: "회의록", d: "입대의가 <b>공개한 회의록</b>을 읽을 수 있어요." },
    { s: '.tab[data-v="faq"]', t: "FAQ · 물어보기", d: "등기·채권·주차 같은 <b>자주 묻는 질문</b>을 모았어요. 궁금한 걸 입력하면 바로 답해 드려요." },
    { s: '.tab[data-v="plan"]', t: "운영 안내", d: "라운지를 어떻게 운영하는지, 의견이 어떻게 처리되는지, 개인정보를 어떻게 다루는지 정리했어요." },
    { s: '.tab[data-v="resident"]', t: "내 정보", d: "내 인증 상태와 닉네임을 보고 바꿀 수 있어요. 로그아웃하거나 탈퇴하면 인증 정보는 바로 지워져요.",
      vd: "내 정보와 함께 <b>🔑 인증 도우미</b> 화면이 있어요. 대기 중인 입주민 신청을 고지서 사진과 대조해 승인·반려해 주세요. 사진은 처리하면 바로 지워지니, <b>캡처하거나 옮기지 마세요</b>." },
    { s: "#cafeBtn", t: "3단지 네이버 카페", d: "단지 공지와 이야기는 네이버 카페에서 봐요. 여기를 누르면 바로 가요." },
    { s: "[data-theme-btn]", t: "밝게 · 어둡게", d: "화면이 어둡거나 눈이 부시면 눌러서 바꿔요." },
    { s: "#tourBtn", t: "안내 다시 보기", d: "이 안내가 다시 필요하면 여기를 눌러 주세요. 이제 둘러보세요!" }
  ];

  const css = `
  #tourHole{position:fixed;z-index:9998;border:2px solid #d9b96f;border-radius:12px;pointer-events:none;
    box-shadow:0 0 0 9999px rgba(8,9,11,.62),0 0 0 4px rgba(217,185,111,.25),0 0 22px rgba(217,185,111,.55);
    transition:all .28s ease;animation:tourGlow 1.8s ease-in-out infinite}
  #tourHole.center{width:0!important;height:0!important;left:50%!important;top:40%!important;border-color:transparent;animation:none}
  @keyframes tourGlow{50%{box-shadow:0 0 0 9999px rgba(8,9,11,.62),0 0 0 7px rgba(217,185,111,.18),0 0 34px rgba(217,185,111,.8)}}
  #tourTip{position:fixed;z-index:9999;width:min(340px,calc(100vw - 32px));background:#16181d;color:#efe8da;
    border:1.5px solid #d9b96f;border-radius:16px;padding:16px 16px 12px;box-shadow:0 18px 50px rgba(0,0,0,.5);
    font-family:"Noto Sans KR",system-ui,-apple-system,sans-serif;transition:top .28s ease,left .28s ease}
  #tourTip .tstep{font-size:11px;letter-spacing:.25em;color:#d9b96f;margin-bottom:6px}
  #tourTip h4{margin:0 0 6px;font-size:17px;font-weight:700;color:#f3e7c9}
  #tourTip p{margin:0;font-size:14px;line-height:1.65;color:#d9d2c3}
  #tourTip p b{color:#f0d89c}
  #tourTip .tbar{display:flex;align-items:center;gap:8px;margin-top:14px}
  #tourTip .tdots{display:flex;gap:4px;flex:1;flex-wrap:wrap}
  #tourTip .tdots i{width:6px;height:6px;border-radius:50%;background:#4a4538}
  #tourTip .tdots i.on{background:#d9b96f}
  #tourTip button{font:inherit;font-size:13px;border-radius:10px;padding:8px 12px;cursor:pointer;border:1px solid #4a4538;background:transparent;color:#cfc6b4}
  #tourTip button.next{background:#d9b96f;border-color:#d9b96f;color:#16181d;font-weight:700}
  #tourTip .tskip{border:none;padding:8px 4px;color:#8f887a}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  let steps = [], i = 0, hole = null, tip = null, role = "";

  function visible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
  }
  function switchView(v) {
    if (!v || typeof view === "undefined" || view === v) return;
    const b = document.querySelector(`.tab[data-v="${v}"]`); if (b && visible(b)) b.click();
  }
  function place() {
    const s = steps[i]; if (!s) return;
    const el = s.s ? document.querySelector(s.s) : null;
    const W = innerWidth, H = innerHeight, tw = tip.offsetWidth, th = tip.offsetHeight;
    if (!el) {
      hole.className = "center";
      tip.style.left = Math.round((W - tw) / 2) + "px"; tip.style.top = Math.round(Math.max(16, H * 0.4 - th / 2)) + "px";
      return;
    }
    hole.className = "";
    const r = el.getBoundingClientRect(), p = 6;
    Object.assign(hole.style, { left: r.left - p + "px", top: r.top - p + "px", width: r.width + p * 2 + "px", height: r.height + p * 2 + "px" });
    let top = r.bottom + p + 12;
    if (top + th > H - 12) top = r.top - p - 12 - th;
    if (top < 12) top = Math.min(H - th - 12, r.bottom + p + 12);
    let left = r.left + r.width / 2 - tw / 2; left = Math.max(16, Math.min(W - tw - 16, left));
    tip.style.left = Math.round(left) + "px"; tip.style.top = Math.round(Math.max(12, top)) + "px";
  }
  function show(n) {
    // 화면에 없는 메뉴는 건너뜀
    const dir = n >= i ? 1 : -1;
    while (n >= 0 && n < steps.length) {
      const s = steps[n];
      if (s.v) switchView(s.v);
      if (!s.s || visible(document.querySelector(s.s))) break;
      n += dir;
    }
    if (n >= steps.length) return end();
    if (n < 0) n = 0;
    i = n;
    const s = steps[i], last = i === steps.length - 1;
    const el = s.s ? document.querySelector(s.s) : null;
    if (el) el.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
    tip.innerHTML = `<div class="tstep">GUIDE ${i + 1} / ${steps.length}</div><h4>${s.t}</h4><p>${s.d}</p>
      <div class="tbar"><div class="tdots">${steps.map((_, k) => `<i class="${k === i ? "on" : ""}"></i>`).join("")}</div>
      ${last ? "" : `<button class="tskip" data-t="end">건너뛰기</button>`}
      ${i > 0 ? `<button data-t="prev">이전</button>` : ""}<button class="next" data-t="next">${last ? "시작하기" : "다음"}</button></div>`;
    place(); setTimeout(place, 350);
  }
  function end() {
    if (role) ls.set(KEY + role, "1");
    if (hole) hole.remove(); if (tip) tip.remove(); hole = tip = null;
    removeEventListener("resize", place); removeEventListener("scroll", place, true);
    document.removeEventListener("keydown", onKey);
    if (window.ROLE === "board") switchView("list"); else if (window.ROLE === "resident") switchView("agenda");
  }
  function onKey(e) { if (e.key === "Escape") end(); else if (e.key === "ArrowRight") show(i + 1); else if (e.key === "ArrowLeft") show(i - 1); }
  function start() {
    role = window.ROLE || ""; if (!role || tip) return;
    steps = role === "board" ? BOARD : RESIDENT.map(s => s.vd && window.VERIFY ? Object.assign({}, s, { d: s.vd }) : s); i = 0;
    hole = document.createElement("div"); hole.id = "tourHole";
    tip = document.createElement("div"); tip.id = "tourTip"; tip.setAttribute("role", "dialog");
    document.body.append(hole, tip);
    tip.addEventListener("click", e => { const b = e.target.closest("[data-t]"); if (!b) return;
      if (b.dataset.t === "next") show(i + 1); else if (b.dataset.t === "prev") show(i - 1); else end(); });
    addEventListener("resize", place); addEventListener("scroll", place, true);
    document.addEventListener("keydown", onKey);
    show(0);
  }
  window.startTour = start;

  // 로그인 후 역할이 정해지면 처음 한 번만 자동으로
  const prevSetRole = window.setRole;
  if (typeof prevSetRole === "function") {
    window.setRole = function (r) {
      const out = prevSetRole.apply(this, arguments);
      if (r && !ls.get(KEY + r)) setTimeout(() => { if (window.ROLE === r && !document.body.classList.contains("gate-on")) start(); }, 900);
      return out;
    };
  }
})();

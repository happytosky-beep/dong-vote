/* 입주민 인증 (v2 전용) — 카카오 로그인 → 동·호 + 관리비 고지서 사진 신청 → 입대의 승인
 * 페이지 전역 사용: view, render, api, getPin, esc, flash
 */
(function () {
  const KAKAO_REST_KEY = "a9189c8d7ef5a32d34bc9e70d349bf44";              // 공개되는 로그인용 키 (client_id)
  const REDIRECT = "https://happytosky-beep.github.io/dong-vote/actionlist/v2/";
  const TK = "ipdae_res_token", ME = "ipdae_res_me";
  const $r = s => document.querySelector(s);
  const ls = { get: k => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }, del: k => { try { localStorage.removeItem(k); } catch (e) {} } };
  const token = () => ls.get(TK);
  let me = null; try { me = JSON.parse(ls.get(ME) || "null"); } catch (e) {}
  let adminList = null, busy = false;
  const STATUS = { none: "인증 신청 전", pending: "⏳ 승인 대기 중", approved: "✅ 인증된 입주민", rejected: "↩ 반려됨", revoked: "⛔ 인증 취소됨" };
  const gated = () => document.body.classList.contains("gate-on");
  const ROLE_NAME = { resident: "입주민", board: "동대표", office: "관리사무소" };
  const roleBadge = r => r === "board" ? ` <span class="rbadge approved">🏛 동대표</span>` : r === "office" ? ` <span class="rbadge approved">🏢 관리사무소</span>` : "";
  const who = x => (x.reqRole === "office" || x.role === "office") ? `관리사무소 ${esc(x.title || "")}` : `${esc(x.dong)}동 ${esc(x.ho)}호`;
  let applyRole = "resident";
  const admin = () => (typeof isAdmin === "function" ? isAdmin() : !!getPin());

  /* ---------- 스타일·영역 ---------- */
  const css = `
  body.res-on #out,body.res-on .bar,body.res-on .chips,body.res-on #kpis,body.res-on .fab,body.res-on main>.acts{display:none!important}
  #res{display:none}body.res-on #res,body.gate-on #res{display:block}
  body.gate-on main>*:not(#res):not(.installbar),body.gate-on .fab,body.gate-on #xlsxBtn,body.gate-on #sync{display:none!important}
  body.role-resident .tab[data-v=plan],body.role-resident .tab[data-v=list],body.role-resident .tab[data-v=contact],body.role-resident .tab[data-v=owner],
  body.role-resident #kpis,body.role-resident .bar,body.role-resident .chips,body.role-resident #xlsxBtn,body.role-resident main>.acts{display:none!important}
  .rgate h2{margin:6px 0 4px;font-size:20px}
  #plan{display:none}body.plan-on #plan{display:block}
  body.plan-on #out,body.plan-on .bar,body.plan-on .chips,body.plan-on #kpis,body.plan-on .fab,body.plan-on main>.acts{display:none!important}
  #plan iframe{width:100%;border:1px solid var(--line);border-radius:12px;background:#fff;min-height:70vh}
  .rcard{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px;margin:10px 0}
  .rcard h3{margin:0 0 6px;font-size:16px}
  .rcard label{display:block;font-size:12px;color:var(--sub);margin:8px 0 3px}
  .rcard input,.rcard select,.rcard textarea{width:100%;padding:9px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit}
  .rgrid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .rrow{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:10px}
  .kakao{background:#FEE500;color:#191919;border:none;border-radius:10px;padding:12px 18px;font:inherit;font-weight:700;cursor:pointer;display:inline-flex;gap:8px;align-items:center}
  .rbadge{display:inline-block;padding:3px 10px;border-radius:999px;font-size:13px;font-weight:700;background:var(--bg);border:1px solid var(--line)}
  .rbadge.approved{background:#2e7d4f;color:#fff;border-color:#2e7d4f}.rbadge.pending{background:#b9770e;color:#fff;border-color:#b9770e}
  .rconsent{font-size:12px;color:var(--sub);background:var(--bg);border-radius:8px;padding:8px 10px;margin-top:8px;line-height:1.6}
  .rconsent label{display:flex!important;gap:6px;align-items:flex-start;color:var(--ink)!important;font-size:13px!important}
  .rconsent input{width:auto!important;margin-top:3px}
  .rroles{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:4px}
  @media (max-width:520px){.rroles{grid-template-columns:1fr}}
  .rrole{display:flex!important;flex-direction:column;gap:2px;margin:0!important;padding:10px 12px;border:1px solid var(--line);border-radius:12px;cursor:pointer;color:var(--ink)!important;font-size:14px!important;letter-spacing:0!important}
  .rrole input{display:none}.rrole span{font-size:12px;color:var(--sub)}
  .rrole.on{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent) inset}
  .rprev{max-width:100%;max-height:260px;border-radius:8px;margin-top:8px;display:block}
  .rapp{border-top:1px dashed var(--line);padding:10px 0}
  .rapp:first-child{border-top:none}
  .rapp img{max-width:100%;max-height:420px;border:1px solid var(--line);border-radius:8px;margin:6px 0;cursor:zoom-in}
  .rapp img.big{max-height:none}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  const root = document.createElement("section"); root.id = "res";
  const out = document.getElementById("out"); out.parentNode.insertBefore(root, out.nextSibling);
  let lastMsg = "";
  function msg(t) { lastMsg = t || ""; const el = $r("#rMsg"); if (el) el.innerHTML = t ? `<div class="note">${esc(t)}</div>` : ""; }

  /* ---------- 서버 호출 (입주민 토큰 자동 첨부) ---------- */
  const baseApi = window.api;
  window.api = function (body) { if (body && !body.token && token()) body.token = token(); return baseApi(body); };
  async function rapi(body) {
    try { return await api(body); }
    catch (e) { if (/로그인이 필요/.test(e.message)) { ls.del(TK); ls.del(ME); me = null; } throw e; }
  }
  function saveMe(m) { me = m; ls.set(ME, JSON.stringify(m)); }

  /* ---------- 카카오 로그인 ---------- */
  function kakaoStart() {
    const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
    try { sessionStorage.setItem("ipdae_res_state", state); } catch (e) {}
    location.href = "https://kauth.kakao.com/oauth/authorize?response_type=code&client_id=" + encodeURIComponent(KAKAO_REST_KEY) +
      "&redirect_uri=" + encodeURIComponent(REDIRECT) + "&state=" + encodeURIComponent(state);
  }
  async function handleReturn() {
    const q = new URLSearchParams(location.search);
    if (!q.has("code") && !q.has("error")) return false;
    const code = q.get("code"), stt = q.get("state");
    history.replaceState(null, "", location.pathname);       // 주소창에서 code 지우기
    let saved = ""; try { saved = sessionStorage.getItem("ipdae_res_state") || ""; sessionStorage.removeItem("ipdae_res_state"); } catch (e) {}
    openTab();
    if (!code) { paint(); msg("카카오 로그인을 취소했어요."); return true; }
    if (!saved || saved !== stt) { paint(); msg("로그인 확인 값이 맞지 않아요. 다시 로그인해 주세요."); return true; }
    paint("loading");
    try { const r = await rapi({ action: "res_login", provider: "kakao", code, redirect: REDIRECT }); ls.set(TK, r.token); saveMe(r.me);
      if (r.me.status === "approved") { location.replace(REDIRECT); return true; }
      paint(); msg("로그인했어요. 아래에서 입주민 인증을 신청해 주세요."); }
    catch (e) { paint(); msg(e.message); }
    return true;
  }
  function openTab() {
    view = "resident";
    document.querySelectorAll(".tab").forEach(x => x.classList.toggle("on", x.dataset.v === "resident"));
    render();
  }

  /* ---------- 사진 줄이기 (최대 1600px JPEG) ---------- */
  function shrink(file) {
    return new Promise((ok, no) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const m = 1600, s = Math.min(1, m / Math.max(img.width, img.height));
        const c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        ok(c.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => no(new Error("사진을 읽지 못했어요. JPG나 PNG 사진을 올려주세요."));
      img.src = url;
    });
  }
  let photoData = "";

  /* ---------- 화면 ---------- */
  function paint(mode) {
    const t = token();
    let h = "";
    if (mode === "loading") h = `<div class="rcard"><h3>🏠 입주민 인증</h3><div class="sub">카카오 로그인 확인 중…</div></div>`;
    else if (!t || !me) h = `<div class="rcard rgate"><h2>이문아이파크자이 3단지</h2><h3>Residents' Lounge</h3>
        <div class="sub">입주민과 입주자대표회의를 위한 전용 공간입니다.<br>카카오로 입장한 뒤 동·호수와 관리비 고지서로 입주민 인증을 신청해 주세요. 입대의 확인 후 이용하실 수 있습니다.</div>
        <div class="rrow"><button class="kakao" data-a="kakao">💬 카카오로 입장하기</button></div>
        <div class="rconsent">카카오에서는 <b>닉네임과 회원 번호</b>만 받아요. 이름·전화번호·이메일은 받지 않아요.</div></div>`;
    else {
      const s = me.status || "none";
      h = `<div class="rcard"><h3>🏠 ${esc(me.nickname || "입주민")}님 <span class="rbadge ${esc(s)}">${STATUS[s] || s}</span>${roleBadge(me.role)}</h3>
        ${s === "approved" ? `<div class="sub">${who(me)} · ${me.role ? "전체 화면을 쓸 수 있어요." : "입주민 전용 기능을 쓸 수 있어요."}</div>` : ""}
        ${s === "pending" ? `<div class="sub">${who(me)} · <b>${ROLE_NAME[me.reqRole] || "입주민"}</b>(으)로 신청했어요. ${me.reqRole && me.reqRole !== "resident" ? "회장(편집 비밀번호 보유자)이" : "입대의가"} 확인한 뒤 승인해요.</div>` : ""}
        ${s === "rejected" || s === "revoked" ? `<div class="sub">사유: ${esc(me.reason || "-")} · 내용을 확인하고 다시 신청해 주세요.</div>` : ""}
        <div class="rrow"><button class="b" data-a="refresh">상태 새로고침</button><button class="b" data-a="logout">로그아웃</button><button class="b danger" data-a="leave">인증 정보 삭제(탈퇴)</button></div></div>
        ${s !== "approved" && s !== "pending" ? applyHtml() : ""}`;
    }
    if (gated() && !(me && me.status === "approved")) h += `<details class="rcard"><summary class="sub">🔑 동대표 · 입대의: 편집 비밀번호로 들어가기</summary>
        <label>편집 비밀번호</label><input id="rPin" type="password" autocomplete="current-password"><div class="rrow"><button class="b" data-a="pinIn">들어가기</button></div></details>`;
    root.innerHTML = h + `<div id="rMsg">${lastMsg ? `<div class="note">${esc(lastMsg)}</div>` : ""}</div>` + (admin() && !gated() ? adminHtml() : "");
    if (admin() && !gated() && adminList === null) loadAdmin();
  }
  function applyHtml() {
    const off = applyRole === "office";
    const opt = (v, l, d) => `<label class="rrole ${applyRole === v ? "on" : ""}"><input type="radio" name="rRole" value="${v}" ${applyRole === v ? "checked" : ""}><b>${l}</b><span>${d}</span></label>`;
    return `<div class="rcard"><h3>📝 회원 인증 신청</h3>
      <label>가입 구분</label>
      <div class="rroles">${opt("resident", "🏠 입주민", "의견·안건·공개 회의록")}${opt("board", "🏛 동대표", "전체 화면 · 회장 승인")}${opt("office", "🏢 관리사무소", "전체 화면 · 회장 승인")}</div>
      ${off ? `<label>직함·이름</label><input id="rTitle" placeholder="예: 관리소장 홍길동">
      <label>재직 확인 사진 (선택 · 명함이나 사원증)</label><input id="rPhoto" type="file" accept="image/*">`
      : `<div class="rgrid"><div><label>동</label><input id="rDong" inputmode="numeric" placeholder="예: 305"></div><div><label>호</label><input id="rHo" inputmode="numeric" placeholder="예: 1203"></div></div>
      <label>관리비 고지서 사진</label><input id="rPhoto" type="file" accept="image/*">
      <div class="sub" style="margin-top:4px">📷 <b>동·호수와 이름이 보이게</b> 찍고, <b>금액 등 나머지는 가려도 돼요.</b></div>`}
      <img id="rPrev" class="rprev" alt="" hidden>
      <div class="rconsent">
        <b>개인정보 수집·이용 안내</b><br>
        · 수집 항목: 카카오 회원 번호·닉네임, ${off ? "직함·이름, 재직 확인 사진(선택)" : "동·호수, 관리비 고지서 사진"}<br>
        · 이용 목적: 입주민 여부 확인과 입주민 전용 서비스 제공<br>
        · 보관: 사진은 확인(승인·반려) 즉시 삭제, 나머지는 탈퇴하거나 자격이 끝날 때까지<br>
        · 동의하지 않을 수 있으며, 이 경우 입주민 전용 기능을 쓸 수 없어요.
        <label style="margin-top:6px"><input type="checkbox" id="rAgree"> 위 내용에 동의합니다</label>
      </div>
      <div class="rrow"><button class="b pri" data-a="apply">인증 신청</button></div></div>`;
  }
  function adminHtml() {
    const L = adminList || [];
    const pend = L.filter(x => x.status === "pending"), done = L.filter(x => x.status !== "pending");
    return `<div class="rcard"><h3>🔑 입주민 승인 (입대의)</h3>
      <div class="sub">사진과 신청 내용을 대조해 승인하세요. 승인·반려하면 사진은 바로 삭제돼요. 동대표·관리사무소 신청은 편집 비밀번호로 들어온 분만 승인할 수 있어요.</div>
      ${adminList === null ? `<div class="sub" style="margin-top:8px">불러오는 중…</div>` : ""}
      ${adminList && !pend.length ? `<div class="sub" style="margin-top:8px">대기 중인 신청이 없어요.</div>` : ""}
      ${pend.map(x => { const need = (x.reqRole || "resident") !== "resident" && !getPin(); return `<div class="rapp"><b>${who(x)}</b> <span class="rbadge ${x.reqRole && x.reqRole !== "resident" ? "pending" : ""}">${ROLE_NAME[x.reqRole] || "입주민"} 신청</span> <span class="sub">· ${esc(x.nickname || "")} · 신청 ${esc(String(x.appliedAt).slice(0, 10))}</span>
        ${x.photo ? `<img src="${x.photo}" alt="확인 사진" data-a="zoom">` : `<div class="sub">${x.reqRole === "office" ? "첨부 사진 없음" : "사진을 불러오지 못했어요"}</div>`}
        <div class="rrow">${need ? `<span class="sub">🔒 편집 비밀번호로 들어온 분만 승인할 수 있어요</span>` : `<button class="b pri" data-a="approve" data-k="${esc(x.key)}">✅ 승인</button>`}
          <input placeholder="반려 사유 (예: 동·호수 불일치)" data-r="${esc(x.key)}" style="flex:1;min-width:160px;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit">
          <button class="b danger" data-a="reject" data-k="${esc(x.key)}">반려</button></div></div>`; }).join("")}
      ${done.length ? `<details style="margin-top:10px"><summary class="sub">처리된 입주민 ${done.length}명</summary>
        ${done.map(x => `<div class="rapp" style="font-size:13px">${who(x)} · ${esc(x.nickname || "")} · ${STATUS[x.status] || x.status}${x.reason ? " (" + esc(x.reason) + ")" : ""}
          ${roleBadge(x.role)}
          ${x.status === "approved" && getPin() ? ` <select data-rolesel="${esc(x.key)}" style="padding:3px 6px;font-size:12px;border-radius:8px;background:var(--bg2);color:var(--ink);border:1px solid var(--line)">${["", "board", "office"].map(v => `<option value="${v}" ${(x.role || "") === v ? "selected" : ""}>${v ? ROLE_NAME[v] : "입주민"} 권한</option>`).join("")}</select>` : ""}
          ${x.status === "approved" ? ` <button class="b" data-a="revoke" data-k="${esc(x.key)}" style="padding:3px 8px;font-size:12px">인증 취소</button>` : ""}</div>`).join("")}</details>` : ""}
      <div class="rrow"><button class="b" data-a="adminReload">새로고침</button></div></div>`;
  }
  async function loadAdmin() {
    try { const r = await api({ action: "res_list", pin: getPin() }); adminList = r.residents || []; }
    catch (e) { adminList = []; msg("승인 목록을 불러오지 못했어요: " + e.message); }
    if (view === "resident") paint();
  }

  /* ---------- 이벤트 ---------- */
  root.addEventListener("change", async e => {
    if (e.target.name === "rRole") { applyRole = e.target.value; photoData = ""; paint(); return; }
    if (e.target.dataset && e.target.dataset.rolesel) {
      try { await api({ action: "res_role", pin: getPin(), key: e.target.dataset.rolesel, role: e.target.value }); adminList = null; paint(); msg(`권한을 「${e.target.value ? ROLE_NAME[e.target.value] : "입주민"}」(으)로 바꿨어요. 그분이 다시 로그인하면 반영돼요.`); }
      catch (er) { msg(er.message); }
      return;
    }
    if (e.target.id !== "rPhoto") return;
    const f = e.target.files && e.target.files[0]; if (!f) return;
    try { photoData = await shrink(f); const p = $r("#rPrev"); p.src = photoData; p.hidden = false; msg(""); }
    catch (er) { photoData = ""; msg(er.message); }
  });
  root.addEventListener("click", async e => {
    const t = e.target.closest("[data-a]"); if (!t || busy) return;
    const a = t.dataset.a;
    if (a === "kakao") return kakaoStart();
    if (a === "zoom") { t.classList.toggle("big"); return; }
    busy = true;
    try {
      if (a === "logout") { ls.del(TK); ls.del(ME); me = null; if (typeof setPin === "function") setPin(""); location.replace(REDIRECT); return; }
      if (a === "refresh") { const r = await rapi({ action: "res_me" }); saveMe(r.me); if (gated() && r.me.status === "approved") { location.replace(REDIRECT); return; } paint(); msg("최신 상태예요."); }
      if (a === "pinIn") { const p = ($r("#rPin").value || "").trim(); if (!p) return; await api({ action: "check", pin: p }); setPin(p); location.replace(REDIRECT); return; }
      if (a === "role") { await api({ action: "res_role", pin: getPin(), key: t.dataset.k, role: t.dataset.r }); adminList = null; paint(); msg(t.dataset.r ? "동대표 권한을 줬어요. 그분이 다시 로그인하면 전체 화면이 보여요." : "동대표 권한을 뺐어요."); }
      if (a === "leave") {
        if (t.dataset.arm !== "1") { t.dataset.arm = "1"; t.textContent = "한 번 더 누르면 인증 정보 삭제"; return; }
        await rapi({ action: "res_leave" }); ls.del(TK); ls.del(ME); me = null; location.replace(REDIRECT); return;
      }
      if (a === "apply") {
        const off = applyRole === "office";
        const dong = off ? "" : ($r("#rDong").value || "").replace(/[^0-9]/g, ""), ho = off ? "" : ($r("#rHo").value || "").replace(/[^0-9]/g, "");
        const title = off ? ($r("#rTitle").value || "").trim() : "";
        if (off && !title) { msg("직함과 이름을 입력해 주세요."); return; }
        if (!off && (!dong || !ho)) { msg("동과 호수를 숫자로 입력해 주세요."); return; }
        if (!off && !photoData) { msg("관리비 고지서 사진을 올려주세요."); return; }
        if (!$r("#rAgree").checked) { msg("개인정보 수집·이용에 동의해야 신청할 수 있어요."); return; }
        t.disabled = true; t.textContent = "신청 중…";
        const r = await rapi({ action: "res_apply", reqRole: applyRole, dong, ho, title, mime: "image/jpeg", photo: photoData ? photoData.split(",")[1] : "" });
        photoData = ""; saveMe(r.me); paint(); msg("신청했어요. 입대의 승인을 기다려 주세요.");
      }
      if (a === "approve" || a === "reject") {
        const k = t.dataset.k, reason = a === "reject" ? ((root.querySelector(`input[data-r="${CSS.escape(k)}"]`) || {}).value || "").trim() : "";
        if (a === "reject" && !reason) { msg("반려 사유를 적어주세요. 신청한 분에게 보여요."); return; }
        await api({ action: "res_decide", pin: getPin(), key: k, decision: a === "approve" ? "approve" : "reject", reason });
        adminList = null; paint(); msg(a === "approve" ? "승인했어요. 확인 사진은 삭제됐어요." : "반려했어요. 확인 사진은 삭제됐어요.");
      }
      if (a === "revoke") {
        if (t.dataset.arm !== "1") { t.dataset.arm = "1"; t.textContent = "한 번 더 누르면 취소"; return; }
        await api({ action: "res_revoke", pin: getPin(), key: t.dataset.k, reason: "입대의 인증 취소" }); adminList = null; paint();
      }
      if (a === "adminReload") { adminList = null; paint(); }
    } catch (er) { msg(er.message); if (t.dataset && t.dataset.a === "apply") { t.disabled = false; t.textContent = "인증 신청"; } }
    finally { busy = false; }
  });

  /* ---------- 운영안 (동대표 전용, 서버에서 받아옴) ---------- */
  const planEl = document.createElement("section"); planEl.id = "plan"; root.parentNode.insertBefore(planEl, root.nextSibling);
  let planLoaded = false;
  async function showPlan() {
    if (planLoaded) return;
    planEl.innerHTML = `<div class="rcard"><div class="sub">운영안 불러오는 중…</div></div>`;
    try {
      const r = await api({ action: "plan_get", pin: getPin() });
      if (!r.html) { planEl.innerHTML = `<div class="rcard"><div class="sub">운영안이 아직 등록되지 않았어요.</div></div>`; return; }
      const html = r.html.replace(/href="\.\/"/g, 'href="' + REDIRECT + '" target="_top"');
      planEl.innerHTML = `<iframe title="운영안" sandbox="allow-same-origin allow-top-navigation-by-user-activation allow-popups"></iframe>`;
      const fr = planEl.querySelector("iframe"); fr.srcdoc = html;
      fr.onload = () => { try { fr.style.height = (fr.contentDocument.documentElement.scrollHeight + 20) + "px"; } catch (e) {} };
      planLoaded = true;
    } catch (e) { planEl.innerHTML = `<div class="rcard"><div class="sub">운영안은 동대표만 볼 수 있어요. (${esc(e.message)})</div></div>`; }
  }

  /* ---------- 탭 연결 ---------- */
  const prevRender = window.render;
  window.render = function () {
    const on = view === "resident", pl = view === "plan" && window.ROLE === "board";
    document.body.classList.toggle("res-on", on);
    document.body.classList.toggle("plan-on", pl);
    if (pl) { document.body.classList.remove("mtg-on"); showPlan(); return; }
    if (!on) return prevRender.apply(this, arguments);
    document.body.classList.remove("mtg-on");
    if (typeof updateChrome === "function") try { updateChrome(); } catch (e) {}
    if (root.innerHTML) return;                         // 1분 자동 새로고침 때 입력 중인 화면 유지
    paint();
  };
  document.querySelectorAll('.tab[data-v="resident"]').forEach(b => b.addEventListener("click", () => { root.innerHTML = ""; lastMsg = ""; }, true));

  window.showGate = function () {
    if (!gated()) return;
    view = "resident"; document.querySelectorAll(".tab").forEach(x => x.classList.toggle("on", x.dataset.v === "resident"));
    root.innerHTML = ""; paint();
    if (token() && me) rapi({ action: "res_me" }).then(r => { saveMe(r.me); if (r.me.status === "approved") location.replace(REDIRECT); else paint(); }).catch(() => paint());
  };
  if (gated()) window.showGate();

  handleReturn().then(done => {
    if (!done && token() && me && me.status === "pending") rapi({ action: "res_me" }).then(r => saveMe(r.me)).catch(() => {});
  });
})();

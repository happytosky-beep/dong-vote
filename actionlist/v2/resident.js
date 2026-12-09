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
  const ROLE_NAME = { resident: "입주민", board: "동대표", office: "관리사무소", verify: "인증 도우미" };
  const roleBadge = r => r === "board" ? ` <span class="rbadge approved">🏛 동대표</span>` : r === "office" ? ` <span class="rbadge approved">🏢 관리사무소</span>` : r === "verify" ? ` <span class="rbadge approved">🔑 인증 도우미</span>` : "";
  const who = x => (x.reqRole === "office" || x.role === "office") ? `관리사무소 ${esc(x.title || "")}` : `${esc(x.dong)}동 ${esc(x.ho)}호${x.occ === "owner" ? OWNER_TAG : ""}`;
  let applyRole = "resident";
  let occ = "";   // "" 이 집에 사는 입주민(세입자 포함) · "owner" 살지 않는 소유주
  const OWNER_TAG = " · 소유주(비거주)";
  const DOCS = {
    "": { label: "관리비 고지서 사진", tip: "📷 <b>동·호수와 이름이 보이게</b> 찍고, <b>금액 등 나머지는 가려도 돼요.</b>", item: "관리비 고지서 사진" },
    owner: { label: "입주증 사진", tip: "🔑 <b>입주증</b>을 찍어 올려 주세요. <b>동·호수와 이름만</b> 보이면 되고, <b>주민등록번호·연락처가 있으면 꼭 가려 주세요.</b>", item: "입주증 사진" }
  };
  const admin = () => (typeof isAdmin === "function" ? isAdmin() : !!getPin());
  // 인증 도우미: 회장이 맡긴 입주민 — 대기 중인 입주민 신청만 보고 승인·반려 (서버가 data 응답의 verify로 알려 줌)
  const verifier = () => !admin() && (window.VERIFY === true || (me && me.status === "approved" && me.role === "verify"));

  /* ---------- 스타일·영역 ---------- */
  const css = `
  body.res-on #out,body.res-on .bar,body.res-on .chips,body.res-on #kpis,body.res-on .fab,body.res-on main>.acts{display:none!important}
  #res{display:none}body.res-on #res,body.gate-on #res{display:block}
  body.gate-on main>*:not(#res):not(.installbar),body.gate-on .fab,body.gate-on #xlsxBtn,body.gate-on #sync{display:none!important}
  body.role-resident .tab[data-v=list],body.role-resident .tab[data-v=contact],body.role-resident .tab[data-v=owner],
  body.role-resident #kpis,body.role-resident .bar,body.role-resident .chips,body.role-resident #xlsxBtn,body.role-resident main>.acts{display:none!important}
  @media (max-width:640px){
    html body header .hrow{flex-direction:column;align-items:stretch;gap:12px}
    html body header h1{font-size:19px;line-height:1.3;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:.03em}
    html body header .sub{font-size:11.5px;letter-spacing:.02em;line-height:1.5;margin-top:4px}
    html body header .sub::before{font-size:9.5px;letter-spacing:.32em;margin:0 0 4px}
    html body header .hbtns{display:flex;flex-wrap:nowrap;gap:8px;width:100%}
    html body header .hbtns>*{flex:1 1 0;min-width:0;width:auto;justify-content:center;text-align:center;padding:9px 4px;font-size:13px;min-height:40px;white-space:nowrap}
    html body header .hbtns>#xlsxBtn{flex-grow:1.5}
    html body header .hbtns a.cafe{gap:5px}
    html body .bar{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
    html body .bar input{grid-column:1/-1}
    html body .bar input,html body .bar select{min-width:0;width:100%}
    html body .bar select{font-size:12.5px;padding:9px 4px 9px 8px;text-overflow:ellipsis}
    html body main,html body header{overflow-x:clip}
  }
  @media (max-width:430px){html body header a.cafe .nv{display:none}}
  .rgate{text-align:center}.rgate h2{margin:6px 0 4px;font-size:20px}
  .rsign{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:16px}
  @media (max-width:560px){.rsign{grid-template-columns:1fr}}
  .rsign button{border:1px solid var(--line);border-radius:12px;padding:14px 10px;background:var(--card);color:var(--ink);font:inherit;cursor:pointer}
  .rsign b{display:block;font-size:16px;margin-bottom:4px}.rsign span{font-size:12px;color:var(--sub)}
  .rcodes{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}
  .rcode{border:1px solid var(--line);border-radius:10px;padding:10px}
  .rcode code{display:block;font-size:20px;letter-spacing:.18em;margin:4px 0 8px;font-weight:700}
  #plan{display:none}body.plan-on #plan{display:block}
  body.plan-on #out,body.plan-on .bar,body.plan-on .chips,body.plan-on #kpis,body.plan-on .fab,body.plan-on main>.acts{display:none!important}
  .planbar{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px}
  #plan iframe{width:100%;border:1px solid var(--line);border-radius:12px;background:#fff;min-height:70vh}
  .rcard{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px;margin:10px 0}
  .ralias{border-top:1px dashed var(--line);margin-top:8px;padding-top:8px}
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
  .roccs{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:4px}
  @media (max-width:420px){.roccs{grid-template-columns:1fr}}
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
    let sr = ""; try { sr = sessionStorage.getItem("ipdae_sign_role") || ""; sessionStorage.removeItem("ipdae_sign_role"); } catch (e) {}
    if (ROLE_NAME[sr]) applyRole = sr;
    try { const r = await rapi({ action: "res_login", provider: "kakao", code, redirect: REDIRECT }); ls.set(TK, r.token); saveMe(r.me);
      if (r.me.status === "approved" && (r.me.role || applyRole === "resident")) { location.replace(REDIRECT); return true; }
      paint(); msg(applyRole === "resident" ? "로그인했어요. 아래에서 입주민 인증을 신청해 주세요." : `로그인했어요. 아래에 ${ROLE_NAME[applyRole]} 가입 코드를 입력해 주세요.`); }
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
    else if ((!t || !me) && !gated()) h = "";
    else if (!t || !me) h = `<div class="rcard rgate"><h2>이문아이파크자이 3단지</h2><h3>Residents' Lounge</h3>
        <div class="sub">입주민과 입주자대표회의를 위한 전용 공간입니다.<br>처음이시면 가입 유형을 골라 주세요. 카카오 로그인 후 가입을 이어가요.</div>
        <div class="rsign">
          <button data-a="sign" data-r="resident"><b>입주민 · 소유주</b><span>동·호수 + 관리비 고지서<br>(안 사는 소유주는 입주증)</span></button>
          <button data-a="sign" data-r="board"><b>동대표</b><span>동대표 가입 코드로<br>바로 입장</span></button>
          <button data-a="sign" data-r="office"><b>관리사무소</b><span>관리사무소 가입 코드로<br>바로 입장</span></button>
        </div>
        <div class="rrow" style="justify-content:center"><button class="kakao" data-a="kakao">💬 이미 가입했어요 · 카카오로 입장</button></div>
        <div class="rconsent">카카오에서는 <b>닉네임과 회원 번호</b>만 받아요. 이름·전화번호·이메일은 받지 않아요.</div>
        <div class="rrow" style="justify-content:center;margin-top:12px"><button class="b" data-theme-btn data-a="theme">${typeof themeLabel === "function" ? themeLabel() : "☀️ 밝게"}</button></div></div>`;
    else {
      const s = me.status || "none";
      h = `<div class="rcard"><h3>🏠 ${esc(me.alias || me.nickname || "입주민")}님 <span class="rbadge ${esc(s)}">${STATUS[s] || s}</span>${roleBadge(me.role)}</h3>
        ${aliasHtml()}
        ${s === "approved" ? `<div class="sub">${who(me)} · ${me.role === "board" || me.role === "office" ? "전체 화면을 쓸 수 있어요." : me.role === "verify" ? "입주민 기능을 쓰고, 아래에서 입주민 인증 신청을 승인·반려해요." : "입주민 전용 기능을 쓸 수 있어요."}</div>` : ""}
        ${s === "pending" ? `<div class="sub">${who(me)} · <b>${ROLE_NAME[me.reqRole] || "입주민"}</b>(으)로 신청했어요. ${me.reqRole && me.reqRole !== "resident" ? "회장(편집 비밀번호 보유자)이" : "입대의 또는 입대의가 맡긴 인증 도우미가"} 확인한 뒤 승인해요.</div>` : ""}
        ${s === "rejected" || s === "revoked" ? `<div class="sub">사유: ${esc(me.reason || "-")} · 내용을 확인하고 다시 신청해 주세요.</div>` : ""}
        <div class="rrow"><button class="b" data-a="refresh">상태 새로고침</button><button class="b" data-a="logout">로그아웃</button><button class="b danger" data-a="leave">인증 정보 삭제(탈퇴)</button></div></div>
        ${(s !== "approved" && s !== "pending") || (s !== "approved" && applyRole !== "resident") || (s === "approved" && !me.role && applyRole !== "resident") ? applyHtml() : ""}`;
    }
    if (gated() && !(me && me.status === "approved")) h += `<details class="rcard"><summary class="sub">🔑 회장 전용 · 편집 비밀번호로 들어가기</summary>
        <label>편집 비밀번호</label><input id="rPin" type="password" autocomplete="current-password"><div class="rrow"><button class="b" data-a="pinIn">들어가기</button></div></details>`;
    const adm = (admin() || verifier()) && !gated();
    root.innerHTML = h + `<div id="rMsg">${lastMsg ? `<div class="note">${esc(lastMsg)}</div>` : ""}</div>` + (adm ? adminHtml() : "");
    if (adm && adminList === null) loadAdmin();
  }
  function aliasHtml() {
    if (!me || !me.alias) return `<div class="ralias"><span class="sub">🙂 닉네임은 다음 로그인 때 자동으로 만들어져요.</span> <button class="b" data-a="aliasRandom">지금 만들기</button></div>`;
    return `<div class="ralias">
      <div class="sub">🙂 라운지에서 쓰는 닉네임이에요. 의견 글에는 동·호수 대신 이 이름이 보여요. (카카오 닉네임: ${esc(me.nickname || "-")})</div>
      <div class="rrow" style="align-items:center"><input id="rAlias" value="${esc(me.alias)}" maxlength="12" aria-label="닉네임" style="flex:1;min-width:140px;padding:9px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit">
        <button class="b pri" data-a="aliasSave">저장</button><button class="b" data-a="aliasRandom" title="형용사+동물로 새로 뽑기">🎲 새로 뽑기</button></div>
      <div class="sub" style="font-size:12px">2~12자 · 한글·영문·숫자 · 동·호수는 넣을 수 없어요</div></div>`;
  }
  function applyHtml() {
    const off = applyRole === "office", res = applyRole === "resident";
    const opt = (v, l, d) => `<label class="rrole ${applyRole === v ? "on" : ""}"><input type="radio" name="rRole" value="${v}" ${applyRole === v ? "checked" : ""}><b>${l}</b><span>${d}</span></label>`;
    return `<div class="rcard"><h3>📝 회원 인증 신청</h3>
      <label>가입 구분</label>
      <div class="rroles">${opt("resident", "🏠 입주민·소유주", "의견·안건·공개 회의록")}${opt("board", "🏛 동대표", "가입 코드 · 바로 입장")}${opt("office", "🏢 관리사무소", "가입 코드 · 바로 입장")}</div>
      ${!res ? `${off ? `<label>직함·이름</label><input id="rTitle" placeholder="예: 관리소장 홍길동">`
        : `<div class="rgrid"><div><label>동</label><input id="rDong" inputmode="numeric" placeholder="예: 305"></div><div><label>호</label><input id="rHo" inputmode="numeric" placeholder="예: 1203"></div></div>`}
      <label>${off ? "관리사무소" : "동대표"} 가입 코드</label><input id="rCode" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="회장에게 받은 8자리 코드" style="letter-spacing:.15em;text-transform:uppercase">
      <div class="sub" style="margin-top:4px">🔐 코드가 맞으면 바로 ${off ? "관리사무소" : "동대표"} 화면으로 들어가요. 5번 틀리면 30분 동안 막혀요.</div>`
      : `<div class="rgrid"><div><label>동</label><input id="rDong" inputmode="numeric" placeholder="예: 305"></div><div><label>호</label><input id="rHo" inputmode="numeric" placeholder="예: 1203"></div></div>
      <label>이 집에</label>
      <div class="roccs">${[["", "🏠 살고 있어요", "세입자 포함 · 관리비 고지서로 확인"], ["owner", "🔑 소유주지만 살지 않아요", "등기 전이라 입주증으로 확인"]].map(([v, l, d]) =>
        `<label class="rrole ${occ === v ? "on" : ""}"><input type="radio" name="rOcc" value="${v}" ${occ === v ? "checked" : ""}><b>${l}</b><span>${d}</span></label>`).join("")}</div>
      <label id="rDocL">${DOCS[occ].label}</label><input id="rPhoto" type="file" accept="image/*">
      <div class="sub" id="rDocTip" style="margin-top:4px">${DOCS[occ].tip}</div>`}
      <img id="rPrev" class="rprev" alt="" hidden>
      <div class="rconsent">
        <b>개인정보 수집·이용 안내</b><br>
        · 수집 항목: 카카오 회원 번호·닉네임, ${off ? "직함·이름" : res ? `동·호수, 사는지 여부, <span id="rDocI">${DOCS[occ].item}</span>` : "동·호수"} (카카오의 전화번호·이메일·프로필 사진은 받지 않아요)<br>
        · 이용 목적: 입주민 여부 확인과 입주민 전용 서비스 제공<br>
        ${res ? "· 확인하는 사람: 입대의(동대표), 또는 입대의가 맡긴 인증 도우미(입주민)<br>" : ""}
        · 보관: 사진은 확인(승인·반려)하는 즉시 영구 삭제, 나머지는 탈퇴하거나 자격이 끝날 때까지. 탈퇴하면 인증 정보와 닉네임을 지우고, 쓴 의견은 「탈퇴한 이웃」 이름으로 남아요<br>
        · 동의하지 않을 수 있으며, 이 경우 입주민 전용 기능을 쓸 수 없어요.
        <label style="margin-top:6px"><input type="checkbox" id="rAgree"> 위 내용에 동의합니다</label>
      </div>
      <div class="rrow"><button class="b pri" data-a="apply">${res ? "인증 신청" : "코드로 가입"}</button></div></div>`;
  }
  function adminHtml() {
    const L = adminList || [];
    const pend = L.filter(x => x.status === "pending"), done = L.filter(x => x.status !== "pending");
    const codes = getPin() ? `<div class="rcard"><h3>🔐 동대표·관리사무소 가입 코드</h3>
      <div class="sub">이 코드를 아는 사람은 카카오 로그인 후 바로 동대표·관리사무소 화면으로 들어와요. 단톡방이 아니라 해당하는 분에게만 따로 전해 주세요. 새로 만들면 예전 코드는 바로 못 써요(이미 가입한 분은 그대로).</div>
      ${codeInfo === null ? `<div class="sub" style="margin-top:8px">불러오는 중…</div>` : `<div class="rcodes">${["board", "office"].map(k => `<div class="rcode"><span class="sub">${k === "board" ? "🏛 동대표" : "🏢 관리사무소"}</span>
        <code>${codeInfo[k] ? esc(codeInfo[k]) : "—"}</code><button class="b" data-a="regen" data-r="${k}">${codeInfo[k] ? "새 코드 만들기" : "코드 만들기"}</button></div>`).join("")}</div>`}</div>` : "";
    const vo = verifier();
    return codes + `<div class="rcard"><h3>🔑 입주민 승인 (${vo ? "인증 도우미" : "입대의"})</h3>
      <div class="sub">${vo ? "회장이 맡긴 인증 도우미 화면이에요. 신청한 동·호수와 관리비 고지서 사진(안 사는 소유주는 입주증)을 대조해 승인하거나 반려해 주세요. 처리하면 사진은 바로 삭제되고, 누가 처리했는지 기록돼요. <b>사진 속 정보는 캡처하거나 다른 곳에 옮기지 마세요.</b>"
        : "사진과 신청 내용을 대조해 승인하세요. 「소유주(비거주)」 신청은 입주증으로, 이름과 동·호수만 맞으면 돼요. 승인·반려하면 사진은 바로 삭제돼요. 동대표·관리사무소 신청은 편집 비밀번호로 들어온 분만 승인할 수 있어요."}</div>
      ${adminList === null ? `<div class="sub" style="margin-top:8px">불러오는 중…</div>` : ""}
      ${adminList && !pend.length ? `<div class="sub" style="margin-top:8px">대기 중인 신청이 없어요.</div>` : ""}
      ${pend.map(x => { const need = (x.reqRole || "resident") !== "resident" && !getPin(); return `<div class="rapp"><b>${who(x)}</b> <span class="rbadge ${x.reqRole && x.reqRole !== "resident" ? "pending" : ""}">${ROLE_NAME[x.reqRole] || "입주민"} 신청</span> <span class="sub">· ${esc(x.nickname || "")} · 신청 ${esc(String(x.appliedAt).slice(0, 10))}</span>
        ${x.photo ? `<img src="${x.photo}" alt="확인 사진" data-a="zoom">` : `<div class="sub">${x.reqRole === "office" ? "첨부 사진 없음" : "사진을 불러오지 못했어요"}</div>`}
        <div class="rrow">${need ? `<span class="sub">🔒 편집 비밀번호로 들어온 분만 승인할 수 있어요</span>` : `<button class="b pri" data-a="approve" data-k="${esc(x.key)}">✅ 승인</button>`}
          <input placeholder="반려 사유 (예: 동·호수 불일치)" data-r="${esc(x.key)}" style="flex:1;min-width:160px;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit">
          <button class="b danger" data-a="reject" data-k="${esc(x.key)}">반려</button></div></div>`; }).join("")}
      ${done.length ? `<details style="margin-top:10px"><summary class="sub">처리된 입주민 ${done.length}명</summary>
        ${done.map(x => `<div class="rapp" style="font-size:13px">${who(x)} · ${esc(x.nickname || "")} · ${STATUS[x.status] || x.status}${x.reason ? " (" + esc(x.reason) + ")" : ""}${x.decidedBy ? ` <span class="sub">· 처리: ${esc(x.decidedBy)}</span>` : ""}
          ${roleBadge(x.role)}
          ${x.status === "approved" && getPin() ? ` <select data-rolesel="${esc(x.key)}" style="padding:3px 6px;font-size:12px;border-radius:8px;background:var(--bg2);color:var(--ink);border:1px solid var(--line)">${["", "verify", "board", "office"].map(v => `<option value="${v}" ${(x.role || "") === v ? "selected" : ""}>${v ? ROLE_NAME[v] : "입주민"} 권한</option>`).join("")}</select>` : ""}
          ${x.status === "approved" ? ` <button class="b" data-a="revoke" data-k="${esc(x.key)}" style="padding:3px 8px;font-size:12px">인증 취소</button>` : ""}</div>`).join("")}</details>` : ""}
      <div class="rrow"><button class="b" data-a="adminReload">새로고침</button></div></div>`;
  }
  let codeInfo = null;
  async function loadCodes(regen) {
    try { const r = await api({ action: "res_codes", pin: getPin(), regen: regen || "" }); codeInfo = { board: r.board, office: r.office }; }
    catch (e) { codeInfo = { board: "", office: "" }; msg("가입 코드를 불러오지 못했어요: " + e.message); }
    if (view === "resident") paint();
  }
  async function loadAdmin() {
    if (getPin() && codeInfo === null) loadCodes();
    try { const r = await api({ action: "res_list", pin: getPin() }); adminList = r.residents || []; }
    catch (e) { adminList = []; msg("승인 목록을 불러오지 못했어요: " + e.message); }
    if (view === "resident") paint();
  }

  /* ---------- 이벤트 ---------- */
  root.addEventListener("change", async e => {
    if (e.target.name === "rRole") { applyRole = e.target.value; photoData = ""; paint(); return; }
    if (e.target.name === "rOcc") {
      occ = e.target.value === "owner" ? "owner" : "";
      root.querySelectorAll('input[name="rOcc"]').forEach(x => x.closest(".rrole").classList.toggle("on", x.checked));
      const d = DOCS[occ]; $r("#rDocL").textContent = d.label; $r("#rDocTip").innerHTML = d.tip; $r("#rDocI").textContent = d.item;
      return;
    }
    if (e.target.dataset && e.target.dataset.rolesel) {
      try { await api({ action: "res_role", pin: getPin(), key: e.target.dataset.rolesel, role: e.target.value }); adminList = null; paint(); msg(e.target.value === "verify" ? "「인증 도우미」로 맡겼어요. 그분이 라운지를 새로고침하면 🏠 입주민 탭에 승인 목록이 생겨요. 입주민 신청 승인·반려만 할 수 있어요." : `권한을 「${e.target.value ? ROLE_NAME[e.target.value] : "입주민"}」(으)로 바꿨어요. 그분이 다시 로그인하면 반영돼요.`); }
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
    if (a === "kakao") { try { sessionStorage.removeItem("ipdae_sign_role"); } catch (er) {} return kakaoStart(); }
    if (a === "sign") { try { sessionStorage.setItem("ipdae_sign_role", t.dataset.r); } catch (er) {} return kakaoStart(); }
    if (a === "theme") { if (typeof toggleTheme === "function") toggleTheme(); return; }
    if (a === "zoom") { t.classList.toggle("big"); return; }
    busy = true;
    try {
      if (a === "logout") { ls.del(TK); ls.del(ME); me = null; if (typeof setPin === "function") setPin(""); location.replace(REDIRECT); return; }
      if (a === "refresh") { const r = await rapi({ action: "res_me" }); saveMe(r.me); if (gated() && r.me.status === "approved") { location.replace(REDIRECT); return; } paint(); msg("최신 상태예요."); }
      if (a === "aliasSave" || a === "aliasRandom") {
        const body = a === "aliasRandom" ? { action: "res_alias", random: true } : { action: "res_alias", alias: ($r("#rAlias").value || "").trim() };
        const r = await rapi(body); saveMe(r.me); paint(); msg(a === "aliasRandom" ? `새 닉네임: ${r.me.alias}` : "닉네임을 바꿨어요.");
      }
      if (a === "pinIn") { const p = ($r("#rPin").value || "").trim(); if (!p) return; await api({ action: "check", pin: p }); setPin(p); location.replace(REDIRECT); return; }
      if (a === "role") { await api({ action: "res_role", pin: getPin(), key: t.dataset.k, role: t.dataset.r }); adminList = null; paint(); msg(t.dataset.r ? "동대표 권한을 줬어요. 그분이 다시 로그인하면 전체 화면이 보여요." : "동대표 권한을 뺐어요."); }
      if (a === "leave") {
        if (t.dataset.arm !== "1") { t.dataset.arm = "1"; t.textContent = "한 번 더 누르면 인증 정보 삭제"; return; }
        await rapi({ action: "res_leave" }); ls.del(TK); ls.del(ME); me = null; location.replace(REDIRECT); return;
      }
      if (a === "apply") {
        const off = applyRole === "office", res = applyRole === "resident";
        const code = res ? "" : ($r("#rCode").value || "").trim();
        if (!res && !code) { msg("회장에게 받은 가입 코드를 입력해 주세요."); return; }
        const dong = off ? "" : ($r("#rDong").value || "").replace(/[^0-9]/g, ""), ho = off ? "" : ($r("#rHo").value || "").replace(/[^0-9]/g, "");
        const title = off ? ($r("#rTitle").value || "").trim() : "";
        if (off && !title) { msg("직함과 이름을 입력해 주세요."); return; }
        if (!off && (!dong || !ho)) { msg("동과 호수를 숫자로 입력해 주세요."); return; }
        if (res && !photoData) { msg(occ === "owner" ? "입주증 사진을 올려주세요." : "관리비 고지서 사진을 올려주세요."); return; }
        if (!$r("#rAgree").checked) { msg("개인정보 수집·이용에 동의해야 신청할 수 있어요."); return; }
        t.disabled = true; t.textContent = res ? "신청 중…" : "확인 중…";
        const r = await rapi({ action: "res_apply", reqRole: applyRole, occ: res ? occ : "", dong, ho, title, code, mime: "image/jpeg", photo: res && photoData ? photoData.split(",")[1] : "" });
        photoData = ""; saveMe(r.me);
        if (r.me.status === "approved") { msg("가입됐어요. 들어가는 중…"); location.replace(REDIRECT); return; }
        paint(); msg("신청했어요. 입대의 승인을 기다려 주세요.");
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
      if (a === "adminReload") { adminList = null; codeInfo = null; paint(); }
      if (a === "regen") {
        if (t.dataset.arm !== "1") { t.dataset.arm = "1"; t.textContent = "한 번 더 누르면 새 코드"; return; }
        codeInfo = null; paint(); await loadCodes(t.dataset.r); msg("새 가입 코드를 만들었어요. 예전 코드는 이제 쓸 수 없어요.");
      }
    } catch (er) { msg(er.message); if (t.dataset && t.dataset.a === "apply") { t.disabled = false; t.textContent = applyRole === "resident" ? "인증 신청" : "코드로 가입"; } }
    finally { busy = false; }
  });

  /* ---------- 운영안: 동대표 = 비공개 드라이브의 전체 운영안 · 입주민 = 공개 운영 안내(guide.html) ---------- */
  const planEl = document.createElement("section"); planEl.id = "plan"; root.parentNode.insertBefore(planEl, root.nextSibling);
  const GUIDE = "guide.html?v=1";
  let planMode = "board", planHtml = null;
  function planFrame(src, doc) {
    const fr = document.createElement("iframe"); fr.title = "운영안";
    fr.setAttribute("sandbox", "allow-same-origin allow-top-navigation-by-user-activation allow-popups");
    fr.onload = () => { try { fr.style.height = (fr.contentDocument.documentElement.scrollHeight + 20) + "px"; } catch (e) {} };
    if (doc != null) fr.srcdoc = doc; else fr.src = src;
    return fr;
  }
  async function showPlan() {
    const board = window.ROLE === "board", want = board ? planMode : "guide";
    if (planEl.dataset.shown === want) return;
    planEl.dataset.shown = want;
    const bar = board ? `<div class="planbar"><button class="b ${want === "board" ? "pri" : ""}" data-plan="board">📋 동대표용 운영안</button><button class="b ${want === "guide" ? "pri" : ""}" data-plan="guide">👀 입주민 화면</button></div>` : "";
    if (want === "guide") { planEl.innerHTML = bar; planEl.append(planFrame(GUIDE)); return; }
    planEl.innerHTML = bar + `<div class="rcard"><div class="sub">운영안 불러오는 중…</div></div>`;
    try {
      if (planHtml === null) { const r = await api({ action: "plan_get", pin: getPin() }); planHtml = r.html ? r.html.replace(/href="\.\/"/g, 'href="' + REDIRECT + '" target="_top"') : ""; }
      if (planEl.dataset.shown !== "board") return;            // 그사이 입주민 화면으로 바꿈
      if (!planHtml) { planEl.innerHTML = bar + `<div class="rcard"><div class="sub">운영안이 아직 등록되지 않았어요.</div></div>`; return; }
      planEl.innerHTML = bar; planEl.append(planFrame(null, planHtml));
    } catch (e) { planEl.dataset.shown = ""; planEl.innerHTML = bar + `<div class="rcard"><div class="sub">운영안을 불러오지 못했어요. (${esc(e.message)})</div></div>`; }
  }
  planEl.addEventListener("click", e => { const b = e.target.closest("[data-plan]"); if (!b) return; planMode = b.dataset.plan === "guide" ? "guide" : "board"; showPlan(); });

  /* ---------- 탭 연결 ---------- */
  const prevRender = window.render;
  window.render = function () {
    const on = view === "resident", pl = view === "plan" && !!window.ROLE;
    const pt = document.querySelector('.tab[data-v="plan"]'); if (pt) pt.textContent = window.ROLE === "board" ? "📋 운영안" : "📘 운영 안내";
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

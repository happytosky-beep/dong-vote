/* 🌳 3D 조경 탭 — 조경 3D 모형(../../landscape3d/)을 라운지 안에서 바로 열기
 * · 탭을 처음 열 때만 불러오고(무거움), 다른 탭에 다녀와도 보던 화면을 그대로 둠
 * · 의견함의 「3D에서 이 자리 보기」·「3D 조경 페이지」 링크는 새 창 대신 이 탭으로 열림
 * · 3D 화면에서 보낸 「의견·버그」는 의견함에 「3D 조경」으로 접수 (land3d → voc3d_add)
 * 페이지 전역 사용: view, render, updateChrome
 */
(function () {
  const SRC = new URL("../../landscape3d/", location.href).href;
  const css = `
  #land{display:none}body.land-on #land{display:block}
  body.land-on #out,body.land-on .bar,body.land-on .chips,body.land-on #kpis,body.land-on .fab,body.land-on main>.acts,
  body.land-on #res,body.land-on #plan,body.land-on #mtg,body.land-on #faqBox{display:none!important}
  .l3-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0 8px;font-size:13px;color:var(--sub)}
  .l3-bar b{color:var(--ink);font-weight:600}
  .l3-bar span{flex:1;min-width:150px}
  .l3-bar a{flex:none;font-size:13px;color:var(--ink);text-decoration:none;border:1px solid var(--line);border-radius:999px;padding:5px 11px;white-space:nowrap}
  .l3-bar a:hover{border-color:#5f9a6b}
  #land iframe{display:block;width:100%;border:1px solid var(--line);border-radius:14px;background:#cfd8cf;height:600px}
  @media (max-width:640px){.l3-bar span{display:none}#land iframe{border-radius:10px}}`;
  document.head.insertAdjacentHTML("beforeend", `<style>${css}</style>`);

  // 탭: 「💬 입주민 의견」 바로 뒤
  const op = document.querySelector('.tab[data-v="opinions"]');
  const tab = document.createElement("button");
  tab.className = "tab"; tab.dataset.v = "land3d"; tab.textContent = "🌳 3D 조경";
  op.after(tab);
  tab.onclick = () => go();

  // 3D 화면 자리
  const box = document.createElement("div"); box.id = "land";
  box.innerHTML = `<div class="l3-bar"><span><b>조경 3D 모형</b> · 시간 막대로 1년 계절 변화를 보고, 「의견·버그」로 고칠 점을 보내면 의견함에 「3D 조경」으로 들어가요.</span>` +
    `<a id="l3New" href="${SRC}" target="_blank" rel="noopener">새 창에서 크게 ↗</a></div><iframe id="l3F" title="이문아이파크자이 3단지 조경 3D" allow="fullscreen; clipboard-write"></iframe>`;
  document.getElementById("out").after(box);
  const fr = box.querySelector("iframe");
  let want = SRC;   // 열 주소 (의견의 「이 자리 보기」면 ?at=…)

  function fit() {
    if (!document.body.classList.contains("land-on")) return;
    const tabs = document.querySelector(".tabs"), bar = box.querySelector(".l3-bar");
    const h = Math.max(420, innerHeight - tabs.offsetHeight - bar.offsetHeight - 24);
    fr.style.height = h + "px";
    return tabs;
  }
  function show(enter) {
    const tabs = fit();
    if (fr.dataset.src !== want) { fr.dataset.src = want; fr.src = want; box.querySelector("#l3New").href = want; }
    // 탭 줄이 화면 맨 위에 오게 → 아래는 전부 3D (휴대폰에서도 탭으로 바로 돌아올 수 있음)
    if (enter && tabs) requestAnimationFrame(() => window.scrollTo({ top: Math.max(0, tabs.getBoundingClientRect().top + scrollY - 6), behavior: "smooth" }));
  }
  function go(url) {
    if (url) want = url;
    document.body.classList.remove("land-on");   // 다시 누르거나 링크로 오면 탭 줄 위치로 다시 맞춤
    view = "land3d";
    document.querySelectorAll(".tab").forEach(x => x.classList.toggle("on", x.dataset.v === "land3d"));
    render();
  }
  addEventListener("resize", fit);

  // 의견함의 3D 링크 → 이 탭에서 열기 (Ctrl·⌘·Shift 누르면 원래대로 새 창)
  document.addEventListener("click", e => {
    const a = e.target instanceof Element && e.target.closest("a.go3d");
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    let u; try { u = new URL(a.href); } catch (x) { return; }
    if (!/\/landscape3d\/$/.test(u.pathname)) return;
    e.preventDefault();
    go(SRC + u.search);
  }, true);

  /* ---------- 탭 연결 ---------- */
  const prevRender = window.render;
  window.render = function () {
    const on = view === "land3d" && !!window.ROLE, enter = on && !document.body.classList.contains("land-on");
    document.body.classList.toggle("land-on", on);
    try { if (fr.contentWindow) fr.contentWindow.__paused = !on; } catch (e) {}   // 다른 탭에 있는 동안 3D 그리기 멈춤 (배터리)
    if (!on) return prevRender.apply(this, arguments);
    ["res-on", "plan-on", "mtg-on", "staff-on", "faq-on"].forEach(c => document.body.classList.remove(c));
    if (typeof updateChrome === "function") try { updateChrome(); } catch (e) {}
    show(enter);   // 1분 자동 새로고침 때는 주소가 같아 다시 불러오지도, 스크롤을 옮기지도 않음
  };
})();

/* 앱처럼 설치 — 서비스 워커 등록 + 설치 안내 (안드로이드: 설치 버튼, 아이폰: 홈 화면에 추가 안내) */
(function () {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (standalone) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);
  let dismissed = false; try { dismissed = localStorage.getItem("ipdae_install_off") === "1"; } catch (e) {}
  if (dismissed) return;

  const bar = document.createElement("div");
  bar.className = "installbar";
  const main = document.querySelector("main");
  main.insertBefore(bar, main.firstChild);
  const close = () => { bar.classList.remove("on"); try { localStorage.setItem("ipdae_install_off", "1"); } catch (e) {} };

  let deferred = null;
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault(); deferred = e;
    bar.innerHTML = `<span><b>3단지 라운지</b>를 앱처럼 설치하면 홈 화면에서 바로 열 수 있어요.</span>
      <span style="display:flex;gap:6px"><button class="b pri" data-i="go">📲 설치</button><button class="b" data-i="no">닫기</button></span>`;
    bar.classList.add("on");
  });
  if (ios) {
    bar.innerHTML = `<span><b>홈 화면에 추가</b>하면 앱처럼 쓸 수 있어요 — Safari 아래 <b>공유</b>(□↑) → <b>홈 화면에 추가</b></span>
      <button class="b" data-i="no">닫기</button>`;
    bar.classList.add("on");
  }
  bar.addEventListener("click", async e => {
    const t = e.target.closest("[data-i]"); if (!t) return;
    if (t.dataset.i === "no") return close();
    if (t.dataset.i === "go" && deferred) { deferred.prompt(); try { await deferred.userChoice; } catch (er) {} deferred = null; close(); }
  });
  window.addEventListener("appinstalled", close);
})();

/* 입대의 회의록 — 녹음·실시간 받아쓰기·안건별 결정·저장 (v1·v2 공용)
 * 페이지의 전역 함수/변수를 사용: items, view, render, load, api, getPin, setPin, esc, mt, agOrd, flash
 * 저장소: Apps Script 웹 앱 (minutes_save / minutes_list / minutes_delete / audio_save)
 */
(function () {
  const DRAFT = "ipdae_mtg_draft";
  const SEG_MS = 15 * 60 * 1000;          // 15분마다 녹음 파일을 끊어서 바로 업로드
  const RESULTS = ["", "의결", "보류", "부결"];
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const $m = s => document.querySelector(s);
  const pad = n => String(n).padStart(2, "0");
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const hm = t => { const d = t ? new Date(t) : new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const md = s => { const p = String(s || "").split("-"); return p.length === 3 ? `${+p[1]}/${+p[2]}` : s; };
  const ymdK = s => { const p = String(s || "").split("-"); return p.length === 3 ? `${p[0]}년 ${+p[1]}월 ${+p[2]}일` : s; };

  const lsGet = k => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const numOnly = v => (v === null || v === undefined ? "" : String(v)).replace(/[^0-9]/g, "");
  function quorumNote(m) {
    m = m || st; const mem = +numOnly(m.members), pre = +numOnly(m.present);
    if (!mem) return "";
    const half = Math.floor(mem / 2) + 1;
    return `<span class="sub">재적 과반 ${half}명${pre ? (pre >= half ? " · 출석 과반 충족" : " · ⚠ 출석이 재적 과반에 못 미쳐요") : ""} (의결 기준은 관리규약 확인)</span>`;
  }
  const voteStr = v => { v = v || {}; const has = k => v[k] !== undefined && v[k] !== null && v[k] !== "";
    return (has("for") || has("against") || has("abstain")) ? `찬 ${v.for || 0} · 반 ${v.against || 0} · 기 ${v.abstain || 0}` : ""; };

  let st = null;            // 진행 중인 회의 (localStorage 초안)
  let screen = "";          // gate | home | live | finish | doc
  let docData = null, listData = null, playUrl = "";

  /* ---------- 스타일 ---------- */
  const css = `
  body.mtg-on #out,body.mtg-on .bar,body.mtg-on .chips,body.mtg-on #kpis,body.mtg-on .fab,body.mtg-on main>.acts{display:none!important}
  #mtg{display:none}body.mtg-on #mtg{display:block}
  .tabs{overflow-x:auto;-webkit-overflow-scrolling:touch}.tab{white-space:nowrap;min-width:max-content}
  .mcard{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px;margin:10px 0}
  .mcard h3{margin:0 0 6px;font-size:16px}
  .mgrid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  @media (max-width:520px){.mgrid{grid-template-columns:1fr}}
  .mcard label,.acard label{display:block;font-size:12px;color:var(--sub);margin:8px 0 3px}
  .mcard input,.mcard select,.mcard textarea,.acard input,.acard select,.acard textarea{width:100%;padding:9px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit}
  .mcard textarea,.acard textarea{min-height:70px}
  .mrow label{display:inline-flex;align-items:center;gap:4px;margin:0}.mrow label input{width:auto}
  .mrow{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:10px}
  .recbar{position:sticky;top:env(safe-area-inset-top,0px);z-index:5;background:var(--card);border:2px solid var(--line);border-radius:12px;padding:10px 12px;margin:10px 0;box-shadow:0 2px 10px rgba(0,0,0,.08)}
  .recbar.on{border-color:#c0392b}
  .recdot{display:inline-block;width:10px;height:10px;border-radius:50%;background:#aaa;margin-right:6px;vertical-align:middle}
  .recbar.on .recdot{background:#c0392b;animation:mblink 1s infinite}
  @keyframes mblink{50%{opacity:.25}}
  .rectime{font-variant-numeric:tabular-nums;font-weight:700}
  .mstat{font-size:12px;color:var(--sub);margin-top:6px}
  .consent{background:rgba(192,57,43,.08);border:1px solid rgba(192,57,43,.35);color:var(--ink);border-radius:10px;padding:8px 10px;font-size:13px;margin:8px 0}
  .anav{display:flex;gap:6px;overflow-x:auto;padding:4px 0 8px;-webkit-overflow-scrolling:touch}
  .anav button{white-space:nowrap}
  .anav button.cur{background:var(--accent);color:#fff;border-color:var(--accent)}
  .acard{background:var(--card);border:1px solid var(--line);border-left:5px solid var(--lo);border-radius:12px;padding:10px 12px;margin:8px 0}
  .acard.cur{border-left-color:#c0392b;box-shadow:0 0 0 2px rgba(192,57,43,.15)}
  .acard .at{font-weight:700}
  .acard textarea.tr{min-height:110px;font-size:13px}
  .interim{font-size:13px;color:var(--sub);font-style:italic;min-height:1.2em;margin-top:4px}
  .res-의결{color:#2e7d4f;font-weight:700}.res-보류{color:#b9770e;font-weight:700}.res-부결{color:#c0392b;font-weight:700}
  .recbar .spk{margin-top:6px;border-top:1px dashed var(--line);padding-top:6px}
  .recbar .spk .anav{padding-bottom:2px}.recbar .spk .b{padding:6px 10px;font-size:13px}
  .votes{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px}
  .votes label{display:inline-flex!important;align-items:center;gap:4px;margin:0!important;font-size:13px;color:var(--ink)!important}
  .votes input{width:56px!important;padding:6px!important;text-align:center}
  .picklist{max-height:260px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:4px 8px;background:var(--bg)}
  .picklist .pk{display:flex!important;gap:6px;align-items:flex-start;margin:0!important;padding:6px 0;border-top:1px dashed var(--line);font-size:13px;color:var(--ink)!important}
  .picklist .pk:first-child{border-top:none}.picklist .pk input{width:auto!important;margin-top:3px}
  .mlist .ml{padding:10px 0;border-top:1px dashed var(--line);cursor:pointer}
  .mlist .ml:first-child{border-top:none}
  .mdoc{background:#fff;color:#111;border:1px solid #ccc;border-radius:6px;padding:28px 26px;font-size:14px;line-height:1.6}
  .mdoc h2{text-align:center;letter-spacing:.3em;font-size:22px;margin:0 0 16px}
  .mdoc table{width:100%;border-collapse:collapse;margin:8px 0}
  .mdoc th,.mdoc td{border:1px solid #999;padding:6px 8px;vertical-align:top;text-align:left}
  .mdoc th{background:#f0f0f0;width:90px;white-space:nowrap}
  .mdoc .sign{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:20px}
  .mdoc .sign div{border-bottom:1px solid #999;padding:22px 4px 4px;font-size:13px}
  .mdoc pre{white-space:pre-wrap;font-family:inherit;font-size:12px;color:#333;margin:4px 0 0}
  @media print{
    body *{visibility:hidden}
    #mtgDoc,#mtgDoc *{visibility:visible}
    #mtgDoc{position:absolute;left:0;top:0;width:100%;border:none;padding:0}
    .noprint{display:none!important}
  }`;
  const styleEl = document.createElement("style"); styleEl.textContent = css; document.head.appendChild(styleEl);

  const root = document.createElement("section"); root.id = "mtg";
  const out = document.getElementById("out"); out.parentNode.insertBefore(root, out.nextSibling);

  /* ---------- 초안 저장 ---------- */
  let saveT = null;
  function saveDraft(now) {
    if (!st) return;
    const write = () => { try { localStorage.setItem(DRAFT, JSON.stringify(st)); } catch (e) {} };
    clearTimeout(saveT); if (now) write(); else saveT = setTimeout(write, 800);
  }
  function loadDraft() { try { return JSON.parse(localStorage.getItem(DRAFT) || "null"); } catch (e) { return null; } }
  function clearDraft() { try { localStorage.removeItem(DRAFT); } catch (e) {} }

  /* ---------- 녹음 조각 보관 (IndexedDB, 업로드 전까지) ---------- */
  const segBlobs = new Map();
  const IDB = {
    db: null,
    open() {
      if (this.db) return Promise.resolve(this.db);
      return new Promise((ok, no) => {
        if (!window.indexedDB) return no(new Error("no idb"));
        const r = indexedDB.open("ipdae_mtg", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("seg");
        r.onsuccess = () => { this.db = r.result; ok(this.db); };
        r.onerror = () => no(r.error);
      });
    },
    async tx(mode, fn) {
      const db = await this.open();
      return new Promise((ok, no) => {
        const t = db.transaction("seg", mode), s = t.objectStore("seg"); let res;
        const q = fn(s); if (q) q.onsuccess = () => { res = q.result; };
        t.oncomplete = () => ok(res); t.onerror = () => no(t.error);
      });
    },
    put(k, v) { return this.tx("readwrite", s => s.put(v, k)); },
    get(k) { return this.tx("readonly", s => s.get(k)); },
    del(k) { return this.tx("readwrite", s => s.delete(k)); }
  };
  const segKey = seq => `${st.id}_${seq}`;

  /* ---------- 녹음 ---------- */
  let stream = null, mr = null, segTimer = null, wake = null, tick = null;
  let recOn = false, paused = false, lastStart = 0, stopWaiters = [];
  function pickMime() {
    const c = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    return (window.MediaRecorder && MediaRecorder.isTypeSupported) ? (c.find(t => MediaRecorder.isTypeSupported(t)) || "") : "";
  }
  const extOf = mime => /mp4|aac|m4a/.test(mime) ? "m4a" : /ogg/.test(mime) ? "ogg" : "webm";
  const folderName = () => `${st.date} ${st.meeting}회의`;

  function newSeg() {
    const mime = pickMime();
    let m;
    try { m = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined); }
    catch (e) { m = new MediaRecorder(stream); }
    const seq = (st.segN = (st.segN || 0) + 1), chunks = [];
    m.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    m.onstop = () => {
      const type = m.mimeType || mime || "audio/webm";
      const blob = new Blob(chunks, { type });
      if (blob.size > 2000) queueSeg(seq, blob);
      const w = stopWaiters; stopWaiters = []; w.forEach(f => f());
    };
    m.start(5000);
    mr = m;
    clearTimeout(segTimer); segTimer = setTimeout(rotate, SEG_MS);
  }
  function rotate() { if (!recOn || paused || !mr) return; const old = mr; newSeg(); try { old.stop(); } catch (e) {} }
  function stopRecorder() {
    return new Promise(ok => {
      clearTimeout(segTimer);
      if (!mr || mr.state === "inactive") return ok();
      stopWaiters.push(ok); try { mr.stop(); } catch (e) { ok(); }
      setTimeout(ok, 4000);
    });
  }

  async function startAll() {
    const useRec = $m("#mRecOn") ? $m("#mRecOn").checked : true;
    const useSR = $m("#mSrOn") ? $m("#mSrOn").checked : true;
    st.useRec = useRec; st.useSR = useSR;
    if (!useRec && !useSR) { msg("녹음이나 받아쓰기 중 하나는 켜야 해요."); return; }
    try {
      if (useRec) {
        if (!window.MediaRecorder || !navigator.mediaDevices) throw new Error("이 브라우저는 녹음을 지원하지 않아요. 크롬이나 사파리 최신 버전을 써주세요.");
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        newSeg();
      }
      recOn = true; paused = false; lastStart = Date.now();
      if (!st.startedAt) st.startedAt = new Date().toISOString();
      if (useSR) startSR();
      keepAwake();
      clearInterval(tick); tick = setInterval(paintRec, 1000);
      msg(""); saveDraft(true); paintRec();
    } catch (e) {
      msg(/Permission|NotAllowed/i.test(e.name + e.message) ? "마이크 사용이 거부됐어요. 주소창 왼쪽 🔒(사이트 설정)에서 마이크를 허용한 뒤 다시 눌러주세요." : e.message);
      recOn = false; paintRec();
    }
  }
  function pauseAll() {
    if (!recOn) return;
    if (!paused) {
      paused = true; st.recMs = (st.recMs || 0) + (Date.now() - lastStart);
      try { mr && mr.state === "recording" && mr.pause(); } catch (e) {}
      clearTimeout(segTimer); stopSR();
    } else {
      paused = false; lastStart = Date.now();
      try { mr && mr.state === "paused" && mr.resume(); } catch (e) {}
      segTimer = setTimeout(rotate, SEG_MS);
      if (st.useSR) startSR();
    }
    saveDraft(true); paintRec();
  }
  async function stopAll() {
    if (recOn && !paused) st.recMs = (st.recMs || 0) + (Date.now() - lastStart);
    recOn = false; paused = false; stopSR();
    await stopRecorder();
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    mr = null; clearInterval(tick); releaseAwake();
    if (!st.endedAt) st.endedAt = new Date().toISOString();
    saveDraft(true); paintRec();
  }
  async function keepAwake() { try { wake = await navigator.wakeLock.request("screen"); } catch (e) { wake = null; } }
  function releaseAwake() { try { wake && wake.release(); } catch (e) {} wake = null; }
  document.addEventListener("visibilitychange", () => { if (recOn && document.visibilityState === "visible") keepAwake(); });
  window.addEventListener("beforeunload", e => { if (recOn || (st && st.audio && st.audio.some(a => !a.url))) { e.preventDefault(); e.returnValue = ""; } });

  /* ---------- 받아쓰기 ---------- */
  let rec = null, srWant = false, srFail = 0;
  function startSR() {
    if (!SR) { st.srNote = "이 브라우저는 받아쓰기를 지원하지 않아요 (크롬 권장). 녹음만 진행돼요."; paintRec(); return; }
    srWant = true;
    if (rec) { try { rec.start(); } catch (e) {} return; }
    rec = new SR(); rec.lang = "ko-KR"; rec.continuous = true; rec.interimResults = true;
    rec.onresult = e => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) { const t = r[0].transcript.trim(); if (t) addText(t); } else interim += r[0].transcript;
      }
      const el = $m("#mInterim"); if (el) el.textContent = interim ? "… " + interim : "";
      srFail = 0;
    };
    rec.onerror = e => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { srWant = false; st.srNote = "받아쓰기 권한이 거부됐어요. 녹음만 진행돼요."; }
      else if (e.error === "audio-capture") { srFail++; st.srNote = "이 기기는 녹음과 받아쓰기를 동시에 못 할 수 있어요. 받아쓰기가 계속 안 되면 다음 회의부터 둘 중 하나만 켜세요."; }
      else if (e.error === "network") { st.srNote = "받아쓰기 서버 연결이 불안정해요. 자동으로 다시 시도합니다."; }
      paintRec();
    };
    rec.onend = () => { if (srWant && recOn && !paused && srFail < 5) setTimeout(() => { try { rec.start(); } catch (e) {} }, 300); };
    try { rec.start(); } catch (e) {}
  }
  function stopSR() { srWant = false; try { rec && rec.stop(); } catch (e) {} const el = $m("#mInterim"); if (el) el.textContent = ""; }

  function addText(t) {
    const line = `[${hm()}] ${st.speaker ? st.speaker + ": " : ""}${t}\n`;
    if (st.cur < 0) st.opening = (st.opening || "") + line; else st.agenda[st.cur].transcript = (st.agenda[st.cur].transcript || "") + line;
    const ta = $m(`textarea[data-k="transcript"][data-i="${st.cur}"]`);
    if (ta) {
      const focused = document.activeElement === ta, s0 = ta.selectionStart, s1 = ta.selectionEnd;
      ta.value = st.cur < 0 ? st.opening : st.agenda[st.cur].transcript;
      if (focused) ta.setSelectionRange(s0, s1); else ta.scrollTop = ta.scrollHeight;
    }
    saveDraft();
  }

  /* ---------- 녹음 파일 업로드 ---------- */
  function queueSeg(seq, blob) {
    segBlobs.set(seq, blob);
    st.audio = st.audio || [];
    const name = `${folderName()} 녹음 ${pad(st.audio.length + 1)}.${extOf(blob.type)}`;
    st.audio.push({ seq, name, size: blob.size, mime: blob.type });
    IDB.put(segKey(seq), { blob, mime: blob.type }).catch(() => {});
    saveDraft(true); pump();
  }
  const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
  async function segBlob(seq) {
    if (segBlobs.has(seq)) return segBlobs.get(seq);
    try { const v = await IDB.get(segKey(seq)); if (v && v.blob) { segBlobs.set(seq, v.blob); return v.blob; } } catch (e) {}
    return null;
  }
  let upBusy = false;
  async function pump(force) {
    if (upBusy) return; upBusy = true;
    try {
      for (;;) {
        const a = (st.audio || []).find(x => !x.url && !x.lost && (force ? (x.failed || 0) < 6 : (x.failed || 0) < 3));
        if (!a) break;
        const blob = await segBlob(a.seq);
        if (!blob) { a.lost = true; continue; }
        try {
          const r = await api({ action: "audio_save", pin: getPin(), mid: st.id, folder: folderName(), seq: a.seq, mime: blob.type, name: a.name, data: await b64(blob) });
          a.url = r.url; st.folderUrl = r.folderUrl || st.folderUrl;
          segBlobs.delete(a.seq); IDB.del(segKey(a.seq)).catch(() => {});
        } catch (e) { a.failed = (a.failed || 0) + 1; a.err = e.message; }
        saveDraft(true); paintRec();
      }
    } finally { upBusy = false; }
  }
  async function downloadSeg(seq) {
    const a = (st.audio || []).find(x => x.seq === seq); const blob = await segBlob(seq);
    if (!blob) { msg("이 녹음 조각을 기기에서 찾지 못했어요."); return; }
    const l = document.createElement("a"); l.href = URL.createObjectURL(blob); l.download = a ? a.name : `녹음_${seq}`; document.body.appendChild(l); l.click(); l.remove();
  }

  /* ---------- 화면 ---------- */
  function msg(t) { const el = $m("#mMsg"); if (el) el.innerHTML = t ? `<div class="note">${esc(t)}</div>` : ""; }
  function agendaFor(meeting) {
    return items.filter(i => (window.isNextAg ? window.isNextAg(i) : (i.agenda && i.status !== "완료")) && mt(i) === meeting)
      .sort((a, b) => agOrd(a) - agOrd(b) || (a.no || 0) - (b.no || 0))
      .map(i => ({ id: i._id || i.id, no: i.no, title: i.title, result: "", decision: "", transcript: "", votes: {} }));
  }
  // 회의 시작 때 기본으로 고를 안건: 번호 붙은 [안건 N]과 순서 지정 안건 (없으면 전부). 임시회의는 전부
  const isNumbered = i => /^\[안건\s*\d+\]/.test(String(i.title || "")) || +i.agendaOrder > 0;
  function pickHtml(meeting) {
    const all = items.filter(i => (window.isNextAg ? window.isNextAg(i) : (i.agenda && i.status !== "완료")) && mt(i) === meeting).sort((a, b) => agOrd(a) - agOrd(b) || (a.no || 0) - (b.no || 0));
    if (!all.length) return `<div class="sub">이 회의 구분으로 올라온 안건이 없어요. 회의 중에 안건을 추가할 수 있어요.</div>`;
    const anyNum = all.some(isNumbered);
    return `<div class="sub" style="margin:6px 0">이번 회의에서 다룰 안건을 고르세요 (${all.length}건 중) <button class="b" data-a="pickAll" style="padding:3px 8px;font-size:12px">전체</button> <button class="b" data-a="pickNone" style="padding:3px 8px;font-size:12px">해제</button></div>
      <div class="picklist">${all.map(i => `<label class="pk"><input type="checkbox" value="${esc(i._id || i.id)}" ${meeting === "임시" || !anyNum || isNumbered(i) ? "checked" : ""}> <span>${esc(i.title)} <small style="color:var(--sub)">#${esc(i.no)}</small></span></label>`).join("")}</div>`;
  }
  function show(s) { screen = s; ({ gate: paintGate, home: paintHome, live: paintLive, finish: paintFinish, doc: paintDoc, imp: paintImp })[s](); }

  /* ---------- 입주민 공개 회의록 ---------- */
  let pubData = null, docAdmin = false;
  async function fetchPublic() {
    if (Array.isArray(window.PUB_MINUTES)) pubData = window.PUB_MINUTES;
    else { try { const r = await api({ action: "data", pin: getPin() }); pubData = r.minutes || []; } catch (e) { pubData = []; } }
    const el = $m("#mPub"); if (el) el.innerHTML = pubHtml();
  }
  function pubHtml() {
    if (!pubData) return `<div class="sub">불러오는 중…</div>`;
    if (!pubData.length) return `<div class="sub">아직 공개된 회의록이 없어요.</div>`;
    return pubData.map((m, i) => `<div class="ml" data-a="openPub" data-i="${i}"><b>${esc(ymdK(m.date))} ${esc(m.meeting)}회의</b>
      <div class="sub">안건 ${(m.agenda || []).length}건 · 결정 ${(m.agenda || []).filter(a => a.result).length}건</div></div>`).join("");
  }

  function paintGate() {
    root.innerHTML = `<div class="mcard"><h3>📢 공개된 회의록</h3>
        <div class="sub">입주자대표회의가 공개한 회의 결과(안건별 결정 사항)입니다.</div>
        <div id="mPub" class="mlist">${pubHtml()}</div></div>
      ${window.ROLE === "resident" ? "" : `<div class="mcard"><h3>🔑 입대의 위원</h3>
      <div class="sub">회의 녹음·받아쓰기·회의록 작성은 입대의 편집 비밀번호가 있어야 해요. 이 기기에만 기억됩니다.</div>
      <label>입대의 편집 비밀번호</label><input id="mPin" type="password" autocomplete="current-password">
      <div class="mrow"><button class="b pri" data-a="pin">확인</button></div></div>`}<div id="mMsg"></div>`;
    if (!pubData) fetchPublic();
  }
  function paintHome() {
    const d = loadDraft();
    const cnt = m => agendaFor(m).length;
    root.innerHTML = `
      ${d && !d.saved ? `<div class="mcard" style="border-color:#c0392b"><h3>⏺ 작성 중인 회의록이 있어요</h3>
        <div class="sub">${esc(d.date)} ${esc(d.meeting)}회의 · 안건 ${d.agenda.length}건 · 녹음 ${(d.audio || []).length}개${(d.audio || []).some(a => !a.url) ? " (업로드 남음)" : ""}</div>
        <div class="mrow"><button class="b pri" data-a="resume">이어서 하기</button><button class="b danger" data-a="discard">초안 삭제</button></div></div>` : ""}
      <div class="mcard"><h3>📄 결과 공고로 회의록 만들기</h3>
        <div class="sub">녹음 없이 끝난 회의는 결과 공고 내용을 붙여넣으면 액션리스트 항목과 자동으로 짝지어 회의록을 만들어요.</div>
        <textarea id="mImpTxt" placeholder='{"date":"2026-12-02","meeting":"정기","agenda":[{"title":"…","result":"의결","decision":"…"}]}' style="min-height:${impText ? 120 : 60}px">${esc(impText)}</textarea>
        <div class="mrow"><button class="b ${impText ? "pri" : ""}" data-a="impLoad">불러와서 짝짓기 ▶</button></div></div>
      <div class="mcard"><h3>🎙 새 회의 시작</h3>
        <div class="sub">지금 「다음 안건」에 올라 있는 안건이 회의 구분에 맞춰 자동으로 들어가요. 회의 중에 안건을 더 추가할 수도 있어요.</div>
        <div class="mgrid">
          <div><label>회의 날짜</label><input id="mDate" type="date" value="${today()}"></div>
          <div><label>회의 구분</label><select id="mMeet"><option value="정기">📌 정기회의 (안건 ${cnt("정기")}건)</option><option value="임시">⚡ 임시회의 (안건 ${cnt("임시")}건)</option></select></div>
          <div><label>장소</label><input id="mPlace" placeholder="예: 관리사무소 회의실"></div>
          <div><label>작성자</label><input id="mWriter" placeholder="예: 총무이사"></div>
        </div>
        <label>참석자</label><input id="mAtt" placeholder="예: 회장, 총무이사, 기술이사, 재무이사, 감사 (관리소장 배석)">
        <div class="mgrid">
          <div><label>재적 인원 (입대의 구성원 수)</label><input id="mMembers" inputmode="numeric" value="${esc(lsGet("ipdae_members"))}" placeholder="예: 7"></div>
          <div><label>출석 인원</label><input id="mPresent" inputmode="numeric" placeholder="예: 6"></div>
        </div>
        <div id="mPick">${pickHtml("정기")}</div>
        <div class="mrow"><button class="b pri" data-a="new">회의 화면 열기</button></div>
      </div>
      <div class="mcard"><h3>📚 지난 회의록</h3>
        <div id="mList" class="mlist">${listData ? listHtml() : `<div class="sub">불러오는 중…</div>`}</div></div>
      <div id="mMsg"></div>`;
    if (!listData) fetchList();
  }
  function listHtml() {
    if (!listData.length) return `<div class="sub">아직 저장된 회의록이 없어요.</div>`;
    return listData.map((m, i) => {
      const dec = (m.agenda || []).filter(a => a.result).length;
      return `<div class="ml" data-a="open" data-i="${i}"><b>${esc(ymdK(m.date))} ${esc(m.meeting)}회의</b>${m.public ? ` <span class="tag" style="color:#2e7d4f;border-color:#2e7d4f">📢 공개</span>` : ""}
        <div class="sub">안건 ${(m.agenda || []).length}건 · 결정 ${dec}건 · 녹음 ${(m.audio || []).length}개${m.writer ? " · 작성 " + esc(m.writer) : ""}</div></div>`;
    }).join("");
  }
  async function fetchList() {
    try { const r = await api({ action: "minutes_list", pin: getPin() }); listData = r.minutes || []; }
    catch (e) { listData = []; if (/비밀번호/.test(e.message)) { setPin(""); show("gate"); return; } msg("지난 회의록을 불러오지 못했어요: " + e.message); }
    const el = $m("#mList"); if (el && screen === "home") el.innerHTML = listHtml();
  }

  function recbarHtml() {
    return `<div class="recbar" id="mRecbar">
      <div><span class="recdot"></span><b id="mRecLabel">대기 중</b> · <span class="rectime" id="mRecTime">00:00:00</span></div>
      <div class="mrow" id="mRecBtns"></div>
      <div class="mstat" id="mRecStat"></div>
      <div class="interim" id="mInterim"></div>
      ${spkHtml()}</div>`;
  }
  function paintRec() {
    if (screen !== "live" || !st) return;
    const bar = $m("#mRecbar"); if (!bar) return;
    bar.classList.toggle("on", recOn && !paused);
    const ms = (st.recMs || 0) + (recOn && !paused ? Date.now() - lastStart : 0), s = Math.floor(ms / 1000);
    $m("#mRecTime").textContent = `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
    const mode = st.useRec === false ? "받아쓰기 중" : st.useSR === false ? "녹음 중" : "녹음·받아쓰기 중";
    $m("#mRecLabel").textContent = recOn ? (paused ? "일시정지" : mode) : (st.startedAt ? "정지됨" : "대기 중");
    $m("#mRecBtns").innerHTML = !recOn
      ? `<label style="font-size:13px"><input type="checkbox" id="mRecOn" ${st.useRec === false ? "" : "checked"}> 녹음</label>
         <label style="font-size:13px"><input type="checkbox" id="mSrOn" ${st.useSR === false ? "" : "checked"}> 받아쓰기</label>
         <button class="b pri" data-a="start">🎙 ${st.startedAt ? "다시 시작" : "녹음 시작"}</button>`
      : `<button class="b" data-a="pause">${paused ? "▶ 계속" : "⏸ 일시정지"}</button><button class="b danger" data-a="stop">⏹ 정지</button>`;
    const au = st.audio || [], up = au.filter(a => a.url).length, bad = au.filter(a => !a.url && (a.failed || 0) >= 3).length;
    $m("#mRecStat").textContent = [
      au.length ? `녹음 파일 ${au.length}개 중 ${up}개 드라이브 저장됨${bad ? ` · 업로드 실패 ${bad}개 (종료 때 다시 시도)` : ""}` : (st.useRec === false ? "녹음 꺼짐" : "녹음은 15분마다 파일로 나눠 자동 저장돼요"),
      SR ? "" : "이 브라우저는 받아쓰기 미지원 (크롬 권장)",
      st.srNote || ""
    ].filter(Boolean).join(" · ");
  }
  function navHtml() {
    const b = (i, t) => `<button class="b ${st.cur === i ? "cur" : ""}" data-a="go" data-i="${i}">${t}</button>`;
    return `<div class="anav">${b(-1, "개회·기타")}${st.agenda.map((a, i) => b(i, `${i + 1}. ${esc(String(a.title).replace(/^\[안건\s*\d+\]\s*/, "").slice(0, 14))}`)).join("")}</div>`;
  }
  function acardHtml(a, i) {
    const cur = st.cur === i;
    return `<div class="acard ${cur ? "cur" : ""}" id="mA${i}">
      <div class="at">${i + 1}. ${esc(a.title)} ${a.no ? `<small style="color:var(--sub)">#${esc(a.no)}</small>` : `<small style="color:var(--sub)">(회의 중 추가)</small>`}</div>
      <div class="mgrid">
        <div><label>결과</label><select data-k="result" data-i="${i}">${RESULTS.map(r => `<option value="${r}" ${a.result === r ? "selected" : ""}>${r || "— 논의만 —"}</option>`).join("")}</select></div>
        <div style="display:flex;align-items:flex-end">${cur ? `<span class="sub">🔴 지금 받아쓰는 안건</span>` : `<button class="b" data-a="go" data-i="${i}">이 안건으로 받아쓰기</button>`}</div>
      </div>
      <div class="votes"><span class="sub">표결</span>
        ${[["for", "찬성"], ["against", "반대"], ["abstain", "기권"]].map(([k, l]) => `<label>${l} <input inputmode="numeric" data-k="vote" data-v="${k}" data-i="${i}" value="${esc((a.votes || {})[k] || "")}"></label>`).join("")}</div>
      <label>결정 내용 (회의록·액션리스트에 남는 문장)</label><textarea data-k="decision" data-i="${i}" placeholder="예: 회의록은 총무이사가 작성하고 회장·작성자가 서명 후 게시판 공개">${esc(a.decision)}</textarea>
      <label>받아쓰기 (고쳐도 돼요)</label><textarea class="tr" data-k="transcript" data-i="${i}">${esc(a.transcript)}</textarea>
    </div>`;
  }
  /* ---------- 발언자 버튼 ---------- */
  function speakers() {
    if (!st.speakers) st.speakers = String(st.attendees || "").split(/[,，、]/).map(s => s.replace(/\(.*?\)|（.*?）/g, "").trim()).filter(Boolean);
    return st.speakers;
  }
  function spkHtml() {
    const b = (name, label) => `<button class="b ${(st.speaker || "") === name ? "cur" : ""}" data-a="spk" data-n="${esc(name)}">${esc(label || name)}</button>`;
    return `<div class="spk"><div class="mstat">🗣 말하는 사람을 누르면 받아쓰기에 이름이 붙어요${st.speaker ? ` — <b>${esc(st.speaker)}</b> 발언 중` : ""}</div>
      <div class="anav">${b("", "구분 없음")}${speakers().map(n => b(n)).join("")}
        <input id="mSpkNew" placeholder="＋ 이름" style="width:80px;flex:none;padding:6px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit"><button class="b" data-a="spkAdd">추가</button></div></div>`;
  }
  function paintSpk() { const el = root.querySelector(".spk"); if (el) el.outerHTML = spkHtml(); }

  /* ---------- Claude로 정리 ---------- */
  function claudePrompt() {
    const agenda = st.agenda.map((a, i) => [
      `[안건 ${i + 1}] ${a.title}${a.no ? ` (#${a.no})` : ""}`,
      (a.result || a.decision) ? `(지금 적힌 결과: ${a.result || "없음"} / 결정: ${a.decision || "없음"})` : "",
      `받아쓰기:\n${(a.transcript || "").trim() || "(없음)"}`
    ].filter(Boolean).join("\n")).join("\n\n");
    return `다음은 아파트 입주자대표회의 회의를 자동 음성인식으로 받아쓴 기록입니다. 오타·누락·잘못 인식된 단어가 있을 수 있습니다.
안건별로 회의록에 남길 결과와 결정 내용을 정리해 주세요.

[규칙]
- result는 "의결"(찬성으로 결정됨), "부결"(반대로 결정되지 않음), "보류"(다음에 다시 논의), ""(결정 없이 논의만) 중 하나
- decision은 회의록에 남길 결정 내용 1~3문장. 받아쓰기에 있으면 담당자·할 일·기한을 포함
- 받아쓰기에 근거가 없는 내용은 지어내지 말고 result와 decision을 빈 문자열로
- votes는 받아쓰기에 찬성·반대·기권 인원이 나오면 숫자로, 없으면 생략
- "지금 적힌 결과"가 있으면 참고하되 받아쓰기와 다르면 받아쓰기를 따름
- 답변은 아래 형식의 JSON 코드 블록 하나와, 그 아래 확인이 필요한 점을 짧게 목록으로

\`\`\`json
{"agenda":[{"n":1,"result":"의결","decision":"…","votes":{"for":5,"against":0,"abstain":1}},{"n":2,"result":"","decision":""}]}
\`\`\`

[회의 정보]
${ymdK(st.date)} ${st.meeting}회의 / 장소: ${st.place || "-"} / 참석: ${st.attendees || "-"}${st.members ? ` / 재적 ${st.members}명 중 ${st.present || "?"}명 출석` : ""}

[개회·기타]
${(st.opening || "").trim() || "(없음)"}

${agenda}`;
  }
  function claudeHtml() {
    return `<div class="mcard" id="mClaude"><h3>🤖 Claude로 정리</h3>
      <div class="sub">① 요청문을 복사해 Claude 채팅에 붙여넣고 → ② Claude 답변을 그대로 아래 칸에 붙여넣은 뒤 「적용」을 누르면 안건별 결과·결정 내용이 채워져요. 적용 후 꼭 확인하고 고쳐주세요.</div>
      <div class="mrow"><button class="b pri" data-a="aiCopy">① 정리 요청문 복사</button><button class="b" data-a="aiOpen">Claude 열기 ↗</button></div>
      <textarea id="mAiOut" readonly style="display:none;min-height:120px;margin-top:8px"></textarea>
      <label>② Claude 답변 붙여넣기</label><textarea id="mAiIn" placeholder="Claude 답변 전체를 붙여넣으세요"></textarea>
      <div class="mrow"><button class="b" data-a="aiApply">적용</button></div></div>`;
  }
  function parseAi(s) {
    const m = String(s).match(/```(?:json)?\s*([\s\S]*?)```/), j = m ? m[1] : String(s);
    const a = j.indexOf("{"), b = j.lastIndexOf("}");
    if (a < 0 || b < a) throw new Error("답변에서 {\"agenda\": …} 부분을 찾지 못했어요.");
    const d = JSON.parse(j.slice(a, b + 1));
    if (!d || !Array.isArray(d.agenda)) throw new Error("답변 형식이 달라요 (agenda 목록이 없어요).");
    return d.agenda;
  }
  function applyAi() {
    let list; try { list = parseAi($m("#mAiIn").value); } catch (e) { msg("적용하지 못했어요: " + e.message); return; }
    let n = 0;
    list.forEach(x => {
      const i = (+x.n) - 1; if (!(i >= 0 && i < st.agenda.length)) return;
      let r = String(x.result || "").trim(); if (r === "논의") r = "";
      if (RESULTS.includes(r)) st.agenda[i].result = r;
      if (x.decision != null) st.agenda[i].decision = String(x.decision).trim();
      if (x.votes && typeof x.votes === "object") {
        const v = {}; ["for", "against", "abstain"].forEach(k => { if (x.votes[k] != null && x.votes[k] !== "") v[k] = numOnly(x.votes[k]); });
        if (Object.keys(v).length) st.agenda[i].votes = Object.assign({}, st.agenda[i].votes, v);
      }
      n++;
    });
    saveDraft(true);
    if (screen === "finish") paintFinish(); else paintLive();
    msg(n ? `안건 ${n}건에 결과·결정 내용을 채웠어요. 내용을 확인하고 고쳐주세요.` : "채울 안건을 찾지 못했어요. 답변의 n(안건 번호)을 확인해 주세요.");
    const el = $m("#mMsg"); if (el) el.scrollIntoView({ block: "center" });
  }

  function paintLive() {
    root.innerHTML = `
      <div class="mcard"><h3>${st.meeting === "임시" ? "⚡" : "📌"} ${esc(ymdK(st.date))} ${esc(st.meeting)}회의</h3>
        <div class="sub">${esc(st.place || "장소 미입력")} · 참석: ${esc(st.attendees || "미입력")} · 작성: ${esc(st.writer || "미입력")}${st.editing ? " · ✏️ 저장된 회의록 수정 중" : ""}</div>
        <div class="votes"><label>재적 <input inputmode="numeric" data-k="members" data-i="m" value="${esc(st.members || "")}">명</label><label>출석 <input inputmode="numeric" data-k="present" data-i="m" value="${esc(st.present || "")}">명</label>${quorumNote()}</div>
        <div class="consent">🔴 녹음 시작 전에 참석자에게 <b>"회의록 작성을 위해 녹음합니다"</b>라고 알려주세요. 녹음 중에는 이 화면을 켜 두고 탭을 닫지 마세요.</div></div>
      ${recbarHtml()}
      ${navHtml()}
      <div class="acard ${st.cur === -1 ? "cur" : ""}" id="mA-1"><div class="at">개회·보고·기타 발언</div>
        <label>받아쓰기</label><textarea class="tr" data-k="transcript" data-i="-1">${esc(st.opening)}</textarea></div>
      ${st.agenda.map(acardHtml).join("")}
      <div class="mcard"><div class="mrow"><input id="mAddT" placeholder="회의 중 추가할 안건 제목" style="flex:1;min-width:180px"><button class="b" data-a="addAg">＋ 안건 추가</button></div></div>
      ${claudeHtml()}
      <div class="mrow" style="justify-content:space-between;margin:14px 0 40px">
        <button class="b danger" data-a="toHome">← 목록 (초안은 저장돼요)</button>
        <div style="display:flex;gap:6px"><button class="b" data-a="next">다음 안건 ▶</button><button class="b pri" data-a="finish">💾 회의 종료·저장</button></div>
      </div>
      <div id="mMsg"></div>`;
    paintRec();
    const ta = $m(`textarea[data-k="transcript"][data-i="${st.cur}"]`); if (ta) ta.scrollTop = ta.scrollHeight;
  }
  function goAgenda(i) {
    st.cur = Math.max(-1, Math.min(st.agenda.length - 1, i));
    if (st.cur >= 0 && st.agenda[st.cur].transcript === "") st.agenda[st.cur].transcript = `[${hm()}] ── 안건 시작 ──\n`;
    saveDraft(true); paintLive();
    const el = $m(`#mA${st.cur}`); if (el) el.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  /* ---------- 결과 공고 가져오기 ---------- */
  let imp = null, impText = "";
  const normT = t => String(t || "").replace(/^\[안건\s*\d+\]\s*/, "").replace(/의\s*건$|건$/, "").replace(/[\s·.,()\[\]「」"'-]/g, "");
  const bigr = t => { const g = new Set(); for (let k = 0; k < t.length - 1; k++) g.add(t.slice(k, k + 2)); return g; };
  function simT(a, b) {
    a = normT(a); b = normT(b); if (!a || !b) return 0; if (a.includes(b) || b.includes(a)) return 1;
    const A = bigr(a), B = bigr(b); let n = 0; A.forEach(x => { if (B.has(x)) n++; });
    return A.size + B.size ? 2 * n / (A.size + B.size) : 0;
  }
  const STOPW = new Set(["의", "건", "심의", "선정", "결정", "변경", "추인", "및", "관련", "안건"]);
  const toks = t => String(t || "").replace(/^\[안건\s*\d+\]/, "").split(/[\s·,()\[\]/]+/).map(w => w.replace(/(의|을|를|에|과|와)$/, "")).filter(w => w.length >= 2 && !STOPW.has(w));
  const tokHit = (a, b) => { const B = String(b || ""); return toks(a).filter(w => B.includes(w) || B.includes(w.slice(0, 2))).length; };
  // 안건 번호(제N호 ↔ [안건 N]/안건 순서 N) + 제목 유사도로 액션리스트 항목 짝짓기. 이미 연결된 것은 그대로 둠
  const agNum = i => { const m = String(i.title || "").match(/^\[안건\s*(\d+)\]/); return +i.agendaOrder || (m ? +m[1] : 0); };
  function autoLink(list, meeting, onlyEmpty) {
    const used = new Set(list.filter(a => a.id).map(a => String(a.id)));
    const pool = items.filter(i => i.status !== "완료" || list.some(a => String(a.id) === String(i._id || i.id)));
    list.forEach((a, k) => {
      if (onlyEmpty && a.id) return;
      const m = String(a.title || "").match(/^\s*(?:제\s*)?(\d+)\s*호/);
      const n = +a.n || (m ? +m[1] : 0);
      let best = "", bs = 0;
      pool.forEach(i => { const id = String(i._id || i.id); if (used.has(id)) return;
        const num = agNum(i), sameMt = mt(i) === meeting;
        const sc = simT(a.title, i.title) + 0.15 * Math.min(3, tokHit(a.title, i.title))
          + simT(a.title + (a.decision || ""), (i.title || "") + (i.resolve || "")) * 0.3
          + (num && sameMt ? (n ? (num === n ? 1.5 : -0.3) : (num === k + 1 ? 0.3 : 0)) : 0)
          + (i.agenda ? 0.1 : 0);
        if (sc > bs) { bs = sc; best = id; } });
      if (bs >= 0.4) { a.id = best; const it = items.find(i => String(i._id || i.id) === best); a.no = it ? it.no : ""; used.add(best); }
      else if (!onlyEmpty) { a.id = ""; a.no = ""; }
    });
  }
  function impMatch() { imp.agenda.forEach(a => a.id = ""); autoLink(imp.agenda, imp.meeting, false); }
  function paintImp() {
    const opts = sel => `<option value="">— 목록에 없음 (회의록에만 기록) —</option>` + items.filter(i => i.status !== "완료" || String(i._id || i.id) === sel)
      .sort((a, b) => (a.no || 0) - (b.no || 0)).map(i => { const id = String(i._id || i.id);
        return `<option value="${esc(id)}" ${id === sel ? "selected" : ""}>#${esc(i.no)} ${esc(i.title)}</option>`; }).join("");
    root.innerHTML = `<div class="mcard"><h3>📄 ${esc(ymdK(imp.date))} ${esc(imp.meeting)}회의 — 액션리스트 짝짓기</h3>
      <div class="sub">${esc(imp.source || "결과 공고")} · 자동으로 짝지은 항목을 확인하고 틀린 것만 고쳐주세요.</div>
      ${imp.agenda.map((a, i) => `<div class="acard"><div class="at">${i + 1}. ${esc(a.title)} <span class="res-${esc(a.result)}">${esc(a.result || "논의")}</span></div>
        <div class="sub">${esc(a.decision || "")}</div>
        <label>액션리스트 항목 ${a.id ? "" : "<b style='color:#c0392b'>· 못 찾음</b>"}</label><select data-k="impSel" data-i="${i}">${opts(a.id)}</select></div>`).join("")}
      <div class="mrow" style="justify-content:space-between"><button class="b" data-a="toHome">← 취소</button><button class="b pri" data-a="impMake">회의록 만들기 ▶</button></div>
      <div id="mMsg"></div></div>`;
  }
  function impStart(txt) {
    let d; try { d = JSON.parse(txt); } catch (e) { msg("형식이 올바르지 않아요 (JSON)."); return; }
    if (!d || !Array.isArray(d.agenda) || !d.agenda.length) { msg("안건 목록(agenda)이 없어요."); return; }
    imp = Object.assign({}, d, { meeting: d.meeting === "임시" ? "임시" : "정기",
      agenda: d.agenda.map(a => ({ n: +a.n || 0, title: String(a.title || ""), result: ["의결", "보류", "부결"].includes(a.result) ? a.result : "", decision: String(a.decision || ""), votes: a.votes || {}, id: a.id || "" })) });
    impMatch(); show("imp");
  }
  // 주소에 ?import=이름 이 있으면 ../imports/이름.json 을 미리 채움
  const impName = (new URLSearchParams(location.search).get("import") || "").replace(/[^0-9A-Za-z_-]/g, "");
  let impPending = !!impName;
  if (impName) fetch(`../imports/${impName}.json`, { cache: "no-store" }).then(r => r.ok ? r.text() : "").then(t => { impText = t; if (screen === "home") paintHome(); }).catch(() => {});

  const applyText = a => a.result === "의결" ? "완료 처리 · 다음 안건에서 빠짐" : a.result === "부결" ? "상태 보류 · 다음 안건에서 빠짐" : a.result === "보류" ? "다음 안건에 남김" : "다음 안건에서 빠짐";
  function linkOpts(sel) {
    sel = String(sel || "");
    return `<option value="">🔗 액션리스트 항목과 연결 안 함</option>` + items.slice().sort((a, b) => (!window.isNextAg || !window.isNextAg(a)) - (!window.isNextAg || !window.isNextAg(b)) || (a.no || 0) - (b.no || 0))
      .map(i => { const id = String(i._id || i.id); return `<option value="${esc(id)}" ${id === sel ? "selected" : ""}>🔗 #${esc(i.no)} ${window.isNextAg && window.isNextAg(i) ? "📌 " : ""}${esc(i.title)}${i.status === "완료" ? " (완료)" : ""}</option>`; }).join("");
  }
  function linkBar() {
    const n = st.agenda.length, k = st.agenda.filter(a => a.id).length, miss = n - k;
    return `<div class="mcard" style="margin:10px 0;border-color:${miss ? "#c0392b" : "var(--line)"}">
      <b>🔗 액션리스트 연결 ${n}건 중 ${k}건</b>${miss ? ` <span style="color:#c0392b">· 연결 안 됨 ${miss}건</span>` : " ✅"}
      <div class="mrow" style="margin-top:6px"><button class="b" data-a="linkAuto">🔗 자동 짝짓기</button>${miss ? `<button class="b" data-a="linkAddAll">➕ 안 된 ${miss}건 모두 새 항목으로 추가</button>` : ""}</div></div>`;
  }
  function guessCat(t) {
    t = String(t || "");
    const R = [[/주차|출입|차량|전기차/, 3], [/CCTV|도어|보안|금고/, 4], [/청소|경비|용역/, 1], [/커뮤니티|헬스|독서실/, 2], [/조경|외부|놀이터/, 5], [/하자|누수/, 6], [/현산|조합|민원|구청/, 7]];
    for (const [re, k] of R) if (re.test(t)) return (typeof CATS !== "undefined" ? CATS : [])[k] || "";
    return (typeof CATS !== "undefined" ? CATS : [])[0] || "";
  }
  async function addAsItem(i) {
    const a = st.agenda[i]; if (!a || a.id) return;
    const r = await api({ action: "add", pin: getPin(), item: { cat: guessCat(a.title + " " + a.decision), title: a.title.replace(/의\s*건$/, "").trim(), status: "진행중", priority: "보통",
      resolve: a.decision || "", note: "", agenda: a.result === "보류", meeting: st.meeting, owner: "", proposer: "", contacts: [], quick: "", letter: false, due: "" } });
    const it = r.item || {}; it._id = String(it.id); it.contacts = []; items.push(it);
    a.id = String(it.id); a.no = it.no; saveDraft(true);
  }
  async function runAdd(list, btn) {
    if (btn) { btn.disabled = true; btn.textContent = "추가 중…"; }
    let ok = 0; try { for (const i of list) { await addAsItem(i); ok++; } msg(`액션리스트에 ${ok}건을 새로 추가하고 연결했어요. 「저장하기」를 누르면 결과가 반영돼요.`); }
    catch (e) { msg(`${ok}건 추가 후 실패했어요: ${e.message}`); }
    const y = window.scrollY; paintFinish(); window.scrollTo(0, y); if (ok) msg(`액션리스트에 ${ok}건을 새로 추가하고 연결했어요. 「저장하기」를 누르면 결과가 반영돼요.`);
  }
  function paintFinish() {
    const au = st.audio || [];
    root.innerHTML = `<div class="mcard"><h3>💾 회의 종료·저장</h3>
      <div class="sub">${esc(ymdK(st.date))} ${esc(st.meeting)}회의 · 안건 ${st.agenda.length}건 · 녹음 파일 ${au.length}개</div>
      <label style="font-size:14px;color:var(--ink)"><input type="checkbox" id="mApply" checked style="width:auto"> 결정 사항을 액션리스트에 반영 (메모 맨 앞에 [${esc(md(st.date))} ${esc(st.meeting)}회의 결과] 기록${st.editing ? " · 이미 반영한 안건은 바뀐 경우에만 다시 반영" : ""})</label>
      <label style="font-size:14px;color:var(--ink)"><input type="checkbox" id="mPublic" ${st.isPublic ? "checked" : ""} style="width:auto"> 📢 입주민에게 공개 (안건·결과·표결·결정 내용만. 받아쓰기·녹음은 공개 안 됨)</label>
      ${st.members ? `<div class="sub" style="margin-top:4px">재적 ${esc(st.members)}명 · 출석 ${esc(st.present || "?")}명</div>` : ""}
      ${linkBar()}
      <div style="margin-top:8px">${st.agenda.map((a, i) => `<div class="agline"><b>${i + 1}. ${esc(a.title)}</b>
        <span>${a.result ? `<span class="res-${a.result}">${a.result}</span>` : "논의만"}${voteStr(a.votes) ? " (" + voteStr(a.votes) + ")" : ""}${a.decision ? " · " + esc(a.decision) : ""} → ${a.id ? applyText(a) : "<b style='color:#c0392b'>연결된 항목 없음 · 회의록에만 기록</b>"}</span>
        <select data-k="linkSel" data-i="${i}" style="width:100%;margin-top:4px;padding:7px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink)">${linkOpts(a.id)}</select>
        ${a.id ? "" : `<button class="b" data-a="linkAdd" data-i="${i}" style="margin-top:4px;padding:4px 10px;font-size:12px">➕ 액션리스트에 새 항목으로 추가하고 연결</button>`}</div>`).join("")}</div>
      ${au.some(a => !a.url) ? `<div class="note">아직 드라이브에 안 올라간 녹음 ${au.filter(a => !a.url).length}개는 저장할 때 다시 올려요.</div>` : ""}
      <div class="mrow" style="justify-content:space-between"><button class="b" data-a="back">← 회의 화면으로</button><button class="b pri" data-a="save">저장하기</button></div>
      <div id="mMsg"></div></div>
      ${claudeHtml()}`;
  }
  async function doSave(btn) {
    btn.disabled = true; btn.textContent = "저장 중…";
    try {
      if ((st.audio || []).some(a => !a.url)) { msg("녹음 파일을 드라이브에 올리는 중…"); await pump(true); }
      const failed = (st.audio || []).filter(a => !a.url);
      msg("회의록 저장 중…");
      const r = await api({
        action: "minutes_save", pin: getPin(), apply: $m("#mApply").checked,
        minutes: {
          id: st.id, date: st.date, meeting: st.meeting, place: st.place, attendees: st.attendees, writer: st.writer,
          members: st.members || "", present: st.present || "", isPublic: $m("#mPublic").checked,
          startedAt: st.startedAt || "", endedAt: st.endedAt || new Date().toISOString(), opening: st.opening || "",
          agenda: st.agenda, audio: (st.audio || []).filter(a => a.url).map(a => ({ seq: a.seq, name: a.name, url: a.url })), folder: folderName()
        }
      });
      const keepFailed = failed.length ? { failed, id: st.id } : null;
      docData = r.minutes; docAdmin = true; st.saved = true; clearDraft();
      if (st.members) lsSet("ipdae_members", numOnly(st.members));
      listData = null; pubData = null;
      try { await load(); } catch (e) {}
      show("doc");
      if (keepFailed) msg(`드라이브에 못 올린 녹음 ${keepFailed.failed.length}개가 이 기기에 남아 있어요. 아래 버튼으로 기기에 저장해 두세요.`), paintFailed(keepFailed.failed);
      else msg(r.applied && r.applied.length ? `저장했어요. 액션리스트 ${r.applied.length}건에 결과를 반영했어요.` : "저장했어요.");
    } catch (e) {
      msg("저장하지 못했어요: " + e.message + " — 초안은 이 기기에 남아 있으니 다시 눌러주세요.");
      btn.disabled = false; btn.textContent = "저장하기";
      if (/비밀번호/.test(e.message)) setPin("");
    }
  }
  function paintFailed(list) {
    const el = $m("#mMsg"); if (!el) return;
    el.insertAdjacentHTML("beforeend", `<div class="mrow noprint">${list.map(a => `<button class="b" data-a="dl" data-i="${a.seq}">⬇ ${esc(a.name)}</button>`).join("")}</div>`);
  }

  function paintDoc() {
    const m = docData; if (!m) { show("home"); return; }
    const t1 = m.startedAt ? hm(m.startedAt) : "", t2 = m.endedAt ? hm(m.endedAt) : "";
    const ag = m.agenda || [];
    const adm = docAdmin;
    root.innerHTML = `<div class="mrow noprint" style="justify-content:space-between">
        <button class="b" data-a="${adm ? "toHome" : "toGate"}">← 회의록 목록</button>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
          ${adm ? `<label style="font-size:13px"><input type="checkbox" id="mWithTr"> 받아쓰기 원문 포함</label>` : ""}
          <button class="b pri" data-a="print">🖨 인쇄 / PDF</button>
          ${adm ? `<button class="b" data-a="edit">✏️ 수정</button><button class="b danger" data-a="del">삭제</button>` : ""}</div></div>
      ${adm ? `<div class="sub noprint" style="margin:4px 0">${m.public ? "📢 입주민 공개 중 (결정 사항만)" : "🔒 입대의만 볼 수 있음 — ✏️ 수정 → 저장에서 공개로 바꿀 수 있어요"}</div>` : ""}
      <div id="mMsg"></div>
      <div class="mdoc" id="mtgDoc">
        <h2>입주자대표회의 회의록</h2>
        <table>
          <tr><th>회의명</th><td>이문아이파크자이 3단지 입주자대표회의 ${esc(m.meeting)}회의</td></tr>
          <tr><th>일시</th><td>${esc(ymdK(m.date))}${t1 ? ` ${t1}` : ""}${t2 ? ` ~ ${t2}` : ""}</td></tr>
          <tr><th>장소</th><td>${esc(m.place || "")}</td></tr>
          <tr><th>참석자</th><td>${esc(m.attendees || "")}</td></tr>
          ${m.members || m.present ? `<tr><th>재적·출석</th><td>재적 ${esc(m.members || "-")}명 중 ${esc(m.present || "-")}명 출석</td></tr>` : ""}
          <tr><th>작성자</th><td>${esc(m.writer || "")}</td></tr>
        </table>
        <h3 style="margin:16px 0 4px;font-size:15px">안건 및 결정 사항</h3>
        <table><tr><th style="width:34px">번호</th><th style="width:38%">안건</th><th style="width:52px">결과</th><th style="width:78px">표결</th><th>결정 내용</th></tr>
          ${ag.map((a, i) => `<tr><td>${i + 1}</td><td>${esc(a.title)}${a.no ? ` (#${esc(a.no)})` : ""}</td><td class="res-${esc(a.result)}">${esc(a.result || "논의")}</td><td style="font-size:12px">${esc(voteStr(a.votes))}</td><td>${esc(a.decision || "")}</td></tr>`).join("")}
        </table>
        <div id="mTrBlock" style="display:none">
          <h3 style="margin:16px 0 4px;font-size:15px">회의 내용 (받아쓰기 원문, 참고용)</h3>
          ${m.opening ? `<b>개회·기타</b><pre>${esc(m.opening)}</pre>` : ""}
          ${ag.map((a, i) => a.transcript ? `<b>${i + 1}. ${esc(a.title)}</b><pre>${esc(a.transcript)}</pre>` : "").join("")}
        </div>
        <div class="sign"><div>회장 (서명)</div><div>작성자 (서명)</div><div>감사 (서명)</div></div>
        <div class="noprint" style="margin-top:16px;font-size:13px;${adm ? "" : "display:none"}">
          ${(m.audio || []).length ? `🎧 녹음 (입대의만 · 공유 링크 없음): ${(m.audio || []).map((a, k) => `<button class="b" data-a="play" data-i="${k}" style="padding:3px 9px;font-size:12px;margin:2px">▶ ${esc(a.name)}</button>`).join(" ")}<div id="mPlayer"></div>` : ""}
          ${m.textUrl ? `📄 <a href="${esc(m.textUrl)}" target="_blank" rel="noopener">받아쓰기 전체 파일</a> · ` : ""}${m.folderUrl ? `📁 <a href="${esc(m.folderUrl)}" target="_blank" rel="noopener">드라이브 폴더</a>` : ""}
        </div>
      </div>`;
  }

  /* ---------- 이벤트 ---------- */
  root.addEventListener("click", async e => {
    const t = e.target.closest("[data-a]"); if (!t) return;
    const a = t.dataset.a, i = +t.dataset.i;
    if (a === "pin") {
      const p = $m("#mPin").value.trim(); if (!p) return;
      try { await api({ action: "check", pin: p }); setPin(p); show("home"); }
      catch (er) { msg(er.message); }
    }
    if (a === "new") {
      const meeting = $m("#mMeet").value;
      const picked = new Set([...root.querySelectorAll(".picklist input:checked")].map(x => x.value));
      const members = numOnly($m("#mMembers").value); if (members) lsSet("ipdae_members", members);
      st = { id: "m" + Date.now(), date: $m("#mDate").value || today(), meeting, place: $m("#mPlace").value.trim(), attendees: $m("#mAtt").value.trim(),
        writer: $m("#mWriter").value.trim(), members, present: numOnly($m("#mPresent").value),
        agenda: agendaFor(meeting).filter(x => picked.has(String(x.id))), opening: "", cur: -1, audio: [], segN: 0, recMs: 0, saved: false };
      saveDraft(true); show("live");
    }
    if (a === "pickAll" || a === "pickNone") root.querySelectorAll(".picklist input").forEach(x => x.checked = a === "pickAll");
    if (a === "openPub") { docData = pubData[i]; docAdmin = false; show("doc"); }
    if (a === "toGate") { docData = null; show(getPin() || window.ROLE === "board" ? "home" : "gate"); }
    if (a === "edit") {
      const dft = (st && !st.saved) ? st : loadDraft();
      if (dft && !dft.saved && dft.id !== docData.id) { msg("작성 중인 다른 회의록 초안이 있어요. 먼저 그 초안을 저장하거나 삭제해 주세요."); return; }
      const m = docData;
      st = { id: m.id, date: m.date, meeting: m.meeting, place: m.place || "", attendees: m.attendees || "", writer: m.writer || "",
        members: m.members || "", present: m.present || "", startedAt: m.startedAt || "", endedAt: m.endedAt || "", isPublic: !!m.public,
        opening: m.opening || "", agenda: (m.agenda || []).map(x => ({ id: x.id || "", no: x.no || "", n: x.n || 0, title: x.title, result: x.result || "", decision: x.decision || "", transcript: x.transcript || "", votes: x.votes || {} })),
        audio: (m.audio || []).map(x => ({ seq: x.seq, name: x.name, url: x.url })), segN: Math.max(0, ...(m.audio || []).map(x => +x.seq || 0)),
        cur: -1, recMs: 0, saved: false, editing: true };
      const before = st.agenda.filter(x => x.id).length; autoLink(st.agenda, st.meeting, true); const linked = st.agenda.filter(x => x.id).length - before;
      saveDraft(true); if (linked) { show("finish"); msg(`연결이 빠진 안건 ${linked}건을 액션리스트 항목과 자동으로 짝지었어요. 🔗 칸을 확인하고 「저장하기」를 누르세요.`); return; }
      show("live"); msg("저장된 회의록을 수정 중이에요. 고친 뒤 「💾 회의 종료·저장」을 누르세요.");
    }
    if (a === "resume") { st = loadDraft(); if (!st) return; show("live"); pump(); }
    if (a === "discard") {
      if (t.dataset.arm !== "1") { t.dataset.arm = "1"; t.textContent = "한 번 더 누르면 삭제 (녹음 포함)"; return; }
      const d = loadDraft(); clearDraft();
      if (d) for (let s = 1; s <= (d.segN || 0); s++) IDB.del(`${d.id}_${s}`).catch(() => {});
      st = null; show("home");
    }
    if (a === "open") { docData = listData[i]; docAdmin = true; show("doc"); }
    if (a === "start") startAll();
    if (a === "pause") pauseAll();
    if (a === "stop") stopAll();
    if (a === "go") goAgenda(i);
    if (a === "next") goAgenda(st.cur + 1);
    if (a === "aiCopy") {
      const txt = claudePrompt(), box = $m("#mAiOut");
      box.value = txt; box.style.display = "";
      msg("아래 칸의 요청문을 복사해 Claude 채팅에 붙여넣으세요.");
      try { await navigator.clipboard.writeText(txt); msg("정리 요청문을 복사했어요. Claude 채팅에 붙여넣으세요."); }
      catch (er) { box.select(); msg("자동 복사가 안 돼서 아래 칸에 보여드렸어요. 길게 눌러 전체 선택 후 복사하세요."); }
    }
    if (a === "aiOpen") window.open("https://claude.ai/new", "_blank", "noopener");
    if (a === "aiApply") applyAi();
    if (a === "spk") { st.speaker = t.dataset.n || ""; saveDraft(); paintSpk(); }
    if (a === "spkAdd") {
      const v = ($m("#mSpkNew").value || "").trim(); if (!v) return;
      speakers(); if (!st.speakers.includes(v)) st.speakers.push(v); st.speaker = v; saveDraft(); paintSpk();
    }
    if (a === "addAg") {
      const v = $m("#mAddT").value.trim(); if (!v) return;
      st.agenda.push({ id: "", no: "", title: v, result: "", decision: "", transcript: "", votes: {} }); saveDraft(true); goAgenda(st.agenda.length - 1);
    }
    if (a === "linkAuto") { const b0 = st.agenda.filter(x => x.id).length; autoLink(st.agenda, st.meeting, true); saveDraft(true); const y = window.scrollY; paintFinish(); window.scrollTo(0, y);
      const d = st.agenda.filter(x => x.id).length - b0; msg(d ? `${d}건을 더 짝지었어요. 맞는지 확인해 주세요.` : "더 짝지을 항목을 못 찾았어요. 🔗 칸에서 직접 고르거나 ➕ 새 항목으로 추가하세요."); }
    if (a === "linkAdd") runAdd([i], t);
    if (a === "linkAddAll") { const L = st.agenda.map((x, k) => x.id ? -1 : k).filter(k => k >= 0); if (L.length && confirm(`연결 안 된 ${L.length}건을 액션리스트에 새 항목으로 추가할까요?`)) runAdd(L, t); }
    if (a === "impLoad") { const v = ($m("#mImpTxt").value || "").trim(); if (v) { impText = v; impStart(v); } }
    if (a === "impMake") {
      const dft = loadDraft(); if (dft && !dft.saved) { msg("작성 중인 다른 회의록 초안이 있어요. 회의록 첫 화면에서 먼저 저장하거나 삭제해 주세요."); return; }
      st = { id: "m" + Date.now(), date: imp.date, meeting: imp.meeting, place: imp.place || "", attendees: imp.attendees || "", writer: imp.writer || "",
        members: numOnly(imp.members), present: numOnly(imp.present), startedAt: imp.startedAt || "", endedAt: imp.endedAt || imp.startedAt || "", isPublic: true,
        opening: imp.source ? `(${imp.source} 기준으로 작성)` : "",
        agenda: imp.agenda.map(x => { const it = items.find(i => String(i._id || i.id) === x.id);
          return { id: x.id || "", no: it ? it.no : "", n: x.n || 0, title: x.title, result: x.result, decision: x.decision, transcript: "", votes: x.votes || {} }; }),
        cur: -1, audio: [], segN: 0, recMs: 0, saved: false };
      imp = null; impText = ""; saveDraft(true); show("finish");
    }
    if (a === "toHome") { if (recOn) { msg("녹음 중에는 나갈 수 없어요. 먼저 ⏹ 정지를 눌러주세요."); return; } show("home"); }
    if (a === "finish") { if (recOn) await stopAll(); show("finish"); }
    if (a === "back") show("live");
    if (a === "save") doSave(t);
    if (a === "dl") downloadSeg(i);
    if (a === "play") {   // 녹음은 드라이브 공유 없이 서버에서 받아 바로 재생 (입대의만)
      const au = docData && (docData.audio || [])[i]; if (!au || t.disabled) return;
      const old = t.textContent; t.disabled = true; t.textContent = "불러오는 중…";
      try {
        const r = await api({ action: "audio_get", pin: getPin(), url: au.url || "", id: au.id || "" });
        const bin = atob(r.data), u8 = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
        if (playUrl) URL.revokeObjectURL(playUrl);
        playUrl = URL.createObjectURL(new Blob([u8], { type: r.mime || "audio/webm" }));
        $m("#mPlayer").innerHTML = `<div style="margin-top:6px">${esc(au.name)}</div><audio controls autoplay src="${playUrl}" style="width:100%;margin-top:4px"></audio>`;
      } catch (er) { msg("녹음을 불러오지 못했어요: " + er.message); }
      t.disabled = false; t.textContent = old;
    }
    if (a === "print") { const w = $m("#mWithTr"); $m("#mTrBlock").style.display = w && w.checked ? "" : "none"; window.print(); }
    if (a === "del") {
      if (t.dataset.arm !== "1") { t.dataset.arm = "1"; t.textContent = "한 번 더 누르면 삭제"; return; }
      try { await api({ action: "minutes_delete", pin: getPin(), id: docData.id }); listData = null; docData = null; show("home"); msg("회의록을 삭제했어요. 드라이브의 녹음 파일은 그대로 남아 있어요."); }
      catch (er) { msg("삭제하지 못했어요: " + er.message); }
    }
  });
  root.addEventListener("input", e => {
    const el = e.target; if (!st || !el.dataset || el.dataset.k === undefined || el.dataset.k === "impSel" || el.dataset.k === "linkSel") return;
    const k = el.dataset.k;
    if (el.dataset.i === "m") { st[k] = numOnly(el.value); const q = el.closest(".votes").querySelector("span.sub"); if (q) q.outerHTML = quorumNote() || "<span></span>"; else el.closest(".votes").insertAdjacentHTML("beforeend", quorumNote()); saveDraft(); return; }
    const i = +el.dataset.i;
    if (k === "vote") { const a = st.agenda[i]; a.votes = Object.assign({}, a.votes, { [el.dataset.v]: numOnly(el.value) }); }
    else if (i < 0) { if (k === "transcript") st.opening = el.value; }
    else st.agenda[i][k] = el.value;
    saveDraft();
  });
  root.addEventListener("change", e => {
    if (e.target.id === "mWithTr") $m("#mTrBlock").style.display = e.target.checked ? "" : "none";
    if (e.target.id === "mMeet") { const p = $m("#mPick"); if (p) p.innerHTML = pickHtml(e.target.value); }
    if (e.target.dataset && e.target.dataset.k === "linkSel" && st) {
      const a = st.agenda[+e.target.dataset.i], it = items.find(i => String(i._id || i.id) === e.target.value);
      a.id = e.target.value; a.no = it ? it.no : ""; saveDraft(true); const y = window.scrollY; paintFinish(); window.scrollTo(0, y); return;
    }
    if (e.target.dataset && e.target.dataset.k === "impSel" && imp) { imp.agenda[+e.target.dataset.i].id = e.target.value; return; }
    if (e.target.id === "mPublic" && st) { st.isPublic = e.target.checked; saveDraft(); }
  });

  /* ---------- 탭 연결 ---------- */
  const baseRender = window.render;
  window.render = function () {
    if (impPending && (getPin() || window.ROLE === "board") && view !== "minutes") {
      impPending = false; view = "minutes"; document.querySelectorAll(".tab").forEach(x => x.classList.toggle("on", x.dataset.v === "minutes"));
    }
    const on = view === "minutes";
    document.body.classList.toggle("mtg-on", on);
    if (!on) return baseRender.apply(this, arguments);   // 다른 탭: 기존 화면 (회의 화면과 녹음은 그대로 유지)
    if (typeof updateChrome === "function") try { updateChrome(); } catch (e) {}
    if (screen && screen !== "gate" && root.innerHTML) return;   // 1분 자동 새로고침 때 회의 화면을 지우지 않음
    if (!getPin() && window.ROLE !== "board") return show("gate");
    show(st && !st.saved ? "live" : "home");
  };
})();

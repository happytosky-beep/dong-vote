/**
 * 이문아이파크자이 3단지 입대의 액션리스트 v2 — 구글 시트 저장소 (Apps Script)
 * 액션리스트(items) + 입주민 의견함(opinions)
 *
 * [처음 설치]
 * 1) 구글 시트를 새로 만들고 [확장 프로그램 → Apps Script]에 이 코드를 통째로 붙여넣기
 * 2) 아래 PIN_INIT 을 입대의 편집 비밀번호로 바꾸기
 * 3) 함수 선택에서 setup 실행 (권한 허용) → items 시트에 31개 항목, opinions 시트 생성
 * 4) [배포 → 새 배포 → 웹 앱] 실행 사용자: 나 / 액세스: 모든 사용자 → 웹 앱 URL 복사
 *
 * [v1에서 업그레이드]
 * 코드를 이것으로 바꾸고 setup 한 번 실행(기존 항목은 그대로 둠) →
 * [배포 → 배포 관리 → 수정(연필) → 버전: 새 버전 → 배포] (URL 그대로 유지)
 */
const PIN_INIT = '여기에_비밀번호';
const KAKAO_KEY_INIT = '여기에_카톡연동키';   // 카카오 채널 챗봇용 (영문·숫자 20자 이상 아무거나)
const SITE_URL = '';                       // 의견함 주소 (답변 문구에 표시)
const ITEMS = 'items', OPS = 'opinions';
const COLS = ['id','no','cat','title','contacts','quick','resolve','owner','proposer','priority','status','letter','agenda','due','note','updatedAt','agendaOrder','meeting'];
const OCOLS = ['id','no','cat','title','body','dong','relNo','status','reply','linkedNo','likes','likedBy','createdAt','updatedAt','source'];

function sheet_(name, cols) {
  const ss = SpreadsheetApp.getActive();
  let s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    s.getRange(1, 1, 2000, cols.length).setNumberFormat('@');
    s.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    s.setFrozenRows(1);
  }
  return s;
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function str_(v) { return v === undefined || v === null ? '' : String(v); }

function toRow_(o) {
  return COLS.map(k => {
    let v = o[k];
    if (k === 'contacts') v = Array.isArray(v) ? v.join(', ') : (v || '');
    if (k === 'letter' || k === 'agenda') v = v ? 'Y' : '';
    return str_(v);
  });
}
function fromRow_(r) {
  const o = {}; COLS.forEach((k, i) => o[k] = r[i]);
  o.no = Number(o.no) || 0;
  o.contacts = String(o.contacts || '').split(',').map(x => x.trim()).filter(Boolean);
  o.letter = o.letter === 'Y'; o.agenda = o.agenda === 'Y';
  o._id = String(o.id);
  return o;
}
function toORow_(o) { return OCOLS.map(k => str_(o[k])); }
function fromORow_(r) {
  const o = {}; OCOLS.forEach((k, i) => o[k] = r[i]);
  o.no = Number(o.no) || 0; o.likes = Number(o.likes) || 0;
  delete o.likedBy; o._id = String(o.id);
  return o;
}
function rows_(s) { const v = s.getDataRange().getValues(); return v.length < 2 ? [] : v.slice(1).filter(r => r[0]); }

function setup() {
  PropertiesService.getScriptProperties().setProperty('PIN', PIN_INIT);
  PropertiesService.getScriptProperties().setProperty('KAKAO_KEY', KAKAO_KEY_INIT);
  const s = sheet_(ITEMS, COLS);
  if (s.getLastRow() < 2) {
    const now = new Date().toISOString();
    const rows = SEED.map(o => toRow_(Object.assign({ updatedAt: now }, o)));
    s.getRange(2, 1, rows.length, COLS.length).setValues(rows);
  }
  sheet_(OPS, OCOLS);
}

function doGet() {
  return json_({
    ok: true,
    items: rows_(sheet_(ITEMS, COLS)).map(fromRow_),
    opinions: rows_(sheet_(OPS, OCOLS)).map(fromORow_),
    minutes: publicMinutes_(),
    at: new Date().toISOString()
  });
}

function kakaoReply_(text) {
  return json_({ version: '2.0', template: { outputs: [{ simpleText: { text: text } }] } });
}
// 카카오톡 채널 챗봇: "의견: 내용" 으로 보내면 의견함에 접수
function kakao_(e, b, now) {
  const key = PropertiesService.getScriptProperties().getProperty('KAKAO_KEY');
  if (!key || String((e.parameter || {}).k || '') !== key) return kakaoReply_('연결 설정이 올바르지 않습니다. 입대의에 문의해 주세요.');
  const u = String((b.userRequest || {}).utterance || '').trim();
  const m = u.match(/^의견\s*[:：]?\s*([\s\S]*)$/);
  const guide = '의견은 아래처럼 보내주세요.\n\n의견: 방문차량 주차 시간을 정해 주세요\n\n※ 이름·호수·연락처는 적지 마세요.\n※ 하자·고장은 관리사무소로 접수해 주세요.';
  if (!m) return kakaoReply_(guide);
  const body = m[1].trim().slice(0, 1500);
  if (body.length < 5) return kakaoReply_(guide);
  const uid = String(((b.userRequest || {}).user || {}).id || '').slice(0, 40);
  const cache = CacheService.getScriptCache();
  if (uid && cache.get('kk_' + uid)) return kakaoReply_('잠시 후 다시 보내주세요. (1분 간격)');
  const s = sheet_(OPS, OCOLS);
  const no = maxNo_(s.getDataRange().getValues()) + 1;
  const title = body.split('\n')[0].slice(0, 40);
  s.appendRow(toORow_({ id: 'o' + Date.now(), no: no, cat: '기타', title: title, body: body, dong: '', relNo: '', status: '접수',
    reply: '', linkedNo: '', likes: 0, likedBy: '', createdAt: now, updatedAt: now, source: '카톡채널' }));
  if (uid) cache.put('kk_' + uid, '1', 60);
  return kakaoReply_('의견이 접수되었습니다. (💬' + no + ')\n입대의가 검토해서 답변드립니다.' + (SITE_URL ? '\n처리 현황: ' + SITE_URL : ''));
}

function findRow_(s, id) {
  const v = s.getDataRange().getValues();
  const i = v.findIndex((r, n) => n > 0 && String(r[0]) === String(id));
  return { v: v, i: i };
}
function maxNo_(v) { return v.slice(1).reduce((m, r) => Math.max(m, Number(r[1]) || 0), 0); }

// ---- 회의록 (minutes 시트 + 구글 드라이브 「입대의 회의록·녹음」 폴더) ----
const MINUTES = 'minutes';
const MCOLS = ['id','date','meeting','place','attendees','writer','startedAt','endedAt','agenda','opening','audio','textUrl','folderUrl','createdAt','updatedAt','members','present','applied','public'];

// 처음 한 번 실행: minutes 시트와 드라이브 폴더를 만들고 드라이브 권한을 승인
function setupMinutes() { msheet_(); mfolder_(); }

function mfolder_(name) {
  const props = PropertiesService.getScriptProperties();
  let root = null;
  const id = props.getProperty('MTG_FOLDER');
  if (id) { try { root = DriveApp.getFolderById(id); if (root.isTrashed()) root = null; } catch (e) { root = null; } }
  if (!root) { root = DriveApp.createFolder('입대의 회의록·녹음'); props.setProperty('MTG_FOLDER', root.getId()); }
  if (!name) return root;
  const it = root.getFoldersByName(name);
  return it.hasNext() ? it.next() : root.createFolder(name);
}
function msheet_() {
  const s = sheet_(MINUTES, MCOLS);
  const h = s.getRange(1, 1, 1, MCOLS.length).getValues()[0];
  if (h.join('|') !== MCOLS.join('|')) {   // 열이 늘어난 경우 제목 줄 갱신
    s.getRange(1, 1, 2000, MCOLS.length).setNumberFormat('@');
    s.getRange(1, 1, 1, MCOLS.length).setValues([MCOLS]).setFontWeight('bold');
  }
  return s;
}
function cell_(v) { v = str_(v); return v.charAt(0) === "'" ? "'" + v : v; }
function fromMRow_(r) {
  const o = {}; MCOLS.forEach((k, i) => o[k] = r[i]);
  ['agenda', 'audio', 'applied'].forEach(k => { try { o[k] = JSON.parse(o[k] || '[]'); } catch (e) { o[k] = []; } });
  o.id = String(o.id); o.public = o.public === 'Y';
  return o;
}
// 입주민 공개용: 결정 사항만 (받아쓰기·녹음 제외)
function publicMinutes_() {
  try {
    const s = SpreadsheetApp.getActive().getSheetByName(MINUTES); if (!s) return [];
    return rows_(s).map(fromMRow_).filter(m => m.public).map(m => ({
      id: m.id, date: m.date, meeting: m.meeting, place: m.place, attendees: m.attendees, writer: m.writer,
      startedAt: m.startedAt, endedAt: m.endedAt, members: m.members, present: m.present, public: true,
      agenda: (m.agenda || []).map(a => ({ no: a.no, title: a.title, result: a.result, decision: a.decision, votes: a.votes || {} }))
    })).reverse();
  } catch (e) { return []; }
}
function minutes_(b, now) {
  if (b.action === 'audio_save') {
    const f = mfolder_(str_(b.folder).slice(0, 80) || '기타');
    const name = str_(b.name).slice(0, 150) || ('녹음 ' + b.seq);
    const old = f.getFilesByName(name); while (old.hasNext()) old.next().setTrashed(true);   // 같은 조각 재업로드 시 덮어쓰기
    const file = f.createFile(Utilities.newBlob(Utilities.base64Decode(str_(b.data)), str_(b.mime) || 'audio/webm', name));
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
    return json_({ ok: true, url: file.getUrl(), id: file.getId(), folderUrl: f.getUrl() });
  }
  const sm = msheet_();
  if (b.action === 'minutes_list') return json_({ ok: true, minutes: rows_(sm).map(fromMRow_).reverse() });
  if (b.action === 'minutes_delete') {
    const f = findRow_(sm, b.id); if (f.i < 1) return json_({ ok: false, error: '회의록을 찾지 못했습니다' });
    sm.deleteRow(f.i + 1); return json_({ ok: true });
  }
  if (b.action !== 'minutes_save') return json_({ ok: false, error: '알 수 없는 작업' });

  const m = b.minutes || {};
  const id = str_(m.id) || ('m' + Date.now());
  const date = str_(m.date).slice(0, 10), meeting = str_(m.meeting) === '임시' ? '임시' : '정기';
  const p = date.split('-'), label = (p.length === 3 ? (+p[1]) + '/' + (+p[2]) : date) + ' ' + meeting + '회의';
  const num = v => { v = str_(v).replace(/[^0-9]/g, ''); return v ? String(+v) : ''; };
  const agenda = (m.agenda || []).map(a => {
    const v = a.votes || {};
    return { id: str_(a.id), no: str_(a.no), title: str_(a.title), result: str_(a.result), decision: str_(a.decision), transcript: str_(a.transcript),
      votes: { for: num(v.for), against: num(v.against), abstain: num(v.abstain) } };
  });
  const audio = (m.audio || []).map(a => ({ seq: a.seq, name: str_(a.name), url: str_(a.url) }));
  const folder = mfolder_(str_(m.folder).slice(0, 80) || (date + ' ' + meeting + '회의'));
  const f = findRow_(sm, id);
  const prev = f.i > 0 ? fromMRow_(f.v[f.i]) : null;

  // 받아쓰기 전체를 텍스트 파일로 보관 (시트 칸 글자 수 제한 대비). 수정 저장인데 받아쓰기가 이미 잘려 있으면 기존 파일 유지
  const cut = agenda.some(a => a.transcript.indexOf('(이하 생략') >= 0) || str_(m.opening).indexOf('(이하 생략') >= 0;
  let textUrl = prev ? str_(prev.textUrl) : '';
  let txt = '';
  if (str_(m.opening).trim()) txt += '■ 개회·기타\n' + str_(m.opening) + '\n';
  agenda.forEach((a, i) => { txt += '\n■ ' + (i + 1) + '. ' + a.title + (a.result ? ' [' + a.result + ']' : '') + '\n' + (a.decision ? '결정: ' + a.decision + '\n' : '') + a.transcript + '\n'; });
  if (txt.trim() && !(cut && textUrl)) {
    const tn = label + ' 받아쓰기.txt', old = folder.getFilesByName(tn); while (old.hasNext()) old.next().setTrashed(true);
    const tf = folder.createFile(tn, '입주자대표회의 ' + label + ' (' + date + ')\n참석: ' + str_(m.attendees) + '\n\n' + txt, MimeType.PLAIN_TEXT);
    textUrl = tf.getUrl();
  }
  let aj = JSON.stringify(agenda), opening = str_(m.opening);
  if (aj.length + opening.length > 45000) {
    const capN = Math.floor(30000 / Math.max(1, agenda.length));
    agenda.forEach(a => { if (a.transcript.length > capN) a.transcript = a.transcript.slice(0, capN) + '\n…(이하 생략 — 받아쓰기 전체 파일 참고)'; });
    if (opening.length > 8000) opening = opening.slice(0, 8000) + '\n…(이하 생략)';
    aj = JSON.stringify(agenda);
  }

  // 결정 사항을 액션리스트에 반영 — 이미 같은 내용으로 반영한 안건은 건너뜀 (수정 저장 시 중복 방지)
  const appliedMap = {}; (prev ? prev.applied : []).forEach(x => { appliedMap[x.id] = x.key; });
  const applied = [];
  if (b.apply) {
    const si = sheet_(ITEMS, COLS), v = si.getDataRange().getValues();
    agenda.forEach(a => {
      if (!a.id || (!a.result && !a.decision)) return;
      const key = a.result + '|' + a.decision;
      if (appliedMap[a.id] === key) return;
      const i = v.findIndex((r, n) => n > 0 && String(r[0]) === a.id); if (i < 1) return;
      const cur = fromRow_(v[i]);
      const vt = a.votes, vs = (vt.for || vt.against || vt.abstain) ? ' (찬성 ' + (vt.for || 0) + '·반대 ' + (vt.against || 0) + '·기권 ' + (vt.abstain || 0) + ')' : '';
      const tag = '[' + label + ' ' + (a.result || '논의') + vs + ']' + (a.decision ? ' ' + a.decision : '');
      cur.note = tag + (cur.note ? '\n' + cur.note : '');
      if (a.result === '의결') { cur.status = '완료'; cur.agenda = false; }
      if (a.result === '부결') { cur.status = '보류'; cur.agenda = false; }
      cur.updatedAt = now;
      si.getRange(i + 1, 1, 1, COLS.length).setValues([toRow_(cur).map(cell_)]);
      appliedMap[a.id] = key;
      applied.push({ no: cur.no, result: a.result || '논의' });
    });
  }
  const appliedArr = Object.keys(appliedMap).map(k => ({ id: k, key: appliedMap[k] }));

  const row = { id: id, date: date, meeting: meeting, place: str_(m.place), attendees: str_(m.attendees), writer: str_(m.writer),
    startedAt: str_(m.startedAt), endedAt: str_(m.endedAt), agenda: aj, opening: opening, audio: JSON.stringify(audio),
    textUrl: textUrl, folderUrl: folder.getUrl(), createdAt: prev ? str_(prev.createdAt) : now, updatedAt: now,
    members: num(m.members), present: num(m.present), applied: JSON.stringify(appliedArr), public: m.isPublic ? 'Y' : '' };
  const vals = [MCOLS.map(k => cell_(row[k]))];
  if (f.i > 0) sm.getRange(f.i + 1, 1, 1, MCOLS.length).setValues(vals); else sm.appendRow(vals[0]);

  return json_({ ok: true, minutes: fromMRow_(MCOLS.map(k => row[k])), applied: applied });
}

// ---- 입주민 인증 (카카오 로그인 + 동·호 + 관리비 고지서 사진 → 입대의 승인) ----
// 스크립트 속성(프로젝트 설정 → 스크립트 속성)에 KAKAO_CLIENT_SECRET 을 직접 넣어야 로그인이 됩니다.
const KAKAO_REST_KEY = 'a9189c8d7ef5a32d34bc9e70d349bf44';   // 카카오 REST API 키 (로그인 주소에 공개되는 값)
const RES_ONLY_OPINIONS = false;   // true로 바꾸면 의견 등록·공감은 승인된 입주민만 가능
const RESIDENTS = 'residents';
const RCOLS = ['key','provider','uid','nickname','dong','ho','status','photoId','appliedAt','decidedAt','reason','lastLogin','createdAt'];

// 처음 한 번 실행: residents 시트·비공개 사진 폴더 생성, 외부 요청(카카오) 권한 승인
function setupResidents() { rsheet_(); rfolder_(); sessSecret_(); UrlFetchApp.fetch('https://kauth.kakao.com', { muteHttpExceptions: true }); }
function rsheet_() { return sheet_(RESIDENTS, RCOLS); }
function rfolder_() {
  const props = PropertiesService.getScriptProperties();
  let f = null; const id = props.getProperty('RES_FOLDER');
  if (id) { try { f = DriveApp.getFolderById(id); if (f.isTrashed()) f = null; } catch (e) { f = null; } }
  if (!f) { f = DriveApp.createFolder('입대의 입주민 인증 사진 (비공개)'); props.setProperty('RES_FOLDER', f.getId()); }
  return f;
}
function sessSecret_() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('SESSION_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('SESSION_SECRET', s); }
  return s;
}
function b64u_(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''); }
function signTok_(key) {
  const body = b64u_(Utilities.newBlob(JSON.stringify({ k: key, exp: Date.now() + 1000 * 60 * 60 * 24 * 90 })).getBytes());
  return body + '.' + b64u_(Utilities.computeHmacSha256Signature(body, sessSecret_()));
}
function readTok_(t) {
  try {
    const p = str_(t).split('.'); if (p.length !== 2) return null;
    if (b64u_(Utilities.computeHmacSha256Signature(p[0], sessSecret_())) !== p[1]) return null;
    const pad = p[0] + '==='.slice((p[0].length + 3) % 4);
    const o = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(pad)).getDataAsString());
    return o.exp > Date.now() ? o.k : null;
  } catch (e) { return null; }
}
function resRow_(key) {
  const s = rsheet_(), f = findRow_(s, key);
  if (f.i < 1) return null;
  const o = {}; RCOLS.forEach((k, i) => o[k] = str_(f.v[f.i][i])); o._row = f.i + 1;
  return o;
}
function resPut_(o) {
  const s = rsheet_(), vals = [RCOLS.map(k => cell_(o[k]))];
  if (o._row) s.getRange(o._row, 1, 1, RCOLS.length).setValues(vals); else s.appendRow(vals[0]);
}
function resPublic_(o) { return { nickname: o.nickname, dong: o.dong, ho: o.ho, status: o.status || 'none', reason: o.reason, provider: o.provider }; }
// 승인된 입주민인지 (의견 제한 등에 사용)
function isResident_(tok) { const k = readTok_(tok); if (!k) return false; const r = resRow_(k); return !!(r && r.status === 'approved'); }

function kakaoLogin_(code, redirect) {
  const secret = PropertiesService.getScriptProperties().getProperty('KAKAO_CLIENT_SECRET');
  if (!secret) throw new Error('카카오 로그인 설정이 아직 끝나지 않았어요 (클라이언트 시크릿 미등록). 입대의에 알려주세요.');
  const tr = UrlFetchApp.fetch('https://kauth.kakao.com/oauth/token', { method: 'post', muteHttpExceptions: true,
    payload: { grant_type: 'authorization_code', client_id: KAKAO_REST_KEY, redirect_uri: redirect, code: code, client_secret: secret } });
  const tj = JSON.parse(tr.getContentText());
  if (!tj.access_token) throw new Error('카카오 로그인에 실패했어요: ' + (tj.error_description || tj.error || tr.getResponseCode()));
  const ur = UrlFetchApp.fetch('https://kapi.kakao.com/v2/user/me', { headers: { Authorization: 'Bearer ' + tj.access_token }, muteHttpExceptions: true });
  const u = JSON.parse(ur.getContentText());
  if (!u.id) throw new Error('카카오 사용자 정보를 받지 못했어요.');
  const nick = ((u.kakao_account || {}).profile || {}).nickname || (u.properties || {}).nickname || '';
  return { uid: String(u.id), nickname: nick };
}

// 입주민 쪽 요청 (편집 비밀번호 없음)
function resident_(b, now) {
  if (b.action === 'res_login') {
    const redirect = str_(b.redirect);
    if (!/^https:\/\/happytosky-beep\.github\.io\/dong-vote\/actionlist\/v2\/$/.test(redirect)) return json_({ ok: false, error: '허용되지 않은 주소입니다' });
    if (str_(b.provider) !== 'kakao') return json_({ ok: false, error: '지원하지 않는 로그인입니다' });
    const u = kakaoLogin_(str_(b.code), redirect);
    const key = 'kakao:' + u.uid;
    const r = resRow_(key) || { key: key, provider: 'kakao', uid: u.uid, status: 'none', createdAt: now };
    r.nickname = u.nickname; r.lastLogin = now;
    resPut_(r);
    return json_({ ok: true, token: signTok_(key), me: resPublic_(r) });
  }
  const key = readTok_(b.token);
  if (!key) return json_({ ok: false, error: '로그인이 필요해요', relogin: true });
  const r = resRow_(key); if (!r) return json_({ ok: false, error: '로그인이 필요해요', relogin: true });
  if (b.action === 'res_me') return json_({ ok: true, me: resPublic_(r) });
  if (b.action === 'res_apply') {
    if (r.status === 'approved') return json_({ ok: false, error: '이미 승인된 입주민이에요' });
    const dong = str_(b.dong).replace(/[^0-9]/g, '').slice(0, 4), ho = str_(b.ho).replace(/[^0-9]/g, '').slice(0, 5);
    if (!dong || !ho) return json_({ ok: false, error: '동과 호수를 숫자로 입력해 주세요' });
    const data = str_(b.photo); if (data.length < 1000) return json_({ ok: false, error: '관리비 고지서 사진을 올려주세요' });
    if (data.length > 8000000) return json_({ ok: false, error: '사진이 너무 커요' });
    if (r.photoId) { try { DriveApp.getFileById(r.photoId).setTrashed(true); } catch (e) {} }
    const file = rfolder_().createFile(Utilities.newBlob(Utilities.base64Decode(data), str_(b.mime) || 'image/jpeg', dong + '동_' + ho + '호_' + now.slice(0, 10) + '.jpg'));
    r.dong = dong; r.ho = ho; r.photoId = file.getId(); r.status = 'pending'; r.appliedAt = now; r.reason = ''; r.decidedAt = '';
    resPut_(r);
    return json_({ ok: true, me: resPublic_(r) });
  }
  if (b.action === 'res_leave') {   // 본인 탈퇴: 기록·사진 삭제
    if (r.photoId) { try { DriveApp.getFileById(r.photoId).setTrashed(true); } catch (e) {} }
    rsheet_().deleteRow(r._row); return json_({ ok: true });
  }
  return json_({ ok: false, error: '알 수 없는 작업' });
}

// 입대의 승인 (편집 비밀번호 필요)
function residentAdmin_(b, now) {
  const s = rsheet_();
  if (b.action === 'res_list') {
    const list = rows_(s).map(row => { const o = {}; RCOLS.forEach((k, i) => o[k] = str_(row[i])); return o; })
      .filter(o => o.status && o.status !== 'none').map(o => {
        const x = { key: o.key, nickname: o.nickname, dong: o.dong, ho: o.ho, status: o.status, appliedAt: o.appliedAt, decidedAt: o.decidedAt, reason: o.reason, provider: o.provider };
        if (o.status === 'pending' && o.photoId) {
          try { const bl = DriveApp.getFileById(o.photoId).getBlob(); x.photo = 'data:' + bl.getContentType() + ';base64,' + Utilities.base64Encode(bl.getBytes()); } catch (e) { x.photo = ''; }
        }
        return x;
      });
    return json_({ ok: true, residents: list });
  }
  const r = resRow_(str_(b.key)); if (!r) return json_({ ok: false, error: '신청을 찾지 못했어요' });
  if (b.action === 'res_decide') {
    const ok = str_(b.decision) === 'approve';
    if (r.photoId) { try { DriveApp.getFileById(r.photoId).setTrashed(true); } catch (e) {} }   // 확인 끝난 고지서 사진은 바로 삭제
    r.photoId = ''; r.status = ok ? 'approved' : 'rejected'; r.reason = ok ? '' : str_(b.reason).slice(0, 200); r.decidedAt = now;
    resPut_(r); return json_({ ok: true });
  }
  if (b.action === 'res_revoke') { r.status = 'revoked'; r.reason = str_(b.reason).slice(0, 200); r.decidedAt = now; resPut_(r); return json_({ ok: true }); }
  return json_({ ok: false, error: '알 수 없는 작업' });
}

function doPost(e) {
  let b; try { b = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, error: '잘못된 요청' }); }
  const now = new Date().toISOString();
  const lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    // ---- 카카오톡 채널 챗봇 (오픈빌더 스킬) ----
    if (b.userRequest) return kakao_(e, b, now);
    // ---- 입주민 로그인·인증 신청 ----
    if (/^res_(login|me|apply|leave)$/.test(str_(b.action))) { try { return resident_(b, now); } catch (err) { return json_({ ok: false, error: String(err.message || err) }); } }
    // ---- 입주민 (비밀번호 없음) ----
    if (b.action === 'opinion_add') {
      if (RES_ONLY_OPINIONS && !isResident_(b.token)) return json_({ ok: false, error: '입주민 인증 후 이용할 수 있어요' });
      const it = b.item || {};
      const title = str_(it.title).trim().slice(0, 80), body = str_(it.body).trim().slice(0, 1500);
      if (!title || !body) return json_({ ok: false, error: '제목과 내용을 입력하세요' });
      const cid = str_(b.cid).slice(0, 40);
      const cache = CacheService.getScriptCache();
      if (cid && cache.get('op_' + cid)) return json_({ ok: false, error: '잠시 후 다시 등록해 주세요 (1분 간격)' });
      const s = sheet_(OPS, OCOLS);
      const o = { id: 'o' + Date.now(), no: maxNo_(s.getDataRange().getValues()) + 1, cat: str_(it.cat).slice(0, 30),
        title: title, body: body, dong: str_(it.dong).slice(0, 10), relNo: str_(it.relNo).slice(0, 10),
        status: '접수', reply: '', linkedNo: '', likes: 0, likedBy: '', createdAt: now, updatedAt: now, source: '웹' };
      s.appendRow(toORow_(o));
      if (cid) cache.put('op_' + cid, '1', 60);
      return json_({ ok: true });
    }
    if (b.action === 'opinion_like') {
      if (RES_ONLY_OPINIONS && !isResident_(b.token)) return json_({ ok: false, error: '입주민 인증 후 이용할 수 있어요' });
      const cid = str_(b.cid).slice(0, 40); if (!cid) return json_({ ok: false, error: '잘못된 요청' });
      const s = sheet_(OPS, OCOLS); const f = findRow_(s, b.id);
      if (f.i < 1) return json_({ ok: false, error: '의견을 찾지 못했습니다' });
      const r = f.v[f.i]; const li = OCOLS.indexOf('likedBy'), lk = OCOLS.indexOf('likes');
      const by = String(r[li] || '').split(',').filter(Boolean);
      const has = by.indexOf(cid) >= 0;
      const next = has ? by.filter(x => x !== cid) : by.concat([cid]);
      s.getRange(f.i + 1, lk + 1).setValue(String(next.length));
      s.getRange(f.i + 1, li + 1).setValue(next.join(','));
      return json_({ ok: true, likes: next.length, liked: !has });
    }

    // ---- 입대의 (편집 비밀번호 필요) ----
    const pin = PropertiesService.getScriptProperties().getProperty('PIN');
    if (!pin || String(b.pin || '') !== pin) return json_({ ok: false, error: '편집 비밀번호가 맞지 않습니다' });

    const si = sheet_(ITEMS, COLS);
    if (b.action === 'check') return json_({ ok: true });
    if (/^(minutes_|audio_)/.test(str_(b.action))) return minutes_(b, now);
    if (/^res_(list|decide|revoke)$/.test(str_(b.action))) return residentAdmin_(b, now);
    if (b.action === 'add') {
      const it = Object.assign({}, b.item, { id: 'i' + Date.now(), no: maxNo_(si.getDataRange().getValues()) + 1, updatedAt: now });
      si.appendRow(toRow_(it));
      return json_({ ok: true, item: it });
    }
    if (b.action === 'update' || b.action === 'delete') {
      const f = findRow_(si, b.id); if (f.i < 1) return json_({ ok: false, error: '항목을 찾지 못했습니다' });
      if (b.action === 'delete') { si.deleteRow(f.i + 1); return json_({ ok: true }); }
      const cur = fromRow_(f.v[f.i]);
      const it = Object.assign(cur, b.item, { id: cur.id, no: cur.no, updatedAt: now });
      si.getRange(f.i + 1, 1, 1, COLS.length).setValues([toRow_(it)]);
      return json_({ ok: true });
    }

    const so = sheet_(OPS, OCOLS);
    const f = findRow_(so, b.id); if (f.i < 1) return json_({ ok: false, error: '의견을 찾지 못했습니다' });
    const raw = f.v[f.i]; const cur = {}; OCOLS.forEach((k, i) => cur[k] = raw[i]);
    if (b.action === 'opinion_delete') { so.deleteRow(f.i + 1); return json_({ ok: true }); }
    if (b.action === 'opinion_update') {
      const p = b.item || {};
      ['status', 'reply', 'linkedNo'].forEach(k => { if (p[k] !== undefined) cur[k] = str_(p[k]); });
      cur.updatedAt = now;
      so.getRange(f.i + 1, 1, 1, OCOLS.length).setValues([toORow_(cur)]);
      return json_({ ok: true });
    }
    if (b.action === 'opinion_promote') {
      const no = maxNo_(si.getDataRange().getValues()) + 1;
      const it = { id: 'i' + Date.now(), no: no, cat: cur.cat || '기타', title: cur.title, contacts: [], quick: '', resolve: '',
        owner: '', proposer: '입주민 의견 💬' + cur.no + (cur.dong ? ' (' + cur.dong + ')' : ''), priority: '보통', status: '미착수',
        letter: false, agenda: false, due: '', note: '입주민 의견 원문: ' + cur.body, updatedAt: now };
      si.appendRow(toRow_(it));
      cur.status = '액션리스트 등록'; cur.linkedNo = String(no); cur.updatedAt = now;
      so.getRange(f.i + 1, 1, 1, OCOLS.length).setValues([toORow_(cur)]);
      return json_({ ok: true, no: no });
    }
    return json_({ ok: false, error: '알 수 없는 작업' });
  } finally { lock.releaseLock(); }
}

const SEED = [
{
"id": "a01",
"no": 1,
"cat": "입대의 운영·계약",
"title": "임원 선출(회장·감사·총무이사) 결과 정리 및 신고",
"contacts": [
"선거관리위원회",
"동대문구청 공동주택과"
],
"quick": "11/16 선관위 주재 선출 결과를 회의록에 기록하고 단톡방·게시판에 공지",
"resolve": "구청 신고 대상 여부 확인 후 입주자대표회의 구성(임원) 신고 완료",
"owner": "회장 / 총무이사",
"proposer": "Jumbo",
"priority": "높음",
"status": "완료",
"letter": true,
"agenda": true,
"due": "",
"note": "11/16(일) 19시 선관위 주재 임원 선출 회의"
},
{
"id": "a02",
"no": 2,
"cat": "입대의 운영·계약",
"title": "전기계약방식 변경 검토 (종합 → 단일)",
"contacts": [
"한국전력",
"관리사무소"
],
"quick": "관리사무소에 최근 전기요금 고지서·세대별 사용량 자료 요청, 한전에 계약방식별 요금 시뮬레이션 요청",
"resolve": "종합/단일 비교표 작성 → 변경 요건(입주자 동의 등) 확인 → 입대의 의결 → 한전 변경 신청",
"owner": "재무이사",
"proposer": "Jumbo",
"priority": "보통",
"status": "미착수",
"letter": false,
"agenda": true,
"due": "",
"note": "시뮬레이션 필요"
},
{
"id": "a03",
"no": 3,
"cat": "입대의 운영·계약",
"title": "관리방식 변경 (도급 → 위탁) 및 위탁관리업체 선정",
"contacts": [
"현 관리업체",
"동대문구청 공동주택과"
],
"quick": "현 관리 도급계약서의 계약기간·해지조건 확인, 국토부 「주택관리업자 및 사업자 선정지침」 입찰 절차 정리",
"resolve": "관리방법 변경 의결(입주자 동의 요건 확인) → 위탁관리업체 입찰·선정 → 계약 체결",
"owner": "총무이사 / 감사",
"proposer": "Jumbo",
"priority": "높음",
"status": "미착수",
"letter": false,
"agenda": true,
"due": "",
"note": ""
},
{
"id": "a04",
"no": 4,
"cat": "입대의 운영·계약",
"title": "경비(보안)·미화·조경 용역업체 선정",
"contacts": [
"위탁관리업체(선정 후)",
"현 용역업체"
],
"quick": "현 용역별 계약 만료일·인원·금액을 표로 정리",
"resolve": "#3 위탁관리업체 선정 후 사업자 선정지침에 따라 입찰 → 입대의 의결 → 계약",
"owner": "총무이사 / 감사",
"proposer": "Jumbo",
"priority": "보통",
"status": "미착수",
"letter": false,
"agenda": false,
"due": "",
"note": "선행: #3"
},
{
"id": "a05",
"no": 5,
"cat": "입대의 운영·계약",
"title": "조합·시공사 협의사항 통합 정리 및 정기 협의",
"contacts": [
"조합(조합장)",
"HDC현산 CS팀"
],
"quick": "이 대시보드 '연락처별' 탭에서 조합·현산 항목을 묶어 요청 목록 1차 작성",
"resolve": "일괄 공문 발송(회신기한 명시) + 조합·현산·입대의 월 1회 정례 협의 합의 (모든 공문 첫 항목: #32 침수 대책)",
"owner": "회장 / 총무이사",
"proposer": "Jumbo",
"priority": "높음",
"status": "미착수",
"letter": true,
"agenda": true,
"due": "",
"note": "[11/18 의견] 조합·현산 일괄 공문에는 #32 침수 트렌치 보강(방식·범위·일정)을 매번 첫 번째 항목으로 반복 기재\n"
},
{
"id": "a06",
"no": 6,
"cat": "용역관리(청소·경비)",
"title": "청소 용역 업무범위 확인 (주차장·계단·공용부 포함 여부)",
"contacts": [
"관리사무소",
"청소용역업체"
],
"quick": "관리사무소가 일별 청소 구역 체크리스트 작성 중 (11/18 요청). 주차장·계단 포함 여부 확인. 계약서·과업지시서 사본도 요청",
"resolve": "체크리스트로 매일 청소 구역 확인 → 과업에 없는 구역은 업체와 범위 조정 → 입대의 의결. 이후 월 1회 체크리스트 점검",
"owner": "총무이사",
"proposer": "정수",
"priority": "높음",
"status": "진행중",
"letter": false,
"agenda": true,
"due": "",
"note": "[11/18 관리소장 회의] 일별 청소 영역 체크리스트 작성 요청\n청소업체 관리 방법도 함께 정할 것"
},
{
"id": "a07",
"no": 7,
"cat": "용역관리(청소·경비)",
"title": "경비 근무체계 확인 (휴게시간 중 초소 공백 해소)",
"contacts": [
"관리사무소",
"경비용역업체"
],
"quick": "경비 인원·근무형태·초소 배치·휴게시간표 요청",
"resolve": "휴게시간은 법정 보장이라 없앨 수 없음 → 교대(시차) 휴게로 초소 공백이 없도록 근무표 조정. 부족하면 인원 보강·CCTV 보완 검토",
"owner": "총무이사",
"proposer": "정수",
"priority": "높음",
"status": "미착수",
"letter": false,
"agenda": true,
"due": "",
"note": "'쉬는시간 없게'가 아니라 '휴게 중 공백 없게'로 목표 설정"
},
{
"id": "a08",
"no": 8,
"cat": "커뮤니티센터",
"title": "커뮤니티센터 상태 점검 및 부분 인수(이관) 가능 여부",
"contacts": [
"조합",
"HDC현산",
"관리사무소"
],
"quick": "관리사무소와 합동 점검 — 시설·장비·비품 목록과 하자 사진 기록",
"resolve": "하자 없는 시설부터 부분 인수 가능한지 조합·현산에 공문 질의 → 입대의 동의 범위 의결",
"owner": "커뮤니티이사",
"proposer": "정수",
"priority": "높음",
"status": "미착수",
"letter": true,
"agenda": true,
"due": "",
"note": ""
},
{
"id": "a09",
"no": 9,
"cat": "커뮤니티센터",
"title": "커뮤니티 운영방식 결정 (자치관리 vs 위탁)",
"contacts": [
"관리사무소",
"커뮤니티 위탁운영업체"
],
"quick": "인근 단지 운영 사례 수집, 위탁업체 2~3곳 견적 요청",
"resolve": "비용·장단점 비교표 → 입대의 의결 → 커뮤니티 운영규정 제정",
"owner": "커뮤니티이사",
"proposer": "Jumbo",
"priority": "보통",
"status": "미착수",
"letter": false,
"agenda": true,
"due": "",
"note": "[11/17 의견] 위탁업체 선정 시 북카페 화구시설(#33)·사우나(#34) 운영 여부를 함께 고려"
},
{
"id": "a10",
"no": 10,
"cat": "커뮤니티센터",
"title": "헬스클럽 천국의 계단 설치 요청",
"contacts": [
"조합"
],
"quick": "당초 설계·장비 목록에 포함됐는지 확인",
"resolve": "조합 회신 대기 → 불가 시 대안: 관리비·장기수선충당금 외 별도 예산으로 구매할지, 다른 운동기구로 대체할지 입대의 논의",
"owner": "커뮤니티이사",
"proposer": "장수정",
"priority": "보통",
"status": "회신대기",
"letter": true,
"agenda": false,
"due": "",
"note": "[11/19 조합 임재동 팀장 면담] 천국의 계단 추가 설치 요청 → 알아보겠지만 어려울 수 있음 (이미 구매한 리스트에 추가하기 힘들 수 있음)\n조합장님께 부탁드릴 일"
},
{
"id": "a11",
"no": 11,
"cat": "커뮤니티센터",
"title": "골프장·사우나 곰팡이 냄새 원인 제거",
"contacts": [
"HDC현산 CS팀",
"관리사무소"
],
"quick": "발생 위치 사진, 환기설비 가동 상태 확인",
"resolve": "현산에 원인 조사·제거 요청 → 커뮤니티 인수인계(#8) 점검 항목에 포함 → 제거 확인 후 회장이 인수 승인",
"owner": "회장 / 커뮤니티이사",
"proposer": "장수정",
"priority": "높음",
"status": "미착수",
"letter": true,
"agenda": false,
"due": "",
"note": "[11/17 의견] 커뮤니티 시설 인수인계 때 곰팡이 원인 제거를 확인한 뒤 인수 승인 (회장님)"
},
{
"id": "a12",
"no": 12,
"cat": "커뮤니티센터",
"title": "게스트룸·시니어클럽 비품·가구 확보 및 운영 준비",
"contacts": [
"관리사무소",
"조합",
"HDC현산"
],
"quick": "관리사무소가 정리 중인 비품 목록에 시니어클럽 가구·비품까지 포함해 수량·단가 정리 → 조합에 예산 요청",
"resolve": "필요 목록·견적 정리 → 조합에 예산 요청(공문) → 조합 지원 범위 확정 → 나머지는 입대의에서 비용 논의 → 구매·배치 후 이용규정 마련",
"owner": "커뮤니티이사",
"proposer": "장수정",
"priority": "낮음",
"status": "진행중",
"letter": true,
"agenda": false,
"due": "",
"note": "[11/19 조합 임재동 팀장 면담] 게스트룸·시니어클럽 비품·가구가 현산 예산에 없다고 함 → 필요한 것 목록으로 예산 요청하면, 예산에서 빠진 것은 해줄 수 있다고 함\n[11/18 관리소장 회의] 게스트룸 구매 비품 내역 정리 요청\n[11/17 의견] 게스트룸 인수인계 여부를 먼저 확인한 뒤 운영 비용 등 논의"
},
{
"id": "a13",
"no": 13,
"cat": "주차·출입",
"title": "출입 비밀번호·카드 체계 정리 (305·306·307동, 커뮤니티)",
"contacts": [
"관리사무소",
"출입통제 시스템 업체",
"HDC현산 전기팀",
"조합"
],
"quick": "305·306·307동 각 동 출입구에서 공용 비밀번호·카드 출입이 되는지 동별로 확인. 305동에서 307동 비밀번호가 안 되고 카드만 되는 원인은 현산 전기팀에 서면 확인 요청. 커뮤니티 출입 시 307동 입구 공용비번 사용 여부 확인",
"resolve": "출입 방식안(공용비번 vs 카드/앱) 결정 → 시스템 설정 변경 → 입주민 공지",
"owner": "기술이사",
"proposer": "정수, 장수정",
"priority": "높음",
"status": "회신대기",
"letter": false,
"agenda": true,
"due": "",
"note": "[11/19 회장·조합 임재동 팀장 면담] 305·306·307동 출입문 비밀번호 사용 불가 문제 전달 → 조합이 현산에 요청하기로 함\n[11/19] 안건 범위에 306동 포함\n[11/17 의견] 시공사 협의 사항. 305동에서 307동 비밀번호가 안 되는 건 현산 전기팀이 어렵다고 했다고 알려져 있어 사실 확인 필요"
},
{
"id": "a14",
"no": 14,
"cat": "주차·출입",
"title": "주차관리규정 심의 (1가구 2대 이상 추가요금 포함)",
"contacts": [
"관리사무소",
"동대문구청 공동주택과"
],
"quick": "현 관리규약 주차 조항, 세대별 등록 차량 대수 현황 받기",
"resolve": "규정안 작성 → 입대의 의결 → 관리규약 개정 사항이면 입주자 동의·구청 신고",
"owner": "재무이사",
"proposer": "Jumbo, 장수정",
"priority": "높음",
"status": "미착수",
"letter": false,
"agenda": true,
"due": "",
"note": "[11/24] 전기차·일반차 혼용(#15, 안건 5)을 주차관리규정에 함께 반영\n[11/17 의견] 1가구 2대 이상 추가 주차요금은 주차관리규정 제정 때 함께 논의"
},
{
"id": "a15",
"no": 15,
"cat": "주차·출입",
"title": "[안건 5] 전기차·일반차 충전구역 혼용 주차 검토 (주차관리규정 연계)",
"contacts": [
"관리사무소",
"동대문구청 (친환경차 충전구역 담당)"
],
"quick": "① 총 주차면수와 법정 충전구역 수(신축 100세대 이상 → 총 주차면의 5% 이상) 확인 ② 현재 설치된 충전구역 수 ③ 단지 등록 전기차 대수 ④ 구청에 혼용 운영 가능 여부·조건 서면 질의",
"resolve": "혼용 가능 조건(블로그 정리 기준, 구청 확인 필요): 등록 전기차 수가 충전구역 수보다 적을 때 남는 면에 한해 → 입대의 의결(회의록) → 관리규약·주차규정에 혼용 명시 → 혼용구역 표지판 → 입주민 안내. 전기차가 늘면 혼용 면수를 줄이는 재검토 조항 포함. 주차관리규정(#14)과 함께 의결",
"owner": "기술이사 / 재무이사",
"proposer": "장수정",
"priority": "높음",
"status": "진행중",
"letter": false,
"agenda": true,
"due": "12/2(수) 정기회의",
"note": "[11/24 확인] 조건 없이 충전구역에 일반차를 대면 과태료 10만 원(충전방해). 100세대 이상 아파트 완속충전구역 14시간 초과 점유도 단속 대상으로 확대 추세. 친환경자동차법 시행령 개정안이 2026.8~9 입법예고돼 기준이 바뀔 수 있어 구청 최신 기준 확인 필요\n[11/17 의견] 주차관리규정 제정 때 논의. 법정 전기차 전용 주차면 수를 확인한 뒤, 남는 면에 일반차 병행주차가 가능한지 구청 확인 필요",
"agendaOrder": 5
},
{
"id": "a16",
"no": 16,
"cat": "하자·누수",
"title": "305·306·307동 엘리베이터 층별 안내표시·안내음성·동선 하자 즉시 시정 (동입구 표시 포함)",
"contacts": [
"HDC현산 CS팀",
"엘리베이터 유지보수업체",
"관리사무소",
"조합"
],
"quick": "동·호기별로 층 표시 오류, 안내음성 오류, 동선 혼선 지점을 사진·영상으로 목록화 (동입구 표시·사인물 포함)",
"resolve": "현산에 하자 시정 공문(시정 기한 명시) → 승강기 업체와 현장 확인 → 표시·음성 설정 수정, 동선 설계 오류는 개선안 회신 → 완료 확인. 미이행 시 #32와 묶어 조합 경유 압박",
"owner": "기술이사",
"proposer": "장수정, 입대의 위원",
"priority": "높음",
"status": "회신대기",
"letter": true,
"agenda": true,
"due": "",
"note": "[11/19 회장·조합 임재동 팀장 면담] 305·306·307동 표시 사인물 문제 전달 → 조합이 현산에 요청하기로 함\n[11/17 의견] 동입구 표시·엘리베이터 사인물은 시공사 협의 사항\n설계·시공 하자로 즉시 시정 필수. 기존 '305·307동 사인물 수정 교체' 항목을 확대"
},
{
"id": "a17",
"no": 17,
"cat": "보안시설(CCTV·도어)",
"title": "출입구 스크린도어 + 소방도로 유압식 볼라드 사전작업",
"contacts": [
"스크린도어·볼라드 업체",
"조합",
"1·2단지 입대의",
"동대문소방서",
"관리사무소"
],
"quick": "관리사무소 스크린도어 견적(11/18 요청)을 받아 입구·산책로 예산안 정리 → 조합에 제출",
"resolve": "소방차 진입(비상 개방) 방식 소방서 협의 → 위치 확정 → 조합 통보 공문 → 1·2단지와 비용분담 합의 → 입대의 의결",
"owner": "기술이사 / 재무이사",
"proposer": "정수, Jumbo",
"priority": "높음",
"status": "회신대기",
"letter": true,
"agenda": true,
"due": "",
"note": "[11/19 조합 임재동 팀장 면담] 스크린도어 설치(단지 입구 및 천장산 산책로) 예산안 요청\n[11/18 관리소장 회의] 스크린도어 업체 견적 요청\n입구 두 곳 모두 소방도로. 1·2단지 비용분담 협의 중"
},
{
"id": "a18",
"no": 18,
"cat": "보안시설(CCTV·도어)",
"title": "천장산 산책로 도어 설치 검토",
"contacts": [
"관리사무소",
"도어 설치업체",
"동대문구청",
"조합"
],
"quick": "산책로 도어도 입구 스크린도어 견적과 함께 예산안으로 정리해 조합에 제출",
"resolve": "설치 필요성·방식 논의 → 견적 → 입대의 의결",
"owner": "기술이사",
"proposer": "Jumbo",
"priority": "보통",
"status": "미착수",
"letter": false,
"agenda": false,
"due": "",
"note": "[11/19 조합 임재동 팀장 면담] 스크린도어 설치(단지 입구 및 천장산 산책로) 예산안 요청"
},
{
"id": "a19",
"no": 19,
"cat": "보안시설(CCTV·도어)",
"title": "CCTV 추가 설치 — 도면·공정표 확보",
"contacts": [
"조합",
"HDC현산",
"관리사무소",
"CCTV 업체"
],
"quick": "현산에 예정된 CCTV 설치 범위(위치·대수)·일정 확인 요청, 도면·공정표 함께 요청",
"resolve": "도면 수령 → 사각지대·배선 검토 반영 → 공정표 확정 → 설치·준공 확인",
"owner": "기술이사",
"proposer": "정수, 장수정",
"priority": "높음",
"status": "미착수",
"letter": true,
"agenda": false,
"due": "",
"note": "[11/17 의견] 현재 CCTV 설치가 예정된 것으로 알려져 있어 시공사와 내용 확인 필요\n기존 10대 증설 계획안 참고"
},
{
"id": "a20",
"no": 20,
"cat": "조경·외부공간",
"title": "입구 옹벽 조경수 확인(대나무 여부) 및 추가식재",
"contacts": [
"조합",
"조경업체"
],
"quick": "정확히 어느 입구인지 입대의 내 확인, 현장 사진",
"resolve": "조경 준공도면(식재평면도) 확보 → 도면 대비 식재 여부 확인 → 조합에 추가식재 공문",
"owner": "기술이사",
"proposer": "정수",
"priority": "보통",
"status": "진행중",
"letter": true,
"agenda": false,
"due": "",
"note": "[11/19 조합 임재동 팀장 면담] 옹벽 부분 추가식재가 많이 빠져 있다고 전달 → 조합이 현산에 조경에 신경 쓰라고 함. 조경업체 추가식재 도면·견적 준비되는 대로 조합 제출 예정 (#35)\n[11/18] 현재 예산 추가 식재 도면(#35)에 포함됐는지 확인\n위치 확인 필요"
},
{
"id": "a21",
"no": 21,
"cat": "조경·외부공간",
"title": "개비온 옹벽 설치",
"contacts": [
"조합",
"조경업체"
],
"quick": "설치 진행 상황(구간·공정률)과 완료 예정일을 조합·시공사에 확인",
"resolve": "설치 완료 → 입대의 현장 확인(배수·안전·마감) → 하자 있으면 시정 요청 → 완료 처리",
"owner": "기술이사 / 재무이사",
"proposer": "Jumbo",
"priority": "보통",
"status": "진행중",
"letter": true,
"agenda": false,
"due": "",
"note": "[11/18] 현재 개비온 옹벽 설치 진행 중\n"
},
{
"id": "a22",
"no": 22,
"cat": "조경·외부공간",
"title": "한예종 라인 사철나무 교체 및 테니스장 조명 차단 식재",
"contacts": [
"조합",
"조경업체"
],
"quick": "상태 불량 수목, 조명 영향받는 301동 위치 사진",
"resolve": "조합에 교체·추가식재 공문 → 식재 완료 확인. 조명 시간·각도는 #29 한예종 협의와 함께",
"owner": "커뮤니티이사",
"proposer": "Jumbo, 장수정",
"priority": "보통",
"status": "미착수",
"letter": true,
"agenda": false,
"due": "",
"note": "[11/18] 현재 예산 추가 식재 도면(#35)에 포함됐는지 확인\n[11/17 의견] 301동 입주자 요청: 한예종 테니스장 조명 차단용 추가 식재\n301동 입주자 요청 포함"
},
{
"id": "a23",
"no": 23,
"cat": "조경·외부공간",
"title": "고사목 교체",
"contacts": [
"HDC현산 CS팀",
"조경업체"
],
"quick": "단지 내 고사목 위치 전수 조사(사진·번호)",
"resolve": "조경 하자보수 요청 → 교체 완료 확인",
"owner": "기술이사",
"proposer": "Jumbo",
"priority": "보통",
"status": "진행중",
"letter": true,
"agenda": false,
"due": "",
"note": ""
},
{
"id": "a24",
"no": 24,
"cat": "조경·외부공간",
"title": "삼익공영 부지 식재 (사철나무 외 1~1.5m 수목)",
"contacts": [
"조합"
],
"quick": "부지 경계·현황 사진",
"resolve": "조합장께 식재 요청 공문 → 식재 완료 확인",
"owner": "커뮤니티이사",
"proposer": "장수정",
"priority": "보통",
"status": "미착수",
"letter": true,
"agenda": false,
"due": "",
"note": "[11/19] 부지 사용 입주민 동의서(#40) 필요\n[11/18] 현재 예산 추가 식재 도면(#35)에 포함됐는지 확인\n조합장님께 부탁드릴 일"
},
{
"id": "a25",
"no": 25,
"cat": "조경·외부공간",
"title": "단지 내 잔디밭 펜스 설치",
"contacts": [
"관리사무소",
"조합"
],
"quick": "펜스 필요 구간 표시, 견적 1~2곳",
"resolve": "비용 주체(조합/장충금/관리비) 결정 → 입대의 의결 → 설치",
"owner": "재무이사",
"proposer": "Jumbo",
"priority": "낮음",
"status": "미착수",
"letter": false,
"agenda": false,
"due": "",
"note": ""
},
{
"id": "a26",
"no": 26,
"cat": "조경·외부공간",
"title": "천장산 수변시설·잔디광장 활용 (용도 확정·조경가구 설치)",
"contacts": [
"조경업체(조경 소장)",
"조합",
"관리사무소"
],
"quick": "조경업체 설계·견적 수령 → 잔디 중앙 배수로 처리(이설·덮개·디자인 반영) 포함 여부 확인",
"resolve": "도면·이미지·견적 수령 → 입대의 검토 → 입주민 의견함·설문으로 의견 받아 업그레이드 → 용도·안 확정 → 조합에 설치 요청 공문",
"owner": "커뮤니티이사",
"proposer": "장수정",
"priority": "보통",
"status": "회신대기",
"letter": true,
"agenda": false,
"due": "",
"note": "[11/19 조합 임재동 팀장 면담] 수변시설 잔디 가운데 배수로가 사용·미관상 좋지 않음을 전달. 조경업체에 설계·견적 의뢰한 상태\n[11/18 조경 소장 회의] 수변시설을 다목적 공간으로 쓰는 방안 논의. 설계도면·이미지·견적 요청, 이 자료로 입주민 의견을 받아 보완 예정\n[11/17 의견] 입대의 논의로 활용안을 정리한 뒤 입주민 의견 수렴"
},
{
"id": "a27",
"no": 27,
"cat": "조경·외부공간",
"title": "바닥 조경석 변경",
"contacts": [
"HDC현산",
"조합"
],
"quick": "대상 위치 사진·설명 받기 (장수정 님 추후 공유)",
"resolve": "변경 사유 정리 → 조합/현산 요청",
"owner": "기술이사",
"proposer": "장수정",
"priority": "낮음",
"status": "미착수",
"letter": false,
"agenda": false,
"due": "",
"note": "[11/17 의견] 시공사 협의 필요"
},
{
"id": "a28",
"no": 28,
"cat": "하자·누수",
"title": "누수·침수로 인한 마감 불량 하자 점검",
"contacts": [
"HDC현산 CS팀",
"관리사무소"
],
"quick": "누수·침수 이력 세대·공용부 목록과 사진 취합",
"resolve": "현산에 일괄 하자 접수 → 보수 일정 회신 → 완료 확인 (하자담보기간 내)",
"owner": "기술이사",
"proposer": "장수정",
"priority": "높음",
"status": "미착수",
"letter": true,
"agenda": false,
"due": "",
"note": "[11/17 의견] 하자보수 항목으로 처리"
},
{
"id": "a29",
"no": 29,
"cat": "대외 민원·협의",
"title": "한예종 송추공방 및 기타 소음 협의",
"contacts": [
"한국예술종합학교"
],
"quick": "소음 발생 시간·위치 기록, 영향 세대 파악",
"resolve": "한예종 시설 담당과 면담 → 작업시간·방음 조치 합의 (테니스장 조명 포함)",
"owner": "회장",
"proposer": "Jumbo",
"priority": "보통",
"status": "미착수",
"letter": true,
"agenda": false,
"due": "",
"note": ""
},
{
"id": "a30",
"no": 30,
"cat": "대외 민원·협의",
"title": "사방댐 정기관리 요청 민원 매뉴얼화",
"contacts": [
"국가유산청(구 문화재청)",
"동대문구청"
],
"quick": "국가유산청에 사방댐 관리 주체·정기점검 주기 질의 공문 발송",
"resolve": "연간 점검 요청 시기·양식 표준화 → 관리사무소 정기 업무로 이관",
"owner": "총무이사",
"proposer": "장수정",
"priority": "보통",
"status": "미착수",
"letter": true,
"agenda": false,
"due": "",
"note": "[11/18 의견] 침수 대응의 시작점. 최종점인 중앙통로 트렌치 보강(#32)과 함께 추진\n[11/17 의견] 국가유산청(구 문화재청)에 공문으로 관리 주체·점검 주기 확인 필요\n문화재청은 2024년 국가유산청으로 개편"
},
{
"id": "a31",
"no": 31,
"cat": "대외 민원·협의",
"title": "천장산 배수 관련 구청 민원 (삼익공영 부지 경계)",
"contacts": [
"동대문구청"
],
"quick": "조합 승인 내용(조치 범위·일정) 확인 → 그것으로 충분한지 판단",
"resolve": "조합 조치로 해결되면 완료 확인, 부족하면 사진 첨부해 구청 민원 접수",
"owner": "총무이사",
"proposer": "장수정",
"priority": "보통",
"status": "진행중",
"letter": true,
"agenda": false,
"due": "",
"note": "[11/19] 부지 사용 입주민 동의서(#40) 필요\n[11/17 의견] 조합 승인 완료. 구청 민원까지 필요한지 확인 필요"
},
{
"id": "a32",
"no": 32,
"cat": "하자·누수",
"title": "[안건 3] [최우선] 지하주차장 침수 방지 — 304·306·307동 입구 중앙통로 트렌치 보강공사 (현산 6월 약속 미이행)",
"contacts": [
"HDC현산 CS팀",
"조합",
"관리사무소",
"동대문구청"
],
"quick": "11/20 조합 사무실에서 현산 공무과장·현장소장 면담 → 누수·침수 결과 보고와 트렌치 보강공사 방식·범위·일정·천장 하중 안전성 서면 회신 요구",
"resolve": "협의 결과를 공문으로 확정(회신기한 14일) → 공법·범위·공정표 검토 → 미회신·미흡 시 조합 경유 재요구·구청 민원·하자심사분쟁조정 검토 → 2027 우기 전 준공 확인\n※ 모든 대외 발송 공문(첫 일괄 공문 포함)에 이 항목을 반복해서 넣을 것",
"owner": "기술이사 / 회장",
"proposer": "입대의 위원",
"priority": "높음",
"status": "진행중",
"letter": true,
"agenda": true,
"due": "11/20 조합 사무실 현산 면담",
"note": "[11/19 조합 임재동 팀장 면담] 누수·침수에 대한 현산 결과 보고 자리 요청 → 조합도 크게 우려. 11/20 현산 공무과장·소장과 조합 사무실에서 면담 예정\n[11/18 의견] 누침수 최후 방어선이자 TFT 발족의 핵심 원인. 입주 후 눈에 보이는 민원 위주로 대응하느라 팔로우업이 불명확했음.\n- 반복 침수 시 지하주차장 천장 하중 초과로 붕괴 가능성\n- 지난 침수 때 물 유입 주요 경로: 304·306·307동 입구 → 단지 중앙통로 트렌치\n- 사방댐(#30)은 시작점, 중앙통로 트렌치 보강이 최종점이며 필수\n[11/19] 회장님 현산 협의 예정\n기존: 많은 비에 진입로 반복 침수, 엘리베이터·전기 계통 위험, 현재 모래주머니 임시조치. 현산이 대책 약속했으나 6월 이후 미이행 (#28 마감 불량과 연계)",
"agendaOrder": 3
},
{
"id": "a33",
"no": 33,
"cat": "커뮤니티센터",
"title": "북카페 화구시설(기존 조식서비스용) 운영·관리 방안",
"contacts": [
"커뮤니티 위탁운영업체",
"관리사무소"
],
"quick": "화구·배기 설비 현황과 인수 상태 확인, 인근 단지의 소규모 북카페·조식 운영 사례 수집",
"resolve": "위탁업체 선정(#9) 때 운영 가능 여부 질의 → 조식이 수지 안 맞으면 대안 비교(무인 카페·간편식 자판기, 시간제 외부 임대, 주민 공유주방·모임공간, 화구 폐쇄 후 북카페 전용) → 입주민 의견 수렴 → 입대의 의결",
"owner": "커뮤니티이사",
"proposer": "입대의 위원",
"priority": "보통",
"status": "미착수",
"letter": false,
"agenda": false,
"due": "",
"note": "[11/17 의견] 규모가 작아 조식서비스는 수지타산이 맞지 않아 업체가 운영을 거절할 가능성이 큼. 대안 의견 수렴 필요 (급하지 않음, 인수인계 후 위탁업체 선정 시 고려)"
},
{
"id": "a34",
"no": 34,
"cat": "커뮤니티센터",
"title": "사우나 운영·관리 방안 (소규모 단지 운영비 부담)",
"contacts": [
"커뮤니티 위탁운영업체",
"관리사무소"
],
"quick": "사우나 설비(보일러·순환·환기) 사양과 예상 운영비(가스·전기·수도·청소·위생) 자료 요청, 비슷한 규모 단지 사례 수집",
"resolve": "운영비·예상 이용자 수로 세대당 부담 산출 → 대안 비교(요일·시간 단축 운영, 유료화·수익자 부담, 샤워실만 운영, 휴관) → 입주민 의견 수렴 → 입대의 의결 후 위탁 조건에 반영",
"owner": "커뮤니티이사",
"proposer": "입대의 위원",
"priority": "보통",
"status": "미착수",
"letter": false,
"agenda": false,
"due": "",
"note": "[11/17 의견] 사우나는 운영비 부담이 매우 큰 시설이고 단지 규모가 작아 운영 방식 검토 필요. #11 곰팡이 문제와 연계 (급하지 않음, 인수인계 후 위탁업체 선정 시 고려)"
},
{
"id": "a35",
"no": 35,
"cat": "조경·외부공간",
"title": "현재 예산 내 추가 식재 위치 도면 표기 (조합 설명용)",
"contacts": [
"조경업체(조경 소장)",
"조합"
],
"quick": "조경 소장에게 도면 요청함 (11/18). 받으면 #20 옹벽·#22 사철나무·#24 삼익공영 식재 요청이 반영됐는지 대조",
"resolve": "도면 수령 → 입대의 검토 → 조합에 가져가 설명·승인 → 식재 일정 확정(봄 식재 4월 적기) → 완료 확인",
"owner": "커뮤니티이사",
"proposer": "입대의 위원 (11/18 조경 소장 회의)",
"priority": "높음",
"status": "회신대기",
"letter": false,
"agenda": false,
"due": "",
"note": "[11/19 조합 임재동 팀장 면담] 옹벽 추가식재 도면·견적은 준비되는 대로 조합에 제출하기로 함\n[11/18 조경 소장 회의] 현재 예산으로 가능한 추가 식재 부분을 도면에 표기해 달라고 요청. 조합 설명 자료로 사용"
},
{
"id": "a36",
"no": 36,
"cat": "조경·외부공간",
"title": "입주민 희망 수준 조경 도면·견적 확보 (조합 제출용)",
"contacts": [
"조경업체(조경 소장)",
"조합"
],
"quick": "조경 소장에게 도면·견적 요청함 (11/18). 입주민 의견함에 '원하는 조경' 의견을 함께 받기",
"resolve": "도면·견적 수령 → 현재 예산(#35)과의 차액 정리 → 조합에 추가 예산 요청 자료로 제출 → 결과에 따라 단계별 식재",
"owner": "커뮤니티이사",
"proposer": "입대의 위원 (11/18 조경 소장 회의)",
"priority": "보통",
"status": "회신대기",
"letter": false,
"agenda": false,
"due": "",
"note": "[11/18 조경 소장 회의] 입주민이 원하는 수준의 조경 도면과 견적 요청. 추후 조합 제출 자료로 사용"
},
{
"id": "a37",
"no": 37,
"cat": "용역관리(청소·경비)",
"title": "관리사무소 업무일지 작성·공유",
"contacts": [
"관리사무소"
],
"quick": "관리사무소에 업무일지 작성 요청함 (11/18). 양식(일자·업무·민원 처리·특이사항) 합의",
"resolve": "업무일지 작성 시작 → 주 1회 총무이사 확인 → 입대의 정기회의에 월간 요약 보고. 민원 처리 내역은 VOC·액션리스트와 연결",
"owner": "총무이사",
"proposer": "입대의 위원 (11/18 관리소장 회의)",
"priority": "보통",
"status": "진행중",
"letter": false,
"agenda": false,
"due": "",
"note": "[11/18 관리소장 회의] 관리사무실 업무일지 작성 요청"
},
{
"id": "a38",
"no": 38,
"cat": "입대의 운영·계약",
"title": "[안건 1] 입대의 회의 진행, 업무 진행 프로토콜 논의 및 확정",
"contacts": [
"관리사무소"
],
"quick": "프로토콜 초안 준비: ① 회의 소집·통지(일정·안건 사전 공유 기한) ② 회의 진행 순서(성원 확인 → 전 회의 결과 보고 → 안건 심의·의결 → 기타) ③ 의결 방법·정족수(구성원 과반수 찬성) ④ 회의록 작성 주체·서명·공개 방법 ⑤ 업무 진행(담당 배정, 액션리스트 갱신 주기, 외부 공문 발송 승인 절차, 긴급 사안 처리) — 관리규약 해당 조항 대조",
"resolve": "정기회의 안건 1로 상정 → 초안 검토·수정 → 의결 → 회의록에 기록하고 게시 → 다음 회의부터 적용",
"owner": "회장",
"proposer": "정수",
"priority": "높음",
"status": "미착수",
"letter": false,
"agenda": true,
"due": "12/2(수) 정기회의",
"note": "[12/30 정기회의 논의] 회장이 오프라인 모임이 어려운 점을 감안해, 긴급 사안은 온라인에 '긴급 안건 의결 게시판'을 따로 두고 4명 이상이 참여하며 본인도 참석한 경우 정식 투표로 인정하는 방안을 제안하였으며, 다른 이사들의 의견을 구함. 의결 여부·시행 시기·담당자는 정해지지 않음.\n[11/27 의견] 안건 1을 '입대의 회의 진행, 업무 진행 프로토콜 논의 및 확정'으로 확대 (회의록 작성 주체 결정 포함)\n[11/19 의견] 입대의 회의의 대표성·객관성, 의사결정의 정당성을 확보하려면 회의 내용을 문서화하는 것이 핵심(판례 취지). 작성 주체 문제는 공식 회의에서 안건 1로 의결하면 해결됨",
"agendaOrder": 1
},
{
"id": "a39",
"no": 39,
"cat": "입대의 운영·계약",
"title": "[안건 2] 액션플랜·우선순위 검토 및 합의",
"contacts": [],
"quick": "대시보드(액션리스트)·운영안 링크를 회의 전에 공유, 각 담당이 자기 항목의 우선순위·Target 날짜 검토",
"resolve": "정기회의 안건 2로 상정 → 우선순위(최우선 #32 침수 포함)·담당·Target 날짜 합의 → 회의록에 기록 → 이후 매월 진행 점검",
"owner": "회장 / 전 임원",
"proposer": "정수",
"priority": "높음",
"status": "미착수",
"letter": false,
"agenda": true,
"due": "12/2(수) 정기회의",
"note": "[11/19 의견] 함께 정리 중인 액션플랜과 우선순위의 검토·합의를 안건 2로 회장님께 요청",
"agendaOrder": 2
},
{
"id": "a40",
"no": 40,
"cat": "조경·외부공간",
"title": "삼익공영 부지 사용에 따른 입주민 동의서 작성",
"contacts": [
"조합",
"관리사무소"
],
"quick": "부지 사용 범위·목적(식재 #24, 배수 #31)과 조합 승인 내용 정리, 동의가 필요한 근거·대상(세대 동의 비율) 확인",
"resolve": "동의서 양식 작성(사용 목적·범위·비용·관리 책임) → 입대의 의결 → 세대별 동의 받기 → 결과 정리해 조합에 제출",
"owner": "총무이사",
"proposer": "입대의 위원",
"priority": "높음",
"status": "미착수",
"letter": false,
"agenda": false,
"due": "",
"note": "[11/19] 삼익공영 부지 사용에 입주민 동의서가 필요. #24 식재, #31 배수와 연계"
},
{
"id": "a41",
"no": 41,
"cat": "입대의 운영·계약",
"title": "[안건 4] 승강기 유지관리업체 경쟁입찰 선정 — 입찰조건·예정가격 의결 (무상 유지관리 12/31 종료, 긴급)",
"contacts": [
"관리사무소",
"승강기 제조사(현 무상 유지관리)",
"입찰 참가업체",
"공동주택관리정보시스템(K-apt)"
],
"quick": "승강기 현황(대수·제조사·속도·층수) 정리, 예가 견적서 검토, 다른 업체 견적 1~2곳 추가로 받아 비교. 무상기간 종료 전 제조사와 합동점검으로 하자 목록 확보(#16 안내표시·음성 하자 포함)",
"resolve": "입대의 의결(입찰방법·참가자격·계약조건·예정가격) → K-apt 전자입찰 공고 → 적격심사 또는 최저가 낙찰 → 계약 → 1/1 인수인계. 계약조건: 부품 포함 범위(POG/FM), 월 점검 횟수, 갇힘·고장 긴급출동 시간, 정기검사 대응, 계약기간·해지조건. 무상 유지관리 종료와 하자담보는 별개 → 하자는 계속 현산·제조사에 청구",
"owner": "기술이사 / 총무이사 / 감사",
"proposer": "관리사무소",
"priority": "높음",
"status": "진행중",
"letter": false,
"agenda": true,
"due": "12/31 무상기간 종료",
"note": "[11/19] 정기회의 안건 4로 등재. 12/31 이전 계약을 위해 이번 회의에서 입찰방법·참가자격·계약조건·예정가격 의결 필요\n[11/19 관리사무소] 무상 유지관리 12/31 종료로 경쟁입찰 선정 필요, 업체 산출 예가 견적서 검토 의견 요청. 「주택관리업자 및 사업자 선정지침」 전부개정이 2026년 진행 중이라 최신 고시 확인 필요",
"agendaOrder": 4
},
{
"id": "a42",
"no": 42,
"cat": "조경·외부공간",
"title": "조경시설 추가 조명 설치 요청",
"contacts": [
"조합",
"HDC현산",
"조경업체(조경 소장)"
],
"quick": "조합에 보여드린 참고 이미지와 설치 희망 위치(조경시설·산책로·수변시설 등)를 도면에 표시해 정리",
"resolve": "조합·현산 검토 회신 → 위치·수량·사양 확정(눈부심·세대 침실 방향 빛 영향 확인) → 설치 → 완료 확인. 조경 추가식재 도면(#35)·수변시설 설계(#26)와 함께 반영",
"owner": "커뮤니티이사 / 기술이사",
"proposer": "회장",
"priority": "보통",
"status": "회신대기",
"letter": false,
"agenda": false,
"due": "",
"note": "[11/19 회장·조합 임재동 팀장 면담] 조경시설 쪽 추가 조명을 이미지 사진을 보여드리며 요청함"
},
{
"id": "a43",
"no": 43,
"cat": "입대의 운영·계약",
"title": "[긴급회의 11/20] 조합 추가 예산 요청 항목 정리·의결",
"contacts": [
"조합"
],
"quick": "단톡방 투표로 11/20 긴급회의·12/2 정기회의 참석 여부 확인. 예산 요청 후보별 견적 현황 정리: #12 게스트룸·시니어클럽 비품, #17 입구 스크린도어·#18 산책로 도어, #10 천국의 계단, #20·#35·#36 옹벽·추가식재, #26 수변시설 배수로·다목적 공간, #42 조경 추가 조명, #25 잔디밭 펜스",
"resolve": "긴급회의에서 조합에 요청할 항목·우선순위·금액 범위 의결 → 회의록 작성 → 조합에 예산 요청 공문(견적 첨부, 회신기한 명시) → 회신 결과를 각 항목에 반영. 기존 안건 1~4는 12/2 정기회의로",
"owner": "회장 / 재무이사",
"proposer": "회장",
"priority": "높음",
"status": "완료",
"letter": true,
"agenda": false,
"due": "11/20 긴급회의",
"note": "[11/27] 11/20 긴급회의 진행 완료 처리\n[11/19 회장] 조합 면담 사안 외 추가 예산이 필요한 부분을 11/20 긴급회의로 따로 논의. 기존 안건은 12/2 정기회의. 긴급회의 소집 통지 기간·의결 정족수는 관리규약 기준 확인 필요",
"meeting": "임시"
},
{
"id": "i1795817591893",
"no": 44,
"cat": "조경·외부공간",
"title": "[안건 6] 출입구 옹벽 뿜칠 시공 여부 결정",
"contacts": [
"HDC현산",
"조합",
"관리사무소"
],
"quick": "① 현재 옹벽 마감 상태 사진(오염·백화·균열 여부) ② 뿜칠을 누가·왜 제안했는지(미관 개선 / 하자 보수 / 원래 설계 포함 여부) ③ 뿜칠 색상·재질 시안과 견적, 비용 부담 주체 ④ 찬반 의견 정리",
"resolve": "안건 상정 → 찬반 근거 비교(미관·내구성·유지관리·비용) → 의결 → 결정 내용을 조합·현산에 통보. 균열·백화 등 하자가 원인이면 뿜칠로 덮기 전에 현산 하자보수부터 요구(하자 은폐 방지). 옹벽 라인 차폐 식재·하향 조명 계획과 함께 검토",
"owner": "회장",
"proposer": "총무이사",
"priority": "높음",
"status": "진행중",
"letter": false,
"agenda": true,
"due": "Wed Dec 02 2026 00:00:00 GMT+0900 (한국 표준시)",
"note": "[11/28] 출입구 옹벽 뿜칠 여부를 두고 의견이 갈려 정기회의 안건으로 등재",
"agendaOrder": 6
}
];

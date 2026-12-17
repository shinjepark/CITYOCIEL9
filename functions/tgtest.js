// GET /tgtest           → 설정 상태만 확인 (발송 안 함, 안전)
// GET /tgtest?send=1    → 두 방에 실제 테스트 발송까지
//
// 진단이 끝나면 이 파일을 삭제하고 재배포하세요.

const KEY = "ciel9"; // ← 접속 키 (주소에 ?key=ciel9)

const esc = (s) => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const parseIds = (raw) => {
  const seen = new Set(), out = [];
  for (const part of String(raw || "").split(/[,\s]+/)) {
    const t = part.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t); out.push(t);
  }
  return out;
};

const mask = (v) => {
  const s = String(v == null ? "" : v);
  if (!s) return "(없음)";
  return s.length <= 10 ? s : s.slice(0, 6) + "…" + s.slice(-4);
};

async function tg(token, method, payload) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
    const body = await res.json().catch(() => ({}));
    return { http: res.status, ok: body.ok === true,
      error_code: body.error_code || null, description: body.description || null,
      result: body.result || null };
  } catch (e) {
    return { http: 0, ok: false, error_code: "NETWORK", description: String(e), result: null };
  }
}

const HINT = {
  400: "chat_id 값이 틀렸거나 봇이 그 방에 없습니다. (chat not found)",
  401: "봇 토큰이 잘못됐거나 폐기되었습니다. TG_BOT_TOKEN 재확인",
  403: "봇이 차단되었거나 발언 권한이 없습니다.",
  429: "요청 과다. 잠시 후 재시도",
  NETWORK: "네트워크 오류",
};

export async function onRequestGet(context) {
  // 어떤 예외가 나도 Cloudflare 1101 대신 원인을 화면에 보여줍니다.
  try {
    return await handle(context);
  } catch (e) {
    return new Response(html(
      '<h1>진단 페이지 내부 오류</h1>' +
      '<div class="box bad"><b>아래 내용을 그대로 알려주세요.</b><pre style="white-space:pre-wrap;font-size:12px">' +
      esc((e && e.stack) || e) + '</pre></div>' +
      '<p><a class="btn" href="?key=' + KEY + '">← 다시 시도</a></p>'
    ), { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }
}

async function handle(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const key = url.searchParams.get("key") || "";
  const doSend = url.searchParams.get("send") === "1";

  if (key !== KEY) {
    return new Response(html(`<h1>🔒 접속 키가 필요합니다</h1>
      <p>주소 끝에 <code>?key=${KEY}</code> 를 붙여서 다시 열어주세요.</p>
      <p class="dim">예: <code>${esc(url.origin)}/tgtest?key=${KEY}</code></p>`), {
      status: 200, headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  // ?chat=<id>  특정 chat_id 하나만 검증 (3개 봇 모두 조회)
  if (url.searchParams.get("chat")) {
    const mainTk = env.TG_BOT_TOKEN_MAIN || env.TG_BOT_TOKEN || "";
    const cityTk = env.TG_BOT_TOKEN_CITY || "";
    const dgTk   = env.TG_BOT_TOKEN_DAEGWANG || env.TG_BOT_TOKEN_2 || "";
    const target = (url.searchParams.get("chat") || "").trim();
    if (!mainTk && !cityTk && !dgTk) return new Response(html('<h1>봇 토큰이 없습니다</h1>'), { headers: { "Content-Type": "text/html; charset=utf-8" } });

    const mainId = String(env.TG_CHAT_ID || "").trim();
    const cityList = parseIds(env.TG_CHAT_ID_CITY || env.TG_CHAT_ID_2).filter((id) => id !== mainId);
    const dgList = parseIds(env.TG_CHAT_ID_DAEGWANG || env.TG_CHAT_ID_3).filter((id) => id !== mainId && !cityList.includes(id));

    const checkWith = async (botLabel, tk) => {
      if (!tk) return "";
      const meBot = await tg(tk, "getMe");
      const c = await tg(tk, "getChat", { chat_id: target });
      const mi = c.ok && meBot.ok ? await tg(tk, "getChatMember", { chat_id: target, user_id: meBot.result.id }) : null;
      if (!c.ok) {
        return `<div class="box bad"><b>❌ [${esc(botLabel)}] 조회 실패</b><br>${esc(c.error_code)} ${esc(c.description || "")}</div>`;
      }
      return '<div class="box ok"><b>✅ [' + esc(botLabel) + '] 방 존재 및 봇 접근 가능</b>'
        + '<div style="margin-top:10px;font-size:15px">'
        + '<div>이름: <b>' + esc(c.result.title || c.result.first_name || "(개인)") + '</b></div>'
        + '<div>chat_id: <code>' + esc(String(c.result.id)) + '</code></div>'
        + '<div>유형: <b>' + esc(c.result.type) + '</b></div>'
        + (mi && mi.ok ? '<div>봇 상태: <b>' + esc(mi.result.status) + '</b></div>' : "")
        + '</div></div>';
    };

    const cityIdx = cityList.indexOf(target);
    const dgIdx = dgList.indexOf(target);
    const regPlace = mainId === target
      ? "TG_CHAT_ID (메인방)"
      : cityIdx > -1
        ? `시티방 ${cityIdx + 1}번방 (TG_CHAT_ID_CITY)`
        : dgIdx > -1
          ? `대광방 ${dgIdx + 1}번방 (TG_CHAT_ID_DAEGWANG)`
          : "미등록 ⚠️";

    const uniqueBots = [];
    const seenTk = new Set();
    for (const [label, tk] of [["메인 봇", mainTk], ["시티 봇", cityTk], ["로제비앙 봇", dgTk]]) {
      if (tk && !seenTk.has(tk)) { seenTk.add(tk); uniqueBots.push([label, tk]); }
    }
    let boxes = "";
    for (const [label, tk] of uniqueBots) boxes += await checkWith(label, tk);

    return new Response(html('<h1>chat_id 단독 검증</h1><p class="dim">검증한 값: <code>' + esc(target) + '</code> · 설정 위치: <b>' + esc(regPlace) + '</b></p>'
      + boxes
      + '<p><a class="btn" href="?key=' + KEY + '">← 진단 페이지로</a></p>'),
      { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }

  if (url.searchParams.get("chats") === "1") {
    const mainTk = env.TG_BOT_TOKEN_MAIN || env.TG_BOT_TOKEN || "";
    const cityTk = env.TG_BOT_TOKEN_CITY || "";
    const dgTk   = env.TG_BOT_TOKEN_DAEGWANG || env.TG_BOT_TOKEN_2 || "";
    if (!mainTk && !cityTk && !dgTk) return new Response(html(`<h1>토큰이 없습니다</h1>`), { headers: { "Content-Type": "text/html; charset=utf-8" } });

    const cityRaw = String(env.TG_CHAT_ID_CITY || env.TG_CHAT_ID_2 || "");
    const dgRaw   = String(env.TG_CHAT_ID_DAEGWANG || env.TG_CHAT_ID_3 || "");
    const mainRaw = String(env.TG_CHAT_ID || "");

    const fetchChatsSection = async (title, tk) => {
      if (!tk) return "";
      const g = await tg(tk, "getUpdates", { limit: 100, timeout: 0 });
      if (!g.ok) {
        return `<div class="box bad"><b>${esc(title)} 방 목록 조회 실패</b><br>${esc(g.error_code)} ${esc(g.description || "")}</div>`;
      }
      const map = new Map();
      for (const u of (g.result || [])) {
        const ch = (u.message && u.message.chat) || (u.my_chat_member && u.my_chat_member.chat) ||
                   (u.channel_post && u.channel_post.chat) || (u.edited_message && u.edited_message.chat);
        if (!ch) continue;
        map.set(String(ch.id), {
          id: String(ch.id), title: ch.title || `${ch.first_name || ""} ${ch.last_name || ""}`.trim() || "(개인)",
          type: ch.type,
        });
      }
      const list = [...map.values()];
      const rowsHtml = list.map((c) => {
        const loc = mainRaw.includes(c.id) ? "메인방" : cityRaw.includes(c.id) ? "시티방" : dgRaw.includes(c.id) ? "대광방" : "미등록";
        return `<tr><td><code>${esc(c.id)}</code></td><td>${esc(c.title)}</td><td>${esc(c.type)}</td><td>${esc(loc)}</td></tr>`;
      }).join("");
      return `<h2>${esc(title)}</h2>` + (list.length
        ? `<table><thead><tr><th>chat_id</th><th>이름</th><th>유형</th><th>등록 위치</th></tr></thead><tbody>${rowsHtml}</tbody></table>`
        : `<div class="box bad">최근 받은 메시지가 없습니다. 각 방에 <code>/start</code> 또는 아무 메시지나 보낸 뒤 새로고침하세요.</div>`);
    };

    const uniqueBots = [];
    const seenTk = new Set();
    for (const [label, tk] of [
      ["메인 봇 (TG_BOT_TOKEN)", mainTk],
      ["시티 봇 (TG_BOT_TOKEN_CITY)", cityTk],
      ["로제비앙 봇 (TG_BOT_TOKEN_DAEGWANG)", dgTk],
    ]) {
      if (tk && !seenTk.has(tk)) { seenTk.add(tk); uniqueBots.push([label, tk]); }
    }
    let sections = "";
    for (const [label, tk] of uniqueBots) sections += await fetchChatsSection(label, tk);

    return new Response(html(`<h1>최근 대화한 방 목록</h1>
      <p class="dim">봇이 <b>최근 24시간 안에 메시지를 받은</b> 방만 나옵니다.
      발송만 하는 방은 <code>?key=${KEY}&amp;chat=&lt;chat_id&gt;</code> 로 확인하세요.</p>
      ${sections}
      <p><a class="btn" href="?key=${KEY}">← 진단 페이지로</a></p>`),
      { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }

  const mainToken = env.TG_BOT_TOKEN_MAIN || env.TG_BOT_TOKEN || "";
  const cityToken = env.TG_BOT_TOKEN_CITY || "";
  const dgToken   = env.TG_BOT_TOKEN_DAEGWANG || env.TG_BOT_TOKEN_2 || "";
  const room1     = String(env.TG_CHAT_ID || "").trim();
  const cityRooms = parseIds(env.TG_CHAT_ID_CITY || env.TG_CHAT_ID_2).filter((id) => id !== room1);
  const dgRooms   = parseIds(env.TG_CHAT_ID_DAEGWANG || env.TG_CHAT_ID_3).filter((id) => id !== room1 && !cityRooms.includes(id));

  const rows = [];
  const issues = [];
  const add = (label, status, detail) => rows.push({ label, status, detail });

  // ── 1. 환경변수
  add("TG_BOT_TOKEN (메인방 봇)", mainToken ? "ok" : "bad",
    mainToken ? `${mask(mainToken)} (길이 ${mainToken.length})` : "값이 비어 있습니다");
  add("TG_BOT_TOKEN_CITY (시티방 봇)", cityToken ? "ok" : "warn",
    cityToken ? `${mask(cityToken)} (길이 ${cityToken.length})` : "미설정 — 메인방 봇으로 폴백됩니다 (분리 운영 시 별도 토큰 입력)");
  add("TG_BOT_TOKEN_DAEGWANG (대광방 봇)", dgToken ? "ok" : "warn",
    dgToken ? `${mask(dgToken)} (길이 ${dgToken.length})` : "미설정 — 메인방 봇으로 폴백됩니다 (발신자명 분리를 위해 별도 토큰 권장)");
  add("TG_CHAT_ID (메인방)", room1 ? "ok" : "bad", room1 || "값이 비어 있습니다");
  add("TG_CHAT_ID_CITY (시티방 1~4)", cityRooms.length ? "ok" : "bad",
    cityRooms.length
      ? `${cityRooms.length}개 방 &nbsp;→&nbsp; ` + cityRooms.map((id, i) => `<code>${i + 1}:${esc(id)}</code>`).join(" ")
      : "★ 값이 비어 있습니다 — 시티방 알림이 발송되지 않습니다");
  add("TG_CHAT_ID_DAEGWANG (대광방 1~3)", dgRooms.length ? "ok" : "warn",
    dgRooms.length
      ? `${dgRooms.length}개 방 &nbsp;→&nbsp; ` + dgRooms.map((id, i) => `<code>${i + 1}:${esc(id)}</code>`).join(" ")
      : "값이 비어 있습니다 — 대광방 알림을 쓰려면 쉼표로 3개 방 ID를 입력하세요");

  if (cityRooms.length) {
    add("시티방 배분 규칙", "ok",
      "6 : 6 : 4 : 3 (±5~15% 오차) · 1·3번방(12/23 10:30~ LMS), 2번방(12/26 10:30~ LMS), 4번방(메타 고정)");
  }
  if (dgRooms.length) {
    add("대광방 배분 규칙", "ok",
      "5 : 3 : 3 (±5~15% 오차) · 1번방(네이버:카카오 4:6), 2·3번방(메타 고정) · 제목: 🔔 로제비앙 송도 신규 문의");
  }

  if (!mainToken) issues.push("TG_BOT_TOKEN 이 비어 있습니다.");
  if (!cityRooms.length) issues.push("TG_CHAT_ID_CITY (시티방) 가 비어 있습니다.");
  if (!dgToken && dgRooms.length) issues.push("TG_BOT_TOKEN_DAEGWANG 이 없으면 대광방에도 메인 봇 이름으로 발송됩니다.");
  if (!env.DB) issues.push("D1 바인딩(DB)이 없습니다.");
  if (!env.ADMIN_PASSWORD) issues.push("ADMIN_PASSWORD 가 없습니다.");

  // ── 2. 토큰 확인
  const checkBot = async (label, tk) => {
    if (!tk) return null;
    const r = await tg(tk, "getMe");
    if (r.ok) {
      add(label, "ok", `@${r.result.username || "-"} (표시명: <b>${esc(r.result.first_name || "")}</b>, id ${r.result.id})`);
      return r.result;
    }
    add(label, "bad", `${r.error_code} ${r.description || ""} — ${HINT[r.error_code] || ""}`);
    issues.push(`${label} 토큰 오류 (${r.error_code})`);
    return null;
  };

  const meMain = await checkBot("메인 봇 유효성", mainToken);
  const effectiveCityToken = cityToken || mainToken;
  const meCity = cityToken ? await checkBot("시티 봇 유효성", cityToken) : meMain;
  const effectiveDgToken = dgToken || mainToken;
  const meDg = dgToken ? await checkBot("로제비앙 봇 유효성", dgToken) : meMain;

  // ── 3. 방 정보 + 봇 권한
  const allRooms = [
    ["메인방", room1, mainToken, meMain],
    ...cityRooms.map((id, i) => [`시티 ${i + 1}번방`, id, effectiveCityToken, meCity]),
    ...dgRooms.map((id, i) => [`대광 ${i + 1}번방`, id, effectiveDgToken, meDg]),
  ];

  for (const [label, chatId, tk, meObj] of allRooms) {
    if (!chatId || !tk || !meObj) { add(`${label} 확인`, "warn", "설정 안 됨 또는 토큰 오류 → 건너뜀"); continue; }
    const c = await tg(tk, "getChat", { chat_id: chatId });
    if (!c.ok) {
      add(`${label} 확인`, "bad", `${chatId} → ${c.error_code} ${c.description || ""} — ${HINT[c.error_code] || ""}`);
      issues.push(`${label}(${chatId}) 조회 실패: ${c.error_code} ${c.description || ""}`);
      continue;
    }
    const m = await tg(tk, "getChatMember", { chat_id: chatId, user_id: meObj.id });
    const st = m.ok ? m.result.status : "알수없음";
    const canSpeak = st === "administrator" || st === "member" || st === "creator";
    add(`${label} 확인`, canSpeak ? "ok" : "bad",
      `${chatId} · ${esc(c.result.title || c.result.first_name || "(개인)")} · ${esc(c.result.type)} · 봇 상태: <b>${esc(st)}</b>`);
    if (!canSpeak) issues.push(`${label}에서 봇 상태가 "${st}" 입니다. 봇을 다시 초대하거나 차단을 해제하세요.`);
  }

  // ── 4. 실제 발송 (선택)
  if (doSend) {
    const nowStr = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19) + " (KST)";
    for (const [label, chatId, tk, meObj] of allRooms) {
      if (!chatId || !tk || !meObj) continue;
      const text = `🧪 [${label}] 알림 연결 테스트입니다. (무시하세요)\n${nowStr}`;
      const s = await tg(tk, "sendMessage", { chat_id: chatId, text, disable_web_page_preview: true });
      if (s.ok) add(`${label} 실제 발송`, "ok", `성공 (message_id ${s.result.message_id})`);
      else {
        add(`${label} 실제 발송`, "bad", `${s.error_code} ${s.description || ""} — ${HINT[s.error_code] || ""}`);
        issues.push(`${label} 발송 실패: ${s.error_code} ${s.description || ""}`);
      }
    }
  }

  return new Response(html(render(rows, issues, doSend, url)), {
    status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function render(rows, issues, doSend, url) {
  const icon = { ok: "✅", bad: "❌", warn: "⚠️" };
  const tr = rows.map(r => `<tr><td>${esc(r.label)}</td><td>${icon[r.status] || ""}</td><td>${r.detail}</td></tr>`).join("");
  const issueHtml = issues.length
    ? `<div class="box bad"><b>진단 결과 — 문제 ${issues.length}건</b><ol>${issues.map(i => `<li>${i}</li>`).join("")}</ol></div>`
    : `<div class="box ok"><b>이상 없음</b><br>모든 설정이 정상입니다.</div>`;
  const sendBtn = doSend
    ? ""
    : `<p><a class="btn" href="?key=${KEY}&send=1">모든 방에 실제 테스트 발송하기</a>
       <span class="dim">(각 방에 테스트 메시지 1건이 도착합니다)</span></p>`;
  return `
    <h1>텔레그램 알림 진단</h1>
    <p class="dim">진단시각 ${new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19)} (KST)</p>
    ${issueHtml}
    <table><thead><tr><th>항목</th><th></th><th>결과</th></tr></thead><tbody>${tr}</tbody></table>
    ${sendBtn}
    <p><a class="btn" style="background:#333" href="?key=${KEY}&chats=1">최근 대화한 방 목록 보기 (chat_id 복사용)</a></p>
    <p class="dim">진단이 끝나면 <code>functions/tgtest.js</code> 를 삭제하고 재배포하세요.</p>`;
}

function html(body) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>텔레그램 알림 진단</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif;
max-width:900px;margin:0 auto;padding:24px;line-height:1.65;color:#111;background:#fafafa}
h1{font-size:22px;margin:0 0 6px}
.dim{color:#777;font-size:13px}
table{width:100%;border-collapse:collapse;background:#fff;margin:16px 0;font-size:14px}
th,td{border:1px solid #e3e3e3;padding:10px 12px;text-align:left;vertical-align:top}
th{background:#f0f0f0;font-weight:600}
td:nth-child(2){width:40px;text-align:center;font-size:16px}
code{background:#eee;padding:2px 6px;border-radius:4px;font-size:13px}
.box{padding:14px 18px;border-radius:10px;margin:16px 0;font-size:14px}
.box.ok{background:#eaf7ee;border:1px solid #b7e0c3}
.box.bad{background:#fdecec;border:1px solid #f0b8b8}
.box ol{margin:8px 0 0;padding-left:20px}
.box li{margin:4px 0}
.btn{display:inline-block;background:#0a1e46;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-size:14px}
</style></head><body>${body}</body></html>`;
}

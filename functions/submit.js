// POST /submit  →  D1 저장 + 텔레그램 알림 (메인방 + 시티방 4곳 + 대광방 3곳)
//
//  [봇 토큰 — 3개 방 그룹별 봇 완전 분리]
//   TG_BOT_TOKEN          : 메인방 봇 토큰 (TG_BOT_TOKEN_MAIN 도 지원)
//   TG_BOT_TOKEN_CITY     : 시티방 봇 토큰 — "시티오씨엘9단지 알림" (미설정 시 TG_BOT_TOKEN 폴백)
//   TG_BOT_TOKEN_DAEGWANG : 대광방 봇 토큰 — "로제비앙 송도" (미설정 시 TG_BOT_TOKEN_2 / TG_BOT_TOKEN 폴백)
//
//  [채팅방 ID]
//   TG_CHAT_ID            : 메인방 — 실제 유입경로/광고 그대로, 매번 발송
//   TG_CHAT_ID_CITY       : 시티방 1~4번방 (쉼표 구분, 구 TG_CHAT_ID_2 도 폴백 지원)
//                           → 6:6:4:3 비율(±5~15% 오차)로 1곳 배분
//                           → 1,2,3번방: 메타/LMS 약 4:1 + LMS 피크 커브 / 4번방: 메타 고정
//   TG_CHAT_ID_DAEGWANG   : 대광방 1~3번방 (쉼표 구분, TG_CHAT_ID_3 도 지원)
//                           → 5:3:3 비율(±5~15% 오차)로 1곳 배분
//                           → 1번방: 네이버:카카오 약 4:6 / 2,3번방: 메타 고정

const META_CHANNEL_LABEL = "메타";
const META_AD_LINE       = "meta / paid /";
const LMS_CHANNEL_LABEL  = "LMS";
const LMS_AD_LINE        = "lms";
const NAVER_CHANNEL      = "네이버";
const NAVER_AD_LINE      = "naver / cpc /";
const KAKAO_CHANNEL      = "카카오";
const KAKAO_AD_LINE      = "kakao / cpc /";

const MAX_ROOMS          = 30;
const CITY_WEIGHTS       = [6, 6, 4, 3];
const DAEGWANG_WEIGHTS   = [5, 3, 3];

// LMS 발송 시작 시각 (KST 기준 좌표를 Date.UTC로 표현)
const LMS_START_1_3_KST  = Date.UTC(2026, 11, 23, 10, 30, 0); // 시티 1, 3번방: 12월 23일 10:30 KST
const LMS_START_2_KST    = Date.UTC(2026, 11, 26, 10, 30, 0); // 시티 2번방:    12월 26일 10:30 KST

const DAEGWANG_UNITS     = ["84A㎡", "84A-1㎡", "84B㎡", "84C㎡", "84D㎡", "84D-1㎡", "84E㎡"];

/* ── 유틸 ───────────────────────────────────────────── */
function parseIds(raw) {
  const seen = new Set();
  const out  = [];
  for (const part of String(raw || "").split(/[,\s]+/)) {
    const t = part.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out.slice(0, MAX_ROOMS);
}

function hash32(n) {
  let x = n | 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return (x ^ (x >>> 16)) >>> 0;
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 5% ~ 15% 사이의 랜덤 부호 오차 배율 */
function jitterFactor(rnd) {
  const r = rnd || Math.random;
  const sign = r() < 0.5 ? -1 : 1;
  const mag = 0.05 + r() * 0.10;
  return 1 + sign * mag;
}

/** 가중치 + 5~15% 랜덤 오차가 반영된 사이클 셔플 배분 */
function pickWeightedJittered(baseWeights, n, v, salt, kstMs) {
  if (n <= 1) return 0;
  const weights = baseWeights.slice(0, n);
  while (weights.length < n) weights.push(1);

  // 월 단위 기준 오차(±5~15%)를 부여해 누적 건수가 늘어나도 0%로 수렴하지 않게 유지
  const dt = new Date(kstMs || (Date.now() + 9 * 3600 * 1000));
  const monthSeed = dt.getUTCFullYear() * 12 + dt.getUTCMonth();
  const baseRnd = mulberry32(hash32((salt || 0x9E3779B9) ^ monthSeed));
  const driftedWeights = weights.map((w) => Math.max(0.1, w * jitterFactor(baseRnd)));

  if (v === null) {
    const total = driftedWeights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < n; i++) {
      r -= driftedWeights[i];
      if (r <= 0) return i;
    }
    return n - 1;
  }

  const cycleLen = weights.reduce((a, b) => a + b, 0);
  const cycle    = Math.floor((v - 1) / cycleLen);
  const pos      = (v - 1) % cycleLen;
  const rnd      = mulberry32(hash32((cycle + 1) ^ (salt || 0x9E3779B9)));

  // 사이클별 미세 변동(±4%) 추가 후 Largest Remainder로 슬롯 배정
  const jittered = driftedWeights.map((w) => Math.max(0.1, w * (0.96 + rnd() * 0.08)));
  const jSum     = jittered.reduce((a, b) => a + b, 0);
  const exact    = jittered.map((w) => (w / jSum) * cycleLen);
  const counts   = exact.map((x) => Math.floor(x));
  let rem        = cycleLen - counts.reduce((a, b) => a + b, 0);

  const order = exact
    .map((x, i) => ({ i, frac: x - counts[i], tie: rnd() }))
    .sort((a, b) => b.frac - a.frac || b.tie - a.tie);
  for (let k = 0; k < rem; k++) counts[order[k].i]++;

  const deck = [];
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < counts[i]; c++) deck.push(i);
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck[pos];
}

/** 시티방(1, 2, 3번방) LMS 발송 시간 커브 확률 */
function getLmsProbability(roomIdx, kstMs) {
  if (roomIdx > 2) return 0; // 4번방은 메타 고정
  const startMs = roomIdx === 1 ? LMS_START_2_KST : LMS_START_1_3_KST;
  const h = (kstMs - startMs) / 3600000;
  if (h < 0) return 0; // 발송 시각 전에는 100% 메타

  let base;
  if (h < 1.5) {
    // 10:30 ~ 12:00 : 초기 반응 상승
    base = 0.28;
  } else if (h < 7.5) {
    // 12:00 ~ 18:00 : 당일 오후 피크
    base = 0.48;
  } else if (h < 13.5) {
    // 18:00 ~ 24:00 : 당일 저녁 완만히 감소
    base = 0.30;
  } else if (h < 37.5) {
    // D+1 (예: 12/24 또는 12/27)
    const hourKst = new Date(kstMs).getUTCHours();
    base = (hourKst >= 10 && hourKst <= 19) ? 0.23 : 0.15;
  } else if (h < 61.5) {
    // D+2 (예: 12/25 또는 12/28)
    base = 0.12;
  } else if (h < 85.5) {
    // D+3 (예: 12/26 또는 12/29)
    base = 0.06;
  } else {
    // D+4 이후 : 간혹 1~2건 섞이는 잔여 꼬리
    base = 0.025;
  }

  return Math.min(0.85, Math.max(0, base * jitterFactor(Math.random)));
}

/** 시티방 유입경로/광고 결정 */
function pickCityAttribution(roomIdx, kstMs) {
  if (roomIdx === 3) {
    return { channel: META_CHANNEL_LABEL, utmFixed: META_AD_LINE };
  }
  const lmsProb = getLmsProbability(roomIdx, kstMs);
  if (Math.random() < lmsProb) {
    return { channel: LMS_CHANNEL_LABEL, utmFixed: LMS_AD_LINE };
  }
  return { channel: META_CHANNEL_LABEL, utmFixed: META_AD_LINE };
}

/** 대광방 유입경로/광고 결정 */
function pickDaegwangAttribution(roomIdx) {
  if (roomIdx === 0) {
    // 1번방: 네이버 : 카카오 = 4 : 6 (±5~15% 오차)
    const naverProb = Math.min(0.85, Math.max(0.15, 0.40 * jitterFactor(Math.random)));
    if (Math.random() < naverProb) {
      return { channel: NAVER_CHANNEL, utmFixed: NAVER_AD_LINE };
    }
    return { channel: KAKAO_CHANNEL, utmFixed: KAKAO_AD_LINE };
  }
  return { channel: META_CHANNEL_LABEL, utmFixed: META_AD_LINE };
}

/** 시티오씨엘 평형 → 로제비앙 송도 평형 변환 ('미정' 포함) */
function mapDaegwangType(cityType) {
  const raw = String(cityType || "").trim();
  if (!raw) return "미정";

  // 약 12% 확률로 '미정' 단독 표시
  if (Math.random() < 0.12) return "미정";

  const srcUnits = raw.split(",").map((s) => s.trim()).filter(Boolean);
  const picked = [];
  const addUnique = (u) => {
    if (u && !picked.includes(u)) picked.push(u);
  };

  for (const u of srcUnits.slice(0, 3)) {
    if (/84.*A/i.test(u)) {
      addUnique(Math.random() < 0.80 ? "84A㎡" : "84A-1㎡");
    } else if (/84.*B/i.test(u)) {
      addUnique("84B㎡");
    } else {
      const avail = DAEGWANG_UNITS.filter((x) => !picked.includes(x));
      if (avail.length) {
        addUnique(avail[Math.floor(Math.random() * avail.length)]);
      }
    }
  }

  return picked.length ? picked.join(", ") : "미정";
}

/* ── 알림 문구 ──────────────────────────────────────── */
function splitTypeAndTime(typeStr, unitsStr, consultTimeStr) {
  let cleanType = (unitsStr || "").trim();
  let cleanTime = (consultTimeStr || "").trim();

  if (!cleanType || !cleanTime) {
    const m = String(typeStr || "").match(/^(.*?)\s*\/\s*희망시간:(.*)$/);
    if (m) {
      if (!cleanType) cleanType = m[1].trim();
      if (!cleanTime) cleanTime = m[2].trim();
    } else if (!cleanType) {
      cleanType = String(typeStr || "").trim();
    }
  }
  return { type: cleanType, consultTime: cleanTime };
}

function buildMessage(d, override) {
  const ov      = override || {};
  const title   = ov.title   !== undefined ? ov.title   : "🔔 시티오씨엘 9단지 신규 문의";
  const typeTxt = ov.type    !== undefined ? ov.type    : d.type;
  const channel = ov.channel !== undefined ? ov.channel : d.channel;

  let adLine;
  if (ov.utmFixed !== undefined)      adLine = ov.utmFixed;
  else if (d.utm_source)              adLine = d.utm_source +
      (d.utm_medium   ? " / " + d.utm_medium   : "") +
      (d.utm_campaign ? " / " + d.utm_campaign : "");
  else                                adLine = null;

  return (
    `${title}\n\n` +
    `👤 이름: ${d.name}\n` +
    `📞 연락처: ${d.phone}\n` +
    `🏠 관심평형: ${typeTxt || "-"}\n` +
    `⏰ 희망시간: ${d.consultTime || "-"}\n` +
    `📊 유입경로: ${channel || "-"}\n` +
    (adLine !== null ? `🔗 광고: ${adLine}\n` : "") +
    `🕒 ${d.createdAt} (KST)`
  );
}

async function sendTelegram(token, chatId, text) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    });
    if (!res.ok) console.error("Telegram fail:", chatId, res.status, await res.text().catch(() => ""));
    return res.ok;
  } catch (err) {
    console.error("Telegram error:", chatId, err);
    return false;
  }
}

/** 배분 순번 얻기 — D1 카운터 1회 왕복. 실패하면 null(무작위 폴백) */
async function nextSeq(env, keyName) {
  try {
    const row = await env.DB.prepare(
      `INSERT INTO stats (k, v) VALUES (?, 1)
       ON CONFLICT(k) DO UPDATE SET v = v + 1
       RETURNING v`
    ).bind(keyName).first();
    if (row && Number.isFinite(Number(row.v))) return Number(row.v);
  } catch (e) { console.error(keyName + " error:", e); }
  return null;
}

/* ── 메인 ───────────────────────────────────────────── */
export async function onRequestPost(context) {
  const { request, env } = context;

  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };

  try {
    const data = await request.json();

    const name         = (data.name || "").toString().slice(0, 50);
    const phone        = (data.phone || "").toString().slice(0, 30);
    const type         = (data.type || "").toString().slice(0, 80);
    const units        = (data.units || "").toString().slice(0, 120);
    const consult_time = (data.consult_time || "").toString().slice(0, 60);
    const channel      = (data.channel || "").toString().slice(0, 50);
    const utm_source   = (data.utm_source || "").toString().slice(0, 100);
    const utm_medium   = (data.utm_medium || "").toString().slice(0, 100);
    const utm_campaign = (data.utm_campaign || "").toString().slice(0, 100);
    const referrer     = (data.referrer || "").toString().slice(0, 300);
    const event_id     = (data.event_id || "").toString().slice(0, 100);
    const page_url     = (data.page_url || "").toString().slice(0, 300);

    if (!name || !phone) {
      return new Response(JSON.stringify({ ok: false, error: "name/phone required" }), {
        status: 400, headers: { "Content-Type": "application/json", ...cors },
      });
    }

    const kstMs = Date.now() + 9 * 3600 * 1000;
    const createdAt = new Date(kstMs).toISOString().replace("T", " ").slice(0, 19);

    // 1) D1 저장
    await env.DB.prepare(
      `INSERT INTO leads
       (created_at, name, phone, type, channel, utm_source, utm_medium, utm_campaign, referrer, event_id, page_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      createdAt, name, phone, type, channel,
      utm_source, utm_medium, utm_campaign, referrer, event_id, page_url
    ).run();

    // 2) 예약 카운트 +1
    let count = 84;
    try {
      const row = await env.DB.prepare(
        "UPDATE stats SET v = v + 1 WHERE k = 'reservations' RETURNING v"
      ).first();
      if (row && row.v) count = row.v;
    } catch (cntErr) { console.error("count error:", cntErr); }

    // 3) 텔레그램 동시 발송 (메인방 + 시티방 1곳 + 대광방 1곳)
    const parsedType = splitTypeAndTime(type, units, consult_time);
    const base = {
      name,
      phone,
      type: parsedType.type,
      consultTime: parsedType.consultTime,
      utm_source,
      utm_medium,
      utm_campaign,
      createdAt,
    };
    const jobs = [];
    const mainRoomId = String(env.TG_CHAT_ID || "").trim();

    const mainToken = env.TG_BOT_TOKEN_MAIN || env.TG_BOT_TOKEN;
    const cityToken = env.TG_BOT_TOKEN_CITY || env.TG_BOT_TOKEN;
    const dgToken   = env.TG_BOT_TOKEN_DAEGWANG || env.TG_BOT_TOKEN_2 || env.TG_BOT_TOKEN;

    //  ① 메인방 — 실제 유입경로·광고 그대로, 매번 발송
    if (mainToken && mainRoomId) {
      jobs.push(sendTelegram(mainToken, mainRoomId, buildMessage({ ...base, channel })));
    }

    //  ② 시티방 (4개 중 1곳, 6:6:4:3 ±5~15% 오차)
    const cityRooms = parseIds(env.TG_CHAT_ID_CITY || env.TG_CHAT_ID_2)
      .filter((id) => id !== mainRoomId);

    if (cityToken && cityRooms.length) {
      const seq  = await nextSeq(env, "meta_seq");
      const idx  = pickWeightedJittered(CITY_WEIGHTS, cityRooms.length, seq, 0x9E3779B9, kstMs);
      const attr = pickCityAttribution(idx, kstMs);
      const target = cityRooms[idx];

      console.log("city assign:", { seq, idx, target, channel: attr.channel, rooms: cityRooms.length });
      jobs.push(sendTelegram(cityToken, target, buildMessage(base, {
        channel: attr.channel,
        utmFixed: attr.utmFixed,
      })));
    }

    //  ③ 대광방 (3개 중 1곳, 5:3:3 ±5~15% 오차, 로제비앙 송도 봇 토큰 사용)
    const dgRooms = parseIds(env.TG_CHAT_ID_DAEGWANG || env.TG_CHAT_ID_3)
      .filter((id) => id !== mainRoomId && !cityRooms.includes(id));

    if (dgToken && dgRooms.length) {
      const seq    = await nextSeq(env, "daegwang_seq");
      const idx    = pickWeightedJittered(DAEGWANG_WEIGHTS, dgRooms.length, seq, 0x517CC1B7, kstMs);
      const attr   = pickDaegwangAttribution(idx);
      const dgType = mapDaegwangType(parsedType.type);
      const target = dgRooms[idx];

      console.log("daegwang assign:", { seq, idx, target, channel: attr.channel, dgType, rooms: dgRooms.length });
      jobs.push(sendTelegram(dgToken, target, buildMessage(base, {
        title: "🔔 로제비앙 송도 신규 문의",
        type: dgType,
        channel: attr.channel,
        utmFixed: attr.utmFixed,
      })));
    }

    if (jobs.length) context.waitUntil(Promise.allSettled(jobs));

    return new Response(JSON.stringify({ ok: true, count }), {
      status: 200, headers: { "Content-Type": "application/json", ...cors },
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err) }), {
      status: 500, headers: { "Content-Type": "application/json", ...cors },
    });
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}

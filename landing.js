(function () {
  'use strict';

  var $ = function (sel, ctx) {
    return (ctx || document).querySelector(sel);
  };
  var $$ = function (sel, ctx) {
    return [].slice.call((ctx || document).querySelectorAll(sel));
  };

  var reducedMotion = !!(
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  /* ============================================================
     1. 유입경로 수집 (getSource & MAP 100% 보존)
     ============================================================ */
  function getSource() {
    var q = new URLSearchParams(location.search);
    var ref = document.referrer || '';
    var host = '';
    try {
      host = ref ? new URL(ref).hostname.toLowerCase() : '';
    } catch (e) {}

    /* ① 광고·채널별 링크에 붙인 utm_source → 채널명 (가장 정확한 신호) */
    var MAP = {
      naver: '네이버',
      naversearch: '네이버',
      naverads: '네이버광고',
      naverblog: '네이버바로기',
      blog: '바로기',
      tistory: '바로기',
      brunch: '바로기',
      google: '구글',
      googleads: '구글광고',
      googledisplay: '구글광고',
      youtube: '유튜브',
      meta: '메타',
      facebook: '페이스북',
      fb: '페이스북',
      instagram: '인스타그램',
      ig: '인스타그램',
      daangn: '당근',
      karrot: '당근',
      kakao: '카카오톡',
      kakaoch: '카카오톡',
      band: '밴드',
      news: '뉴스기사',
      article: '뉴스기사',
      press: '뉴스기사',
      email: '이메일',
      sms: '문자',
      mms: '문자',
      navercafe: '네이버카페',
      cafe: '카페',
    };

    var usRaw = q.get('utm_source') || '';
    var usKey = usRaw.toLowerCase().replace(/[^a-z0-9]/g, '');
    var ch = q.get('ch') || '';
    if (!ch && usRaw) ch = MAP[usKey] || usRaw;

    /* ② 리퍼러(이전 페이지) 도메인으로 판별 */
    if (!ch && host) {
      if (/kko\.to$|kakao/.test(host)) ch = '카카오톡';
      else if (/instagram/.test(host)) ch = '인스타그램';
      else if (/facebook|fb\.|fbcdn/.test(host)) ch = '페이스북';
      else if (/daangn|karrot/.test(host)) ch = '당근';
      else if (/band\.us/.test(host)) ch = '밴드';
      else if (/blog\.naver|tistory|brunch/.test(host)) ch = '바로기';
      else if (/cafe\.naver/.test(host)) ch = '네이버카페';
      else if (/naver/.test(host)) ch = '네이버';
      else if (/google|youtube/.test(host)) ch = '구글';
      else if (/news|media|press|daily|times|ilbo/.test(host)) ch = '뉴스기사';
      else ch = host;
    }

    /* ③ 위 신호가 없으면 직접유입 */
    if (!ch) {
      ch = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
        ? '모바일 직접유입'
        : 'PC 직접유입';
    }

    return {
      channel: ch,
      utm_source: usRaw,
      utm_medium: q.get('utm_medium') || '',
      utm_campaign: q.get('utm_campaign') || '',
      referrer: ref,
    };
  }

  /* ============================================================
     2. 방문 집계 (POST /visit — 하루 1회 · 탭 세션 기준)
     ============================================================ */
  (function trackVisit() {
    try {
      var now = new Date();
      var day =
        now.getFullYear() +
        '-' +
        ('0' + (now.getMonth() + 1)).slice(-2) +
        '-' +
        ('0' + now.getDate()).slice(-2);
      var key = '__oc_visit_' + day;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');

      var vid = localStorage.getItem('__oc_vid');
      var isNew = 0;
      if (!vid) {
        vid = 'v_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
        try {
          localStorage.setItem('__oc_vid', vid);
        } catch (e) {}
        isNew = 1;
      }

      var s = getSource();
      fetch('/visit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: s.channel,
          utm_source: s.utm_source,
          utm_medium: s.utm_medium,
          utm_campaign: s.utm_campaign,
          referrer: s.referrer,
          page_url: location.href,
          vid: vid,
          is_new: isNew,
        }),
      }).catch(function () {});
    } catch (e) {}
  })();

  /* ============================================================
     3. 예약 카운트 (GET /count + .rb_cnt + localStorage + /submit bump)
     ============================================================ */
  var countCtrl = (function initResvCount() {
    var BASE = 84;
    var KEY = 'oc_resv_count';
    var cur = BASE;
    var els = $$('.rb_cnt');

    function store(v) {
      try {
        localStorage.setItem(KEY, String(v));
      } catch (e) {}
    }

    function paint(n, anim) {
      if (!n || n < BASE) n = BASE;
      cur = n;
      els.forEach(function (el) {
        if (el.textContent === String(n)) return;
        el.textContent = n;
        if (anim !== false) {
          el.classList.remove('bump');
          void el.offsetWidth;
          el.classList.add('bump');
        }
      });
    }

    var saved = 0;
    try {
      saved = parseInt(localStorage.getItem(KEY) || '0', 10) || 0;
    } catch (e) {}
    if (saved > BASE) paint(saved, false);

    try {
      fetch('/count')
        .then(function (r) {
          return r.json();
        })
        .then(function (d) {
          if (d && d.ok && d.count) {
            paint(d.count);
            store(d.count);
          }
        })
        .catch(function () {});
    } catch (e) {}

    function bump(n) {
      var v = n && n > BASE ? n : cur + 1;
      paint(v);
      store(v);
    }

    return { bump: bump };
  })();

  /* ============================================================
     4. 스크롤 진행률 (--scroll-progress) & 헤더 (.is-scrolled)
     ============================================================ */
  (function initScrollHeader() {
    var root = document.documentElement;
    var header = $('#siteHeader');
    var rafId = 0;

    function update() {
      rafId = 0;
      var scrollTop = window.scrollY || window.pageYOffset || 0;
      var maxScroll = Math.max(1, root.scrollHeight - window.innerHeight);
      var progress = Math.min(1, Math.max(0, scrollTop / maxScroll));
      root.style.setProperty('--scroll-progress', progress.toFixed(4));
      if (header) {
        header.classList.toggle('is-scrolled', scrollTop > 36);
      }
    }

    function onScroll() {
      if (!rafId) rafId = window.requestAnimationFrame(update);
    }

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
  })();

  /* ============================================================
     5. 모바일 드로어 (#btnMenu / #mobileMenu)
     ============================================================ */
  (function initMobileDrawer() {
    var btn = $('#btnMenu');
    var menu = $('#mobileMenu');
    if (!btn || !menu) return;

    function setOpen(open) {
      menu.classList.toggle('open', open);
      document.documentElement.classList.toggle('lock', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      menu.setAttribute('aria-hidden', open ? 'false' : 'true');
    }

    btn.addEventListener('click', function () {
      setOpen(!menu.classList.contains('open'));
    });

    $$('[data-close], a[href^="#"]', menu).forEach(function (el) {
      el.addEventListener('click', function () {
        setOpen(false);
      });
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && menu.classList.contains('open')) {
        setOpen(false);
      }
    });
  })();

  /* ============================================================
     6. 히어로 3-슬라이드 + 도트 + 지연 로딩 (.bg2ready .webp)
     ============================================================ */
  (function initHeroSlider() {
    var slider = $('.hero-slider') || $('.mainVisual');
    var slides = $$('.hero-slide');
    var dots = $$('.hero-dot[data-hero-dot]');
    var idxEl = $('#heroIdx');
    var cur = 0;
    var timer = 0;

    if (slides.length) {
      function show(nextIdx) {
        cur = (nextIdx + slides.length) % slides.length;
        slides.forEach(function (sl, i) {
          sl.classList.toggle('active', i === cur);
        });
        dots.forEach(function (dot, i) {
          var on = i === cur;
          dot.classList.toggle('is-active', on);
          dot.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        if (idxEl) {
          idxEl.textContent = ('0' + (cur + 1)).slice(-2);
        }
      }

      function startAuto() {
        if (reducedMotion || slides.length < 2) return;
        stopAuto();
        timer = window.setInterval(function () {
          show(cur + 1);
        }, 5500);
      }

      function stopAuto() {
        if (timer) {
          window.clearInterval(timer);
          timer = 0;
        }
      }

      dots.forEach(function (dot) {
        dot.addEventListener('click', function () {
          var target = parseInt(dot.getAttribute('data-hero-dot'), 10);
          if (!isNaN(target)) {
            show(target);
            startAuto();
          }
        });
      });

      show(0);
      startAuto();
    }

    if (slider) {
      var done = false;
      function preloadBg2() {
        if (done) return;
        done = true;
        var isMob = window.matchMedia('(max-width:1081px)').matches;
        var suffix = isMob ? '_m.webp' : '.webp';
        [
          'images/mainVisual_bg2_02' + suffix,
          'images/mainVisual_bg2_03' + suffix,
        ].forEach(function (url) {
          var img = new Image();
          img.src = url;
        });
        slider.classList.add('bg2ready');
      }

      if (document.readyState === 'complete') {
        window.setTimeout(preloadBg2, 500);
      } else {
        window.addEventListener('load', function () {
          window.setTimeout(preloadBg2, 500);
        });
      }
      window.setTimeout(preloadBg2, 2600);
    }
  })();

  /* ============================================================
     7. 공용 슬라이딩-필 탭 & 해시 별칭 라우팅
     ============================================================ */
  var tabControllers = {};

  function activateTab(group, tabId) {
    if (!group || !tabId) return;
    var buttons = $$(
      '[data-tab-group="' + group + '"] [data-tab]'
    );
    var locExtras =
      group === 'loc' ? $$('[data-loc-tab], [data-loc-sync]') : [];
    var panels = $$('[data-tab-panel^="' + group + ':"]');

    var activeIndex = 0;
    buttons.forEach(function (btn, i) {
      var match = btn.getAttribute('data-tab') === tabId;
      if (match) activeIndex = i;
      btn.classList.toggle('is-active', match);
      btn.setAttribute('aria-selected', match ? 'true' : 'false');
    });

    locExtras.forEach(function (el) {
      var val = el.hasAttribute('data-loc-sync')
        ? el.getAttribute('data-loc-sync')
        : el.getAttribute('data-loc-tab');
      var match = val === tabId;
      el.classList.toggle('is-active', match);
      if (el.hasAttribute('aria-selected')) {
        el.setAttribute('aria-selected', match ? 'true' : 'false');
      }
    });

    $$('[data-tab-group="' + group + '"]').forEach(function (wrap) {
      wrap.style.setProperty('--tab-idx', String(activeIndex));
    });

    panels.forEach(function (panel) {
      var match =
        panel.getAttribute('data-tab-panel') === group + ':' + tabId;
      panel.classList.toggle('is-active', match);
      if (match) {
        panel.removeAttribute('hidden');
      } else {
        panel.setAttribute('hidden', '');
      }
    });
  }

  (function initTabs() {
    var groups = $$('[data-tab-group]');
    groups.forEach(function (wrap) {
      var group = wrap.getAttribute('data-tab-group');
      if (!group) return;
      tabControllers[group] = true;

      var buttons = $$('[data-tab]', wrap);
      buttons.forEach(function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-tab');
          if (id) activateTab(group, id);
        });
      });

      var preActive =
        buttons.find(function (b) {
          return b.classList.contains('is-active');
        }) || buttons[0];
      if (preActive) {
        activateTab(group, preActive.getAttribute('data-tab'));
      }
    });

    /* 입지환경 하단 스트립/필러 동기화 */
    $$('[data-loc-tab], [data-loc-sync]').forEach(function (el) {
      el.addEventListener('click', function () {
        var id = el.hasAttribute('data-loc-sync')
          ? el.getAttribute('data-loc-sync')
          : el.getAttribute('data-loc-tab');
        if (id !== null) activateTab('loc', id);
      });
    });
  })();

  /* 별칭 해시 라우팅 (#p-danji-*, #p-type-*, #p-intro-*, #p-customer-customer) */
  var HASH_ALIASES = {
    '#p-intro-index': { target: '#overview' },
    '#p-intro-location': { target: '#location' },
    '#p-intro-premium': { target: '#premium' },
    '#p-intro-map': { target: '#directions' },
    '#p-customer-customer': { target: '#inquiry' },
    '#p-danji-danji_design': { target: '#danji', tabs: [['danji', 'danji_design']] },
    '#p-danji-danji_layout': { target: '#danji', tabs: [['danji', 'danji_layout']] },
    '#p-danji-dong_layout': { target: '#danji', tabs: [['danji', 'dong_layout']] },
    '#p-danji-landscape': { target: '#danji', tabs: [['danji', 'landscape']] },
    '#p-danji-community': { target: '#danji', tabs: [['danji', 'community']] },
    '#p-type-type_info': { target: '#floorplan', tabs: [['type-cat', 'plan']] },
    '#p-type-interior': { target: '#floorplan', tabs: [['type-cat', 'interior']] },
    '#p-type-system': { target: '#floorplan', tabs: [['type-cat', 'system']] },
  };

  function handleHashRoute(hash, smooth) {
    if (!hash) return false;
    var route = HASH_ALIASES[hash];
    var aliasEl = null;
    try {
      aliasEl = $(hash);
    } catch (e) {}

    if (!route && !aliasEl) return false;

    if (route && route.tabs) {
      route.tabs.forEach(function (pair) {
        activateTab(pair[0], pair[1]);
      });
    } else if (aliasEl) {
      var aGroup = aliasEl.getAttribute('data-alias-group');
      var aTab = aliasEl.getAttribute('data-alias-tab');
      if (aGroup && aTab) activateTab(aGroup, aTab);
    }

    var dest =
      (route && $(route.target)) ||
      (aliasEl && aliasEl.closest && aliasEl.closest('section')) ||
      aliasEl;
    if (dest) {
      dest.scrollIntoView({
        behavior: smooth && !reducedMotion ? 'smooth' : 'auto',
        block: 'start',
      });
    }
    return true;
  }

  document.addEventListener('click', function (e) {
    var link = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (!link) return;
    var href = link.getAttribute('href');
    if (href && HASH_ALIASES[href]) {
      e.preventDefault();
      if (history.replaceState) {
        history.replaceState(null, '', href);
      }
      handleHashRoute(href, true);
    }
  });

  window.addEventListener('hashchange', function () {
    handleHashRoute(window.location.hash, true);
  });

  if (window.location.hash && HASH_ALIASES[window.location.hash]) {
    window.setTimeout(function () {
      handleHashRoute(window.location.hash, false);
    }, 60);
  }

  /* ============================================================
     8. 방문예약 모달 (#resvModal) + 평형 프리필
     ============================================================ */
  var rmOv = $('#resvModal');

  function normUnit(val) {
    return String(val || '')
      .toLowerCase()
      .replace(/㎡/g, '')
      .replace(/\s+/g, '');
  }

  function openResvModal(unitPrefill) {
    if (!rmOv) return;
    var rmTerms = $('#rmTerms');
    var regTerms = $('#regTerms');
    if (rmTerms && regTerms && !rmTerms.innerHTML.trim()) {
      rmTerms.innerHTML = regTerms.innerHTML;
    }

    if (unitPrefill) {
      var wanted = normUnit(unitPrefill);
      var rmChips = $$('#rmChips .chip');
      var matched = rmChips.find(function (c) {
        return normUnit(c.getAttribute('data-v')) === wanted;
      });
      if (matched) {
        rmChips.forEach(function (c) {
          var on = c === matched;
          c.classList.toggle('on', on);
          c.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      }
    }

    rmOv.classList.add('open');
    rmOv.setAttribute('aria-hidden', 'false');
    document.documentElement.classList.add('lock');
  }

  function closeResvModal() {
    if (!rmOv) return;
    rmOv.classList.remove('open');
    rmOv.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('lock');
    var rmTime = $('#rm-time');
    var rmTimeCustom = $('#rm-time-custom');
    if (rmTime && rmTimeCustom) {
      if (rmTime.value !== '직접입력' || !rmTimeCustom.value.trim()) {
        if (rmTime.value === '직접입력') rmTime.value = '';
        rmTimeCustom.value = '';
        rmTimeCustom.hidden = true;
      }
    }
  }

  document.addEventListener('click', function (e) {
    var trigger =
      e.target && e.target.closest
        ? e.target.closest('[data-open-modal], #barResv')
        : null;
    if (!trigger) return;
    e.preventDefault();
    openResvModal(trigger.getAttribute('data-open-modal') || '');
  });

  if (rmOv) {
    $$('[data-rm-close]', rmOv).forEach(function (btn) {
      btn.addEventListener('click', closeResvModal);
    });
    rmOv.addEventListener('click', function (e) {
      if (e.target === rmOv) closeResvModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && rmOv.classList.contains('open')) {
        closeResvModal();
      }
    });
  }

  /* ============================================================
     9. 이벤트 팝업 (#popupM — closePopupM=Y 24h 쿠키)
     ============================================================ */
  (function initPopupM() {
    var ov = $('#popupM');
    if (!ov) return;
    if (document.cookie.indexOf('closePopupM=Y') > -1) {
      ov.classList.add('hide');
      return;
    }

    var cards = $$('.pm_card', ov);
    if (!cards.length) return;
    var wrap = $('.pm_wrap', ov);
    var isMob = function () {
      return window.innerWidth <= 1081;
    };

    function setTodayCookie() {
      var d = new Date();
      d.setTime(d.getTime() + 864e5);
      document.cookie = 'closePopupM=Y; expires=' + d.toUTCString() + '; path=/';
    }

    function hideAll(saveCookie) {
      if (saveCookie) setTodayCookie();
      cards.forEach(function (c) {
        c.classList.add('pm_gone');
      });
      ov.classList.add('hide');
    }

    ov.addEventListener('click', function (e) {
      if (e.target === ov || (wrap && e.target === wrap)) {
        hideAll(false);
      }
    });

    cards.forEach(function (card) {
      function closeCard(forceToday) {
        var chk = card.querySelector('input[type=checkbox]');
        if (forceToday || (chk && chk.checked)) setTodayCookie();
        card.classList.add('pm_gone');
        if (
          isMob() ||
          !cards.some(function (c) {
            return !c.classList.contains('pm_gone');
          })
        ) {
          ov.classList.add('hide');
        }
      }

      $$('[data-pm-today]', card).forEach(function (b) {
        if (b.tagName === 'INPUT') return;
        b.addEventListener('click', function (e) {
          e.preventDefault();
          closeCard(true);
        });
      });

      $$('[data-pm-close]', card).forEach(function (b) {
        b.addEventListener('click', function (e) {
          e.preventDefault();
          closeCard(false);
        });
      });

      /* 배너 이미지 클릭 시 팝업 닫고 방문예약 모달(또는 폼) 연결 */
      var bannerTargets = $$('.pm_banner_link', card);
      if (!bannerTargets.length) bannerTargets = $$('img, [data-pm-action]', card);
      bannerTargets.forEach(function (target) {
        target.addEventListener('click', function (e) {
          e.preventDefault();
          hideAll(false);
          if (rmOv) {
            openResvModal('');
          } else {
            var inq = $('#inquiry');
            if (inq) inq.scrollIntoView({ behavior: 'smooth' });
          }
        });
      });
    });

    cards[0].classList.add('pm_on');

    if (!reducedMotion) {
      window.setInterval(function () {
        if (!isMob()) return;
        var alive = cards.filter(function (c) {
          return !c.classList.contains('pm_gone');
        });
        if (alive.length < 2) return;
        var current =
          alive.find(function (c) {
            return c.classList.contains('pm_on');
          }) || alive[0];
        current.classList.remove('pm_on');
        alive[(alive.indexOf(current) + 1) % alive.length].classList.add('pm_on');
      }, 3200);
    }
  })();

  /* ============================================================
     10. 데스크탑 이미지 라이트박스 (#imgLightbox)
     ============================================================ */
  (function initLightbox() {
    var lb = $('#imgLightbox');
    if (!lb) return;
    var lbImg = $('#lightboxImg', lb);
    var lbTitle = $('#lightboxTitle', lb);
    var zoomBtn = $('[data-lightbox-zoom]', lb);

    function syncZoomLabel() {
      if (!zoomBtn) return;
      var zoomed = lb.classList.contains('is-zoomed');
      zoomBtn.textContent = zoomed ? '화면 맞춤' : '원본 크기 확대';
    }

    function closeLb() {
      lb.classList.remove('open', 'is-zoomed');
      lb.setAttribute('aria-hidden', 'true');
      document.documentElement.classList.remove('lock');
      syncZoomLabel();
    }

    function openLb(src, title) {
      if (window.innerWidth < 1024 || !src) return;
      if (lbImg) {
        lbImg.src = src;
        lbImg.alt = title || '확대 이미지';
      }
      if (lbTitle) lbTitle.textContent = title || '';
      lb.classList.remove('is-zoomed');
      lb.classList.add('open');
      lb.setAttribute('aria-hidden', 'false');
      document.documentElement.classList.add('lock');
      syncZoomLabel();
    }

    document.addEventListener('click', function (e) {
      var trigger =
        e.target && e.target.closest
          ? e.target.closest('[data-lightbox-src]')
          : null;
      if (!trigger) return;
      if (window.innerWidth < 1024) return;
      e.preventDefault();
      openLb(
        trigger.getAttribute('data-lightbox-src'),
        trigger.getAttribute('data-lightbox-title') || ''
      );
    });

    $$('[data-lightbox-close]', lb).forEach(function (btn) {
      btn.addEventListener('click', closeLb);
    });

    if (zoomBtn) {
      zoomBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        lb.classList.toggle('is-zoomed');
        syncZoomLabel();
      });
    }

    if (lbImg) {
      lbImg.addEventListener('click', function (e) {
        e.stopPropagation();
        lb.classList.toggle('is-zoomed');
        syncZoomLabel();
      });
    }

    lb.addEventListener('click', function (e) {
      if (
        e.target === lb ||
        (e.target &&
          e.target.classList &&
          e.target.classList.contains('lightbox-stage'))
      ) {
        closeLb();
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && lb.classList.contains('open')) {
        closeLb();
      }
    });
  })();

  /* ============================================================
     11. 플로팅 독 (#floatingDock) & 모바일 하단바 (#bottomBar)
     ============================================================ */
  (function initFloatingChrome() {
    var dock = $('#floatingDock');
    if (dock) {
      var scrolledPast = false;
      var suppressed = false;

      function syncDock() {
        var visible = scrolledPast && !suppressed;
        dock.classList.toggle('is-visible', visible);
        dock.setAttribute('aria-hidden', visible ? 'false' : 'true');
      }

      function onScrollDock() {
        scrolledPast = (window.scrollY || window.pageYOffset || 0) > 360;
        syncDock();
      }

      onScrollDock();
      window.addEventListener('scroll', onScrollDock, { passive: true });

      if (typeof IntersectionObserver !== 'undefined') {
        var activeBlocks = new Set();
        var ioDock = new IntersectionObserver(
          function (entries) {
            entries.forEach(function (entry) {
              if (entry.isIntersecting) activeBlocks.add(entry.target);
              else activeBlocks.delete(entry.target);
            });
            suppressed = activeBlocks.size > 0;
            syncDock();
          },
          { threshold: 0.05 }
        );
        var inq = $('#inquiry');
        var ftr = $('footer');
        if (inq) ioDock.observe(inq);
        if (ftr) ioDock.observe(ftr);
      }
    }

    /* 모바일 하단바: 가상 키보드(focus + visualViewport) 숨김 */
    var bar = $('#bottomBar');
    if (bar) {
      var inputFocused = false;
      var viewportShrunk = false;
      var baselineH = window.visualViewport
        ? window.visualViewport.height
        : window.innerHeight;

      var TEXT_TYPES = {
        text: 1,
        tel: 1,
        number: 1,
        email: 1,
        search: 1,
        url: 1,
        password: 1,
        date: 1,
        'datetime-local': 1,
        time: 1,
      };

      function isKeyboardInput(el) {
        if (!el || !el.tagName) return false;
        var tag = el.tagName.toUpperCase();
        if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
        if (el.classList && el.classList.contains('reg_time_custom')) return true;
        if (tag === 'INPUT') {
          var t = (el.type || 'text').toLowerCase();
          return !!TEXT_TYPES[t];
        }
        return !!el.isContentEditable;
      }

      function syncBar() {
        var hidden = inputFocused || viewportShrunk;
        bar.classList.toggle('is-hidden', hidden);
        bar.setAttribute('aria-hidden', hidden ? 'true' : 'false');
      }

      document.addEventListener('focusin', function (e) {
        if (isKeyboardInput(e.target)) {
          inputFocused = true;
          syncBar();
        }
      });

      document.addEventListener('focusout', function () {
        window.setTimeout(function () {
          if (!isKeyboardInput(document.activeElement)) {
            inputFocused = false;
            syncBar();
          }
        }, 80);
      });

      function onViewportResize() {
        var curH = window.visualViewport
          ? window.visualViewport.height
          : window.innerHeight;
        if (curH > baselineH) baselineH = curH;
        viewportShrunk = baselineH - curH > 140;
        syncBar();
      }

      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', onViewportResize);
      } else {
        window.addEventListener('resize', onViewportResize);
      }

      window.addEventListener('orientationchange', function () {
        window.setTimeout(function () {
          baselineH = window.visualViewport
            ? window.visualViewport.height
            : window.innerHeight;
          viewportShrunk = false;
          syncBar();
        }, 250);
      });
    }

    /* 말풍선 중복 방지 (#rbBubble vs .resv_bubble--form) */
    var rbBubble = $('#rbBubble');
    var formBubble = $('.resv_bubble--form');
    if (rbBubble && formBubble) {
      function syncBubble() {
        var r = formBubble.getBoundingClientRect();
        var vis = r.top < window.innerHeight * 0.94 && r.bottom > 0;
        rbBubble.classList.toggle('bub_off', vis);
      }
      window.addEventListener('scroll', syncBubble, { passive: true });
      window.addEventListener('resize', syncBubble, { passive: true });
      window.addEventListener('load', syncBubble);
      window.setTimeout(syncBubble, 600);
      syncBubble();
    }
  })();

  /* ============================================================
     12. 관심고객등록 & 방문예약 폼 (POST /submit 100% 보존)
     ============================================================ */
  function digits(v) {
    return (v || '').replace(/[^0-9]/g, '');
  }

  function fmtPhone(v) {
    var d = digits(v).slice(0, 11);
    if (d.length < 4) return d;
    if (d.length < 8) return d.slice(0, 3) + '-' + d.slice(3);
    return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
  }

  function isPhone(v) {
    var d = digits(v);
    return d.length >= 9 && d.length <= 11;
  }

  function wirePhone(el) {
    if (!el) return;
    el.addEventListener('input', function () {
      el.value = fmtPhone(el.value);
    });
  }

  function newEventId() {
    return 'lead_' + Date.now() + '_' + Math.floor(Math.random() * 100000);
  }

  function sendLead(data) {
    return fetch('/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
      .then(function (r) {
        return r.json();
      })
      .then(function (res) {
        if (!res || !res.ok) {
          throw new Error((res && res.error) || 'submit failed');
        }
        return res;
      });
  }

  function formatLeadType(units, consultTime) {
    var joined = units.join(', ');
    if (!consultTime) return joined;

    var suffix = ' / 희망시간:' + consultTime;
    if ((joined + suffix).length <= 80) return joined + suffix;

    var compact = units.join(',');
    if ((compact + suffix).length <= 80) return compact + suffix;

    var bare = units.map(function (u) {
      return String(u || '').replace(/㎡/g, '');
    });
    var bareJoined = bare.join(',');
    if ((bareJoined + suffix).length <= 80) return bareJoined + suffix;

    var avail = 80 - suffix.length;
    if (avail <= 1) return (bare[0] + suffix).slice(0, 80);

    var head = '';
    for (var i = 0; i < bare.length; i++) {
      var next = head ? head + ',' + bare[i] : bare[i];
      if (next.length + 1 <= avail) {
        head = next;
      } else {
        break;
      }
    }
    if (!head) head = bare[0].slice(0, Math.max(1, avail - 1));
    return (head + '등' + suffix).slice(0, 80);
  }

  function wireLeadForm(cfg) {
    var form = $(cfg.formSelector);
    if (!form) return;

    var chips = $$(cfg.chipsSelector + ' .chip');
    var nameInput = $(cfg.nameSelector);
    var phoneInput = $(cfg.phoneSelector);
    var timeSelect = cfg.timeSelectSelector ? $(cfg.timeSelectSelector) : null;
    var timeCustom = cfg.timeCustomSelector ? $(cfg.timeCustomSelector) : null;
    var agreeInput = $(cfg.agreeSelector);
    var termsEl = $(cfg.termsSelector);
    var toggleBtn = $(cfg.termsToggleSelector);

    wirePhone(phoneInput);

    function syncTimeCustom(shouldFocus) {
      if (!timeSelect || !timeCustom) return;
      var isCustom = timeSelect.value === '직접입력';
      timeCustom.hidden = !isCustom;
      if (isCustom) {
        if (shouldFocus) timeCustom.focus();
      } else {
        timeCustom.value = '';
      }
    }

    if (timeSelect && timeCustom) {
      timeSelect.addEventListener('change', function () {
        syncTimeCustom(true);
      });
      syncTimeCustom(false);
    }

    form.addEventListener('reset', function () {
      if (timeCustom) {
        timeCustom.value = '';
        timeCustom.hidden = true;
      }
    });

    chips.forEach(function (c) {
      c.addEventListener('click', function () {
        var on = c.classList.toggle('on');
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    });

    function pickedSizes() {
      return chips
        .filter(function (c) {
          return c.classList.contains('on');
        })
        .map(function (c) {
          return c.getAttribute('data-v');
        });
    }

    function clearChips() {
      chips.forEach(function (c) {
        c.classList.remove('on');
        c.setAttribute('aria-pressed', 'false');
      });
    }

    if (toggleBtn && termsEl) {
      toggleBtn.addEventListener('click', function () {
        if (cfg.syncTermsFrom && !termsEl.innerHTML.trim()) {
          var srcTerms = $(cfg.syncTermsFrom);
          if (srcTerms) termsEl.innerHTML = srcTerms.innerHTML;
        }
        var open = termsEl.hasAttribute('hidden');
        if (open) termsEl.removeAttribute('hidden');
        else termsEl.setAttribute('hidden', '');
        toggleBtn.textContent = open ? '내용 닫기' : '내용 보기';
        toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (form.dataset.submitting === '1') return;

      if (!nameInput || !nameInput.value.trim()) {
        alert('이름을 입력해주세요.');
        if (nameInput) nameInput.focus();
        return;
      }
      if (!phoneInput || !isPhone(phoneInput.value)) {
        alert('전화번호를 정확히 입력해주세요.');
        if (phoneInput) phoneInput.focus();
        return;
      }
      var selectedUnits = pickedSizes();
      if (!selectedUnits.length) {
        alert('관심평형을 선택해주세요.');
        return;
      }

      var consultTime = '';
      if (timeSelect) {
        if (timeSelect.value === '직접입력') {
          consultTime = timeCustom ? timeCustom.value.trim() : '';
          if (!consultTime) {
            alert('상담희망시간을 입력하거나 다른 시간대를 선택해주세요.');
            if (timeCustom) {
              timeCustom.hidden = false;
              timeCustom.focus();
            }
            return;
          }
        } else {
          consultTime = timeSelect.value.trim();
        }
      }

      if (!agreeInput || !agreeInput.checked) {
        alert('개인정보 수집 및 이용에 동의해주세요.');
        if (agreeInput) agreeInput.focus();
        return;
      }

      form.dataset.submitting = '1';
      var btn = form.querySelector('.btn_submit');
      var t0 = btn ? btn.innerHTML : '';
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '전송 중...';
      }

      var src = getSource();
      var eid = newEventId();
      sendLead({
        name: nameInput.value.trim(),
        phone: phoneInput.value,
        type: formatLeadType(selectedUnits, consultTime),
        units: selectedUnits.join(', '),
        consult_time: consultTime,
        channel: src.channel,
        utm_source: src.utm_source,
        utm_medium: src.utm_medium,
        utm_campaign: src.utm_campaign,
        referrer: src.referrer,
        event_id: eid,
        page_url: location.href,
      })
        .then(function (res) {
          countCtrl.bump(res && res.count);
          form.reset();
          clearChips();
          if (timeCustom) {
            timeCustom.value = '';
            timeCustom.hidden = true;
          }
          if (cfg.onSuccess) cfg.onSuccess();
          location.href =
            'thankyou.html?' +
            new URLSearchParams({ ch: src.channel, eid: eid }).toString();
        })
        .catch(function () {
          alert('전송 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
          form.dataset.submitting = '0';
          if (btn) {
            btn.disabled = false;
            btn.innerHTML = t0;
          }
        });
    });
  }

  wireLeadForm({
    formSelector: '#cs-reg-form',
    chipsSelector: '#regChips',
    nameSelector: '#input-cname',
    phoneSelector: '#input-cphone',
    timeSelectSelector: '#input-ctime',
    timeCustomSelector: '#input-ctime-custom',
    agreeSelector: '#chk-agree',
    termsSelector: '#regTerms',
    termsToggleSelector: '#btnAgreeView',
  });

  wireLeadForm({
    formSelector: '#rm-form',
    chipsSelector: '#rmChips',
    nameSelector: '#rm-name',
    phoneSelector: '#rm-phone',
    timeSelectSelector: '#rm-time',
    timeCustomSelector: '#rm-time-custom',
    agreeSelector: '#rm-agree',
    termsSelector: '#rmTerms',
    termsToggleSelector: '#rmAgreeView',
    syncTermsFrom: '#regTerms',
    onSuccess: closeResvModal,
  });

  /* ============================================================
     13. 주소 복사 ([data-copy-addr])
     ============================================================ */
  (function initCopyAddr() {
    function fallbackCopy(text) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch (e) {}
      document.body.removeChild(ta);
    }

    $$('[data-copy-addr]').forEach(function (btn) {
      var labelEl = btn.querySelector('[data-copy-label]') || btn;
      var origLabel = labelEl.textContent;
      var timerId = 0;

      btn.addEventListener('click', function () {
        var addr = btn.getAttribute('data-copy-addr') || '';
        if (!addr) return;

        var done = function () {
          labelEl.textContent = '복사 완료';
          if (timerId) window.clearTimeout(timerId);
          timerId = window.setTimeout(function () {
            labelEl.textContent = origLabel;
          }, 2200);
        };

        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard
            .writeText(addr)
            .then(done)
            .catch(function () {
              fallbackCopy(addr);
              done();
            });
        } else {
          fallbackCopy(addr);
          done();
        }
      });
    });
  })();

  /* ============================================================
     14. 스크롤 리빌 ([data-reveal]) & 카운트업 ([data-countup])
     ============================================================ */
  (function initRevealAndCountup() {
    var revealEls = $$(
      '[data-reveal], .reveal-up, .reveal-stagger, .reveal-curtain'
    );
    var countEls = $$('[data-countup]');

    function runCountUp(el) {
      if (el.dataset.counted === '1') return;
      el.dataset.counted = '1';
      var target = parseInt(el.getAttribute('data-countup'), 10);
      if (isNaN(target)) return;

      var suffix = el.getAttribute('data-countup-suffix') || '';
      var prefix = el.getAttribute('data-countup-prefix') || '';

      if (reducedMotion) {
        el.textContent = prefix + target.toLocaleString('ko-KR') + suffix;
        return;
      }

      var duration = 1100;
      var start = performance.now ? performance.now() : Date.now();

      function tick(now) {
        var curTime = typeof now === 'number' ? now : Date.now();
        var p = Math.min(1, (curTime - start) / duration);
        var eased = 1 - Math.pow(1 - p, 3);
        var val = Math.round(target * eased);
        el.textContent = prefix + val.toLocaleString('ko-KR') + suffix;
        if (p < 1) {
          window.requestAnimationFrame(tick);
        } else {
          el.textContent = prefix + target.toLocaleString('ko-KR') + suffix;
        }
      }

      window.requestAnimationFrame(tick);
    }

    function revealEl(el) {
      el.classList.add('is-visible');
      if (el.hasAttribute('data-countup')) {
        runCountUp(el);
      }
      $$('[data-countup]', el).forEach(runCountUp);
    }

    var allTargets = revealEls.slice();
    countEls.forEach(function (el) {
      if (allTargets.indexOf(el) === -1) allTargets.push(el);
    });

    if (reducedMotion || typeof IntersectionObserver === 'undefined') {
      allTargets.forEach(revealEl);
      return;
    }

    var vh = window.innerHeight || document.documentElement.clientHeight || 900;
    allTargets.forEach(function (el) {
      if (el.getBoundingClientRect().top < vh * 1.25) {
        revealEl(el);
      }
    });

    document.documentElement.classList.add('js-reveal');

    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            revealEl(entry.target);
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.01, rootMargin: '0px 0px -20px 0px' }
    );

    allTargets.forEach(function (el) {
      if (!el.classList.contains('is-visible')) {
        io.observe(el);
      }
    });

    /* 1500ms 안전장치: 어떤 요소도 보이지 않는 상태로 남지 않도록 보장 */
    window.setTimeout(function () {
      var curVh = window.innerHeight || document.documentElement.clientHeight || 900;
      allTargets.forEach(function (el) {
        if (!el.classList.contains('is-visible')) {
          var rect = el.getBoundingClientRect();
          if (rect.top < curVh * 1.25) {
            revealEl(el);
            io.unobserve(el);
          }
        }
      });
    }, 1500);
  })();
})();

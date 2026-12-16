/**
 * [다락방 북클럽] Part B: 코어 엔진 & 감성 환경 시스템 + 웹 접근성 강화판 (app-core.js)
 * - 하이브리드 보안 통신 (로컬 file:// JSONP 자동 우회 + 대용량 POST 자동 분기)
 * - 황동 당김 고리 물리 UX (마우스 드래그 + 키보드 2.2초 묵직한 홀드 & 장력 사운드 + isTrusted 봇 차단)
 * - 시각장애인/키보드 접근성 (핫스팟 Tab 탐색, 모달 Focus Trap & ESC 복귀, 실시간 음성 상태 안내)
 * - 서울 위도 실제 일출/일몰 기반 12단계 조명·그림자 반전 & 24절기·날씨 캔버스
 * - 빈티지 4채널 라디오 & 3종 다락방 ASMR 신디사이저 + 4단계 화로 + Zoom/Meet 버튼
 */
(function () {
  'use strict';

  const CFG = window.ATTIC_CONFIG || {};
  const SESSION_KEY = 'ATTIC_BOOKCLUB_SESSION_V1';
  const FP_KEY = 'ATTIC_CLIENT_FP_V1';

  const Attic = (window.Attic = {
    session: null,
    data: null,
    editMode: false,
    peeledTangerines: 0,
    lastFocusedEl: null,
    env: {
      autoMode: true,
      stageIndex: 0,
      weather: 'CLEAR',
      solarTerm: '',
      sunriseHour: 6.5,
      sunsetHour: 18.0
    },
    cat: {
      poseIndex: 0,
      timer: null,
      poses: [
        '🐈 창가에서 식빵 굽는 중...',
        '🐱 동그랗게 냥모나이트 숙면 중... zZZ',
        '🐾 등 돌리고 창밖 구경 중...',
        '🧼 앞발 촵촵 그루밍 세수 중...',
        '✨ 쭉~ 기지개 켜며 하품 중!',
        '👀 호기심 가득한 눈으로 쳐다보는 중!'
      ]
    },
    audio: {
      ctx: null,
      radioPlaying: false,
      channelIdx: 0,
      volume: (CFG.AMBIENCE && CFG.AMBIENCE.DEFAULT_RADIO_VOLUME) || 0.45,
      extAudio: null,
      synthTimer: null,
      masterGain: null,
      asmr: {
        rain: { on: false, vol: 0.35, node: null, gain: null },
        fire: { on: false, vol: 0.4, node: null, gain: null, timer: null },
        purr: { on: false, vol: 0.35, node: null, gain: null }
      }
    }
  });

  /* ================= 1. 클라이언트 식별자 & 접근성 모달/토스트 유틸 ================= */
  function getFingerprint() {
    let fp = localStorage.getItem(FP_KEY);
    if (!fp) {
      fp = 'FP_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);
      localStorage.setItem(FP_KEY, fp);
    }
    return fp;
  }

  let toastTimer = null;
  Attic.toast = function (msg, durationMs) {
    const el = document.getElementById('toast-box');
    if (!el) return;
    el.textContent = '';
    requestAnimationFrame(() => {
      el.textContent = msg;
      el.classList.remove('hidden');
    });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), durationMs || 3200);
  };

  Attic.openModal = function (title, htmlContent) {
    const backdrop = document.getElementById('modal-backdrop');
    const titleEl = document.getElementById('modal-title');
    const bodyEl = document.getElementById('modal-body');
    if (!backdrop || !titleEl || !bodyEl) return;

    // 모달이 닫혔을 때 원래 위치로 돌아가기 위해 현재 포커스 저장
    if (backdrop.classList.contains('hidden')) {
      Attic.lastFocusedEl = document.activeElement;
    }

    titleEl.innerHTML = title;
    bodyEl.innerHTML = htmlContent;
    backdrop.classList.remove('hidden');

    requestAnimationFrame(() => {
      titleEl.focus();
    });
  };

  Attic.closeModal = function () {
    const backdrop = document.getElementById('modal-backdrop');
    if (!backdrop || backdrop.classList.contains('hidden')) return;
    backdrop.classList.add('hidden');

    if (Attic.lastFocusedEl && typeof Attic.lastFocusedEl.focus === 'function') {
      try { Attic.lastFocusedEl.focus(); } catch (_) {}
      Attic.lastFocusedEl = null;
    }
  };

  // 모달 내부 키보드 초점 가두기(Focus Trap) & ESC 닫기
  function initModalAccessibility() {
    document.addEventListener('keydown', (e) => {
      const backdrop = document.getElementById('modal-backdrop');
      if (!backdrop || backdrop.classList.contains('hidden')) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        Attic.closeModal();
        return;
      }

      if (e.key === 'Tab') {
        const card = backdrop.querySelector('.modal-card');
        if (!card) return;
        const focusables = Array.from(
          card.querySelectorAll(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);

        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === first || document.activeElement === document.getElementById('modal-title')) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    });
  }

  /* ================= 2. 하이브리드 백엔드 통신 엔진 ================= */
  function requestJsonp(apiUrl, payloadStr) {
    return new Promise((resolve, reject) => {
      const cbName = '__attic_cb_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
      const script = document.createElement('script');
      let finished = false;

      const cleanup = () => {
        if (script.parentNode) script.parentNode.removeChild(script);
        try { delete window[cbName]; } catch (_) { window[cbName] = undefined; }
      };

      const timer = setTimeout(() => {
        if (finished) return;
        finished = true;
        cleanup();
        reject(new Error('다락방 서버 응답 시간이 초과되었습니다.'));
      }, 22000);

      window[cbName] = function (res) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        cleanup();
        resolve(res);
      };

      script.onerror = function () {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        cleanup();
        reject(new Error('서버 연결에 실패했습니다. settings.js의 API_URL과 배포 권한을 확인해 주세요.'));
      };

      const sep = apiUrl.indexOf('?') === -1 ? '?' : '&';
      script.src =
        apiUrl +
        sep +
        'callback=' +
        encodeURIComponent(cbName) +
        '&payload=' +
        encodeURIComponent(payloadStr);
      document.head.appendChild(script);
    });
  }

  Attic.api = async function (action, params) {
    const apiUrl = String(CFG.API_URL || '').trim();
    if (!apiUrl || apiUrl.indexOf('http') !== 0) {
      throw new Error('settings.js 파일에 웹 앱 URL(API_URL)을 먼저 입력해 주세요.');
    }

    const bodyObj = Object.assign({}, params || {}, {
      action: action,
      clientKey: CFG.CLUB_CLIENT_KEY || 'ATTIC_CLUB_2026_V1',
      fingerprint: getFingerprint(),
      token: Attic.session ? Attic.session.token : undefined
    });

    const payloadStr = JSON.stringify(bodyObj);
    const isLocalFile = window.location.protocol === 'file:';
    const isSmallPayload = payloadStr.length < 1600;

    let result;
    if (isLocalFile && isSmallPayload) {
      result = await requestJsonp(apiUrl, payloadStr);
    } else {
      try {
        const res = await fetch(apiUrl, {
          method: 'POST',
          redirect: 'follow',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: payloadStr
        });
        result = await res.json();
      } catch (fetchErr) {
        if (isSmallPayload) {
          result = await requestJsonp(apiUrl, payloadStr);
        } else {
          throw new Error(
            isLocalFile
              ? '로컬 파일(file://)에서는 대용량 사진 전송이 브라우저 보안으로 제한됩니다. 무료 웹 호스팅(https://) 배포 후에는 정상 업로드됩니다.'
              : '서버 전송 중 오류가 발생했습니다: ' + fetchErr.message
          );
        }
      }
    }

    if (result && result.authExpired) {
      Attic.logout('입장권 유효기간이 만료되었거나 변경되었습니다. 다시 사다리를 내려주세요.');
    }
    return result;
  };

  /* ================= 3. 아날로그 효과음 & 라디오/ASMR 신디사이저 ================= */
  function ensureAudioCtx() {
    if (!Attic.audio.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        Attic.audio.ctx = new AC();
        Attic.audio.masterGain = Attic.audio.ctx.createGain();
        Attic.audio.masterGain.gain.value = Attic.audio.volume;
        Attic.audio.masterGain.connect(Attic.audio.ctx.destination);
      }
    }
    if (Attic.audio.ctx && Attic.audio.ctx.state === 'suspended') {
      Attic.audio.ctx.resume();
    }
    return Attic.audio.ctx;
  }

  // 당기는 도중 들리는 나무 해치 장력 사운드 (시각·청각 몰입감 피드백)
  function playRopeTensionCreak(stepPitch) {
    const ctx = ensureAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110 + stepPitch * 45, now);
    osc.frequency.exponentialRampToValueAtTime(85 + stepPitch * 30, now + 0.14);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  // 황동 고리 철컥 소리 & 나무 사다리 삐걱거리는 하강 효과음
  function playLatchAndLadderSound() {
    const ctx = ensureAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(520, now);
    clickOsc.frequency.exponentialRampToValueAtTime(140, now + 0.09);
    clickGain.gain.setValueAtTime(0.28, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    clickOsc.connect(clickGain).connect(ctx.destination);
    clickOsc.start(now);
    clickOsc.stop(now + 0.11);

    [0.14, 0.34, 0.56].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(175 + idx * 38, now + offset);
      osc.frequency.exponentialRampToValueAtTime(115 + idx * 20, now + offset + 0.18);
      g.gain.setValueAtTime(0.14, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.2);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.22);
    });
  }

  Attic.playCatMeow = function () {
    const ctx = ensureAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(540, now);
    osc.frequency.linearRampToValueAtTime(760, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(410, now + 0.38);
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.42);
  };

  /* ================= 4. 황동 당김 고리 (마우스 드래그 + 키보드 2.2초 묵직한 홀드) ================= */
  function initPullCordEntry() {
    const entryScreen = document.getElementById('entry-screen');
    const hatchTrigger = document.getElementById('hatch-trigger');
    const secretBox = document.getElementById('secret-box');
    const codeInput = document.getElementById('access-code-input');
    const track = document.getElementById('pull-track');
    const ring = document.getElementById('pull-ring');
    const rope = document.getElementById('pull-rope');
    const msgEl = document.getElementById('entry-msg');

    if (!ring || !track || !codeInput) return;

    const focusSecretInput = () => {
      secretBox.classList.add('awake');
      codeInput.focus();
    };

    if (hatchTrigger) {
      hatchTrigger.addEventListener('click', focusSecretInput);
      hatchTrigger.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          focusSecretInput();
        }
      });
    }

    // 입력창에서 엔터 시 단순 제출은 막고, 황동 고리로 자연스럽게 안내 및 포커스 이동 지원
    codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        msgEl.style.color = '#ffd485';
        msgEl.textContent = '황동 고리로 이동했습니다. 마우스로 당기거나 스페이스바를 2초간 꾹 눌러 사다리를 내려주세요 ▼';
        ring.focus();
      }
    });

    const START_TOP = 10;
    const MAX_PULL = 34;
    const KEY_HOLD_MS = 1500; // 1.5초 묵직한 홀드

    let dragging = false;
    let startY = 0;
    let dragStartTime = 0;
    let currentDelta = 0;
    let moveSteps = 0;
    let isSubmitting = false;

    // 키보드 롱프레스 상태
    let keyHolding = false;
    let keyHoldStart = 0;
    let keyHoldRaf = null;
    let creakStage = 0;

    function setCordOffset(dy) {
      const clamped = Math.max(0, Math.min(MAX_PULL, dy));
      ring.style.top = (START_TOP + clamped) + 'px';
      rope.style.height = (22 + clamped) + 'px';
      const ratio = clamped / MAX_PULL;
      const bgImg = document.getElementById('entry-bg-img');
      if (bgImg && !entryScreen.classList.contains('climbing')) {
        const baseScale = (CFG.IMAGES && CFG.IMAGES.BG_SCALE) || 1.045;
        bgImg.style.transform = `scale(${baseScale + ratio * 0.06})`;
        bgImg.style.filter = `brightness(${0.94 + ratio * 0.25})`;
      }
    }

    function springBack() {
      ring.style.transition = 'top 0.32s cubic-bezier(0.34, 1.56, 0.64, 1)';
      rope.style.transition = 'height 0.32s cubic-bezier(0.34, 1.56, 0.64, 1)';
      setCordOffset(0);
      setTimeout(() => {
        ring.style.transition = '';
        rope.style.transition = '';
      }, 340);
    }

    async function triggerLoginAttempt(humanVerified) {
      if (isSubmitting) return;
      const code = codeInput.value.trim();
      if (!code) {
        msgEl.style.color = '#ff9b85';
        msgEl.textContent = '먼저 다락방 입장 암호를 적어주세요.';
        codeInput.focus();
        springBack();
        return;
      }
      if (!humanVerified) {
        msgEl.style.color = '#ff9b85';
        msgEl.textContent = '고리를 천천히 끝까지 당겨 내려주세요.';
        springBack();
        return;
      }

      isSubmitting = true;
      playLatchAndLadderSound();
      msgEl.style.color = '#ffe2a8';
      msgEl.textContent = '철컥! 다락방 해치를 여는 중...';

      try {
        const res = await Attic.api('LOGIN', { accessCode: code });
        if (!res || !res.success) {
          msgEl.style.color = '#ff9b85';
          msgEl.textContent = (res && res.message) || '암호가 일치하지 않습니다.';
          isSubmitting = false;
          springBack();
          return;
        }

        Attic.session = {
          token: res.token,
          uid: res.uid,
          nickname: res.nickname,
          role: res.role
        };
        localStorage.setItem(SESSION_KEY, JSON.stringify(Attic.session));

        msgEl.style.color = '#b9f5c8';
        msgEl.textContent = res.message || '다락방으로 올라갑니다...';
        entryScreen.classList.add('climbing');

        Attic.refreshAtticData().catch((e) => Attic.toast(e.message));
        await new Promise((r) => setTimeout(r, 500));

        showMainAtticScreen();
        codeInput.value = '';
      } catch (err) {
        msgEl.style.color = '#ff9b85';
        msgEl.textContent = err.message;
      } finally {
        isSubmitting = false;
        springBack();
      }
    }

    // 1) 마우스 / 터치 포인터 드래그
    ring.addEventListener('pointerdown', (e) => {
      if (isSubmitting || e.isTrusted === false) return;
      dragging = true;
      startY = e.clientY;
      dragStartTime = Date.now();
      currentDelta = 0;
      moveSteps = 0;
      creakStage = 0;
      ring.setPointerCapture(e.pointerId);
    });

    ring.addEventListener('pointermove', (e) => {
      if (!dragging || e.isTrusted === false) return;
      currentDelta = e.clientY - startY;
      if (currentDelta > 2) moveSteps++;
      setCordOffset(currentDelta);

      const ratio = currentDelta / MAX_PULL;
      if (ratio >= 0.35 && creakStage < 1) { creakStage = 1; playRopeTensionCreak(1); }
      if (ratio >= 0.72 && creakStage < 2) { creakStage = 2; playRopeTensionCreak(2); }
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      const elapsed = Date.now() - dragStartTime;
      const trusted = !e || e.isTrusted !== false;
      if (currentDelta >= MAX_PULL - 3) {
        const isHuman = trusted && elapsed >= 85 && moveSteps >= 3;
        triggerLoginAttempt(isHuman);
      } else {
        springBack();
      }
    };

    ring.addEventListener('pointerup', endDrag);
    ring.addEventListener('pointercancel', endDrag);

    // 2) 키보드 / 스크린 리더 사용자용 2.2초 묵직한 홀드 조작
    function cancelKeyHold(earlyReleaseMsg) {
      if (!keyHolding) return;
      keyHolding = false;
      if (keyHoldRaf) {
        cancelAnimationFrame(keyHoldRaf);
        keyHoldRaf = null;
      }
      springBack();
      if (earlyReleaseMsg) {
        msgEl.style.color = '#ffd485';
        msgEl.textContent = earlyReleaseMsg;
      }
    }

    ring.addEventListener('keydown', (e) => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      e.preventDefault();
      // 자동화 스크립트(untrusted) 및 OS 키 반복 이벤트 무시
      if (e.isTrusted === false || e.repeat || keyHolding || isSubmitting) return;

      if (!codeInput.value.trim()) {
        msgEl.style.color = '#ff9b85';
        msgEl.textContent = '먼저 다락방 입장 암호를 적어주세요.';
        codeInput.focus();
        return;
      }

      keyHolding = true;
      keyHoldStart = performance.now();
      creakStage = 0;
      msgEl.style.color = '#ffe2a8';
      msgEl.textContent = '사다리 줄을 묵직하게 당기는 중입니다... 걸쇠가 열릴 때까지 계속 누르고 계세요.';

      const stepFrame = (nowTs) => {
        if (!keyHolding) return;
        const elapsed = nowTs - keyHoldStart;
        const progress = Math.min(1, elapsed / KEY_HOLD_MS);
        // 묵직한 물리 저항감이 느껴지는 이징 곡선
        const eased = 1 - Math.pow(1 - progress, 1.45);
        setCordOffset(eased * MAX_PULL);

        if (progress >= 0.35 && creakStage < 1) {
          creakStage = 1;
          playRopeTensionCreak(1);
        }
        if (progress >= 0.72 && creakStage < 2) {
          creakStage = 2;
          playRopeTensionCreak(2);
        }

        if (progress >= 1) {
          keyHolding = false;
          keyHoldRaf = null;
          triggerLoginAttempt(true);
        } else {
          keyHoldRaf = requestAnimationFrame(stepFrame);
        }
      };

      keyHoldRaf = requestAnimationFrame(stepFrame);
    });

    ring.addEventListener('keyup', (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        if (keyHolding) {
          cancelKeyHold('해치가 다 열리기 전에 손을 놓았습니다. 약 2초간 끝까지 꾹 눌러주세요.');
        }
      }
    });

    ring.addEventListener('blur', () => {
      if (keyHolding) cancelKeyHold('');
    });
  }

  /* ================= 5. 다락방 데이터 로드 & 상단 HUD / 화상모임 버튼 / 화로 ================= */
  Attic.refreshAtticData = async function () {
    const res = await Attic.api('GET_ATTIC_DATA', {});
    if (!res || !res.success) {
      throw new Error((res && res.message) || '다락방 데이터를 불러오지 못했습니다.');
    }
    Attic.data = res;
    renderHudAndRoomState();
    return res;
  };

  function showMainAtticScreen() {
    const entry = document.getElementById('entry-screen');
    const attic = document.getElementById('attic-screen');
    attic.classList.remove('hidden');
    entry.style.opacity = '0';
    setTimeout(() => {
      entry.classList.add('hidden');
      entry.classList.remove('climbing');
      entry.style.opacity = '1';

      const scroller = document.getElementById('panorama-scroll');
      if (scroller && scroller.scrollWidth > scroller.clientWidth) {
        scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) * 0.45;
      }
      // 다락방 입장 완료 후 첫 번째 핫스팟(또는 상단 클럽 배지)으로 접근성 안내
      const firstSpot = document.querySelector('#hotspots-layer .hotspot');
      if (firstSpot) firstSpot.focus({ preventScroll: true });
    }, 650);
  }

  Attic.logout = function (customMsg) {
    localStorage.removeItem(SESSION_KEY);
    Attic.session = null;
    Attic.data = null;
    stopAllAudio();
    document.getElementById('attic-screen').classList.add('hidden');
    const entry = document.getElementById('entry-screen');
    entry.classList.remove('hidden', 'climbing');
    entry.style.opacity = '1';
    const msgEl = document.getElementById('entry-msg');
    if (msgEl) {
      msgEl.style.color = '#ffd485';
      msgEl.textContent = customMsg || '사다리를 내려와 다락방 문을 닫았습니다.';
    }
    const codeInput = document.getElementById('access-code-input');
    if (codeInput) codeInput.focus();
  };

  function renderHudAndRoomState() {
    const d = Attic.data;
    if (!d) return;

    const cfg = d.config || {};
    const me = d.me || {};
    const myMember = (d.members || []).find((m) => m.uid === me.uid);
    const goalPts = Number(cfg.goalRewardPoints || 1000);
    const myPts = myMember ? Number(myMember.seasonPoints || 0) : 0;

    document.getElementById('hud-club-name').textContent = cfg.clubName || CFG.CLUB_TITLE || '다락방 북클럽';
    document.getElementById('hud-season-badge').textContent = cfg.currentSeason || '1기';
    document.getElementById('hud-nickname').textContent =
      (me.role === 'ADMIN' ? '👑 ' : me.role === 'DORMANT' ? '🕰️ ' : '📖 ') + (me.nickname || '독서가');
    document.getElementById('hud-points').textContent =
      me.role === 'ADMIN' ? `모임합산 ${d.clubTotalSeasonPoints || 0}P` : `${myPts} / ${goalPts}P`;

    const pct = me.role === 'ADMIN' ? 100 : Math.min(100, Math.round((myPts / goalPts) * 100));
    document.getElementById('hud-point-fill').style.width = pct + '%';

    const isAdmin = me.role === 'ADMIN';
    document.getElementById('btn-edit-hotspots').classList.toggle('hidden', !isAdmin);
    document.getElementById('btn-admin-drawer').classList.toggle('hidden', !isAdmin);

    updateLiveMeetingButton(d);
    updateStoveStage(d);
  }

  function updateLiveMeetingButton(d) {
    const btn = document.getElementById('btn-live-meeting');
    if (!btn) return;
    const cfg = d.config || {};
    const meetUrl = String(cfg.meetingUrl || cfg.MEETING_URL || '').trim();
    const meetMode = String(cfg.meetingMode || cfg.MEETING_MODE || 'AUTO').trim().toUpperCase();

    const now = new Date();
    const todayStr =
      now.getFullYear() +
      '-' +
      String(now.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(now.getDate()).padStart(2, '0');

    const isBooktalkToday =
      (d.books || []).some((b) => b.booktalkDate === todayStr) ||
      (d.schedules || []).some((s) => s.eventDate === todayStr && String(s.title).indexOf('북토크') !== -1);

    let show = false;
    if (meetUrl) {
      if (meetMode === 'ON' || meetMode === 'ALWAYS') show = true;
      else if (meetMode === 'OFF') show = false;
      else show = isBooktalkToday;
    }

    btn.classList.toggle('hidden', !show);
    btn.onclick = () => {
      window.open(meetUrl, '_blank', 'noopener,noreferrer');
    };
  }

  function updateStoveStage(d) {
    const total = Number(d.clubTotalSeasonPoints || 0);
    const th = (d.config && d.config.stoveThresholds) || [0, 500, 1200, 2500];
    let stage = 1;
    if (total >= th[3]) stage = 4;
    else if (total >= th[2]) stage = 3;
    else if (total >= th[1]) stage = 2;

    Attic.stoveStage = stage;
    const glow = document.getElementById('stove-ember-glow');
    const steam = document.getElementById('kettle-steam');
    if (glow) {
      const opacities = [0.28, 0.65, 0.88, 1.0];
      glow.style.opacity = String(opacities[stage - 1]);
    }
    if (steam) {
      steam.classList.toggle('boiling', stage >= 3);
    }
  }

  /* ================= 6. 실제 일출/일몰 천문 공식 & 12단계 조명·24절기·날씨 ================= */
  const REGION_KEY = 'ATTIC_REGION_V1';
  const REGIONS_KR = [
    { id: 'SEOUL',   name: '서울',      lat: 37.57, lon: 126.98 },
    { id: 'GYEONGGI',name: '경기·인천', lat: 37.45, lon: 126.70 },
    { id: 'GANGWON', name: '강원',      lat: 37.75, lon: 128.88 },
    { id: 'CHUNG',   name: '대전·충청', lat: 36.35, lon: 127.38 },
    { id: 'DAEGU',   name: '대구·경북', lat: 35.87, lon: 128.60 },
    { id: 'BUSAN',   name: '부산·경남', lat: 35.18, lon: 129.07 },
    { id: 'GWANGJU', name: '광주·전라', lat: 35.16, lon: 126.85 },
    { id: 'JEJU',    name: '제주',      lat: 33.50, lon: 126.53 }
  ];

  function getSelectedRegion() {
    const savedId = localStorage.getItem(REGION_KEY) || 'SEOUL';
    return REGIONS_KR.find((r) => r.id === savedId) || REGIONS_KR[0];
  }

  // 태양황경(15도 간격, 춘분=0도 기준)으로 정의한 24절기와 감성 엽서
  // 배열 순서는 황경 0도(춘분)부터 345도(경칩)까지 15도 단위입니다.
  const SOLAR_TERMS_BY_LON = [
    ['춘분', '낮과 밤의 길이가 나란해지는 날, 따스해진 다락방 햇살 아래 여유롭게 책갈피를 꽂아둡니다.'],       // 0°
    ['청명', '하늘이 맑고 투명하게 개인 날, 창문을 활짝 열고 봄바람과 함께 활자를 음미해 보세요.'],          // 15°
    ['곡우', '봄비가 내려 온 대지를 촉촉이 적시는 무렵, 마음에도 잔잔한 문장 하나가 스며듭니다.'],           // 30°
    ['입하', '신록이 우거지며 초여름의 기운이 일렁이는 때, 시원한 차 한 잔과 함께 독서하기 좋습니다.'],       // 45°
    ['소만', '햇볕이 풍성해지고 초목이 무성해지는 계절, 다락방 창가에도 초록빛 그늘이 깊어집니다.'],          // 60°
    ['망종', '부지런히 씨앗을 뿌리고 거두는 시기, 오늘 읽은 한 페이지가 마음속 작은 씨앗이 됩니다.'],         // 75°
    ['하지', '일 년 중 해가 가장 길게 머무는 날, 늦은 저녁까지 환한 창가에서 긴 이야기를 따라가 봅니다.'],     // 90°
    ['소서', '본격적인 여름 더위가 시작되는 무렵, 조용한 다락방 그늘에서 책 속으로 짧은 피서를 떠납니다.'],    // 105°
    ['대서', '여름이 가장 뜨겁게 타오르는 날, 시원한 빗소리 ASMR을 켜두고 문장 속에 잠시 쉬어가세요.'],       // 120°
    ['입추', '한낮의 열기 속에서도 저녁이면 서늘한 가을바람이 책장을 살짝 흔들고 지나갑니다.'],              // 135°
    ['처서', '더위가 물러가고 풀벌레 소리가 선명해지는 계절, 독서의 계절이 조용히 문을 엽니다.'],            // 150°
    ['백로', '밤사이 풀잎에 맑은 이슬이 맺히는 무렵, 깊어진 밤공기와 함께 사색에 잠기기 좋은 때입니다.'],     // 165°
    ['추분', '낮보다 밤이 조금씩 길어지기 시작하는 날, 스탠드 불빛 아래 책 읽는 시간이 더욱 달콤해집니다.'],   // 180°
    ['한로', '찬 이슬이 맺히고 단풍이 짙어지는 가을의 한복판, 따뜻한 홍차와 시집 한 권이 잘 어울립니다.'],    // 195°
    ['상강', '서리가 내리고 가을이 깊어가는 밤, 코타츠의 온기가 슬슬 그리워지는 계절입니다.'],               // 210°
    ['입동', '겨울의 문턱에 들어서는 날, 다락방 무쇠 화로에 첫 장작불을 지피고 둘러앉습니다.'],              // 225°
    ['소설', '살얼음이 얼고 첫눈 소식이 들려오는 무렵, 귤을 까먹으며 이야기 나누기 좋은 밤입니다.'],          // 240°
    ['대설', '창밖으로 함박눈이 소복이 쌓이는 계절, 화로 곁에서 두꺼운 소설 한 권에 푹 빠져보세요.'],         // 255°
    ['동지', '일 년 중 가장 긴 밤을 지나 다시 해가 길어지는 날, 긴 겨울밤을 따뜻한 문장들로 채워봅니다.'],     // 270°
    ['소한', '일 년 중 가장 매서운 추위가 찾아오는 무렵, 다락방 담요 속이 가장 아늑해지는 때입니다.'],        // 285°
    ['대한', '겨울의 마지막 큰 추위를 지나며, 얼음장 아래로 봄을 기다리는 문장들을 읽어 내려갑니다.'],        // 300°
    ['입춘', '찬 바람 끝자락에 봄기운이 스미기 시작하는 날, 새로운 책장을 설레는 마음으로 넘겨봅니다.'],      // 315°
    ['우수', '눈이 녹아 봄비가 된다는 절기, 창가를 적시는 빗소리와 함께 차분히 책 읽기 좋은 계절입니다.'],    // 330°
    ['경칩', '겨우내 움츠렸던 만물이 기지개를 켜듯, 잠들어 있던 생각들이 책 속에서 깨어납니다.']            // 345°
  ];

  // J2000.0 천문 역학 공식으로 실제 태양황경(0~360도)을 구해 매년 정확한 절기 판별
  function getSolarLongitude(date) {
    // KST(한국 시간) 당일 자정~현재 시각의 실제 UTC 밀리초를 율리우스일(JD)로 변환
    const jd = date.getTime() / 86400000 + 2440587.5;
    const n = jd - 2451545.0; // 2000년 1월 1일 12:00 TT 기준 경과일
    const rad = Math.PI / 180;

    // 평균 황경(L)과 평균 근점이각(g)
    const L = (280.460 + 0.9856474 * n) % 360;
    const g = ((357.528 + 0.9856003 * n) % 360) * rad;

    // 타원 궤도 보정(중심차)을 반영한 실제 태양황경(lambda)
    let lambda = L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g);
    lambda = ((lambda % 360) + 360) % 360;
    return lambda;
  }

  function getCurrentSolarTermObj(date) {
    // 한국 달력은 '절입 시각이 속한 날짜(KST 기준 그날 23:59:59 전까지 진입하면 당일이 절기)' 기준이므로
    // 당일 KST 23:59 기준으로 태양황경을 체크하면 달력 날짜와 오차 없이 일치합니다.
    const kstEndOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59);
    const lon = getSolarLongitude(kstEndOfDay);
    const idx = Math.floor(lon / 15) % 24;
    const picked = SOLAR_TERMS_BY_LON[idx];
    return { name: picked[0], desc: picked[1] };
  }
  function computeSunriseSunset(date, latDeg, lonDeg) {
    const start = new Date(date.getFullYear(), 0, 0);
    const dayOfYear = Math.floor((date - start) / 86400000);
    const rad = Math.PI / 180;
    const decl = 23.44 * Math.sin(((360 / 365) * (dayOfYear - 81)) * rad);
    const latRad = (latDeg || 37.57) * rad;
    const declRad = decl * rad;
    const cosH = -Math.tan(latRad) * Math.tan(declRad);
    const clamped = Math.max(-0.95, Math.min(0.95, cosH));
    const hourAngleDeg = Math.acos(clamped) / rad;
    const halfDayHours = hourAngleDeg / 15;
    // 한국 표준시(동경 135도) 대비 지역 경도 보정 반영 (서울 126.98도 -> 남중 약 12.53시, 부산 129.07도 -> 약 12.40시)
    const lon = lonDeg || 126.98;
    const solarNoon = 12 + (135 - lon) / 15;
    return {
      sunrise: solarNoon - halfDayHours,
      sunset: solarNoon + halfDayHours
    };
  }

  const STAGES_12 = [
    { name: '깊은 밤',   icon: '🌌', sky: '#111936', amb: 'rgba(14, 18, 38, 0.42)', sun: 0.0,  lamps: 1.00 },
    { name: '새벽 여명', icon: '🌘', sky: '#252958', amb: 'rgba(28, 26, 58, 0.32)', sun: 0.0,  lamps: 0.80 },
    { name: '일출',     icon: '🌅', sky: '#e88b6b', amb: 'rgba(120, 62, 45, 0.16)', sun: 0.25, lamps: 0.35 },
    { name: '이른 아침', icon: '🌤️', sky: '#9ec5e8', amb: 'rgba(60, 85, 110, 0.08)', sun: 0.38, lamps: 0.0  },
    { name: '아침',     icon: '☀️', sky: '#b8dff5', amb: 'rgba(255,245,220, 0.03)', sun: 0.48, lamps: 0.0  },
    { name: '오전',     icon: '☀️', sky: '#cceaff', amb: 'rgba(255,250,235, 0.01)', sun: 0.55, lamps: 0.0  },
    { name: '정오',     icon: '🌞', sky: '#dff2ff', amb: 'rgba(255,255,245, 0.00)', sun: 0.62, lamps: 0.0  },
    { name: '오후',     icon: '🌤️', sky: '#ffeec9', amb: 'rgba(160,115, 60, 0.06)', sun: 0.52, lamps: 0.0  },
    { name: '늦은 오후', icon: '🌇', sky: '#ffd194', amb: 'rgba(155, 95, 45, 0.13)', sun: 0.44, lamps: 0.20 },
    { name: '골든 아워', icon: '🌇', sky: '#f59856', amb: 'rgba(165, 78, 30, 0.20)', sun: 0.36, lamps: 0.50 },
    { name: '붉은 노을', icon: '🌆', sky: '#c94f5d', amb: 'rgba(95,  35, 48, 0.28)', sun: 0.16, lamps: 0.78 },
    { name: '황혼과 밤', icon: '🌙', sky: '#1b224a', amb: 'rgba(18,  22, 46, 0.36)', sun: 0.0,  lamps: 0.95 }
  ];

  function detectStageFromRealClock(now, sr, ss) {
    const h = now.getHours() + now.getMinutes() / 60;
    const daySpan = ss - sr;
    if (h < sr - 1.0) return 0;
    if (h < sr - 0.25) return 1;
    if (h < sr + 0.55) return 2;
    if (h < sr + daySpan * 0.18) return 3;
    if (h < sr + daySpan * 0.34) return 4;
    if (h < sr + daySpan * 0.46) return 5;
    if (h < sr + daySpan * 0.60) return 6;
    if (h < sr + daySpan * 0.76) return 7;
    if (h < ss - 1.1) return 8;
    if (h < ss - 0.25) return 9;
    if (h < ss + 0.55) return 10;
    if (h < ss + 2.2) return 11;
    return 0;
  }

  Attic.applyEnvironment = function () {
    const now = new Date();
    const region = getSelectedRegion();
    const sun = computeSunriseSunset(now, region.lat, region.lon);
    const termObj = getCurrentSolarTermObj(now);

    Attic.env.regionName = region.name;
    Attic.env.sunriseHour = sun.sunrise;
    Attic.env.sunsetHour = sun.sunset;
    Attic.env.solarTerm = termObj.name;
    Attic.env.solarDesc = termObj.desc;

    if (Attic.env.autoMode) {
      Attic.env.stageIndex = detectStageFromRealClock(now, sun.sunrise, sun.sunset);
    }

    const st = STAGES_12[Attic.env.stageIndex] || STAGES_12[0];
    const maxSun = (CFG.AMBIENCE && CFG.AMBIENCE.DAY_SUNBEAM_OPACITY) || 0.48;

    const winSky = document.getElementById('fx-window-sky');
    const sunbeams = document.getElementById('fx-sunbeams');
    const ambient = document.getElementById('fx-ambient');
    const lamps = document.getElementById('fx-night-lamps');
    const hudText = document.getElementById('hud-solar-text');

    if (winSky) winSky.style.background = st.sky;
    if (ambient) ambient.style.background = st.amb;
    if (sunbeams) sunbeams.style.opacity = String((st.sun / 0.62) * maxSun);
    if (lamps) lamps.style.opacity = String(st.lamps);

    const skyBackdrop = document.getElementById('fx-sky-backdrop');
    const isCutout = CFG.IMAGES && CFG.IMAGES.WINDOW_TRANSPARENT_PNG;
    if (skyBackdrop) skyBackdrop.style.background = st.sky;
    if (winSky) {
      winSky.style.background = st.sky;
      winSky.style.opacity = isCutout ? '0' : (st.lamps > 0.4 ? '0.45' : '0.18');
    }

    const entryImg = document.getElementById('entry-bg-img');
    if (entryImg && !document.getElementById('entry-screen').classList.contains('climbing')) {
      entryImg.style.filter = st.lamps > 0.5 ? 'brightness(0.92) sepia(0.12)' : 'brightness(1.04)';
    }

    const weatherIcon = Attic.env.weather === 'RAIN' ? ' · 🌧️비' : Attic.env.weather === 'SNOW' ? ' · ❄️눈' : '';
    if (hudText) {
      hudText.textContent = `${st.icon} ${st.name} · ${Attic.env.solarTerm}${weatherIcon}`;
    }
  };

  function initWeatherCanvas() {
    const cvs = document.getElementById('fx-weather-canvas');
    if (!cvs) return;
    const ctx = cvs.getContext('2d');
    const drops = Array.from({ length: 55 }, () => ({
      x: Math.random(),
      y: Math.random(),
      s: 0.4 + Math.random() * 0.8
    }));

    cvs.width = 640;
    cvs.height = 360;

    function draw() {
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      const w = Attic.env.weather;
      if (w === 'RAIN' || w === 'SNOW') {
        ctx.save();
        ctx.beginPath();
        ctx.rect(cvs.width * 0.458, cvs.height * 0.175, cvs.width * 0.195, cvs.height * 0.34);
        ctx.clip();

        drops.forEach((p) => {
          const px = cvs.width * (0.458 + p.x * 0.195);
          const py = cvs.height * (0.175 + p.y * 0.34);
          if (w === 'RAIN') {
            ctx.strokeStyle = 'rgba(210, 232, 255, 0.55)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px - 2, py + 9 * p.s);
            ctx.stroke();
            p.y += 0.028 * p.s;
          } else {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
            ctx.beginPath();
            ctx.arc(px + Math.sin(p.y * 12) * 3, py, 1.8 * p.s, 0, Math.PI * 2);
            ctx.fill();
            p.y += 0.007 * p.s;
          }
          if (p.y > 1) { p.y = 0; p.x = Math.random(); }
        });
        ctx.restore();
      }
      requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
  }

  function openTimeWeatherDialModal() {
    const fmtHour = (dec) => {
      const h = Math.floor(dec);
      const m = Math.round((dec - h) * 60);
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    };
    const curRegion = getSelectedRegion();
    const regionOpts = REGIONS_KR.map(
      (r) => `<option value="${r.id}" ${r.id === curRegion.id ? 'selected' : ''}>📍 ${r.name}</option>`
    ).join('');

    const stageBtns = STAGES_12.map(
      (s, idx) =>
        `<button class="tab-chip ${Attic.env.stageIndex === idx ? 'active' : ''}" aria-pressed="${Attic.env.stageIndex === idx}" data-stage="${idx}">${s.icon} ${idx + 1}. ${s.name}</button>`
    ).join('');

    Attic.openModal(
      '🌤️ 다락방 시간 · 24절기 · 창밖 날씨 다이얼',
      `<div>
        <!-- 24절기 감성 한 줄 엽서 & 내 지역 하늘 설정 -->
        <div style="background:#f5ebd9; border:1px solid #d8c3a3; border-left:4px solid #8c5d38; border-radius:12px; padding:14px 16px; margin-bottom:16px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:6px;">
            <span style="font-family:var(--serif); font-size:1.05rem; font-weight:700; color:#3a2416;">
              🍂 오늘의 절기 · [${Attic.env.solarTerm}]
            </span>
            <label style="font-size:0.8rem; color:var(--ink-sub); display:flex; align-items:center; gap:6px;">
              창밖 하늘 기준:
              <select id="dial-region-select" class="select-field" style="width:auto; padding:4px 10px; font-size:0.82rem;">
                ${regionOpts}
              </select>
            </label>
          </div>
          <p style="font-family:var(--serif); font-size:0.92rem; color:#4f3826; line-height:1.6; margin-bottom:8px;">
            “${Attic.env.solarDesc || ''}”
          </p>
          <div style="font-size:0.8rem; color:var(--ink-sub);">
            <strong>${curRegion.name}</strong> 기준 오늘 일출 <strong>${fmtHour(Attic.env.sunriseHour)}</strong> · 일몰 <strong>${fmtHour(Attic.env.sunsetHour)}</strong>
          </div>
        </div>

        <div style="margin-bottom:14px;">
          <strong>12단계 광원 & 그림자 미리보기</strong>
          <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:8px;" id="dial-stage-list">${stageBtns}</div>
        </div>
        <div style="margin-bottom:16px;">
          <strong>창밖 날씨 연출</strong>
          <div style="display:flex; gap:8px; margin-top:8px;" id="dial-weather-list">
            <button class="tab-chip ${Attic.env.weather === 'CLEAR' ? 'active' : ''}" data-w="CLEAR">☀️ 맑음</button>
            <button class="tab-chip ${Attic.env.weather === 'RAIN' ? 'active' : ''}" data-w="RAIN">🌧️ 창가 여우비</button>
            <button class="tab-chip ${Attic.env.weather === 'SNOW' ? 'active' : ''}" data-w="SNOW">❄️ 함박눈</button>
          </div>
        </div>
        <button id="btn-reset-realtime" class="btn-primary">🕒 실제 현재 시각으로 자동 동기화 복귀</button>
      </div>`
    );

    document.getElementById('dial-region-select').addEventListener('change', (e) => {
      localStorage.setItem(REGION_KEY, e.target.value);
      Attic.applyEnvironment();
      openTimeWeatherDialModal();
      Attic.toast(`${getSelectedRegion().name} 하늘의 일출·일몰 시각으로 맞추었습니다.`);
    });

    document.getElementById('dial-stage-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-stage]');
      if (!b) return;
      Attic.env.autoMode = false;
      Attic.env.stageIndex = Number(b.dataset.stage);
      Attic.applyEnvironment();
      openTimeWeatherDialModal();
    });

    document.getElementById('dial-weather-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-w]');
      if (!b) return;
      Attic.env.weather = b.dataset.w;
      Attic.applyEnvironment();
      openTimeWeatherDialModal();
    });

    document.getElementById('btn-reset-realtime').addEventListener('click', () => {
      Attic.env.autoMode = true;
      Attic.env.weather = 'CLEAR';
      Attic.applyEnvironment();
      Attic.toast('실제 태양 시각과 동기화되었습니다.');
      Attic.closeModal();
    });
  }

/* ================= 7. 빈티지 진공관 라디오 4채널 & ASMR 믹서 (사운드 보강판) ================= */
  const SYNTH_CHANNELS = [
    {
      // Ch 1. 다락방 Lo-Fi 독서 음악 (따뜻한 메이저7 & 멜로디)
      tempoMs: 2400,
      wave: 'triangle',
      chords: [
        [261.63, 329.63, 392.00, 493.88], // Cmaj7
        [220.00, 261.63, 329.63, 392.00], // Am7
        [174.61, 220.00, 261.63, 349.23], // Fmaj7
        [196.00, 246.94, 293.66, 349.23]  // G7
      ],
      melody: [523.25, 587.33, 659.25, 587.33, 523.25, 493.88, 440.00, 392.00]
    },
    {
      // Ch 2. 창가 빗소리와 어쿠스틱 (차분한 서정적 진행)
      tempoMs: 2800,
      wave: 'sine',
      chords: [
        [293.66, 369.99, 440.00, 554.37], // Dmaj7
        [246.94, 293.66, 369.99, 440.00], // Bm7
        [196.00, 246.94, 293.66, 369.99], // Gmaj7
        [220.00, 277.18, 329.63, 392.00]  // A7
      ],
      melody: [587.33, 659.25, 739.99, 659.25, 587.33, 554.37, 493.88, 440.00]
    },
    {
      // Ch 3. 타닥타닥 화로 장작과 피아노 (포근한 왈츠풍 톤)
      tempoMs: 2600,
      wave: 'triangle',
      chords: [
        [233.08, 293.66, 349.23, 440.00], // Bbmaj7
        [196.00, 233.08, 293.66, 349.23], // Gm7
        [155.56, 196.00, 233.08, 293.66], // Ebmaj7
        [174.61, 220.00, 261.63, 349.23]  // F7
      ],
      melody: [466.16, 523.25, 587.33, 698.46, 587.33, 523.25, 466.16, 440.00]
    },
    {
      // Ch 4. 심야 빈티지 재즈 라디오 (깊은 마이너 나인 화성)
      tempoMs: 3000,
      wave: 'sine',
      chords: [
        [220.00, 261.63, 329.63, 392.00], // Am7
        [146.83, 220.00, 261.63, 349.23], // Dm7
        [196.00, 246.94, 293.66, 349.23], // G7
        [164.81, 207.65, 246.94, 329.63]  // E7
      ],
      melody: [440.00, 523.25, 493.88, 440.00, 392.00, 349.23, 329.63, 293.66]
    }
  ];

  // 주파수 맞출 때 짧은 아날로그 다이얼 클릭음
  function playRadioTuningClick(ctx) {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.06);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  async function startRadioChannel(chIdx) {
    stopRadioOnly();
    const ctx = ensureAudioCtx();
    if (ctx && ctx.state === 'suspended') {
      try { await ctx.resume(); } catch (_) {}
    }

    Attic.audio.channelIdx = chIdx;
    Attic.audio.radioPlaying = true;
    if (typeof updateRadioVisualFx === 'function') updateRadioVisualFx();

    if (ctx) {
      Attic.audio.masterGain.gain.value = Attic.audio.volume;
      playRadioTuningClick(ctx);
    }

    const channels = (Attic.data && Attic.data.config && Attic.data.config.bgmChannels) || [];
    const ch = channels[chIdx] || {};
    const customUrl = String(ch.url || '').trim();

    // 시트 Config에 외부 MP3 / 인터넷 라디오 스트림 URL이 입력되어 있으면 우선 재생
    if (customUrl) {
      const audio = new Audio();
      audio.crossOrigin = 'anonymous';
      audio.src = customUrl;
      audio.loop = true;
      audio.volume = Attic.audio.volume;
      Attic.audio.extAudio = audio;
      try {
        await audio.play();
        return;
      } catch (_) {
        Attic.toast('외부 스트림 연결이 지연되어 다락방 내장 진공관 연주로 전환합니다.');
        Attic.audio.extAudio = null;
      }
    }

    // 내장 로파이 일렉트릭 피아노(EP) + 잔잔한 아르페지오 멜로디 연주
    if (!ctx) return;
    let step = 0;
    const preset = SYNTH_CHANNELS[chIdx % SYNTH_CHANNELS.length];
    const durSec = preset.tempoMs / 1000;

    const playBar = () => {
      if (!Attic.audio.radioPlaying) return;
      const now = ctx.currentTime;
      const notes = preset.chords[step % preset.chords.length];
      const melNote = preset.melody[step % preset.melody.length];
      const melNote2 = preset.melody[(step + 3) % preset.melody.length];
      step++;

      // 따뜻한 로우패스 필터로 진공관 음색 구현
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1150, now);
      filter.connect(Attic.audio.masterGain);

      // 1) 화음 패드 (부드럽게 아르페지오로 펼쳐치기)
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const startAt = now + i * 0.07;
        osc.type = preset.wave;
        osc.frequency.setValueAtTime(freq, startAt);

        g.gain.setValueAtTime(0.001, startAt);
        g.gain.linearRampToValueAtTime(0.16, startAt + 0.18);
        g.gain.exponentialRampToValueAtTime(0.015, startAt + durSec * 0.95);
        g.gain.exponentialRampToValueAtTime(0.0008, startAt + durSec + 0.3);

        osc.connect(g).connect(filter);
        osc.start(startAt);
        osc.stop(startAt + durSec + 0.35);
      });

      // 2) 잔잔한 오르골/EP 상단 멜로디 두 음
      [
        { f: melNote, delay: 0.35 },
        { f: melNote2, delay: durSec * 0.55 }
      ].forEach((m) => {
        const mOsc = ctx.createOscillator();
        const mGain = ctx.createGain();
        const t0 = now + m.delay;
        mOsc.type = 'sine';
        mOsc.frequency.setValueAtTime(m.f, t0);
        mGain.gain.setValueAtTime(0.001, t0);
        mGain.gain.linearRampToValueAtTime(0.14, t0 + 0.05);
        mGain.gain.exponentialRampToValueAtTime(0.001, t0 + 1.25);
        mOsc.connect(mGain).connect(filter);
        mOsc.start(t0);
        mOsc.stop(t0 + 1.3);
      });
    };

    playBar();
    Attic.audio.synthTimer = setInterval(playBar, preset.tempoMs);
  }

  function stopRadioOnly() {
    Attic.audio.radioPlaying = false;
    if (Attic.audio.synthTimer) {
      clearInterval(Attic.audio.synthTimer);
      Attic.audio.synthTimer = null;
    }
    if (Attic.audio.extAudio) {
      Attic.audio.extAudio.pause();
      Attic.audio.extAudio = null;
    }
    if (typeof updateRadioVisualFx === 'function') updateRadioVisualFx();
  }

  function toggleAsmr(kind, turnOn) {
    const ctx = ensureAudioCtx();
    if (!ctx) return;
    const item = Attic.audio.asmr[kind];
    if (!item) return;

    if (!turnOn) {
      item.on = false;
      if (item.node) { try { item.node.stop(); } catch (_) {} item.node.disconnect(); item.node = null; }
      if (item.lfo) { try { item.lfo.stop(); } catch (_) {} item.lfo.disconnect(); item.lfo = null; }
      if (item.timer) { clearInterval(item.timer); item.timer = null; }
      if (typeof updateRadioVisualFx === 'function') updateRadioVisualFx();
      return;
    }

    if (item.on) return;
    item.on = true;
    const gain = ctx.createGain();
    gain.gain.value = item.vol;
    gain.connect(ctx.destination);
    item.gain = gain;

    if (kind === 'rain') {
      const bufSize = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const out = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < bufSize; i++) {
        const w = Math.random() * 2 - 1;
        out[i] = ((last + 0.06 * w) / 1.06) * 2.4;
        last = out[i] / 2.4;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1100;
      src.connect(filter).connect(gain);
      src.start();
      item.node = src;
    } else if (kind === 'fire') {
      item.timer = setInterval(() => {
        if (!item.on) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(120 + Math.random() * 320, now);
        g.gain.setValueAtTime(item.vol * 0.28, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
        osc.connect(g).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.06);
      }, 170);
    } else if (kind === 'purr') {
      // 일반 스피커에서도 따뜻한 진동음이 잘 들리도록 triangle 배음(65Hz) + 호흡 LFO 적용
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 58;
      filter.type = 'lowpass';
      filter.frequency.value = 190;
      lfo.frequency.value = 1.8;
      lfoGain.gain.value = 0.22;
      gain.gain.value = 0.28;
      lfo.connect(lfoGain).connect(gain.gain);
      osc.connect(filter).connect(gain);
      osc.start();
      lfo.start();
      item.node = osc;
      item.lfo = lfo;
    }
    if (typeof updateRadioVisualFx === 'function') updateRadioVisualFx();
  }

  function stopAllAudio() {
    stopRadioOnly();
    ['rain', 'fire', 'purr'].forEach((k) => toggleAsmr(k, false));
  }

  function updateRadioVisualFx() {
    const fx = document.getElementById('radio-live-fx');
    if (!fx) return;
    const anyAsmr =
      Attic.audio.asmr.rain.on || Attic.audio.asmr.fire.on || Attic.audio.asmr.purr.on;
    fx.classList.toggle('playing', Boolean(Attic.audio.radioPlaying || anyAsmr));
  }

  Attic.openRadioModal = function () {
    const channels = (Attic.data && Attic.data.config && Attic.data.config.bgmChannels) || [
      { title: 'Ch 1. 다락방 Lo-Fi 독서 음악' },
      { title: 'Ch 2. 창가 빗소리와 어쿠스틱' },
      { title: 'Ch 3. 타닥타닥 화로 장작과 피아노' },
      { title: 'Ch 4. 심야 빈티지 재즈 라디오' }
    ];

    const chHtml = channels.map((c, idx) => {
      const active = Attic.audio.radioPlaying && Attic.audio.channelIdx === idx;
      return `<button class="tab-chip ${active ? 'active' : ''}" aria-pressed="${active}" data-ch="${idx}">
        ${active ? '🔊 ' : '📻 '} ${c.title || '채널 ' + (idx + 1)}
      </button>`;
    }).join('');

    Attic.openModal(
      '📻 다락방 진공관 라디오 & 환경음(ASMR) 믹서',
      `<div>
        <div style="background:#261810; color:#ffe6bc; padding:16px; border-radius:14px; margin-bottom:16px; border:2px solid #8c5d38;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
            <strong>주파수 채널 선택</strong>
            <button id="btn-radio-stop" class="btn-outline" style="padding:4px 10px;">전원 끄기</button>
          </div>
          <div id="radio-ch-group" style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:12px;">${chHtml}</div>
          <label style="font-size:0.84rem;">라디오 음량:
            <input id="radio-vol-slider" type="range" min="0" max="1" step="0.05" value="${Attic.audio.volume}" aria-label="라디오 음량 조절" style="vertical-align:middle; width:160px;" />
          </label>
        </div>

        <h4 style="margin-bottom:8px;">🕯️ 다락방 공간 ASMR 동시 켜기</h4>
        <div style="display:grid; gap:10px;">
          <label style="display:flex; align-items:center; gap:10px;">
            <input type="checkbox" data-asmr="rain" ${Attic.audio.asmr.rain.on ? 'checked' : ''} /> 🌧️ 창가 투두둑 빗소리
          </label>
          <label style="display:flex; align-items:center; gap:10px;">
            <input type="checkbox" data-asmr="fire" ${Attic.audio.asmr.fire.on ? 'checked' : ''} /> 🔥 무쇠 화로 타닥타닥 장작 소리
          </label>
          <label style="display:flex; align-items:center; gap:10px;">
            <input type="checkbox" data-asmr="purr" ${Attic.audio.asmr.purr.on ? 'checked' : ''} /> 🐈 삼색이 고양이 골골송
          </label>
        </div>
      </div>`
    );

    document.getElementById('radio-ch-group').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ch]');
      if (!b) return;
      startRadioChannel(Number(b.dataset.ch));
      Attic.openRadioModal();
    });

    document.getElementById('btn-radio-stop').addEventListener('click', () => {
      stopRadioOnly();
      Attic.openRadioModal();
    });

    document.getElementById('radio-vol-slider').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      Attic.audio.volume = v;
      if (Attic.audio.masterGain) Attic.audio.masterGain.gain.value = v;
      if (Attic.audio.extAudio) Attic.audio.extAudio.volume = v;
    });

    document.querySelectorAll('[data-asmr]').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        toggleAsmr(e.target.dataset.asmr, e.target.checked);
      });
    });
  };

  /* ================= 8. 접근성 핫스팟 배치 & 클럽장 드래그 위치 편집기 & 라우팅 ================= */
  function buildHotspots() {
    const layer = document.getElementById('hotspots-layer');
    const stage = document.getElementById('room-stage');
    if (!layer || !stage) return;
    layer.innerHTML = '';

    const spots = CFG.HOTSPOTS || {};
    Object.keys(spots).forEach((key) => {
      const s = spots[key];
      const div = document.createElement('div');
      div.className = 'hotspot';
      div.dataset.spotKey = key;
      div.setAttribute('role', 'button');
      div.setAttribute('tabindex', '0');
      div.setAttribute('aria-label', s.label || key);
      div.style.left = s.left + '%';
      div.style.top = s.top + '%';
      div.style.width = s.width + '%';
      div.style.height = s.height + '%';
      div.innerHTML = `<span class="hotspot-badge" aria-hidden="true">${s.icon || ''} ${s.label}</span>`;

      let dragging = false;
      let moved = false;
      let startX = 0, startY = 0, origL = s.left, origT = s.top;

      div.addEventListener('pointerdown', (e) => {
        if (!Attic.editMode) return;
        dragging = true;
        moved = false;
        startX = e.clientX;
        startY = e.clientY;
        origL = s.left;
        origT = s.top;
        div.setPointerCapture(e.pointerId);
        e.stopPropagation();
      });

      div.addEventListener('pointermove', (e) => {
        if (!dragging || !Attic.editMode) return;
        const rect = stage.getBoundingClientRect();
        const dxPct = ((e.clientX - startX) / rect.width) * 100;
        const dyPct = ((e.clientY - startY) / rect.height) * 100;
        if (Math.abs(dxPct) > 0.2 || Math.abs(dyPct) > 0.2) moved = true;
        s.left = Number(Math.max(2, Math.min(98, origL + dxPct)).toFixed(1));
        s.top = Number(Math.max(2, Math.min(98, origT + dyPct)).toFixed(1));
        div.style.left = s.left + '%';
        div.style.top = s.top + '%';
      });

      div.addEventListener('pointerup', () => { dragging = false; });

      div.addEventListener('click', () => {
        if (Attic.editMode) {
          if (!moved) showHotspotCopyModal();
          return;
        }
        Attic.handleSpotClick(key);
      });

      // 키보드(스크린 리더) Enter / Space 탐색 지원
      div.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (Attic.editMode) {
            showHotspotCopyModal();
          } else {
            Attic.handleSpotClick(key);
          }
        }
      });

      layer.appendChild(div);
    });

    syncOverlayCoords();
  }

  function syncOverlayCoords() {
    const spots = CFG.HOTSPOTS || {};
    const catBubble = document.getElementById('cat-pose-bubble');
    if (catBubble && spots.cat) {
      catBubble.style.left = spots.cat.left + '%';
      catBubble.style.top = (spots.cat.top - spots.cat.height * 0.55) + '%';
    }
    const stoveFx = document.getElementById('stove-live-fx');
    if (stoveFx && spots.stove) {
      stoveFx.style.left = spots.stove.left + '%';
      stoveFx.style.top = spots.stove.top + '%';
      stoveFx.style.width = spots.stove.width + '%';
      stoveFx.style.height = spots.stove.height + '%';
    }
  }

  function showHotspotCopyModal() {
    const code = 'HOTSPOTS: ' + JSON.stringify(CFG.HOTSPOTS, null, 2);
    Attic.openModal(
      '📐 수정된 핫스팟 % 좌표 코드',
      `<p style="margin-bottom:10px;">드래그해서 맞춘 좌표입니다. 복사해서 <code>settings.js</code>의 <code>HOTSPOTS</code> 부분에 덮어씌우면 영구 반영됩니다.</p>
       <textarea class="textarea-field" rows="12" aria-label="핫스팟 좌표 설정 코드" readonly>${code}</textarea>
       <button id="btn-copy-spots" class="btn-primary" style="margin-top:10px;">📋 좌표 코드 복사하기</button>`
    );
    document.getElementById('btn-copy-spots').onclick = () => {
      navigator.clipboard.writeText(code);
      Attic.toast('HOTSPOTS 좌표 코드가 클립보드에 복사되었습니다!');
    };
  }

  Attic.handleSpotClick = function (spotKey) {
    if (spotKey === 'radio') return Attic.openRadioModal();

    if (spotKey === 'tangerine') {
      Attic.peeledTangerines++;
      return Attic.toast(`🍊 코타츠 위 달콤한 귤을 ${Attic.peeledTangerines}개째 까먹었습니다!`);
    }

    if (spotKey === 'stove') {
      const total = (Attic.data && Attic.data.clubTotalSeasonPoints) || 0;
      const stageDesc = [
        '1단계: 잔잔한 숯불이 온기를 머금고 있습니다.',
        '2단계: 타닥타닥 장작불이 활기차게 타오릅니다!',
        '3단계: 무쇠 주전자에 물이 보글보글 끓어 하얀 김이 피어오릅니다!',
        '4단계: 만찬 달성! 다락방 가득 따뜻한 차와 군고구마 향기가 퍼집니다!'
      ];
      return Attic.openModal(
        '🔥 다락방 협동 무쇠 화로 & 주전자',
        `<div style="text-align:center; padding:12px;">
          <div style="font-size:3rem; margin-bottom:8px;" aria-hidden="true">${Attic.stoveStage >= 3 ? '🫖🔥' : '🔥'}</div>
          <h3 style="margin-bottom:8px;">현재 모임 합산 포인트: ${total}P</h3>
          <p style="color:var(--ink-sub); margin-bottom:14px;">${stageDesc[(Attic.stoveStage || 1) - 1]}</p>
        </div>`
      );
    }

    if (spotKey === 'ladderOut') {
      if (confirm('사다리를 타고 내려가 다락방을 나서시겠습니까? (로그아웃)')) {
        Attic.logout();
      }
      return;
    }

    if (spotKey === 'cat') {
      Attic.playCatMeow();
      cycleCatPose();
    }

    if (window.AtticFeatures && typeof window.AtticFeatures.openSpot === 'function') {
      window.AtticFeatures.openSpot(spotKey);
    } else {
      Attic.openModal(
        '🕯️ 다락방 공간 준비 중',
        `<p>기능 파일(<code>app-features.js</code>)이 확인되지 않았습니다.</p>`
      );
    }
  };

  /* ================= 9. 삼색이 고양이 6포즈 순환 & 출석 인증 팝업 ================= */
  function cycleCatPose() {
    Attic.cat.poseIndex = (Attic.cat.poseIndex + 1) % Attic.cat.poses.length;
    const bubble = document.getElementById('cat-pose-bubble');
    if (bubble) bubble.textContent = Attic.cat.poses[Attic.cat.poseIndex];
  }

  function openAttendanceModal() {
    Attic.openModal(
      '☕ 북토크 모임 출석 인증 (+50P)',
      `<div style="max-width:420px; margin:0 auto; text-align:center;">
        <p style="margin-bottom:14px; color:var(--ink-sub);">오늘 북토크 모임에서 클럽장님이 알려준 출석 암호를 입력하면 이달의 출석 보충 포인트(+50P)가 적립됩니다.</p>
        <input id="inp-attend-code" class="input-field" aria-label="북토크 출석 암호 입력" placeholder="출석 암호 입력 (예: ATTEND_01)" style="text-align:center; margin-bottom:12px;" />
        <button id="btn-submit-attend" class="btn-primary" style="width:100%;">출석 도장 찍기</button>
      </div>`
    );
    document.getElementById('btn-submit-attend').onclick = async () => {
      const code = document.getElementById('inp-attend-code').value.trim();
      if (!code) return Attic.toast('출석 암호를 입력해 주세요.');
      try {
        const res = await Attic.api('CHECK_ATTENDANCE', { attendanceCode: code });
        Attic.toast(res.message || '처리 완료');
        if (res.success) {
          await Attic.refreshAtticData();
          Attic.closeModal();
        }
      } catch (err) {
        Attic.toast(err.message);
      }
    };
  }

  /* ================= 10. 초기화 부트스트랩 ================= */
  function initApp() {
    if (CFG.IMAGES) {
      document.documentElement.style.setProperty('--bg-scale', String(CFG.IMAGES.BG_SCALE || 1.045));
      if (CFG.IMAGES.ENTRY_BG) document.getElementById('entry-bg-img').src = CFG.IMAGES.ENTRY_BG;
      if (CFG.IMAGES.MAIN_BG) document.getElementById('room-bg-img').src = CFG.IMAGES.MAIN_BG;
    }
    if (CFG.CLUB_TITLE) {
      document.title = CFG.CLUB_TITLE;
      document.getElementById('entry-club-title').textContent = CFG.CLUB_TITLE;
    }

    initModalAccessibility();
    document.getElementById('modal-close').addEventListener('click', Attic.closeModal);
    initModalAccessibility();
    document.getElementById('modal-close').addEventListener('click', Attic.closeModal);

    // [수정] 입력창 텍스트 드래그 중 마우스가 팝업 밖으로 나가도 닫히지 않도록 시작점 검증
    const backdropEl = document.getElementById('modal-backdrop');
    let backdropDownOnSelf = false;
    backdropEl.addEventListener('pointerdown', (e) => {
      backdropDownOnSelf = (e.target === backdropEl);
    });
    backdropEl.addEventListener('click', (e) => {
      if (backdropDownOnSelf && e.target === backdropEl) {
        Attic.closeModal();
      }
      backdropDownOnSelf = false;
    });

    // [추가] 마우스로 버튼 클릭 시 남는 커서 깜빡임 즉시 해제 (키보드 Tab 접근성은 유지)
    document.addEventListener('click', (e) => {
      if (e.detail > 0) {
        const btn = e.target.closest('button');
        if (btn) btn.blur();
      }
    });

    document.getElementById('btn-time-dial').addEventListener('click', openTimeWeatherDialModal);

    document.getElementById('btn-time-dial').addEventListener('click', openTimeWeatherDialModal);
    document.getElementById('btn-attendance').addEventListener('click', openAttendanceModal);

    document.getElementById('btn-edit-hotspots').addEventListener('click', (e) => {
      Attic.editMode = !Attic.editMode;
      document.getElementById('room-stage').classList.toggle('edit-mode', Attic.editMode);
      e.currentTarget.textContent = Attic.editMode ? '✅ 위치 편집 완료(코드보기)' : '📐 위치 편집';
      if (Attic.editMode) {
        Attic.toast('점선 박스를 드래그해 그림 위치에 맞춘 뒤 상단 버튼을 다시 눌러 코드를 복사하세요.');
      } else {
        syncOverlayCoords();
        showHotspotCopyModal();
      }
    });

    document.getElementById('btn-admin-drawer').addEventListener('click', () => {
      if (window.AtticFeatures && typeof window.AtticFeatures.openAdminDrawer === 'function') {
        window.AtticFeatures.openAdminDrawer();
      } else {
        Attic.toast('app-features.js 파일을 확인해 주세요.');
      }
    });

    document.querySelectorAll('.dock-btn').forEach((btn) => {
      btn.addEventListener('click', () => Attic.handleSpotClick(btn.dataset.spot));
    });

    initPullCordEntry();
    buildHotspots();
    Attic.applyEnvironment();
    initWeatherCanvas();
    setInterval(Attic.applyEnvironment, 60000);
    const catSec = (CFG.AMBIENCE && CFG.AMBIENCE.CAT_POSE_INTERVAL_SEC) || 25;
    Attic.cat.timer = setInterval(cycleCatPose, catSec * 1000);

    const saved = localStorage.getItem(SESSION_KEY);
    if (saved) {
      try {
        Attic.session = JSON.parse(saved);
        Attic.refreshAtticData()
          .then(() => {
            document.getElementById('entry-screen').classList.add('hidden');
            document.getElementById('attic-screen').classList.remove('hidden');
          })
          .catch(() => localStorage.removeItem(SESSION_KEY));
      } catch (_) {
        localStorage.removeItem(SESSION_KEY);
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
})();
/**
 * [다락방 북클럽] Part C: 전체 독서 모임 기능 & 완독 티켓 & 클럽장 비밀 서랍 (app-features.js)
 * 1. 다락방 서가: 시즌 5권 큐레이션 + 교보/알라딘 링크 + 내 주변 동네 독립서점 찾기 + 멤버별 개인 책장 & 30종 소품
 * 2. 기차표 / 북갈피 스타일 완독 티켓 발급기 (고화질 PNG 다운로드 & 모바일 공유)
 * 3. 코타츠 폴라로이드 사진첩 (브라우저 자동 1080px 리사이징 압축 후 개인 구글 드라이브 DB 저장)
 * 4. 코르크 보드(북마크) / 펼쳐진 노트(독서 감상) / 창가 방명록 & 타임캡슐(모임날 개봉·완독 후 개봉)
 * 5. 삼색이 고양이 10문항 연속 팝업 퀴즈 (오답 무관 끝까지 완주 시 50P 자동 지급)
 * 6. 벽걸이 달력 (북토크 동그라미 일정 확대 보기) & 클럽장 전용 비밀 서랍 (노코드 통합 관리 패널)
 */
(function () {
  'use strict';

  const Attic = window.Attic;
  const CFG = window.ATTIC_CONFIG || {};

  // 보안 강화: 새로고침하거나 탭을 닫을 때 자동 로그인 세션을 비워 매번 사다리 암호로 입장하게 처리
  // (추후 자동 로그인을 켜고 싶으시면 settings.js에 KEEP_SESSION_ON_RELOAD: true 한 줄만 넣으시면 됩니다)
  if (!CFG.KEEP_SESSION_ON_RELOAD) {
    window.addEventListener('beforeunload', () => {
      localStorage.removeItem('ATTIC_BOOKCLUB_SESSION_V1');
    });
  }

  /* ================= 공통 유틸리티 ================= */
  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getBooks() {
    return (Attic.data && Attic.data.books) || [];
  }

  function getCurrentBook() {
    const books = getBooks();
    const curMonth = Number((Attic.data && Attic.data.config && Attic.data.config.currentMonthNo) || 1);
    return books.find((b) => Number(b.monthNo) === curMonth) || books[0] || null;
  }

  function getTrinketObj(trinketId) {
    const list = CFG.TRINKETS || [];
    const cleanId = String(trinketId || 'fountain_pen').trim();
    return list.find((t) => t.id.trim() === cleanId) || { id: 'fountain_pen', icon: '🖋️', name: '빈티지 만년필' };
  }

  // 책등 색상('배경색|글자색') 분리 및 밝기에 따른 자동 글자색 계산
  function getAutoContrastColor(hexBg) {
    const hex = String(hexBg || '#6b4423').replace('#', '');
    if (hex.length !== 6) return '#fff6e5';
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq >= 155 ? '#291b12' : '#fff6e5';
  }

  function parseSpineColors(spineColorStr) {
    const raw = String(spineColorStr || '#6b4423').trim();
    const parts = raw.split('|');
    const bg = parts[0] || '#6b4423';
    const fg = parts[1] || getAutoContrastColor(bg);
    return { bg: bg, fg: fg };
  }

  function renderBookSelectorHtml(selectedBookId, selectId) {
    const books = getBooks();
    if (!books.length) {
      return `<p style="color:var(--crimson); font-size:0.86rem;">※ 아직 등록된 시즌 선정 도서가 없습니다. 클럽장 비밀 서랍에서 도서를 등록해 주세요.</p>`;
    }
    const opts = books
      .slice()
      .sort((a, b) => a.monthNo - b.monthNo)
      .map(
        (b) =>
          `<option value="${esc(b.bookId)}" data-month="${b.monthNo}" ${
            b.bookId === selectedBookId ? 'selected' : ''
          }>[${b.monthNo}월차] ${esc(b.title)} - ${esc(b.author)}</option>`
      )
      .join('');
    return `<select id="${selectId}" class="select-field">${opts}</select>`;
  }

  // 스마트폰 고화질 사진(5~10MB)을 1080px JPEG(약 120~180KB)로 화질 손상 없이 자동 압축
  function compressImageFile(file, maxWidth, quality) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('이미지 파일을 읽을 수 없습니다.'));
      reader.onload = (ev) => {
        const img = new Image();
        img.onerror = () => reject(new Error('지원하지 않는 이미지 형식입니다.'));
        img.onload = () => {
          let w = img.width;
          let h = img.height;
          const limit = maxWidth || 1080;
          if (w > limit) {
            h = Math.round((h * limit) / w);
            w = limit;
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality || 0.8));
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // 멤버의 특정 도서 4대 미션 달성 현황 계산
  function getBookMissionStatus(memberUid, bookId) {
    const recs = ((Attic.data && Attic.data.records) || []).filter(
      (r) => r.memberUid === memberUid && r.bookId === bookId
    );
    const done = {
      BOOKMARK: recs.some((r) => r.type === 'BOOKMARK'),
      PHOTO: recs.some((r) => r.type === 'PHOTO'),
      QUIZ: recs.some((r) => r.type === 'QUIZ'),
      MEMO: recs.some((r) => r.type === 'MEMO')
    };
    done.count = [done.BOOKMARK, done.PHOTO, done.QUIZ, done.MEMO].filter(Boolean).length;
    done.all4 = done.count === 4;
    done.records = recs;
    return done;
  }

  /* ================= 1. 다락방 서가 (시즌 5권 + 독립서점 찾기 + 멤버별 책장 & 소품) ================= */
  function openBookshelfModal(defaultTab, targetUid) {
    const d = Attic.data || {};
    const books = (d.books || []).slice().sort((a, b) => a.monthNo - b.monthNo);
    const members = d.members || [];
    const me = d.me || {};
    const activeTab = defaultTab || 'OVERVIEW';

    const tabsHtml = `
      <div class="tabs-row" style="justify-content:space-between; align-items:center;">
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button class="tab-chip ${activeTab === 'OVERVIEW' ? 'active' : ''}" data-shelf-tab="OVERVIEW">🏛️ 다락방 전체 책장</button>
          <button class="tab-chip ${activeTab === 'SEASON' ? 'active' : ''}" data-shelf-tab="SEASON">🌟 이번 시즌 5권</button>
          <button class="tab-chip ${activeTab === 'MEMBERS' ? 'active' : ''}" data-shelf-tab="MEMBERS">🪵 멤버별 책장 (${members.length}칸)</button>
          <button class="tab-chip ${activeTab === 'MY_TRINKET' ? 'active' : ''}" data-shelf-tab="MY_TRINKET">🖋️ 내 소품 · 뱃지</button>
        </div>
        <button id="btn-Header-logout" class="btn-outline" style="font-size:0.78rem;">🪜 사다리 내려가기</button>
      </div>
      <div id="shelf-tab-content"></div>
    `;

    Attic.openModal('📚 다락방 원목 서가', tabsHtml);

    document.getElementById('btn-Header-logout').onclick = () => {
      Attic.closeModal();
      Attic.logout();
    };

    document.querySelectorAll('[data-shelf-tab]').forEach((btn) => {
      btn.onclick = () => openBookshelfModal(btn.dataset.shelfTab, targetUid);
    });

    const box = document.getElementById('shelf-tab-content');
    if (activeTab === 'OVERVIEW') renderGrandOverviewTab(box, books, members);
    else if (activeTab === 'SEASON') renderSeasonBooksTab(box, books);
    else if (activeTab === 'MEMBERS') renderMemberShelvesTab(box, members, books, targetUid || me.uid);
    else if (activeTab === 'MY_TRINKET') renderMyTrinketTab(box);
  }

  // [신규] 모든 사람의 책장 칸과 시즌 선반이 한눈에 보이는 큰 원목 책장 허브
  function renderGrandOverviewTab(container, books, members) {
    const seasonMiniSpines = books.length
      ? books.map((b) => {
          const sc = parseSpineColors(b.spineColor);
          return `<div style="
            width:34px; height:105px; background:${esc(sc.bg)}; color:${esc(sc.fg)};
            border-radius:4px 4px 2px 2px; padding:6px 3px; font-family:var(--serif);
            font-size:0.72rem; font-weight:700; writing-mode:vertical-rl;
            display:flex; align-items:center; justify-content:center; overflow:hidden;
            box-shadow:-2px 3px 6px rgba(0,0,0,0.35);
          " title="[${b.monthNo}월] ${esc(b.title)}">${esc(b.title.slice(0, 9))}</div>`;
        }).join('')
      : `<span style="color:#d8be9c; font-size:0.84rem;">아직 등록된 시즌 도서가 없습니다.</span>`;

    const cubbiesHtml = members.map((m) => {
      const trinket = getTrinketObj(m.trinketId);
      const miniSpines = books.map((b) => {
        const st = getBookMissionStatus(m.uid, b.bookId);
        if (st.count === 0) return '';
        const sc = parseSpineColors(b.spineColor);
        return `<div style="
          width:18px; height:68px; background:${esc(sc.bg)}; color:${esc(sc.fg)};
          border-radius:2px; font-size:0.55rem; display:flex; align-items:flex-start;
          justify-content:center; padding-top:3px; box-shadow:-1px 2px 4px rgba(0,0,0,0.4);
        " title="${esc(b.title)} (${st.count}/4)">${st.all4 ? '⭐' : ''}</div>`;
      }).join('');

      return `
        <div data-go-member="${esc(m.uid)}" style="
          background:linear-gradient(180deg, #3c2618 0%, #27170e 100%);
          border:3px solid #5a3b25; border-bottom:8px solid #1c1009; border-radius:10px;
          padding:11px 12px 9px; cursor:pointer; color:#ffeed4;
          display:flex; flex-direction:column; justify-content:space-between; min-height:138px;
          transition:transform 0.18s, border-color 0.18s;
        " onmouseover="this.style.transform='translateY(-3px)';this.style.borderColor='#e8a849'"
          onmouseout="this.style.transform='none';this.style.borderColor='#5a3b25'">
          <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.84rem;">
            <strong>${trinket.icon} ${esc(m.nickname)}</strong>
            <span style="font-size:0.74rem; color:#ffd479;">${m.seasonPoints}P ${m.rewardAchieved ? '🏆' : ''}</span>
          </div>
          <div style="display:flex; align-items:flex-end; gap:4px; min-height:74px; padding-top:8px;">
            ${miniSpines || `<span style="font-size:0.74rem; color:#9e8267; align-self:center;">첫 책을 기다리는 중</span>`}
            <span style="margin-left:auto; font-size:1.45rem;" title="${esc(trinket.name)}">${trinket.icon}</span>
          </div>
        </div>`;
    }).join('');

    container.innerHTML = `
      <div style="background:#311e12; padding:16px; border-radius:16px; border:4px solid #4e321f; box-shadow:inset 0 4px 18px rgba(0,0,0,0.45);">
        <!-- 상단 중앙 선반: 이번 시즌 5권의 책 -->
        <div id="go-season-shelf" style="
          background:linear-gradient(180deg, #4b3120 0%, #2f1d11 100%);
          border:2px solid #754e32; border-bottom:9px solid #1d1109; border-radius:12px;
          padding:13px 16px 10px; margin-bottom:16px; cursor:pointer;
        " onmouseover="this.style.borderColor='#e8a849'" onmouseout="this.style.borderColor='#754e32'">
          <div style="display:flex; justify-content:space-between; align-items:center; color:#ffe6bf; margin-bottom:10px;">
            <strong>🌟 이번 시즌 다락방 선정 도서 (5권)</strong>
            <span style="font-size:0.78rem; color:#ffd479;">선반 클릭해서 자세히 보기 ▶</span>
          </div>
          <div style="display:flex; gap:10px; align-items:flex-end; min-height:108px;">
            ${seasonMiniSpines}
          </div>
        </div>

        <!-- 하단 격자 선반: 멤버 전원의 개인 책장 칸 -->
        <div style="color:#f3cfa4; font-size:0.82rem; margin-bottom:9px; display:flex; justify-content:space-between;">
          <span>🪵 <strong>다락방 식구들의 개인 책장 칸 (${members.length}명)</strong></span>
          <span>각 칸을 누르면 그 멤버의 책장과 기록으로 들어갑니다</span>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(175px, 1fr)); gap:10px;">
          ${cubbiesHtml || `<p style="color:#cbb292;">아직 등록된 멤버가 없습니다.</p>`}
        </div>
      </div>
    `;

    document.getElementById('go-season-shelf').onclick = () => openBookshelfModal('SEASON');
    container.querySelectorAll('[data-go-member]').forEach((card) => {
      card.onclick = () => openBookshelfModal('MEMBERS', card.dataset.goMember);
    });
  }

  function renderSeasonBooksTab(container, books) {
    const spinesHtml = books.length
   ? books
       .map((b, idx) => {
         const sc = parseSpineColors(b.spineColor);
         return `
       <div data-pick-book="${idx}" style="
         width:56px; min-height:195px; background:${esc(sc.bg)};
         color:${esc(sc.fg)}; border-radius:6px 6px 3px 3px; padding:12px 6px;
         cursor:pointer; display:flex; flex-direction:column; align-items:center; justify-content:space-between;
         box-shadow: -3px 4px 10px rgba(0,0,0,0.35), inset 4px 0 6px rgba(255,255,255,0.16);
         border:1px solid rgba(255,235,190,0.3); transition:transform 0.2s;
       " onmouseover="this.style.transform='translateY(-8px)'" onmouseout="this.style.transform='translateY(0)'">
         <span style="font-size:0.7rem; background:rgba(0,0,0,0.18); color:${esc(sc.fg)}; padding:2px 6px; border-radius:99px;">${b.monthNo}월</span>
         <span style="writing-mode:vertical-rl; text-orientation:mixed; font-family:var(--serif); font-weight:700; font-size:0.9rem; letter-spacing:0.06em; max-height:130px; overflow:hidden;">
           ${esc(b.title)}
         </span>
         <span style="font-size:0.65rem; opacity:0.8;">📖</span>
       </div>`;
       })
       .join('')
   : `<p style="color:#ffe4b5;">아직 꽂힌 시즌 도서가 없습니다.</p>`;

    container.innerHTML = `
      <div style="background:linear-gradient(180deg, #4b3120 0%, #342114 90%); padding:20px 20px 14px; border-radius:14px; border-bottom:10px solid #24150c; margin-bottom:18px;">
        <div style="font-size:0.8rem; color:#f3cfa4; margin-bottom:12px;">✨ 책등을 클릭하면 표지와 클럽장 큐레이션 노트, 서점 링크가 펼쳐집니다. (5개월 5권)</div>
        <div style="display:flex; gap:12px; align-items:flex-end; flex-wrap:wrap; min-height:200px;">
          ${spinesHtml}
        </div>
      </div>
      <div id="season-book-detail"></div>

      <!-- 내 주변 동네 독립서점 찾기 -->
      <div style="margin-top:20px; padding:16px; background:#f2e7d3; border-radius:14px; border:1px solid #d4be9c;">
        <h4 style="font-family:var(--serif); margin-bottom:6px;">🏡 우리 동네 독립서점에서 이달의 책 만나기</h4>
        <p style="font-size:0.84rem; color:var(--ink-sub); margin-bottom:10px;">
          거주하시는 동네 이름(예: 일산, 망원동, 연남동, 수원 행궁동)을 입력하거나 현재 위치 버튼으로 집 근처 작은 책방을 찾아보세요.
        </p>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <input id="inp-indie-town" class="input-field" style="flex:1; min-width:170px;" placeholder="동네 이름 입력 (예: 망원동, 정발산동)" />
          <button id="btn-indie-kakao" class="btn-primary">🗺️ 카카오맵 독립서점</button>
          <button id="btn-indie-naver" class="btn-outline">📗 네이버지도 책방</button>
          <button id="btn-indie-gps" class="btn-outline">📍 내 현위치 주변</button>
        </div>
      </div>
    `;

    function showBookDetail(book) {
      const box = document.getElementById('season-book-detail');
      if (!book || !box) return;
      const kyobo = book.kyoboUrl || `https://search.kyobobook.co.kr/search?keyword=${encodeURIComponent(book.title)}`;
      const aladin = book.aladinUrl || `https://www.aladin.co.kr/search/wsearchresult.aspx?SearchTarget=All&SearchWord=${encodeURIComponent(book.title)}`;
      const yes24 = `https://www.yes24.com/Product/Search?domain=ALL&query=${encodeURIComponent(book.title)}`;
      const sc = parseSpineColors(book.spineColor);

      box.innerHTML = `
        <div style="display:flex; gap:18px; flex-wrap:wrap; background:#fffdf8; padding:18px; border-radius:14px; border:1px solid #dcc9ad;">
          <div style="width:125px; height:178px; border-radius:8px; overflow:hidden; flex-shrink:0; background:${esc(sc.bg)}; display:flex; align-items:center; justify-content:center; color:${esc(sc.fg)}; box-shadow:0 8px 18px rgba(0,0,0,0.2);">
            ${
              book.coverUrl
                ? `<img src="${esc(book.coverUrl)}" alt="${esc(book.title)}" style="width:100%; height:100%; object-fit:cover;" />`
                : `<div style="padding:10px; text-align:center; font-family:var(--serif); font-weight:700;">${esc(book.title)}</div>`
            }
          </div>
          <div style="flex:1; min-width:220px;">
            <span style="font-size:0.78rem; background:#efe2cc; padding:3px 9px; border-radius:99px; font-weight:600;">
              ${esc(book.season)} · ${book.monthNo}월차 선정 도서
            </span>
            <h3 style="font-family:var(--serif); font-size:1.25rem; margin:8px 0 4px;">${esc(book.title)}</h3>
            <div style="font-size:0.88rem; color:var(--ink-sub); margin-bottom:10px;">
              저자: ${esc(book.author || '-')} ${book.booktalkDate ? ` · 📅 북토크: <strong>${esc(book.booktalkDate)}</strong>` : ''}
            </div>
            <div style="background:#faf3e6; padding:11px 13px; border-left:3px solid var(--wood-warm); border-radius:6px; font-size:0.9rem; white-space:pre-wrap; margin-bottom:12px;">${esc(book.curatorNote || '클럽장님의 책 소개 노트가 곧 업데이트됩니다.')}</div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <a href="${esc(kyobo)}" target="_blank" rel="noopener" class="btn-outline" style="text-decoration:none;">📕 교보문고</a>
              <a href="${esc(aladin)}" target="_blank" rel="noopener" class="btn-outline" style="text-decoration:none;">🧞 알라딘</a>
              <a href="${esc(yes24)}" target="_blank" rel="noopener" class="btn-outline" style="text-decoration:none;">📘 YES24</a>
            </div>
          </div>
        </div>
      `;
    }

    if (books[0]) showBookDetail(books[0]);
    container.querySelectorAll('[data-pick-book]').forEach((el) => {
      el.onclick = () => showBookDetail(books[Number(el.dataset.pickBook)]);
    });

    // 독립서점 검색 연결
    document.getElementById('btn-indie-kakao').onclick = () => {
      const town = document.getElementById('inp-indie-town').value.trim();
      const q = (town ? town + ' ' : '') + '독립서점';
      window.open(`https://map.kakao.com/?q=${encodeURIComponent(q)}`, '_blank', 'noopener');
    };
    document.getElementById('btn-indie-naver').onclick = () => {
      const town = document.getElementById('inp-indie-town').value.trim();
      const q = (town ? town + ' ' : '') + '독립서점';
      window.open(`https://map.naver.com/p/search/${encodeURIComponent(q)}`, '_blank', 'noopener');
    };
    document.getElementById('btn-indie-gps').onclick = () => {
      if (!navigator.geolocation) return Attic.toast('브라우저에서 위치 기능을 지원하지 않습니다.');
      Attic.toast('내 주변 독립서점 위치를 찾는 중...');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude } = pos.coords;
          window.open(`https://map.kakao.com/link/search/독립서점,${latitude},${longitude}`, '_blank', 'noopener');
        },
        () => window.open(`https://map.kakao.com/?q=${encodeURIComponent('내 주변 독립서점')}`, '_blank', 'noopener')
      );
    };
  }

  function renderMemberShelvesTab(container, members, books, selectedUid) {
    if (!members.length) {
      container.innerHTML = `<p>등록된 다락방 멤버가 없습니다.</p>`;
      return;
    }
    const activeMember = members.find((m) => m.uid === selectedUid) || members[0];
    const trinket = getTrinketObj(activeMember.trinketId);
    const goalPts = Number((Attic.data.config && Attic.data.config.goalRewardPoints) || 1000);

    const memberCubbiesHtml = members
      .map((m) => {
        const t = getTrinketObj(m.trinketId);
        const isSel = m.uid === activeMember.uid;
        return `
        <button data-mem-uid="${esc(m.uid)}" style="
          text-align:left; padding:10px 13px; border-radius:12px; cursor:pointer;
          background:${isSel ? '#3a261a' : '#f3e8d6'}; color:${isSel ? '#ffe9c2' : 'var(--ink-main)'};
          border:2px solid ${isSel ? 'var(--amber)' : '#d4c0a1'}; min-width:155px;
        ">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
            <strong>${t.icon} ${esc(m.nickname)}</strong>
            ${m.rewardAchieved ? '<span title="1,000P 달성!">🏆</span>' : ''}
          </div>
          <div style="font-size:0.75rem; opacity:0.85; margin-top:3px;">
            ${m.veteranBadge ? `🌿 ${m.seasonsCount}시즌째 단골 · ` : ''}${m.seasonPoints}P
          </div>
        </button>`;
      })
      .join('');

    // 선택된 멤버의 책장 책등 & 4가지 활동 모아보기
    const bookSpines = books
   .map((b) => {
     const st = getBookMissionStatus(activeMember.uid, b.bookId);
     if (st.count === 0) return '';
     const sc = parseSpineColors(b.spineColor);
     return `
     <div data-mem-book="${esc(b.bookId)}" style="
       width:54px; min-height:175px; background:${esc(sc.bg)}; color:${esc(sc.fg)};
       border-radius:5px; padding:10px 5px; cursor:pointer; position:relative;
       display:flex; flex-direction:column; align-items:center; justify-content:space-between;
       box-shadow:-2px 4px 8px rgba(0,0,0,0.35);
     " title="클릭해서 기록 모아보기 & 완독 티켓 발급">
       <span>${st.all4 ? '⭐' : `${st.count}/4`}</span>
       <span style="writing-mode:vertical-rl; font-family:var(--serif); font-size:0.84rem; font-weight:700; max-height:115px; overflow:hidden;">${esc(b.title)}</span>
       <span style="font-size:0.65rem;">${b.monthNo}월</span>
     </div>`;
   })
   .join('');

    // 멤버가 작성한 전체 기록 카드
    const myAllRecs = ((Attic.data && Attic.data.records) || []).filter((r) => r.memberUid === activeMember.uid);
    const completedBookOptions = books
      .map((b) => {
        const st = getBookMissionStatus(activeMember.uid, b.bookId);
        return `
        <div style="background:#fffdf9; border:1px solid #decbb0; border-radius:12px; padding:14px; margin-bottom:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
            <div>
              <strong>[${b.monthNo}월차] ${esc(b.title)}</strong>
              <span style="font-size:0.8rem; color:var(--ink-sub); margin-left:6px;">
                달성 미션: ${st.BOOKMARK ? '📌북마크 ' : '▫️북마크 '}${st.PHOTO ? '📷사진 ' : '▫️사진 '}${st.QUIZ ? '🐾퀴즈 ' : '▫️퀴즈 '}${st.MEMO ? '📖감상' : '▫️감상'}
              </span>
            </div>
            ${
              st.all4
                ? `<button class="btn-primary" data-issue-ticket="${esc(b.bookId)}" style="padding:5px 12px; font-size:0.8rem;">🎫 완독 티켓·북갈피 발급</button>`
                : `<span style="font-size:0.78rem; color:var(--ink-sub);">4가지 미션 완료 시 완독 티켓 발급 (${st.count}/4)</span>`
            }
          </div>
          ${
            st.records.length
              ? st.records
                  .map((r) => {
                    if (r.type === 'PHOTO') {
                      return `<div style="margin-top:6px;"><span style="font-size:0.78rem; font-weight:600;">📷 책 페이지 사진:</span><br/><img src="${esc(r.content)}" style="max-height:130px; border-radius:8px; margin-top:4px; border:3px solid #fff; box-shadow:0 3px 8px rgba(0,0,0,0.18);" /> <span style="font-size:0.82rem; color:var(--ink-sub);">${esc(r.subInfo)}</span></div>`;
                    }
                    const badgeMap = { BOOKMARK: '📌 북마크', MEMO: '📖 감상 노트', QUIZ: '🐾 고양이 퀴즈', ATTENDANCE: '☕ 모임 출석' };
                    return `<div style="margin-top:6px; font-size:0.88rem; background:#faf3e6; padding:8px 10px; border-radius:8px;">
                      <strong>${badgeMap[r.type] || r.type}</strong> ${r.subInfo && r.type === 'BOOKMARK' ? `(${esc(r.subInfo)}p)` : ''}:
                      <span>${esc(r.content)}</span>
                    </div>`;
                  })
                  .join('')
              : `<div style="font-size:0.83rem; color:#9c8873;">아직 남긴 기록이 없습니다.</div>`
          }
        </div>`;
      })
      .join('');

    container.innerHTML = `
      <div style="display:flex; gap:8px; overflow-x:auto; padding-bottom:10px; margin-bottom:14px;">
        ${memberCubbiesHtml}
      </div>

      <!-- 개인 원목 책장 칸 연출 -->
      <div style="background:linear-gradient(180deg, #462d1d, #2d1c11); color:#ffeed4; padding:18px; border-radius:14px; border-bottom:10px solid #1e120a; margin-bottom:16px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:14px;">
          <div>
            <span style="font-size:1.35rem;">${trinket.icon}</span>
            <strong style="font-family:var(--serif); font-size:1.15rem; margin-left:4px;">${esc(activeMember.nickname)}님의 책장</strong>
            ${activeMember.veteranBadge ? `<span style="background:#2e6b4e; color:#eafff2; font-size:0.73rem; padding:2px 8px; border-radius:99px; margin-left:6px;">🌿 ${activeMember.seasonsCount}시즌 함께한 단골</span>` : ''}
            <div style="font-size:0.78rem; color:#e0c39e; margin-top:2px;">다락방 소품: ${esc(trinket.name)}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:1rem; font-weight:700; color:#ffd479;">
              시즌 ${activeMember.seasonPoints} / ${goalPts}P ${activeMember.rewardAchieved ? '🏆 리워드 달성!' : ''}
            </div>
            <div style="font-size:0.75rem; color:#d2b48c;">총 누적 ${activeMember.totalPoints}P · 기록 ${myAllRecs.length}건</div>
          </div>
        </div>
        <div style="display:flex; gap:10px; align-items:flex-end; min-height:180px; flex-wrap:wrap;">
          ${bookSpines || `<div style="color:#cbb292; font-size:0.88rem; align-self:center;">독서 기록을 남기면 이곳에 책등이 하나씩 꽂힙니다.</div>`}
          <div style="margin-left:auto; text-align:center; padding:10px 14px; background:rgba(0,0,0,0.28); border-radius:12px;" title="선택한 개인 다락방 소품">
            <div style="font-size:2.3rem;">${trinket.icon}</div>
            <div style="font-size:0.72rem; color:#edd2b0;">${esc(trinket.name)}</div>
          </div>
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        <h4 style="font-family:var(--serif); margin:0;">🗂️ ${esc(activeMember.nickname)}님의 도서별 독서 아카이브 모아보기</h4>
        ${
          activeMember.uid === (Attic.data.me && Attic.data.me.uid) ||
          (Attic.data.me && Attic.data.me.role === 'ADMIN')
            ? `<button id="btn-export-my-pdf" class="btn-primary" style="padding:6px 13px; font-size:0.82rem;">📄 내 독서록 PDF 저장</button>`
            : ''
        }
      </div>
      ${completedBookOptions}
    `;

    container.querySelectorAll('[data-mem-uid]').forEach((btn) => {
      btn.onclick = () => renderMemberShelvesTab(container, members, books, btn.dataset.memUid);
    });

    container.querySelectorAll('[data-issue-ticket]').forEach((btn) => {
      btn.onclick = () => {
        const book = books.find((b) => b.bookId === btn.dataset.issueTicket);
        if (book) openCompletionTicketModal(activeMember, book);
      };
    });

    const pdfBtn = document.getElementById('btn-export-my-pdf');
    if (pdfBtn) {
      pdfBtn.onclick = () => exportMemberReadingLogPdf(activeMember);
    }
  }

  function renderMyTrinketTab(container) {
    const d = Attic.data || {};
    const myMember = (d.members || []).find((m) => m.uid === (d.me && d.me.uid));
    if (!myMember) {
      container.innerHTML = `<p>일반 멤버 계정으로 입장 시 내 책장 소품을 꾸밀 수 있습니다.</p>`;
      return;
    }
    let picked = (myMember.trinketId || 'fountain_pen').trim();
    const list = CFG.TRINKETS || [];

    container.innerHTML = `
      <p style="margin-bottom:12px; color:var(--ink-sub);">내 책장 한켠에 올려둘 나만의 다락방 오브제(30종)를 골라주세요.</p>
      <div id="trinket-grid" style="display:grid; grid-template-columns:repeat(auto-fill, minmax(135px, 1fr)); gap:8px; margin-bottom:16px;">
        ${list
          .map((t) => {
            const id = t.id.trim();
            const sel = id === picked;
            return `<button type="button" data-trinket="${esc(id)}" style="
              padding:10px 8px; border-radius:11px; cursor:pointer; text-align:center;
              background:${sel ? '#3a261a' : '#fffdf8'}; color:${sel ? '#ffe8bf' : 'var(--ink-main)'};
              border:2px solid ${sel ? 'var(--amber)' : '#d9c6aa'};
            ">
              <div style="font-size:1.6rem;">${t.icon}</div>
              <div style="font-size:0.8rem; font-weight:600; margin-top:4px;">${esc(t.name)}</div>
            </button>`;
          })
          .join('')}
      </div>
      <div style="background:#f3e8d5; padding:12px 14px; border-radius:10px; margin-bottom:14px;">
        <label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-size:0.9rem;">
          <input type="checkbox" id="chk-my-veteran-badge" ${myMember.myShowBadgeSetting !== false ? 'checked' : ''} />
          <span>2기수 이상 활동 시 내 이름 옆에 <strong>[🌿 다락방 단골]</strong> 뱃지 표시하기</span>
        </label>
      </div>
      <button id="btn-save-trinket" class="btn-primary">💾 내 책장 취향 저장하기</button>
    `;

    container.querySelectorAll('[data-trinket]').forEach((btn) => {
      btn.onclick = () => {
        picked = btn.dataset.trinket;
        container.querySelectorAll('[data-trinket]').forEach((b) => {
          const on = b.dataset.trinket === picked;
          b.style.background = on ? '#3a261a' : '#fffdf8';
          b.style.color = on ? '#ffe8bf' : 'var(--ink-main)';
          b.style.borderColor = on ? 'var(--amber)' : '#d9c6aa';
        });
      };
    });

    document.getElementById('btn-save-trinket').onclick = async () => {
      const showBadge = document.getElementById('chk-my-veteran-badge').checked;
      try {
        const res = await Attic.api('UPDATE_MY_PROFILE', {
          trinketId: picked,
          showVeteranBadge: showBadge
        });
        Attic.toast(res.message || '저장되었습니다.');
        await Attic.refreshAtticData();
        openBookshelfModal('MEMBERS', myMember.uid);
      } catch (err) {
        Attic.toast(err.message);
      }
    };
  }

  /* ================= 2. 레트로 기차표 / 북갈피 완독 티켓 발급기 (PNG 저장 & 공유) ================= */
  function openCompletionTicketModal(member, book) {
    const st = getBookMissionStatus(member.uid, book.bookId);
    const bmRec = st.records.find((r) => r.type === 'BOOKMARK');
    const memoRec = st.records.find((r) => r.type === 'MEMO');
    const quote = bmRec ? bmRec.content : memoRec ? memoRec.content : '다락방에서 한 권의 세계를 끝까지 여행했습니다.';
    const clubName = (Attic.data.config && Attic.data.config.clubName) || '다락방 북클럽';
    const trinket = getTrinketObj(member.trinketId);
    const issueDate = new Date().toISOString().slice(0, 10);

    function drawTicketPreview(styleMode) {
      const isTrain = styleMode === 'TRAIN';
      const ticketHtml = isTrain
        ? `
        <!-- 레트로 기차표 스타일 -->
        <div id="ticket-capture-area" style="
          width:360px; margin:0 auto; background:#f7edd9; color:#291b12;
          border:3px solid #4a3120; border-radius:14px; padding:20px;
          font-family:var(--serif); box-shadow:0 12px 30px rgba(0,0,0,0.22); position:relative;
        ">
          <div style="display:flex; justify-content:space-between; border-bottom:2px dashed #8c6b4f; padding-bottom:8px; font-size:0.76rem;">
            <span>🚂 ${esc(clubName)} · ${esc(book.season)}</span>
            <span>NO. 0${book.monthNo}-${esc(member.uid.slice(-3))}</span>
          </div>
          <div style="margin:14px 0; text-align:center;">
            <div style="font-size:0.75rem; color:#7a5c43; letter-spacing:0.15em;">READING JOURNEY PASS</div>
            <h3 style="font-size:1.22rem; margin:6px 0 2px;">${esc(book.title)}</h3>
            <div style="font-size:0.83rem; color:#6b513c;">${esc(book.author)}</div>
          </div>
          <div style="background:#efe1c6; padding:12px; border-radius:8px; font-size:0.84rem; line-height:1.55; margin-bottom:14px;">
            “${esc(quote.slice(0, 110))}${quote.length > 110 ? '…' : ''}”
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.8rem; border-top:2px dashed #8c6b4f; padding-top:10px;">
            <div>
              <div>탑승객: <strong>${trinket.icon} ${esc(member.nickname)}</strong></div>
              <div style="font-size:0.73rem; color:#7a5c43;">완독일: ${issueDate}</div>
            </div>
            <div style="border:2px solid #b8372e; color:#b8372e; font-weight:700; padding:4px 8px; border-radius:8px; transform:rotate(-7deg); font-size:0.78rem;">
              ★ 완독 200P 인증 ★
            </div>
          </div>
        </div>`
        : `
        <!-- 클래식 북갈피 스타일 -->
        <div id="ticket-capture-area" style="
          width:270px; margin:0 auto; background:linear-gradient(170deg, #2d1d13, #4a3020);
          color:#faecd6; border:2px solid #e8a849; border-radius:16px; padding:24px 18px 22px;
          font-family:var(--serif); text-align:center; position:relative;
        ">
          <div style="width:18px; height:18px; border-radius:50%; background:#faf4e8; border:2px solid #e8a849; margin:0 auto 14px;"></div>
          <div style="font-size:0.72rem; letter-spacing:0.2em; color:#e8a849;">${esc(clubName)}</div>
          <h3 style="font-size:1.15rem; margin:12px 0 4px; color:#fff6e5;">${esc(book.title)}</h3>
          <div style="font-size:0.8rem; color:#d7ba93; margin-bottom:16px;">${esc(book.author)}</div>
          <div style="border-top:1px solid rgba(232,168,73,0.35); border-bottom:1px solid rgba(232,168,73,0.35); padding:14px 6px; font-size:0.83rem; line-height:1.6; color:#ffefd4; margin-bottom:16px;">
            “${esc(quote.slice(0, 95))}${quote.length > 95 ? '…' : ''}”
          </div>
          <div style="font-size:0.8rem; color:#f3cfa4;">${trinket.icon} ${esc(member.nickname)}</div>
          <div style="font-size:0.7rem; color:#bfa382; margin-top:4px;">${esc(book.season)} ${book.monthNo}월차 완독 · ${issueDate}</div>
        </div>`;

      const wrap = document.getElementById('ticket-preview-box');
      if (wrap) wrap.innerHTML = ticketHtml;
    }

    Attic.openModal(
      '🎫 다락방 완독 기념 티켓 · 북갈피 발급',
      `<div style="text-align:center;">
        <div style="display:flex; justify-content:center; gap:8px; margin-bottom:16px;">
          <button class="tab-chip active" id="btn-style-train">🚂 레트로 기차표</button>
          <button class="tab-chip" id="btn-style-bookmark">🔖 클래식 북갈피</button>
        </div>
        <div id="ticket-preview-box" style="padding:10px 0 18px;"></div>
        <div style="display:flex; justify-content:center; gap:10px; flex-wrap:wrap;">
          <button id="btn-download-ticket" class="btn-primary">📥 PNG 이미지로 저장</button>
          <button id="btn-share-ticket" class="btn-outline">📤 카카오톡 · SNS 공유</button>
        </div>
      </div>`
    );

    drawTicketPreview('TRAIN');

    document.getElementById('btn-style-train').onclick = (e) => {
      e.target.classList.add('active');
      document.getElementById('btn-style-bookmark').classList.remove('active');
      drawTicketPreview('TRAIN');
    };
    document.getElementById('btn-style-bookmark').onclick = (e) => {
      e.target.classList.add('active');
      document.getElementById('btn-style-train').classList.remove('active');
      drawTicketPreview('BOOKMARK');
    };

    async function renderTicketBlob() {
      if (typeof window.html2canvas !== 'function') {
        throw new Error('이미지 변환 라이브러리를 불러오는 중입니다. 잠시 후 다시 눌러주세요.');
      }
      const el = document.getElementById('ticket-capture-area');
      const canvas = await window.html2canvas(el, { scale: 2, backgroundColor: null, useCORS: true });
      return canvas;
    }

    document.getElementById('btn-download-ticket').onclick = async () => {
      try {
        const canvas = await renderTicketBlob();
        const link = document.createElement('a');
        link.download = `다락방완독티켓_${book.title}_${member.nickname}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
        Attic.toast('완독 티켓 이미지가 저장되었습니다!');
      } catch (err) {
        Attic.toast(err.message);
      }
    };

    document.getElementById('btn-share-ticket').onclick = async () => {
      try {
        const canvas = await renderTicketBlob();
        canvas.toBlob(async (blob) => {
          const file = new File([blob], 'attic_ticket.png', { type: 'image/png' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: `${clubName} 완독 티켓`,
              text: `[${book.title}] 완독 인증 티켓입니다!`,
              files: [file]
            });
          } else {
            const link = document.createElement('a');
            link.download = `다락방완독티켓_${book.title}.png`;
            link.href = canvas.toDataURL('image/png');
            link.click();
            Attic.toast('PC 환경이므로 이미지를 다운로드했습니다. 카카오톡/SNS에 바로 첨부해 보세요!');
          }
        });
      } catch (err) {
        Attic.toast(err.message);
      }
    };
  }

  /* ================= 2-1. 나만의 다락방 독서록 PDF 내보내기 ================= */
  function exportMemberReadingLogPdf(member) {
    const d = Attic.data || {};
    const books = (d.books || []).slice().sort((a, b) => a.monthNo - b.monthNo);
    const myRecords = (d.records || []).filter((r) => r.memberUid === member.uid);
    const myCapsules = (d.capsules || []).filter((c) =>
      c.memberUid ? c.memberUid === member.uid : c.nickname === member.nickname
    );

    const clubName = (d.config && d.config.clubName) || '다락방 북클럽';
    const seasonName = (d.config && d.config.currentSeason) || '';
    const trinket = getTrinketObj(member.trinketId);
    const exportDate = new Date().toISOString().slice(0, 10);

    const bookmarkCount = myRecords.filter((r) => r.type === 'BOOKMARK').length;
    const memoCount = myRecords.filter((r) => r.type === 'MEMO').length;
    const photoCount = myRecords.filter((r) => r.type === 'PHOTO').length;

    const booksSectionHtml = books
      .map((b) => {
        const recs = myRecords.filter((r) => r.bookId === b.bookId);
        if (!recs.length) return '';

        const bookmarks = recs.filter((r) => r.type === 'BOOKMARK');
        const memos = recs.filter((r) => r.type === 'MEMO');
        const photos = recs.filter((r) => r.type === 'PHOTO');
        const hasQuiz = recs.some((r) => r.type === 'QUIZ');

        return `
        <section class="book-section">
          <div class="book-header">
            <span class="book-badge">${b.monthNo}월차 선정 도서</span>
            <h2>${esc(b.title)}</h2>
            <div class="book-meta">${esc(b.author || '')}${hasQuiz ? ' · 🐾 고양이 퀴즈 완주' : ''}</div>
          </div>

          ${
            bookmarks.length
              ? `<div class="sub-block">
                  <h3>📌 밑줄 그은 문장</h3>
                  ${bookmarks
                    .map(
                      (r) => `<blockquote class="quote-card">
                        <p>“${esc(r.content)}”</p>
                        <footer>${r.subInfo ? `${esc(r.subInfo)}p · ` : ''}${esc(r.createdAt || '')}</footer>
                      </blockquote>`
                    )
                    .join('')}
                </div>`
              : ''
          }

          ${
            memos.length
              ? `<div class="sub-block">
                  <h3>📖 독서 감상 노트</h3>
                  ${memos
                    .map(
                      (r) => `<div class="memo-card">
                        <div class="memo-text">${esc(r.content)}</div>
                        <div class="card-date">${esc(r.createdAt || '')}</div>
                      </div>`
                    )
                    .join('')}
                </div>`
              : ''
          }

          ${
            photos.length
              ? `<div class="sub-block">
                  <h3>📷 폴라로이드 사진</h3>
                  <div class="photo-grid">
                    ${photos
                      .map(
                        (r) => `<figure class="photo-card">
                          <img src="${esc(r.content)}" alt="책 페이지 사진" />
                          <figcaption>${esc(r.subInfo || '밑줄 그은 페이지')} <span>(${esc((r.createdAt || '').slice(0, 10))})</span></figcaption>
                        </figure>`
                      )
                      .join('')}
                  </div>
                </div>`
              : ''
          }
        </section>`;
      })
      .filter(Boolean)
      .join('');

    const capsulesSectionHtml = myCapsules.length
      ? `<section class="book-section">
          <div class="book-header">
            <span class="book-badge">방명록 & 타임캡슐</span>
            <h2>🌙 다락방 창가에 남긴 쪽지</h2>
          </div>
          <div class="capsule-list">
            ${myCapsules
              .map((c) => {
                const label =
                  c.capsuleType === 'MEETUP_DAY'
                    ? '🕰️ 북토크날 개봉'
                    : c.capsuleType === 'AFTER_FINISH'
                    ? '🗝️ 완독 후 개봉'
                    : '🌙 창가 쪽지';
                return `<div class="memo-card">
                  <div class="capsule-top"><strong>${label}</strong><span>${esc(c.createdAt || '')}</span></div>
                  <div class="memo-text">${esc(c.content)}</div>
                </div>`;
              })
              .join('')}
          </div>
        </section>`
      : '';

    const win = window.open('', '_blank');
    if (!win) {
      Attic.toast('브라우저 팝업 차단을 해제한 뒤 다시 눌러주세요.', 4000);
      return;
    }

    const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <title>${esc(member.nickname)}님의 ${esc(clubName)} 독서록</title>
  <style>
    @page { size: A4; margin: 16mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      background: #FAF6F0;
      color: #291b12;
      font-family: 'Noto Serif KR', 'Nanum Myeongjo', Georgia, serif;
      line-height: 1.65;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 10;
      background: #7A1E24;
      color: #FAF6F0;
      padding: 12px 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-family: -apple-system, BlinkMacSystemFont, 'Malgun Gothic', sans-serif;
      font-size: 14px;
    }
    .toolbar button {
      background: #FAF6F0;
      color: #7A1E24;
      border: none;
      border-radius: 8px;
      padding: 8px 16px;
      font-weight: 700;
      cursor: pointer;
    }
    .page-wrap {
      max-width: 780px;
      margin: 28px auto 48px;
      padding: 36px 40px;
      background: #fffdf9;
      border: 1.5px solid #7A1E24;
      border-radius: 10px;
    }
    .cover-header {
      text-align: center;
      padding-bottom: 22px;
      margin-bottom: 28px;
      border-bottom: 2px solid #7A1E24;
    }
    .club-kicker {
      font-size: 12px;
      letter-spacing: 0.16em;
      color: #7A1E24;
      font-weight: 700;
      margin-bottom: 6px;
    }
    .cover-header h1 {
      margin: 6px 0 8px;
      font-size: 26px;
      color: #291b12;
    }
    .cover-sub {
      font-size: 13px;
      color: #6b513c;
    }
    .summary-strip {
      display: flex;
      justify-content: center;
      gap: 18px;
      flex-wrap: wrap;
      margin-top: 14px;
      padding: 10px 14px;
      background: #FAF6F0;
      border-radius: 8px;
      font-size: 13px;
      color: #4a3120;
    }
    .book-section {
      margin-bottom: 30px;
      padding-bottom: 22px;
      border-bottom: 1px dashed #d6c2a5;
    }
    .book-section:last-child { border-bottom: none; }
    .book-header { margin-bottom: 14px; break-after: avoid; }
    .book-badge {
      display: inline-block;
      font-size: 11px;
      padding: 2px 9px;
      border-radius: 99px;
      background: #7A1E24;
      color: #FAF6F0;
      font-family: -apple-system, BlinkMacSystemFont, 'Malgun Gothic', sans-serif;
    }
    .book-header h2 { margin: 6px 0 2px; font-size: 19px; color: #291b12; }
    .book-meta { font-size: 13px; color: #7a5c43; }
    .sub-block { margin-top: 14px; }
    .sub-block h3 { font-size: 14px; color: #7A1E24; margin: 0 0 8px; break-after: avoid; }
    .quote-card {
      margin: 0 0 10px;
      padding: 12px 15px;
      background: #FAF6F0;
      border-left: 3.5px solid #7A1E24;
      border-radius: 6px;
      break-inside: avoid;
    }
    .quote-card p { margin: 0 0 6px; white-space: pre-wrap; font-size: 14px; }
    .quote-card footer { font-size: 11px; color: #7a5c43; text-align: right; }
    .memo-card {
      padding: 12px 14px;
      background: #fff;
      border: 1px solid #e2d2ba;
      border-radius: 8px;
      margin-bottom: 10px;
      break-inside: avoid;
    }
    .memo-text { white-space: pre-wrap; font-size: 14px; }
    .card-date, .capsule-top {
      font-size: 11px;
      color: #7a5c43;
      margin-top: 6px;
      display: flex;
      justify-content: space-between;
    }
    .capsule-top { margin-top: 0; margin-bottom: 6px; }
    .photo-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 12px;
    }
    .photo-card {
      margin: 0;
      padding: 8px;
      background: #fff;
      border: 1px solid #dfd0b8;
      border-radius: 6px;
      break-inside: avoid;
    }
    .photo-card img {
      width: 100%;
      max-height: 230px;
      object-fit: cover;
      border-radius: 4px;
      display: block;
    }
    .photo-card figcaption {
      font-size: 12px;
      color: #4a3120;
      margin-top: 6px;
    }
    .photo-card figcaption span { color: #8c7056; font-size: 11px; }
    .empty-msg { text-align: center; color: #7a5c43; padding: 36px 0; }
    @media print {
      body { background: #fff; }
      .toolbar { display: none !important; }
      .page-wrap { max-width: none; margin: 0; padding: 0; border: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span>인쇄 창에서 대상을 <strong>'PDF로 저장'</strong>으로 선택해 소장하세요.</span>
    <button onclick="window.print()">🖨️ PDF로 저장 / 인쇄</button>
  </div>
  <main class="page-wrap">
    <header class="cover-header">
      <div class="club-kicker">${esc(clubName)} ${seasonName ? `· ${esc(seasonName)}` : ''}</div>
      <h1>${trinket.icon} ${esc(member.nickname)}님의 독서 아카이브</h1>
      <div class="cover-sub">발급일: ${exportDate} · 다락방 소품: ${esc(trinket.name)}</div>
      <div class="summary-strip">
        <span>📌 북마크 <strong>${bookmarkCount}</strong>건</span>
        <span>📖 감상 <strong>${memoCount}</strong>건</span>
        <span>📷 사진 <strong>${photoCount}</strong>장</span>
        <span>🌙 방명록 <strong>${myCapsules.length}</strong>건</span>
        <span>✨ 시즌 <strong>${member.seasonPoints}P</strong></span>
      </div>
    </header>
    ${booksSectionHtml || capsulesSectionHtml ? booksSectionHtml + capsulesSectionHtml : '<p class="empty-msg">아직 저장된 독서 기록이 없습니다.</p>'}
  </main>
  <script>
    window.addEventListener('load', function () {
      var imgs = Array.prototype.slice.call(document.images || []);
      var done = false;
      function triggerPrint() {
        if (done) return;
        done = true;
        window.print();
      }
      if (!imgs.length) {
        setTimeout(triggerPrint, 250);
        return;
      }
      var left = imgs.length;
      imgs.forEach(function (img) {
        if (img.complete) {
          if (--left === 0) setTimeout(triggerPrint, 250);
        } else {
          img.onload = img.onerror = function () {
            if (--left === 0) setTimeout(triggerPrint, 250);
          };
        }
      });
      setTimeout(triggerPrint, 2000);
    });
  <\/script>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
  }

  /* ================= 3. 코타츠 폴라로이드 사진첩 (자동 압축 -> 개인 구글 드라이브 DB) ================= */
  function openPolaroidModal(selectedBookId) {
    const curBook = getCurrentBook();
    const activeBookId = selectedBookId || (curBook ? curBook.bookId : '');
    const photos = ((Attic.data && Attic.data.records) || [])
      .filter((r) => r.type === 'PHOTO' && (!activeBookId || r.bookId === activeBookId))
      .slice()
      .reverse();

    const cardsHtml = photos.length
      ? photos
          .map(
            (p) => `
          <div style="background:#fff; padding:10px 10px 14px; border-radius:6px; box-shadow:0 6px 16px rgba(0,0,0,0.16); border:1px solid #e5dac9;">
            <div style="aspect-ratio:4/3; background:#f3ece0; overflow:hidden; border-radius:3px; margin-bottom:8px;">
              <img src="${esc(p.content)}" alt="책 페이지 사진" style="width:100%; height:100%; object-fit:cover;" loading="lazy" />
            </div>
            <div style="font-family:var(--serif); font-size:0.88rem; margin-bottom:4px;">${esc(p.subInfo || '밑줄 그은 페이지')}</div>
            <div style="font-size:0.74rem; color:var(--ink-sub); display:flex; justify-content:space-between;">
              <span>📷 ${esc(p.nickname)}</span>
              <span>${esc(p.createdAt.slice(5, 16))}</span>
            </div>
          </div>`
          )
          .join('')
      : `<p style="color:var(--ink-sub); padding:18px 0;">아직 이 책에 올라온 폴라로이드 사진이 없습니다. 첫 페이지 사진을 남겨보세요!</p>`;

    Attic.openModal(
      '📷 코타츠 위 폴라로이드 사진첩 (+50P)',
      `<div>
        <div style="background:#f3e7d3; padding:14px; border-radius:12px; margin-bottom:16px;">
          <div style="margin-bottom:8px;"><strong>도서 선택</strong></div>
          ${renderBookSelectorHtml(activeBookId, 'sel-photo-book')}
          <div style="display:grid; gap:8px; margin-top:10px;">
            <input type="file" id="inp-photo-file" accept="image/*" class="input-field" />
            <input type="text" id="inp-photo-caption" class="input-field" placeholder="페이지 번호나 짧은 코멘트 (예: 142p 가장 좋았던 장면)" />
            <button id="btn-upload-photo" class="btn-primary">📷 폴라로이드 사진 현상하기 (자동 용량 최적화)</button>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(200px, 1fr)); gap:14px;">
          ${cardsHtml}
        </div>
      </div>`
    );

    const selEl = document.getElementById('sel-photo-book');
    if (selEl) {
      selEl.onchange = () => openPolaroidModal(selEl.value);
    }

    document.getElementById('btn-upload-photo').onclick = async (e) => {
      const btn = e.currentTarget;
      if (!selEl) return;
      const fileInput = document.getElementById('inp-photo-file');
      const file = fileInput.files && fileInput.files[0];
      if (!file) return Attic.toast('업로드할 책 페이지 사진을 선택해 주세요.');
      const caption = document.getElementById('inp-photo-caption').value.trim();
      const monthNo = Number(selEl.options[selEl.selectedIndex].dataset.month || 1);

      btn.disabled = true;
      btn.textContent = '🎞️ 사진 압축 및 구글 드라이브 현상 중...';
      try {
        const compressedDataUrl = await compressImageFile(file, 1080, 0.8);
        const res = await Attic.api('ADD_RECORD', {
          recordType: 'PHOTO',
          bookId: selEl.value,
          monthNo: monthNo,
          imageBase64: compressedDataUrl,
          subInfo: caption
        });
        Attic.toast(res.message || '사진이 등록되었습니다!');
        if (res.success) {
          await Attic.refreshAtticData();
          openPolaroidModal(selEl.value);
        }
      } catch (err) {
        Attic.toast(err.message, 4500);
      } finally {
        btn.disabled = false;
        btn.textContent = '📷 폴라로이드 사진 현상하기 (자동 용량 최적화)';
      }
    };
  }

  /* ================= 4. 코르크 보드(북마크) & 펼쳐진 노트(독서 감상) 공유 게시판 ================= */
  function openSharedRecordBoard(recordType, selectedBookId) {
    const isBookmark = recordType === 'BOOKMARK';
    const curBook = getCurrentBook();
    const activeBookId = selectedBookId || (curBook ? curBook.bookId : '');
    const items = ((Attic.data && Attic.data.records) || [])
      .filter((r) => r.type === recordType && (!activeBookId || r.bookId === activeBookId))
      .slice()
      .reverse();

    const listHtml = items.length
      ? items
          .map(
            (item) => `
          <div style="
            background:${isBookmark ? '#fff9e6' : '#fffdf9'};
            border-left:4px solid ${isBookmark ? '#d48806' : '#5c3d28'};
            padding:13px 15px; border-radius:10px; box-shadow:0 3px 10px rgba(0,0,0,0.06);
          ">
            <div style="font-family:var(--serif); font-size:0.96rem; white-space:pre-wrap; margin-bottom:8px;">${
              isBookmark ? `“${esc(item.content)}”` : esc(item.content)
            }</div>
            <div style="font-size:0.78rem; color:var(--ink-sub); display:flex; justify-content:space-between;">
              <span>✍️ ${esc(item.nickname)} ${item.subInfo ? `· ${esc(item.subInfo)}p` : ''}</span>
              <span>${esc(item.createdAt)}</span>
            </div>
          </div>`
          )
          .join('')
      : `<p style="color:var(--ink-sub);">아직 남겨진 글이 없습니다. 첫 번째 기록으로 +50P를 받아보세요!</p>`;

    Attic.openModal(
      isBookmark ? '📌 벽면 코르크 보드 · 이달의 문장 북마크 (+50P)' : '📖 책상 위 펼쳐진 노트 · 독서 감상 (+50P)',
      `<div>
        <div style="background:#f2e7d5; padding:14px; border-radius:12px; margin-bottom:16px;">
          ${renderBookSelectorHtml(activeBookId, 'sel-board-book')}
          ${
            isBookmark
              ? `<input id="inp-board-sub" class="input-field" style="margin-top:8px;" placeholder="페이지 번호 (예: 87)" />`
              : ''
          }
          <textarea id="inp-board-text" class="textarea-field" rows="${isBookmark ? 3 : 4}" style="margin-top:8px;" placeholder="${
        isBookmark ? '마음에 남은 책 속 문장을 옮겨 적어주세요.' : '책을 읽으며 떠오른 생각과 감상을 자유롭게 남겨주세요.'
      }"></textarea>
          <button id="btn-save-board" class="btn-primary" style="margin-top:8px;">
            ${isBookmark ? '📌 코르크 보드에 북마크 꽂기' : '🖋️ 노트에 감상 남기기'}
          </button>
        </div>
        <div style="display:grid; gap:10px;">${listHtml}</div>
      </div>`
    );

    const selEl = document.getElementById('sel-board-book');
    if (selEl) selEl.onchange = () => openSharedRecordBoard(recordType, selEl.value);

    document.getElementById('btn-save-board').onclick = async (e) => {
      if (!selEl) return;
      const text = document.getElementById('inp-board-text').value.trim();
      if (!text) return Attic.toast('내용을 입력해 주세요.');
      const subEl = document.getElementById('inp-board-sub');
      const subInfo = subEl ? subEl.value.trim() : '';
      const monthNo = Number(selEl.options[selEl.selectedIndex].dataset.month || 1);

      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const res = await Attic.api('ADD_RECORD', {
          recordType: recordType,
          bookId: selEl.value,
          monthNo: monthNo,
          content: text,
          subInfo: subInfo
        });
        Attic.toast(res.message);
        if (res.success) {
          await Attic.refreshAtticData();
          openSharedRecordBoard(recordType, selEl.value);
        }
      } catch (err) {
        Attic.toast(err.message);
      } finally {
        btn.disabled = false;
      }
    };
  }

  /* ================= 5. 삼색이 고양이 10문항 연속 팝업 퀴즈 (오답 무관 완주 시 50P) ================= */
  function openCatQuizModal(selectedBookId) {
    const curBook = getCurrentBook();
    const activeBookId = selectedBookId || (curBook ? curBook.bookId : '');
    const allQuizzes = ((Attic.data && Attic.data.quizzes) || [])
      .filter((q) => q.bookId === activeBookId)
      .sort((a, b) => a.qNo - b.qNo);

    const answers = {};
    let stepIdx = 0;

    function renderQuizStep() {
      const wrap = document.getElementById('cat-quiz-stage');
      if (!wrap) return;
      if (!allQuizzes.length) {
        wrap.innerHTML = `<p style="padding:16px 0; color:var(--ink-sub);">🐈 야옹~ 아직 클럽장님이 이 책의 팝업 퀴즈를 출제하지 않았어요!</p>`;
        return;
      }

      const q = allQuizzes[stepIdx];
      const picked = answers[q.qNo] || 0;
      const optsHtml = (q.options || [])
        .map(
          (optText, idx) => `
          <button type="button" data-opt="${idx + 1}" style="
            width:100%; text-align:left; padding:11px 14px; border-radius:10px; cursor:pointer;
            background:${picked === idx + 1 ? '#3a261a' : '#fffdf8'};
            color:${picked === idx + 1 ? '#ffe8bf' : 'var(--ink-main)'};
            border:2px solid ${picked === idx + 1 ? 'var(--amber)' : '#d6c3a5'}; font-size:0.93rem;
          ">
            <strong>${idx + 1}번.</strong> ${esc(optText)}
          </button>`
        )
        .join('');

      wrap.innerHTML = `
        <div style="background:#fffdf8; border:2px solid #cbb494; border-radius:14px; padding:18px;">
          <div style="display:flex; justify-content:space-between; font-size:0.82rem; color:var(--ink-sub); margin-bottom:8px;">
            <span>🐾 삼색이의 독서 퀴즈 (${stepIdx + 1} / ${allQuizzes.length})</span>
            <span>※ 틀려도 끝까지 완주하면 +50P!</span>
          </div>
          <h3 style="font-family:var(--serif); font-size:1.08rem; margin-bottom:14px;">Q${q.qNo}. ${esc(q.question)}</h3>
          <div style="display:grid; gap:8px; margin-bottom:16px;">${optsHtml}</div>
          <div style="display:flex; justify-content:space-between;">
            <button id="btn-q-prev" class="btn-outline" ${stepIdx === 0 ? 'disabled' : ''}>◀ 이전 문제</button>
            ${
              stepIdx < allQuizzes.length - 1
                ? `<button id="btn-q-next" class="btn-primary">다음 문제 ▶</button>`
                : `<button id="btn-q-submit" class="btn-primary">🐾 완주 제출하고 50P 받기!</button>`
            }
          </div>
        </div>
      `;

      wrap.querySelectorAll('[data-opt]').forEach((b) => {
        b.onclick = () => {
          answers[q.qNo] = Number(b.dataset.opt);
          if (stepIdx < allQuizzes.length - 1) {
            stepIdx++;
          }
          renderQuizStep();
        };
      });

      const prevBtn = document.getElementById('btn-q-prev');
      if (prevBtn) prevBtn.onclick = () => { if (stepIdx > 0) { stepIdx--; renderQuizStep(); } };
      const nextBtn = document.getElementById('btn-q-next');
      if (nextBtn) {
        nextBtn.onclick = () => {
          if (!answers[q.qNo]) return Attic.toast('보기를 하나 선택해 주세요!');
          stepIdx++;
          renderQuizStep();
        };
      }
      const subBtn = document.getElementById('btn-q-submit');
      if (subBtn) {
        subBtn.onclick = async () => {
          if (Object.keys(answers).length < allQuizzes.length) {
            return Attic.toast('아직 선택하지 않은 문항이 있습니다!');
          }
          const selEl = document.getElementById('sel-quiz-book');
          const monthNo = selEl ? Number(selEl.options[selEl.selectedIndex].dataset.month || 1) : 1;
          subBtn.disabled = true;
          try {
            const res = await Attic.api('SUBMIT_QUIZ', {
              bookId: activeBookId,
              monthNo: monthNo,
              answers: answers
            });
            Attic.toast(res.message, 4000);
            if (res.success) {
              await Attic.refreshAtticData();
              const reviewHtml = (res.gradingDetails || [])
                .map(
                  (g) => `<div style="padding:8px 10px; border-bottom:1px solid #eadcc8; font-size:0.86rem;">
                    <strong>Q${g.qNo}.</strong> ${g.isCorrect ? '⭕ 정답!' : `❌ 내 선택: ${g.picked}번 (정답: ${g.correctAnswer}번)`}
                    ${g.explanation ? `<div style="color:var(--ink-sub); margin-top:2px;">💡 ${esc(g.explanation)}</div>` : ''}
                  </div>`
                )
                .join('');
              wrap.innerHTML = `
                <div style="background:#fffdf8; padding:18px; border-radius:14px; border:2px solid var(--amber);">
                  <h3 style="font-family:var(--serif); margin-bottom:8px;">🎉 ${res.totalQuestions}문항 완주 완료! (${res.correctCount}개 정답)</h3>
                  <p style="margin-bottom:12px; color:var(--forest); font-weight:600;">${esc(res.message)}</p>
                  <div style="max-height:260px; overflow-y:auto;">${reviewHtml}</div>
                </div>`;
            }
          } catch (err) {
            Attic.toast(err.message);
            subBtn.disabled = false;
          }
        };
      }
    }

    Attic.openModal(
      '🐾 창가 삼색이 고양이의 연속 팝업 퀴즈 (+50P)',
      `<div>
        <div style="margin-bottom:14px;">${renderBookSelectorHtml(activeBookId, 'sel-quiz-book')}</div>
        <div id="cat-quiz-stage"></div>
      </div>`
    );

    const selEl = document.getElementById('sel-quiz-book');
    if (selEl) selEl.onchange = () => openCatQuizModal(selEl.value);
    renderQuizStep();
  }

  /* ================= 6. 창가 방명록 & 타임캡슐 (코르크 메모판 & 포스트잇) ================= */
  function openWindowCapsuleModal() {
    const curBook = getCurrentBook();
    const capsules = ((Attic.data && Attic.data.capsules) || []).slice().reverse();

    // 작성 시각·닉네임·내용을 기반으로 매번 같은 랜덤 위치·각도·색상을 뽑는 경량 해시
    function hashSeed(str) {
      let h = 2166136261;
      for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return Math.abs(h);
    }

    const postitColors = [
      { bg: '#fff5b8', fold: '#e6d68a', pin: '#c94038' }, // 클래식 노랑
      { bg: '#fdf2d6', fold: '#e3cfa4', pin: '#d48806' }, // 따뜻한 크림
      { bg: '#fce2e4', fold: '#e3bcc0', pin: '#8c3b46' }, // 연분홍
      { bg: '#e1f2e5', fold: '#bdd9c4', pin: '#2e6b4e' }, // 연민트
      { bg: '#e3eef8', fold: '#bed1e3', pin: '#3b5e8c' }  // 연하늘
    ];

    const notesHtml = capsules.length
      ? capsules
          .map((c, idx) => {
            const seed = hashSeed(`${c.createdAt || ''}|${c.nickname || ''}|${c.content || ''}|${idx}`);
            const palette = c.isUnlocked
              ? postitColors[seed % postitColors.length]
              : { bg: '#e9dec9', fold: '#cbb99a', pin: '#6e5239' }; // 봉인된 캡슐은 빈티지 크라프트지 톤

            // -4.5deg ~ +4.5deg 기울기, 자연스러운 상하/좌우 미세 어긋남
            const rot = (((seed % 90) / 10) - 4.5).toFixed(1);
            const offsetY = (seed % 18) - 6; // -6px ~ +11px
            const offsetX = ((seed >> 4) % 12) - 6; // -6px ~ +5px
            const useTape = (seed % 3) === 0; // 일부는 마스킹테이프, 일부는 압정

            const typeBadge =
              c.capsuleType === 'MEETUP_DAY'
                ? '🕰️ 북토크날 개봉'
                : c.capsuleType === 'AFTER_FINISH'
                ? '🗝️ 완독 후 개봉'
                : '🌙 창가 쪽지';

            const fastener = useTape
              ? `<div class="postit-tape"></div>`
              : `<div class="postit-pin" style="background:${palette.pin};"></div>`;

            return `
            <article class="attic-postit ${c.isUnlocked ? '' : 'is-locked'}" style="
              background:${palette.bg};
              --rot:${rot}deg;
              --tx:${offsetX}px;
              --ty:${offsetY}px;
              --fold:${palette.fold};
            ">
              ${fastener}
              <div class="postit-meta">
                <strong>${typeBadge}</strong>
                <span>${esc((c.createdAt || '').slice(5, 16))}</span>
              </div>
              <div class="postit-body">${esc(c.content)}</div>
              <div class="postit-author">— ${esc(c.nickname)}</div>
            </article>`;
          })
          .join('')
      : `<div style="grid-column:1/-1; text-align:center; padding:42px 16px; color:#f7e8d0; font-family:var(--serif); font-size:0.95rem;">
           아직 메모판이 비어 있습니다. 첫 포스트잇을 붙여보세요! (월 1회 보충 포인트 +50P)
         </div>`;

    Attic.openModal(
      '🌙 다락방 창가 메모판 · 방명록 & 타임캡슐 (월 1회 +50P)',
      `<div>
        <style>
          .attic-corkboard {
            position: relative;
            background-color: #b78757;
            background-image:
              radial-gradient(rgba(74, 44, 20, 0.16) 1px, transparent 0),
              radial-gradient(rgba(255, 236, 204, 0.16) 1px, transparent 0);
            background-size: 16px 16px;
            background-position: 0 0, 8px 8px;
            border: 8px solid #5a3b25;
            border-radius: 14px;
            box-shadow: inset 0 4px 16px rgba(35, 19, 8, 0.45), 0 6px 16px rgba(0,0,0,0.16);
            padding: 24px 18px 28px;
            min-height: 280px;
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(195px, 1fr));
            gap: 22px 18px;
            align-items: start;
          }
          .attic-postit {
            position: relative;
            padding: 20px 14px 14px;
            border-radius: 2px 2px 14px 2px;
            box-shadow: 2px 5px 12px rgba(38, 22, 10, 0.28);
            transform: translate(var(--tx), var(--ty)) rotate(var(--rot));
            transition: transform 0.2s ease, box-shadow 0.2s ease, z-index 0s;
            cursor: default;
            word-break: break-word;
            min-height: 135px;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
          }
          .attic-postit::after {
            content: '';
            position: absolute;
            right: 0;
            bottom: 0;
            width: 16px;
            height: 16px;
            background: linear-gradient(135deg, transparent 50%, var(--fold) 50%);
            border-radius: 0 0 2px 0;
            opacity: 0.7;
          }
          .attic-postit:hover {
            transform: translate(var(--tx), calc(var(--ty) - 4px)) rotate(0deg) scale(1.04);
            box-shadow: 4px 12px 22px rgba(30, 16, 6, 0.38);
            z-index: 20;
          }
          .attic-postit.is-locked {
            border: 1.5px dashed #9e8160;
          }
          .postit-pin {
            position: absolute;
            top: 7px;
            left: 50%;
            transform: translateX(-50%);
            width: 11px;
            height: 11px;
            border-radius: 50%;
            box-shadow: 0 2px 4px rgba(0,0,0,0.35), inset -2px -2px 3px rgba(0,0,0,0.25), inset 2px 2px 3px rgba(255,255,255,0.45);
          }
          .postit-tape {
            position: absolute;
            top: -8px;
            left: 50%;
            transform: translateX(-50%) rotate(-2deg);
            width: 48px;
            height: 16px;
            background: rgba(255, 250, 235, 0.62);
            border-left: 1px dotted rgba(160, 130, 95, 0.35);
            border-right: 1px dotted rgba(160, 130, 95, 0.35);
            box-shadow: 0 1px 3px rgba(0,0,0,0.12);
          }
          .postit-meta {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 6px;
            font-size: 0.72rem;
            color: #6b513c;
            margin-bottom: 8px;
          }
          .postit-body {
            font-family: var(--serif);
            font-size: 0.9rem;
            line-height: 1.55;
            white-space: pre-wrap;
            color: #2b1d14;
            margin-bottom: 10px;
          }
          .attic-postit.is-locked .postit-body {
            color: #7a6046;
            font-style: italic;
          }
          .postit-author {
            font-size: 0.76rem;
            font-weight: 700;
            color: #543b28;
            text-align: right;
            padding-right: 10px;
          }
        </style>

        <div style="background:#f2e7d5; padding:14px; border-radius:12px; margin-bottom:16px;">
          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
            <select id="sel-cap-type" class="select-field" style="flex:1; min-width:200px;">
              <option value="NORMAL">🌙 지금 바로 읽는 창가 방명록</option>
              <option value="MEETUP_DAY">🕰️ 이번 달 북토크 당일에 열리는 타임캡슐</option>
              <option value="AFTER_FINISH">🗝️ 이 책 4가지 미션 완독 후 열리는 타임캡슐</option>
            </select>
          </div>
          <div id="cap-extra-row" class="hidden" style="margin-bottom:8px;">
            ${renderBookSelectorHtml(curBook ? curBook.bookId : '', 'sel-cap-book')}
          </div>
          <textarea id="inp-cap-text" class="textarea-field" rows="3" placeholder="다락방 안부 인사나, 책을 펼치기 전의 첫인상·기대감을 포스트잇에 적어 붙여보세요."></textarea>
          <button id="btn-save-cap" class="btn-primary" style="margin-top:8px;">📌 메모판에 포스트잇 붙이기</button>
        </div>

        <div class="attic-corkboard">${notesHtml}</div>
      </div>`
    );

    const typeSel = document.getElementById('sel-cap-type');
    const extraRow = document.getElementById('cap-extra-row');
    typeSel.onchange = () => {
      extraRow.classList.toggle('hidden', typeSel.value === 'NORMAL');
    };

    document.getElementById('btn-save-cap').onclick = async (e) => {
      const content = document.getElementById('inp-cap-text').value.trim();
      if (!content) return Attic.toast('쪽지 내용을 입력해 주세요.');
      const cType = typeSel.value;
      const bookSel = document.getElementById('sel-cap-book');
      const pickedBookId = bookSel ? bookSel.value : '';
      const pickedBook = getBooks().find((b) => b.bookId === pickedBookId);
      const unlockDate = cType === 'MEETUP_DAY' && pickedBook ? pickedBook.booktalkDate : '';

      e.currentTarget.disabled = true;
      try {
        const res = await Attic.api('ADD_CAPSULE', {
          capsuleType: cType,
          targetBookId: pickedBookId,
          unlockDate: unlockDate,
          content: content
        });
        Attic.toast(res.message);
        if (res.success) {
          await Attic.refreshAtticData();
          openWindowCapsuleModal();
        }
      } catch (err) {
        Attic.toast(err.message);
      } finally {
        e.currentTarget.disabled = false;
      }
    };
  }

  /* ================= 7. 벽걸이 달력 (북토크 빨간 동그라미 일정 확대) ================= */
  let calYear = new Date().getFullYear();
  let calMonth = new Date().getMonth() + 1;

  function openCalendarModal() {
    const schedules = ((Attic.data && Attic.data.schedules) || []).slice();
    // 선정 도서에 입력된 북토크 날짜도 달력 동그라미에 자동 병합
    getBooks().forEach((b) => {
      if (b.booktalkDate) {
        schedules.push({
          eventId: 'BOOK_' + b.bookId,
          eventDate: b.booktalkDate,
          title: `📖 ${b.monthNo}월 북토크 (${b.title})`,
          circleColor: '#c94038',
          description: '다락방 정기 북토크 모임일'
        });
      }
    });

    const firstDay = new Date(calYear, calMonth - 1, 1).getDay();
    const lastDate = new Date(calYear, calMonth, 0).getDate();
    const ymPrefix = `${calYear}-${String(calMonth).padStart(2, '0')}`;

    let cells = '';
    for (let i = 0; i < firstDay; i++) cells += `<div style="min-height:66px; background:#f5ede0; border-radius:8px; opacity:0.45;"></div>`;
    for (let d = 1; d <= lastDate; d++) {
      const dateStr = `${ymPrefix}-${String(d).padStart(2, '0')}`;
      const dayEvents = schedules.filter((s) => s.eventDate === dateStr);
      const hasEvt = dayEvents.length > 0;
      const circleCol = hasEvt ? dayEvents[0].circleColor || '#c94038' : 'transparent';

      cells += `
        <div style="min-height:72px; background:#fffdf9; border:1px solid #e2d2ba; border-radius:8px; padding:6px; position:relative;">
          <span style="
            display:inline-flex; width:26px; height:26px; align-items:center; justify-content:center;
            border-radius:50%; font-weight:700; font-size:0.84rem;
            border:${hasEvt ? `2.5px solid ${esc(circleCol)}` : 'none'};
            color:${hasEvt ? esc(circleCol) : 'var(--ink-main)'};
          ">${d}</span>
          ${dayEvents
            .map(
              (ev) =>
                `<div style="font-size:0.7rem; margin-top:3px; color:${esc(ev.circleColor || '#c94038')}; font-weight:600; line-height:1.25;">${esc(ev.title)}</div>`
            )
            .join('')}
        </div>`;
    }

    const monthEvents = schedules.filter((s) => String(s.eventDate).indexOf(ymPrefix) === 0);
    const isAdmin = Attic.data && Attic.data.me && Attic.data.me.role === 'ADMIN';

    Attic.openModal(
      '📅 다락방 벽걸이 달력',
      `<div>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
          <button id="cal-prev" class="btn-outline">◀ 이전 달</button>
          <h3 style="font-family:var(--serif); font-size:1.25rem;">${calYear}년 ${calMonth}월</h3>
          <button id="cal-next" class="btn-outline">다음 달 ▶</button>
        </div>
        <div style="display:grid; grid-template-columns:repeat(7, 1fr); gap:6px; text-align:center; font-size:0.78rem; font-weight:700; margin-bottom:6px; color:var(--ink-sub);">
          <span style="color:#c94038;">일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span>
        </div>
        <div style="display:grid; grid-template-columns:repeat(7, 1fr); gap:6px; margin-bottom:16px;">${cells}</div>

        <div style="background:#f3e8d6; padding:12px 14px; border-radius:12px;">
          <strong>⭕ 이달의 주요 다락방 일정</strong>
          <div style="margin-top:8px; display:grid; gap:6px; font-size:0.88rem;">
            ${
              monthEvents.length
                ? monthEvents
                    .map(
                      (ev) => `<div style="display:flex; justify-content:space-between; align-items:center;">
                        <span><strong>${esc(ev.eventDate)}</strong> · ${esc(ev.title)} ${ev.description ? `(${esc(ev.description)})` : ''}</span>
                        ${
                          isAdmin && String(ev.eventId).indexOf('EVT-') === 0
                            ? `<button class="btn-outline" data-del-evt="${esc(ev.eventId)}" style="padding:2px 8px; font-size:0.75rem;">삭제</button>`
                            : ''
                        }
                      </div>`
                    )
                    .join('')
                : `<span style="color:var(--ink-sub);">등록된 일정이 없습니다.</span>`
            }
          </div>
          ${
            isAdmin
              ? `<div style="margin-top:12px; padding-top:10px; border-top:1px dashed #cbb596; display:flex; gap:6px; flex-wrap:wrap;">
                  <input type="date" id="adm-cal-date" class="input-field" style="width:155px;" value="${ymPrefix}-25" />
                  <input type="text" id="adm-cal-title" class="input-field" style="flex:1; min-width:160px;" placeholder="일정 제목 (예: 1월 정기 북토크)" />
                  <button id="adm-cal-add" class="btn-primary">⭕ 동그라미 추가</button>
                </div>`
              : ''
          }
        </div>
      </div>`
    );

    document.getElementById('cal-prev').onclick = () => {
      calMonth--;
      if (calMonth < 1) { calMonth = 12; calYear--; }
      openCalendarModal();
    };
    document.getElementById('cal-next').onclick = () => {
      calMonth++;
      if (calMonth > 12) { calMonth = 1; calYear++; }
      openCalendarModal();
    };

    document.querySelectorAll('[data-del-evt]').forEach((btn) => {
      btn.onclick = async () => {
        const res = await Attic.api('ADMIN_DELETE_SCHEDULE', { eventId: btn.dataset.delEvt });
        Attic.toast(res.message);
        await Attic.refreshAtticData();
        openCalendarModal();
      };
    });

    const addBtn = document.getElementById('adm-cal-add');
    if (addBtn) {
      addBtn.onclick = async () => {
        const dVal = document.getElementById('adm-cal-date').value;
        const tVal = document.getElementById('adm-cal-title').value.trim();
        if (!dVal || !tVal) return Attic.toast('날짜와 일정 제목을 입력해 주세요.');
        const res = await Attic.api('ADMIN_SAVE_SCHEDULE', {
          eventDate: dVal,
          title: tVal,
          circleColor: '#c94038'
        });
        Attic.toast(res.message);
        await Attic.refreshAtticData();
        openCalendarModal();
      };
    }
  }

  /* ================= 8. 클럽장 전용 비밀 서랍 (노코드 통합 관리 패널) ================= */
  async function openAdminDrawer(activeTab) {
    const tab = activeTab || 'MEMBERS';
    Attic.openModal(
      '🗝️ 클럽장 전용 비밀 서랍 (관리자 패널)',
      `<div>
        <div class="tabs-row">
          <button class="tab-chip ${tab === 'MEMBERS' ? 'active' : ''}" data-adm-tab="MEMBERS">👥 멤버 · 코드 · 출석 · 가명화</button>
          <button class="tab-chip ${tab === 'BOOKS' ? 'active' : ''}" data-adm-tab="BOOKS">📚 시즌 5권 도서 설정</button>
          <button class="tab-chip ${tab === 'QUIZ' ? 'active' : ''}" data-adm-tab="QUIZ">🐾 삼색이 10문항 퀴즈 출제</button>
          <button class="tab-chip ${tab === 'CONFIG' ? 'active' : ''}" data-adm-tab="CONFIG">⚙️ 화상모임 · 화로 · 라디오 설정</button>
        </div>
        <div id="adm-panel-body">데이터를 불러오는 중...</div>
      </div>`
    );

    document.querySelectorAll('[data-adm-tab]').forEach((b) => {
      b.onclick = () => openAdminDrawer(b.dataset.admTab);
    });

    const body = document.getElementById('adm-panel-body');

    if (tab === 'MEMBERS') {
      const res = await Attic.api('ADMIN_GET_MEMBERS', {});
      const list = (res && res.members) || [];
      const curBook = getCurrentBook();

      body.innerHTML = `
        <div style="background:#f2e7d5; padding:12px; border-radius:12px; margin-bottom:14px; display:flex; gap:8px; flex-wrap:wrap;">
          <input id="adm-new-nick" class="input-field" style="flex:1; min-width:140px;" placeholder="새 멤버 닉네임" />
          <input id="adm-new-code" class="input-field" style="flex:1; min-width:160px;" placeholder="지정 암호 (비워두면 자동생성)" />
          <button id="adm-btn-add-mem" class="btn-primary">➕ 멤버 코드 발급</button>
        </div>
        <div style="display:grid; gap:8px;">
          ${list
            .map(
              (m) => `
            <div style="background:#fffdf9; border:1px solid #dcc9ad; padding:11px 13px; border-radius:10px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
              <div>
                <strong>${esc(m.nickname)}</strong> <span style="font-size:0.78rem; color:var(--ink-sub);">(${esc(m.uid)})</span>
                <span style="font-size:0.76rem; padding:2px 7px; border-radius:99px; background:${
                  m.status === 'Active' ? '#d9f2e3' : m.status === 'Suspended' ? '#ffd9d6' : '#eee'
                };">${esc(m.status)}</span>
                <div style="font-size:0.8rem; color:var(--ink-sub); margin-top:3px;">
                  암호: <code>${esc(m.accessCode)}</code> · 기수: ${esc(m.seasons)} · 시즌 <strong>${m.seasonPoints}P</strong>
                </div>
              </div>
              <div style="display:flex; gap:5px; flex-wrap:wrap;">
                ${
                  curBook
                    ? `<button class="btn-outline" data-adm-attend="${esc(m.uid)}" style="font-size:0.76rem;">☕ 이달 출석+50P</button>`
                    : ''
                }
                <button class="btn-outline" data-adm-toggle="${esc(m.uid)}" data-cur="${esc(m.status)}" style="font-size:0.76rem;">
                  ${m.status === 'Suspended' ? '🔓 정지 해제' : '🚫 1초 차단(유출방지)'}
                </button>
                <button class="btn-outline" data-adm-anon="${esc(m.uid)}" style="font-size:0.76rem; color:#a8071a;">🧹 만료 익명화</button>
              </div>
            </div>`
            )
            .join('')}
        </div>
      `;

      document.getElementById('adm-btn-add-mem').onclick = async () => {
        const nick = document.getElementById('adm-new-nick').value.trim();
        const code = document.getElementById('adm-new-code').value.trim();
        const r = await Attic.api('ADMIN_ADD_MEMBER', { nickname: nick, accessCode: code });
        Attic.toast(r.message, 4000);
        await Attic.refreshAtticData();
        openAdminDrawer('MEMBERS');
      };

      body.querySelectorAll('[data-adm-attend]').forEach((b) => {
        b.onclick = async () => {
          const r = await Attic.api('ADMIN_GRANT_ATTENDANCE', {
            targetUid: b.dataset.admAttend,
            bookId: curBook.bookId,
            monthNo: curBook.monthNo
          });
          Attic.toast(r.message);
          await Attic.refreshAtticData();
          openAdminDrawer('MEMBERS');
        };
      });

      body.querySelectorAll('[data-adm-toggle]').forEach((b) => {
        b.onclick = async () => {
          const nextStatus = b.dataset.cur === 'Suspended' ? 'Active' : 'Suspended';
          const r = await Attic.api('ADMIN_UPDATE_MEMBER', { targetUid: b.dataset.admToggle, status: nextStatus });
          Attic.toast(r.message);
          await Attic.refreshAtticData();
          openAdminDrawer('MEMBERS');
        };
      });

      body.querySelectorAll('[data-adm-anon]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('보관 기한이 만료된 멤버의 입장 코드를 영구 파기하고 작성자명을 익명화하시겠습니까?')) return;
          const r = await Attic.api('ADMIN_ANONYMIZE_MEMBER', { targetUid: b.dataset.admAnon });
          Attic.toast(r.message);
          await Attic.refreshAtticData();
          openAdminDrawer('MEMBERS');
        };
      });
    } else if (tab === 'BOOKS') {
      body.innerHTML = `
        <div style="display:grid; gap:9px; background:#fffdf9; padding:14px; border-radius:12px; border:1px solid #dcc9ad;">
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <select id="adm-b-month" class="select-field" style="width:110px;">
              <option value="1">1월차</option><option value="2">2월차</option><option value="3">3월차</option><option value="4">4월차</option><option value="5">5월차</option>
            </select>
            <input id="adm-b-title" class="input-field" style="flex:1; min-width:180px;" placeholder="도서 제목" />
            <input id="adm-b-author" class="input-field" style="width:150px;" placeholder="저자명" />
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <input id="adm-b-cover" class="input-field" style="flex:1; min-width:180px;" placeholder="책 표지 이미지 URL (선택)" />
            <label style="display:flex; align-items:center; gap:4px; font-size:0.8rem; background:#f3e8d6; padding:3px 8px; border-radius:8px;">
              책등색 <input id="adm-b-color" type="color" value="#6b4423" style="width:34px; height:30px; border:none; cursor:pointer; background:none;" title="책등 배경 색상" />
            </label>
            <label style="display:flex; align-items:center; gap:4px; font-size:0.8rem; background:#f3e8d6; padding:3px 8px; border-radius:8px;">
              글씨색 <input id="adm-b-textcolor" type="color" value="#fff6e5" style="width:34px; height:30px; border:none; cursor:pointer; background:none;" title="책등 글씨 색상" />
            </label>
            <input id="adm-b-date" type="date" class="input-field" style="width:150px;" title="북토크 날짜" />
            <input id="adm-b-attcode" class="input-field" style="width:130px;" placeholder="출석암호(ATTEND_1)" />
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <input id="adm-b-kyobo" class="input-field" style="flex:1;" placeholder="교보문고 링크 (비워두면 제목 자동검색)" />
            <input id="adm-b-aladin" class="input-field" style="flex:1;" placeholder="알라딘 링크 (비워두면 제목 자동검색)" />
          </div>
          <textarea id="adm-b-note" class="textarea-field" rows="3" placeholder="클럽장의 책 선정 이유 및 큐레이션 소개글"></textarea>
          <button id="adm-btn-save-book" class="btn-primary">📚 서가에 도서 등록 / 수정 저장</button>
        </div>
      `;

      // 책등 배경색을 변경하면 밝기를 계산해 잘 보이는 글씨색을 자동 추천
      document.getElementById('adm-b-color').addEventListener('input', (e) => {
        document.getElementById('adm-b-textcolor').value = getAutoContrastColor(e.target.value);
      });

      const fillFormByMonth = (mNo) => {
        const exist = getBooks().find((b) => Number(b.monthNo) === Number(mNo));
        if (!exist) {
          document.getElementById('adm-b-title').value = '';
          document.getElementById('adm-b-author').value = '';
          document.getElementById('adm-b-cover').value = '';
          document.getElementById('adm-b-color').value = '#6b4423';
          document.getElementById('adm-b-textcolor').value = '#fff6e5';
          document.getElementById('adm-b-date').value = '';
          document.getElementById('adm-b-kyobo').value = '';
          document.getElementById('adm-b-aladin').value = '';
          document.getElementById('adm-b-note').value = '';
          return;
        }
        const sc = parseSpineColors(exist.spineColor);
        document.getElementById('adm-b-title').value = exist.title || '';
        document.getElementById('adm-b-author').value = exist.author || '';
        document.getElementById('adm-b-cover').value = exist.coverUrl || '';
        document.getElementById('adm-b-color').value = sc.bg;
        document.getElementById('adm-b-textcolor').value = sc.fg;
        document.getElementById('adm-b-date').value = exist.booktalkDate || '';
        document.getElementById('adm-b-kyobo').value = exist.kyoboUrl || '';
        document.getElementById('adm-b-aladin').value = exist.aladinUrl || '';
        document.getElementById('adm-b-note').value = exist.curatorNote || '';
      };
      fillFormByMonth(1);
      document.getElementById('adm-b-month').onchange = (e) => fillFormByMonth(e.target.value);

      document.getElementById('adm-btn-save-book').onclick = async () => {
        const mNo = Number(document.getElementById('adm-b-month').value);
        const exist = getBooks().find((b) => Number(b.monthNo) === mNo);
        const bgCol = document.getElementById('adm-b-color').value;
        const fgCol = document.getElementById('adm-b-textcolor').value;
        const bookData = {
          monthNo: mNo,
          bookId: exist ? exist.bookId : undefined,
          title: document.getElementById('adm-b-title').value.trim(),
          author: document.getElementById('adm-b-author').value.trim(),
          coverUrl: document.getElementById('adm-b-cover').value.trim(),
          spineColor: `${bgCol}|${fgCol}`,
          booktalkDate: document.getElementById('adm-b-date').value,
          attendanceCode: document.getElementById('adm-b-attcode').value.trim(),
          kyoboUrl: document.getElementById('adm-b-kyobo').value.trim(),
          aladinUrl: document.getElementById('adm-b-aladin').value.trim(),
          curatorNote: document.getElementById('adm-b-note').value.trim()
        };
        if (!bookData.title) return Attic.toast('도서 제목을 입력해 주세요.');
        const r = await Attic.api('ADMIN_UPSERT_BOOK', { bookData: bookData });
        Attic.toast(r.message);
        await Attic.refreshAtticData();
      };
    } else if (tab === 'QUIZ') {
      const curBook = getCurrentBook();
      const qInputs = Array.from({ length: 10 }, (_, idx) => {
        const no = idx + 1;
        return `
          <div style="background:#fffdf9; border:1px solid #dcc9ad; padding:10px; border-radius:10px; margin-bottom:8px;">
            <strong>문제 ${no}번</strong>
            <input class="input-field q-text" data-qno="${no}" style="margin:6px 0;" placeholder="${no}번 질문 입력" />
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-bottom:6px;">
              <input class="input-field q-o1" placeholder="보기 1" />
              <input class="input-field q-o2" placeholder="보기 2" />
              <input class="input-field q-o3" placeholder="보기 3" />
              <input class="input-field q-o4" placeholder="보기 4" />
            </div>
            <div style="display:flex; gap:8px;">
              <select class="select-field q-ans" style="width:130px;">
                <option value="1">정답: 1번</option><option value="2">정답: 2번</option><option value="3">정답: 3번</option><option value="4">정답: 4번</option>
              </select>
              <input class="input-field q-exp" placeholder="정답 해설 (선택)" />
            </div>
          </div>`;
      }).join('');

      body.innerHTML = `
        <div style="margin-bottom:10px;">${renderBookSelectorHtml(curBook ? curBook.bookId : '', 'adm-quiz-book')}</div>
        <div id="adm-quiz-list" style="max-height:46vh; overflow-y:auto; padding-right:4px;">${qInputs}</div>
        <button id="adm-btn-save-quiz" class="btn-primary" style="margin-top:10px; width:100%;">🐾 퀴즈 문항 일괄 저장하기</button>
      `;

      document.getElementById('adm-btn-save-quiz').onclick = async () => {
        const bSel = document.getElementById('adm-quiz-book');
        if (!bSel) return;
        const cards = body.querySelectorAll('#adm-quiz-list > div');
        const quizList = [];
        cards.forEach((card, i) => {
          const qStr = card.querySelector('.q-text').value.trim();
          if (qStr) {
            quizList.push({
              qNo: i + 1,
              question: qStr,
              opt1: card.querySelector('.q-o1').value.trim() || 'O',
              opt2: card.querySelector('.q-o2').value.trim() || 'X',
              opt3: card.querySelector('.q-o3').value.trim() || '-',
              opt4: card.querySelector('.q-o4').value.trim() || '-',
              answerNo: Number(card.querySelector('.q-ans').value || 1),
              explanation: card.querySelector('.q-exp').value.trim()
            });
          }
        });
        if (!quizList.length) return Attic.toast('최소 1문제 이상 입력해 주세요.');
        const r = await Attic.api('ADMIN_SAVE_QUIZZES', { bookId: bSel.value, quizList: quizList });
        Attic.toast(r.message);
        await Attic.refreshAtticData();
      };
    } else if (tab === 'CONFIG') {
      const cfg = (Attic.data && Attic.data.config) || {};
      const th = cfg.stoveThresholds || [0, 500, 1200, 2500];
      body.innerHTML = `
        <div style="display:grid; gap:10px; background:#fffdf9; padding:14px; border-radius:12px; border:1px solid #dcc9ad;">
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <label style="flex:1;">현재 기수명 <input id="cfg-season" class="input-field" value="${esc(cfg.currentSeason || '1기')}" /></label>
            <label style="width:130px;">현재 진행 월차(1~5) <input id="cfg-month" type="number" min="1" max="5" class="input-field" value="${cfg.currentMonthNo || 1}" /></label>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <label style="flex:2; min-width:220px;">🎥 Zoom / 구글 미트 화상모임 URL
              <input id="cfg-meet-url" class="input-field" value="${esc(cfg.meetingUrl || '')}" placeholder="https://zoom.us/j/... 또는 https://meet.google.com/..." />
            </label>
            <label style="flex:1; min-width:150px;">모임 버튼 노출 모드
              <select id="cfg-meet-mode" class="select-field">
                <option value="AUTO" ${cfg.meetingMode === 'AUTO' ? 'selected' : ''}>AUTO (북토크 당일 자동 켜짐)</option>
                <option value="ON" ${cfg.meetingMode === 'ON' ? 'selected' : ''}>ON (항상 화면에 띄우기)</option>
                <option value="OFF" ${cfg.meetingMode === 'OFF' ? 'selected' : ''}>OFF (숨기기)</option>
              </select>
            </label>
          </div>
          <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:8px;">
            <label>화로 2단계(장작불) 총점 <input id="cfg-st2" type="number" class="input-field" value="${th[1]}" /></label>
            <label>화로 3단계(주전자 끓음) <input id="cfg-st3" type="number" class="input-field" value="${th[2]}" /></label>
            <label>화로 4단계(다과 만찬) <input id="cfg-st4" type="number" class="input-field" value="${th[3]}" /></label>
          </div>
          <label>다락방 한 줄 공지 <input id="cfg-notice" class="input-field" value="${esc(cfg.notice || '')}" /></label>
          <button id="adm-btn-save-cfg" class="btn-primary">⚙️ 환경설정 즉시 반영하기</button>
        </div>
      `;

      document.getElementById('adm-btn-save-cfg').onclick = async () => {
        const updates = {
          CURRENT_SEASON: document.getElementById('cfg-season').value.trim(),
          CURRENT_MONTH_NO: document.getElementById('cfg-month').value.trim(),
          MEETING_URL: document.getElementById('cfg-meet-url').value.trim(),
          MEETING_MODE: document.getElementById('cfg-meet-mode').value,
          STOVE_STAGE2_POINTS: document.getElementById('cfg-st2').value.trim(),
          STOVE_STAGE3_POINTS: document.getElementById('cfg-st3').value.trim(),
          STOVE_STAGE4_POINTS: document.getElementById('cfg-st4').value.trim(),
          ATTIC_NOTICE: document.getElementById('cfg-notice').value.trim()
        };
        const r = await Attic.api('ADMIN_UPDATE_CONFIG', { updates: updates });
        Attic.toast(r.message);
        await Attic.refreshAtticData();
      };
    }
  }

  /* ================= 코어 핫스팟 라우터와 연결 ================= */
  window.AtticFeatures = {
    openAdminDrawer: openAdminDrawer,
    openSpot: function (spotKey) {
      switch (spotKey) {
        case 'bookshelf':
          return openBookshelfModal('OVERVIEW');
        case 'polaroid':
          return openPolaroidModal();
        case 'corkboard':
          return openSharedRecordBoard('BOOKMARK');
        case 'notebook':
          return openSharedRecordBoard('MEMO');
        case 'cat':
          return openCatQuizModal();
        case 'window':
          return openWindowCapsuleModal();
        case 'calendar':
          return openCalendarModal();
        default:
          return Attic.toast('준비 중인 공간입니다.');
      }
    }
  };
})();
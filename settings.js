/**
 * [다락방 북클럽] 클럽장 전용 커스터마이징 설정 파일 (settings.js)
 * - 이미지 경로, 클릭 영역(%) 위치, 조명 농도, 소품 목록을 이 파일 하나에서 쉽게 수정할 수 있습니다.
 */
window.ATTIC_CONFIG = {
  // 1. 백엔드 서버 연결 설정 (배포하신 Apps Script 웹 앱 /exec 주소를 여기에 넣으세요!)
  API_URL: 'https://script.google.com/macros/s/AKfycbyptnmamvghkYsNNzpJh6RAp9ZvF_TexDDqVPOsmk9DmeoXAGg8C3w9iXNVn32JrA0CDA/exec',
  CLUB_CLIENT_KEY: 'ATTIC_CLUB_2026_V1',
  CLUB_TITLE: '다락방 북클럽',

  // 2. 배경 이미지 경로 (나중에 창문 유리를 투명 PNG로 따시면 WINDOW_TRANSPARENT_PNG를 true로 바꾸세요!)
  IMAGES: {
    ENTRY_BG: './images/entry_bg.png',
    MAIN_BG: './images/attic_main.png',
    BG_SCALE: 1.0,
    WINDOW_TRANSPARENT_PNG: false
  },

  // 3. 환경/감성 연출 세부 조절값
  AMBIENCE: {
    LATITUDE: 37.65,             // 일출/일몰 계산 기준 위도 (서울/고양)
    CAT_POSE_INTERVAL_SEC: 25,   // 삼색이 자동 자세 변경 주기(초)
    DEFAULT_RADIO_VOLUME: 0.45,  // 라디오 기본 볼륨 (0.0 ~ 1.0)
    NIGHT_DARKNESS: 0.62,        // 밤 시간대 실내 어두움 농도 (0.3 ~ 0.85)
    DAY_SUNBEAM_OPACITY: 0.48,   // 낮 시간대 창가 햇살(God Ray) 진하기
    SHOW_WEATHER_DIAL: true      // 상단 시간/절기/날씨 미리보기 다이얼 노출 여부
  },

  // 4. 다락방 메인 이미지(attic_main.png) 기준 클릭 핫스팟 위치 (% 좌표)
  // ※ 관리자 로그인 시 [📐 위치 편집] 버튼으로 마우스 드래그 측정 후 숫자만 바꾸면 즉시 반영됩니다.
  HOTSPOTS: {
    bookshelf: { left: 17.2, top: 54.2, width: 22.5, height: 54.5, icon: '📚', label: '다락방 서가 (시즌 5권 & 개인 책장)' },
    radio:     { left: 15.6, top: 59.6, width: 6.2,  height: 8.8,  icon: '📻', label: '빈티지 라디오 & ASMR' },
    stove:     { left: 33.2, top: 58.6, width: 9.0,  height: 24.0, icon: '🔥', label: '다락방 무쇠 화로 & 주전자' },
    window:    { left: 56.5, top: 33.2, width: 17.2, height: 30.5, icon: '🌙', label: '창가 방명록 & 타임캡슐' },
    cat:       { left: 61.0, top: 54.5, width: 8.5,  height: 10.5, icon: '🐾', label: '삼색이 팝업 퀴즈 (10문항)' },
    corkboard: { left: 78.5, top: 38.6, width: 18.6, height: 23.8, icon: '📌', label: '코르크 보드 (이달의 북마크)' },
    notebook:  { left: 79.9, top: 57.1, width: 8.8,  height: 5.5,  icon: '📖', label: '펼쳐진 노트 (독서 감상)' },
    calendar:  { left: 93.7, top: 41.8, width: 5.8,  height: 23.5, icon: '📅', label: '벽걸이 달력 (북토크 일정)' },
    tangerine: { left: 40.3, top: 70.2, width: 7.0,  height: 8.2,  icon: '🍊', label: '귤 바구니 까먹기' },
    polaroid:  { left: 44.4, top: 76.1, width: 8.8,  height: 6.6,  icon: '📷', label: '코타츠 폴라로이드 (책 사진첩)' },
    ladderOut: { left: 86.6, top: 83.5, width: 20.0, height: 31.0, icon: '🪜', label: '사다리 내려가기 (로그아웃)' }
  },

  // 5. 멤버 각자 선택 가능한 30종 다락방 개인 소품 프리셋
  TRINKETS: [
    { id: 'fountain_pen', icon: '🖋️', name: '빈티지 만년필' },
    { id: 'brass_loupe',  icon: '🔍', name: '황동 돋보기' },
    { id: 'quill_ink',    icon: '🪶', name: '깃털 펜과 잉크' },
    { id: 'leather_note', icon: '📓', name: '가죽 독서노트' },
    { id: 'hourglass',    icon: '⏳', name: '나무 모래시계' },
    { id: 'pressed_leaf', icon: '🌿', name: '압화 책갈피' },
    { id: 'film_camera',  icon: '📷', name: '필름 카메라' },
    { id: 'music_box',    icon: '🎠', name: '태엽 오르골' },
    { id: 'black_tea',    icon: '☕', name: '따뜻한 홍차잔' },
    { id: 'succulent',    icon: '🪴', name: '다육이 미니화분' },
    { id: 'snow_globe',   icon: '🔮', name: '겨울 스노우볼' },
    { id: 'mini_globe',   icon: '🌍', name: '황동 미니 지구본' },
    { id: 'soy_candle',   icon: '🕯️', name: '우드윅 향초' },
    { id: 'yarn_basket',  icon: '🧶', name: '뜨개질 털실 바구니' },
    { id: 'tarot_deck',   icon: '🃏', name: '별자리 타로 덱' },
    { id: 'pocket_watch', icon: '🧭', name: '회중시계 나침반' },
    { id: 'vinyl_lp',     icon: '💿', name: '재즈 미니 LP판' },
    { id: 'brass_bell',   icon: '🔔', name: '작은 탁상 종' },
    { id: 'origami_bird', icon: '🕊️', name: '종이학 모빌' },
    { id: 'acorn_jar',    icon: '🌰', name: '도토리 유리병' },
    { id: 'dried_rose',   icon: '🥀', name: '말린 장미 꽃다발' },
    { id: 'telescope',    icon: '🔭', name: '별빛 단안경' },
    { id: 'typewriter',   icon: '⌨️', name: '미니어처 타자기' },
    { id: 'seal_stamp',   icon: '💌', name: '실링 왁스 스탬프' },
    { id: 'ceramic_cat',  icon: '🐈', name: '도자기 고양이 인형' },
    { id: 'wooden_pipe',  icon: '🎻', name: '미니 바이올린' },
    { id: 'tea_canister', icon: '🫖', name: '양철 찻잎 통' },
    { id: 'seashell',     icon: '🐚', name: '파도소리 소라껍데기' },
    { id: 'star_lamp',    icon: '🏮', name: '스테인드글라스 등불' },
    { id: ' brass_key',   icon: '🗝️', name: '비밀 서재 열쇠' }
  ]
};
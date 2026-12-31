# 오목

휴대폰 브라우저에서 두는 오목. 설치와 빌드가 필요 없는 정적 웹 페이지입니다.

- **상대**: AI(쉬움·보통·어려움), 온라인(초대 링크), 폰 하나로 둘이
- **판**: 일반판 15×15, 끝없는 무한판
- **규칙**: 5개 이상 이으면 승리. 쌍삼 금지는 선택
- **먼 수 확인**: 상대가 두면 화면이 따라가고, 7칸 이상 떨어진 수는 알림이 뜹니다. 화면 밖의 돌은 방향과 거리가 적힌 화살표와 미니맵에 보이고, 화면 밖에 상대의 열린 3이나 4가 생기면 빨갛게 경고합니다.

## 실행

    python3 -m http.server 8000

## 테스트

    node --test test/engine.test.js

## 구성

- `engine.js`: 규칙, 위협 찾기, AI (웹 워커에서도 실행)
- `app.js`: 화면, 입력, 온라인 대전
- `sounds/`: 돌 소리. 위키미디어 공용의 퍼블릭 도메인 녹음 (출처는 `sounds/README.md`)
- `vendor/mqtt.min.js`: MQTT.js 5.10.1 (MIT)

온라인 대전은 공개 MQTT 중계 서버(broker.emqx.io, broker.hivemq.com)를 씁니다. 별도 서버나 가입이 필요 없는 대신,
암호화되지 않은 판 상태(돌의 위치)가 공개 서버를 지나고 서버 사정에 따라 끊길 수 있습니다.
개인 정보는 보내지 않으며, 판은 양쪽 폰에도 저장되어 다시 연결되면 이어집니다.

## 글꼴

`font.woff2`는 Pretendard 1.3.9(SIL OFL 1.1)에서 화면에 쓰는 글자만 추린 것입니다. 문구를 바꿔 새 글자가 생기면
`pyftsubset PretendardVariable.woff2 --text-file=<index.html과 app.js를 합친 파일> --flavor=woff2 --output-file=font.woff2`로 다시 만듭니다.

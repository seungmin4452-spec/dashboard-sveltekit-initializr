---
"@wiax/dashboard-core": patch
---

`DatasetError`의 응답 메시지에 서버 경로·파일 내용·원천 값을 넣지 않는다(보안 점검 M3).

- `jsonSnapshot`: 파일이 없으면 `스냅샷 파일이 없습니다. 배치를 먼저 실행하세요.`(503). 경로는 메시지에서 뺐다.
- `jsonSnapshot`: 파일 읽기 실패(EACCES 등)는 `스냅샷 파일을 읽지 못했습니다.`(503), JSON이 깨졌거나 최상위가 객체가 아니면 `스냅샷 파일 형식이 올바르지 않습니다. 배치를 다시 실행하세요.`(502)인 `DatasetError`로 감싼다. 전에는 Node 원래 오류(경로, 파일 앞부분 포함)가 그대로 나갔다.
- 경로와 원래 오류는 `error.cause`(`{ path, error }`)에만 담는다. 서버 로그에서 확인한다. 응답에는 `error.message`만 내보낸다.
- 계약 위반: 메시지에는 위치(`행.열`)와 사유만 남기고, `num`의 `숫자가 아닙니다` 메시지에서 원천 값을 뺐다. 전체 `ZodError`는 `cause`에 있다.
- `DatasetError` 생성자가 세 번째 인자 `{ cause }`를 받고, `name`이 `'DatasetError'`다.

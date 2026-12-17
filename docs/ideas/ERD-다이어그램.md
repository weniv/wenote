# 아이디어: ERD를 wenote 문서 안에서 (erd 서비스 대체)

> 상태: 아이디어 (2026-10-10). 아직 구현 계획 아님.
> 배경: ERD 그리기 도구 erd(erd.weniv.co.kr)를 2026-10-10에 weniv/weniv-archive로 보관했다. 저장소 README에는 "언제 런칭될 수 있을지 모르겠습니다"라고 적혀 있었고, 2025-03 이후 변경이 없었다.

## 판단: 별도 ERD 앱(exe)은 만들지 않는다

- 손으로 상자를 그리는 ERD 도구는 ERDCloud, dbdiagram.io 같은 무료 서비스가 이미 충분하다. 위니브가 새로 만들어 앞설 지점이 없다.
- 지금 학생과 강사가 실제로 하는 일은 "요구사항 → 테이블 설계 → SQL·모델 코드"이고, 이 흐름은 AI가 텍스트로 가장 잘 처리한다. 그림은 결과를 확인하는 용도다.
- wenote는 이미 Mermaid를 렌더링하고, Mermaid에는 `erDiagram` 문법이 있다. 문서 안의 코드 블록 하나로 ERD를 그리고 고칠 수 있다.

## wenote에서 할 것

1. `erDiagram` 코드 블록을 편집 화면에서 바로 그림으로 보여 주고, 그림을 누르면 코드로 돌아간다.
2. AI 패널·MCP에 다음 동작을 넣는다.
   - 요구사항 문단(PRD) → `erDiagram` 초안
   - `erDiagram` → SQL `CREATE TABLE`, Django 모델, FastAPI(SQLModel) 코드
   - 기존 SQL 덤프나 Django `models.py` → `erDiagram` (역방향)
   - 정규화·관계 검토: 다대다 관계 누락, 외래 키 누락, 이름 규칙 불일치 지적
3. 부트캠프 PRD 템플릿(weniv/PRD_templates)과 연결해 "PRD 문서 → ERD → 코드" 실습을 wenote 문서 하나로 할 수 있게 한다.

## 참고

- 예전 erd 저장소: weniv/weniv-archive의 `2025/erd/`
- erd.weniv.co.kr은 원본 저장소를 GitHub Archive로 두어 당분간 열린다.

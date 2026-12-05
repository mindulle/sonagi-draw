# MinIO 자격증명 교체(로테이션) 및 저장소 위생

작성일: 2026-12-05
관련: `mindulle/sonagi-draw#84`

## 1. 현재 상태 요약 (값은 절대 기록하지 않음)

과거 커밋 `38f01c04`("feat: migrate sonagi-draw image assets to MinIO (S3)")에서
`apps/sync-server/.env` 가 함께 커밋되며 `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY`
평문이 공개 저장소 히스토리에 남았다. 현재 저장소 인덱스에서는 `.env` 를 제거했다.

지문(SHA-256 앞 12자) 비교 결과:

| 키 | 누출본 vs 현재 사용값 | 판정 |
| --- | --- | --- |
| `MINIO_ACCESS_KEY` | **동일** | 여전히 유효 → 즉시 교체 필요 |
| `MINIO_SECRET_KEY` | 다름 | 이미 교체됨 (누출본은 폐기 상태) |

즉, 액세스 키(사용자명)는 그대로 노출되어 있고 시크릿만 바뀐 상태다.
MinIO 내부 정책상 access key 가 같아도 secret 이 다르면 서명이 실패하므로
현재 탈취 위험은 낮지만, 액세스 키 재사용은 감사 추적(access log)에서
정상 트래픽과 공격 트래픽을 구분할 수 없게 만든다. **access key 도 함께 교체**한다.

## 2. 소비자(consumer) 전수 조사

`MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` 를 실제로 읽는 곳:

| 위치 | 읽는 방식 | 비고 |
| --- | --- | --- |
| `apps/sync-server/src/assets.ts` | `process.env.MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` | sync-server 런타임. `apps/sync-server/.env`(600) 로 주입 |
| `packages/mcp-server/server.py` | `~/.config/sonagi/minio.env`(600) 로드, 환경변수 우선 | MCP 서버 (에셋 CDN 업로드) |
| `~/.config/sonagi/minio.env` | 사람이 관리하는 단일 시크릿 파일 | 위 MCP 서버 및 assets 스크립트가 공유 |
| `sonagi-assets` 의 `cdn_uploader.py` (assets-docs / assets-rollout) | 동일 `~/.config/sonagi/minio.env` | 에셋 업로드 파이프라인 |
| `llm-wiki/00_System/scripts/minio_migrate.py`, `list_minio.py`, `list_minio_pdf.py`, `test_minio.py` | `os.getenv(...)` 또는 동일 env 파일 | 위키 에셋 마이그레이션 도구 |
| `sonagi-iac/kubernetes/sonagi-bots/02-deployment.yaml` | `secretKeyRef: sonagi-bots-credentials` 의 `MINIO_ACCESS_KEY`/`MINIO_SECRET_KEY` | K8s Secret 경유. 저장소에 값 없음 |
| `sonagi-iac/roles/eagle_minio_bridge` | Ansible 변수 `minio_access_key` / `minio_secret_key` (vault) | 시스템d Environment 로 주입 |

MinIO 서버 자체는 이 머신의 systemd/docker/K8s 에서 돌지 않는다(로컬 조회 결과 없음).
실서비스 엔드포인트는 `https://cdn.sonagi.space` 이며 별도 호스트에서 운영된다.

## 3. 안전한 교체 절차

> 순서 중요: **새 키 발급 → 소비자 배포 → 구 키 비활성화 → 검증**. 절대
> 구 키를 먼저 지우지 않는다(다운타임 발생).

1. MinIO 관리자(`mc`)에서 새 서비스 계정 발급
   - 새 access key/secret key 생성, 기존과 동일한 정책(`readwrite` on 버킷) 부여
   - 버킷: `sonagi-bucket`(cdn), 필요 시 `assets`
2. 시크릿 파일 갱신 — 값은 채팅/커밋/로그에 절대 출력하지 않는다.
   - `/home/ubuntu/sonagi-draw/apps/sync-server/.env` 의 두 줄 교체 (파일 권한 600 유지)
   - `/home/ubuntu/sonagi-draw-prod/apps/sync-server/.env` 도 동일하게 교체(프로덕션 경로)
   - `~/.config/sonagi/minio.env` 의 두 줄 교체 (MCP 서버·assets·wiki 스크립트 공용)
3. K8s Secret 갱신 (sonagi-bots)
   - `kubectl -n <ns> create secret generic sonagi-bots-credentials --from-literal=MINIO_ACCESS_KEY=... --from-literal=MINIO_SECRET_KEY=... --dry-run=client -o yaml | kubectl apply -f -`
   - 이후 `kubectl rollout restart deploy/<bots>` (파드가 env 를 재로딩하도록)
4. Ansible vault 갱신
   - `minio_access_key` / `minio_secret_key` 를 `ansible-vault edit` 로 교체 후
     `playbooks/deploy-eagle-bridge.yml` 재적용
5. 서비스 재시작
   - sync-server: `docker compose up -d --force-recreate sync-server` 또는 systemd restart
   - MCP 서버 프로세스 재시작 (환경변수는 기동 시 1회 로드)
6. 검증
   - CDN 업로드 1건 성공 확인(`upload_image_to_cdn` 경로)
   - 기존 에셋 다운로드 200 확인
   - MinIO 액세스 로그에서 신규 access key 로만 요청이 찍히는지 확인
7. 구 키 폐기
   - MinIO 에서 이전 서비스 계정 `mc admin user disable` → 로그 확인 후 `mc admin user remove`
   - 24~48시간 관찰 후 삭제(롤백 여지 확보)

## 4. 히스토리 정리(선택, 별도 작업)

`git filter-repo` 로 `38f01c04` 의 `.env` 를 히스토리에서 제거하려면 모든
클론/포크에 force-push 가 필요하고 PR/CI 캐시가 깨진다. 값이 이미 회전되었다면
히스토리 재작성은 필수가 아니다. 진행 시 반드시 별도 티켓으로 분리하고,
`git filter-repo --path apps/sync-server/.env --invert-paths` 후 전체 팀에
재클론 공지. 본 PR 에서는 인덱스에서만 제거했다.

## 5. 런타임 DB(.rooms) 보존하며 pull 하는 방법

`.rooms/*.db` 는 이제 추적되지 않는다. 라이브 서버(`/home/ubuntu/sonagi-draw`)에서
이 PR 을 pull 할 때, 과거 커밋이 추적하던 파일이 삭제 커밋으로 들어오면 로컬
DB 가 지워질 수 있으므로 **pull 전에 백업**한다.

```bash
cd /home/ubuntu/sonagi-draw
# 1) 라이브 룸 DB 백업 (타임스탬프)
cp -a apps/sync-server/.rooms "apps/sync-server/.rooms.bak.$(date +%Y%m%d-%H%M%S)"
# 2) 원격 갱신
git fetch origin
# 3) 추적 해제만 반영 (로컬 파일은 유지됨)
git checkout mindulle/draw-hygiene-pr
git pull --ff-only origin mindulle/draw-hygiene-pr
# 4) 삭제 커밋이 파일을 지웠다면 백업에서 복원
[ -d apps/sync-server/.rooms ] || cp -a apps/sync-server/.rooms.bak.* apps/sync-server/.rooms
# 5) 파일 수 확인 후 서비스 재시작
ls apps/sync-server/.rooms/*.db | wc -l
docker compose restart sync-server   # 또는 systemd
```

`git rm --cached` 는 인덱스에서만 제거하므로 **작업 트리 파일은 삭제되지 않는다**.
다만 다른 브랜치/다른 머신에서 이미 삭제 커밋을 받은 뒤 pull 하면 working tree 에서도
사라질 수 있어 위 백업 단계를 표준 절차로 둔다.

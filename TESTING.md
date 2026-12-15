# Hướng dẫn chạy test

Tài liệu này mô tả cách chạy unit test, API E2E và các kiểm tra tĩnh cho
`nest-vue-with-auth`.

## 1. Yêu cầu

- Node.js 22+
- pnpm 11+
- Docker (cho MySQL test) **hoặc** một MySQL 8 riêng cho test

## 2. Cài đặt

```bash
# Backend
cd backend
pnpm install

# Frontend (cho build/typecheck)
cd ../frontend
pnpm install
```

## 3. DB test

Test E2E cần MySQL 8 riêng, **không dùng chung DB dev/production**.

```bash
# Từ thư mục gốc repo
docker compose -f docker-compose.test.yml up -d
```

Thông tin mặc định (khớp `backend/test/setup-env.ts`):

| Biến | Giá trị |
|---|---|
| Host | `127.0.0.1` |
| Port | `3307` |
| User | `root` |
| Password | `test-root-password` |
| Database | `nest_vue_with_auth_test` |

Có thể override bằng biến môi trường khi chạy test, ví dụ:

```powershell
$env:DB_HOST='127.0.0.1'
$env:DB_PORT='3307'
$env:DB_PASSWORD='...'
pnpm test:e2e
```

`test/setup-env.ts` sẽ **từ chối chạy** nếu tên database không chứa `test`
(tránh xóa nhầm dữ liệu thật). Chỉ đặt `ALLOW_TEST_DB_UNSAFE=true` khi thực sự
hiểu rủi ro.

Migration được chạy tự động khi app test khởi động (`DB_MIGRATIONS_RUN=true`).
Mỗi suite E2E truncate và seed lại dữ liệu trước khi chạy.

## 4. Tài khoản seed cho test

Mật khẩu chung: `Test1234!`

| Username | Role | Ghi chú |
|---|---|---|
| `sa` | `super_admin` | toàn quyền |
| `admin` | `admin` | `manage all` + deny Role/Permission |
| `user` | `user` | không có quyền |
| `read_user` | `reader` | chỉ `read User` |
| `view_user` | `viewer` | chỉ `view User` |
| `inactive` | `user` | `isActive=false` |
| `locked` | `user` | đang bị khóa đăng nhập |
| `must_change` | `reader` | bắt buộc đổi mật khẩu (có `read User` để test interceptor) |

## 5. Các lệnh test

```bash
cd backend

# Unit test (src/**/*.spec.ts)
pnpm test            # chạy toàn bộ unit
pnpm test:unit       # chạy tuần tự (--runInBand)
pnpm test:cov        # kèm coverage

# API E2E (test/**/*.e2e-spec.ts) — cần MySQL test đang chạy
pnpm test:e2e

# Lint (không auto-fix, fail cả warning)
pnpm lint
pnpm lint:fix        # tự sửa prettier/format
```

```bash
cd frontend
pnpm test            # Vitest (src/**/*.spec.ts)
pnpm test:watch      # Vitest watch mode
pnpm build           # vue-tsc + vite build (typecheck)
```

## 6. Kiểm tra bảo mật dependencies

```bash
cd backend
pnpm audit --prod
```

Kỳ vọng: `No known vulnerabilities found` cho production dependencies.

## 7. Cấu trúc test hiện có

```
backend/
  src/**/*.spec.ts            # unit test
  test/
    setup-env.ts              # nạp env test, chặn DB không phải test
    jest-e2e.json             # cấu hình Jest E2E
    utils/
      create-test-app.ts      # bootstrap app giống main.ts
      reset-db.ts             # truncate bảng theo thứ tự an toàn
      seed-test-data.ts       # seed role/permission/user cho test
      auth-agent.ts           # login + giữ cookie + CSRF
    app.e2e-spec.ts           # smoke test hạ tầng
    auth.e2e-spec.ts          # login, refresh rotation/reuse, must-change
    rbac.e2e-spec.ts          # ma trận RBAC, deny-overrides, IDOR super_admin
    users.e2e-spec.ts         # CRUD user, reset pass, xóa mềm/khôi phục, export
    roles-permissions.e2e-spec.ts  # CRUD + validate + bảo vệ super_admin
    audit.e2e-spec.ts         # lọc/chi tiết/export audit, detailSearch allowlist
    login-lockout.e2e-spec.ts # khóa tài khoản sau 10 lần sai
    login-rate-limit.e2e-spec.ts   # 429 sau 5 login/phút
frontend/
  vitest.config.ts            # cấu hình Vitest (environment: node)
  src/lib/permissions.spec.ts # logic `can`: role/permission, deny-overrides, conditions
  src/router/guards.spec.ts   # auth guard: redirect, must-change, RBAC
```

## 8. Ghi chú bảo mật đã kiểm chứng

- **Refresh token lưu bằng SHA-256**, không dùng bcrypt: JWT dài hơn 72 byte nên
  bcrypt sẽ cắt cụt, làm các token rotate của cùng user có prefix giống nhau và
  vô hiệu hóa phát hiện reuse. Vẫn đọc được hash bcrypt cũ để không văng session
  đang hoạt động khi deploy.
- **Deny-overrides**: quyền `inverted` (`cannot`) thắng mọi `can`, kể cả
  `manage all` của `admin`.
- **IDOR super_admin**: user không phải `super_admin` không đọc/sửa/xóa được tài
  khoản `super_admin`, và danh sách bị ẩn các tài khoản này.
- **Refresh reuse**: dùng lại refresh token cũ sẽ tăng `tokenVersion`, xóa hash
  và ghi audit `refresh-reuse`.

## 9. Lưu ý

- `/api/auth/login` giới hạn **5 request/phút/IP**. Mỗi suite E2E tạo app riêng
  nên bộ đếm throttle độc lập; trong một suite vẫn nên giữ ≤5 login, còn test
  rate limit nằm ở suite riêng.
- Không chạy E2E song song trên cùng database (`--runInBand` đã bật mặc định).
- Unit test dùng mock repository, không cần DB.
- Nếu thêm package ESM-only mới, cập nhật `transformIgnorePatterns` trong
  `package.json` (Jest) và `test/jest-e2e.json`.
- JWT không có `jti`: hai lần ký trong cùng một giây cho ra token giống nhau.
  Test rotation chờ qua mốc giây để token mới thực sự khác token cũ.

## 10. CI (GitHub Actions)

Workflow: `.github/workflows/ci.yml` — chạy khi push/PR vào `main`.

| Job | Nội dung |
|---|---|
| `backend` | MySQL 8.4 service, `pnpm lint`, `pnpm build`, `pnpm test:cov` (có coverage gate), `pnpm test:e2e` |
| `frontend` | `pnpm install --frozen-lockfile` + `pnpm test` (Vitest) + `pnpm build` (vue-tsc + vite) |
| `audit` | `pnpm audit --prod` phải sạch |

Coverage gate nằm trong `backend/package.json` → `jest.coverageThreshold.global`
(hiện là 44% statements/lines, 40% branches, 44% functions; thấp hơn mức hiện
tại một chút để tránh flaky nhưng vẫn chặn tụt tổng thể).

`pnpm lint` được gate trong CI với `--max-warnings 0`, chạy **không** auto-fix.
Các rule type-aware `no-unsafe-*`/`require-await`/`no-floating-promises` được tắt
riêng cho `*.spec.ts` và `test/**` (supertest/mock trả `any`), còn toàn bộ
`src` production vẫn bị kiểm tra đầy đủ. `eslint` bỏ qua `dist/`, `coverage/`.

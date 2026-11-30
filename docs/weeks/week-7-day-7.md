# Tuần 7 · Ngày 7 – Ôn tập

::: info Hôm nay học gì
Ngày tổng hợp tuần 7: gom 6 chủ đề (unit test, integration test, Docker, Kubernetes, CI/CD, bảo mật) thành một bức tranh "đưa code ra production an toàn", luyện trả lời thành tiếng các câu hỏi tổng hợp, ôn flashcard và viết nhật ký tuần. Thời lượng: ~90 phút (40 phút nói, 20 phút flashcard, 20 phút nhật ký, 10 phút nghỉ).
:::

## Checklist hôm nay

<Task id="w7-19">Trả lời thành tiếng câu hỏi tuần 7</Task>

<Task id="w7-20">Ôn flashcard Testing/DevOps</Task>

<Task id="w7-21">Nhật ký tuần</Task>

## 1. Trả lời thành tiếng câu hỏi tuần 7

### 1.1. Bức tranh tổng thể của tuần

Mọi chủ đề tuần này nằm trên một dòng chảy duy nhất: **từ commit đến production mà không sợ**.

```
 Code ─> Unit test ─> Integration test ─> Docker image ─> CI/CD pipeline ─> Kubernetes
 (N1)    domain        API + DB thật        multi-stage     build→test→scan    probe, HPA,
         nhanh          Testcontainers       chiseled        →publish→deploy    rolling/canary
         (N1)           (N2)                 (N3)            (N5)               (N4)
                 └──────────── Bảo mật xuyên suốt mọi bước (N6) ────────────┘
           kiểm quyền, tham số hoá · quét dependency/image · secret qua Key Vault/OIDC · headers
```

### 1.2. Bảng tóm tắt ngày 1–6

| Ngày | Chủ đề | Ý phải nói được |
|---|---|---|
| 1 | Unit test | Test hành vi không test cài đặt; mock ở ranh giới I/O; AAA; `TimeProvider` |
| 2 | Integration test | `WebApplicationFactory` + `ConfigureTestServices`; Testcontainers thay InMemory; Respawn; Pact |
| 3 | Docker | Multi-stage, cache layer, chiseled non-root, port 8080; `PublishContainer`; compose + healthcheck |
| 4 | Kubernetes | Deployment/Service/Ingress; liveness không kiểm DB; requests/limits; HPA; rolling/blue-green/canary |
| 5 | CI/CD | Build once deploy many; migration riêng; GitHub Actions vs Azure DevOps; OIDC thay secret |
| 6 | Bảo mật | IDOR, injection, XSS, CSRF, SSRF; Argon2/PBKDF2; Data Protection key ring; CORS không phải bảo mật |

### 1.3. Cách luyện nói

1. Đặt hẹn giờ **2 phút** cho mỗi câu. Đọc câu hỏi, **không** mở đáp án, nói thành tiếng như đang ngồi trước interviewer.
2. Dùng khung 4 bước: **định nghĩa → cách hoạt động/vì sao → ví dụ thực tế (capstone hoặc dự án cũ) → đánh đổi/khi nào không dùng**.
3. Ghi âm bằng điện thoại. Nghe lại, đánh dấu: chỗ ấp úng, chỗ nói sai, chỗ thiếu ví dụ.
4. Mở đáp án, so sánh, ghi 1 dòng "thiếu gì" vào nhật ký.
5. Câu nào dưới mức "tự tin" → nói lại lần 2 ngay, rồi lặp lại vào ngày mai.

Mẹo: với câu DevOps, interviewer thích nghe **sự cố thật** ("Từng có lần liveness probe kiểm DB khiến cả cluster restart..."). Nếu chưa gặp, nói "rủi ro tôi phòng tránh là..." — đừng bịa câu chuyện.

### 1.4. 10 câu hỏi phỏng vấn tổng hợp

<details class="qa"><summary>1. Bạn sẽ thiết kế chiến lược test cho một Web API mới như thế nào?</summary>

- **Unit test** dày cho domain: invariant của aggregate, state machine, tính toán; không I/O; chạy mỗi lần build.
- **Integration test** cho mỗi endpoint chính bằng `WebApplicationFactory` + Testcontainers (DB, Redis, broker thật): kiểm validation, auth, mapping, SQL, status code, ProblemDetails, IDOR.
- **Contract test** nếu có service khác phụ thuộc API.
- **Smoke test** sau deploy (health, 1–2 luồng chính).
- Load test (k6) cho luồng quan trọng trước release lớn.
- Tiêu chí: test chỉ đỏ khi hành vi sai, CI dưới ~10 phút, không flaky.

</details>

<details class="qa"><summary>2. Một bộ test chạy local xanh nhưng thỉnh thoảng đỏ trên CI. Bạn điều tra thế nào?</summary>

Test flaky thường do: phụ thuộc thứ tự (dữ liệu rò giữa test → Respawn/dữ liệu riêng), thời gian (`DateTime.Now`, timezone khác trên runner → `TimeProvider`), bất đồng bộ dùng `Task.Delay` cố định (→ polling có timeout), chạy song song dùng chung tài nguyên, phụ thuộc mạng ngoài, culture (`ToString` số thập phân). Cách làm: chạy lặp test nhiều lần, bật log chi tiết, cách ly test bị nghi, sửa gốc chứ không thêm retry che giấu.

</details>

<details class="qa"><summary>3. Đi qua Dockerfile tối ưu cho ASP.NET Core và giải thích từng quyết định.</summary>

Stage build dùng `sdk`, copy `.csproj` + restore trước để cache, rồi copy source và publish. Stage final dùng `aspnet:9.0-noble-chiseled`: nhỏ, ít CVE, không shell, non-root (`USER $APP_UID`), port 8080. `.dockerignore` loại `bin/obj/.git`. Không có secret trong image. Tag theo commit SHA, quét Trivy trong CI. Cân nhắc `dotnet publish /t:PublishContainer` nếu không cần gói OS.

</details>

<details class="qa"><summary>4. Pod của bạn bị restart liên tục trên Kubernetes. Bạn kiểm tra những gì?</summary>

`kubectl describe pod` xem Events và `Last State`: **OOMKilled** (vượt memory limit → tăng limit, kiểm rò bộ nhớ, Server GC), **liveness fail** (probe kiểm dependency hoặc timeout quá ngắn, app khởi động chậm mà thiếu startup probe), **CrashLoopBackOff** do exception lúc khởi động (`kubectl logs --previous`: thiếu cấu hình/secret, không kết nối DB), lỗi pull image. CPU limit thấp làm khởi động chậm và fail probe.

</details>

<details class="qa"><summary>5. Làm sao deploy không downtime một thay đổi có đổi tên cột database?</summary>

Expand–contract qua nhiều lần deploy: (1) thêm cột mới, code ghi cả hai cột, đọc cột cũ; (2) backfill dữ liệu; (3) code đọc cột mới; (4) ngừng ghi cột cũ; (5) xoá cột cũ ở bản sau. Migration là bước riêng trong pipeline trước khi rolling update; mỗi bước tương thích với phiên bản app đang chạy song song.

</details>

<details class="qa"><summary>6. Mô tả pipeline CI/CD bạn sẽ dựng cho capstone.</summary>

PR: restore (locked) → build `-warnaserror` → format check → unit + integration test (Testcontainers) → quét package lỗ hổng → báo coverage; yêu cầu xanh + review mới merge. Main: build image một lần, tag SHA, quét Trivy, push GHCR/ACR → migration → deploy staging (rolling) → smoke test → duyệt thủ công → production (canary nếu rủi ro) → theo dõi lỗi/latency, rollback khi vượt ngưỡng. Xác thực Azure bằng OIDC, secret app trong Key Vault.

</details>

<details class="qa"><summary>7. OIDC trong GitHub Actions/Azure DevOps là gì? Vì sao tốt hơn service principal secret?</summary>

Pipeline xin token định danh ngắn hạn từ nhà cung cấp CI (chứa repo, nhánh, environment), đổi lấy access token cloud qua federated credential. Không còn secret lâu dài để lộ/rotate/hết hạn; quyền ràng buộc theo repo/nhánh/environment; token sống khoảng 1 giờ. Cần `permissions: id-token: write`.

</details>

<details class="qa"><summary>8. Kể các lỗ hổng OWASP bạn từng gặp/phòng tránh trong ASP.NET Core.</summary>

IDOR (lọc theo owner/tenant, resource-based auth, test tích hợp với 2 user), SQL injection (`FromSqlRaw` + nối chuỗi → `FromSql`/LINQ), mass assignment (DTO input riêng), XSS (`Html.Raw`, CSP), CSRF với cookie auth (anti-forgery, SameSite), SSRF ở chức năng webhook/tải ảnh (whitelist, chặn IP nội bộ), lộ stack trace (ProblemDetails), log dữ liệu nhạy cảm, package lỗ hổng (NuGet Audit).

</details>

<details class="qa"><summary>9. Rolling update, blue-green, canary — chọn cái nào cho service thanh toán?</summary>

Thanh toán rủi ro cao: canary với tiêu chí tự động (tỉ lệ lỗi 5xx, latency p99, tỉ lệ giao dịch thành công) và rollback tự động, kết hợp feature flag cho logic mới. Nếu hạ tầng chưa có routing/metric đủ tốt thì blue-green (rollback tức thì) trên deployment slot. Mọi chiến lược đều cần DB/message tương thích hai phiên bản và idempotency.

</details>

<details class="qa"><summary>10. Liveness, readiness, startup probe — cấu hình thế nào cho một API .NET?</summary>

`/health/live` chỉ kiểm process (không dependency) cho liveness; `/health/ready` kiểm app đã warm-up và dependency thiết yếu cho readiness; startup probe trỏ `/health/live` với `failureThreshold × periodSeconds` đủ thời gian khởi động. Dùng tag trong `AddHealthChecks` và `MapHealthChecks` với `Predicate`. Kết hợp graceful shutdown (SIGTERM, preStop delay) để rolling update không cắt request.

</details>

## 2. Ôn flashcard Testing/DevOps

Vào trang [Flashcard](/flashcards), ở ô chọn chủ đề chọn **Testing/DevOps**.

Cách ôn:
1. Đọc câu hỏi, **trả lời thành tiếng** trước khi bấm lật thẻ.
2. Chấm thật thà: chỉ bấm "Nhớ rồi" khi trả lời đủ ý chính **và** giải thích được vì sao. Thẻ "Chưa nhớ" quay về hộp 1 (ôn lại ngày mai).
3. Hệ thống dùng hộp Leitner: nhớ thì thẻ lên hộp và giãn lịch 1 → 2 → 4 → 8 → 16 ngày.
4. Ôn đến khi "Cần ôn hôm nay" về 0. Sau đó chọn "Tất cả chủ đề" để ôn các thẻ tuần trước đến hạn.

Tự làm thêm thẻ trong đầu (hoặc ghi giấy) cho các ý chưa có trong bộ thẻ:

| Mặt trước | Mặt sau |
|---|---|
| `ConfigureServices` vs `ConfigureTestServices`? | Cái sau chạy sau `Program.cs` → thay được service |
| Respawn làm gì? | Xoá dữ liệu theo thứ tự FK, giữ schema |
| Port mặc định container .NET 8+? | 8080, user non-root `app` |
| Vượt memory limit / CPU limit? | OOMKilled / bị throttle |
| HPA cần gì để scale theo CPU? | `requests.cpu` |
| `FromSql` vs `FromSqlRaw`? | Cái đầu tham số hoá; cái sau + nội suy là injection |
| Data Protection nhiều pod? | Key ring dùng chung + mã hoá bằng Key Vault |
| CORS có bảo vệ API? | Không, chỉ là trình duyệt tự giới hạn |

## 3. Nhật ký tuần

Tạo file `docs/journal/week-7.md` theo mẫu chung và thêm link vào trang [Nhật ký](/journal/). Dưới đây là mẫu đã điền gợi ý — sửa theo trải nghiệm thật của bạn:

```md
# Nhật ký tuần 7 (dd/mm – dd/mm)

## Đã làm
- Viết 20 unit test cho aggregate Order (bao phủ mọi chuyển trạng thái)
- Integration test với WebApplicationFactory + Testcontainers SQL Server, Respawn reset DB
- Dockerfile multi-stage chiseled: image từ ~230 MB xuống ~125 MB
- compose.yaml: API + SQL Server + Redis + RabbitMQ + Jaeger, có healthcheck
- GitHub Actions: build → test → Trivy → push GHCR
- Rà OWASP: sửa 1 chỗ IDOR ở GET /orders/{id}, thêm security headers

## Đã chắc (giải thích được cho người khác)
- Liveness vs readiness và vì sao liveness không kiểm DB
- Build once, deploy many; OIDC thay secret
- Vì sao không dùng EF InMemory cho integration test

## Còn yếu / cần ôn lại
- Cú pháp biến Azure DevOps: $(x) vs ${{ }} vs $[ ]
- Cấu hình HPA behavior, KEDA
- Pact: chưa tự chạy thử

## Câu hỏi mở
- Nên đặt CPU limit cho pod .NET hay không?
- Contract test cho message RabbitMQ làm thế nào cho gọn?

## Kế hoạch tuần sau
- Mock interview 3 buổi (C#/ASP.NET, Dữ liệu/Kiến trúc, System design)
- Hoàn thiện README + ADR capstone, CI xanh, demo deploy
- Viết 6 câu chuyện STAR
```

Mẹo viết nhật ký hiệu quả:
- Mục "Đã chắc" chỉ ghi thứ bạn **đã giải thích thành tiếng được** hôm nay, không phải thứ đã đọc qua.
- Mục "Còn yếu" phải đủ cụ thể để biến thành việc (một câu hỏi cụ thể, một lệnh cụ thể).
- Ghi **số liệu** đo được (kích thước image, thời gian CI, số test) — đó chính là nguyên liệu cho CV và câu chuyện STAR ở tuần 8.

## Tự kiểm tra

<details class="qa"><summary>Nêu 3 lý do khiến integration test của bạn đáng tin hơn so với khi dùng mock DbContext.</summary>

Chạy SQL thật (bắt query không dịch được, sai index/collation), có constraint và transaction thật (unique, FK, concurrency token), đi qua toàn bộ pipeline HTTP (routing, binding, validation, auth, serialization). Mock DbContext chỉ chạy LINQ-to-Objects.

</details>

<details class="qa"><summary>Trong 30 giây: tại sao image chiseled an toàn hơn?</summary>

Ít package hơn nên ít CVE; không shell/package manager nên kẻ tấn công khó khai thác tiếp sau RCE; chạy non-root sẵn nên thoát container cũng không có quyền root. Đánh đổi: khó debug trực tiếp, thiếu ICU nếu không dùng bản `-extra`.

</details>

<details class="qa"><summary>Một secret bị in ra log của pipeline. Bạn làm gì?</summary>

Rotate secret ngay; kiểm audit log xem có bị dùng; xoá/giới hạn quyền xem log run đó; tìm nguyên nhân (echo, debug log, biến đổi chuỗi làm masking không nhận ra); chuyển sang OIDC/Key Vault để không còn secret lâu dài trong pipeline; thêm secret scanning.

</details>

<details class="qa"><summary>Kể tên các bước bảo mật bạn đưa vào pipeline CI.</summary>

NuGet Audit / `dotnet list package --vulnerable --include-transitive` làm fail build, SAST (CodeQL), secret scanning (gitleaks/push protection), quét image (Trivy), `packages.lock.json` + locked mode, ghim action theo SHA, `permissions` tối thiểu, OIDC, environment có người duyệt cho production.

</details>

## Nhớ nhanh

- Tuần 7 = một dòng chảy: test → image → pipeline → cluster, bảo mật xuyên suốt.
- Unit test cho domain, integration test cho API + DB thật, smoke test sau deploy.
- Image: multi-stage, chiseled, non-root, tag SHA, quét Trivy, không secret.
- K8s: liveness nhẹ, readiness cho traffic, requests để scheduling/HPA, rolling cần tương thích ngược.
- CI/CD: build once deploy many, migration riêng, OIDC + Key Vault.
- Bảo mật: kiểm quyền trên đối tượng, tham số hoá, hash chậm có salt, CORS không phải bảo mật.
- Luyện nói 2 phút/câu theo khung 4 bước, ghi âm, ghi "thiếu gì" vào nhật ký.

[← Về Tuần 7](/weeks/week-7)

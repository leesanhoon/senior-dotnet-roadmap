# Tuần 7 · Ngày 5 – CI/CD

::: info Hôm nay học gì
CI/CD biến "code đã merge" thành "phần mềm đang chạy trên production" một cách tự động, lặp lại được và an toàn. Senior được kỳ vọng thiết kế pipeline: bước nào chạy khi nào, chặn lỗi ở đâu, build artifact một lần rồi promote qua các môi trường, và quản lý secret không để lộ. Hôm nay viết pipeline hoàn chỉnh trên cả GitHub Actions và Azure DevOps. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w7-13">Pipeline: build → test → scan → publish image → deploy</Task>

<Task id="w7-14">GitHub Actions và Azure DevOps YAML pipeline</Task>

<Task id="w7-15">Quản lý secret: Key Vault, biến pipeline, OIDC thay cho secret lâu dài</Task>

## 1. Pipeline: build → test → scan → publish image → deploy

### 1.1. CI, CD và CD

- **Continuous Integration (CI)**: mỗi push/PR được build và test tự động; mục tiêu là phát hiện lỗi tích hợp sớm, nhánh `main` luôn xanh.
- **Continuous Delivery**: mỗi commit trên `main` tạo ra một artifact **có thể** deploy production bất cứ lúc nào (bước cuối cần người duyệt).
- **Continuous Deployment**: bỏ luôn bước duyệt — qua hết kiểm tra là tự lên production.

### 1.2. Các giai đoạn và lý do tồn tại

```
 PR / push
   │
   v
 ┌────────┐  ┌────────────┐  ┌──────────┐  ┌──────────────┐  ┌───────────────────────┐
 │ Build  │─>│ Test       │─>│ Scan     │─>│ Publish image│─>│ Deploy dev→staging→prod│
 │restore │  │unit+integr.│  │deps,code,│  │tag = SHA,    │  │smoke test, approval,  │
 │format  │  │coverage    │  │secret,img│  │push registry │  │rolling/canary         │
 └────────┘  └────────────┘  └──────────┘  └──────────────┘  └───────────────────────┘
   ^ PR: dừng ở đây (CI)              merge main: chạy tiếp (CD) ──────────────>
```

| Giai đoạn | Làm gì | Chặn được gì |
|---|---|---|
| Build | `restore`, `build -warnaserror`, `format --verify-no-changes` | Lỗi biên dịch, sai style |
| Test | Unit + integration (Testcontainers), coverage | Lỗi logic, SQL, cấu hình |
| Scan | Dependency, SAST (CodeQL), secret, image (Trivy) | CVE, lộ key, code nguy hiểm |
| Publish | Build image 1 lần, tag SHA, push | Artifact không tái lập |
| Deploy | Promote cùng image qua các môi trường | Lỗi chỉ thấy khi chạy thật |

Nguyên tắc Senior:
1. **Build once, deploy many**: image build một lần, gắn tag commit SHA, cùng image đó đi qua dev → staging → prod. Không build lại cho từng môi trường (build lại = artifact khác = thứ đã test không phải thứ được deploy). Khác biệt môi trường nằm ở **cấu hình**, không nằm ở image.
2. **Fail fast**: bước rẻ và hay lỗi chạy trước (build, unit test) — PR sai không phải đợi integration test 10 phút.
3. **Pipeline là code** (YAML trong repo): review được, version được, tái lập được.
4. **Migration DB là bước riêng**, chạy trước deploy app, tương thích ngược (expand–contract). Dùng EF Core migration bundle (`dotnet ef migrations bundle`) hoặc script idempotent (`dotnet ef migrations script --idempotent`), không gọi `Database.Migrate()` lúc app khởi động trên nhiều pod.
5. **Branch protection**: `main` chỉ nhận PR, yêu cầu CI xanh + ít nhất 1 review.
6. **Quan sát sau deploy**: smoke test, theo dõi tỉ lệ lỗi; rollback tự động nếu vượt ngưỡng.

### 1.3. Các lệnh .NET dùng trong pipeline

```bash
dotnet restore --locked-mode                 # dùng packages.lock.json, chống "trôi" phiên bản
dotnet build -c Release --no-restore -warnaserror
dotnet format --verify-no-changes            # fail nếu code chưa format
dotnet test -c Release --no-build \
  --logger trx --collect:"XPlat Code Coverage"
dotnet list package --vulnerable --include-transitive   # liệt kê package có CVE
```

`dotnet list package --vulnerable` chỉ in kết quả mà không trả exit code khác 0 khi có lỗ hổng. Trong pipeline cần bắt chuỗi kết quả để fail build (xem ví dụ bên dưới) — hoặc dựa vào **NuGet Audit** (từ .NET 8 SDK, `dotnet restore` tự cảnh báo NU1901–NU1904) kết hợp `-warnaserror` / `<WarningsAsErrors>NU1903;NU1904</WarningsAsErrors>`.

## 2. GitHub Actions và Azure DevOps YAML pipeline

### 2.1. Khái niệm tương ứng

| GitHub Actions | Azure DevOps | Ý nghĩa |
|---|---|---|
| workflow (`.github/workflows/*.yml`) | pipeline (`azure-pipelines.yml`) | Một quy trình |
| job | stage → job | Nhóm bước chạy trên 1 máy |
| step / action | step / task | Một lệnh hoặc tác vụ đóng gói |
| runner | agent (pool) | Máy chạy |
| environment + required reviewers | environment + approvals | Cổng duyệt deploy |
| secrets / vars | variable group / secret variable | Biến và bí mật |

### 2.2. GitHub Actions hoàn chỉnh

File `.github/workflows/ci-cd.yml`:

```yaml
name: ci-cd

on:
  pull_request:
    branches: [main]
  push:
    branches: [main]

permissions:
  contents: read

concurrency:                        # huỷ run cũ cùng nhánh khi có push mới
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

env:
  DOTNET_VERSION: "9.0.x"
  IMAGE: ghcr.io/${{ github.repository_owner }}/ordering-api

jobs:
  build-test:
    runs-on: ubuntu-latest          # có Docker sẵn cho Testcontainers
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-dotnet@v4
        with:
          dotnet-version: ${{ env.DOTNET_VERSION }}
          cache: true               # cache NuGet theo packages.lock.json
          cache-dependency-path: "**/packages.lock.json"

      - name: Restore
        run: dotnet restore --locked-mode

      - name: Build
        run: dotnet build -c Release --no-restore -warnaserror

      - name: Format check
        run: dotnet format --verify-no-changes --no-restore

      - name: Test (unit + integration)
        run: >
          dotnet test -c Release --no-build
          --logger trx --results-directory TestResults
          --collect:"XPlat Code Coverage"

      - name: Vulnerable packages
        run: |
          dotnet list package --vulnerable --include-transitive 2>&1 | tee vuln.txt
          if grep -q -i "has the following vulnerable packages" vuln.txt; then
            echo "::error::Có package dính lỗ hổng"; exit 1
          fi

      - name: Upload test results
        if: always()                # vẫn upload khi test fail để xem lỗi
        uses: actions/upload-artifact@v4
        with:
          name: test-results
          path: TestResults

  publish-image:
    needs: build-test
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write               # được push lên GHCR bằng GITHUB_TOKEN
    outputs:
      tag: ${{ steps.meta.outputs.tag }}
    steps:
      - uses: actions/checkout@v4
      - id: meta
        run: echo "tag=${GITHUB_SHA::7}" >> "$GITHUB_OUTPUT"

      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}   # token ngắn hạn, tự cấp mỗi run

      - uses: docker/setup-buildx-action@v3

      - name: Build image (chưa push)
        uses: docker/build-push-action@v6
        with:
          context: .
          file: src/Ordering.Api/Dockerfile
          load: true
          tags: ${{ env.IMAGE }}:${{ steps.meta.outputs.tag }}
          cache-from: type=gha
          cache-to: type=gha,mode=max

      - name: Scan image bằng Trivy
        uses: aquasecurity/trivy-action@0.28.0
        with:
          image-ref: ${{ env.IMAGE }}:${{ steps.meta.outputs.tag }}
          severity: CRITICAL,HIGH
          exit-code: "1"            # có lỗ hổng nghiêm trọng → fail
          ignore-unfixed: true

      - name: Push
        run: docker push ${{ env.IMAGE }}:${{ steps.meta.outputs.tag }}

  deploy-staging:
    needs: publish-image
    runs-on: ubuntu-latest
    environment: staging
    permissions:
      id-token: write               # bắt buộc để xin OIDC token
      contents: read
    steps:
      - uses: azure/login@v2        # OIDC: không có client secret nào
        with:
          client-id: ${{ vars.AZURE_CLIENT_ID }}
          tenant-id: ${{ vars.AZURE_TENANT_ID }}
          subscription-id: ${{ vars.AZURE_SUBSCRIPTION_ID }}
      - uses: azure/aks-set-context@v4
        with:
          resource-group: rg-ordering-staging
          cluster-name: aks-ordering-staging
      - name: Deploy
        run: |
          kubectl set image deploy/ordering-api api=${{ env.IMAGE }}:${{ needs.publish-image.outputs.tag }}
          kubectl rollout status deploy/ordering-api --timeout=5m
      - name: Smoke test
        run: curl --fail --retry 5 --retry-delay 5 https://staging.api.example.com/health/ready

  deploy-prod:
    needs: [publish-image, deploy-staging]
    runs-on: ubuntu-latest
    environment: production          # cấu hình "Required reviewers" → chờ người duyệt
    permissions:
      id-token: write
      contents: read
    steps:
      - run: echo "Tương tự staging, cùng image tag ${{ needs.publish-image.outputs.tag }}"
```

Những điểm đáng nói khi phỏng vấn:
- `permissions` tối thiểu ở cấp workflow, chỉ nâng ở job cần (`packages: write`, `id-token: write`).
- `concurrency` tránh 2 deploy chạy chồng.
- `environment: production` với required reviewers = cổng duyệt; secret của environment chỉ job đó đọc được.
- Image scan **trước khi** push để không đưa image lỗi lên registry.
- Nên ghim action theo commit SHA (vd: `actions/checkout@<sha>`) để chống tấn công chuỗi cung ứng khi tag bị sửa.

### 2.3. Azure DevOps YAML pipeline tương đương

File `azure-pipelines.yml`:

```yaml
trigger:
  branches:
    include: [main]

pr:
  branches:
    include: [main]

variables:
  - group: ordering-common            # Variable group (có thể liên kết Key Vault)
  - name: buildConfiguration
    value: Release
  - name: imageRepository
    value: ordering-api
  - name: tag
    value: $(Build.SourceVersion)     # commit SHA

pool:
  vmImage: ubuntu-latest

stages:
  - stage: Build
    displayName: Build & Test
    jobs:
      - job: BuildTest
        steps:
          - task: UseDotNet@2
            inputs:
              packageType: sdk
              version: 9.0.x

          - task: Cache@2                 # cache NuGet
            inputs:
              key: 'nuget | "$(Agent.OS)" | **/packages.lock.json'
              path: $(Pipeline.Workspace)/.nuget/packages
            displayName: Cache NuGet

          - script: dotnet restore --locked-mode
            displayName: Restore
            env:
              NUGET_PACKAGES: $(Pipeline.Workspace)/.nuget/packages

          - script: dotnet build -c $(buildConfiguration) --no-restore -warnaserror
            displayName: Build

          - script: >
              dotnet test -c $(buildConfiguration) --no-build
              --logger trx --collect:"XPlat Code Coverage"
            displayName: Test

          - task: PublishTestResults@2
            condition: always()
            inputs:
              testResultsFormat: VSTest
              testResultsFiles: "**/*.trx"

          - script: |
              dotnet list package --vulnerable --include-transitive 2>&1 | tee vuln.txt
              if grep -q -i "has the following vulnerable packages" vuln.txt; then
                echo "##vso[task.logissue type=error]Có package dính lỗ hổng"; exit 1
              fi
            displayName: Vulnerable packages

  - stage: Publish
    dependsOn: Build
    condition: and(succeeded(), eq(variables['Build.SourceBranch'], 'refs/heads/main'))
    jobs:
      - job: Image
        steps:
          - task: Docker@2
            displayName: Build & push to ACR
            inputs:
              containerRegistry: acr-ordering   # service connection (nên dùng workload identity federation)
              repository: $(imageRepository)
              command: buildAndPush
              Dockerfile: src/Ordering.Api/Dockerfile
              buildContext: .
              tags: $(tag)

  - stage: DeployStaging
    dependsOn: Publish
    jobs:
      - deployment: Deploy
        environment: ordering-staging     # environment có approval/check được cấu hình trên UI
        strategy:
          runOnce:
            deploy:
              steps:
                - task: AzureCLI@2
                  inputs:
                    azureSubscription: sc-ordering-staging   # service connection dùng OIDC
                    scriptType: bash
                    scriptLocation: inlineScript
                    inlineScript: |
                      az aks get-credentials -g rg-ordering-staging -n aks-ordering-staging
                      kubectl set image deploy/ordering-api api=acrordering.azurecr.io/$(imageRepository):$(tag)
                      kubectl rollout status deploy/ordering-api --timeout=5m

  - stage: DeployProd
    dependsOn: DeployStaging
    jobs:
      - deployment: Deploy
        environment: ordering-production  # thêm Approvals & checks: người duyệt, giờ làm việc
        strategy:
          runOnce:
            deploy:
              steps:
                - script: echo "Deploy cùng image $(tag) lên production"
```

Khác biệt cần biết:
- Azure DevOps dùng **stage** rõ ràng, `deployment` job gắn với **environment** để có lịch sử deploy, approvals and checks.
- **Service connection** là nơi giữ quyền vào Azure/ACR; nên chọn kiểu **Workload Identity federation** (OIDC) thay vì service principal + secret.
- **Template** (`template: templates/build.yml`) và `extends` giúp chuẩn hoá pipeline cho hàng chục repo — điểm cộng khi nói về vai trò Senior.
- Cú pháp biến: `$(var)` (runtime macro), <code v-pre>${{ variables.var }}</code> (compile-time, thay lúc dựng pipeline), `$[ variables.var ]` (runtime expression).

## 3. Quản lý secret: Key Vault, biến pipeline, OIDC

### 3.1. Phân loại secret

| Loại | Ví dụ | Nên ở đâu |
|---|---|---|
| Secret của app lúc chạy | Connection string, API key đối tác | Key Vault, app đọc bằng managed identity |
| Secret của pipeline | Quyền deploy lên Azure, push registry | OIDC (không có secret), hoặc secret pipeline |
| Cấu hình không nhạy cảm | URL, feature flag | Biến thường / ConfigMap / App Configuration |

### 3.2. Biến pipeline và secret pipeline

- GitHub: **Secrets** (mã hoá, che `***` trong log, không truyền cho workflow từ fork) và **Variables** (không nhạy cảm). Có cấp repo, organization, **environment** (chỉ job chạy trong environment đó mới đọc được — dùng cho secret production).
- Azure DevOps: biến đánh dấu **secret** (khoá ổ) không tự động thành biến môi trường — phải map rõ ràng qua `env:`. **Variable group** có thể **liên kết trực tiếp Azure Key Vault**.

```yaml
# Azure DevOps: secret phải map tường minh vào env của step
- script: ./scripts/call-partner.sh
  env:
    PARTNER_API_KEY: $(PartnerApiKey)
```

::: danger Lỗi làm lộ secret hay gặp
- `echo $SECRET` hoặc bật debug log in ra biến (masking chỉ che chuỗi chính xác, biến đổi như base64 sẽ lộ).
- Secret trong `appsettings.json` commit lên git — kể cả đã xoá, vẫn còn trong lịch sử → phải **rotate** (đổi) ngay, xoá lịch sử là không đủ.
- Workflow `pull_request_target` chạy code từ fork với quyền secret.
- `ENV`/`ARG` secret trong Dockerfile.
Phòng: bật secret scanning + push protection (GitHub), gitleaks trong CI.
:::

### 3.3. Azure Key Vault cho app lúc chạy

App không giữ secret nào: dùng **managed identity** (danh tính do Azure cấp cho App Service/AKS pod qua Workload Identity) để đọc Key Vault.

```csharp
using Azure.Identity;

var builder = WebApplication.CreateBuilder(args);

if (!builder.Environment.IsDevelopment())
{
    // Package: Azure.Extensions.AspNetCore.Configuration.Secrets + Azure.Identity
    // Secret tên "ConnectionStrings--Orders" trong Key Vault → key "ConnectionStrings:Orders"
    builder.Configuration.AddAzureKeyVault(
        new Uri(builder.Configuration["KeyVault:Uri"]!),
        new DefaultAzureCredential());   // dev: Azure CLI/VS; production: managed identity
}

// Từ đây đọc bình thường như mọi cấu hình khác
var cs = builder.Configuration.GetConnectionString("Orders");
```

Môi trường dev dùng **User Secrets** (`dotnet user-secrets set "ConnectionStrings:Orders" "..."`) — lưu ngoài thư mục repo, không lo commit nhầm. Tốt hơn nữa: dùng Entra ID authentication cho Azure SQL để connection string không có mật khẩu.

### 3.4. OIDC thay cho secret lâu dài

**Vấn đề**: cách cũ tạo service principal + client secret, dán vào secret của pipeline. Secret đó sống 1–2 năm, ai lấy được là deploy được production, phải nhớ rotate, hết hạn thì pipeline gãy.

**OIDC (OpenID Connect) / workload identity federation**: pipeline không giữ secret nào. Mỗi lần chạy:

```
 1. Job xin GitHub cấp ID token (JWT ngắn hạn) chứa claim:
    iss=token.actions.githubusercontent.com
    sub=repo:hoon/ordering:environment:production
 2. Job gửi JWT cho Microsoft Entra ID
 3. Entra kiểm: issuer tin cậy? subject khớp "federated credential" đã cấu hình?
 4. Khớp → cấp access token Azure sống ~1 giờ, đúng quyền của identity đó
```

Lợi ích:
- Không có secret để lộ hay rotate.
- Token ngắn hạn; bị đánh cắp cũng hết hạn nhanh.
- Ràng buộc chặt: chỉ repo X, nhánh `main` hoặc environment `production` mới đổi được token → một workflow ở nhánh feature không deploy được prod.

Cấu hình phía Azure (một lần):

```bash
# Tạo app registration + federated credential cho environment production
az ad app create --display-name gh-ordering-deploy
az ad app federated-credential create --id <APP_ID> --parameters '{
  "name": "gh-prod",
  "issuer": "https://token.actions.githubusercontent.com",
  "subject": "repo:hoon/ordering:environment:production",
  "audiences": ["api://AzureADTokenExchange"]
}'
# Gán quyền tối thiểu (vd: AKS Cluster User trên đúng cluster)
```

Phía workflow chỉ cần `permissions: id-token: write` và `azure/login` với `client-id`, `tenant-id`, `subscription-id` (không phải secret — lưu ở `vars`). OIDC cũng dùng được với AWS (`aws-actions/configure-aws-credentials`), GCP, và Azure DevOps service connection kiểu Workload Identity federation.

## Tự kiểm tra

<details class="qa"><summary>"Build once, deploy many" là gì, vì sao quan trọng?</summary>

Build artifact (image) một lần, gắn tag bất biến (commit SHA), rồi promote đúng artifact đó qua dev → staging → prod; khác biệt chỉ ở cấu hình. Nếu build lại cho từng môi trường, thứ được test không phải thứ được deploy (package có thể trôi phiên bản, base image cập nhật), mất khả năng truy vết và tái lập.

</details>

<details class="qa"><summary>OIDC trong pipeline hoạt động thế nào và hơn client secret ở đâu?</summary>

Job xin nhà cung cấp CI một JWT ngắn hạn mô tả mình (repo, nhánh, environment), đổi JWT đó với Entra ID/AWS lấy access token ngắn hạn, dựa trên federated credential đã cấu hình. Không có secret tồn tại lâu để lộ hay rotate; quyền bị ràng buộc theo repo/nhánh/environment; token hết hạn sau khoảng một giờ.

</details>

<details class="qa"><summary>Chạy migration database ở đâu trong pipeline?</summary>

Là bước riêng trước khi deploy app (migration bundle hoặc script idempotent), chạy một lần với identity có quyền DDL, không chạy trong app lúc khởi động (nhiều pod cùng migrate sẽ tranh chấp, app cần quyền cao). Migration phải tương thích ngược (expand–contract) vì phiên bản cũ vẫn chạy trong lúc rolling update.

</details>

<details class="qa"><summary>Secret lỡ commit lên git thì xử lý thế nào?</summary>

Coi như đã lộ: **rotate ngay** (vô hiệu hoá secret cũ, cấp mới), kiểm log truy cập xem có bị dùng chưa, sau đó mới dọn lịch sử git (git filter-repo) nếu cần. Phòng ngừa: secret scanning + push protection, gitleaks trong CI, User Secrets cho dev, Key Vault cho môi trường thật.

</details>

<details class="qa"><summary>So sánh GitHub Actions và Azure DevOps Pipelines.</summary>

Khái niệm tương đương (workflow/job/step ↔ pipeline/stage/job/step). GitHub Actions mạnh về marketplace action, gắn liền repo GitHub, OIDC đơn giản. Azure DevOps mạnh về stage và environment có approvals/checks chi tiết, template/extends để chuẩn hoá toàn tổ chức, tích hợp Boards/Artifacts, phổ biến ở doanh nghiệp. Cả hai đều YAML-as-code, có OIDC, có cổng duyệt.

</details>

<details class="qa"><summary>Pipeline CI của team chạy 25 phút, làm sao rút ngắn?</summary>

Đo từng bước trước. Sau đó: cache NuGet và Docker layer; chạy song song job unit test và integration test; chia sẻ container Testcontainers theo collection; chỉ chạy integration test liên quan (path filter) cho PR, đầy đủ trên main; `--no-restore/--no-build` để không lặp lại; runner mạnh hơn; huỷ run cũ bằng concurrency; loại bỏ test flaky/chậm vô ích.

</details>

## Nhớ nhanh

- Pipeline: build → test → scan → publish image → deploy; fail fast, pipeline là code.
- Build once, deploy many: image tag commit SHA, promote qua môi trường; khác biệt nằm ở cấu hình.
- Migration là bước riêng, tương thích ngược; không migrate lúc app khởi động trên nhiều pod.
- GitHub: `permissions` tối thiểu, `concurrency`, `environment` + required reviewers.
- Azure DevOps: stage/deployment job/environment + approvals; template để chuẩn hoá; secret phải map qua `env`.
- `dotnet list package --vulnerable` không tự fail → tự bắt chuỗi kết quả, hoặc NuGet Audit + warn-as-error.
- App đọc Key Vault bằng managed identity (`DefaultAzureCredential`); dev dùng User Secrets.
- OIDC: token ngắn hạn, không secret lâu dài, ràng buộc repo/nhánh/environment.

[← Về Tuần 7](/weeks/week-7)

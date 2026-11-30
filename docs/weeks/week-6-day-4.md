# Tuần 6 · Ngày 4 – Luyện đề 3 & 4

::: info Hôm nay học gì
Hai đề "nặng nghiệp vụ" rất hay gặp ở công ty fintech/thương mại điện tử Việt Nam: **hệ thống thông báo đa kênh** (queue, retry, ưu tiên, nhà cung cấp bên ngoài) và **thanh toán / ví điện tử** (idempotency, sổ cái kép, đối soát, nhất quán mạnh). Đề 4 là nơi người phỏng vấn kiểm tra bạn có hiểu "tiền không được sai một đồng" hay không. Làm theo quy trình như hôm qua: tự làm 45 phút → đọc lời giải → so sánh. Thời lượng: ~120 phút.
:::

## Checklist hôm nay

<Task id="w6-10">Đề: Hệ thống thông báo (email/SMS/push)</Task>

<Task id="w6-11">Đề: Hệ thống thanh toán / ví điện tử (idempotency, ledger, đối soát)</Task>

<Task id="w6-12">So sánh lời giải của mình với tài liệu tham khảo</Task>

## 1. Đề: Hệ thống thông báo (email/SMS/push)

> "Thiết kế dịch vụ thông báo dùng chung cho mọi team trong công ty: gửi email, SMS, push notification (iOS/Android), hỗ trợ cả thông báo giao dịch (OTP, xác nhận đơn) và marketing hàng loạt."

### Bước 1 – Làm rõ yêu cầu

| Câu hỏi | Giả định |
|---|---|
| Kênh nào? | Email, SMS, push (APNs/FCM), in-app |
| Loại thông báo? | Giao dịch (OTP, đơn hàng) và marketing (chiến dịch) |
| Độ trễ OTP? | < 5 giây đến nhà cung cấp |
| Người dùng tắt nhận được không? | Có, theo kênh và loại; bắt buộc cho marketing |
| Template, đa ngôn ngữ? | Có, quản lý tập trung |
| Gửi lịch hẹn giờ? | Có |
| Quy mô? | 50 triệu thông báo/ngày, chiến dịch đỉnh 10 triệu trong 1 giờ |

**Chức năng:** API gửi (đơn lẻ, hàng loạt, theo lịch); template; tôn trọng tuỳ chọn người dùng; theo dõi trạng thái (đã gửi, đã giao, mở/click); retry và fallback kênh.

**Phi chức năng:** at-least-once nhưng **không gửi trùng** (khách nhận 2 OTP/2 SMS khuyến mãi là phàn nàn + tốn tiền SMS); OTP ưu tiên tuyệt đối so với marketing; mở rộng ngang; nhà cung cấp chết không làm mất thông báo.

### Bước 2 – Ước lượng

```
Trung bình: 50M/ngày ÷ 10⁵ ≈ 500 thông báo/s
Đỉnh chiến dịch: 10M / 3.600 s ≈ 3.000/s (cộng nền → ~3.500/s)
Phân bổ giả định: push 60%, email 30%, SMS 10% → SMS ~5M/ngày (chi phí lớn nhất!)

Lưu trữ lịch sử: 50M × ~1 KB (metadata + trạng thái, không lưu nội dung đầy đủ) = 50 GB/ngày
  → giữ 90 ngày ≈ 4,5 TB → DB dạng wide-column/time-series hoặc partition theo ngày, đẩy cũ sang lưu trữ rẻ
Giới hạn nhà cung cấp: SMS gateway thường giới hạn vài trăm msg/s mỗi tài khoản → cần nhiều nhà cung cấp + rate limit chủ động
```

Kết luận: tải xử lý vừa phải; khó khăn chính nằm ở **ưu tiên, giới hạn tốc độ nhà cung cấp, chống trùng và retry**, không ở QPS.

### Bước 3 – API và dữ liệu

```
POST /v1/notifications
  header: Idempotency-Key: order-123-confirm      ← do bên gọi sinh theo nghiệp vụ
  body: {
    "userId": 42,
    "type": "order_confirmed",          // ánh xạ template + mức ưu tiên + loại (giao dịch/marketing)
    "channels": ["push", "email"],      // tuỳ chọn; mặc định theo type
    "data": { "orderId": "123", "total": "350.000đ" },
    "sendAt": null                      // hoặc thời điểm hẹn
  }
  → 202 Accepted { "notificationId": "..." }

POST /v1/campaigns    → tạo chiến dịch gửi cho segment (xử lý nền)
GET  /v1/notifications/{id} → trạng thái từng kênh
PUT  /v1/users/{id}/preferences → bật/tắt theo kênh + loại
POST /v1/webhooks/{provider} → nhà cung cấp báo delivered/bounced
```

**Dữ liệu chính:**

```sql
CREATE TABLE Notifications (
    Id             UNIQUEIDENTIFIER PRIMARY KEY,
    IdempotencyKey VARCHAR(200) NOT NULL UNIQUE,   -- chống tạo trùng từ bên gọi
    UserId         BIGINT NOT NULL,
    Type           VARCHAR(100) NOT NULL,
    Priority       TINYINT NOT NULL,               -- 0 = OTP, 1 = giao dịch, 2 = marketing
    Payload        NVARCHAR(MAX) NOT NULL,
    SendAt         DATETIME2 NULL,
    CreatedAt      DATETIME2 NOT NULL
);
CREATE TABLE Deliveries (                          -- 1 dòng / kênh / thông báo
    NotificationId UNIQUEIDENTIFIER NOT NULL,
    Channel        VARCHAR(10) NOT NULL,           -- email | sms | push
    Status         VARCHAR(20) NOT NULL,           -- Pending, Sent, Delivered, Failed, Skipped
    Provider       VARCHAR(30) NULL,
    ProviderMsgId  VARCHAR(100) NULL,
    Attempts       INT NOT NULL DEFAULT 0,
    UpdatedAt      DATETIME2 NOT NULL,
    PRIMARY KEY (NotificationId, Channel)
);
-- Templates(Type, Channel, Locale, Version, Subject, Body), UserPreferences(UserId, Type, Channel, Enabled),
-- DeviceTokens(UserId, Token, Platform, LastSeen)
```

### Bước 4 – Thiết kế tổng thể

```
Service khác ──POST──> [Notification API] ──(outbox)──> [Kafka/RabbitMQ: notification.requested]
                          │ validate, idempotency,                     │
                          │ lưu Notifications                          ▼
                                                     [Router/Fan-out worker]
                                                      - đọc preferences (cache)
                                                      - render template
                                                      - chọn kênh, tạo Deliveries
                                                      │
                     ┌───────────────┬────────────────┼──────────────────┐
                     ▼               ▼                ▼                  ▼
              q.sms.p0 (OTP)  q.sms.p2 (mkt)   q.email.p1/p2       q.push.p1/p2
                     │               │                │                  │
              [SMS workers] ──rate limit──> SMS provider A / B (fallback)
              [Email workers] ───────────> SES / SendGrid
              [Push workers] ────────────> APNs / FCM
                     │
                     └── cập nhật Deliveries; provider webhook ──> [Status API] ──> Deliveries

[Scheduler] ── quét SendAt đến hạn ──> notification.requested
[Campaign service] ── phân trang segment ──> đẩy theo lô, tốc độ có kiểm soát
```

Điểm thiết kế chính:
- **Queue riêng theo kênh × mức ưu tiên**: OTP không bao giờ xếp sau 10 triệu email marketing. Worker OTP có số lượng riêng (bulkhead).
- API trả **202** ngay; mọi việc nặng làm bất đồng bộ.
- **Outbox** giữa lưu `Notifications` và publish (Tuần 5, Ngày 2).

### Bước 5 – Đi sâu

**5.1. Chống gửi trùng.** At-least-once ở mọi tầng nên trùng là chắc chắn xảy ra nếu không thiết kế:
1. Tầng API: unique `IdempotencyKey` → gọi lại trả về thông báo cũ.
2. Tầng worker: trước khi gọi nhà cung cấp, **giành quyền** gửi bằng cập nhật có điều kiện `UPDATE Deliveries SET Status='Sending' WHERE ... AND Status='Pending'` (hoặc Redis `SET NX` với TTL).
3. Tầng nhà cung cấp: truyền idempotency key nếu họ hỗ trợ.
4. Khe hở còn lại: gọi nhà cung cấp thành công nhưng crash trước khi lưu `Sent` → khi retry, kiểm tra trạng thái phía nhà cung cấp theo `ProviderMsgId`/reference nếu có; nếu không, chấp nhận rủi ro trùng nhỏ cho email/push, và với SMS OTP thì OTP mới vô hiệu OTP cũ nên vô hại.

```csharp
public class SmsConsumer(AppDbContext db, ISmsProviderRouter providers, ILogger<SmsConsumer> log)
    : IConsumer<SendSms>
{
    public async Task Consume(ConsumeContext<SendSms> ctx)
    {
        var m = ctx.Message;
        // 1) Giành quyền gửi: chỉ một worker chuyển được Pending → Sending
        var claimed = await db.Deliveries
            .Where(d => d.NotificationId == m.NotificationId && d.Channel == "sms"
                        && (d.Status == "Pending" ||
                            (d.Status == "Sending" && d.UpdatedAt < DateTime.UtcNow.AddMinutes(-5)))) // kẹt quá lâu
            .ExecuteUpdateAsync(s => s
                .SetProperty(d => d.Status, "Sending")
                .SetProperty(d => d.Attempts, d => d.Attempts + 1)
                .SetProperty(d => d.UpdatedAt, DateTime.UtcNow), ctx.CancellationToken);
        if (claimed == 0) return; // đã gửi hoặc worker khác đang gửi → bỏ qua message trùng

        // 2) Gửi qua nhà cung cấp (router chọn A, fallback B nếu A mở circuit)
        var result = await providers.SendAsync(m.Phone, m.Text,
            reference: m.NotificationId.ToString(), ctx.CancellationToken);

        // 3) Lưu kết quả
        await db.Deliveries
            .Where(d => d.NotificationId == m.NotificationId && d.Channel == "sms")
            .ExecuteUpdateAsync(s => s
                .SetProperty(d => d.Status, result.Success ? "Sent" : "Pending")
                .SetProperty(d => d.Provider, result.Provider)
                .SetProperty(d => d.ProviderMsgId, result.MessageId)
                .SetProperty(d => d.UpdatedAt, DateTime.UtcNow), ctx.CancellationToken);

        if (!result.Success)
            throw new ProviderTemporaryException(result.Error); // để MassTransit retry/redelivery
    }
}
```

**5.2. Retry, fallback và DLQ.** Lỗi tạm thời (timeout, 5xx, 429) → retry với backoff + jitter; lỗi vĩnh viễn (số điện thoại sai, email bounce cứng, token push hết hạn) → không retry, đánh dấu `Failed`, và **dọn dữ liệu** (xoá device token chết, đánh dấu email bounce để không gửi nữa — gửi tiếp làm hỏng uy tín domain). Nhà cung cấp chết → circuit breaker mở → router chuyển sang nhà cung cấp dự phòng. Hết hạn mức retry → DLQ + alert. Thông báo có **thời hạn ý nghĩa**: OTP quá 5 phút thì bỏ, không gửi muộn.

**5.3. Rate limit phía nhà cung cấp và chiến dịch lớn.** Mỗi nhà cung cấp có hạn mức (vd 300 SMS/s). Worker dùng token bucket dùng chung (Redis, như Ngày 3) để không bị nhà cung cấp chặn. Chiến dịch 10 triệu: Campaign service đọc segment theo trang (keyset pagination), đẩy vào queue `p2` với tốc độ cố định, tôn trọng **khung giờ yên lặng** (không gửi marketing 22h–7h theo múi giờ người dùng) và tần suất tối đa (không quá 3 marketing/ngày/người).

**5.4. Template và tuỳ chọn.** Template có phiên bản, render ở router (Liquid/Scriban/Razor) với dữ liệu đã escape; preferences cache trong Redis (đọc mỗi thông báo). Thông báo giao dịch bắt buộc (OTP) bỏ qua tuỳ chọn tắt; marketing luôn tôn trọng và có link huỷ đăng ký (yêu cầu pháp lý).

**5.5. Trạng thái giao nhận.** Nhà cung cấp gọi webhook (delivered, bounced, opened) → Status API xác thực chữ ký webhook → đưa vào queue → cập nhật `Deliveries`. Webhook cũng có thể trùng/đảo thứ tự → cập nhật chỉ khi trạng thái mới "tiến" hơn trạng thái cũ.

### Bước 6 – Tổng kết và đánh đổi

- **Đánh đổi:** at-least-once + chống trùng nhiều tầng (chấp nhận rủi ro trùng rất nhỏ) thay vì đảm bảo tuyệt đối tốn kém; queue theo ưu tiên làm hệ thống nhiều thành phần hơn nhưng bảo vệ OTP.
- **Giám sát:** độ trễ từ request → gửi theo mức ưu tiên (SLO OTP p99 < 5s), tỷ lệ lỗi theo nhà cung cấp, độ dài/tuổi queue, chi phí SMS theo ngày, tỷ lệ bounce.
- **Mở rộng:** thêm kênh (Zalo ZNS, WhatsApp) chỉ cần worker + adapter mới; in-app qua SignalR với Redis backplane; analytics mở/click qua Kafka sang data warehouse.

## 2. Đề: Hệ thống thanh toán / ví điện tử

> "Thiết kế ví điện tử: nạp tiền từ ngân hàng, chuyển tiền giữa người dùng, thanh toán cho merchant, rút tiền. Nhấn mạnh idempotency, sổ cái và đối soát."

### Bước 1 – Làm rõ yêu cầu

| Câu hỏi | Giả định |
|---|---|
| Chức năng? | Nạp (top-up), chuyển P2P, thanh toán merchant, rút, xem số dư + lịch sử |
| Tiền tệ? | Chỉ VND (đa tiền tệ ngoài phạm vi) |
| Số dư âm? | Không bao giờ |
| Nhất quán? | **Mạnh** cho số dư; không mất, không nhân đôi tiền |
| Quy mô? | 10 triệu người dùng, 5 triệu giao dịch/ngày, đỉnh ×10 (sale 12/12) |
| Tích hợp? | Cổng ngân hàng/Napas qua API, có callback, có file đối soát cuối ngày |
| Kiểm toán? | Lưu vĩnh viễn, không sửa/xoá lịch sử |

**Phi chức năng ưu tiên:** đúng đắn > availability > latency. Chấp nhận từ chối giao dịch khi nghi ngờ, không chấp nhận sai số dư.

### Bước 2 – Ước lượng

```
Giao dịch: 5M/ngày ÷ 10⁵ = 50 TPS trung bình; đỉnh ×10 = 500 TPS
Mỗi giao dịch → 2+ bút toán (ledger entries) → ~1.000 ghi/s đỉnh + bảng giao dịch + outbox
  → một cụm SQL Server/PostgreSQL mạnh chịu được (vài nghìn TPS), CHƯA cần shard
Đọc số dư/lịch sử: ~10× ghi → 5.000 QPS đỉnh → read replica cho lịch sử, số dư đọc từ primary khi cần chính xác

Lưu trữ: 5M × 2 entries × ~200 B = 2 GB/ngày + giao dịch ~1 GB → ~1 TB/năm → partition theo tháng
```

Kết luận: tải không quá lớn — trọng tâm là **đúng đắn**: transaction ACID, khoá, idempotency, sổ cái bất biến và đối soát với ngân hàng.

### Bước 3 – API và dữ liệu

```
POST /v1/transfers         Idempotency-Key bắt buộc
  { "fromWalletId": "...", "toWalletId": "...", "amount": 150000, "note": "..." }
  → 201 { "transferId": "...", "status": "Completed" }
POST /v1/payments          (merchant) Idempotency-Key bắt buộc
POST /v1/topups            → tạo lệnh, trả URL/QR ngân hàng; trạng thái Pending tới khi có callback
POST /v1/withdrawals       → giữ tiền (hold) rồi gửi lệnh sang ngân hàng
POST /v1/bank-callbacks/{bank}  → ngân hàng báo kết quả (xác thực chữ ký)
GET  /v1/wallets/{id}      → số dư khả dụng, số dư đang giữ
GET  /v1/wallets/{id}/entries?after=... → lịch sử (keyset pagination)
```

**Sổ cái kép (double-entry ledger).** Mọi dịch chuyển tiền là một **giao dịch** gồm ≥ 2 **bút toán**, tổng ghi Nợ = tổng ghi Có (tổng các bút toán có dấu = 0). Tiền không tự sinh ra hay mất đi — chỉ chuyển giữa các tài khoản. Có cả tài khoản hệ thống: `bank_settlement` (tiền đang ở ngân hàng đối tác), `fee_revenue` (doanh thu phí), `merchant_xxx`.

```sql
CREATE TABLE Accounts (
    Id         BIGINT PRIMARY KEY,
    OwnerType  VARCHAR(20) NOT NULL,     -- user | merchant | system
    OwnerId    BIGINT NULL,
    Balance    BIGINT NOT NULL,          -- đơn vị đồng, KHÔNG dùng float; cache của tổng bút toán
    Version    ROWVERSION,
    CONSTRAINT CK_Balance CHECK (OwnerType = 'system' OR Balance >= 0)
);
CREATE TABLE LedgerTransactions (
    Id             UNIQUEIDENTIFIER PRIMARY KEY,
    IdempotencyKey VARCHAR(100) NOT NULL UNIQUE,
    Type           VARCHAR(20) NOT NULL,      -- transfer | payment | topup | withdrawal | refund
    Status         VARCHAR(20) NOT NULL,
    ExternalRef    VARCHAR(100) NULL,         -- mã giao dịch phía ngân hàng (để đối soát)
    CreatedAt      DATETIME2 NOT NULL
);
CREATE TABLE LedgerEntries (               -- CHỈ INSERT, không UPDATE/DELETE
    Id            BIGINT IDENTITY PRIMARY KEY,
    TransactionId UNIQUEIDENTIFIER NOT NULL REFERENCES LedgerTransactions(Id),
    AccountId     BIGINT NOT NULL REFERENCES Accounts(Id),
    Amount        BIGINT NOT NULL,             -- âm = ghi nợ (tiền ra), dương = ghi có (tiền vào)
    BalanceAfter  BIGINT NOT NULL,             -- tiện kiểm toán, phát hiện sai lệch
    CreatedAt     DATETIME2 NOT NULL
);
CREATE INDEX IX_Entries_Account ON LedgerEntries(AccountId, Id DESC);
```

Ví dụ chuyển 150.000đ từ A sang B, phí 1.000đ:

| Tài khoản | Amount |
|---|---|
| Ví A | −151.000 |
| Ví B | +150.000 |
| fee_revenue | +1.000 |
| **Tổng** | **0** |

### Bước 4 – Thiết kế tổng thể

```
App/Merchant ─> [API Gateway: auth, rate limit] ─> [Wallet API] ──> [Ledger service] ──> [SQL primary]
                                                       │ idempotency           │ outbox      │ replica (lịch sử)
                                                       │ fraud check (sync)    ▼             ▼
                                                       │              [Kafka: ledger.events] ─> Notification, Analytics
                                                       │
                     [Bank adapter] <──────────────────┘ (topup / withdrawal — saga)
                          │  ▲ callback (ký số)
                          ▼  │
                      [Ngân hàng / Napas] ── file đối soát T+1 ──> [Reconciliation job] ──> báo cáo lệch
```

Chuyển tiền nội bộ (P2P, thanh toán merchant trong ví) chỉ đụng **một DB** → dùng **transaction ACID cục bộ**, không cần saga. Chỉ các luồng đi ra ngoài (nạp/rút với ngân hàng) mới là saga có trạng thái trung gian.

### Bước 5 – Đi sâu

**5.1. Chuyển tiền đúng đắn: idempotency + khoá + ledger trong một transaction.**

```csharp
public sealed class TransferService(LedgerDbContext db)
{
    public async Task<TransferResult> TransferAsync(TransferCommand cmd, CancellationToken ct)
    {
        if (cmd.Amount <= 0) return TransferResult.Invalid("Số tiền phải dương");

        // 1) Idempotency: đã xử lý key này thì trả kết quả cũ
        var existing = await db.Transactions.AsNoTracking()
            .FirstOrDefaultAsync(t => t.IdempotencyKey == cmd.IdempotencyKey, ct);
        if (existing is not null) return TransferResult.FromExisting(existing);

        await using var tx = await db.Database.BeginTransactionAsync(ct);

        // 2) Khoá hai tài khoản THEO THỨ TỰ Id tăng dần → tránh deadlock khi A→B và B→A cùng lúc
        var ids = new[] { cmd.FromAccountId, cmd.ToAccountId }.Order().ToArray();
        var accounts = await db.Accounts
            .FromSqlInterpolated($"""
                SELECT * FROM Accounts WITH (UPDLOCK, ROWLOCK)
                WHERE Id IN ({ids[0]}, {ids[1]}) ORDER BY Id
                """)
            .ToDictionaryAsync(a => a.Id, ct);

        var from = accounts[cmd.FromAccountId];
        var to = accounts[cmd.ToAccountId];
        var fee = 1_000L;
        if (from.Balance < cmd.Amount + fee) return TransferResult.Insufficient();

        // 3) Ghi giao dịch + bút toán (tổng = 0) + cập nhật số dư — cùng một transaction
        var ledgerTx = new LedgerTransaction(Guid.NewGuid(), cmd.IdempotencyKey, "transfer", "Completed");
        db.Transactions.Add(ledgerTx);

        from.Balance -= cmd.Amount + fee;
        to.Balance += cmd.Amount;
        var feeAcc = await db.Accounts.SingleAsync(a => a.Id == SystemAccounts.FeeRevenue, ct);
        feeAcc.Balance += fee; // tài khoản hệ thống nóng → xem 5.4

        db.Entries.AddRange(
            new LedgerEntry(ledgerTx.Id, from.Id, -(cmd.Amount + fee), from.Balance),
            new LedgerEntry(ledgerTx.Id, to.Id, cmd.Amount, to.Balance),
            new LedgerEntry(ledgerTx.Id, feeAcc.Id, fee, feeAcc.Balance));

        // 4) Outbox event cho thông báo/analytics (cùng transaction)
        db.Outbox.Add(OutboxMessage.From(new TransferCompleted(ledgerTx.Id, from.Id, to.Id, cmd.Amount)));

        try
        {
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch (DbUpdateException ex) when (IsUniqueViolation(ex))
        {
            // Hai request cùng key chạy song song: request thua rollback, trả kết quả của request thắng
            await tx.RollbackAsync(ct);
            db.ChangeTracker.Clear();
            var winner = await db.Transactions.AsNoTracking()
                .SingleAsync(t => t.IdempotencyKey == cmd.IdempotencyKey, ct);
            return TransferResult.FromExisting(winner);
        }
        return TransferResult.Success(ledgerTx.Id);
    }

    private static bool IsUniqueViolation(DbUpdateException ex) =>
        ex.InnerException is Microsoft.Data.SqlClient.SqlException { Number: 2627 or 2601 };
}
```

Những điểm phải nói to khi phỏng vấn:
- **Tiền là số nguyên** (`long` đồng, hoặc `decimal`) — không bao giờ `double`.
- **Khoá theo thứ tự cố định** tránh deadlock; hoặc dùng optimistic concurrency (`ROWVERSION`) + retry.
- Cách khác không cần khoá tường minh: `UPDATE Accounts SET Balance = Balance - @x WHERE Id = @id AND Balance >= @x` và kiểm tra số dòng bị ảnh hưởng — nguyên tử, ngắn gọn.
- **CHECK constraint** `Balance >= 0` là lưới an toàn cuối cùng ở DB.
- Bút toán **chỉ thêm**; sửa sai bằng giao dịch đảo (reversal), không UPDATE lịch sử.

**5.2. Nạp/rút với ngân hàng – saga và trạng thái không chắc chắn.**

```
Rút tiền:
 1. Hold: chuyển tiền từ ví A sang tài khoản "withdraw_hold" (bút toán), status=Pending
 2. Gửi lệnh sang ngân hàng với mã tham chiếu duy nhất (idempotent phía ngân hàng)
 3a. Callback Success → chuyển withdraw_hold → bank_settlement, status=Completed
 3b. Callback Failed  → hoàn: withdraw_hold → ví A, status=Failed
 3c. Timeout / không rõ → status=Unknown → KHÔNG tự hoàn tiền!
     → job hỏi trạng thái (query API ngân hàng theo mã tham chiếu) định kỳ
     → vẫn không rõ → chờ file đối soát T+1 / xử lý thủ công
```

Bẫy kinh điển: timeout khi gọi ngân hàng rồi "coi như thất bại, hoàn tiền" → ngân hàng thực tế đã chuyển → **mất tiền**. Trạng thái không chắc chắn phải được giữ là "không chắc chắn" cho tới khi xác minh.

Nạp tiền ngược lại: chỉ cộng tiền vào ví khi nhận **callback có chữ ký hợp lệ** (hoặc truy vấn xác nhận), callback xử lý idempotent theo mã tham chiếu ngân hàng (ngân hàng thường gửi callback nhiều lần).

**5.3. Đối soát (reconciliation).** Hai hệ thống ghi sổ độc lập (ví và ngân hàng) chắc chắn sẽ lệch: callback mất, timeout, lỗi phía ngân hàng. Đối soát là chốt chặn cuối.

| Loại | So sánh | Tần suất |
|---|---|---|
| Nội bộ | Tổng bút toán = 0 mỗi giao dịch; `Balance` = tổng `Amount` theo tài khoản | Liên tục / hằng giờ |
| Ngoại bộ | File giao dịch ngân hàng ↔ `LedgerTransactions` theo `ExternalRef` | Hằng ngày (T+1) |

Kết quả đối soát ngoại bộ phân loại: **khớp**; **có ở ngân hàng, không có ở mình** (callback mất → tạo bút toán bù sau khi xác minh); **có ở mình, không có ở ngân hàng** (giao dịch Unknown thực ra thất bại → hoàn tiền); **lệch số tiền** → điều tra thủ công. Mọi điều chỉnh là giao dịch mới có lý do, người duyệt.

```sql
-- Kiểm tra bất biến nội bộ: mọi giao dịch phải cân (kết quả phải rỗng)
SELECT TransactionId, SUM(Amount) AS Diff
FROM LedgerEntries
GROUP BY TransactionId
HAVING SUM(Amount) <> 0;

-- Số dư cache phải bằng tổng bút toán (kết quả phải rỗng)
SELECT a.Id, a.Balance, SUM(e.Amount) AS LedgerSum
FROM Accounts a JOIN LedgerEntries e ON e.AccountId = a.Id
GROUP BY a.Id, a.Balance
HAVING a.Balance <> SUM(e.Amount);
```

**5.4. Hot account.** Tài khoản `fee_revenue` hoặc merchant lớn bị mọi giao dịch khoá → nghẽn. Giải pháp: chia thành N **sub-account** (`fee_revenue_0..15`) chọn ngẫu nhiên/hash, tổng hợp khi báo cáo; hoặc ghi bút toán cho tài khoản hệ thống không cập nhật `Balance` đồng bộ (tính bằng tổng hợp định kỳ) vì tài khoản hệ thống được phép không cần kiểm tra số dư tức thời.

**5.5. Scale khi lớn hơn.** Shard theo `AccountId`; chuyển tiền giữa hai shard khác nhau không còn transaction cục bộ → dùng saga nội bộ với tài khoản trung gian "in-transit" (trừ ở shard A + ghi vào in-transit, rồi cộng ở shard B), có đối soát. Hoặc dùng DB phân tán có transaction (Spanner/CockroachDB/YugabyteDB), hoặc DB chuyên cho ledger (TigerBeetle). Nói được là đủ — với 500 TPS chưa cần.

**5.6. Bảo mật và gian lận.** Xác thực mạnh (OTP/sinh trắc) cho giao dịch lớn, giới hạn hạn mức/ngày, rule engine chống gian lận đồng bộ cho giao dịch rủi ro, audit log bất biến, mã hoá dữ liệu nhạy cảm, tách quyền (người duyệt điều chỉnh ≠ người tạo).

### Bước 6 – Tổng kết và đánh đổi

| Quyết định | Lựa chọn | Đánh đổi |
|---|---|---|
| Nhất quán số dư | ACID cục bộ, khoá có thứ tự | Throughput mỗi tài khoản giới hạn |
| Lịch sử | Sổ cái kép, chỉ thêm | Dung lượng lớn; đổi lại kiểm toán được |
| Ngân hàng | Saga + trạng thái Unknown + đối soát | Phức tạp, cần thao tác thủ công |
| Event ra ngoài | Outbox | Trễ vài giây cho thông báo |
| Scale | Một cụm SQL trước, shard sau | Shard làm chuyển tiền xuyên shard phức tạp |

Giám sát: tỷ lệ giao dịch Unknown, số lệch đối soát/ngày (mục tiêu 0 chưa giải thích), latency p99 chuyển tiền, deadlock/lock wait, bất biến ledger chạy liên tục và alert ngay khi vi phạm.

## 3. So sánh lời giải của mình với tài liệu tham khảo

### 3.1. Quy trình so sánh có cấu trúc

1. **Tự làm 45 phút** trước, lưu ảnh sơ đồ và file ghi âm.
2. Đặt lời giải của bạn cạnh lời giải mẫu ở trên, so theo **6 bước**: mỗi bước đánh dấu ✅ (có, tương đương), ⚠️ (có nhưng nông), ❌ (thiếu).
3. Với mỗi ❌/⚠️, ghi: *ý bị thiếu* → *vì sao quan trọng* → *câu mình sẽ nói lần sau*.
4. Ghi lại **ít nhất một chỗ bạn làm khác** lời giải mẫu và lập luận vì sao cách của bạn cũng hợp lý (hoặc kém hơn). Không có lời giải "đúng duy nhất" — người phỏng vấn chấm lập luận.
5. Làm lại đề sau 2–3 ngày với một ràng buộc khác.

### 3.2. Bảng so sánh mẫu (điền sẵn ví dụ cho đề ví điện tử)

| Bước | Của tôi | Lời giải mẫu | Ghi chú cải thiện |
|---|---|---|---|
| Yêu cầu | ⚠️ Không hỏi số dư âm | Hỏi rõ, chốt "không âm" | Luôn hỏi ràng buộc bất biến |
| Ước lượng | ✅ 500 TPS | 500 TPS | — |
| Dữ liệu | ❌ Chỉ có bảng Balance | Sổ cái kép | Nói "double-entry" ngay từ đầu |
| Tổng thể | ✅ | ✅ | — |
| Đi sâu | ⚠️ Có idempotency, thiếu khoá thứ tự | Khoá theo thứ tự Id | Nhớ deadlock A→B/B→A |
| Đánh đổi | ❌ Không nhắc trạng thái Unknown | Timeout ≠ thất bại | Thuộc câu "không tự hoàn tiền khi timeout" |

### 3.3. Những "ý vàng" thường bị bỏ sót

| Đề | Ý hay bị quên |
|---|---|
| URL shortener | Cache kết quả không tồn tại; 301 vs 302; tách redirect service |
| Rate limiter | Fail-open khi Redis chết; hot key; header `Retry-After` |
| Thông báo | Queue theo ưu tiên; quiet hours; dọn token/email chết; OTP hết hạn thì bỏ |
| Ví điện tử | Tiền là số nguyên; sổ cái chỉ thêm; khoá có thứ tự; Unknown ≠ Failed; đối soát |

### 3.4. Nguồn tham khảo nên đối chiếu thêm

Khi muốn mở rộng, hai nguồn kinh điển: sách *System Design Interview* (Alex Xu, tập 1–2 — có chương URL shortener, rate limiter, notification, payment, digital wallet) và *Designing Data-Intensive Applications* (Martin Kleppmann — nền tảng replication, partitioning, transaction). Lời giải mẫu trong trang này đã bao các ý chính của chúng ở mức đủ cho phỏng vấn.

## Tự kiểm tra

<details class="qa"><summary>Làm sao để OTP không bị kẹt sau chiến dịch marketing 10 triệu tin?</summary>

Queue tách theo kênh × mức ưu tiên (OTP p0 riêng), worker riêng cho p0 (bulkhead), hạn mức nhà cung cấp dành riêng cho OTP, chiến dịch được đẩy vào queue với tốc độ có kiểm soát. Theo dõi SLO độ trễ OTP; OTP quá hạn thì bỏ không gửi.

</details>

<details class="qa"><summary>Hệ thống thông báo chống gửi trùng ở những tầng nào?</summary>

API: unique Idempotency-Key. Worker: giành quyền gửi bằng cập nhật có điều kiện `Pending → Sending` (hoặc Redis SET NX). Nhà cung cấp: truyền reference/idempotency key. Webhook trạng thái: cập nhật chỉ khi trạng thái tiến lên. Khe hở crash sau gửi trước khi lưu được giảm thiểu bằng truy vấn trạng thái nhà cung cấp, chấp nhận rủi ro nhỏ còn lại.

</details>

<details class="qa"><summary>Vì sao ví điện tử dùng sổ cái kép thay vì chỉ cập nhật cột số dư?</summary>

Chỉ cập nhật số dư thì không biết tiền đến từ đâu, không kiểm toán, không phát hiện sai lệch, sửa sai sẽ xoá dấu vết. Sổ cái kép: mỗi giao dịch gồm các bút toán tổng bằng 0 → tiền không tự sinh/mất; lịch sử chỉ thêm, sửa bằng giao dịch đảo; số dư là tổng bút toán (cột Balance chỉ là cache) → đối soát nội bộ được.

</details>

<details class="qa"><summary>Gọi ngân hàng rút tiền bị timeout. Bạn làm gì?</summary>

Không coi là thất bại, không hoàn tiền ngay. Đánh dấu giao dịch Unknown, giữ tiền trong tài khoản hold, truy vấn trạng thái theo mã tham chiếu (idempotent) định kỳ; gửi lại lệnh chỉ khi chắc chắn ngân hàng hỗ trợ idempotency theo mã đó. Vẫn không rõ thì chờ file đối soát T+1 hoặc xử lý thủ công.

</details>

<details class="qa"><summary>Hai người chuyển tiền cho nhau cùng lúc (A→B và B→A) gây deadlock. Xử lý thế nào?</summary>

Luôn khoá tài khoản theo thứ tự cố định (Id tăng dần) bất kể chiều chuyển → không có chu trình chờ. Hoặc dùng cập nhật nguyên tử có điều kiện `Balance >= @x` từng dòng, hoặc optimistic concurrency + retry. Giữ transaction ngắn, không gọi mạng bên trong transaction.

</details>

<details class="qa"><summary>Đối soát gồm những gì?</summary>

Nội bộ: mọi giao dịch có tổng bút toán = 0; số dư cache bằng tổng bút toán. Ngoại bộ: so file/API giao dịch của ngân hàng với giao dịch của mình theo mã tham chiếu, phân loại khớp / thiếu bên này / thiếu bên kia / lệch số tiền; mọi điều chỉnh là giao dịch mới có lý do và người duyệt. Alert khi có lệch chưa giải thích.

</details>

## Nhớ nhanh

- Thông báo: API 202 + outbox; queue theo kênh × ưu tiên; worker theo kênh; nhiều nhà cung cấp + circuit breaker.
- Chống trùng nhiều tầng: Idempotency-Key, `Pending → Sending` có điều kiện, reference cho nhà cung cấp.
- Phân loại lỗi: tạm thời → retry; vĩnh viễn → dọn token/email chết; OTP quá hạn → bỏ.
- Ví: tiền là số nguyên; sổ cái kép chỉ thêm, tổng = 0; số dư là cache có CHECK ≥ 0.
- Chuyển nội bộ = transaction ACID + khoá theo thứ tự + Idempotency-Key unique.
- Ngân hàng: saga, hold, **Unknown ≠ Failed**, callback idempotent có chữ ký.
- Đối soát nội bộ (bất biến ledger) + ngoại bộ (file ngân hàng); hot account → sub-account.
- So sánh lời giải theo 6 bước: ✅/⚠️/❌ + câu sẽ nói lần sau.

[← Về Tuần 6](/weeks/week-6)

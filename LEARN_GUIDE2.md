# Bổ sung dữ liệu cho cách học xen kẽ kiểu Duolingo

File: `docs/learn-data/week-N.json`. Đã có cho mỗi ngày: `cards` (4–8 thẻ, thẻ cuối thường là "Nhớ nhanh") và `questions` (10 câu loại `mcq`/`tf`/`fill`/`output`).
Giao diện mới học XEN KẼ: thẻ 1 → các câu về thẻ 1 → thẻ 2 → các câu về thẻ 2 … → cuối chặng là các trò chơi tổng hợp. Vì vậy cần:

## 1. Gắn mỗi câu với thẻ: thêm trường `"card"`
- `"card": i` = chỉ số (0-based) của thẻ mà câu đó kiểm tra.
- Chọn thẻ có nội dung trả lời được câu đó (đọc kỹ thẻ + câu).
- **Mọi thẻ trừ thẻ cuối** phải có ít nhất 1 bài gắn vào. Nếu một thẻ không có câu nào hợp, ưu tiên gắn trò chơi mới (mục 2) vào thẻ đó; nếu vẫn thiếu thì viết thêm 1 câu `mcq`/`tf` ngắn cho thẻ đó **thay cho** 1 câu cũ trùng ý (giữ tổng 10 câu thường).
- Câu tổng hợp nhiều thẻ → gắn vào thẻ cuối (thẻ "Nhớ nhanh") để xuất hiện ở phần tổng kết.
- KHÔNG đổi `q/options/answer/code/explain` của câu cũ (trừ khi phải thay câu như trên).

## 2. Thêm đúng 3 trò chơi mỗi ngày (thêm vào cuối mảng `questions`, tổng thành 13)

### `match` — nối cặp (khái niệm ↔ ý nghĩa)
```json
{ "type": "match", "card": 0, "q": "Nối khái niệm với ý nghĩa",
  "pairs": [["Gen 0", "Object mới, thu gom thường xuyên nhất"], ["LOH", "Object ≥ 85 KB"], ["Finalizer", "Chạy trước khi object bị thu hồi"], ["IDisposable", "Giải phóng tài nguyên chủ động"]],
  "explain": "..." }
```
- 4–5 cặp; vế trái ≤ 32 ký tự (thuật ngữ), vế phải ≤ 70 ký tự. Không trùng, mỗi vế phải chỉ khớp DUY NHẤT một vế trái.
- Nên dùng chính **từ khoá in đậm** trong các thẻ.

### `order` — sắp xếp đúng thứ tự (quy trình, pipeline, vòng đời…)
```json
{ "type": "order", "card": 2, "q": "Sắp xếp các middleware theo đúng thứ tự trong Program.cs",
  "items": ["UseExceptionHandler", "UseHttpsRedirection", "UseRouting", "UseAuthentication", "UseAuthorization", "MapControllers"],
  "explain": "..." }
```
- `items` 3–6 phần tử, viết theo **đúng thứ tự**; mỗi phần tử ≤ 90 ký tự. Có thể là các dòng code (sắp dòng code) hoặc các bước.
- Chỉ dùng khi thứ tự là duy nhất và có cơ sở rõ trong bài.

### `build` — ghép mảnh thành câu/đoạn code đúng
```json
{ "type": "build", "card": 1, "q": "Ghép thành câu lệnh đăng ký service sống theo từng request",
  "answer": ["builder.Services", ".AddScoped", "<IRepo, Repo>", "()", ";"],
  "distractors": [".AddSingleton", ".AddTransient", "<Repo, IRepo>"],
  "explain": "..." }
```
- `answer`: 3–9 mảnh theo đúng thứ tự; ghép liền nhau (giao diện tự xử lý khoảng trắng: mảnh bắt đầu bằng `.` `(` `)` `<` `;` `,` hoặc ký tự không phải chữ thì dính liền, còn lại cách 1 dấu cách) phải ra câu/code đúng.
- `distractors`: 2–4 mảnh gây nhiễu hợp lý (lỗi hay nhầm). Mỗi mảnh ≤ 28 ký tự, không trùng.
- Có thể là câu định nghĩa tiếng Việt (mảnh là cụm từ) khi ngày đó ít code.
- Phải có đúng MỘT cách ghép đúng (distractor không được thay thế hợp lệ cho mảnh đúng).

- Mỗi ngày: đúng 1 `match`, 1 `order`, 1 `build`, gắn `card` vào thẻ phù hợp (có thể gắn vào thẻ cuối nếu tổng hợp).
- `explain` 1–3 câu (≤ 60 từ), đậm 1–2 **từ khoá**.
- Ngày không có quy trình rõ cho `order`: dùng thứ tự các bước xử lý sự cố/thiết kế/ra quyết định được nêu trong bài.

## 3. Kiểm tra bắt buộc
- Viết bằng Python (`json.load` → sửa → `json.dump(ensure_ascii=False, indent=1)`), chia nhiều lần ghi (chuỗi dài một lần có thể bị cắt).
- `cd ~/projects/senior-dotnet-roadmap && node scripts/validate-learn.mjs <tuần>` phải ra `OK — 0 lỗi`.
- Script Python tự kiểm: 10 câu cũ vẫn giữ nguyên nội dung (trừ trường `card` mới), trừ những câu bạn chủ động thay (liệt kê trong báo cáo).
- Với `build` là code C#: ghép thử (theo quy tắc khoảng trắng ở trên) và nếu có `~/.dotnet/dotnet` thì biên dịch thử trong một đoạn ngắn để chắc là code hợp lệ.

# OIDC Central Identity Provider

## 1. Project Overview
Build a centralized identity provider using OpenID Connect (OIDC) for multiple applications within a single organization, with multi-tenant support.

## 2. Information
- Scope
- User classification
- Passwordless authentication
- First-time enrollment and account recovery
- TOTP for account recovery
- NIST SP 800-63B-4 alignment
- Definition of Done

## 3. Scope
- Multi-tenant organization management
- Passwordless authentication using passkey (WebAuthn/FIDO2); no password-based alternative login
- OIDC Authorization Code Flow with PKCE (Proof Key for Code Exchange)
- Single Sign-On (SSO) across registered applications -
Cho phép user chỉ cần đăng nhập một lần vào hệ thống nhận diện trung tâm và có thể vào các app khác mà không cần phải đăng nhập lại.
- User, role and application management
- Account lifecycle management with two states: `PENDING_ENROLLMENT` and `ACTIVE`
- First-time enrollment using organization identity verification, an enrollment Magic Link, and passkey registration
- Account recovery using email Magic Link and previously enrolled TOTP; assisted recovery through organizational identity re-proofing if both are unavailable
- Tenant isolation and security controls - Chắc chắn rằng user và app chỉ có thể truy cập được thông tin và tài nguyên dưới quyền truy cập của họ và bảo vệ những thông tin nhạy cảm.
- Audit logs and automated testing - Ghi lại các sự kiện quan trọng, chẳng hạn các thời điểm đăng nhập thành công/thất bại, thay đổi quyền người dùng, đăng ký hoặc thu hồi phương thức xác thực và khôi phục tài khoản. Thêm nữa là tự động các bài kiểm thử để xác nhận hệ thống đúng và phát hiện lỗi.

## 4. User classification
- Liên quan đến việc phân quyền cho người dùng có trong hệ thống:
    + Admin: xem danh sách người dùng thuộc phạm vi quản lý, xem thông tin tài khoản và trạng thái xác thực cần thiết, quản lý tài khoản, phân quyền nếu được cấp quyền đó <Quyền quản trị>.
    + Standard User: xem thông tin của mình, quản lý phương thức xác thực của chính mình, không được xem hoặc chỉnh sửa thông tin của người khác <Quyền cá nhân>.

## 5. Passwordless authentication
- User có thể truy cập vào hệ thống trung tâm thông qua passkey với xác minh người dùng bằng sinh trắc học như Touch ID, Face ID hoặc mã PIN của thiết bị mà không cần dùng mật khẩu truyền thống.
- Authentication sử dụng WebAuthn/FIDO2 với User Verification để cung cấp xác thực đa yếu tố (MFA) và chống phishing, hướng tới NIST AAL2.
- Passkey là phương thức duy nhất cho đăng nhập thông thường; TOTP không được dùng làm phương thức đăng nhập thay thế.
- Người dùng có thể đăng ký và quản lý nhiều passkey, bao gồm passkey dự phòng.

## 6. First-time enrollment and account recovery
- Trạng thái tài khoản:
    + `PENDING_ENROLLMENT`: tài khoản đã được tạo nhưng chưa hoàn tất đăng ký passkey ban đầu.
    + `ACTIVE`: tài khoản đã hoàn tất enrollment và có thể đăng nhập bằng passkey khi không bị vô hiệu hóa bởi chính sách bảo mật.
- First-time enrollment:
    + Tổ chức xác minh danh tính người dùng trước khi cho phép kích hoạt tài khoản.
    + Hệ thống gửi enrollment Magic Link đến email đã được thiết lập và xác minh theo quy trình của tổ chức.
    + Sau khi hoàn tất bước xác minh/ủy quyền enrollment, người dùng đăng ký passkey và TOTP dùng cho recovery; tài khoản chuyển từ `PENDING_ENROLLMENT` sang `ACTIVE`.
- Self-service account recovery:
    + Người dùng yêu cầu recovery và xác minh qua email Magic Link (issued recovery code).
    + Người dùng nhập TOTP đã được liên kết với tài khoản từ trước; Magic Link đơn lẻ không đủ để recovery ở AAL2.
    + Sau khi xác minh cả hai bước, hệ thống cấp recovery session ngắn hạn, chỉ cho phép đăng ký passkey mới, không cấp quyền truy cập ứng dụng qua OIDC.
    + Người dùng đăng ký passkey mới, thu hồi passkey bị mất hoặc bị xâm phạm, kết thúc recovery session; hệ thống ghi audit log và gửi thông báo.
- Assisted recovery:
    + Nếu mất cả passkey và TOTP, người dùng phải thực hiện lại quy trình xác minh danh tính thông qua tổ chức trước khi được phép đăng ký passkey mới.
- Recovery được quản lý bằng quy trình và trạng thái riêng, không tự động chuyển tài khoản `ACTIVE` về `PENDING_ENROLLMENT`.
- Magic Link và TOTP phải được kiểm tra thời hạn, giới hạn số lần thử, chống sử dụng lại và bảo vệ dữ liệu bí mật.

Ref link (TOTP algorithm): https://www.rfc-editor.org/info/rfc6238/

## 7. NIST SP 800-63B-4 alignment
- Hệ thống xác thực được thiết kế theo các yêu cầu và khuyến nghị phù hợp trong tiêu chuẩn NIST SP 800-63B-4, mục tiêu AAL2.
- Passkey với User Verification được ưu tiên để cung cấp MFA có khả năng chống phishing.
- Email Magic Link + TOTP đã đăng ký trước được sử dụng cho account recovery, không phải một phương thức đăng nhập thay thế.
- Đảm bảo các yêu cầu liên quan đến enrollment, authenticator binding, account recovery, session management và audit logging; không mặc định tuyên bố tuân thủ AAL2 chỉ vì sử dụng passkey.

Ref link: https://pages.nist.gov/800-63-4/sp800-63b.html

## 8. Definition of Done
- Backend:
    + Các API hoạt động đúng theo thiết kế và trả về kết quả phù hợp.
    + Quy trình đăng nhập OIDC và xác minh token hoạt động chính xác.
    + Đăng nhập passkey, enrollment và recovery hoạt động đúng, gồm Magic Link và xác minh TOTP.
    + Recovery session chỉ cho phép đăng ký passkey mới và không cấp quyền SSO.
    + Quyền truy cập được kiểm soát theo vai trò và phạm vi tenant.
    + Các trường hợp đăng nhập thất bại, token không hợp lệ, recovery không hợp lệ và truy cập trái phép được xử lý đúng.
    + Các bài kiểm thử Backend đạt yêu cầu.
- Frontend:
    + Các giao diện chính hoạt động đúng và dễ sử dụng.
    + Người dùng có thể đăng nhập, đăng xuất, đăng ký/quản lý passkey và thực hiện recovery.
    + Các chức năng hiển thị đúng theo vai trò và quyền hạn của người dùng.
    + Frontend xử lý đúng các lỗi từ Backend và không để lộ thông tin nhạy cảm.
    + Các chức năng chính được kiểm thử trên môi trường triển khai mục tiêu.
- Data:
    + Cơ sở dữ liệu được thiết kế và triển khai theo mô hình đã thống nhất.
    + Dữ liệu người dùng, vai trò và tenant được lưu trữ chính xác.
    + Trạng thái tài khoản, passkey, TOTP và recovery request được lưu trữ và quản lý đúng.
    + Các ràng buộc dữ liệu và quan hệ giữa các bảng hoạt động đúng.
    + Người dùng và ứng dụng không thể truy cập dữ liệu ngoài phạm vi được cấp quyền.
    + Dữ liệu nhạy cảm được bảo vệ phù hợp; không lưu plaintext TOTP secret, Magic Link token hoặc recovery token.
    + Các thao tác thêm, đọc, cập nhật và xóa dữ liệu hoạt động đúng theo quyền hạn.
    + Cơ sở dữ liệu vượt qua các bài kiểm thử liên quan.

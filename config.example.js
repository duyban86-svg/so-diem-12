/**
 * =========================================================================
 * TỆP CẤU HÌNH MẪU DÀNH CHO ĐỒNG NGHIỆP (ĐỔI TÊN THÀNH config.js ĐỂ SỬ DỤNG)
 * -------------------------------------------------------------------------
 * Hướng dẫn nhanh (3 phút):
 * 1. Sao chép tệp này và đặt tên là config.js
 * 2. Điền 4 thông số của Thầy/Cô bên dưới
 * 3. Cập nhật PRIMARY_TEACHER_EMAIL & GOOGLE_CLIENT_ID trong Code.gs rồi Triển khai
 * 4. Đẩy thư mục lên GitHub Pages cá nhân là hoàn tất!
 * =========================================================================
 */
window.APP_CONFIG = {
  // 1. Tiêu đề ứng dụng & năm học
  appTitle: "HỆ THỐNG NHẬP ĐIỂM & ĐÁNH GIÁ",
  schoolYear: "Năm Học 2026-2027",

  // 2. Đường dẫn Web App Google Apps Script của Thầy/Cô (đuôi /exec)
  scriptUrl: "https://script.google.com/macros/s/DAN_MA_TRIEN_KHAI_CUA_BAN_VAO_DAY/exec",

  // 3. Google OAuth 2.0 Client ID (tạo miễn phí tại console.cloud.google.com)
  googleClientId: "DAN_CLIENT_ID_CUA_BAN.apps.googleusercontent.com",

  // 4. Địa chỉ Gmail Giáo viên quản trị chính (viết thường)
  primaryTeacherEmail: "email_giao_vien@gmail.com",

  // 5. Ngày bắt đầu Tuần 1 (YYYY-MM-DD) & tên các lớp giảng dạy (khớp tên trang trên Sheets)
  firstWeekStartDate: "2026-09-07",
  defaultClasses: ["10A1", "10A2"]
};

/**
 * =========================================================================
 * TỆP CẤU HÌNH ỨNG DỤNG NHẬT KÍ ĐÁNH GIÁ THƯỜNG XUYÊN (PHIÊN BẢN 2.2)
 * -------------------------------------------------------------------------
 * Đồng nghiệp muốn nhân bản cho lớp của mình chỉ cần thay 5 thông số dưới đây
 * (không cần chỉnh sửa bất kỳ dòng mã nào trong index.html).
 * Danh sách lớp và họ tên học sinh được tự động tải an toàn từ Google Sheets
 * sau khi người dùng đăng nhập Google (không lưu công khai trong mã nguồn).
 * =========================================================================
 */
window.APP_CONFIG = {
  // 1. Tiêu đề ứng dụng & năm học hiển thị trên giao diện
  appTitle: "NHẬT KÍ ĐÁNH GIÁ THƯỜNG XUYÊN",
  schoolYear: "Năm Học 2026-2027",

  // 2. Đường dẫn Web App của Google Apps Script (đuôi /exec)
  scriptUrl: "https://script.google.com/macros/s/AKfycbwAjPSnGDJt6_SAoiolcDkd0BJv8IMY5ovTK9D2MvzIqJj85oq1y5z8pM7Wmf5oHqZ2/exec",

  // 3. Google OAuth 2.0 Client ID (tạo tại Google Cloud Console)
  googleClientId: "379511470217-348sa1feq99bcfmbft5912o9df1v0ne0.apps.googleusercontent.com",

  // 4. Địa chỉ Gmail quản trị chính của Giáo viên (viết thường)
  primaryTeacherEmail: "duyban86@gmail.com",

  // 5. Ngày bắt đầu Tuần 1 của năm học (định dạng YYYY-MM-DD) & danh sách lớp dự phòng
  firstWeekStartDate: "2026-09-07",
  defaultClasses: ["10A01", "10A17", "10A18", "12A08", "12A13", "12A21"]
};

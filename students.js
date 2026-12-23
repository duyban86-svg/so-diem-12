/**
 * =========================================================================
 * BẢO VỆ DỮ LIỆU CÁ NHÂN HỌC SINH (PHIÊN BẢN 2.0)
 * -------------------------------------------------------------------------
 * Từ phiên bản 2.0, danh sách họ tên và lớp của học sinh KHÔNG còn lưu công khai
 * trong tệp mã nguồn tĩnh này nữa.
 * Hệ thống tự động nạp danh sách trực tiếp từ các trang lớp trên Google Sheets
 * thông qua API có xác thực Google Sign-In + mã phiên HMAC-SHA256.
 * =========================================================================
 */
var CLASSES_LIST = (typeof window !== 'undefined' && window.APP_CONFIG && Array.isArray(window.APP_CONFIG.defaultClasses))
  ? window.APP_CONFIG.defaultClasses.slice()
  : [];
var STUDENTS_LIST = [];

if (typeof window !== 'undefined') {
  window.CLASSES_LIST = CLASSES_LIST;
  window.STUDENTS_LIST = STUDENTS_LIST;
}

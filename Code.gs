/**
 * =========================================================================
 * GOOGLE APPS SCRIPT - HỆ THỐNG NHẬP ĐIỂM & ĐÁNH GIÁ (NĂM HỌC 2026-2027)
 * TÍNH NĂNG NÂNG CẤP:
 * 1. XÁC THỰC TÀI KHOẢN GOOGLE & TỰ ĐỘNG LIÊN KẾT HỌC SINH (TAB 'TaiKhoan').
 * 2. ĐIỂM CỘNG TUẦN: Mỗi học sinh trong 1 tuần chỉ ghi 1 dòng (tự động GHI ĐÈ KẾT QUẢ CŨ).
 * 3. ĐIỂM KIỂM TRA: Gọn gàng gồm Tên học sinh, Điểm, Ghi chú.
 * 4. ĐIỂM NHÓM: Hỗ trợ tùy chỉnh điểm riêng biệt cho từng thành viên trong nhóm.
 * 5. LƯU EMAIL XÁC THỰC: Cột I lưu Email Google gửi điểm để giáo viên dễ dàng hậu kiểm.
 * =========================================================================
 */

var SHEET_NAME_SCORES = "DiemSo";
var SHEET_NAME_ACCOUNTS = "TaiKhoan";
var SHEET_NAME_FEEDBACK = "PhanHoi";
var SHEET_NAME_CROSS_CHECK = "KiemTraCheo";
var DRIVE_FOLDER_CROSS_CHECK = "MinhChung_KiemTraCheo";
var DRIVE_FOLDER_BACKUP = "SaoLuu_SoDiem_TuDong";
var DEFAULT_BACKUP_MAX_KEEP = 15;
var FALLBACK_TEACHER_EMAIL = "duyban86@gmail.com";
var GOOGLE_CLIENT_ID = "379511470217-348sa1feq99bcfmbft5912o9df1v0ne0.apps.googleusercontent.com";

/**
 * TỰ ĐỘNG NHẬN DIỆN EMAIL GIÁO VIÊN CHỦ BẢNG TÍNH (ZERO-CODE CHO ĐỒNG NGHIỆP)
 * Khi đồng nghiệp tạo bản sao Google Sheets và triển khai dưới quyền "Tôi (Me)",
 * hệ thống tự động nhận Gmail của đồng nghiệp làm Giáo viên chính — không cần sửa mã!
 */
function getPrimaryTeacherEmail() {
  try {
    var eff = Session.getEffectiveUser().getEmail();
    if (eff && String(eff).trim().indexOf("@") !== -1) {
      return String(eff).trim().toLowerCase();
    }
  } catch (e) {}
  return FALLBACK_TEACHER_EMAIL;
}
var SESSION_TTL_TEACHER_SEC = 24 * 3600;       // Phiên Giáo viên hiệu lực 24 giờ
var SESSION_TTL_STUDENT_SEC = 7 * 24 * 3600;   // Phiên Học sinh hiệu lực 7 ngày
var DEFAULT_LOCK_MESSAGE = "Giáo viên đang tạm khóa chức năng nhập điểm để tổng kết và rà soát sổ điểm. Học sinh vẫn có thể chuyển sang mục Xem Điểm Cá Nhân để tra cứu điểm và gửi phản hồi.";
var DEFAULT_FULL_LOCK_MESSAGE = "Giáo viên đang trong quá trình làm điểm và hoàn thiện sổ điểm. Toàn bộ hệ thống (bao gồm nhập điểm, kiểm tra chéo, xem điểm cá nhân và phản hồi) hiện đang tạm khóa. Các em vui lòng quay lại sau khi có thông báo mở khóa của Giáo viên.";

/**
 * LẤY DANH SÁCH EMAIL GIÁO VIÊN PHỤ (ĐƯỢC LƯU TRONG SCRIPT PROPERTIES)
 */
function getExtraTeacherEmails() {
  try {
    var raw = PropertiesService.getScriptProperties().getProperty("EXTRA_TEACHER_EMAILS") || "";
    return raw.toLowerCase().split(",").map(function(s) { return s.trim(); }).filter(Boolean);
  } catch (e) {
    return [];
  }
}

/**
 * HÀM KIỂM TRA EMAIL CÓ PHẢI LÀ GIÁO VIÊN HAY KHÔNG (TOÀN QUYỀN)
 */
function isTeacherEmail(email) {
  if (!email) return false;
  var clean = String(email).trim().toLowerCase();
  if (clean === getPrimaryTeacherEmail()) return true;
  var extras = getExtraTeacherEmails();
  return extras.indexOf(clean) !== -1;
}

/**
 * ĐỌC CẤU HÌNH KHÓA NHẬP ĐIỂM (ĐỒNG BỘ TOÀN HỆ THỐNG CHO HỌC SINH)
 */
function getLockConfig() {
  var defaultCfg = {
    fullLock: false,
    fullLockMessage: DEFAULT_FULL_LOCK_MESSAGE,
    tuan: false,
    kiemtra: false,
    nhom: false,
    kiemtracheo: true, // Mặc định khóa ngoài giờ tổ chức kiểm tra chéo
    message: DEFAULT_LOCK_MESSAGE,
    updatedAt: "",
    updatedBy: ""
  };
  try {
    var raw = PropertiesService.getScriptProperties().getProperty("LOCK_CONFIG_JSON");
    if (!raw) return defaultCfg;
    var parsed = JSON.parse(raw);
    return {
      fullLock: !!parsed.fullLock,
      fullLockMessage: (parsed.fullLockMessage && String(parsed.fullLockMessage).trim()) ? String(parsed.fullLockMessage).trim() : DEFAULT_FULL_LOCK_MESSAGE,
      tuan: !!parsed.tuan,
      kiemtra: !!parsed.kiemtra,
      nhom: !!parsed.nhom,
      kiemtracheo: (parsed.kiemtracheo === undefined) ? true : !!parsed.kiemtracheo,
      message: (parsed.message && String(parsed.message).trim()) ? String(parsed.message).trim() : DEFAULT_LOCK_MESSAGE,
      updatedAt: parsed.updatedAt || "",
      updatedBy: parsed.updatedBy || ""
    };
  } catch (e) {
    return defaultCfg;
  }
}

/**
 * LƯU CẤU HÌNH KHÓA NHẬP ĐIỂM
 */
function saveLockConfig(cfg) {
  var current = getLockConfig();
  var toSave = {
    fullLock: (cfg.fullLock === undefined) ? current.fullLock : !!cfg.fullLock,
    fullLockMessage: (cfg.fullLockMessage && String(cfg.fullLockMessage).trim()) ? String(cfg.fullLockMessage).trim() : (current.fullLockMessage || DEFAULT_FULL_LOCK_MESSAGE),
    tuan: !!cfg.tuan,
    kiemtra: !!cfg.kiemtra,
    nhom: !!cfg.nhom,
    kiemtracheo: (cfg.kiemtracheo === undefined) ? current.kiemtracheo : !!cfg.kiemtracheo,
    message: (cfg.message && String(cfg.message).trim()) ? String(cfg.message).trim() : DEFAULT_LOCK_MESSAGE,
    updatedAt: cfg.updatedAt || new Date().toLocaleString("vi-VN"),
    updatedBy: cfg.updatedBy || ""
  };
  PropertiesService.getScriptProperties().setProperty("LOCK_CONFIG_JSON", JSON.stringify(toSave));
  return toSave;
}

// =========================================================================
// QUẢN LÝ ẨN / HIỆN CỘT ĐIỂM ĐỐI VỚI HỌC SINH (KẾT HỢP CẢ 3 CƠ CHẾ)
// 1. Cột đang bị Ẩn cột (Hide column) trên Google Trang tính
// 2. Cột có tiêu đề chứa [Ẩn], (Ẩn), [Nháp], (Nháp) hoặc bắt đầu bằng dấu _
// 3. Công tắc Bật / Tắt từng cột trong Bảng Điều Khiển Giáo Viên trên Web App
// =========================================================================

/**
 * ĐỌC DANH SÁCH TÊN CỘT ĐANG BỊ TẮT HIỂN THỊ TỪ BẢNG ĐIỀU KHIỂN GIÁO VIÊN
 */
function getHiddenColumnsConfig() {
  var defaultCfg = {
    hiddenColumns: [],
    updatedAt: "",
    updatedBy: ""
  };
  try {
    var raw = PropertiesService.getScriptProperties().getProperty("HIDDEN_SCORE_COLUMNS_JSON");
    if (!raw) return defaultCfg;
    var parsed = JSON.parse(raw);
    var arr = Array.isArray(parsed.hiddenColumns)
      ? parsed.hiddenColumns.map(function(s) { return String(s || "").trim().toLowerCase(); }).filter(Boolean)
      : [];
    return {
      hiddenColumns: arr,
      updatedAt: parsed.updatedAt || "",
      updatedBy: parsed.updatedBy || ""
    };
  } catch (e) {
    return defaultCfg;
  }
}

/**
 * LƯU DANH SÁCH TÊN CỘT ĐANG ẨN ĐỐI VỚI HỌC SINH
 */
function saveHiddenColumnsConfig(hiddenList, updatedBy, timestamp) {
  var normalized = [];
  if (Array.isArray(hiddenList)) {
    for (var i = 0; i < hiddenList.length; i++) {
      var k = String(hiddenList[i] || "").trim().toLowerCase();
      if (k && normalized.indexOf(k) === -1) {
        normalized.push(k);
      }
    }
  }
  var toSave = {
    hiddenColumns: normalized,
    updatedAt: timestamp || new Date().toLocaleString("vi-VN"),
    updatedBy: updatedBy || ""
  };
  PropertiesService.getScriptProperties().setProperty("HIDDEN_SCORE_COLUMNS_JSON", JSON.stringify(toSave));
  return toSave;
}

/**
 * KIỂM TRA TIÊU ĐỀ CỘT CÓ ĐÁNH DẤU ẨN / NHÁP HAY KHÔNG (PHƯƠNG ÁN 2)
 */
function isColumnMarkedHiddenByName(colTitle) {
  var raw = String(colTitle || "").trim();
  if (!raw) return true;
  if (raw.charAt(0) === "_") return true;
  var lower = raw.toLowerCase();
  return lower.indexOf("[ẩn]") !== -1 ||
         lower.indexOf("(ẩn)") !== -1 ||
         lower.indexOf("[nháp]") !== -1 ||
         lower.indexOf("(nháp)") !== -1 ||
         lower.indexOf("[an]") !== -1 ||
         lower.indexOf("(an)") !== -1 ||
         lower.indexOf("[nhap]") !== -1 ||
         lower.indexOf("(nhap)") !== -1;
}

/**
 * NHẬN DIỆN TRANG TÍNH TỔNG HỢP CỦA MỘT LỚP (CÓ CỘT A = STT, CỘT B = LỚP)
 */
function isClassSummarySheet(sheet) {
  if (!sheet) return false;
  var name = sheet.getName();
  if (name === SHEET_NAME_SCORES || name === SHEET_NAME_ACCOUNTS || name === SHEET_NAME_FEEDBACK || name === SHEET_NAME_CROSS_CHECK) {
    return false;
  }
  if (sheet.getLastRow() < 1 || sheet.getLastColumn() < 4) return false;
  var firstRow = sheet.getRange(1, 1, 1, 3).getValues()[0];
  var c1 = String(firstRow[0] || "").trim().toLowerCase();
  var c2 = String(firstRow[1] || "").trim().toLowerCase();
  return (c1 === "stt" && (c2 === "lớp" || c2 === "lop"));
}

/**
 * QUÉT TOÀN BỘ CÁC CỘT ĐIỂM HIỆN CÓ TRÊN TẤT CẢ CÁC TRANG LỚP
 */
function scanAllScoreColumns() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  var hiddenCfg = getHiddenColumnsConfig();
  var hiddenSet = hiddenCfg.hiddenColumns;

  var colMap = {};
  var orderedKeys = [];

  for (var s = 0; s < sheets.length; s++) {
    var sh = sheets[s];
    if (!isClassSummarySheet(sh)) continue;

    var className = sh.getName();
    var numCols = sh.getLastColumn();
    var headers = sh.getRange(1, 1, 1, numCols).getValues()[0];

    for (var c = 3; c < numCols; c++) {
      var colTitle = String(headers[c] || "").trim();
      var lowerTitle = colTitle.toLowerCase();

      if (!colTitle || lowerTitle.indexOf("email") !== -1 || lowerTitle.indexOf("tài khoản") !== -1 || lowerTitle.indexOf("tai khoan") !== -1) {
        continue;
      }
      if (lowerTitle.indexOf("ghi chú") !== -1 || lowerTitle.indexOf("nhận xét") !== -1 || lowerTitle.indexOf("lời dặn") !== -1 || lowerTitle.indexOf("dặn dò") !== -1) {
        continue;
      }

      var isHiddenInSheet = false;
      try {
        isHiddenInSheet = sh.isColumnHiddenByUser(c + 1);
      } catch (e) {}

      if (!colMap[lowerTitle]) {
        colMap[lowerTitle] = {
          name: colTitle,
          key: lowerTitle,
          classes: [],
          hiddenInClasses: [],
          hiddenByPanel: hiddenSet.indexOf(lowerTitle) !== -1,
          hiddenByPrefix: isColumnMarkedHiddenByName(colTitle)
        };
        orderedKeys.push(lowerTitle);
      }

      if (colMap[lowerTitle].classes.indexOf(className) === -1) {
        colMap[lowerTitle].classes.push(className);
      }
      if (isHiddenInSheet && colMap[lowerTitle].hiddenInClasses.indexOf(className) === -1) {
        colMap[lowerTitle].hiddenInClasses.push(className);
      }
    }
  }

  var result = [];
  for (var i = 0; i < orderedKeys.length; i++) {
    var item = colMap[orderedKeys[i]];
    item.hiddenBySheetAll = item.classes.length > 0 && item.hiddenInClasses.length === item.classes.length;
    result.push(item);
  }

  return {
    columns: result,
    hiddenColumns: hiddenSet,
    updatedAt: hiddenCfg.updatedAt
  };
}

// =========================================================================
// HỆ THỐNG THÔNG BÁO QUA GMAIL (PHƯƠNG ÁN 1 - KHÉP KÍN 100% TRONG GOOGLE)
// 1. Gửi Gmail tức thì khi có Phản hồi/Thắc mắc mới từ học sinh
// 2. Gửi 1 Gmail tổng hợp cuối ngày toàn bộ lượt học sinh nhập điểm & KT chéo
// =========================================================================

/**
 * ĐỌC CẤU HÌNH THÔNG BÁO GMAIL
 */
function getNotifyConfig() {
  var ownerEmail = getPrimaryTeacherEmail();
  var defaultCfg = {
    instantFeedbackEmail: true,
    dailyDigestEmail: true,
    digestHour: 20,
    recipientEmail: ownerEmail,
    updatedAt: "",
    updatedBy: ""
  };
  try {
    var raw = PropertiesService.getScriptProperties().getProperty("NOTIFY_CONFIG_JSON");
    if (!raw) return defaultCfg;
    var parsed = JSON.parse(raw);
    var hourNum = parseInt(parsed.digestHour, 10);
    if (isNaN(hourNum) || hourNum < 0 || hourNum > 23) hourNum = 20;
    return {
      instantFeedbackEmail: (parsed.instantFeedbackEmail === undefined) ? true : !!parsed.instantFeedbackEmail,
      dailyDigestEmail: (parsed.dailyDigestEmail === undefined) ? true : !!parsed.dailyDigestEmail,
      digestHour: hourNum,
      recipientEmail: (parsed.recipientEmail && String(parsed.recipientEmail).trim()) ? String(parsed.recipientEmail).trim() : ownerEmail,
      updatedAt: parsed.updatedAt || "",
      updatedBy: parsed.updatedBy || ""
    };
  } catch (e) {
    return defaultCfg;
  }
}

/**
 * LƯU CẤU HÌNH THÔNG BÁO GMAIL
 */
function saveNotifyConfig(cfg) {
  var current = getNotifyConfig();
  var hourNum = parseInt(cfg.digestHour, 10);
  if (isNaN(hourNum) || hourNum < 0 || hourNum > 23) hourNum = current.digestHour || 20;
  var toSave = {
    instantFeedbackEmail: (cfg.instantFeedbackEmail === undefined) ? current.instantFeedbackEmail : !!cfg.instantFeedbackEmail,
    dailyDigestEmail: (cfg.dailyDigestEmail === undefined) ? current.dailyDigestEmail : !!cfg.dailyDigestEmail,
    digestHour: hourNum,
    recipientEmail: (cfg.recipientEmail && String(cfg.recipientEmail).trim()) ? String(cfg.recipientEmail).trim() : getPrimaryTeacherEmail(),
    updatedAt: cfg.updatedAt || new Date().toLocaleString("vi-VN"),
    updatedBy: cfg.updatedBy || ""
  };
  PropertiesService.getScriptProperties().setProperty("NOTIFY_CONFIG_JSON", JSON.stringify(toSave));
  return toSave;
}

/**
 * CHỐNG LỖI HTML KHI CHÈN NỘI DUNG VÀO THƯ GMAIL
 */
function escapeHtmlEmail(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * KIỂM TRA GIÁ TRỊ THỜI GIAN CÓ THUỘC NGÀY HÔM NAY (GMT+7) HAY KHÔNG
 */
function isSameDayGMT7(rawVal, todayDate) {
  if (!rawVal) return false;
  var tz = "GMT+7";
  var todayIso = Utilities.formatDate(todayDate, tz, "yyyy-MM-dd");

  if (rawVal instanceof Date) {
    return Utilities.formatDate(rawVal, tz, "yyyy-MM-dd") === todayIso;
  }

  var str = String(rawVal).trim();
  if (!str) return false;

  var d = Number(Utilities.formatDate(todayDate, tz, "d"));
  var m = Number(Utilities.formatDate(todayDate, tz, "M"));
  var y = Utilities.formatDate(todayDate, tz, "yyyy");
  var dd = Utilities.formatDate(todayDate, tz, "dd");
  var mm = Utilities.formatDate(todayDate, tz, "MM");

  // Kiểm tra các định dạng phổ biến: dd/MM/yyyy, d/M/yyyy, d/MM/yyyy, dd/M/yyyy, yyyy-MM-dd
  if (str.indexOf(todayIso) !== -1) return true;
  var patterns = [
    dd + "/" + mm + "/" + y,
    d + "/" + m + "/" + y,
    d + "/" + mm + "/" + y,
    dd + "/" + m + "/" + y
  ];
  for (var i = 0; i < patterns.length; i++) {
    if (str.indexOf(patterns[i]) !== -1) return true;
  }
  return false;
}

/**
 * GỬI GMAIL TỨC THÌ KHI HỌC SINH GỬI PHẢN HỒI / THẮC MẮC MỚI
 */
function sendInstantFeedbackEmailNotification(fb) {
  try {
    var cfg = getNotifyConfig();
    if (!cfg.instantFeedbackEmail) return false;

    // Không tự gửi thông báo nếu chính Giáo viên tự gửi thử
    if (isTeacherEmail(fb.email)) return false;

    if (MailApp.getRemainingDailyQuota() <= 2) return false;

    var ssUrl = SpreadsheetApp.getActiveSpreadsheet().getUrl();
    var subject = "[Sổ Điểm] Phản hồi mới - " + (fb.name || "Học sinh") + " (" + (fb.lop || "") + " #" + (fb.stt || "") + ")";
    var plainBody =
      "Học sinh vừa gửi phản hồi / thắc mắc mới trên Hệ thống Sổ điểm:\n\n" +
      "- Học sinh: " + (fb.name || "") + " (STT: " + (fb.stt || "") + ")\n" +
      "- Lớp: " + (fb.lop || "") + "\n" +
      "- Email Google: " + (fb.email || "") + "\n" +
      "- Thời gian: " + (fb.timestamp || "") + "\n" +
      "- Nội dung: " + (fb.content || "") + "\n\n" +
      "Mở Google Trang tính để xem và trả lời: " + ssUrl;

    var htmlBody =
      '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">' +
        '<div style="background:#0f766e;color:#ffffff;padding:16px 20px;">' +
          '<h2 style="margin:0;font-size:16px;">📩 PHẢN HỒI / THẮC MẮC MỚI TỪ HỌC SINH</h2>' +
          '<p style="margin:4px 0 0;font-size:12px;opacity:0.9;">Hệ thống Nhập điểm &amp; Đánh giá (Bảo mật 100% trong Google)</p>' +
        '</div>' +
        '<div style="padding:20px;background:#ffffff;color:#1e293b;font-size:14px;line-height:1.6;">' +
          '<table style="width:100%;border-collapse:collapse;margin-bottom:14px;font-size:13px;">' +
            '<tr><td style="padding:5px 0;color:#64748b;width:120px;">Học sinh:</td><td style="padding:5px 0;font-weight:bold;">' + escapeHtmlEmail(fb.name) + ' (STT #' + escapeHtmlEmail(fb.stt) + ')</td></tr>' +
            '<tr><td style="padding:5px 0;color:#64748b;">Lớp:</td><td style="padding:5px 0;font-weight:bold;color:#0f766e;">' + escapeHtmlEmail(fb.lop) + '</td></tr>' +
            '<tr><td style="padding:5px 0;color:#64748b;">Email học sinh:</td><td style="padding:5px 0;">' + escapeHtmlEmail(fb.email) + '</td></tr>' +
            '<tr><td style="padding:5px 0;color:#64748b;">Thời gian gửi:</td><td style="padding:5px 0;">' + escapeHtmlEmail(fb.timestamp) + '</td></tr>' +
          '</table>' +
          '<div style="background:#f8fafc;border-left:4px solid #0f766e;padding:12px 14px;border-radius:6px;margin-bottom:18px;">' +
            '<div style="font-size:12px;color:#0f766e;font-weight:bold;margin-bottom:4px;">Nội dung phản hồi:</div>' +
            '<div style="white-space:pre-wrap;color:#0f172a;">' + escapeHtmlEmail(fb.content) + '</div>' +
          '</div>' +
          '<a href="' + ssUrl + '" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:bold;font-size:13px;">Mở Trang Tính PhanHoi Để Giải Đáp</a>' +
        '</div>' +
      '</div>';

    MailApp.sendEmail({
      to: cfg.recipientEmail || getPrimaryTeacherEmail(),
      subject: subject,
      body: plainBody,
      htmlBody: htmlBody
    });
    return true;
  } catch (err) {
    Logger.log("Lỗi gửi Email phản hồi tức thì: " + err.toString());
    return false;
  }
}

/**
 * GỬI 1 GMAIL TỔNG HỢP CUỐI NGÀY (HỌC SINH NHẬP ĐIỂM + KIỂM TRA CHÉO + PHẢN HỒI CHỜ XỬ LÝ)
 * Tham số isManualTest = true khi Giáo viên bấm gửi thử ngay
 */
function sendDailyScoreDigestEmail(isManualTest) {
  var isManual = (isManualTest === true);
  var cfg = getNotifyConfig();
  if (!isManual && !cfg.dailyDigestEmail) return { sent: false, reason: "Chức năng tổng hợp cuối ngày đang tắt." };
  if (MailApp.getRemainingDailyQuota() <= 1) return { sent: false, reason: "Đã hết hạn mức Gmail trong ngày." };

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var today = new Date();
  var todayLabel = Utilities.formatDate(today, "GMT+7", "dd/MM/yyyy");

  // 1. Thu thập lượt HỌC SINH nhập điểm trong ngày từ trang DiemSo
  var scoreEntries = [];
  var scoreSheet = ss.getSheetByName(SHEET_NAME_SCORES);
  if (scoreSheet && scoreSheet.getLastRow() >= 2) {
    var scoreRows = scoreSheet.getRange(2, 1, scoreSheet.getLastRow() - 1, 9).getValues();
    for (var i = 0; i < scoreRows.length; i++) {
      var r = scoreRows[i];
      if (!isSameDayGMT7(r[0], today)) continue;
      var rEmail = String(r[8] || "").trim().toLowerCase();
      // Bỏ qua lượt do chính Giáo viên tự nhập để báo cáo gọn và đúng trọng tâm
      if (isTeacherEmail(rEmail)) continue;
      scoreEntries.push({
        time: (r[0] instanceof Date) ? Utilities.formatDate(r[0], "GMT+7", "HH:mm") : String(r[0]),
        lop: String(r[1] || "").trim(),
        stt: String(r[2] || "").trim(),
        name: String(r[3] || "").trim(),
        type: String(r[4] || "").trim(),
        cat: String(r[5] || "").trim(),
        score: String(r[6] !== undefined ? r[6] : "").trim(),
        note: String(r[7] || "").trim()
      });
    }
  }

  // 2. Thu thập lượt Kiểm tra chéo trong ngày từ trang KiemTraCheo
  var ccEntries = [];
  var ccDiffCount = 0;
  var ccSheet = ss.getSheetByName(SHEET_NAME_CROSS_CHECK);
  if (ccSheet && ccSheet.getLastRow() >= 2) {
    var ccRows = ccSheet.getRange(2, 1, ccSheet.getLastRow() - 1, 15).getValues();
    for (var j = 0; j < ccRows.length; j++) {
      var cr = ccRows[j];
      if (!isSameDayGMT7(cr[0], today)) continue;
      var diffVal = cr[8];
      var hasDiff = (diffVal !== "" && diffVal !== null && Number(diffVal) !== 0 && !isNaN(Number(diffVal)));
      if (hasDiff) ccDiffCount++;
      ccEntries.push({
        lop: String(cr[3] || "").trim(),
        stt: String(cr[4] || "").trim(),
        name: String(cr[5] || "").trim(),
        period: String(cr[2] || "").trim(),
        sysScore: cr[6],
        actualScore: cr[7],
        diff: diffVal,
        hasDiff: hasDiff,
        reviewer: String(cr[13] || "").trim()
      });
    }
  }

  // 3. Đếm số phản hồi đang "Chờ xử lý"
  var pendingFeedbackCount = 0;
  var fbSheet = ss.getSheetByName(SHEET_NAME_FEEDBACK);
  if (fbSheet && fbSheet.getLastRow() >= 2) {
    var fbRows = fbSheet.getRange(2, 7, fbSheet.getLastRow() - 1, 1).getValues();
    for (var k = 0; k < fbRows.length; k++) {
      var st = String(fbRows[k][0] || "").toLowerCase();
      if (!st || st.indexOf("chờ") !== -1) pendingFeedbackCount++;
    }
  }

  // Nếu gửi tự động cuối ngày mà hôm nay không có lượt nhập điểm hay KT chéo nào -> Không gửi thư trống gây phiền
  if (!isManual && scoreEntries.length === 0 && ccEntries.length === 0) {
    return { sent: false, reason: "Hôm nay không có lượt học sinh nhập điểm mới." };
  }

  // Thống kê nhanh theo lớp
  var byClass = {};
  for (var m = 0; m < scoreEntries.length; m++) {
    var cl = scoreEntries[m].lop || "Khác";
    byClass[cl] = (byClass[cl] || 0) + 1;
  }
  var classSummaryParts = [];
  for (var key in byClass) {
    if (byClass.hasOwnProperty(key)) {
      classSummaryParts.push(key + ": " + byClass[key] + " lượt");
    }
  }
  var classSummaryStr = classSummaryParts.length > 0 ? classSummaryParts.join(" • ") : "Chưa có lượt mới";

  var ssUrl = ss.getUrl();
  var subject = (isManual ? "[Kiểm tra] " : "") +
    "[Sổ Điểm] Tổng hợp ngày " + todayLabel + ": " +
    scoreEntries.length + " lượt nhập điểm" +
    (ccEntries.length > 0 ? (", " + ccEntries.length + " lượt KT chéo") : "");

  // Tạo bảng HTML gọn đẹp (giới hạn hiển thị 50 dòng chi tiết trong thư để nhẹ máy)
  var scoreTableHtml = "";
  if (scoreEntries.length > 0) {
    var maxShow = Math.min(scoreEntries.length, 50);
    var rowsHtml = "";
    for (var idx = 0; idx < maxShow; idx++) {
      var it = scoreEntries[idx];
      var isNeg = it.score.indexOf("-") === 0;
      rowsHtml +=
        '<tr style="border-bottom:1px solid #e2e8f0;">' +
          '<td style="padding:6px 8px;text-align:center;font-weight:bold;">' + escapeHtmlEmail(it.lop) + '</td>' +
          '<td style="padding:6px 8px;">' + escapeHtmlEmail(it.name) + ' (#' + escapeHtmlEmail(it.stt) + ')</td>' +
          '<td style="padding:6px 8px;">' + escapeHtmlEmail(it.type) + '<br><span style="font-size:11px;color:#64748b;">' + escapeHtmlEmail(it.cat) + '</span></td>' +
          '<td style="padding:6px 8px;text-align:center;font-weight:bold;color:' + (isNeg ? '#dc2626' : '#4338ca') + ';">' + escapeHtmlEmail(it.score) + '</td>' +
          '<td style="padding:6px 8px;font-size:12px;color:#475569;">' + escapeHtmlEmail(it.note) + '</td>' +
        '</tr>';
    }
    scoreTableHtml =
      '<h3 style="margin:18px 0 8px;font-size:14px;color:#1e293b;">📝 Chi tiết Học sinh nhập điểm hôm nay (' + scoreEntries.length + ' lượt)</h3>' +
      '<p style="margin:0 0 8px;font-size:12px;color:#475569;">Phân bổ: <strong>' + escapeHtmlEmail(classSummaryStr) + '</strong></p>' +
      '<table style="width:100%;border-collapse:collapse;font-size:12px;border:1px solid #e2e8f0;">' +
        '<thead><tr style="background:#f1f5f9;color:#334155;">' +
          '<th style="padding:7px 8px;">Lớp</th><th style="padding:7px 8px;text-align:left;">Học sinh</th>' +
          '<th style="padding:7px 8px;text-align:left;">Loại điểm</th><th style="padding:7px 8px;">Điểm</th>' +
          '<th style="padding:7px 8px;text-align:left;">Ghi chú</th>' +
        '</tr></thead><tbody>' + rowsHtml + '</tbody>' +
      '</table>' +
      (scoreEntries.length > maxShow ? '<p style="font-size:12px;color:#64748b;font-style:italic;">... và còn ' + (scoreEntries.length - maxShow) + ' lượt khác trên Google Trang tính.</p>' : '');
  } else {
    scoreTableHtml = '<p style="font-size:13px;color:#64748b;font-style:italic;">Hôm nay chưa có lượt học sinh nào nhập điểm mới.</p>';
  }

  var ccTableHtml = "";
  if (ccEntries.length > 0) {
    var ccMax = Math.min(ccEntries.length, 30);
    var ccRowsHtml = "";
    for (var cIdx = 0; cIdx < ccMax; cIdx++) {
      var ci = ccEntries[cIdx];
      var diffColor = ci.hasDiff ? "#dc2626" : "#059669";
      ccRowsHtml +=
        '<tr style="border-bottom:1px solid #e2e8f0;' + (ci.hasDiff ? 'background:#fef2f2;' : '') + '">' +
          '<td style="padding:6px 8px;text-align:center;font-weight:bold;">' + escapeHtmlEmail(ci.lop) + '</td>' +
          '<td style="padding:6px 8px;">' + escapeHtmlEmail(ci.name) + ' (#' + escapeHtmlEmail(ci.stt) + ')</td>' +
          '<td style="padding:6px 8px;text-align:center;">' + escapeHtmlEmail(ci.sysScore) + '</td>' +
          '<td style="padding:6px 8px;text-align:center;font-weight:bold;color:#1d4ed8;">' + escapeHtmlEmail(ci.actualScore) + '</td>' +
          '<td style="padding:6px 8px;text-align:center;font-weight:bold;color:' + diffColor + ';">' + escapeHtmlEmail(ci.diff === "" ? "--" : ci.diff) + '</td>' +
        '</tr>';
    }
    ccTableHtml =
      '<h3 style="margin:20px 0 8px;font-size:14px;color:#1e293b;">🔎 Kết quả Kiểm tra chéo hôm nay (' + ccEntries.length + ' lượt • <span style="color:#dc2626;">' + ccDiffCount + ' ca chênh lệch</span>)</h3>' +
      '<table style="width:100%;border-collapse:collapse;font-size:12px;border:1px solid #e2e8f0;">' +
        '<thead><tr style="background:#fef3c7;color:#78350f;">' +
          '<th style="padding:7px 8px;">Lớp</th><th style="padding:7px 8px;text-align:left;">HS được KT</th>' +
          '<th style="padding:7px 8px;">Hệ thống</th><th style="padding:7px 8px;">Thực tế</th>' +
          '<th style="padding:7px 8px;">Độ lệch</th>' +
        '</tr></thead><tbody>' + ccRowsHtml + '</tbody>' +
      '</table>';
  }

  var htmlBody =
    '<div style="font-family:Arial,sans-serif;max-width:680px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">' +
      '<div style="background:#1e3a8a;color:#ffffff;padding:16px 20px;">' +
        '<h2 style="margin:0;font-size:16px;">📊 BÁO CÁO TỔNG HỢP SỔ ĐIỂM NGÀY ' + todayLabel + '</h2>' +
        '<p style="margin:4px 0 0;font-size:12px;opacity:0.9;">Thông báo tự động khép kín 100% trong Google • Không lưu qua bên thứ 3</p>' +
      '</div>' +
      '<div style="padding:20px;background:#ffffff;color:#1e293b;">' +
        '<table style="width:100%;border-collapse:separate;border-spacing:8px 0;margin:0 -8px 16px;">' +
          '<tr>' +
            '<td style="background:#eef2ff;border:1px solid #c7d2fe;border-radius:8px;padding:10px;text-align:center;">' +
              '<div style="font-size:11px;color:#4338ca;font-weight:bold;">HS NHẬP ĐIỂM</div>' +
              '<div style="font-size:20px;font-weight:900;color:#1e1b4b;">' + scoreEntries.length + '</div>' +
            '</td>' +
            '<td style="background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:10px;text-align:center;">' +
              '<div style="font-size:11px;color:#b45309;font-weight:bold;">KIỂM TRA CHÉO</div>' +
              '<div style="font-size:20px;font-weight:900;color:#78350f;">' + ccEntries.length + (ccDiffCount > 0 ? ' (' + ccDiffCount + ' lệch)' : '') + '</div>' +
            '</td>' +
            '<td style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:8px;padding:10px;text-align:center;">' +
              '<div style="font-size:11px;color:#0f766e;font-weight:bold;">PHẢN HỒI CHỜ XỬ LÝ</div>' +
              '<div style="font-size:20px;font-weight:900;color:#134e4a;">' + pendingFeedbackCount + '</div>' +
            '</td>' +
          '</tr>' +
        '</table>' +
        scoreTableHtml +
        ccTableHtml +
        '<div style="margin-top:20px;text-align:center;">' +
          '<a href="' + ssUrl + '" style="display:inline-block;background:#1e3a8a;color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:bold;font-size:13px;">Mở Sổ Điểm Google Trang Tính</a>' +
        '</div>' +
      '</div>' +
    '</div>';

  var plainBody =
    "Báo cáo tổng hợp Sổ điểm ngày " + todayLabel + ":\n" +
    "- Số lượt học sinh nhập điểm: " + scoreEntries.length + " (" + classSummaryStr + ")\n" +
    "- Số lượt kiểm tra chéo: " + ccEntries.length + " (" + ccDiffCount + " ca chênh lệch)\n" +
    "- Số phản hồi đang chờ xử lý: " + pendingFeedbackCount + "\n\n" +
    "Xem chi tiết tại Google Trang tính: " + ssUrl;

  MailApp.sendEmail({
    to: cfg.recipientEmail || getPrimaryTeacherEmail(),
    subject: subject,
    body: plainBody,
    htmlBody: htmlBody
  });

  return { sent: true, scoreCount: scoreEntries.length, ccCount: ccEntries.length };
}

/**
 * CÀI ĐẶT HOẶC CẬP NHẬT BỘ HẸN GIỜ TỰ ĐỘNG GỬI EMAIL TỔNG HỢP CUỐI NGÀY
 */
function setupDailyDigestTrigger(enabled, hour) {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === "sendDailyScoreDigestEmail") {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  if (enabled) {
    var targetHour = parseInt(hour, 10);
    if (isNaN(targetHour) || targetHour < 0 || targetHour > 23) targetHour = 20;
    ScriptApp.newTrigger("sendDailyScoreDigestEmail")
      .timeBased()
      .atHour(targetHour)
      .everyDays(1)
      .inTimezone("Asia/Ho_Chi_Minh")
      .create();
  }
}

/**
 * HÀM CHẠY 1 LẦN DUY NHẤT TRONG TRÌNH SOẠN THẢO APPS SCRIPT ĐỂ KÍCH HOẠT THÔNG BÁO GMAIL
 * (Chọn hàm 'khoiTaoThongBaoGmail' trên thanh công cụ Apps Script -> Bấm 'Chạy')
 */
function khoiTaoThongBaoGmail() {
  var cfg = getNotifyConfig();
  saveNotifyConfig(cfg);
  setupDailyDigestTrigger(cfg.dailyDigestEmail, cfg.digestHour);
  var res = sendDailyScoreDigestEmail(true);
  Logger.log("Đã khởi tạo thông báo Gmail thành công! Kết quả gửi thư thử: " + JSON.stringify(res));
}

/**
 * HÀM KHỞI TẠO HOẶC LẤY TRANG TÍNH KIỂM TRA CHÉO (ĐỐI CHIẾU ĐIỂM CỘNG KHÁCH QUAN)
 */
function getOrCreateCrossCheckSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME_CROSS_CHECK);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME_CROSS_CHECK);
    var headers = [
      "Thời gian gửi",
      "Phạm vi",
      "Đợt / Tuần rà soát",
      "Lớp",
      "STT (Bạn được KT)",
      "Họ tên (Bạn được KT)",
      "Điểm hệ thống",
      "Điểm thực KT chéo",
      "Độ lệch (Thực - Hệ thống)",
      "Tình trạng minh chứng",
      "Ảnh minh chứng",
      "Ghi chú rà soát",
      "STT (Người KT)",
      "Người thực hiện KT",
      "Xác nhận của GV"
    ];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);

    var hRange = sheet.getRange(1, 1, 1, headers.length);
    hRange.setFontWeight("bold").setFontSize(10).setFontFamily("Arial");
    hRange.setBackground("#4338ca").setFontColor("#ffffff");
    hRange.setHorizontalAlignment("center").setVerticalAlignment("middle").setWrap(true);
    sheet.setRowHeight(1, 40);
    sheet.setFrozenRows(1);

    sheet.setColumnWidth(1, 145); // Thời gian
    sheet.setColumnWidth(2, 115); // Phạm vi
    sheet.setColumnWidth(3, 180); // Đợt / Tuần
    sheet.setColumnWidth(4, 75);  // Lớp
    sheet.setColumnWidth(5, 75);  // STT bạn
    sheet.setColumnWidth(6, 175); // Họ tên bạn
    sheet.setColumnWidth(7, 105); // Điểm hệ thống
    sheet.setColumnWidth(8, 115); // Điểm thực KT
    sheet.setColumnWidth(9, 125); // Độ lệch
    sheet.setColumnWidth(10, 210); // Tình trạng minh chứng
    sheet.setColumnWidth(11, 210); // Ảnh minh chứng
    sheet.setColumnWidth(12, 230); // Ghi chú
    sheet.setColumnWidth(13, 75);  // STT người KT
    sheet.setColumnWidth(14, 220); // Người KT
    sheet.setColumnWidth(15, 115); // Xác nhận GV
  }
  return sheet;
}

/**
 * CHUYỂN CHUỖI ĐIỂM (VD: "+1,5", "-0,5", 12) SANG SỐ THỰC ĐỂ TÍNH ĐỐI CHIẾU
 */
function parseNumericScore(rawVal) {
  if (rawVal === undefined || rawVal === null || rawVal === "") return NaN;
  if (typeof rawVal === "number") return rawVal;
  var str = String(rawVal).trim().replace(/^\+/, "").replace(/,/g, ".");
  return parseFloat(str);
}

/**
 * TRA CỨU ÂM THẦM ĐIỂM CỘNG HỆ THỐNG CỦA HỌC SINH ĐỂ GIÁO VIÊN ĐỐI CHIẾU (ẨN VỚI HỌC SINH)
 */
function lookupSystemBonusScore(ss, lop, stt, scopeType, periodLabel) {
  var targetLop = String(lop || "").trim();
  var targetStt = String(stt || "").trim();
  var targetPeriod = String(periodLabel || "").trim();

  // 1. Nếu rà soát "Tổng hợp đợt" -> Ưu tiên đọc cột "Điểm cộng theo tuần" từ trang tổng hợp lớp
  if (scopeType === "Tổng hợp đợt") {
    var classSheet = ss.getSheetByName(targetLop) || ss.getSheetByName("Lớp " + targetLop);
    if (classSheet && classSheet.getLastRow() >= 2 && classSheet.getLastColumn() >= 4) {
      var vals = classSheet.getRange(1, 1, classSheet.getLastRow(), classSheet.getLastColumn()).getValues();
      var headers = vals[0];
      var bonusColIdx = -1;
      for (var c = 3; c < headers.length; c++) {
        var hTitle = String(headers[c] || "").toLowerCase();
        if (hTitle.indexOf("điểm cộng") !== -1 || hTitle.indexOf("diem cong") !== -1 || hTitle.indexOf("tuần") !== -1) {
          bonusColIdx = c;
          break;
        }
      }
      if (bonusColIdx !== -1) {
        for (var r = 1; r < vals.length; r++) {
          if (String(vals[r][0]).trim() === targetStt) {
            var n = parseNumericScore(vals[r][bonusColIdx]);
            if (!isNaN(n)) return { found: true, score: Math.round(n * 100) / 100 };
            return { found: true, score: 0 };
          }
        }
      }
    }
  }

  // 2. Nếu rà soát "Theo tuần" (hoặc dự phòng cho Tổng hợp đợt khi chưa có trang lớp) -> Tính từ trang DiemSo
  var scoreSheet = ss.getSheetByName(SHEET_NAME_SCORES);
  if (scoreSheet && scoreSheet.getLastRow() >= 2) {
    var rows = scoreSheet.getRange(2, 1, scoreSheet.getLastRow() - 1, 9).getValues();
    var sum = 0;
    var hasAny = false;
    for (var i = 0; i < rows.length; i++) {
      var rLop = String(rows[i][1]).trim();
      var rStt = String(rows[i][2]).trim();
      var rType = String(rows[i][4]).trim();
      var rCat = String(rows[i][5]).trim();
      if (rLop === targetLop && rStt === targetStt && rType === "Điểm cộng theo tuần") {
        if (scopeType === "Theo tuần" && rCat !== targetPeriod) {
          continue;
        }
        var num = parseNumericScore(rows[i][6]);
        if (!isNaN(num)) {
          sum += num;
          hasAny = true;
        }
      }
    }
    if (hasAny) {
      return { found: true, score: Math.round(sum * 100) / 100 };
    }
  }

  return { found: false, score: null };
}

/**
 * LƯU ẢNH MINH CHỨNG ĐÃ NÉN VÀO THƯ MỤC RIÊNG TRÊN GOOGLE DRIVE CỦA GIÁO VIÊN (CHỈ GIÁO VIÊN XEM ĐƯỢC)
 */
function saveEvidenceImageToDrive(base64Data, lop, period, targetStt, targetName) {
  if (!base64Data) return "";
  try {
    var cleanBase64 = String(base64Data);
    var mimeType = "image/jpeg";
    var commaIdx = cleanBase64.indexOf(",");
    if (commaIdx !== -1) {
      var headerPart = cleanBase64.substring(0, commaIdx);
      if (headerPart.indexOf("image/png") !== -1) mimeType = "image/png";
      cleanBase64 = cleanBase64.substring(commaIdx + 1);
    }

    var rootIter = DriveApp.getFoldersByName(DRIVE_FOLDER_CROSS_CHECK);
    var rootFolder = rootIter.hasNext() ? rootIter.next() : DriveApp.createFolder(DRIVE_FOLDER_CROSS_CHECK);

    var classFolderName = String(lop || "Chung").trim();
    var subIter = rootFolder.getFoldersByName(classFolderName);
    var classFolder = subIter.hasNext() ? subIter.next() : rootFolder.createFolder(classFolderName);

    var safeName = String(targetName || "HocSinh").replace(/[^a-zA-Z0-9\u00C0-\u1EF9\s_-]/g, "").trim().replace(/\s+/g, "_");
    var safePeriod = String(period || "Dot").replace(/[^a-zA-Z0-9\u00C0-\u1EF9\s_-]/g, "").trim().replace(/\s+/g, "_").substring(0, 28);
    var ts = Utilities.formatDate(new Date(), "GMT+7", "yyyyMMdd_HHmmss");
    var ext = (mimeType === "image/png") ? "png" : "jpg";
    var fileName = "STT" + targetStt + "_" + safeName + "_" + safePeriod + "_" + ts + "." + ext;

    var decoded = Utilities.base64Decode(cleanBase64);
    var blob = Utilities.newBlob(decoded, mimeType, fileName);
    var file = classFolder.createFile(blob);

    // Giữ quyền riêng tư mặc định: chỉ tài khoản Google của Giáo viên mới có quyền mở ảnh
    return file.getUrl();
  } catch (err) {
    return "Lỗi lưu ảnh Drive (Cần cấp quyền DriveApp khi triển khai): " + err.toString();
  }
}

/**
 * HÀM KHỞI TẠO HOẶC LẤY TAB PHẢN HỒI (HỌC SINH GỬI THẮC MẮC/Ý KIẾN)
 */
function getOrCreateFeedbackSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME_FEEDBACK);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME_FEEDBACK);
    var headers = ["Thời gian gửi", "Lớp", "STT", "Họ và tên", "Email Google", "Nội dung phản hồi / Thắc mắc", "Trạng thái", "Phản hồi của Giáo viên"];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    
    var hRange = sheet.getRange(1, 1, 1, headers.length);
    hRange.setFontWeight("bold").setFontSize(10.5).setFontFamily("Arial");
    hRange.setBackground("#0f766e").setFontColor("#ffffff");
    hRange.setHorizontalAlignment("center").setVerticalAlignment("middle");
    sheet.setRowHeight(1, 36);
    sheet.setFrozenRows(1);
    
    sheet.setColumnWidth(1, 150); // Thời gian
    sheet.setColumnWidth(2, 80);  // Lớp
    sheet.setColumnWidth(3, 70);  // STT
    sheet.setColumnWidth(4, 180); // Họ tên
    sheet.setColumnWidth(5, 230); // Email
    sheet.setColumnWidth(6, 350); // Nội dung phản hồi
    sheet.setColumnWidth(7, 120); // Trạng thái
    sheet.setColumnWidth(8, 250); // Phản hồi của Giáo viên
  }
  return sheet;
}

/**
 * HÀM TỰ ĐỘNG CĂN CHỈNH & ĐỊNH DẠNG SHEET THEO ĐÚNG MẪU BẢNG ĐIỂM
 */
function formatSheetLikeImage() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME_SCORES) || ss.getActiveSheet();
  
  var headers = [
    "Thời gian",
    "Lớp",
    "STT",
    "Họ và tên",
    "Loại điểm",
    "Chi tiết / Hạng mục",
    "Điểm số",
    "Nội dung / Ghi chú",
    "Email Google"
  ];

  var numCols = headers.length;
  sheet.getRange(1, 1, 1, numCols).setValues([headers]);

  // Tiêu đề: Nền xanh Navy Steel, chữ trắng đậm
  var headerRange = sheet.getRange(1, 1, 1, numCols);
  headerRange.setFontWeight("bold").setFontSize(10.5).setFontFamily("Arial");
  headerRange.setBackground("#3b5998").setFontColor("#ffffff");
  headerRange.setHorizontalAlignment("center").setVerticalAlignment("middle");
  headerRange.setBorder(true, true, true, true, true, true, "#ffffff", SpreadsheetApp.BorderStyle.SOLID);
  sheet.setRowHeight(1, 36);
  sheet.setFrozenRows(1);

  // Định dạng dữ liệu các dòng
  var lastRow = Math.max(sheet.getLastRow(), 2);
  if (lastRow >= 2) {
    var dataRange = sheet.getRange(2, 1, lastRow - 1, numCols);
    dataRange.setBackground("#ffffff").setFontColor("#000000").setFontFamily("Arial").setFontSize(10).setFontWeight("normal").setVerticalAlignment("middle");
    dataRange.setBorder(true, true, true, true, true, true, "#e2e8f0", SpreadsheetApp.BorderStyle.SOLID);

    for (var r = 2; r <= lastRow; r++) {
      sheet.setRowHeight(r, 28);
    }

    sheet.getRange(2, 1, lastRow - 1, 1).setHorizontalAlignment("center"); // Cột A: Thời gian
    sheet.getRange(2, 2, lastRow - 1, 1).setHorizontalAlignment("center"); // Cột B: Lớp
    sheet.getRange(2, 3, lastRow - 1, 1).setHorizontalAlignment("center"); // Cột C: STT
    sheet.getRange(2, 4, lastRow - 1, 1).setHorizontalAlignment("left");   // Cột D: Họ tên
    sheet.getRange(2, 5, lastRow - 1, 1).setHorizontalAlignment("center"); // Cột E: Loại điểm
    sheet.getRange(2, 6, lastRow - 1, 1).setHorizontalAlignment("left");   // Cột F: Chi tiết
    sheet.getRange(2, 7, lastRow - 1, 1).setHorizontalAlignment("center").setFontWeight("bold"); // Cột G: Điểm số
    sheet.getRange(2, 8, lastRow - 1, 1).setHorizontalAlignment("left");   // Cột H: Ghi chú
    sheet.getRange(2, 9, lastRow - 1, 1).setHorizontalAlignment("left").setFontColor("#64748b"); // Cột I: Email Google
  }

  for (var i = 1; i <= numCols; i++) {
    sheet.autoResizeColumn(i);
    var currentWidth = sheet.getColumnWidth(i);
    sheet.setColumnWidth(i, Math.max(currentWidth + 20, 80));
  }
}

/**
 * HÀM KHỞI TẠO HOẶC LẤY TAB TÀI KHOẢN
 */
function getOrCreateAccountsSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME_ACCOUNTS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME_ACCOUNTS);
    var headers = ["Thời gian liên kết", "Lớp", "STT", "Họ và tên", "Email Google", "Ghi chú"];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    
    var hRange = sheet.getRange(1, 1, 1, headers.length);
    hRange.setFontWeight("bold").setFontSize(10.5).setFontFamily("Arial");
    hRange.setBackground("#1e293b").setFontColor("#38bdf8");
    hRange.setHorizontalAlignment("center").setVerticalAlignment("middle");
    sheet.setRowHeight(1, 36);
    sheet.setFrozenRows(1);
    
    sheet.setColumnWidth(1, 160);
    sheet.setColumnWidth(2, 90);
    sheet.setColumnWidth(3, 70);
    sheet.setColumnWidth(4, 200);
    sheet.setColumnWidth(5, 250);
    sheet.setColumnWidth(6, 200);
  }
  return sheet;
}

/**
 * HÀM CHUYỂN ĐỔI CHUỖI ĐIỂM SANG SỐ THỰC CHUẨN HOẶC ĐỊNH DẠNG ĐÚNG CHO SHEET
 * Chấp nhận cả "8.5", "8,5", "+1.5", "+1,5", "-1", "-0,5", "-1,5", v.v.
 */
function normalizeScoreValue(rawVal) {
  if (rawVal === undefined || rawVal === null || rawVal === "") return "";
  var str = String(rawVal).trim();
  var isPlus = str.startsWith("+");
  var isMinus = str.startsWith("-");
  var cleanStr = str.replace(/^[+-]/, "").replace(/,/g, ".");
  var num = parseFloat(cleanStr);
  if (!isNaN(num)) {
    // Nếu là điểm trừ có dấu - thì trả về chuỗi có dấu - kèm dấu phẩy (VD: "-1,5")
    if (isMinus) {
      return "-" + String(num).replace(/\./g, ",");
    }
    // Nếu là điểm cộng có dấu + thì trả về chuỗi có dấu + kèm dấu phẩy (VD: "+1,5")
    if (isPlus) {
      return "+" + String(num).replace(/\./g, ",");
    }
    return num; // Trả về dạng Number để Google Sheet nhận diện chuẩn là Số
  }
  return rawVal;
}

// =========================================================================
// BẢO MẬT PHIÊN BẢN 2.0: XÁC THỰC CHỮ KÝ GOOGLE ID_TOKEN & MÃ PHIÊN HMAC-SHA256
// =========================================================================

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateSessionSecret() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty("SESSION_HMAC_SECRET");
  if (!secret || secret.length < 32) {
    secret = Utilities.getUuid() + "-" + Utilities.getUuid() + "-" + String(Date.now());
    props.setProperty("SESSION_HMAC_SECRET", secret);
  }
  return secret;
}

function bytesToHex(bytes) {
  var hex = [];
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    if (b < 0) b += 256;
    var h = b.toString(16);
    hex.push(h.length === 1 ? "0" + h : h);
  }
  return hex.join("");
}

function timingSafeEqual(a, b) {
  var s1 = String(a || "");
  var s2 = String(b || "");
  if (s1.length !== s2.length) return false;
  var diff = 0;
  for (var i = 0; i < s1.length; i++) {
    diff |= (s1.charCodeAt(i) ^ s2.charCodeAt(i));
  }
  return diff === 0;
}

function signSessionPayload(payloadObj) {
  var secret = getOrCreateSessionSecret();
  var jsonStr = JSON.stringify(payloadObj);
  var encoded = Utilities.base64EncodeWebSafe(jsonStr, Utilities.Charset.UTF_8).replace(/=+$/, "");
  var sigBytes = Utilities.computeHmacSha256Signature(encoded, secret);
  return encoded + "." + bytesToHex(sigBytes);
}

function verifySessionToken(token) {
  try {
    if (!token || typeof token !== "string") return { valid: false };
    var parts = token.trim().split(".");
    if (parts.length !== 2) return { valid: false };
    var encoded = parts[0];
    var sigHex = parts[1];
    if (!encoded || !sigHex) return { valid: false };

    var secret = getOrCreateSessionSecret();
    var expectedSig = bytesToHex(Utilities.computeHmacSha256Signature(encoded, secret));
    if (!timingSafeEqual(sigHex, expectedSig)) return { valid: false };

    var padded = encoded;
    while (padded.length % 4 !== 0) padded += "=";
    var decodedBytes = Utilities.base64DecodeWebSafe(padded);
    var jsonStr = Utilities.newBlob(decodedBytes).getDataAsString("UTF-8");
    var parsed = JSON.parse(jsonStr);

    var nowSec = Math.floor(Date.now() / 1000);
    if (!parsed || !parsed.email || !parsed.exp || parsed.exp < nowSec) {
      return { valid: false, expired: true };
    }
    var cleanEmail = String(parsed.email).trim().toLowerCase();
    return {
      valid: true,
      email: cleanEmail,
      name: String(parsed.name || ""),
      isTeacher: isTeacherEmail(cleanEmail),
      exp: parsed.exp
    };
  } catch (e) {
    return { valid: false };
  }
}

function verifyGoogleIdToken(idToken) {
  try {
    if (!idToken || typeof idToken !== "string" || idToken.length < 40) {
      return { valid: false, message: "Thiếu mã xác thực Google (id_token)." };
    }
    var url = "https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(idToken.trim());
    var resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) {
      return { valid: false, message: "Mã xác thực Google không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại!" };
    }
    var data = JSON.parse(resp.getContentText() || "{}");
    if (!data || !data.email) {
      return { valid: false, message: "Không xác định được địa chỉ Email từ tài khoản Google." };
    }
    if (String(data.email_verified).toLowerCase() !== "true") {
      return { valid: false, message: "Tài khoản Google chưa được xác minh Email." };
    }
    if (GOOGLE_CLIENT_ID && GOOGLE_CLIENT_ID.indexOf("DAN_CLIENT_ID") === -1 && data.aud !== GOOGLE_CLIENT_ID) {
      return { valid: false, message: "Mã xác thực không thuộc ứng dụng Sổ Điểm này (sai Client ID)." };
    }
    var nowSec = Math.floor(Date.now() / 1000);
    if (data.exp && parseInt(data.exp, 10) < nowSec - 60) {
      return { valid: false, message: "Mã xác thực Google đã hết hạn. Vui lòng bấm Đăng nhập lại!" };
    }
    return {
      valid: true,
      email: String(data.email).trim().toLowerCase(),
      name: String(data.name || ""),
      picture: String(data.picture || ""),
      sub: String(data.sub || "")
    };
  } catch (err) {
    return { valid: false, message: "Không thể xác minh tài khoản với máy chủ Google: " + err.toString() };
  }
}

function issueSessionForGoogleIdToken(idToken) {
  var check = verifyGoogleIdToken(idToken);
  if (!check.valid) return check;
  var nowSec = Math.floor(Date.now() / 1000);
  var isTeacher = isTeacherEmail(check.email);
  var ttl = isTeacher ? SESSION_TTL_TEACHER_SEC : SESSION_TTL_STUDENT_SEC;
  var exp = nowSec + ttl;
  var sessionToken = signSessionPayload({
    email: check.email,
    name: check.name,
    iat: nowSec,
    exp: exp,
    v: 2
  });
  return {
    valid: true,
    email: check.email,
    name: check.name,
    picture: check.picture,
    sub: check.sub,
    isTeacher: isTeacher,
    sessionToken: sessionToken,
    exp: exp
  };
}

function resolveAuthenticatedUser(sessionToken, idToken) {
  if (sessionToken) {
    var st = verifySessionToken(sessionToken);
    if (st.valid) return st;
  }
  if (idToken) {
    var gt = verifyGoogleIdToken(idToken);
    if (gt.valid) {
      return {
        valid: true,
        email: gt.email,
        name: gt.name,
        isTeacher: isTeacherEmail(gt.email)
      };
    }
  }
  return {
    valid: false,
    authError: true,
    message: "Phiên đăng nhập chưa được xác thực hoặc đã hết hạn. Vui lòng bấm Đăng nhập lại bằng Google!"
  };
}

// =========================================================================
// ĐỌC DANH SÁCH HỌC SINH AN TOÀN TỪ CÁC TRANG LỚP TRÊN GOOGLE SHEETS
// (KHÔNG CÔNG KHAI HỌ TÊN HỌC SINH TRONG MÃ NGUỒN TĨNH)
// =========================================================================

function readStudentsFromClassSheets(forceRefresh) {
  var cacheKey = "STUDENTS_LIST_CACHE_V2";
  var cache = CacheService.getScriptCache();
  if (!forceRefresh) {
    try {
      var cachedStr = cache.get(cacheKey);
      if (cachedStr) {
        return JSON.parse(cachedStr);
      }
    } catch (ce) {}
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  var classes = [];
  var students = [];

  for (var s = 0; s < sheets.length; s++) {
    var sh = sheets[s];
    if (!isClassSummarySheet(sh)) continue;

    var rawSheetName = sh.getName().trim();
    var normalizedClassFromSheet = rawSheetName.replace(/^Lớp\s+/i, "").trim();
    var lastRow = sh.getLastRow();
    if (lastRow < 2) continue;

    var rows = sh.getRange(2, 1, lastRow - 1, 3).getValues();
    var classAdded = false;

    for (var r = 0; r < rows.length; r++) {
      var sttRaw = String(rows[r][0] === undefined || rows[r][0] === null ? "" : rows[r][0]).trim();
      var lopRaw = String(rows[r][1] === undefined || rows[r][1] === null ? "" : rows[r][1]).trim();
      var nameRaw = String(rows[r][2] === undefined || rows[r][2] === null ? "" : rows[r][2]).trim();

      if (!sttRaw || !nameRaw) continue;
      var sttNum = parseInt(sttRaw, 10);
      if (isNaN(sttNum) || sttNum <= 0) continue;

      var lop = (lopRaw || normalizedClassFromSheet).replace(/^Lớp\s+/i, "").trim();
      if (!lop) continue;

      if (!classAdded && classes.indexOf(lop) === -1) {
        classes.push(lop);
        classAdded = true;
      }

      var sttPad = sttNum < 10 ? ("0" + sttNum) : String(sttNum);
      students.push({
        stt: sttNum,
        maHS: lop + "." + sttPad,
        lop: lop,
        name: nameRaw
      });
    }
  }

  var result = {
    classes: classes,
    students: students,
    count: students.length,
    updatedAt: Utilities.formatDate(new Date(), "GMT+7", "dd/MM/yyyy HH:mm")
  };

  try {
    var serialized = JSON.stringify(result);
    if (serialized.length < 95000) {
      cache.put(cacheKey, serialized, 600); // Lưu đệm 10 phút trên máy chủ
    }
  } catch (ce2) {}

  return result;
}

// =========================================================================
// HỆ THỐNG SAO LƯU DỮ LIỆU (TỰ ĐỘNG ĐỊNH KỲ & SAO LƯU TỨC THÌ 1 NÚT BẤM)
// =========================================================================

function getBackupConfig() {
  var defaultCfg = {
    autoEnabled: true,
    frequency: "weekly", // "weekly" (Chủ nhật) hoặc "daily" (Hằng ngày)
    hour: 23,
    maxKeep: DEFAULT_BACKUP_MAX_KEEP,
    lastBackupAt: "",
    lastBackupName: "",
    lastBackupUrl: "",
    lastBackupBy: ""
  };
  try {
    var raw = PropertiesService.getScriptProperties().getProperty("BACKUP_CONFIG_JSON");
    if (!raw) return defaultCfg;
    var parsed = JSON.parse(raw);
    return {
      autoEnabled: parsed.autoEnabled === undefined ? true : !!parsed.autoEnabled,
      frequency: (parsed.frequency === "daily" || parsed.frequency === "weekly") ? parsed.frequency : "weekly",
      hour: (parsed.hour !== undefined && !isNaN(parseInt(parsed.hour, 10))) ? Math.max(0, Math.min(23, parseInt(parsed.hour, 10))) : 23,
      maxKeep: (parsed.maxKeep !== undefined && !isNaN(parseInt(parsed.maxKeep, 10))) ? Math.max(3, Math.min(50, parseInt(parsed.maxKeep, 10))) : DEFAULT_BACKUP_MAX_KEEP,
      lastBackupAt: parsed.lastBackupAt || "",
      lastBackupName: parsed.lastBackupName || "",
      lastBackupUrl: parsed.lastBackupUrl || "",
      lastBackupBy: parsed.lastBackupBy || ""
    };
  } catch (e) {
    return defaultCfg;
  }
}

function saveBackupConfig(cfg) {
  var cur = getBackupConfig();
  var toSave = {
    autoEnabled: (cfg.autoEnabled === undefined) ? cur.autoEnabled : !!cfg.autoEnabled,
    frequency: (cfg.frequency === "daily" || cfg.frequency === "weekly") ? cfg.frequency : cur.frequency,
    hour: (cfg.hour !== undefined && !isNaN(parseInt(cfg.hour, 10))) ? Math.max(0, Math.min(23, parseInt(cfg.hour, 10))) : cur.hour,
    maxKeep: (cfg.maxKeep !== undefined && !isNaN(parseInt(cfg.maxKeep, 10))) ? Math.max(3, Math.min(50, parseInt(cfg.maxKeep, 10))) : cur.maxKeep,
    lastBackupAt: cfg.lastBackupAt !== undefined ? cfg.lastBackupAt : cur.lastBackupAt,
    lastBackupName: cfg.lastBackupName !== undefined ? cfg.lastBackupName : cur.lastBackupName,
    lastBackupUrl: cfg.lastBackupUrl !== undefined ? cfg.lastBackupUrl : cur.lastBackupUrl,
    lastBackupBy: cfg.lastBackupBy !== undefined ? cfg.lastBackupBy : cur.lastBackupBy
  };
  PropertiesService.getScriptProperties().setProperty("BACKUP_CONFIG_JSON", JSON.stringify(toSave));
  return toSave;
}

function getOrCreateBackupFolder() {
  var folders = DriveApp.getFoldersByName(DRIVE_FOLDER_BACKUP);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(DRIVE_FOLDER_BACKUP);
}

function listRecentBackupFiles(limit) {
  var maxItems = limit || 10;
  try {
    var folder = getOrCreateBackupFolder();
    var files = folder.getFiles();
    var arr = [];
    while (files.hasNext()) {
      var f = files.next();
      if (f.isTrashed()) continue;
      arr.push({
        id: f.getId(),
        name: f.getName(),
        url: f.getUrl(),
        createdAtMs: f.getDateCreated().getTime(),
        createdAt: Utilities.formatDate(f.getDateCreated(), "GMT+7", "dd/MM/yyyy HH:mm")
      });
    }
    arr.sort(function(a, b) { return b.createdAtMs - a.createdAtMs; });
    return {
      folderUrl: folder.getUrl(),
      total: arr.length,
      files: arr.slice(0, maxItems)
    };
  } catch (e) {
    return { folderUrl: "", total: 0, files: [], error: e.toString() };
  }
}

function performSpreadsheetBackup(triggerBy) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var folder = getOrCreateBackupFolder();
  var cfg = getBackupConfig();
  var now = new Date();
  var stamp = Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd_HH'h'mm");
  var displayTime = Utilities.formatDate(now, "GMT+7", "dd/MM/yyyy HH:mm");
  var backupName = "BACKUP_SoDiem_" + stamp;

  var sourceFile = DriveApp.getFileById(ss.getId());
  var copyFile = sourceFile.makeCopy(backupName, folder);
  var copyUrl = copyFile.getUrl();

  // Tự động dọn bản sao lưu cũ vượt quá giới hạn maxKeep (chuyển vào Thùng rác, không xóa vĩnh viễn)
  var allFiles = [];
  var iter = folder.getFiles();
  while (iter.hasNext()) {
    var f = iter.next();
    if (!f.isTrashed()) {
      allFiles.push({ file: f, ts: f.getDateCreated().getTime() });
    }
  }
  allFiles.sort(function(a, b) { return b.ts - a.ts; });

  var prunedCount = 0;
  var keepLimit = cfg.maxKeep || DEFAULT_BACKUP_MAX_KEEP;
  for (var i = keepLimit; i < allFiles.length; i++) {
    try {
      allFiles[i].file.setTrashed(true);
      prunedCount++;
    } catch (pe) {}
  }

  var updatedCfg = saveBackupConfig({
    lastBackupAt: displayTime,
    lastBackupName: backupName,
    lastBackupUrl: copyUrl,
    lastBackupBy: triggerBy || getPrimaryTeacherEmail()
  });

  var recent = listRecentBackupFiles(8);
  return {
    status: "success",
    backup: {
      name: backupName,
      url: copyUrl,
      createdAt: displayTime
    },
    totalBackups: recent.total,
    prunedCount: prunedCount,
    folderUrl: recent.folderUrl,
    config: updatedCfg,
    recentBackups: recent.files,
    message: "Đã sao lưu nguyên vẹn toàn bộ Sổ Điểm thành công (" + backupName + ")!"
  };
}

function runScheduledSpreadsheetBackup() {
  var cfg = getBackupConfig();
  if (!cfg.autoEnabled) return;
  performSpreadsheetBackup("Tự động định kỳ (" + (cfg.frequency === "daily" ? "Hằng ngày" : "Hằng tuần") + ")");
}

function setupBackupTrigger(enabled, frequency, hour) {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === "runScheduledSpreadsheetBackup") {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  if (!enabled) return;

  var targetHour = Math.max(0, Math.min(23, parseInt(hour, 10) || 23));
  if (frequency === "daily") {
    ScriptApp.newTrigger("runScheduledSpreadsheetBackup")
      .timeBased()
      .everyDays(1)
      .atHour(targetHour)
      .create();
  } else {
    ScriptApp.newTrigger("runScheduledSpreadsheetBackup")
      .timeBased()
      .onWeekDay(ScriptApp.WeekDay.SUNDAY)
      .atHour(targetHour)
      .create();
  }
}

/**
 * HÀM KHỞI TẠO 1 LẦN TRONG APPS SCRIPT:
 * Giáo viên bấm "Chạy (Run)" hàm này 1 lần để cấp quyền hẹn giờ sao lưu tự động hằng tuần.
 */
function khoiTaoSaoLuuTuDong() {
  var cfg = getBackupConfig();
  saveBackupConfig(cfg);
  setupBackupTrigger(cfg.autoEnabled, cfg.frequency, cfg.hour);
  getOrCreateBackupFolder();
  Logger.log("Đã khởi tạo hệ thống sao lưu tự động thành công!");
}

// =========================================================================
// TRỢ GIÚP ĐỌC TÀI KHOẢN LIÊN KẾT & XỬ LÝ CHUNG CHO CẢ GET / POST
// =========================================================================

function getAllBoundAccounts() {
  var accSheet = getOrCreateAccountsSheet();
  var lastRow = accSheet.getLastRow();
  var accounts = [];
  if (lastRow >= 2) {
    var data = accSheet.getRange(2, 1, lastRow - 1, 6).getValues();
    for (var i = 0; i < data.length; i++) {
      var row = data[i];
      if (row[4]) {
        accounts.push({
          timestamp: row[0],
          lop: String(row[1]).trim(),
          stt: String(row[2]).trim(),
          name: String(row[3]).trim(),
          email: String(row[4]).trim().toLowerCase(),
          note: String(row[5] || "").trim()
        });
      }
    }
  }
  return accounts;
}

function findBoundStudentByEmail(email) {
  var clean = String(email || "").trim().toLowerCase();
  if (!clean) return null;
  var accounts = getAllBoundAccounts();
  for (var i = 0; i < accounts.length; i++) {
    if (accounts[i].email === clean) return accounts[i];
  }
  return null;
}

/**
 * TỐI THIỂU HÓA DỮ LIỆU CÁ NHÂN HỌC SINH (DATA MINIMIZATION):
 * - Giáo viên: nhận đủ danh sách các lớp phụ trách.
 * - Học sinh đã liên kết danh tính: CHỈ nhận duy nhất danh sách các bạn cùng 01 lớp của mình (tuyệt đối không gửi tên của các lớp khác).
 * - Học sinh chưa liên kết lần đầu: nhận danh sách tối thiểu để chọn tên 01 lần duy nhất, sau khi liên kết trình duyệt tự thu hẹp về đúng 01 lớp.
 */
function filterRosterForUser(roster, isTeacher, boundStudent) {
  if (isTeacher || !boundStudent || !boundStudent.lop) {
    return roster;
  }
  var myClass = String(boundStudent.lop).trim();
  var filteredStudents = [];
  for (var i = 0; i < roster.students.length; i++) {
    if (String(roster.students[i].lop).trim() === myClass) {
      filteredStudents.push(roster.students[i]);
    }
  }
  return {
    classes: myClass ? [myClass] : [],
    students: filteredStudents,
    count: filteredStudents.length,
    scopedClass: myClass,
    updatedAt: roster.updatedAt
  };
}

function handleAuthenticatedReadAction(action, params, auth) {
  var verifiedEmail = auth.email;
  var isTeacher = !!auth.isTeacher;

  // 1. Cấu hình thông báo Gmail (CHỈ GIÁO VIÊN)
  if (action === "get_notify_config") {
    if (!isTeacher) {
      return jsonResponse({
        status: "error",
        message: "Từ chối truy cập! Chỉ tài khoản Giáo viên mới có quyền xem cấu hình thông báo."
      });
    }
    var remainingQuota = -1;
    try { remainingQuota = MailApp.getRemainingDailyQuota(); } catch (qe) {}
    return jsonResponse({
      status: "success",
      notify: getNotifyConfig(),
      remainingQuota: remainingQuota
    });
  }

  // 2. Quét cột điểm hiển thị cho học sinh (CHỈ GIÁO VIÊN)
  if (action === "get_score_columns") {
    if (!isTeacher) {
      return jsonResponse({
        status: "error",
        message: "Từ chối truy cập! Chỉ tài khoản Giáo viên mới có quyền quản lý cột điểm."
      });
    }
    var scanned = scanAllScoreColumns();
    return jsonResponse({
      status: "success",
      columns: scanned.columns,
      hiddenColumns: scanned.hiddenColumns,
      updatedAt: scanned.updatedAt
    });
  }

  // 3. Xem trạng thái & danh sách bản sao lưu gần đây (CHỈ GIÁO VIÊN)
  if (action === "get_backup_status") {
    if (!isTeacher) {
      return jsonResponse({
        status: "error",
        message: "Từ chối truy cập! Chỉ tài khoản Giáo viên mới có quyền quản lý sao lưu dữ liệu."
      });
    }
    var recent = listRecentBackupFiles(8);
    return jsonResponse({
      status: "success",
      config: getBackupConfig(),
      folderUrl: recent.folderUrl,
      totalBackups: recent.total,
      recentBackups: recent.files
    });
  }

  // 4. Nạp danh sách học sinh an toàn từ Google Sheets (CHỈ NGƯỜI DÙNG ĐÃ ĐĂNG NHẬP — THU HẸP THEO ĐÚNG LỚP HỌC SINH)
  if (action === "get_students_list") {
    var forceRefresh = isTeacher && (params.refresh === true || params.refresh === "1" || params.refresh === "true");
    var fullRoster = readStudentsFromClassSheets(forceRefresh);
    var myBoundForRoster = isTeacher ? null : findBoundStudentByEmail(verifiedEmail);
    var scopedRoster = filterRosterForUser(fullRoster, isTeacher, myBoundForRoster);
    return jsonResponse({
      status: "success",
      classes: scopedRoster.classes,
      students: scopedRoster.students,
      count: scopedRoster.count,
      scopedClass: scopedRoster.scopedClass || "",
      updatedAt: scopedRoster.updatedAt
    });
  }

  // 5. Kiểm tra trạng thái liên kết của chính tài khoản đã xác thực
  if (action === "check_email") {
    var found = findBoundStudentByEmail(verifiedEmail);
    return jsonResponse({
      status: "success",
      bound: !!found,
      isTeacher: isTeacher,
      student: found || null
    });
  }

  // 6. Tra cứu điểm cá nhân (HỌC SINH CHỈ ĐƯỢC XEM ĐIỂM CỦA CHÍNH MÌNH THEO EMAIL ĐÃ XÁC THỰC)
  if (action === "get_my_scores") {
    if (!isTeacher) {
      var lockStateGet = getLockConfig();
      if (lockStateGet.fullLock) {
        return jsonResponse({
          status: "error",
          locked: true,
          fullLock: true,
          message: lockStateGet.fullLockMessage || DEFAULT_FULL_LOCK_MESSAGE
        });
      }
    }

    var queryEmail = verifiedEmail;
    var queryLop = String(params.lop || "").trim();
    var queryStt = String(params.stt || "").trim();

    // BẢO MẬT NGHIÊM NGẶT: Học sinh luôn bị ép tra cứu đúng Lớp & STT đã liên kết với Email xác thực
    if (!isTeacher) {
      var myBound = findBoundStudentByEmail(verifiedEmail);
      if (!myBound) {
        return jsonResponse({
          status: "error",
          message: "Tài khoản của bạn chưa được liên kết với danh tính học sinh."
        });
      }
      queryLop = myBound.lop;
      queryStt = myBound.stt;
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var myScores = [];
    var studentFoundName = "";
    var studentFoundNote = "";

    var classSheet = ss.getSheetByName(queryLop) || ss.getSheetByName("Lớp " + queryLop);

    if (classSheet && classSheet.getLastRow() >= 2 && classSheet.getLastColumn() >= 4) {
      var numRows = classSheet.getLastRow();
      var numCols = classSheet.getLastColumn();
      var allValues = classSheet.getRange(1, 1, numRows, numCols).getValues();
      var headers = allValues[0];

      var emailColIdx = -1;
      for (var hc = 0; hc < headers.length; hc++) {
        var hLower = String(headers[hc] || "").trim().toLowerCase();
        if (hLower === "email" || hLower === "email mới" || hLower.indexOf("email") !== -1) {
          emailColIdx = hc;
          break;
        }
      }

      var targetRowIndex = -1;
      for (var r = 1; r < allValues.length; r++) {
        var rowStt = String(allValues[r][0]).trim();
        var rowEmail = (emailColIdx !== -1 && allValues[r][emailColIdx]) ? String(allValues[r][emailColIdx]).trim().toLowerCase() : "";

        if (queryStt && rowStt === queryStt) {
          targetRowIndex = r;
          break;
        } else if (!isTeacher && queryEmail && rowEmail === queryEmail) {
          targetRowIndex = r;
          break;
        }
      }

      if (targetRowIndex !== -1) {
        var targetRow = allValues[targetRowIndex];
        studentFoundName = String(targetRow[2] || "").trim();
        var hiddenColsCfg = getHiddenColumnsConfig();
        var hiddenColsSet = hiddenColsCfg.hiddenColumns;

        for (var c = 3; c < numCols; c++) {
          var colTitle = String(headers[c] || "").trim();
          var colVal = targetRow[c];
          var lowerTitle = colTitle.toLowerCase();
          if (!colTitle || lowerTitle.indexOf("email") !== -1 || lowerTitle.indexOf("tài khoản") !== -1 || lowerTitle.indexOf("tai khoan") !== -1) {
            continue;
          }

          var isHiddenInSheet = false;
          try { isHiddenInSheet = classSheet.isColumnHiddenByUser(c + 1); } catch (he) {}
          var isHiddenByMarker = isColumnMarkedHiddenByName(colTitle);
          var isHiddenByPanel = hiddenColsSet.indexOf(lowerTitle) !== -1;
          var isHiddenFromStudent = isHiddenInSheet || isHiddenByMarker || isHiddenByPanel;

          if (lowerTitle.indexOf("ghi chú") !== -1 || lowerTitle.indexOf("nhận xét") !== -1 || lowerTitle.indexOf("lời dặn") !== -1 || lowerTitle.indexOf("dặn dò") !== -1) {
            if (!isTeacher && (isHiddenInSheet || isHiddenByMarker)) {
              continue;
            }
            if (colVal !== undefined && colVal !== null && String(colVal).trim() !== "") {
              studentFoundNote += (studentFoundNote ? " | " : "") + String(colVal).trim();
            }
            continue;
          }

          if (!isTeacher && isHiddenFromStudent) {
            continue;
          }

          if (colVal !== undefined && colVal !== null && String(colVal).trim() !== "") {
            var displayScore = colVal;
            if (typeof colVal === "number") {
              displayScore = String(colVal).replace(/\./g, ",");
            }

            var hiddenReasons = [];
            if (isHiddenByPanel) hiddenReasons.push("Đang tắt trên Bảng điều khiển");
            if (isHiddenInSheet) hiddenReasons.push("Đang ẩn cột trên Trang tính");
            if (isHiddenByMarker) hiddenReasons.push("Có ký hiệu nháp/ẩn ở tiêu đề");

            myScores.push({
              time: "Đã tổng hợp",
              lop: queryLop,
              stt: String(targetRow[0]).trim(),
              name: studentFoundName,
              scoreType: colTitle,
              category: colTitle,
              score: displayScore,
              note: "",
              hiddenFromStudent: isHiddenFromStudent,
              hiddenReason: hiddenReasons.join(" • ")
            });
          }
        }

        if (studentFoundNote && myScores.length > 0) {
          myScores[0].note = studentFoundNote;
        }
      }
    } else {
      var scoreSheet = ss.getSheetByName(SHEET_NAME_SCORES);
      if (scoreSheet && scoreSheet.getLastRow() >= 2) {
        var numScoreRows = scoreSheet.getLastRow() - 1;
        var scoreData = scoreSheet.getRange(2, 1, numScoreRows, 9).getValues();
        for (var sIdx = 0; sIdx < scoreData.length; sIdx++) {
          var sRow = scoreData[sIdx];
          var rLop = String(sRow[1]).trim();
          var rStt = String(sRow[2]).trim();
          var rEmail = String(sRow[8] || "").trim().toLowerCase();
          var isMatch = (queryLop && queryStt && rLop === queryLop && rStt === queryStt) || (!isTeacher && queryEmail && rEmail === queryEmail);
          if (isMatch) {
            myScores.push({
              time: sRow[0] instanceof Date ? Utilities.formatDate(sRow[0], "GMT+7", "dd/MM/yyyy HH:mm") : String(sRow[0]),
              lop: rLop,
              stt: rStt,
              name: String(sRow[3]).trim(),
              scoreType: String(sRow[4]).trim(),
              category: String(sRow[5]).trim(),
              score: sRow[6],
              note: String(sRow[7] || "").trim()
            });
          }
        }
      }
    }

    return jsonResponse({
      status: "success",
      count: myScores.length,
      studentName: studentFoundName,
      teacherNote: studentFoundNote,
      scores: myScores
    });
  }

  // 7. Lấy danh sách phản hồi (Giáo viên xem tất cả; Học sinh chỉ xem của chính mình)
  if (action === "get_feedbacks") {
    if (!isTeacher) {
      var lockStateFb = getLockConfig();
      if (lockStateFb.fullLock) {
        return jsonResponse({
          status: "error",
          locked: true,
          fullLock: true,
          message: lockStateFb.fullLockMessage || DEFAULT_FULL_LOCK_MESSAGE
        });
      }
    }

    var myBoundFb = isTeacher ? null : findBoundStudentByEmail(verifiedEmail);
    var fbSheet = getOrCreateFeedbackSheet();
    var lastRow = fbSheet.getLastRow();
    var feedbacks = [];

    if (lastRow >= 2) {
      var fbData = fbSheet.getRange(2, 1, lastRow - 1, 8).getValues();
      for (var f = 0; f < fbData.length; f++) {
        var fbRow = fbData[f];
        var fLop = String(fbRow[1]).trim();
        var fStt = String(fbRow[2]).trim();
        var fEmail = String(fbRow[4] || "").trim().toLowerCase();

        var canView = isTeacher ||
                      (fEmail === verifiedEmail) ||
                      (myBoundFb && fLop === myBoundFb.lop && fStt === myBoundFb.stt);

        if (canView) {
          feedbacks.push({
            time: fbRow[0] instanceof Date ? Utilities.formatDate(fbRow[0], "GMT+7", "dd/MM/yyyy HH:mm") : String(fbRow[0]),
            lop: fLop,
            stt: fStt,
            name: String(fbRow[3]).trim(),
            email: fEmail,
            content: String(fbRow[5] || "").trim(),
            status: String(fbRow[6] || "Chờ xử lý").trim(),
            teacherReply: String(fbRow[7] || "").trim()
          });
        }
      }
    }

    return jsonResponse({
      status: "success",
      count: feedbacks.length,
      feedbacks: feedbacks
    });
  }

  return null;
}

/**
 * XỬ LÝ YÊU CẦU GET (CHỈ CÔNG KHAI TRẠNG THÁI KHÓA; MỌI DỮ LIỆU CÁ NHÂN ĐỀU ĐÒI HỎI MÃ PHIÊN XÁC THỰC)
 */
function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = String(params.action || "").trim();

    // Công khai duy nhất: Trạng thái khóa hệ thống (không chứa dữ liệu cá nhân)
    if (action === "get_lock_status") {
      return jsonResponse({
        status: "success",
        locks: getLockConfig()
      });
    }

    // Yêu cầu không có action: không làm lộ danh sách tài khoản học sinh
    if (!action) {
      return jsonResponse({
        status: "success",
        service: "SoDiemAPI",
        version: "2.2",
        mode: "multi-teacher-ready",
        security: "google-id-token+hmac-session+class-scoped-pii"
      });
    }

    // Mọi tác vụ đọc khác qua GET đều yêu cầu mã phiên hợp lệ
    var auth = resolveAuthenticatedUser(params.token || params.sessionToken || "", params.id_token || "");
    if (!auth.valid) {
      return jsonResponse({
        status: "error",
        authError: true,
        message: auth.message
      });
    }

    var res = handleAuthenticatedReadAction(action, params, auth);
    if (res) return res;

    return jsonResponse({
      status: "error",
      message: "Tác vụ GET không được hỗ trợ."
    });
  } catch (err) {
    return jsonResponse({
      status: "error",
      message: err.toString()
    });
  }
}

/**
 * XỬ LÝ DỮ LIỆU GỬI TỪ WEB APP (POST — TOÀN BỘ XÁC THỰC QUA JSON BODY, KHÔNG ĐỂ LỘ TOKEN TRÊN URL)
 */
function doPost(e) {
  var payload = {};
  try {
    payload = JSON.parse((e && e.postData && e.postData.contents) ? e.postData.contents : "{}");
  } catch (parseErr) {
    return jsonResponse({ status: "error", message: "Dữ liệu gửi lên không đúng định dạng JSON." });
  }

  var action = String(payload.action || "").trim();

  // 0. ĐĂNG NHẬP XÁC THỰC BẰNG GOOGLE ID_TOKEN (KHÔNG CẦN KHÓA GHI BẢNG TÍNH)
  if (action === "auth_login") {
    try {
      var issued = issueSessionForGoogleIdToken(payload.id_token || payload.credential || "");
      if (!issued.valid) {
        return jsonResponse({
          status: "error",
          authError: true,
          message: issued.message || "Xác thực tài khoản Google thất bại."
        });
      }
      var boundStudent = issued.isTeacher ? null : findBoundStudentByEmail(issued.email);
      var fullRosterLogin = readStudentsFromClassSheets(false);
      var roster = filterRosterForUser(fullRosterLogin, issued.isTeacher, boundStudent);
      return jsonResponse({
        status: "success",
        sessionToken: issued.sessionToken,
        exp: issued.exp,
        primaryTeacherEmail: getPrimaryTeacherEmail(),
        user: {
          email: issued.email,
          name: issued.name,
          picture: issued.picture,
          sub: issued.sub,
          isTeacher: issued.isTeacher
        },
        bound: !!boundStudent,
        student: boundStudent,
        classes: roster.classes,
        students: roster.students,
        scopedClass: roster.scopedClass || "",
        locks: getLockConfig()
      });
    } catch (authErr) {
      return jsonResponse({ status: "error", authError: true, message: authErr.toString() });
    }
  }

  // Kiểm tra xác thực phiên cho TẤT CẢ các tác vụ đọc & ghi còn lại
  var auth = resolveAuthenticatedUser(payload.sessionToken || payload.token || "", payload.id_token || "");
  if (!auth.valid) {
    return jsonResponse({
      status: "error",
      authError: true,
      message: auth.message
    });
  }

  // Cho phép thực hiện các tác vụ ĐỌC an toàn qua POST (giữ sessionToken kín trong thân JSON)
  var readOnlyActions = [
    "get_notify_config",
    "get_score_columns",
    "get_backup_status",
    "get_students_list",
    "check_email",
    "get_my_scores",
    "get_feedbacks"
  ];
  if (readOnlyActions.indexOf(action) !== -1) {
    try {
      return handleAuthenticatedReadAction(action, payload, auth);
    } catch (readErr) {
      return jsonResponse({ status: "error", message: readErr.toString() });
    }
  }

  // Các tác vụ GHI dữ liệu cần khóa đồng bộ LockService
  var lock = LockService.getScriptLock();
  lock.tryLock(10000);

  try {
    var verifiedEmail = auth.email;
    var isTeacher = !!auth.isTeacher;
    var timestamp = new Date().toLocaleString("vi-VN");

    // A. GIÁO VIÊN CẬP NHẬT TRẠNG THÁI KHÓA NHẬP ĐIỂM
    if (action === "update_lock_status") {
      if (!isTeacher) {
        return jsonResponse({
          status: "error",
          message: "Từ chối truy cập! Chỉ tài khoản Giáo viên mới có quyền khóa/mở khóa nhập điểm."
        });
      }
      var savedCfg = saveLockConfig({
        fullLock: (payload.fullLock === undefined) ? undefined : !!payload.fullLock,
        fullLockMessage: payload.fullLockMessage || undefined,
        tuan: !!payload.tuan,
        kiemtra: !!payload.kiemtra,
        nhom: !!payload.nhom,
        kiemtracheo: (payload.kiemtracheo === undefined) ? undefined : !!payload.kiemtracheo,
        message: payload.message || DEFAULT_LOCK_MESSAGE,
        updatedAt: timestamp,
        updatedBy: verifiedEmail
      });
      return jsonResponse({
        status: "success",
        locks: savedCfg,
        message: "Đã đồng bộ trạng thái khóa nhập điểm tới toàn bộ học sinh!"
      });
    }

    // B. GIÁO VIÊN CẬP NHẬT DANH SÁCH CỘT ĐIỂM ẨN/HIỆN ĐỐI VỚI HỌC SINH
    if (action === "update_hidden_columns") {
      if (!isTeacher) {
        return jsonResponse({
          status: "error",
          message: "Từ chối truy cập! Chỉ tài khoản Giáo viên mới có quyền ẩn/hiện cột điểm."
        });
      }
      var savedHidden = saveHiddenColumnsConfig(payload.hiddenColumns || [], verifiedEmail, timestamp);
      return jsonResponse({
        status: "success",
        hiddenColumns: savedHidden.hiddenColumns,
        updatedAt: savedHidden.updatedAt,
        message: "Đã đồng bộ cấu hình ẩn/hiện cột điểm đối với học sinh!"
      });
    }

    // C. GIÁO VIÊN SAO LƯU TỨC THÌ 1 NÚT BẤM (BACKUP NOW)
    if (action === "create_backup_now") {
      if (!isTeacher) {
        return jsonResponse({
          status: "error",
          message: "Từ chối truy cập! Chỉ tài khoản Giáo viên mới có quyền sao lưu dữ liệu."
        });
      }
      return jsonResponse(performSpreadsheetBackup(verifiedEmail));
    }

    // D. GIÁO VIÊN CẬP NHẬT CẤU HÌNH SAO LƯU TỰ ĐỘNG ĐỊNH KỲ
    if (action === "update_backup_config") {
      if (!isTeacher) {
        return jsonResponse({
          status: "error",
          message: "Từ chối truy cập! Chỉ tài khoản Giáo viên mới có quyền cài đặt sao lưu tự động."
        });
      }
      var savedBackupCfg = saveBackupConfig({
        autoEnabled: !!payload.autoEnabled,
        frequency: payload.frequency === "daily" ? "daily" : "weekly",
        hour: payload.hour,
        maxKeep: payload.maxKeep
      });
      var bkTriggerNote = "";
      try {
        setupBackupTrigger(savedBackupCfg.autoEnabled, savedBackupCfg.frequency, savedBackupCfg.hour);
      } catch (bkErr) {
        bkTriggerNote = " (Lưu ý: chạy hàm khoiTaoSaoLuuTuDong 1 lần trong Apps Script để cấp quyền hẹn giờ tự động)";
      }
      return jsonResponse({
        status: "success",
        config: savedBackupCfg,
        message: "Đã lưu cấu hình sao lưu tự động!" + bkTriggerNote
      });
    }

    // E. KIỂM TRA CHÉO ĐIỂM CỘNG (LƯU TRANG RIÊNG 'KiemTraCheo', ẨN ĐIỂM BẠN VỚI HỌC SINH)
    if (action === "submit_cross_check") {
      if (!isTeacher) {
        var ccLockCfg = getLockConfig();
        if (ccLockCfg.fullLock || ccLockCfg.kiemtracheo) {
          return jsonResponse({
            status: "error",
            locked: true,
            fullLock: !!ccLockCfg.fullLock,
            message: ccLockCfg.fullLock
              ? (ccLockCfg.fullLockMessage || DEFAULT_FULL_LOCK_MESSAGE)
              : ("Mục Kiểm tra chéo hiện đang khóa đối với Học sinh! " + (ccLockCfg.message || DEFAULT_LOCK_MESSAGE))
          });
        }
      }

      var targetLop = String(payload.targetLop || "").trim();
      var targetStt = String(payload.targetStt || "").trim();
      var targetName = String(payload.targetName || "").trim();
      var reviewerLop = String(payload.reviewerLop || "").trim();
      var reviewerStt = String(payload.reviewerStt || "").trim();
      var reviewerName = String(payload.reviewerName || (isTeacher ? "Giáo viên" : "")).trim();

      // Ép thông tin người kiểm tra đúng với danh tính đã liên kết của học sinh
      if (!isTeacher) {
        var ccBound = findBoundStudentByEmail(verifiedEmail);
        if (!ccBound) {
          return jsonResponse({ status: "error", message: "Học sinh cần liên kết danh tính trước khi kiểm tra chéo!" });
        }
        reviewerLop = ccBound.lop;
        reviewerStt = ccBound.stt;
        reviewerName = ccBound.name;
      }

      var scopeType = String(payload.scopeType || "Tổng hợp đợt").trim();
      var periodLabel = String(payload.period || "").trim();
      var evidenceStatus = String(payload.evidenceStatus || "Minh chứng đầy đủ, rõ ràng").trim();
      var ccNote = String(payload.note || "").trim();

      if (!targetLop || !targetStt || !targetName || !periodLabel) {
        return jsonResponse({
          status: "error",
          message: "Thiếu thông tin bắt buộc (Đợt/Tuần hoặc Học sinh được kiểm tra)!"
        });
      }

      if (!isTeacher) {
        if (reviewerLop && reviewerLop !== targetLop) {
          return jsonResponse({
            status: "error",
            message: "Học sinh chỉ được kiểm tra chéo bạn trong cùng lớp của mình!"
          });
        }
        if (reviewerStt && reviewerStt === targetStt) {
          return jsonResponse({
            status: "error",
            message: "Không thể tự kiểm tra chéo cho chính bản thân!"
          });
        }
      }

      var actualNum = parseNumericScore(payload.actualScore);
      if (isNaN(actualNum)) {
        return jsonResponse({ status: "error", message: "Điểm thực tế không hợp lệ!" });
      }
      actualNum = Math.round(actualNum * 100) / 100;

      var ssCC = SpreadsheetApp.getActiveSpreadsheet();
      var sysLookup = lookupSystemBonusScore(ssCC, targetLop, targetStt, scopeType, periodLabel);
      var sysScoreCell = sysLookup.found ? sysLookup.score : "Chưa có";
      var diffCell = sysLookup.found ? (Math.round((actualNum - sysLookup.score) * 100) / 100) : "";

      var evidenceLink = "Không đính kèm ảnh";
      if (payload.evidenceImageBase64 && String(payload.evidenceImageBase64).length > 30) {
        evidenceLink = saveEvidenceImageToDrive(
          payload.evidenceImageBase64,
          targetLop,
          periodLabel,
          targetStt,
          targetName
        );
      }

      var reviewerDisplay = reviewerName ? (reviewerName + " (" + verifiedEmail + ")") : verifiedEmail;
      var ccSheet = getOrCreateCrossCheckSheet();
      ccSheet.appendRow([
        timestamp,
        scopeType,
        periodLabel,
        targetLop,
        targetStt,
        targetName,
        sysScoreCell,
        actualNum,
        diffCell,
        evidenceStatus,
        evidenceLink,
        ccNote,
        reviewerStt || (isTeacher ? "GV" : ""),
        reviewerDisplay,
        "Chờ duyệt"
      ]);

      var ccNewRow = ccSheet.getLastRow();
      var rowRange = ccSheet.getRange(ccNewRow, 1, 1, 15);
      rowRange.setBackground("#ffffff").setFontFamily("Arial").setFontSize(10).setVerticalAlignment("middle");
      ccSheet.setRowHeight(ccNewRow, 30);

      ccSheet.getRange(ccNewRow, 1).setHorizontalAlignment("center");
      ccSheet.getRange(ccNewRow, 2).setHorizontalAlignment("center");
      ccSheet.getRange(ccNewRow, 4).setHorizontalAlignment("center").setFontWeight("bold");
      ccSheet.getRange(ccNewRow, 5).setHorizontalAlignment("center");
      ccSheet.getRange(ccNewRow, 7).setHorizontalAlignment("center").setFontWeight("bold");
      ccSheet.getRange(ccNewRow, 8).setHorizontalAlignment("center").setFontWeight("bold").setFontColor("#1d4ed8");
      ccSheet.getRange(ccNewRow, 13).setHorizontalAlignment("center");
      ccSheet.getRange(ccNewRow, 15).setHorizontalAlignment("center").setFontWeight("bold").setFontColor("#b45309");

      var diffRange = ccSheet.getRange(ccNewRow, 9);
      diffRange.setHorizontalAlignment("center").setFontWeight("bold");
      if (sysLookup.found) {
        if (diffCell === 0) {
          diffRange.setBackground("#ecfdf5").setFontColor("#047857");
        } else if (diffCell < 0) {
          diffRange.setBackground("#fef2f2").setFontColor("#b91c1c");
        } else {
          diffRange.setBackground("#fffbeb").setFontColor("#b45309");
        }
      }

      if (evidenceLink === "Không đính kèm ảnh") {
        ccSheet.getRange(ccNewRow, 11).setFontColor("#94a3b8").setFontStyle("italic");
      }

      return jsonResponse({
        status: "success",
        message: "Đã ghi nhận kết quả kiểm tra chéo cho học sinh " + targetName + " (" + targetLop + ")!"
      });
    }

    // F. GIÁO VIÊN CẬP NHẬT DANH SÁCH EMAIL QUẢN TRỊ PHỤ
    if (action === "update_teacher_emails") {
      if (!isTeacher) {
        return jsonResponse({
          status: "error",
          message: "Chỉ tài khoản Giáo viên mới có quyền cập nhật danh sách email quản trị!"
        });
      }
      var extraStr = String(payload.extraEmails || "").trim().toLowerCase();
      PropertiesService.getScriptProperties().setProperty("EXTRA_TEACHER_EMAILS", extraStr);
      return jsonResponse({
        status: "success",
        message: "Đã đồng bộ danh sách email Giáo viên quản trị!"
      });
    }

    // G. GIÁO VIÊN CẬP NHẬT CẤU HÌNH THÔNG BÁO GMAIL
    if (action === "update_notify_config") {
      if (!isTeacher) {
        return jsonResponse({
          status: "error",
          message: "Chỉ tài khoản Giáo viên mới có quyền thay đổi cấu hình thông báo!"
        });
      }
      var savedNotify = saveNotifyConfig({
        instantFeedbackEmail: !!payload.instantFeedbackEmail,
        dailyDigestEmail: !!payload.dailyDigestEmail,
        digestHour: payload.digestHour,
        recipientEmail: getPrimaryTeacherEmail(),
        updatedAt: timestamp,
        updatedBy: verifiedEmail
      });

      var triggerNote = "";
      try {
        setupDailyDigestTrigger(savedNotify.dailyDigestEmail, savedNotify.digestHour);
      } catch (tErr) {
        triggerNote = " (Lưu ý: cần chạy hàm khoiTaoThongBaoGmail 1 lần trong Apps Script để cấp quyền hẹn giờ tự động)";
      }

      return jsonResponse({
        status: "success",
        notify: savedNotify,
        message: "Đã lưu cấu hình thông báo Gmail thành công!" + triggerNote
      });
    }

    // H. GIÁO VIÊN GỬI THỬ EMAIL TỔNG HỢP NGAY LẬP TỨC
    if (action === "send_test_digest_email") {
      if (!isTeacher) {
        return jsonResponse({
          status: "error",
          message: "Chỉ tài khoản Giáo viên mới có quyền gửi thử email báo cáo!"
        });
      }
      var testRes = sendDailyScoreDigestEmail(true);
      return jsonResponse({
        status: testRes.sent ? "success" : "error",
        result: testRes,
        message: testRes.sent
          ? "Đã gửi Email tổng hợp thử nghiệm về " + getPrimaryTeacherEmail() + "!"
          : ("Không thể gửi thử: " + (testRes.reason || "Lỗi không xác định"))
      });
    }

    // I. HỌC SINH GỬI PHẢN HỒI / THẮC MẮC
    if (action === "send_feedback") {
      if (!isTeacher) {
        var fbLockCfg = getLockConfig();
        if (fbLockCfg.fullLock) {
          return jsonResponse({
            status: "error",
            locked: true,
            fullLock: true,
            message: fbLockCfg.fullLockMessage || DEFAULT_FULL_LOCK_MESSAGE
          });
        }
      }

      var lop = String(payload.lop || "").trim();
      var stt = String(payload.stt || "").trim();
      var name = String(payload.name || "").trim();
      if (!isTeacher) {
        var fbBound = findBoundStudentByEmail(verifiedEmail);
        if (fbBound) {
          lop = fbBound.lop;
          stt = fbBound.stt;
          name = fbBound.name;
        }
      }
      var content = String(payload.content || "").trim();
      if (!content) {
        return jsonResponse({ status: "error", message: "Nội dung phản hồi không được để trống!" });
      }

      var fbSheet = getOrCreateFeedbackSheet();
      fbSheet.appendRow([timestamp, lop, stt, name, verifiedEmail, content, "Chờ xử lý", ""]);
      var newRow = fbSheet.getLastRow();
      fbSheet.getRange(newRow, 1, 1, 8).setBackground("#ffffff").setFontFamily("Arial").setFontSize(10).setVerticalAlignment("middle");
      fbSheet.getRange(newRow, 1).setHorizontalAlignment("center");
      fbSheet.getRange(newRow, 2).setHorizontalAlignment("center");
      fbSheet.getRange(newRow, 3).setHorizontalAlignment("center");
      fbSheet.getRange(newRow, 7).setHorizontalAlignment("center").setFontWeight("bold").setFontColor("#b45309");
      fbSheet.setRowHeight(newRow, 28);

      sendInstantFeedbackEmailNotification({
        timestamp: timestamp,
        lop: lop,
        stt: stt,
        name: name,
        email: verifiedEmail,
        content: content
      });

      return jsonResponse({
        status: "success",
        message: "Phản hồi của bạn đã được gửi thành công đến Giáo viên!"
      });
    }

    // J. LIÊN KẾT TÀI KHOẢN GOOGLE LẦN ĐẦU (SELF-BINDING — DÙNG EMAIL ĐÃ XÁC THỰC)
    if (action === "bind_account") {
      if (!isTeacher) {
        var bindLockCfg = getLockConfig();
        if (bindLockCfg.fullLock) {
          return jsonResponse({
            status: "error",
            locked: true,
            fullLock: true,
            message: bindLockCfg.fullLockMessage || DEFAULT_FULL_LOCK_MESSAGE
          });
        }
      }

      var accSheet = getOrCreateAccountsSheet();
      var bindLop = String(payload.lop || "").trim();
      var bindStt = String(payload.stt || "").trim();
      var bindName = String(payload.name || "").trim();
      var bindNote = String(payload.note || "Tự liên kết qua Google Sign-In").trim();

      if (!verifiedEmail || !bindLop || !bindStt || !bindName) {
        return jsonResponse({ status: "error", message: "Thiếu thông tin bắt buộc (Email, Lớp, STT, Tên)!" });
      }

      var lastRowAcc = accSheet.getLastRow();
      var isUpdated = false;

      if (lastRowAcc >= 2) {
        var accData = accSheet.getRange(2, 1, lastRowAcc - 1, 6).getValues();
        for (var idx = 0; idx < accData.length; idx++) {
          var rowLop = String(accData[idx][1]).trim();
          var rowStt = String(accData[idx][2]).trim();
          var rowEmail = String(accData[idx][4]).trim().toLowerCase();

          if (rowLop === bindLop && rowStt === bindStt && rowEmail !== verifiedEmail && rowEmail !== "") {
            return jsonResponse({
              status: "error",
              message: "Học sinh [" + bindName + " - " + bindLop + "] đã được liên kết với tài khoản khác. Nếu có nhầm lẫn, vui lòng báo Giáo viên."
            });
          }

          if (rowEmail === verifiedEmail) {
            var updateRow = idx + 2;
            accSheet.getRange(updateRow, 1).setValue(timestamp);
            accSheet.getRange(updateRow, 2).setValue(bindLop);
            accSheet.getRange(updateRow, 3).setValue(bindStt);
            accSheet.getRange(updateRow, 4).setValue(bindName);
            accSheet.getRange(updateRow, 6).setValue("Cập nhật lại: " + bindNote);
            isUpdated = true;
            break;
          }
        }
      }

      if (!isUpdated) {
        accSheet.appendRow([timestamp, bindLop, bindStt, bindName, verifiedEmail, bindNote]);
        var newAccRow = accSheet.getLastRow();
        accSheet.getRange(newAccRow, 1, 1, 6).setBackground("#ffffff").setFontFamily("Arial").setFontSize(10).setVerticalAlignment("middle");
        accSheet.setRowHeight(newAccRow, 28);
      }

      return jsonResponse({
        status: "success",
        message: "Liên kết tài khoản thành công cho học sinh: " + bindName + " (" + bindLop + ")",
        student: { lop: bindLop, stt: bindStt, name: bindName, email: verifiedEmail }
      });
    }

    // K. CÁC TÁC VỤ GHI ĐIỂM VÀO TRANG 'DiemSo'
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(SHEET_NAME_SCORES);
    if (!sheet) {
      sheet = ss.getActiveSheet();
      if (sheet.getName() === SHEET_NAME_ACCOUNTS) {
        sheet = ss.insertSheet(SHEET_NAME_SCORES);
      }
    }

    var submitterEmail = verifiedEmail;
    var isSubmitterTeacherGlobal = isTeacher;
    var studentBoundIdentity = isSubmitterTeacherGlobal ? null : findBoundStudentByEmail(submitterEmail);

    if (!isSubmitterTeacherGlobal) {
      var lockCfg = getLockConfig();
      if (lockCfg.fullLock) {
        return jsonResponse({
          status: "error",
          locked: true,
          fullLock: true,
          message: lockCfg.fullLockMessage || DEFAULT_FULL_LOCK_MESSAGE
        });
      }

      if (!studentBoundIdentity) {
        return jsonResponse({
          status: "error",
          message: "Tài khoản chưa được liên kết danh tính học sinh. Vui lòng hoàn tất liên kết trước khi nhập điểm!"
        });
      }

      var isGroupSubmission = (payload.students && Array.isArray(payload.students) && payload.students.length > 0);
      var isWeeklySubmission = (!isGroupSubmission && payload.scoreType === "Điểm cộng theo tuần");
      var isBlockedByLock = false;
      var blockedSectionName = "";

      if (isGroupSubmission && lockCfg.nhom) {
        isBlockedByLock = true;
        blockedSectionName = "Điểm nhóm";
      } else if (isWeeklySubmission && lockCfg.tuan) {
        isBlockedByLock = true;
        blockedSectionName = "Điểm tuần";
      } else if (!isGroupSubmission && !isWeeklySubmission && lockCfg.kiemtra) {
        isBlockedByLock = true;
        blockedSectionName = "Điểm kiểm tra";
      }

      if (isBlockedByLock) {
        return jsonResponse({
          status: "error",
          locked: true,
          message: "Mục " + blockedSectionName + " đang bị Giáo viên khóa đối với Học sinh! " + (lockCfg.message || DEFAULT_LOCK_MESSAGE)
        });
      }
    }

    // TRƯỜNG HỢP 1: ĐIỂM NHÓM
    if (payload.students && Array.isArray(payload.students) && payload.students.length > 0) {
      var groupLop = isSubmitterTeacherGlobal ? String(payload.lop || "").trim() : studentBoundIdentity.lop;
      var rows = [];
      for (var i = 0; i < payload.students.length; i++) {
        var hs = payload.students[i];
        var itemScore = hs.score !== undefined ? hs.score : (payload.score || "");
        rows.push([
          timestamp,
          groupLop,
          hs.stt || "",
          hs.name || "",
          payload.scoreType || "Điểm nhóm",
          payload.category || "",
          normalizeScoreValue(itemScore),
          hs.note || payload.note || "",
          submitterEmail
        ]);
      }

      if (rows.length > 0) {
        var startRow = sheet.getLastRow() + 1;
        sheet.getRange(startRow, 1, rows.length, rows[0].length).setValues(rows);
        formatDataRows(sheet, startRow, rows.length);
      }

      return jsonResponse({
        status: "success",
        message: "Đã ghi nhận điểm cho " + rows.length + " thành viên trong nhóm!",
        count: rows.length
      });
    }

    // Ép đúng danh tính cá nhân khi Học sinh nộp điểm tuần hoặc điểm kiểm tra
    var entryLop = isSubmitterTeacherGlobal ? String(payload.lop || "").trim() : studentBoundIdentity.lop;
    var entryStt = isSubmitterTeacherGlobal ? String(payload.stt || "").trim() : studentBoundIdentity.stt;
    var entryName = isSubmitterTeacherGlobal ? String(payload.name || "").trim() : studentBoundIdentity.name;

    // TRƯỜNG HỢP 2: ĐIỂM CỘNG / ĐIỂM TRỪ THEO TUẦN
    if (payload.scoreType === "Điểm cộng theo tuần") {
      var lastRow = sheet.getLastRow();
      var isOverwritten = false;
      var overwrittenRow = -1;
      var normalizedScore = normalizeScoreValue(payload.score);

      var isPayloadNegative = String(normalizedScore).trim().startsWith("-") ||
                              String(payload.score).trim().startsWith("-") ||
                              (typeof normalizedScore === "number" && normalizedScore < 0);

      if (!isPayloadNegative && lastRow >= 2) {
        var data = sheet.getRange(2, 1, lastRow - 1, 9).getValues();
        for (var idx2 = 0; idx2 < data.length; idx2++) {
          var rowClass = String(data[idx2][1]).trim();
          var rowStt2 = String(data[idx2][2]).trim();
          var rowType = String(data[idx2][4]).trim();
          var rowWeek = String(data[idx2][5]).trim();
          var rowScoreVal = data[idx2][6];
          var rowEmail2 = String(data[idx2][8] || "").trim().toLowerCase();

          var isRowNegative = String(rowScoreVal).trim().startsWith("-") ||
                              (typeof rowScoreVal === "number" && rowScoreVal < 0);
          var isRowFromTeacher = isTeacherEmail(rowEmail2);

          if (rowClass === entryLop &&
              rowStt2 === entryStt &&
              rowType === "Điểm cộng theo tuần" &&
              rowWeek === String(payload.category).trim()) {

            if (isRowNegative) continue;
            if (isRowFromTeacher && !isSubmitterTeacherGlobal) continue;
            if (!isSubmitterTeacherGlobal && rowEmail2 && rowEmail2 !== submitterEmail) continue;

            overwrittenRow = idx2 + 2;
            sheet.getRange(overwrittenRow, 1).setValue(timestamp);
            sheet.getRange(overwrittenRow, 7).setValue(normalizedScore);
            sheet.getRange(overwrittenRow, 8).setValue(payload.note || "");
            sheet.getRange(overwrittenRow, 9).setValue(submitterEmail);
            formatDataRows(sheet, overwrittenRow, 1);
            isOverwritten = true;
            break;
          }
        }
      }

      if (!isOverwritten) {
        sheet.appendRow([
          timestamp,
          entryLop,
          entryStt,
          entryName,
          payload.scoreType || "Điểm cộng theo tuần",
          payload.category || "",
          normalizedScore,
          payload.note || "",
          submitterEmail
        ]);
        var newRowNum = sheet.getLastRow();
        formatDataRows(sheet, newRowNum, 1);
      }

      var msg = isPayloadNegative
        ? "Đã ghi nhận điểm trừ thành công (Tất cả điểm trừ đều được lưu riêng biệt làm minh chứng, không ghi đè)!"
        : (isOverwritten ? "Đã cập nhật (ghi đè) lại điểm cộng tuần thành công!" : "Đã ghi nhận điểm cộng tuần thành công!");

      return jsonResponse({
        status: "success",
        isOverwritten: isOverwritten,
        message: msg
      });
    }

    // TRƯỜNG HỢP 3: ĐIỂM KIỂM TRA & CÁC LOẠI ĐIỂM ĐƠN KHÁC
    sheet.appendRow([
      timestamp,
      entryLop,
      entryStt,
      entryName,
      payload.scoreType || "Điểm kiểm tra",
      payload.category || "Kiểm tra",
      normalizeScoreValue(payload.score),
      payload.note || "",
      submitterEmail
    ]);

    var newRowNum2 = sheet.getLastRow();
    formatDataRows(sheet, newRowNum2, 1);

    return jsonResponse({
      status: "success",
      message: "Ghi nhận điểm kiểm tra thành công cho: " + (entryName || "Học sinh")
    });

  } catch (error) {
    return jsonResponse({
      status: "error",
      message: error.toString()
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * ĐỊNH DẠNG CÁC DÒNG MỚI ĐỒNG BỘ (9 CỘT)
 */
function formatDataRows(sheet, startRow, numRows) {
  var range = sheet.getRange(startRow, 1, numRows, 9);
  range.setBackground("#ffffff");
  range.setFontColor("#000000");
  range.setFontFamily("Arial");
  range.setFontSize(10);
  range.setVerticalAlignment("middle");
  range.setBorder(true, true, true, true, true, true, "#e2e8f0", SpreadsheetApp.BorderStyle.SOLID);

  for (var r = startRow; r < startRow + numRows; r++) {
    sheet.setRowHeight(r, 28);
  }

  sheet.getRange(startRow, 1, numRows, 1).setHorizontalAlignment("center");
  sheet.getRange(startRow, 2, numRows, 1).setHorizontalAlignment("center");
  sheet.getRange(startRow, 3, numRows, 1).setHorizontalAlignment("center");
  sheet.getRange(startRow, 4, numRows, 1).setHorizontalAlignment("left");
  sheet.getRange(startRow, 5, numRows, 1).setHorizontalAlignment("center");
  sheet.getRange(startRow, 6, numRows, 1).setHorizontalAlignment("left");
  sheet.getRange(startRow, 7, numRows, 1).setHorizontalAlignment("center").setFontWeight("bold");
  sheet.getRange(startRow, 8, numRows, 1).setHorizontalAlignment("left");
  sheet.getRange(startRow, 9, numRows, 1).setHorizontalAlignment("left").setFontColor("#64748b");
}
